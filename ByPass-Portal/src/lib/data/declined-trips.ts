import "server-only"

import { createClient } from "@/lib/supabase/server"
import type { SpaceType, TripStatus } from "@/lib/supabase/database.types"
import type { TripAddress } from "@/lib/data/trips"

export const DECLINED_TRIPS_PAGE_SIZE = 50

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

export type DeclinedTripItem = {
  /** trips_cancelled_by_users.id — the row this screen's actions resolve. */
  id: number
  /** trips.id — the REAL trip id. The Flutter app's assign/cancel actions
   * pass `id` (the trips_cancelled_by_users row id) where they should pass
   * this value, so `UPDATE trips WHERE id = ...` silently matches 0 or the
   * wrong row. Fixed here — this port's actions use tripId, not id. */
  tripId: number
  createdAt: string
  reason: string | null
  isResolved: boolean
  cancelledByDriverId: number | null
  cancelledByDriverName: string | null
  acceptedByDriverId: number | null
  acceptedByDriverName: string | null
  tripNumber: string
  tripDate: string | null
  tripTimeOnly: string | null
  appointmentDate: string | null
  appointmentTimeOnly: string | null
  pickUpAddress: TripAddress
  dropOffAddress: TripAddress
  tripStatus: TripStatus | null
  spaceType: SpaceType | null
  fundingSourceName: string | null
}

export type DeclinedTripsFilters = {
  startDate: string
  endDate: string
  unresolvedOnly: boolean
  cancelledByDriverId?: number
  acceptedByDriverId?: number
}

export type DeclinedTripsPage = { items: DeclinedTripItem[]; hasMore: boolean }

export async function getDeclinedTrips(
  orgId: number,
  filters: DeclinedTripsFilters,
  page: number
): Promise<DeclinedTripsPage> {
  const supabase = await createClient()
  const from = (page - 1) * DECLINED_TRIPS_PAGE_SIZE
  const to = page * DECLINED_TRIPS_PAGE_SIZE - 1

  let query = supabase
    .from("trips_cancelled_by_users")
    .select("id, created_at, reason, is_resolved, cancelled_by, accepted_by, trip_id")
    .eq("org_id", orgId)
    .gte("created_at", `${filters.startDate}T00:00:00`)
    .lte("created_at", `${filters.endDate}T23:59:59.999`)

  if (filters.unresolvedOnly) query = query.eq("is_resolved", false)
  if (filters.cancelledByDriverId) query = query.eq("cancelled_by", filters.cancelledByDriverId)
  if (filters.acceptedByDriverId) query = query.eq("accepted_by", filters.acceptedByDriverId)

  const { data: rows } = await query.range(from, to)
  if (!rows || rows.length === 0) return { items: [], hasMore: false }

  const tripIds = [...new Set(rows.map((r) => r.trip_id).filter((v): v is number => v != null))]
  const driverIds = [
    ...new Set(
      [...rows.map((r) => r.cancelled_by), ...rows.map((r) => r.accepted_by)].filter(
        (v): v is number => v != null
      )
    ),
  ]

  const [{ data: trips }, { data: drivers }] = await Promise.all([
    tripIds.length
      ? supabase
          .from("trips")
          .select(
            "id, trip_number, trip_date, trip_time_only, appointment_date, appointment_time_only, pick_up_address, drop_off_address, trip_status, space_type, funding_source"
          )
          .in("id", tripIds)
      : Promise.resolve({ data: [] }),
    driverIds.length
      ? supabase.from("drivers").select("id, uuid").in("id", driverIds)
      : Promise.resolve({ data: [] }),
  ])

  const fundingSourceIds = [...new Set((trips ?? []).map((t) => t.funding_source).filter((v): v is number => v != null))]
  const { data: fundingSources } = fundingSourceIds.length
    ? await supabase.from("funding_sources").select("id, name").in("id", fundingSourceIds)
    : { data: [] }

  const uuids = [...new Set((drivers ?? []).map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const driverUuidById = new Map((drivers ?? []).map((d) => [d.id, d.uuid]))
  const tripById = new Map((trips ?? []).map((t) => [t.id, t]))
  const fundingSourceNameById = new Map((fundingSources ?? []).map((f) => [f.id, f.name]))

  const items: DeclinedTripItem[] = rows
    .filter((r) => r.trip_id != null && tripById.has(r.trip_id))
    .map((r) => {
      const trip = tripById.get(r.trip_id as number)!
      const cancelledUuid = r.cancelled_by ? driverUuidById.get(r.cancelled_by) : null
      const acceptedUuid = r.accepted_by ? driverUuidById.get(r.accepted_by) : null
      return {
        id: r.id,
        tripId: trip.id,
        createdAt: r.created_at,
        reason: r.reason,
        isResolved: !!r.is_resolved,
        cancelledByDriverId: r.cancelled_by,
        cancelledByDriverName: (cancelledUuid && nameByUuid.get(cancelledUuid)) || null,
        acceptedByDriverId: r.accepted_by,
        acceptedByDriverName: (acceptedUuid && nameByUuid.get(acceptedUuid)) || null,
        tripNumber: trip.trip_number ?? "",
        tripDate: trip.trip_date,
        tripTimeOnly: trip.trip_time_only,
        appointmentDate: trip.appointment_date,
        appointmentTimeOnly: trip.appointment_time_only,
        pickUpAddress: parseAddress(trip.pick_up_address),
        dropOffAddress: parseAddress(trip.drop_off_address),
        tripStatus: trip.trip_status,
        spaceType: trip.space_type,
        fundingSourceName: trip.funding_source ? fundingSourceNameById.get(trip.funding_source) ?? null : null,
      }
    })

  return { items, hasMore: rows.length === DECLINED_TRIPS_PAGE_SIZE }
}
