import type { NextRequest } from "next/server"

import { checkCallerLimit, callerLimiter } from "@/lib/mobility/limits"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { estimateSchema, etaPickupMinutes, type FareRule, parcelFare, QUOTE_MINUTES, quickFare, VEHICLE_TYPES } from "@/lib/mobility/quick"
import { mobilityAdmin } from "@/lib/mobility/quick-server"
import { toEwkt } from "@/lib/mobility/rides"
import { routeBetween } from "@/lib/mobility/route"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Quick ride or parcel prices for every vehicle type in the passenger's city, from the Ola route and the active fare
 * rules, with how far away the nearest pilot of each type is. Parcels add the size surcharge, and vehicles whose rule
 * can't carry the weight are left out. The quote (with the parcel's size and weight) is stored by the server for
 * 5 minutes, so the fare charged is the fare shown and the app can't change it.
 */
export async function POST(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const wait = checkCallerLimit(callerLimiter, "route", ctx.authUserId)
    if (wait) return apiError("Too many requests. Try again in a minute.", 429, "rate_limited", { retryAfter: wait })
    const body = await readBody(req, estimateSchema)
    if ("response" in body) return body.response
    const { pickup, drop, kind, parcel } = body.data

    const { data: account, error: accountError } = await ctx.db.from("accounts").select("city_id").eq("id", ctx.authUserId).maybeSingle()
    if (accountError) throw accountError
    if (!account) return apiError("Finish setting up your account first.", 403, "onboarding_required")
    if (!account.city_id) return apiError("Choose your city in your profile first.", 422, "invalid_city")

    const { data: rules, error: rulesError } = await ctx.db
      .from("fare_rules")
      .select("id, vehicle_type, base_paise, per_km_paise, per_min_paise, minimum_paise, parcel_medium_paise, parcel_large_paise, parcel_max_kg")
      .eq("city_id", account.city_id)
      .eq("service", kind)
      .eq("active", true)
    if (rulesError) throw rulesError
    if (!rules?.length) {
      return apiError(kind === "parcel" ? "Parcel delivery isn't available in your city yet." : "Quick rides aren't available in your city yet.", 409, "not_priced")
    }
    type Rule = FareRule & { parcel_medium_paise: number | null; parcel_large_paise: number | null; parcel_max_kg: number | null }
    const usable = (rules as Rule[]).filter((r) => !parcel || r.parcel_max_kg === null || parcel.weightKg <= Number(r.parcel_max_kg))
    if (!usable.length) {
      const max = Math.max(...(rules as Rule[]).map((r) => Number(r.parcel_max_kg ?? 0)))
      return apiError(`This parcel is too heavy. The most we carry is ${max} kg.`, 422, "too_heavy")
    }

    let route
    try {
      route = await routeBetween(pickup, drop)
    } catch (e) {
      if (e instanceof Error && e.message === "maps_unconfigured") return apiError("Maps aren't available right now.", 503, "maps_unavailable")
      console.error("[quick] route failed", e instanceof Error ? e.message : e)
      return apiError("We couldn't find a route. Try again.", 502, "route_failed")
    }
    if (!route) return apiError("We couldn't find a driving route between these places.", 422, "no_route")

    const admin = mobilityAdmin()
    if (!admin) return apiError("The server isn't configured.", 500)
    const nearby = await admin.rpc("nearby_pilots", { p_lat: pickup.lat, p_lng: pickup.lng, p_city: account.city_id, p_kind: kind })
    if (nearby.error) throw nearby.error
    const near = new Map(((nearby.data ?? []) as { vehicle_type: string; pilots: number; nearest_m: number }[]).map((n) => [n.vehicle_type, n]))

    const options = usable
      .sort((a, b) => VEHICLE_TYPES.indexOf(a.vehicle_type) - VEHICLE_TYPES.indexOf(b.vehicle_type))
      .map((rule) => ({
        vehicleType: rule.vehicle_type,
        farePaise: parcel ? parcelFare(rule, route.km, route.minutes, parcel.size) : quickFare(rule, route.km, route.minutes),
        fareRuleId: rule.id,
        pilotsNearby: near.get(rule.vehicle_type)?.pilots ?? 0,
        etaPickupMin: etaPickupMinutes(near.get(rule.vehicle_type)?.nearest_m),
      }))

    const { data: quote, error } = await admin
      .from("fare_quotes")
      .insert({
        account_id: ctx.authUserId,
        service: kind,
        city_id: account.city_id,
        parcel: parcel ? { size: parcel.size, weight_kg: parcel.weightKg } : null,
        pickup_name: pickup.name,
        pickup_point: toEwkt(pickup),
        drop_name: drop.name,
        drop_point: toEwkt(drop),
        route_km: route.km,
        route_min: route.minutes,
        route_polyline: route.polyline,
        fares: Object.fromEntries(options.map((o) => [o.vehicleType, { fare_paise: o.farePaise, fare_rule_id: o.fareRuleId }])),
        expires_at: new Date(Date.now() + QUOTE_MINUTES * 60_000).toISOString(),
      })
      .select("id, expires_at")
      .single()
    if (error) throw error

    return apiOk({
      quoteId: quote.id as string,
      kind,
      expiresAt: quote.expires_at as string,
      routeKm: route.km,
      routeMin: route.minutes,
      polyline: route.polyline,
      options: options.map((o) => ({
        vehicleType: o.vehicleType,
        farePaise: o.farePaise,
        pilotsNearby: o.pilotsNearby,
        etaPickupMin: o.etaPickupMin,
      })),
    })
  })
}
