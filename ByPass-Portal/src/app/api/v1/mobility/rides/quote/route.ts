import type { SupabaseClient } from "@supabase/supabase-js"
import type { NextRequest } from "next/server"

import { checkCallerLimit, callerLimiter } from "@/lib/mobility/limits"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { quoteSchema, sharedPrice, toEwkt } from "@/lib/mobility/rides"
import { pilotForRides } from "@/lib/mobility/rides-server"
import { routeBetween } from "@/lib/mobility/route"
import { createAdminClient } from "@/lib/supabase/admin"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** How long a pilot has to choose seats and a price before publishing. */
const QUOTE_MINUTES = 15

/**
 * Step one of offering a ride: the route from the map service and the seat price limits for it. The quote is
 * stored server-side (clients can't write fare_quotes), so publish_ride trusts the route and the cap, not the app.
 */
export async function POST(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const wait = checkCallerLimit(callerLimiter, "route", ctx.authUserId)
    if (wait) return apiError("Too many requests. Try again in a minute.", 429, "rate_limited", { retryAfter: wait })
    const body = await readBody(req, quoteSchema())
    if ("response" in body) return body.response
    const { from, to, departAt } = body.data

    const pilot = await pilotForRides(ctx)
    if (!pilot.ok) return apiError(pilot.message, pilot.status, pilot.code)

    const { data: rule, error: ruleError } = await ctx.db
      .from("fare_rules")
      .select("id, shared_max_per_km_paise")
      .eq("city_id", pilot.cityId)
      .eq("vehicle_type", pilot.vehicleType)
      .eq("service", "shared")
      .eq("active", true)
      .maybeSingle()
    if (ruleError) throw ruleError
    if (!rule?.shared_max_per_km_paise) {
      return apiError("Shared rides aren't priced for your vehicle in your city yet.", 409, "not_priced")
    }

    let route
    try {
      route = await routeBetween(from, to)
    } catch (e) {
      if (e instanceof Error && e.message === "maps_unconfigured") return apiError("Maps aren't available right now.", 503, "maps_unavailable")
      console.error("[rides] route failed", e instanceof Error ? e.message : e)
      return apiError("We couldn't find a route. Try again.", 502, "route_failed")
    }
    if (!route) return apiError("We couldn't find a driving route between these places.", 422, "no_route")

    const { capPaise, suggestedPaise } = sharedPrice(route.km, rule.shared_max_per_km_paise)
    const admin = createAdminClient()
    if (!admin) return apiError("The server isn't configured.", 500)
    const { data: quote, error } = await (admin as unknown as SupabaseClient)
      .schema("mobility")
      .from("fare_quotes")
      .insert({
        account_id: ctx.authUserId,
        service: "shared",
        city_id: pilot.cityId,
        pickup_name: from.name,
        pickup_point: toEwkt(from),
        drop_name: to.name,
        drop_point: toEwkt(to),
        route_km: route.km,
        route_min: route.minutes,
        route_polyline: route.polyline,
        fares: { cap_paise: capPaise, suggested_paise: suggestedPaise, fare_rule_id: rule.id },
        expires_at: new Date(Date.now() + QUOTE_MINUTES * 60_000).toISOString(),
      })
      .select("id, expires_at")
      .single()
    if (error) throw error

    return apiOk({
      quoteId: quote.id as string,
      expiresAt: quote.expires_at as string,
      routeKm: route.km,
      routeMin: route.minutes,
      polyline: route.polyline,
      etaAt: new Date(new Date(departAt).getTime() + route.minutes * 60_000).toISOString(),
      capPaise,
      suggestedPaise,
      maxSeats: pilot.seats,
    })
  })
}
