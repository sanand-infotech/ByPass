import "server-only"

import { createClient } from "@/lib/supabase/server"
import type { TripStatus, TripType, TripWay } from "@/lib/supabase/database.types"
import type { TripAddress } from "@/lib/data/trips"

// Ports HistoryTripsController.getHistoryTrips — Trips History only ever
// shows trip_status = 'completed' (hardcoded in the Flutter app, not a
// filter option), one calendar day at a time (OR across the same four date
// columns Trips itself uses, no legacy-null fallback here — that fallback
// is specific to the day-view Trips query, not this one), newest first.
export const TRIP_HISTORY_PAGE_SIZE = 50

export type TripHistoryItem = {
  id: number
  tripNumber: string
  tripType: TripType | null
  tripWay: TripWay | null
  tripStatus: TripStatus | null
  passengerId: number | null
  passengerName: string | null
  driverId: number | null
  driverName: string | null
  pickUpAddress: TripAddress
  dropOffAddress: TripAddress
  tripDate: string | null
  tripTimeOnly: string | null
  appointmentDate: string | null
  appointmentTimeOnly: string | null
  fundingSourceName: string | null
}

function parseAddress(json: unknown): TripAddress {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null
  const j = json as Record<string, unknown>
  return {
    street: String(j.street ?? ""),
    city: String(j.city ?? ""),
    state: String(j.state ?? ""),
    zipcode: String(j.zipcode ?? ""),
  }
}

export type TripHistoryPage = { trips: TripHistoryItem[]; hasMore: boolean }

export async function getTripsHistory(
  orgId: number,
  dateStr: string,
  page: number,
  toDateStr: string = dateStr
): Promise<TripHistoryPage> {
  const supabase = await createClient()
  const from = (page - 1) * TRIP_HISTORY_PAGE_SIZE
  const to = page * TRIP_HISTORY_PAGE_SIZE - 1

  const { data: rows } = await supabase
    .from("trips")
    .select(
      "id, trip_number, trip_type, trip_way, trip_status, passenger_id, driver_id, pick_up_address, drop_off_address, trip_date, trip_time_only, appointment_date, appointment_time_only, funding_source"
    )
    .eq("org_id", orgId)
    .eq("trip_status", "completed")
    .or(
      ["trip_date", "appointment_date", "return_trip_date", "return_appointment_date"]
        .map((c) => (dateStr === toDateStr ? `${c}.eq.${dateStr}` : `and(${c}.gte.${dateStr},${c}.lte.${toDateStr})`))
        .join(",")
    )
    .order("appointment_date", { ascending: false })
    .order("appointment_time_only", { ascending: false, nullsFirst: false })
    .range(from, to)

  if (!rows || rows.length === 0) return { trips: [], hasMore: false }

  const passengerIds = [...new Set(rows.map((r) => r.passenger_id).filter((v): v is number => v != null))]
  const driverIds = [...new Set(rows.map((r) => r.driver_id).filter((v): v is number => v != null))]
  const fundingSourceIds = [...new Set(rows.map((r) => r.funding_source).filter((v): v is number => v != null))]

  const [{ data: passengers }, { data: drivers }, { data: fundingSources }] = await Promise.all([
    passengerIds.length
      ? supabase.from("passengers").select("id, uuid").in("id", passengerIds)
      : Promise.resolve({ data: [] }),
    driverIds.length
      ? supabase.from("drivers").select("id, uuid").in("id", driverIds)
      : Promise.resolve({ data: [] }),
    fundingSourceIds.length
      ? supabase.from("funding_sources").select("id, name").in("id", fundingSourceIds)
      : Promise.resolve({ data: [] }),
  ])

  const uuids = [
    ...new Set([...(passengers ?? []), ...(drivers ?? [])].map((r) => r.uuid).filter((u): u is string => !!u)),
  ]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const passengerUuidById = new Map((passengers ?? []).map((p) => [p.id, p.uuid]))
  const driverUuidById = new Map((drivers ?? []).map((d) => [d.id, d.uuid]))
  const fundingSourceNameById = new Map((fundingSources ?? []).map((f) => [f.id, f.name]))

  const trips: TripHistoryItem[] = rows.map((r) => {
    const passengerUuid = r.passenger_id ? passengerUuidById.get(r.passenger_id) : null
    const driverUuid = r.driver_id ? driverUuidById.get(r.driver_id) : null
    return {
      id: r.id,
      tripNumber: r.trip_number ?? "",
      tripType: r.trip_type,
      tripWay: r.trip_way,
      tripStatus: r.trip_status,
      passengerId: r.passenger_id,
      passengerName: (passengerUuid && nameByUuid.get(passengerUuid)) || null,
      driverId: r.driver_id,
      driverName: (driverUuid && nameByUuid.get(driverUuid)) || null,
      pickUpAddress: parseAddress(r.pick_up_address),
      dropOffAddress: parseAddress(r.drop_off_address),
      tripDate: r.trip_date,
      tripTimeOnly: r.trip_time_only,
      appointmentDate: r.appointment_date,
      appointmentTimeOnly: r.appointment_time_only,
      fundingSourceName: r.funding_source ? fundingSourceNameById.get(r.funding_source) ?? null : null,
    }
  })

  return { trips, hasMore: rows.length === TRIP_HISTORY_PAGE_SIZE }
}
