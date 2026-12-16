import "server-only"
import { getOrgTimeZone } from "@/lib/data/dispatch-settings"
import { buildTripReport, type ReportRow, type TripReport } from "@/lib/trips/report"
import type { CurrencyCode, DistanceUnit } from "@/lib/metrics/units"

import { createClient } from "@/lib/supabase/server"
import { presentText } from "@/lib/trips/legs"
import { IN_PROGRESS, lateRangeRule, sanitizeSearch, type TripFilter } from "@/lib/trips/filters"
import type {
  Json,
  SpaceType,
  TripStatus,
  TripType,
  TripWay,
} from "@/lib/supabase/database.types"

export const TRIPS_PAGE_SIZE = 50

// Ported from TripsController.getAllTrips in
// routeme/desktopadmin/lib/controller/dispatch/trips/all_trips_controller.dart
// — the Trips screen is a single-day view: it matches a trip if ANY of its
// four date fields equal the selected date, with a fallback for legacy rows
// that have no date set at all. Order matches the original: appointment
// date then appointment time, ascending.
const OPEN_DATE_OR_NULL = (dateStr: string) =>
  `trip_date.eq.${dateStr},appointment_date.eq.${dateStr},` +
  `return_trip_date.eq.${dateStr},return_appointment_date.eq.${dateStr},` +
  `and(trip_date.is.null,appointment_date.is.null,return_trip_date.is.null,return_appointment_date.is.null)`

/** Any of the four trip dates inside [from, to], or a trip with no dates at all. */
const OPEN_RANGE_OR_NULL = (from: string, to: string) =>
  from === to
    ? OPEN_DATE_OR_NULL(from)
    : ["trip_date", "appointment_date", "return_trip_date", "return_appointment_date"]
        .map((c) => `and(${c}.gte.${from},${c}.lte.${to})`)
        .join(",") +
      `,and(trip_date.is.null,appointment_date.is.null,return_trip_date.is.null,return_appointment_date.is.null)`

export type TripAddress = {
  street: string
  city: string
  state: string
  zipcode: string
} | null

function parseAddress(json: Json | null): TripAddress {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null
  const j = json as Record<string, unknown>
  return {
    street: String(j.street ?? ""),
    city: String(j.city ?? ""),
    state: String(j.state ?? ""),
    zipcode: String(j.zipcode ?? ""),
  }
}

function parseMileageLeg(json: Json | null | undefined) {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return { miles: 0, milesCovered: 0, customerMiles: 0 }
  }
  const j = json as Record<string, unknown>
  return {
    miles: Number(j.miles ?? 0) || 0,
    milesCovered: Number(j.miles_covered ?? 0) || 0,
    customerMiles: Number(j.customer_miles ?? 0) || 0,
  }
}

export type TripListItem = {
  id: number
  tripNumber: string
  tripType: TripType | null
  tripWay: TripWay | null
  spaceType: SpaceType | null
  tripStatus: TripStatus | null
  apptCompleted: boolean
  locationVerifiedByUser: boolean
  pickupLat: number | null
  pickupLon: number | null
  passengerId: number | null
  passengerName: string | null
  driverId: number | null
  driverName: string | null
  pickUpAddress: TripAddress
  dropOffAddress: TripAddress
  tripTimeOnly: string | null
  appointmentDate: string | null
  appointmentTimeOnly: string | null
  returnTripTimeOnly: string | null
  returnAppointmentTimeOnly: string | null
  fundingSourceName: string | null
  customerMiles: number
  pickUpOtp: string | null
  returnPickUpOtp: string | null
}

function parseLatLon(s: string | null) {
  if (!s) return { lat: null, lon: null }
  const [latStr, lonStr] = s.split(",")
  const lat = Number(latStr)
  const lon = Number(lonStr)
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
  }
}

export type TripsPage = {
  trips: TripListItem[]
  /** DB returned a full page — there may be more. Range-based paging, same as the Flutter app (no exact total count kept during browsing). */
  hasMore: boolean
  error?: string
}

const LIST_SELECT =
  "id, trip_number, trip_type, trip_way, space_type, trip_status, appt_completed, location_verified_by_user, pickup_latlong, passenger_id, driver_id, pick_up_address, drop_off_address, trip_time_only, appointment_date, appointment_time_only, return_trip_time_only, return_appointment_time_only, funding_source, mileage, pick_up_otp, return_pick_up_otp"

type ListRow = {
  id: number
  trip_number: string | null
  trip_type: TripType | null
  trip_way: TripWay | null
  space_type: SpaceType | null
  trip_status: TripStatus | null
  appt_completed: boolean | null
  location_verified_by_user: boolean | null
  pickup_latlong: string | null
  passenger_id: number | null
  driver_id: number | null
  pick_up_address: Json | null
  drop_off_address: Json | null
  trip_time_only: string | null
  appointment_date: string | null
  appointment_time_only: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  funding_source: number | null
  mileage: Json | null
  pick_up_otp: string | null
  return_pick_up_otp: string | null
}

type Supabase = Awaited<ReturnType<typeof createClient>>

/** Resolves passenger / driver names and funding sources for a page of trip rows. */
async function hydrateTrips(supabase: Supabase, rows: ListRow[]): Promise<TripListItem[]> {
  if (rows.length === 0) return []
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
  const fundingSourceNameById = new Map((fundingSources ?? []).map((f) => [f.id, f.name]))

  return rows.map((r) => {
    const mileage = parseMileageLeg(
      (r.mileage as Record<string, Json> | null)?.[
        r.trip_type === "round" && r.appt_completed ? "return" : "pickup"
      ]
    )
    const { lat, lon } = parseLatLon(r.pickup_latlong)
    const passengerUuid = r.passenger_id ? passengerUuidById.get(r.passenger_id) : null
    const driverUuid = r.driver_id ? driverUuidById.get(r.driver_id) : null

    return {
      id: r.id,
      tripNumber: r.trip_number ?? "",
      tripType: r.trip_type,
      tripWay: r.trip_way,
      spaceType: r.space_type,
      tripStatus: r.trip_status,
      apptCompleted: !!r.appt_completed,
      locationVerifiedByUser: !!r.location_verified_by_user,
      pickupLat: lat,
      pickupLon: lon,
      passengerId: r.passenger_id,
      passengerName: (passengerUuid && nameByUuid.get(passengerUuid)) || null,
      driverId: r.driver_id,
      driverName: (driverUuid && nameByUuid.get(driverUuid)) || null,
      pickUpAddress: parseAddress(r.pick_up_address),
      dropOffAddress: parseAddress(r.drop_off_address),
      tripTimeOnly: r.trip_time_only,
      appointmentDate: r.appointment_date,
      appointmentTimeOnly: r.appointment_time_only,
      returnTripTimeOnly: r.return_trip_time_only,
      returnAppointmentTimeOnly: r.return_appointment_time_only,
      fundingSourceName: r.funding_source ? fundingSourceNameById.get(r.funding_source) ?? null : null,
      customerMiles: mileage.customerMiles,
      pickUpOtp: r.pick_up_otp,
      returnPickUpOtp: r.return_pick_up_otp,
    }
  })
}

/** Narrows a trips query to one Trips-page filter. Returns null when nothing can match. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the PostgREST builder type changes with each chained filter
function applyTripFilter<Q extends { is: any; neq: any; eq: any; in: any; lt: any; not: any; or: any }>(
  query: Q,
  filter: TripFilter,
  from: string,
  to: string = from
): Q | null {
  const { dateStr: today, timeStr } = utcNow()
  switch (filter) {
    case "unassigned":
      return query.is("driver_id", null).neq("trip_status", "cancelled")
    case "pending":
      return query.eq("trip_status", "pending")
    case "active":
      return query.in("trip_status", [...IN_PROGRESS])
    case "completed":
      return query.eq("trip_status", "completed")
    case "cancelled":
      return query.eq("trip_status", "cancelled")
    case "late": {
      const rule = lateRangeRule(from, to, today, timeStr)
      if (rule.kind === "none") return null
      const pending = query.eq("trip_status", "pending")
      if (rule.kind === "all") return pending
      if (rule.kind === "or") return pending.or(rule.clause)
      return pending.not("appointment_time_only", "is", null).lt("appointment_time_only", rule.time)
    }
    default:
      return query
  }
}

function utcNow() {
  const iso = new Date().toISOString()
  return { dateStr: iso.slice(0, 10), timeStr: iso.slice(11, 19) }
}

export async function getTripsForRange(
  orgId: number,
  fromDate: string,
  toDate: string,
  page: number,
  filter: TripFilter = "all"
): Promise<TripsPage> {
  const supabase = await createClient()
  const from = (page - 1) * TRIPS_PAGE_SIZE
  const to = page * TRIPS_PAGE_SIZE - 1

  const base = supabase.from("trips").select(LIST_SELECT).eq("org_id", orgId).or(OPEN_RANGE_OR_NULL(fromDate, toDate))
  const filtered = applyTripFilter(base, filter, fromDate, toDate)
  if (!filtered) return { trips: [], hasMore: false }

  const { data: rows, error } = await filtered
    .order("appointment_date", { ascending: true })
    .order("appointment_time_only", { ascending: true, nullsFirst: false })
    .range(from, to)

  if (error) return { trips: [], hasMore: false, error: error.message }
  const trips = await hydrateTrips(supabase, (rows ?? []) as ListRow[])
  return { trips, hasMore: (rows ?? []).length === TRIPS_PAGE_SIZE }
}

export function getTripsForDate(orgId: number, dateStr: string, page: number, filter: TripFilter = "all") {
  return getTripsForRange(orgId, dateStr, dateStr, page, filter)
}

export type TripDayCounts = Record<TripFilter, number>

/** One count per filter chip for the selected range (head-only queries, run in parallel). */
export async function getTripRangeCounts(orgId: number, fromDate: string, toDate: string): Promise<TripDayCounts> {
  const supabase = await createClient()
  const filters: TripFilter[] = ["all", "unassigned", "late", "pending", "active", "completed", "cancelled"]
  const results = await Promise.all(
    filters.map((f) => {
      const q = applyTripFilter(
        supabase
          .from("trips")
          .select("id", { count: "exact", head: true })
          .eq("org_id", orgId)
          .or(OPEN_RANGE_OR_NULL(fromDate, toDate)),
        f,
        fromDate,
        toDate
      )
      return q ? q.then((r) => r.count ?? 0) : Promise.resolve(0)
    })
  )
  return Object.fromEntries(filters.map((f, i) => [f, results[i]])) as TripDayCounts
}

export function getTripDayCounts(orgId: number, dateStr: string) {
  return getTripRangeCounts(orgId, dateStr, dateStr)
}

/**
 * Search across every date: trip number, pickup / drop-off street or city,
 * and passenger or driver name. Newest appointment first.
 */
export async function searchTrips(orgId: number, rawQuery: string, page: number): Promise<TripsPage> {
  const q = sanitizeSearch(rawQuery)
  if (!q) return { trips: [], hasMore: false }
  const supabase = await createClient()
  const from = (page - 1) * TRIPS_PAGE_SIZE
  const to = page * TRIPS_PAGE_SIZE - 1
  const like = `%${q}%`

  // People whose name matches: users -> passengers / drivers in this org.
  const { data: people } = await supabase
    .from("users")
    .select("uuid")
    .eq("org_id", orgId)
    .ilike("name", like)
    .limit(200)
  const uuids = (people ?? []).map((u) => u.uuid).filter((u): u is string => !!u)
  const [{ data: pax }, { data: drv }] = uuids.length
    ? await Promise.all([
        supabase.from("passengers").select("id").eq("org_id", orgId).in("uuid", uuids),
        supabase.from("drivers").select("id").eq("org_id", orgId).in("uuid", uuids),
      ])
    : [{ data: [] as { id: number }[] }, { data: [] as { id: number }[] }]

  const ors = [
    `trip_number.ilike.*${q}*`,
    `pick_up_address->>street.ilike.*${q}*`,
    `pick_up_address->>city.ilike.*${q}*`,
    `drop_off_address->>street.ilike.*${q}*`,
    `drop_off_address->>city.ilike.*${q}*`,
  ]
  if (pax?.length) ors.push(`passenger_id.in.(${pax.map((p) => p.id).join(",")})`)
  if (drv?.length) ors.push(`driver_id.in.(${drv.map((d) => d.id).join(",")})`)

  const { data: rows, error } = await supabase
    .from("trips")
    .select(LIST_SELECT)
    .eq("org_id", orgId)
    .or(ors.join(","))
    .order("appointment_date", { ascending: false, nullsFirst: false })
    .order("appointment_time_only", { ascending: true, nullsFirst: false })
    .range(from, to)

  if (error) return { trips: [], hasMore: false, error: error.message }
  const trips = await hydrateTrips(supabase, (rows ?? []) as ListRow[])
  return { trips, hasMore: (rows ?? []).length === TRIPS_PAGE_SIZE }
}

export type TripDetail = TripListItem & {
  fundingSourceId: number | null
  authorization: string | null
  chargesPerMile: string | null
  fixedCharges: string | null
  pickupComment: string | null
  dropOffComment: string | null
  passengerPhone: string | null
  extraPassengers: { number: string; spaceType: string }[]
  tripDate: string | null
  returnTripDate: string | null
  returnPickupComment: string | null
  returnDropOffComment: string | null
  destinationName: string | null
  /** What happened on the road: actual times, distance, signatures, feedback, cancellation. */
  report: TripReport
  dropLat: number | null
  dropLon: number | null
  /** Billed miles per leg; the return leg is null for one-way trips. */
  outboundMiles: number | null
  returnMiles: number | null
  /**
   * Office-only money for the trip, set by getTripDetailAction for people who can see revenue (Billing &
   * revenue access); null or missing for everyone else, who also get chargesPerMile / fixedCharges as null.
   */
  revenue?: TripRevenueInfo | null
}

export type TripRevenueInfo = {
  /** The org's currency and distance unit: distances below are stored in miles and shown in this unit. */
  currency: CurrencyCode
  distanceUnit: DistanceUnit
  /** What the client pays when the trip has a flat price of its own (imported Trip Cost or typed in the form). */
  expectedPayment: number | null
  /** The trip's own per-mile price, when it has one instead ("$2.50/mi + $10.00"). */
  perMilePrice: { perMile: number; fixed: number } | null
  /** The trip's estimated miles (the whole trip; both legs carry it). */
  estimatedMiles: number | null
  /** Whether this viewer may change the two values above in the trip form. */
  canEdit: boolean
  /** Driver pay from the trip's pay-run line (gross, as the Revenue report uses); null when not in a run. */
  driverPay: number | null
  /** False when the viewer has no Driver pay access: driver pay and margin aren't shown. */
  payVisible: boolean
  /** Expected payment minus driver pay, when both are known. */
  margin: number | null
}

export async function getTripDetail(orgId: number, tripId: number): Promise<TripDetail | null> {
  const supabase = await createClient()

  const { data: r } = await supabase
    .from("trips")
    .select(
      "id, trip_number, trip_type, trip_way, space_type, trip_status, appt_completed, location_verified_by_user, pickup_latlong, passenger_id, driver_id, pick_up_address, drop_off_address, trip_time_only, appointment_time_only, return_trip_time_only, return_appointment_time_only, funding_source, mileage, pick_up_otp, return_pick_up_otp, authorization, charges_per_mile, fixed_charges, pickup_comment, drop_off_comment, extra_passengers, trip_date, appointment_date, return_trip_date, return_pickup_comment, return_drop_off_comment, destination_name, drop_latlong, actual_time, signature_timestamp, appt_sign, return_sign, passenger_feedback, driver_feedback, cancelled_by_passenger, user_cancellation_reason"
    )
    .eq("org_id", orgId)
    .eq("id", tripId)
    .maybeSingle()

  if (!r) return null

  const [{ data: passenger }, { data: driver }, { data: fundingSource }, timeZone] = await Promise.all([
    r.passenger_id
      ? supabase.from("passengers").select("uuid").eq("id", r.passenger_id).maybeSingle()
      : Promise.resolve({ data: null }),
    r.driver_id
      ? supabase.from("drivers").select("uuid").eq("id", r.driver_id).maybeSingle()
      : Promise.resolve({ data: null }),
    r.funding_source
      ? supabase.from("funding_sources").select("name").eq("id", r.funding_source).maybeSingle()
      : Promise.resolve({ data: null }),
    getOrgTimeZone(supabase, orgId),
  ])

  const uuids = [passenger?.uuid, driver?.uuid].filter((u): u is string => !!u)
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name, mobile").in("uuid", uuids)
    : { data: [] }

  const passengerUser = passenger?.uuid ? (users ?? []).find((u) => u.uuid === passenger.uuid) : null
  const driverUser = driver?.uuid ? (users ?? []).find((u) => u.uuid === driver.uuid) : null

  const mileage = parseMileageLeg(
    (r.mileage as Record<string, Json> | null)?.[
      r.trip_type === "round" && r.appt_completed ? "return" : "pickup"
    ]
  )
  const legMiles = (key: "pickup" | "return") => {
    const raw = (r.mileage as Record<string, Json> | null)?.[key]
    return raw == null ? null : parseMileageLeg(raw).customerMiles
  }
  const { lat, lon } = parseLatLon(r.pickup_latlong)
  const extraPassengers = Array.isArray(r.extra_passengers)
    ? (r.extra_passengers as Json[])
        .filter((e): e is Record<string, Json> => !!e && typeof e === "object" && !Array.isArray(e))
        .map((e) => ({ number: String(e.number ?? ""), spaceType: String(e.spaceType ?? "") }))
    : []

  return {
    id: r.id,
    tripNumber: r.trip_number ?? "",
    tripType: r.trip_type,
    tripWay: r.trip_way,
    spaceType: r.space_type,
    tripStatus: r.trip_status,
    apptCompleted: !!r.appt_completed,
    locationVerifiedByUser: !!r.location_verified_by_user,
    pickupLat: lat,
    pickupLon: lon,
    passengerId: r.passenger_id,
    fundingSourceId: r.funding_source,
    passengerName: passengerUser?.name ?? null,
    passengerPhone: passengerUser?.mobile ?? null,
    driverId: r.driver_id,
    driverName: driverUser?.name ?? null,
    pickUpAddress: parseAddress(r.pick_up_address),
    dropOffAddress: parseAddress(r.drop_off_address),
    tripTimeOnly: r.trip_time_only,
    appointmentDate: r.appointment_date,
    appointmentTimeOnly: r.appointment_time_only,
    returnTripTimeOnly: r.return_trip_time_only,
    returnAppointmentTimeOnly: r.return_appointment_time_only,
    fundingSourceName: fundingSource?.name ?? null,
    customerMiles: mileage.customerMiles,
    pickUpOtp: r.pick_up_otp,
    returnPickUpOtp: r.return_pick_up_otp,
    authorization: presentText(r.authorization),
    chargesPerMile: presentText(r.charges_per_mile),
    fixedCharges: presentText(r.fixed_charges),
    pickupComment: presentText(r.pickup_comment),
    dropOffComment: presentText(r.drop_off_comment),
    extraPassengers,
    destinationName: presentText(r.destination_name),
    report: buildTripReport(r as unknown as ReportRow, timeZone),
    dropLat: parseLatLon(r.drop_latlong).lat,
    dropLon: parseLatLon(r.drop_latlong).lon,
    tripDate: r.trip_date,
    returnTripDate: r.return_trip_date,
    returnPickupComment: presentText(r.return_pickup_comment),
    returnDropOffComment: presentText(r.return_drop_off_comment),
    outboundMiles: legMiles("pickup"),
    returnMiles: r.trip_type === "round" ? legMiles("return") : null,
  }
}

export type DriverOption = { id: number; name: string; onBreak: boolean }

export async function getAssignableDrivers(orgId: number): Promise<DriverOption[]> {
  const supabase = await createClient()

  const { data: drivers } = await supabase
    .from("drivers")
    .select("id, uuid, on_break")
    .eq("org_id", orgId)
    .not("is_inactive", "is", true)

  if (!drivers || drivers.length === 0) return []

  const uuids = [...new Set(drivers.map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: users } = uuids.length
    ? await supabase.from("users").select("uuid, name").in("uuid", uuids)
    : { data: [] }
  const nameByUuid = new Map((users ?? []).map((u) => [u.uuid, u.name]))

  return drivers
    .map((d) => ({
      id: d.id,
      name: (d.uuid && nameByUuid.get(d.uuid)) || `Driver #${d.id}`,
      onBreak: !!d.on_break,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
