"use server"

import { revalidatePath } from "next/cache"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { getDispatchRules } from "@/lib/data/dispatch-settings"
import { readOrgMetrics } from "@/lib/data/org-metrics"
import {
  driverCapabilities,
  planAutoAssign,
  vehicleCapabilities,
  AUTO_ASSIGN_DEFAULTS,
  type PlanDriver,
  type PlanTrip,
  type ProposedAssignment,
  type ShiftWindow,
} from "@/lib/dispatch/auto-assign"
import { toMinutes } from "@/lib/dispatch/rules"
import type { DistanceUnit } from "@/lib/metrics/units"
import { shiftForDate, type ShiftDay } from "@/lib/drivers/shift-templates"
import { createClient } from "@/lib/supabase/server"
import { assignTripToDriver } from "@/lib/trips/assign"

// "Auto-assign" on the Schedule: proposes a driver for each unassigned trip
// of a day (previewAutoAssign, read-only), then assigns the rows the
// dispatcher kept (applyAutoAssign) through the same path as assigning by
// hand. The plan itself is lib/dispatch/auto-assign.ts.

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_TRIPS = 2000
const MAX_APPLY = 500

export type AutoAssignTripInfo = {
  id: number
  tripNumber: string
  /** "HH:MM:SS" or null (will call). */
  pickupTime: string | null
  returnPickupTime: string | null
  tripType: string | null
  spaceType: string | null
}

export type AutoAssignPreview =
  | {
      ok: true
      date: string
      assignments: ProposedAssignment[]
      unassignable: { tripId: number; reason: string }[]
      trips: AutoAssignTripInfo[]
      settings: { speedMph: number; bufferMinutes: number; distanceUnit: DistanceUnit }
      /** How many drivers were considered (active in the org). */
      driverCount: number
      /** The active drivers, for picking one by hand for a trip the plan left over. */
      drivers: { id: number; name: string }[]
    }
  | { ok: false; error: string }

export type AutoAssignApplyResult =
  | { ok: true; results: { tripId: number; ok: boolean; error?: string; notified?: boolean }[] }
  | { ok: false; error: string }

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

function toPlanTrip(r: TripRow, date: string): PlanTrip {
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

/** The proposed driver for each of the day's unassigned trips. Reads only. */
export async function previewAutoAssign(date: string): Promise<AutoAssignPreview> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to assign drivers." }
  if (typeof date !== "string" || !DATE.test(date)) return { ok: false, error: "Pick a single day first." }
  const orgId = user.orgId
  const supabase = await createClient()

  const [tripsRes, driversRes, vehiclesRes, shiftsRes, pullsRes, rules] = await Promise.all([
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
    getDispatchRules(supabase, orgId),
  ])
  if (tripsRes.error) return { ok: false, error: "Couldn't load the day's trips. Try again." }
  if (driversRes.error) return { ok: false, error: "Couldn't load the drivers. Try again." }

  const rows = (tripsRes.data ?? []) as unknown as TripRow[]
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

  // Where each driver starts: their latest pull-out, else their last reported position.
  const pullOutByDriver = new Map<number, string>()
  if (!pullsRes.error) {
    for (const p of pullsRes.data ?? []) {
      if (p.driver_id != null && p.lat_lon && !pullOutByDriver.has(p.driver_id)) pullOutByDriver.set(p.driver_id, p.lat_lon)
    }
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
      start: pullOutByDriver.get(d.id) ?? d.last_location,
      shifts: pattern && pattern.length ? shiftWindows(pattern, date) : null,
      trips: assignedByDriver.get(d.id) ?? [],
    }
  })

  const { distanceUnit } = await readOrgMetrics(supabase, orgId)
  const settings = {
    speedMph: rules.averageSpeedMph || AUTO_ASSIGN_DEFAULTS.speedMph,
    bufferMinutes: AUTO_ASSIGN_DEFAULTS.bufferMinutes,
    distanceUnit,
  }
  const plan = planAutoAssign(
    unassigned.map((r) => toPlanTrip(r, date)),
    drivers,
    { ...settings, serviceLevels: rules.serviceLevels }
  )

  return {
    ok: true,
    date,
    ...plan,
    trips: unassigned.map((r) => ({
      id: r.id,
      tripNumber: r.trip_number ?? `#${r.id}`,
      pickupTime: r.trip_time_only,
      returnPickupTime: r.return_trip_time_only,
      tripType: r.trip_type,
      spaceType: r.space_type,
    })),
    settings,
    driverCount: drivers.length,
    drivers: drivers.map((d) => ({ id: d.id, name: d.name })).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

/**
 * Assigns the rows the dispatcher kept, one by one through the same path as a
 * manual assignment (pickup codes, history line, driver notification). Each
 * trip is re-checked: one that got a driver, left pending or moved to another
 * day since the preview is skipped and reported.
 */
export async function applyAutoAssign(
  date: string,
  assignments: { tripId: number; driverId: number }[]
): Promise<AutoAssignApplyResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to assign drivers." }
  if (typeof date !== "string" || !DATE.test(date)) return { ok: false, error: "Pick a single day first." }
  if (!Array.isArray(assignments) || assignments.length === 0) return { ok: false, error: "Nothing to assign." }
  if (assignments.length > MAX_APPLY) return { ok: false, error: `Assign at most ${MAX_APPLY} trips at a time.` }
  const valid = (n: unknown) => Number.isInteger(n) && (n as number) > 0
  if (!assignments.every((a) => a && valid(a.tripId) && valid(a.driverId))) return { ok: false, error: "Invalid assignment." }
  if (new Set(assignments.map((a) => a.tripId)).size !== assignments.length) return { ok: false, error: "A trip appears twice." }

  const supabase = await createClient()
  const actor = { orgId: user.orgId, userId: user.id, actorName: user.name }
  const results: { tripId: number; ok: boolean; error?: string; notified?: boolean }[] = []
  for (const a of assignments) {
    try {
      const r = await assignTripToDriver(supabase, actor, a.tripId, a.driverId, { onlyIfUnassigned: true, date })
      results.push(r.ok ? { tripId: a.tripId, ok: true, notified: r.notified } : { tripId: a.tripId, ok: false, error: r.error })
    } catch (err) {
      console.error("[auto-assign] assign failed", a.tripId, err)
      results.push({ tripId: a.tripId, ok: false, error: "Couldn't assign this trip." })
    }
  }

  if (results.some((r) => r.ok)) {
    revalidatePath("/trips")
    revalidatePath("/schedule")
    revalidatePath("/home")
  }
  return { ok: true, results }
}
