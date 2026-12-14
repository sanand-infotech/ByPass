import "server-only"

import { driversOnShiftNow, driverStatus } from "@/lib/drivers/list"
import { createClient } from "@/lib/supabase/server"
import type { TripStatus } from "@/lib/supabase/database.types"

const OPEN_STATUSES: TripStatus[] = [
  "pending",
  "started",
  "pickedUp",
  "dropping",
]
const IN_PROGRESS_STATUSES: TripStatus[] = ["started", "pickedUp", "dropping"]

/**
 * "Today" as a date string, and "now" as HH:MM:SS. Both computed from the
 * server's UTC wall clock — an approximation. The DB has no reliable
 * per-request org timezone to hand (payment_settings.timezone exists but is
 * payments-specific and may be unset); once a real org timezone is plumbed
 * through, swap this for a proper org-local "today".
 */
export function serverToday() {
  const now = new Date()
  const dateStr = now.toISOString().slice(0, 10)
  const timeStr = now.toISOString().slice(11, 19)
  return { dateStr, timeStr }
}

export type FleetCounts = {
  totalTrips: number
  totalDrivers: number
  totalVehicles: number
  totalPassengers: number
}

export async function getFleetCounts(orgId: number): Promise<FleetCounts> {
  const supabase = await createClient()

  const [trips, drivers, vehicles, passengers] = await Promise.all([
    supabase
      .from("trips")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId),
    supabase
      .from("drivers")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .not("is_inactive", "is", true),
    supabase
      .from("vehicles")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .not("in_active", "is", true),
    supabase
      .from("passengers")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true),
  ])

  return {
    totalTrips: trips.count ?? 0,
    totalDrivers: drivers.count ?? 0,
    totalVehicles: vehicles.count ?? 0,
    totalPassengers: passengers.count ?? 0,
  }
}

export type TodaySnapshot = {
  todaysTrips: number
  unassigned: number
  inProgress: number
  needsAttention: number
}

export async function getTodaySnapshot(orgId: number): Promise<TodaySnapshot> {
  const supabase = await createClient()
  const { dateStr, timeStr } = serverToday()

  const [todays, unassigned, inProgress, needsAttention] = await Promise.all([
    supabase
      .from("trips")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("appointment_date", dateStr)
      .neq("trip_status", "cancelled"),
    supabase
      .from("trips")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("appointment_date", dateStr)
      .is("driver_id", null)
      .neq("trip_status", "cancelled"),
    supabase
      .from("trips")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .in("trip_status", IN_PROGRESS_STATUSES),
    // "Needs attention": today's appointment time has already passed and the
    // trip is still sitting in `pending` (driver hasn't even started it).
    supabase
      .from("trips")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("appointment_date", dateStr)
      .eq("trip_status", "pending")
      .not("appointment_time_only", "is", null)
      .lt("appointment_time_only", timeStr),
  ])

  return {
    todaysTrips: todays.count ?? 0,
    unassigned: unassigned.count ?? 0,
    inProgress: inProgress.count ?? 0,
    needsAttention: needsAttention.count ?? 0,
  }
}

export type DriverStatusCounts = {
  onShift: number
  available: number
  onBreak: number
  inactive: number
}

/**
 * Drivers by status, classified exactly like the Drivers page
 * (lib/drivers/list.ts) so every number on Home links to a list that shows
 * the same drivers: inactive, then on a live shift, then on break, else
 * available.
 */
export async function getDriverStatusCounts(orgId: number): Promise<DriverStatusCounts> {
  const supabase = await createClient()
  const now = new Date()
  const since = new Date(now.getTime() - 48 * 3_600_000).toISOString()

  const [{ data: drivers }, { data: pulls }] = await Promise.all([
    supabase.from("drivers").select("id, is_inactive, on_break").eq("org_id", orgId),
    supabase
      .from("pull_in_out_history")
      .select("driver_id, pull_type, time")
      .eq("org_id", orgId)
      .gte("time", since)
      .limit(5000),
  ])

  const onShiftIds = driversOnShiftNow(pulls ?? [], now)
  const counts: DriverStatusCounts = { onShift: 0, available: 0, onBreak: 0, inactive: 0 }
  for (const d of drivers ?? []) {
    const status = driverStatus({
      isInactive: d.is_inactive === true,
      onBreak: d.on_break === true,
      onShift: onShiftIds.has(d.id),
    })
    if (status === "on_shift") counts.onShift++
    else if (status === "on_break") counts.onBreak++
    else if (status === "inactive") counts.inactive++
    else counts.available++
  }
  return counts
}

export type NextPickup = {
  tripId: number
  time: string | null
  passengerName: string
  driverName: string | null
  destinationName: string | null
  status: TripStatus | null
}

export async function getNextPickups(
  orgId: number,
  limit = 6
): Promise<NextPickup[]> {
  const supabase = await createClient()
  const { dateStr } = serverToday()

  const { data: trips } = await supabase
    .from("trips")
    .select(
      "id, passenger_id, driver_id, appointment_time_only, destination_name, trip_status"
    )
    .eq("org_id", orgId)
    .eq("appointment_date", dateStr)
    .in("trip_status", OPEN_STATUSES)
    .order("appointment_time_only", { ascending: true, nullsFirst: false })
    .limit(limit)

  if (!trips || trips.length === 0) return []

  const passengerIds = [...new Set(trips.map((t) => t.passenger_id).filter((id) => id != null))] as number[]
  const driverIds = [...new Set(trips.map((t) => t.driver_id).filter((id) => id != null))] as number[]

  const [{ data: passengers }, { data: drivers }] = await Promise.all([
    passengerIds.length
      ? supabase.from("passengers").select("id, uuid").in("id", passengerIds)
      : Promise.resolve({ data: [] }),
    driverIds.length
      ? supabase.from("drivers").select("id, uuid").in("id", driverIds)
      : Promise.resolve({ data: [] }),
  ])

  const uuids = [
    ...new Set(
      [...(passengers ?? []), ...(drivers ?? [])]
        .map((r) => r.uuid)
        .filter((u): u is string => !!u)
    ),
  ]

  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const passengerUuidById = new Map((passengers ?? []).map((p) => [p.id, p.uuid]))
  const driverUuidById = new Map((drivers ?? []).map((d) => [d.id, d.uuid]))

  return trips.map((t) => {
    const passengerUuid = t.passenger_id ? passengerUuidById.get(t.passenger_id) : null
    const driverUuid = t.driver_id ? driverUuidById.get(t.driver_id) : null
    return {
      tripId: t.id,
      time: t.appointment_time_only,
      passengerName:
        (passengerUuid && nameByUuid.get(passengerUuid)) || "Unknown passenger",
      driverName: (driverUuid && nameByUuid.get(driverUuid)) || null,
      destinationName: t.destination_name,
      status: t.trip_status,
    }
  })
}

export type TripsTrendPoint = { date: string; count: number }

export type TripsTrendResult = {
  points: TripsTrendPoint[]
  /** When the window has no data at all, the actual min/max appointment_date
   * in this org's trips — lets the UI explain *why* it's empty instead of
   * just saying "no data available" (the bug on the old Flutter dashboard:
   * a fixed "past 30 days" window with 53 trips outside it, and no
   * indication of where the data actually was). */
  dataRange: { min: string; max: string } | null
}

export async function getTripsTrend(
  orgId: number,
  windowDays: 7 | 30 | 90
): Promise<TripsTrendResult> {
  const supabase = await createClient()
  const { dateStr: todayStr } = serverToday()
  const start = new Date(todayStr)
  start.setUTCDate(start.getUTCDate() - (windowDays - 1))
  const startStr = start.toISOString().slice(0, 10)

  const { data } = await supabase
    .from("trips")
    .select("appointment_date")
    .eq("org_id", orgId)
    .gte("appointment_date", startStr)
    .lte("appointment_date", todayStr)
    .not("appointment_date", "is", null)

  const counts = new Map<string, number>()
  for (const row of data ?? []) {
    if (!row.appointment_date) continue
    counts.set(row.appointment_date, (counts.get(row.appointment_date) ?? 0) + 1)
  }

  const points: TripsTrendPoint[] = []
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(start)
    d.setUTCDate(d.getUTCDate() + i)
    const key = d.toISOString().slice(0, 10)
    points.push({ date: key, count: counts.get(key) ?? 0 })
  }

  const hasData = points.some((p) => p.count > 0)
  let dataRange: { min: string; max: string } | null = null

  if (!hasData) {
    const [{ data: minRow }, { data: maxRow }] = await Promise.all([
      supabase
        .from("trips")
        .select("appointment_date")
        .eq("org_id", orgId)
        .not("appointment_date", "is", null)
        .order("appointment_date", { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("trips")
        .select("appointment_date")
        .eq("org_id", orgId)
        .not("appointment_date", "is", null)
        .order("appointment_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])
    if (minRow?.appointment_date && maxRow?.appointment_date) {
      dataRange = { min: minRow.appointment_date, max: maxRow.appointment_date }
    }
  }

  return { points, dataRange }
}

export type TripsByDriverPoint = { driverId: number; driverName: string; count: number }

export async function getTripsByDriver(
  orgId: number,
  windowDays: 7 | 30 | 90
): Promise<TripsByDriverPoint[]> {
  const supabase = await createClient()
  const { dateStr: todayStr } = serverToday()
  const start = new Date(todayStr)
  start.setUTCDate(start.getUTCDate() - (windowDays - 1))
  const startStr = start.toISOString().slice(0, 10)

  const { data: trips } = await supabase
    .from("trips")
    .select("driver_id")
    .eq("org_id", orgId)
    .gte("appointment_date", startStr)
    .lte("appointment_date", todayStr)
    .not("driver_id", "is", null)

  if (!trips || trips.length === 0) return []

  const tripCountByDriverId = new Map<number, number>()
  for (const t of trips) {
    if (t.driver_id == null) continue
    tripCountByDriverId.set(t.driver_id, (tripCountByDriverId.get(t.driver_id) ?? 0) + 1)
  }

  const driverIds = [...tripCountByDriverId.keys()]
  const { data: drivers } = await supabase
    .from("drivers")
    .select("id, uuid")
    .in("id", driverIds)

  const uuids = [...new Set((drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const uuidByDriverId = new Map((drivers ?? []).map((d) => [d.id, d.uuid]))

  return [...tripCountByDriverId.entries()]
    .map(([driverId, count]) => {
      const uuid = uuidByDriverId.get(driverId)
      const name = (uuid && nameByUuid.get(uuid)) || `Driver #${driverId}`
      return { driverId, driverName: name, count }
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
}
