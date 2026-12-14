import "server-only"

import { billableMiles } from "@/lib/billing/bill"
import { getPassengerDetail, type PassengerDetail } from "@/lib/data/passengers"
import { createClient } from "@/lib/supabase/server"
import type { TripStatus } from "@/lib/supabase/database.types"

export type PassengerTrip = {
  id: number
  tripNumber: string
  date: string | null
  time: string | null
  status: TripStatus | null
  pickup: string
  dropoff: string
  driverId: number | null
  driverName: string | null
  fundingSource: string | null
  miles: number
}

export type PassengerProfile = {
  detail: PassengerDetail
  extra: {
    homeAddress: string | null
    homeAddress2: string | null
    county: string | null
    dropOffAddress: string | null
    dropOffPhone: string | null
  }
  stats: { total: number; completed: number; cancelled: number; upcoming: number; miles: number; last30: number }
  upcoming: PassengerTrip[]
  recent: PassengerTrip[]
  /** Most-used destinations, by how many trips went there. */
  places: Array<{ address: string; trips: number }>
  fundingSources: Array<{ name: string; trips: number }>
}

function addressLine(json: unknown): string {
  if (!json || typeof json !== "object" || Array.isArray(json)) return "—"
  const j = json as Record<string, unknown>
  const parts = [j.street, j.city, j.state, j.zipcode].map((v) => String(v ?? "").trim()).filter(Boolean)
  return parts.length > 0 ? parts.join(", ") : "—"
}

function topCounts(values: string[], limit: number) {
  const counts = new Map<string, number>()
  for (const v of values) if (v && v !== "—") counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
}

const TRIP_LIMIT = 500

/** Everything the passenger profile page shows; null when the passenger isn't in this org. */
export async function getPassengerProfile(
  orgId: number,
  passengerId: number,
  today: string
): Promise<PassengerProfile | null> {
  const supabase = await createClient()
  const [detail, { data: extra }, { data: trips }] = await Promise.all([
    getPassengerDetail(orgId, passengerId),
    supabase
      .from("passengers")
      .select("home_address, home_address_2, county, drop_off_address, drop_off_phone")
      .eq("org_id", orgId)
      .eq("id", passengerId)
      .maybeSingle(),
    supabase
      .from("trips")
      .select("id, trip_number, trip_date, trip_time_only, trip_status, pick_up_address, drop_off_address, driver_id, funding_source, mileage")
      .eq("org_id", orgId)
      .eq("passenger_id", passengerId)
      .order("trip_date", { ascending: false, nullsFirst: false })
      .order("trip_time_only", { ascending: false })
      .limit(TRIP_LIMIT),
  ])
  if (!detail) return null
  const rows = trips ?? []

  const driverIds = [...new Set(rows.map((r) => r.driver_id).filter((id): id is number => id != null))]
  const sourceIds = [...new Set(rows.map((r) => r.funding_source).filter((id): id is number => id != null))]
  const [{ data: drivers }, { data: sources }] = await Promise.all([
    driverIds.length
      ? supabase.from("drivers").select("id, uuid").eq("org_id", orgId).in("id", driverIds)
      : Promise.resolve({ data: [] as Array<{ id: number; uuid: string | null }> }),
    sourceIds.length
      ? supabase.from("funding_sources").select("id, name").eq("org_id", orgId).in("id", sourceIds)
      : Promise.resolve({ data: [] as Array<{ id: number; name: string | null }> }),
  ])
  const uuids = (drivers ?? []).map((d) => d.uuid).filter((u): u is string => Boolean(u))
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] as Array<{ uuid: string | null; name: string | null }> }
  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name?.trim() || null]))
  const driverName = new Map((drivers ?? []).map((d) => [d.id, (d.uuid && nameByUuid.get(d.uuid)) || `Driver #${d.id}`]))
  const sourceName = new Map((sources ?? []).map((s) => [s.id, s.name?.trim() || `Source #${s.id}`]))

  const all: PassengerTrip[] = rows.map((r) => ({
    id: r.id,
    tripNumber: r.trip_number || String(r.id),
    date: r.trip_date,
    time: r.trip_time_only,
    status: r.trip_status,
    pickup: addressLine(r.pick_up_address),
    dropoff: addressLine(r.drop_off_address),
    driverId: r.driver_id,
    driverName: r.driver_id ? (driverName.get(r.driver_id) ?? null) : null,
    fundingSource: r.funding_source ? (sourceName.get(r.funding_source) ?? null) : null,
    miles: billableMiles(r.mileage),
  }))

  const isOpen = (t: PassengerTrip) => t.status !== "completed" && t.status !== "cancelled"
  const upcoming = all
    .filter((t) => t.date != null && t.date >= today && isOpen(t))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || (a.time ?? "").localeCompare(b.time ?? ""))
  const recent = all.filter((t) => !upcoming.includes(t)).slice(0, 10)
  const monthAgo = new Date(`${today}T00:00:00Z`)
  monthAgo.setUTCDate(monthAgo.getUTCDate() - 29)
  const since = monthAgo.toISOString().slice(0, 10)

  return {
    detail,
    extra: {
      homeAddress: extra?.home_address?.trim() || null,
      homeAddress2: extra?.home_address_2?.trim() || null,
      county: extra?.county?.trim() || null,
      dropOffAddress: extra?.drop_off_address?.trim() || null,
      dropOffPhone: extra?.drop_off_phone?.trim() || null,
    },
    stats: {
      total: all.length,
      completed: all.filter((t) => t.status === "completed").length,
      cancelled: all.filter((t) => t.status === "cancelled").length,
      upcoming: upcoming.length,
      miles: Math.round(all.filter((t) => t.status === "completed").reduce((s, t) => s + t.miles, 0) * 10) / 10,
      last30: all.filter((t) => t.date != null && t.date >= since && t.date <= today).length,
    },
    upcoming: upcoming.slice(0, 8),
    recent,
    places: topCounts(all.map((t) => t.dropoff), 5).map(([address, n]) => ({ address, trips: n })),
    fundingSources: topCounts(all.map((t) => t.fundingSource ?? ""), 5).map(([name, n]) => ({ name, trips: n })),
  }
}
