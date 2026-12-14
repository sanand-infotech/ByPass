import "server-only"

import { createClient } from "@/lib/supabase/server"
import type { TripStatus } from "@/lib/supabase/database.types"

export type PassengerAddress = { street: string; city: string; state: string; zipcode: string } | null

export type PassengerListItem = {
  id: number
  uuid: string | null
  name: string | null
  dob: string | null
  email: string | null
  mobile: string | null
  address: PassengerAddress
  clientCode: string | null
  isActive: boolean
  /** Trips with an appointment in the last 30 days (not cancelled). */
  tripsLast30: number
  /** Next pending trip from today on. */
  nextTrip: { date: string; time: string | null } | null
  lastTripDate: string | null
}

/** Mirrors PassengerController.getAllPassengers / the Disabled Passengers
 * page — is_active true/false, two different views of the same table, no
 * sort or pagination in the Flutter original either. */
export async function getPassengers(
  orgId: number,
  isActive: boolean
): Promise<PassengerListItem[]> {
  const supabase = await createClient()

  const { data: rows } = await supabase
    .from("passengers")
    .select("id, uuid, dob, client_code, is_active")
    .eq("org_id", orgId)
    .eq("is_active", isActive)

  if (!rows || rows.length === 0) return []

  const uuids = [...new Set(rows.map((r) => r.uuid).filter((u): u is string => !!u))]
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10)
  const [{ data: users }, { data: trips }] = await Promise.all([
    uuids.length
      ? supabase.from("users").select("uuid, name, email, mobile, address").in("uuid", uuids)
      : Promise.resolve({ data: [] as { uuid: string | null; name: string | null; email: string | null; mobile: string | null; address: unknown }[] }),
    // Recent and upcoming trips for the activity columns (one query for the whole list).
    supabase
      .from("trips")
      .select("passenger_id, appointment_date, appointment_time_only, trip_status")
      .eq("org_id", orgId)
      .gte("appointment_date", since)
      .neq("trip_status", "cancelled")
      .order("appointment_date", { ascending: true })
      .limit(10000),
  ])
  const userByUuid = new Map((users ?? []).map((u) => [u.uuid, u]))
  const stats = new Map<number, { last30: number; next: { date: string; time: string | null } | null; last: string | null }>()
  for (const t of trips ?? []) {
    if (t.passenger_id == null || !t.appointment_date) continue
    const s = stats.get(t.passenger_id) ?? { last30: 0, next: null, last: null }
    if (t.appointment_date <= today) {
      s.last30++
      if (!s.last || t.appointment_date > s.last) s.last = t.appointment_date
    }
    if (t.appointment_date >= today && t.trip_status === "pending" && !s.next) {
      s.next = { date: t.appointment_date, time: t.appointment_time_only }
    }
    stats.set(t.passenger_id, s)
  }

  return rows.map((r) => {
    const u = r.uuid ? userByUuid.get(r.uuid) : null
    const addr = u?.address as PassengerAddress | null
    const st = stats.get(r.id)
    return {
      tripsLast30: st?.last30 ?? 0,
      nextTrip: st?.next ?? null,
      lastTripDate: st?.last ?? null,
      id: r.id,
      uuid: r.uuid,
      name: u?.name ?? null,
      dob: r.dob,
      email: u?.email ?? null,
      mobile: u?.mobile ?? null,
      address: addr && typeof addr === "object" ? addr : null,
      clientCode: r.client_code,
      isActive: !!r.is_active,
    }
  })
}

export type PassengerDetail = {
  id: number
  uuid: string | null
  firstName: string
  lastName: string
  email: string | null
  mobile: string | null
  clientCode: string | null
  comment: string | null
  dob: string | null
  address: PassengerAddress
  isActive: boolean
}

function splitName(name: string | null): { firstName: string; lastName: string } {
  const trimmed = (name ?? "").trim()
  if (!trimmed) return { firstName: "", lastName: "" }
  const idx = trimmed.indexOf(" ")
  if (idx === -1) return { firstName: trimmed, lastName: "" }
  return { firstName: trimmed.slice(0, idx), lastName: trimmed.slice(idx + 1) }
}

export async function getPassengerDetail(orgId: number, id: number): Promise<PassengerDetail | null> {
  const supabase = await createClient()

  const { data: r } = await supabase
    .from("passengers")
    .select("id, uuid, dob, client_code, comment, is_active")
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle()

  if (!r) return null

  const { data: user } = r.uuid
    ? await supabase.from("users").select("name, email, mobile, address").eq("uuid", r.uuid).maybeSingle()
    : { data: null }

  const { firstName, lastName } = splitName(user?.name ?? null)
  const addr = user?.address as PassengerAddress | null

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
    isActive: !!r.is_active,
  }
}

export type PassengerPastTrip = {
  id: number
  tripNumber: string
  appointmentDate: string | null
  tripStatus: TripStatus | null
}

export async function getPast10TripsForPassenger(
  orgId: number,
  passengerId: number
): Promise<PassengerPastTrip[]> {
  const supabase = await createClient()

  const { data } = await supabase
    .from("trips")
    .select("id, trip_number, appointment_date, trip_status")
    .eq("org_id", orgId)
    .eq("passenger_id", passengerId)
    .order("appointment_date", { ascending: false })
    .limit(10)

  return (data ?? []).map((t) => ({
    id: t.id,
    tripNumber: t.trip_number ?? "",
    appointmentDate: t.appointment_date,
    tripStatus: t.trip_status,
  }))
}
