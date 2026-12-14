import "server-only"

import { createClient } from "@/lib/supabase/server"
import type { SpaceType, TripStatus, TripType, TripWay } from "@/lib/supabase/database.types"
import type { TripAddress } from "@/lib/data/trips"
import { estimatedRevenue, statusGroup, type StatusGroup } from "@/lib/dispatch/metrics"
import { getDispatchRules, getFundingSourceRules, ratesForSource } from "@/lib/data/dispatch-settings"
import { activeProfiles, getSourceBillingProfiles } from "@/lib/data/source-billing"
import { profileChargeForRow } from "@/lib/billing/source-profile"

// Ports ScheduleController.getAllSchedules — a DIFFERENT query from the
// Trips screen's day view, not the same query reused:
//  - matches ONLY appointment_date (exact eq), not an OR across all four
//    date columns the way Trips does
//  - status is an allow-list (pending, completed, pickedUp, dropping,
//    droppedOff, started), excluding cancelled UNLESS showCancelled is on
//  - optional driver_id filter
//  - no pagination — the whole day's (filtered) rows come back at once
const OPEN_STATUSES: TripStatus[] = [
  "pending",
  "completed",
  "pickedUp",
  "dropping",
  "droppedOff",
  "started",
]

export type ScheduleTripItem = {
  id: number
  tripNumber: string
  /** yyyy-mm-dd: the day the trip runs (Schedule can show a date range). */
  appointmentDate: string | null
  tripType: TripType | null
  tripWay: TripWay | null
  spaceType: SpaceType | null
  tripStatus: TripStatus | null
  apptCompleted: boolean
  locationVerifiedByUser: boolean
  pickupLat: number | null
  pickupLon: number | null
  dropLat: number | null
  dropLon: number | null
  passengerId: number | null
  passengerName: string | null
  driverId: number | null
  driverName: string | null
  pickUpAddress: TripAddress
  dropOffAddress: TripAddress
  tripTimeOnly: string | null
  appointmentTimeOnly: string | null
  returnTripTimeOnly: string | null
  returnAppointmentTimeOnly: string | null
  fundingSourceName: string | null
  customerMiles: number
  pickUpOtp: string | null
  returnPickUpOtp: string | null
  /** Unassigned / assigned / will call / in progress / completed / cancelled. */
  group: StatusGroup
  /** Fixed charge + billable miles × rate (trip rates, else the org's default rates). */
  estRevenue: number
}

export function parseAddress(json: unknown): TripAddress {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null
  const j = json as Record<string, unknown>
  return {
    street: String(j.street ?? ""),
    city: String(j.city ?? ""),
    state: String(j.state ?? ""),
    zipcode: String(j.zipcode ?? ""),
  }
}

export function parseLatLon(s: string | null) {
  if (!s) return { lat: null, lon: null }
  const [latStr, lonStr] = s.split(",")
  const lat = Number(latStr)
  const lon = Number(lonStr)
  return {
    lat: Number.isFinite(lat) && lat !== 0 ? lat : null,
    lon: Number.isFinite(lon) && lon !== 0 ? lon : null,
  }
}

function parseMileageLeg(json: unknown) {
  if (!json || typeof json !== "object" || Array.isArray(json)) return 0
  const j = json as Record<string, unknown>
  return Number((j as Record<string, unknown>).customer_miles ?? 0) || 0
}

/** Most trips one Schedule view loads; a long range shows the earliest ones. */
export const SCHEDULE_LIMIT = 1000

export async function getScheduleTrips(
  orgId: number,
  range: { from: string; to: string },
  driverId: number | undefined,
  showCancelled: boolean
): Promise<ScheduleTripItem[]> {
  const supabase = await createClient()
  const statuses = showCancelled ? [...OPEN_STATUSES, "cancelled" as TripStatus] : OPEN_STATUSES

  let query = supabase
    .from("trips")
    .select(
      "id, trip_number, appointment_date, trip_type, trip_way, space_type, trip_status, appt_completed, location_verified_by_user, pickup_latlong, drop_latlong, passenger_id, driver_id, pick_up_address, drop_off_address, trip_time_only, appointment_time_only, return_trip_time_only, return_appointment_time_only, funding_source, mileage, pick_up_otp, return_pick_up_otp, charges_per_mile, fixed_charges, wheel_chair, extra_passengers"
    )
    .eq("org_id", orgId)
    .gte("appointment_date", range.from)
    .lte("appointment_date", range.to)
    .in("trip_status", statuses)

  if (driverId) query = query.eq("driver_id", driverId)

  const { data: rows } = await query
    .order("appointment_date", { ascending: true })
    .order("appointment_time_only", { ascending: true, nullsFirst: false })
    .limit(SCHEDULE_LIMIT)

  if (!rows || rows.length === 0) return []

  const passengerIds = [...new Set(rows.map((r) => r.passenger_id).filter((v): v is number => v != null))]
  const driverIds = [...new Set(rows.map((r) => r.driver_id).filter((v): v is number => v != null))]
  const fundingSourceIds = [...new Set(rows.map((r) => r.funding_source).filter((v): v is number => v != null))]

  const [{ data: passengers }, { data: drivers }, sources, rules] = await Promise.all([
    passengerIds.length
      ? supabase.from("passengers").select("id, uuid").in("id", passengerIds)
      : Promise.resolve({ data: [] }),
    driverIds.length
      ? supabase.from("drivers").select("id, uuid").in("id", driverIds)
      : Promise.resolve({ data: [] }),
    getFundingSourceRules(supabase, orgId, fundingSourceIds),
    getDispatchRules(supabase, orgId),
  ])
  const profiles = activeProfiles(await getSourceBillingProfiles(supabase, orgId, fundingSourceIds))

  const uuids = [
    ...new Set([...(passengers ?? []), ...(drivers ?? [])].map((r) => r.uuid).filter((u): u is string => !!u)),
  ]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }

  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))
  const passengerUuidById = new Map((passengers ?? []).map((p) => [p.id, p.uuid]))
  const driverUuidById = new Map((drivers ?? []).map((d) => [d.id, d.uuid]))

  return rows.map((r) => {
    const pickup = parseLatLon(r.pickup_latlong)
    const drop = parseLatLon(r.drop_latlong)
    const passengerUuid = r.passenger_id ? passengerUuidById.get(r.passenger_id) : null
    const driverUuid = r.driver_id ? driverUuidById.get(r.driver_id) : null
    const mileage = r.mileage as Record<string, unknown> | null
    const customerMiles = parseMileageLeg(
      mileage?.[r.trip_type === "round" && r.appt_completed ? "return" : "pickup"]
    )

    return {
      id: r.id,
      tripNumber: r.trip_number ?? "",
      appointmentDate: r.appointment_date ?? null,
      tripType: r.trip_type,
      tripWay: r.trip_way,
      spaceType: r.space_type,
      tripStatus: r.trip_status,
      apptCompleted: !!r.appt_completed,
      locationVerifiedByUser: !!r.location_verified_by_user,
      pickupLat: pickup.lat,
      pickupLon: pickup.lon,
      dropLat: drop.lat,
      dropLon: drop.lon,
      passengerId: r.passenger_id,
      passengerName: (passengerUuid && nameByUuid.get(passengerUuid)) || null,
      driverId: r.driver_id,
      driverName: (driverUuid && nameByUuid.get(driverUuid)) || null,
      pickUpAddress: parseAddress(r.pick_up_address),
      dropOffAddress: parseAddress(r.drop_off_address),
      tripTimeOnly: r.trip_time_only,
      appointmentTimeOnly: r.appointment_time_only,
      returnTripTimeOnly: r.return_trip_time_only,
      returnAppointmentTimeOnly: r.return_appointment_time_only,
      fundingSourceName: r.funding_source ? sources.get(r.funding_source)?.name ?? null : null,
      customerMiles,
      pickUpOtp: r.pick_up_otp,
      returnPickUpOtp: r.return_pick_up_otp,
      group: statusGroup({
        status: r.trip_status,
        driverId: r.driver_id,
        tripType: r.trip_type,
        apptCompleted: !!r.appt_completed,
        pickupTime: r.trip_time_only,
        returnPickupTime: r.return_trip_time_only,
      }),
      estRevenue: estimatedRevenue(
        {
          status: r.trip_status,
          mileage: r.mileage,
          perMile: r.charges_per_mile,
          fixed: r.fixed_charges,
          charge: r.funding_source ? (profileChargeForRow(r, profiles.get(r.funding_source))?.amount ?? null) : null,
        },
        ratesForSource(r.funding_source ? sources.get(r.funding_source) : null, rules)
      ),
    }
  })
}

export type DriverPullInfo = {
  id: number
  name: string
  pullOutTime: string | null // "HH:MM"
  pullInTime: string | null
  address: TripAddress
}

/** Only what Schedule needs for the pull-out/pull-in info and driver
 * dropdown label — not the full DriverDetail shape from lib/data/drivers.ts. */
export async function getDriverPullInfo(orgId: number, driverId: number): Promise<DriverPullInfo | null> {
  const supabase = await createClient()

  const { data: r } = await supabase
    .from("drivers")
    .select("id, uuid, pull_out_time, pull_in_time")
    .eq("org_id", orgId)
    .eq("id", driverId)
    .maybeSingle()

  if (!r || !r.uuid) return null

  const { data: user } = await supabase
    .from("users")
    .select("name, address")
    .eq("uuid", r.uuid)
    .maybeSingle()

  function toHHMM(ts: string | null) {
    if (!ts) return null
    const d = new Date(ts)
    if (Number.isNaN(d.getTime())) return null
    return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`
  }

  return {
    id: r.id,
    name: user?.name ?? `Driver #${r.id}`,
    pullOutTime: toHHMM(r.pull_out_time),
    pullInTime: toHHMM(r.pull_in_time),
    address: parseAddress(user?.address),
  }
}
