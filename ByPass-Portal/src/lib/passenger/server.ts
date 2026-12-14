import "server-only"
import type { NextRequest } from "next/server"
import { authenticateRestRequest, type RestAuthContext } from "@/lib/api/auth"
import { apiError } from "@/lib/api/response"
import { getOrgTimeZone } from "@/lib/data/dispatch-settings"
import { validTimeZone } from "@/lib/dates/zone"
import {
  passengerPermissions,
  passengerRuleConfig,
  type PassengerRuleConfig,
  type PassengerTripPermissions,
  type PassengerTripState,
} from "@/lib/passenger/rules"

export type PassengerCtx = RestAuthContext & { passengerId: number }

/** Authenticates a passenger account. Staff and drivers get 403: these routes are passenger-only. */
export async function authenticatePassenger(
  req: NextRequest
): Promise<{ ctx: PassengerCtx } | { response: Response }> {
  const auth = await authenticateRestRequest(req, { allowPassenger: true })
  if ("response" in auth) return auth
  const { ctx } = auth
  if (ctx.userType !== "passenger") {
    return { response: apiError("Forbidden: passenger account required.", 403, "forbidden") }
  }
  if (ctx.passengerId === null) {
    return { response: apiError("Passenger profile not found for this account.", 403, "no_passenger_profile") }
  }
  return { ctx: ctx as PassengerCtx }
}

/**
 * Columns a passenger may see. Deliberately left out: charges_per_mile, fixed_charges,
 * authorization, caller, funding_source, driver_feedback, signatures and route breadcrumbs.
 */
export const PASSENGER_TRIP_SELECT =
  "id, trip_number, trip_date, trip_time_only, appointment_date, appointment_time_only, return_trip_date, return_trip_time_only, return_appointment_date, return_appointment_time_only, trip_status, trip_type, trip_way, space_type, wheel_chair, destination_name, destination_phone, pick_up_address, drop_off_address, pickup_latlong, drop_latlong, location_verified_by_user, appt_completed, pickup_comment, drop_off_comment, return_pickup_comment, return_drop_off_comment, extra_passengers, pick_up_otp, return_pick_up_otp, passenger_feedback, cancelled_by_passenger, user_cancellation_reason, mileage, actual_time, driver_id, created_at"

export type PassengerTripRow = PassengerTripState & {
  id: number
  trip_number: string | null
  driver_id: number | null
  pick_up_address: unknown
  drop_off_address: unknown
  pickup_latlong: string | null
  drop_latlong: string | null
  [key: string]: unknown
}

export const ACTIVE_STATUSES = ["started", "pickedUp", "dropping"] as const

export function parseLatLon(raw: unknown): { lat: number; lon: number } | null {
  if (typeof raw !== "string") return null
  const [a, b] = raw.split(",").map((s) => Number(s.trim()))
  return Number.isFinite(a) && Number.isFinite(b) && (a !== 0 || b !== 0) ? { lat: a, lon: b } : null
}

/**
 * Booking limits plus the org time zone. PASSENGER_TIME_ZONE wins when set (use it if passengers cannot read
 * payment_settings under RLS, which is where the org zone is stored); otherwise the portal's org zone.
 */
export async function ruleConfigFor(ctx: PassengerCtx): Promise<PassengerRuleConfig> {
  const cfg = passengerRuleConfig()
  if (process.env.PASSENGER_TIME_ZONE?.trim()) return cfg
  const fromFunction = await orgZoneFromFunction(ctx)
  return { ...cfg, timeZone: fromFunction ?? (await getOrgTimeZone(ctx.supabase, ctx.orgId)) }
}

/**
 * public.current_org_time_zone() (migration 20261213000100) reads the org zone for any signed-in user without
 * opening payment_settings to passengers. Returns null while that migration is not applied.
 */
async function orgZoneFromFunction(ctx: PassengerCtx): Promise<string | null> {
  try {
    const client = ctx.supabase as unknown as {
      rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }>
    }
    const { data, error } = await client.rpc("current_org_time_zone")
    return error ? null : validTimeZone(typeof data === "string" ? data : null)
  } catch {
    return null
  }
}

/** yyyy-mm-dd for "now" in the given zone. */
export function todayIn(timeZone: string, nowMs = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(nowMs))
  const get = (t: string) => parts.find((p) => p.type === t)?.value
  return `${get("year")}-${get("month")}-${get("day")}`
}

/** One of the passenger's own trips. Other passengers' trips look like "not found". */
export async function loadOwnTrip(ctx: PassengerCtx, tripId: number): Promise<PassengerTripRow | null> {
  const { data } = await ctx.supabase
    .from("trips")
    .select(PASSENGER_TRIP_SELECT as "*")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .maybeSingle()
  return (data as unknown as PassengerTripRow) ?? null
}

export type DriverCard = {
  id: number
  name: string | null
  mobile: string | null
  vehicle: { name: string | null; make: string | null; model: string | null; color: string | null; licensePlate: string | null } | null
  /** Only present while the trip is in progress. */
  location: { lat: number; lon: number; speed: number | null } | null
}

/** Public driver details for a set of trips. Failures (RLS, missing rows) yield fewer cards, never an error. */
export async function loadDriverCards(
  ctx: PassengerCtx,
  driverIds: number[],
  withLocation: Set<number>
): Promise<Map<number, DriverCard>> {
  const cards = new Map<number, DriverCard>()
  const ids = [...new Set(driverIds)]
  if (ids.length === 0) return cards
  try {
    const { data: drivers } = await ctx.supabase
      .from("drivers")
      .select("id, uuid, last_location, speed")
      .eq("org_id", ctx.orgId)
      .in("id", ids)
    const uuids = (drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u)
    const [{ data: users }, { data: vehicles }] = await Promise.all([
      uuids.length ? ctx.supabase.from("users").select("uuid, name, mobile").in("uuid", uuids) : Promise.resolve({ data: [] }),
      ctx.supabase
        .from("vehicles")
        .select("driver_id, name, make, model, color, license_plate, in_active")
        .eq("org_id", ctx.orgId)
        .in("driver_id", ids),
    ])
    for (const d of drivers ?? []) {
      const u = (users ?? []).find((x) => x.uuid === d.uuid)
      const v = (vehicles ?? []).find((x) => x.driver_id === d.id && !x.in_active) ?? (vehicles ?? []).find((x) => x.driver_id === d.id)
      const pos = withLocation.has(d.id) ? parseLatLon(d.last_location) : null
      cards.set(d.id, {
        id: d.id,
        name: u?.name ?? null,
        mobile: u?.mobile ?? null,
        vehicle: v
          ? { name: v.name, make: v.make, model: v.model, color: v.color, licensePlate: v.license_plate }
          : null,
        location: pos ? { ...pos, speed: d.speed ?? null } : null,
      })
    }
  } catch (err) {
    console.warn("[passenger] driver cards unavailable", err)
  }
  return cards
}

/** The row, what the passenger may do with it, and the assigned driver's public details. */
export function presentTrip(
  row: PassengerTripRow,
  cfg: PassengerRuleConfig,
  cards: Map<number, DriverCard>,
  nowMs = Date.now()
) {
  const { driver_id: driverId, ...rest } = row
  const permissions: PassengerTripPermissions = passengerPermissions(row, cfg, nowMs)
  return {
    ...rest,
    driverAssigned: driverId !== null,
    driver: driverId !== null ? (cards.get(driverId) ?? null) : null,
    permissions,
  }
}

export function activeDriverIds(rows: PassengerTripRow[]): Set<number> {
  return new Set(
    rows
      .filter((r) => r.driver_id !== null && (ACTIVE_STATUSES as readonly string[]).includes(r.trip_status ?? ""))
      .map((r) => r.driver_id as number)
  )
}

/** "Sam P." style label for notification text, so a push shows who without exposing more. */
export function shortName(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "A passenger"
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0]}.`
}
