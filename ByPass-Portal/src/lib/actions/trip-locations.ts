"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { describeDbError } from "@/lib/api/db-errors"
import { hasMapServiceCredentials, olaGeocode } from "@/lib/ola-maps/client"
import { createClient } from "@/lib/supabase/server"
import { addressQuery, pointLooksWrong, samePlace } from "@/lib/trips/locations"

const MAX_TRIPS = 300
const MAX_LOOKUPS = 150

type Result =
  | { ok: true; checked: number; fixed: number; notFound: number; message: string }
  | { ok: false; error: string }

/**
 * "Fix map pins": re-geocodes the pick-up and drop-off of this organization's trips between
 * `from` and `to` whose saved point is missing or outside the operating country (MAP_COUNTRY,
 * default India), for example an address that was geocoded to the wrong place. Only the two point columns
 * change, and only on trips whose point looks wrong.
 */
export async function recheckTripLocationsAction(from: string, to: string): Promise<Result> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to edit trips." }
  const date = /^\d{4}-\d{2}-\d{2}$/
  if (!date.test(from) || !date.test(to) || from > to) return { ok: false, error: "Choose a valid date range." }
  if (!hasMapServiceCredentials()) return { ok: false, error: "The map service isn't configured." }

  const country = process.env.MAP_COUNTRY === undefined ? "IN" : process.env.MAP_COUNTRY.trim() || null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("trips")
    .select("id, pick_up_address, drop_off_address, pickup_latlong, drop_latlong")
    .eq("org_id", user.orgId)
    .gte("trip_date", from)
    .lte("trip_date", to)
    .order("id")
    .limit(MAX_TRIPS)
  if (error) return { ok: false, error: describeDbError(error).message }

  const rows = (data ?? []) as Array<{
    id: number
    pick_up_address: unknown
    drop_off_address: unknown
    pickup_latlong: string | null
    drop_latlong: string | null
  }>

  const cache = new Map<string, string | null>()
  let lookups = 0
  async function locate(raw: unknown): Promise<string | null> {
    const q = addressQuery(raw)
    if (!q) return null
    if (cache.has(q)) return cache.get(q) ?? null
    if (lookups >= MAX_LOOKUPS) return null
    lookups += 1
    try {
      const [hit] = await olaGeocode(q)
      const value = hit ? `${hit.lat},${hit.lon}` : null
      cache.set(q, value)
      return value
    } catch {
      cache.set(q, null)
      return null
    }
  }

  let fixed = 0
  let notFound = 0
  for (const t of rows) {
    const patch: Record<string, string> = {}
    for (const [col, addr, current] of [
      ["pickup_latlong", t.pick_up_address, t.pickup_latlong],
      ["drop_latlong", t.drop_off_address, t.drop_latlong],
    ] as const) {
      if (!addressQuery(addr) || !pointLooksWrong(current, country)) continue
      const point = await locate(addr)
      // The address really is abroad and already pinned there (a test trip outside the US): keep it.
      if (point && samePlace(point, current)) continue
      if (point && !pointLooksWrong(point, country)) patch[col] = point
      else notFound += 1
    }
    if (Object.keys(patch).length === 0) continue
    const { error: updateError } = await supabase
      .from("trips")
      .update(patch as never)
      .eq("id", t.id)
      .eq("org_id", user.orgId)
    if (!updateError) fixed += 1
  }

  if (fixed > 0) {
    revalidatePath("/trips")
    revalidatePath("/schedule")
  }
  const parts = [`${fixed} trip${fixed === 1 ? "" : "s"} re-pinned`]
  if (notFound > 0) parts.push(`${notFound} address${notFound === 1 ? "" : "es"} not found: check them in Edit trip`)
  if (rows.length >= MAX_TRIPS) parts.push(`checked the first ${MAX_TRIPS} trips, run again for the rest`)
  return { ok: true, checked: rows.length, fixed, notFound, message: fixed === 0 && notFound === 0 ? "All map pins look right." : parts.join(" · ") }
}
