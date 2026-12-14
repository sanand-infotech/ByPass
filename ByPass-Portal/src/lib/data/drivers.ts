import "server-only"

import { createClient } from "@/lib/supabase/server"
import type { BloodGroup, TripStatus } from "@/lib/supabase/database.types"
import { driversOnShiftNow, driverStatus, expiryState, type DriverStatus } from "@/lib/drivers/list"
import type { ExpiryState } from "@/lib/vehicles/history"

export type DriverListItem = {
  id: number
  uuid: string | null
  name: string | null
  email: string | null
  mobile: string | null
  status: DriverStatus
  isInactive: boolean
  onBreak: boolean
  licence: ExpiryState | null
  licenceExpiry: string | null
  /** Vehicles currently assigned to this driver (vehicles.driver_id). */
  vehicles: string[]
  /** Documents + vehicle paperwork waiting for office review. */
  docsPending: number
  tripsToday: number
  hasLocation: boolean
  // Legacy dispatch counters carried over from the Flutter console.
  on: string | null
  mte: string | null
  me: string | null
  underperformed: string | null
  run: string | null
  lastEvent: string | null
  nextEvent: string | null
}

// The whole org's driver list loads at once (no pagination in the Flutter
// original either); the extra lookups run in parallel and each one only
// selects the columns it needs.
export async function getDrivers(orgId: number): Promise<DriverListItem[]> {
  const supabase = await createClient()
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const since = new Date(now.getTime() - 48 * 3_600_000).toISOString()

  const { data: rows } = await supabase
    .from("drivers")
    .select(
      "id, uuid, on, mte, me, underperformed, run, last_event, next_event, is_inactive, on_break, license_expiry_date, last_location"
    )
    .eq("org_id", orgId)

  if (!rows || rows.length === 0) return []

  const uuids = [...new Set(rows.map((r) => r.uuid).filter((u): u is string => !!u))]
  const [{ data: users }, { data: vehicles }, { data: docs }, { data: paperwork }, { data: trips }, { data: pulls }] =
    await Promise.all([
      uuids.length
        ? supabase.from("users").select("uuid, name, email, mobile").in("uuid", uuids)
        : Promise.resolve({ data: [] as { uuid: string | null; name: string | null; email: string | null; mobile: string | null }[] }),
      supabase.from("vehicles").select("driver_id, name, license_plate").eq("org_id", orgId).not("driver_id", "is", null).not("in_active", "is", true),
      supabase.from("driver_documents").select("driver_id").eq("org_id", orgId).in("review_status", ["submitted", "change_requested"]),
      supabase.from("driver_vehicle_details").select("driver_id").eq("org_id", orgId).in("review_status", ["submitted", "change_requested"]),
      supabase.from("trips").select("driver_id").eq("org_id", orgId).eq("appointment_date", today).not("driver_id", "is", null).neq("trip_status", "cancelled").limit(5000),
      supabase.from("pull_in_out_history").select("driver_id, pull_type, time").eq("org_id", orgId).gte("time", since).limit(5000),
    ])

  const userByUuid = new Map((users ?? []).map((u) => [u.uuid, u]))
  const vehiclesByDriver = new Map<number, string[]>()
  for (const v of vehicles ?? []) {
    if (v.driver_id == null) continue
    const label = v.name || v.license_plate || "Vehicle"
    vehiclesByDriver.set(v.driver_id, [...(vehiclesByDriver.get(v.driver_id) ?? []), label])
  }
  const tally = (list: { driver_id: number | null }[] | null) => {
    const m = new Map<number, number>()
    for (const r of list ?? []) if (r.driver_id != null) m.set(r.driver_id, (m.get(r.driver_id) ?? 0) + 1)
    return m
  }
  const docsByDriver = tally(docs)
  const paperworkByDriver = tally(paperwork)
  const tripsByDriver = tally(trips)
  const onShift = driversOnShiftNow(pulls ?? [], now)

  return rows
    .map((r) => {
      const u = r.uuid ? userByUuid.get(r.uuid) : null
      const isInactive = !!r.is_inactive
      const onBreak = !!r.on_break
      return {
        id: r.id,
        uuid: r.uuid,
        name: u?.name ?? null,
        email: u?.email ?? null,
        mobile: u?.mobile ?? null,
        status: driverStatus({ isInactive, onBreak, onShift: onShift.has(r.id) }),
        isInactive,
        onBreak,
        licence: expiryState(r.license_expiry_date, now),
        licenceExpiry: r.license_expiry_date,
        vehicles: vehiclesByDriver.get(r.id) ?? [],
        docsPending: (docsByDriver.get(r.id) ?? 0) + (paperworkByDriver.get(r.id) ?? 0),
        tripsToday: tripsByDriver.get(r.id) ?? 0,
        hasLocation: !!r.last_location,
        on: r.on,
        mte: r.mte,
        me: r.me,
        underperformed: r.underperformed,
        run: r.run,
        lastEvent: r.last_event,
        nextEvent: r.next_event,
      }
    })
    .sort((a, b) => (a.name ?? "~").localeCompare(b.name ?? "~"))
}

export type DriverAddress = { street: string; city: string; state: string; zipcode: string } | null

export type DriverDetail = {
  id: number
  uuid: string | null
  firstName: string
  lastName: string
  email: string | null
  mobile: string | null
  clientCode: string | null
  comment: string | null
  dob: string | null
  address: DriverAddress
  bloodGroup: BloodGroup | null
  organDonor: boolean
  emergencyContactName: string | null
  emergencyContactNumber: string | null
  licenseNo: string | null
  licenseClass: string | null
  licenseIssueDate: string | null
  licenseExpiryDate: string | null
  pullOutTime: string | null // "HH:MM"
  pullInTime: string | null
}

/** Mirrors splitName() in the Flutter app (import_trips_model.dart): split
 * on the first space, everything after is the "last name" — fragile for
 * multi-word names, replicated faithfully rather than guessing a better rule
 * the original app doesn't actually use. */
function splitName(name: string | null): { firstName: string; lastName: string } {
  const trimmed = (name ?? "").trim()
  if (!trimmed) return { firstName: "", lastName: "" }
  const idx = trimmed.indexOf(" ")
  if (idx === -1) return { firstName: trimmed, lastName: "" }
  return { firstName: trimmed.slice(0, idx), lastName: trimmed.slice(idx + 1) }
}

/** pull_out_time/pull_in_time are `timestamptz` but only the hour/minute are
 * meaningful — both this read path and the write path in
 * actions/drivers.ts anchor them to a fixed UTC date (2024-01-01) and
 * always read/write via UTC getters/Date.UTC, so the round trip is
 * timezone-independent regardless of what timezone the Node process runs
 * in. (The Flutter original anchors to a local, non-UTC DateTime instead —
 * fine there since it's read back by the same process; a server has no
 * single "local" to rely on, so this port picks UTC throughout.) */
function timeToHHMM(ts: string | null): string | null {
  if (!ts) return null
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return null
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`
}

export async function getDriverDetail(orgId: number, id: number): Promise<DriverDetail | null> {
  const supabase = await createClient()

  const { data: r } = await supabase
    .from("drivers")
    .select(
      "id, uuid, client_code, comment, dob, blood_group, organ_donor, emergency_contact_name, emergency_contact_number, license_no, license_class, license_issue_date, license_expiry_date, pull_out_time, pull_in_time"
    )
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle()

  if (!r) return null

  const { data: user } = r.uuid
    ? await supabase.from("users").select("name, email, mobile, address").eq("uuid", r.uuid).maybeSingle()
    : { data: null }

  const { firstName, lastName } = splitName(user?.name ?? null)
  const addr = user?.address as DriverAddress | null

  return {
    id: r.id,
    uuid: r.uuid,
    firstName,
    lastName,
    email: user?.email ?? null,
    mobile: user?.mobile ?? null,
    clientCode: r.client_code,
    comment: r.comment,
    dob: r.dob,
    address: addr && typeof addr === "object" ? addr : null,
    bloodGroup: r.blood_group,
    organDonor: !!r.organ_donor,
    emergencyContactName: r.emergency_contact_name,
    emergencyContactNumber: r.emergency_contact_number,
    licenseNo: r.license_no,
    licenseClass: r.license_class,
    licenseIssueDate: r.license_issue_date,
    licenseExpiryDate: r.license_expiry_date,
    pullOutTime: timeToHHMM(r.pull_out_time),
    pullInTime: timeToHHMM(r.pull_in_time),
  }
}

export type DriverPastTrip = {
  id: number
  tripNumber: string
  appointmentDate: string | null
  tripStatus: TripStatus | null
}

/** Mirrors HistoryTripsController.getPast10TripsForDriver — a separate,
 * independent query from the driver row itself. */
export async function getPast10TripsForDriver(
  orgId: number,
  driverId: number
): Promise<DriverPastTrip[]> {
  const supabase = await createClient()

  const { data } = await supabase
    .from("trips")
    .select("id, trip_number, appointment_date, trip_status")
    .eq("org_id", orgId)
    .eq("driver_id", driverId)
    .order("appointment_date", { ascending: false })
    .limit(10)

  return (data ?? []).map((t) => ({
    id: t.id,
    tripNumber: t.trip_number ?? "",
    appointmentDate: t.appointment_date,
    tripStatus: t.trip_status,
  }))
}
