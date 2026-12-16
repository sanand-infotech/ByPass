import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { getOrgTimeZone } from "@/lib/data/dispatch-settings"
import { localDate, todayInZone } from "@/lib/dates/zone"
import { driverCapabilities, vehicleCapabilities, type PlanDriver, type PlanTrip, type ShiftWindow } from "@/lib/dispatch/auto-assign"
import { toMinutes, type DispatchRules } from "@/lib/dispatch/rules"
import { shiftForDate, type ShiftDay } from "@/lib/drivers/shift-templates"
import type { Database } from "@/lib/supabase/database.types"

// One day as the planner sees it: every active driver with their vehicle, shift, start point and the
// trips they already have, plus the trips without a driver. Shared by Auto-assign and the New trip
// form's pickup time, so both place a driver in the same spot.

const MAX_TRIPS = 2000

type TripRow = {
  id: number
  trip_number: string | null
  driver_id: number | null
  trip_status: string | null
  trip_type: string | null
  appt_completed: boolean | null
  space_type: string | null
  wheel_chair: boolean | null
  pickup_latlong: string | null
  drop_latlong: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  return_trip_date: string | null
  mileage: unknown
}

function legMiles(mileage: unknown): number | null {
  if (!mileage || typeof mileage !== "object" || Array.isArray(mileage)) return null
  const leg = (mileage as Record<string, unknown>).pickup
  if (!leg || typeof leg !== "object") return null
  const n = Number((leg as Record<string, unknown>).customer_miles)
  return Number.isFinite(n) && n > 0 ? n : null
}

export function toPlanTrip(r: TripRow, date: string): PlanTrip {
  // The return leg belongs to this day unless it is dated another day.
  const returnToday = !r.return_trip_date || r.return_trip_date === date
  return {
    id: r.id,
    label: r.trip_number,
    spaceType: r.space_type ?? (r.wheel_chair ? "wch" : "amb"),
    tripType: r.trip_type,
    apptCompleted: !!r.appt_completed,
    pickupMinutes: toMinutes(r.trip_time_only),
    appointmentMinutes: toMinutes(r.appointment_time_only),
    returnPickupMinutes: returnToday ? toMinutes(r.return_trip_time_only) : null,
    returnAppointmentMinutes: returnToday ? toMinutes(r.return_appointment_time_only) : null,
    pickupPoint: r.pickup_latlong,
    dropPoint: r.drop_latlong,
    legMiles: legMiles(r.mileage),
  }
}

function previousDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** A driver's working windows on `date` from their weekly pattern, incl. last night's overnight shift running into the morning. */
function shiftWindows(days: ShiftDay[], date: string): ShiftWindow[] {
  const out: ShiftWindow[] = []
  const today = shiftForDate(date, days)
  if (today) {
    const s = toMinutes(today.start) ?? 0
    const e = toMinutes(today.end) ?? 0
    out.push({ start: s, end: e > s ? e : e + 24 * 60 })
  }
  const yesterday = shiftForDate(previousDay(date), days)
  if (yesterday) {
    const s = toMinutes(yesterday.start) ?? 0
    const e = toMinutes(yesterday.end) ?? 0
    if (e <= s) out.push({ start: 0, end: e })
  }
  return out
}

export async function loadDispatchDay(
  supabase: SupabaseClient<Database>,
  orgId: number,
  date: string,
  rules: Pick<DispatchRules, "garagePoint">,
  options: { excludeTripId?: number } = {}
): Promise<{ ok: true; unassigned: TripRow[]; drivers: PlanDriver[] } | { ok: false; error: string }> {
  const [tripsRes, driversRes, vehiclesRes, shiftsRes, pullsRes, recentRes, timeZone] = await Promise.all([
    // The same day the Schedule shows: appointment_date.
    supabase
      .from("trips")
      .select(
        "id, trip_number, driver_id, trip_status, trip_type, appt_completed, space_type, wheel_chair, pickup_latlong, drop_latlong, trip_time_only, appointment_time_only, return_trip_time_only, return_appointment_time_only, return_trip_date, mileage"
      )
      .eq("org_id", orgId)
      .eq("appointment_date", date)
      .neq("trip_status", "cancelled")
      .limit(MAX_TRIPS),
    supabase.from("drivers").select("id, uuid, is_inactive, last_location").eq("org_id", orgId),
    supabase
      .from("vehicles")
      .select("driver_id, name, capacity_type, mas_vehicle_type, vehicle_group, others, comment")
      .eq("org_id", orgId)
      .not("driver_id", "is", null)
      .not("in_active", "is", true),
    supabase.from("driver_shift_templates").select("driver_id, weekday, start_time, end_time, vehicle_id").eq("org_id", orgId),
    supabase
      .from("pull_in_out_history")
      .select("driver_id, lat_lon, time")
      .eq("org_id", orgId)
      .eq("pull_type", "pullOut")
      .not("lat_lon", "is", null)
      .order("time", { ascending: false })
      .limit(1000),
    // Who is out right now: anything since yesterday covers "today" in every time zone.
    supabase
      .from("pull_in_out_history")
      .select("driver_id, time, pull_type")
      .eq("org_id", orgId)
      .gte("time", new Date(Date.now() - 36 * 3600_000).toISOString())
      .order("time", { ascending: false })
      .limit(1000),
    getOrgTimeZone(supabase, orgId),
  ])
  if (tripsRes.error) return { ok: false, error: "Couldn't load the day's trips. Try again." }
  if (driversRes.error) return { ok: false, error: "Couldn't load the drivers. Try again." }

  const rows = ((tripsRes.data ?? []) as unknown as TripRow[]).filter((r) => r.id !== options.excludeTripId)
  const unassigned = rows.filter((r) => r.driver_id == null && (r.trip_status == null || r.trip_status === "pending"))
  const assignedByDriver = new Map<number, PlanTrip[]>()
  for (const r of rows) {
    if (r.driver_id == null) continue
    assignedByDriver.set(r.driver_id, [...(assignedByDriver.get(r.driver_id) ?? []), toPlanTrip(r, date)])
  }

  // Vehicle capabilities per driver (vehicles.driver_id is the current assignment).
  const capsByDriver = new Map<number, ReturnType<typeof vehicleCapabilities>[]>()
  for (const v of vehiclesRes.data ?? []) {
    if (v.driver_id == null) continue
    capsByDriver.set(v.driver_id, [...(capsByDriver.get(v.driver_id) ?? []), vehicleCapabilities(v)])
  }

  // Weekly shift patterns; a driver without one (or a database without the table) has no shift limit.
  const patternByDriver = new Map<number, ShiftDay[]>()
  if (!shiftsRes.error) {
    for (const s of shiftsRes.data ?? []) {
      const day: ShiftDay = { weekday: s.weekday, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5), vehicleId: s.vehicle_id }
      patternByDriver.set(s.driver_id, [...(patternByDriver.get(s.driver_id) ?? []), day])
    }
  }

  // Latest pull-out point per driver, and their latest pull since yesterday (both newest first).
  const today = todayInZone(timeZone)
  const lastPull = new Map<number, { type: string | null; day: string | null }>()
  const pullOutByDriver = new Map<number, string>()
  if (!pullsRes.error) {
    for (const p of pullsRes.data ?? []) {
      if (p.driver_id != null && p.lat_lon && !pullOutByDriver.has(p.driver_id)) pullOutByDriver.set(p.driver_id, p.lat_lon)
    }
  }
  for (const p of recentRes.data ?? []) {
    if (p.driver_id != null && !lastPull.has(p.driver_id)) lastPull.set(p.driver_id, { type: p.pull_type, day: localDate(p.time, timeZone) })
  }
  /** Where a driver is before their first trip: on the road now (today only), else the garage, else the best we know. */
  const startOf = (d: { id: number; last_location: string | null }): Pick<PlanDriver, "start" | "startLabel"> => {
    const pull = lastPull.get(d.id)
    const onTheRoad = date === today && pull?.type === "pullOut" && pull.day === today
    if (rules.garagePoint) {
      return onTheRoad && d.last_location
        ? { start: d.last_location, startLabel: "their current location" }
        : { start: rules.garagePoint, startLabel: "the garage" }
    }
    const pullOut = pullOutByDriver.get(d.id)
    return pullOut ? { start: pullOut, startLabel: "their last pull-out" } : { start: d.last_location, startLabel: "their last known location" }
  }

  const activeDrivers = (driversRes.data ?? []).filter((d) => !d.is_inactive)
  const uuids = [...new Set(activeDrivers.map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length ? await supabase.from("users").select("uuid, name").in("uuid", uuids) : { data: [] }
  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))

  const drivers: PlanDriver[] = activeDrivers.map((d) => {
    const pattern = patternByDriver.get(d.id)
    return {
      id: d.id,
      name: (d.uuid && nameByUuid.get(d.uuid)) || `Driver #${d.id}`,
      active: true,
      capabilities: driverCapabilities(capsByDriver.get(d.id) ?? []),
      ...startOf(d),
      shifts: pattern && pattern.length ? shiftWindows(pattern, date) : null,
      trips: assignedByDriver.get(d.id) ?? [],
    }
  })

  return { ok: true, unassigned, drivers }
}
