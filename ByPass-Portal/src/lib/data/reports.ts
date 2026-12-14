import "server-only"

import { getDispatchRules, getFundingSourceRules, getOrgTimeZone, ratesForSource } from "@/lib/data/dispatch-settings"
import { activeProfiles, getSourceBillingProfiles } from "@/lib/data/source-billing"
import { profileChargeForRow } from "@/lib/billing/source-profile"
import { driverInsights, type MetricTrip } from "@/lib/dispatch/metrics"
import { billableMiles } from "@/lib/billing/bill"
import { estimatedRevenue } from "@/lib/dispatch/metrics"
import { localDayBounds } from "@/lib/dates/zone"
import { dailyRuns, runTotals } from "@/lib/reports/runs"
import { legMiles, reportLegs, type ReportLeg } from "@/lib/reports/trip-legs"
import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { SpaceType, TripStatus } from "@/lib/supabase/database.types"

export type ReportTab =
  | "trips"
  | "payments"
  | "login-history"
  | "runs"
  | "drivers"
  | "sources"
  | "billing"

export type ReportsFilters = {
  from: string
  to: string
  driverId?: number
  passengerId?: number
  fundingSourceId?: number
  status?: string
  /** The org's IANA zone: which UTC instants make up each report day. Defaults to UTC. */
  timeZone?: string
}

export type ReportDriverOption = {
  id: number
  userId: number | null
  uuid: string | null
  name: string
  email: string | null
  vehicleName: string | null
  vehiclePlate: string | null
}

export type ReportOption = {
  id: number
  name: string
}

/** Most rows one report loads; `truncated` says there were more. */
export const REPORT_ROW_LIMIT = 5000
export type Limited<T> = { rows: T[]; truncated: boolean }

export type TripReportRow = {
  id: number
  tripNumber: string
  tripType: string | null
  status: TripStatus | null
  spaceType: SpaceType | null
  passengerName: string | null
  driverName: string | null
  fundingSourceName: string | null
  /** Outbound, then the return for a round trip. */
  legs: ReportLeg[]
}

export type PaymentReportRow = {
  id: number
  periodId: number
  tripId: number
  tripNumber: string
  tripDate: string
  driverName: string
  profileName: string | null
  distanceBilled: number
  distanceUnit: string
  baseAmount: number
  distanceAmount: number
  surchargeAmount: number
  grossAmount: number
  adjustmentAmount: number
  deductionAmount: number
  netAmount: number
  paidAmount: number
  isPaid: boolean
  currency: string
}

export type LoginHistoryReportRow = {
  id: number
  loginAt: string
  userName: string
  email: string
  mobile: string
  userType: string
  ipAddress: string
  location: string
}

export type RunsHistoryReportRow = {
  id: number
  driverId: number
  driverName: string
  driverEmail: string
  vehicleName: string
  pullType: string
  time: string
  odometerReading: string
}

export type DriverReportSummaryRow = {
  driverId: number
  driverName: string
  email: string | null
  totalTrips: number
  completedTrips: number
  cancelledTrips: number
  noShowTrips: number
  scheduledMiles: number
  coveredMiles: number
  netEarnings: number
  paidEarnings: number
  pullEvents: number
  /** Of trips not cancelled, the share completed. */
  completionPercent: number
  /** Of pickups made, the share within the org's late threshold; null when none. */
  onTimePercent: number | null
  latePickups: number
  /** Estimated revenue of the driver's trips (trip rates, else source/org defaults). */
  estRevenue: number
  /** Billable miles of completed trips. */
  billableMiles: number
  /** From pull-out / pull-in odometer readings. */
  odometerMiles: number
  /** Minutes between pull-outs and pull-ins. */
  runMinutes: number
  runs: number
  /** Trips (not cancelled) by space type. */
  spaceCounts: { amb: number; wch: number; str: number; brk: number }
}

export type FundingSourceSummaryRow = {
  sourceId: number | null
  name: string
  trips: number
  completed: number
  cancelled: number
  noShows: number
  /** Billable miles of completed trips. */
  billableMiles: number
  /** Estimated revenue of completed trips (trip rates, else the source's rate card, else org defaults). */
  estRevenue: number
  billed: number
  /** Estimated revenue of completed trips not yet marked billed. */
  unbilledRevenue: number
}

type InsightTripRow = {
  driver_id: number | null
  trip_status: string | null
  mileage: unknown
  funding_source: number | null
  trip_type: string | null
  appt_completed: boolean | null
  trip_date: string | null
  trip_time_only: string | null
  return_appointment_date: string | null
  return_trip_time_only: string | null
  actual_time: unknown
  charges_per_mile: string | number | null
  fixed_charges: string | number | null
  no_show_at?: string | null
  billed_at?: string | null
  space_type?: SpaceType | null
  wheel_chair?: boolean | null
  extra_passengers?: unknown
}


export async function getReportsFilterOptions(orgId: number): Promise<{
  drivers: ReportDriverOption[]
  passengers: ReportOption[]
  fundingSources: ReportOption[]
  /** The org's IANA time zone (payment settings), for dates and times in reports. */
  timeZone: string
}> {
  const supabase = await createClient()

  const [{ data: driverRows }, { data: passengerRows }, { data: vehicleRows }, { data: sourceRows }, timeZone] =
    await Promise.all([
      supabase.from("drivers").select("id, uuid").eq("org_id", orgId).order("id"),
      supabase.from("passengers").select("id, uuid").eq("org_id", orgId).order("id"),
      supabase
        .from("vehicles")
        .select("id, name, license_plate, driver_id")
        .eq("org_id", orgId),
      supabase
        .from("funding_sources")
        .select("id, name")
        .eq("org_id", orgId)
        .order("name"),
      getOrgTimeZone(supabase, orgId),
    ])

  const uuids = [
    ...new Set(
      [...(driverRows ?? []), ...(passengerRows ?? [])]
        .map((r) => r.uuid)
        .filter((u): u is string => Boolean(u))
    ),
  ]

  const { data: userRows } = uuids.length
    ? await supabase
        .from("users")
        .select("id, uuid, name, email")
        .in("uuid", uuids)
    : { data: [] }

  const userByUuid = new Map((userRows ?? []).map((u) => [u.uuid, u]))
  const vehicleByDriverId = new Map<
    number,
    { name: string | null; vehiclePlate: string | null }
  >()
  for (const v of vehicleRows ?? []) {
    if (v.driver_id != null && !vehicleByDriverId.has(v.driver_id)) {
      vehicleByDriverId.set(v.driver_id, {
        name: v.name ?? null,
        vehiclePlate: v.license_plate ?? null,
      })
    }
  }

  const drivers: ReportDriverOption[] = (driverRows ?? []).map((d) => {
    const u = d.uuid ? userByUuid.get(d.uuid) : undefined
    const v = vehicleByDriverId.get(d.id)
    return {
      id: d.id,
      userId: u?.id ?? null,
      uuid: d.uuid ?? null,
      name: u?.name?.trim() || `Driver #${d.id}`,
      email: u?.email ?? null,
      vehicleName: v?.name ?? null,
      vehiclePlate: v?.vehiclePlate ?? null,
    }
  })

  const passengers: ReportOption[] = (passengerRows ?? []).map((p) => {
    const u = p.uuid ? userByUuid.get(p.uuid) : undefined
    return {
      id: p.id,
      name: u?.name?.trim() || `Passenger #${p.id}`,
    }
  })

  const fundingSources: ReportOption[] = (sourceRows ?? []).map((f) => ({
    id: f.id,
    name: f.name?.trim() || `Source #${f.id}`,
  }))

  return { drivers, passengers, fundingSources, timeZone }
}

type TripReportDbRow = {
  id: number
  trip_number: string | null
  trip_type: string | null
  trip_date: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_date: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  trip_status: TripStatus | null
  space_type: SpaceType | null
  pick_up_address: unknown
  drop_off_address: unknown
  passenger_id: number | null
  driver_id: number | null
  funding_source: number | null
  mileage: unknown
  actual_time: unknown
  signature_timestamp: unknown
}

export async function getTripReportData(
  orgId: number,
  filters: ReportsFilters,
  options: {
    drivers: ReportDriverOption[]
    passengers: ReportOption[]
    fundingSources: ReportOption[]
  }
): Promise<Limited<TripReportRow>> {
  const supabase = await createClient()
  const filtered = (columns: string) => {
    let q = supabase
      .from("trips")
      .select(columns)
      .eq("org_id", orgId)
      .gte("trip_date", filters.from)
      .lte("trip_date", filters.to)
    if (filters.driverId) q = q.eq("driver_id", filters.driverId)
    if (filters.passengerId) q = q.eq("passenger_id", filters.passengerId)
    if (filters.fundingSourceId) q = q.eq("funding_source", filters.fundingSourceId)
    if (filters.status && filters.status !== "all") q = q.eq("trip_status", filters.status as TripStatus)
    return q
  }

  // Signatures are images: ask only which trips have one, not for the bytes.
  const [{ data }, { data: apptSigned }, { data: returnSigned }] = await Promise.all([
    filtered(
      "id, trip_number, trip_type, trip_date, trip_time_only, appointment_time_only, return_trip_date, return_trip_time_only, return_appointment_time_only, trip_status, space_type, pick_up_address, drop_off_address, passenger_id, driver_id, funding_source, mileage, actual_time, signature_timestamp"
    )
      .order("trip_date", { ascending: true })
      .order("trip_time_only", { ascending: true })
      .limit(REPORT_ROW_LIMIT + 1),
    filtered("id").not("appt_sign", "is", null).not("appt_sign", "eq", "{}").limit(REPORT_ROW_LIMIT + 1),
    filtered("id").not("return_sign", "is", null).not("return_sign", "eq", "{}").limit(REPORT_ROW_LIMIT + 1),
  ])
  const all = (data ?? []) as unknown as TripReportDbRow[]
  const rows = all.slice(0, REPORT_ROW_LIMIT)
  const hasAppt = new Set(((apptSigned ?? []) as unknown as { id: number }[]).map((r) => r.id))
  const hasReturn = new Set(((returnSigned ?? []) as unknown as { id: number }[]).map((r) => r.id))
  const passengerNameMap = new Map(options.passengers.map((p) => [p.id, p.name]))
  const driverNameMap = new Map(options.drivers.map((d) => [d.id, d.name]))
  const sourceNameMap = new Map(options.fundingSources.map((s) => [s.id, s.name]))

  return {
    truncated: all.length > REPORT_ROW_LIMIT,
    rows: rows.map((r) => ({
      id: r.id,
      tripNumber: presentTripNumber(r.trip_number) ?? String(r.id),
      tripType: r.trip_type,
      status: r.trip_status ?? null,
      spaceType: r.space_type ?? null,
      passengerName: r.passenger_id ? (passengerNameMap.get(r.passenger_id) ?? null) : null,
      driverName: r.driver_id ? (driverNameMap.get(r.driver_id) ?? null) : null,
      fundingSourceName: r.funding_source ? (sourceNameMap.get(r.funding_source) ?? null) : null,
      legs: reportLegs({
        tripType: r.trip_type,
        pickUpAddress: r.pick_up_address,
        dropOffAddress: r.drop_off_address,
        tripTime: r.trip_time_only,
        appointmentTime: r.appointment_time_only,
        returnTripTime: r.return_trip_time_only,
        returnAppointmentTime: r.return_appointment_time_only,
        tripDate: r.trip_date,
        returnTripDate: r.return_trip_date,
        mileage: r.mileage,
        actualTime: r.actual_time,
        signatureTimestamp: r.signature_timestamp,
        hasApptSign: hasAppt.has(r.id),
        hasReturnSign: hasReturn.has(r.id),
      }),
    })),
  }
}

/** Trip numbers some clients saved as "null". */
function presentTripNumber(v: string | null | undefined): string | null {
  const s = (v ?? "").trim()
  return s && s !== "null" && s !== "undefined" ? s : null
}

/** trip id -> trip number, fetched in chunks so the request URL stays short. */
async function tripNumbers(supabase: Awaited<ReturnType<typeof createClient>>, orgId: number, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  const unique = [...new Set(ids.filter((id) => id > 0))]
  const chunks: number[][] = []
  for (let i = 0; i < unique.length; i += 300) chunks.push(unique.slice(i, i + 300))
  const results = await Promise.all(chunks.map((c) => supabase.from("trips").select("id, trip_number").eq("org_id", orgId).in("id", c)))
  for (const { data } of results) for (const t of data ?? []) out.set(t.id, presentTripNumber(t.trip_number) ?? String(t.id))
  return out
}

export async function getPaymentReportData(
  orgId: number,
  filters: ReportsFilters,
  drivers: ReportDriverOption[]
): Promise<Limited<PaymentReportRow>> {
  const supabase = await createClient()
  let query = supabase
    .from("payment_run_items")
    .select(
      "id, payment_period_id, trip_id, trip_date, driver_id, profile_name, distance_billed, distance_unit, base_amount, distance_amount, surcharge_amount, gross_amount, adjustment_amount, deduction_amount, net_amount, paid_amount, is_paid, currency"
    )
    .eq("org_id", orgId)
    .gte("trip_date", filters.from)
    .lte("trip_date", filters.to)
    .order("trip_date", { ascending: false })
    .limit(REPORT_ROW_LIMIT + 1)

  if (filters.driverId) query = query.eq("driver_id", filters.driverId)

  const { data: all } = await query
  const data = (all ?? []).slice(0, REPORT_ROW_LIMIT)
  const driverMap = new Map(drivers.map((d) => [d.id, d.name]))
  const numbers = await tripNumbers(supabase, orgId, data.map((r) => r.trip_id ?? 0))

  const rows = data.map((r) => ({
    id: r.id,
    periodId: r.payment_period_id,
    tripId: r.trip_id ?? 0,
    tripNumber: r.trip_id ? (numbers.get(r.trip_id) ?? String(r.trip_id)) : "Adjustment",
    tripDate: r.trip_date ?? "",
    driverName:
      (r.driver_id ? driverMap.get(r.driver_id) : null) ||
      `Driver #${r.driver_id ?? "?"}`,
    profileName: r.profile_name ?? null,
    distanceBilled: Number(r.distance_billed ?? 0),
    distanceUnit: r.distance_unit ?? "mile",
    baseAmount: Number(r.base_amount ?? 0),
    distanceAmount: Number(r.distance_amount ?? 0),
    surchargeAmount: Number(r.surcharge_amount ?? 0),
    grossAmount: Number(r.gross_amount ?? 0),
    adjustmentAmount: Number(r.adjustment_amount ?? 0),
    deductionAmount: Number(r.deduction_amount ?? 0),
    netAmount: Number(r.net_amount ?? 0),
    paidAmount: Number(r.paid_amount ?? 0),
    isPaid: Boolean(r.is_paid),
    currency: r.currency ?? "INR",
  }))
  return { rows, truncated: (all ?? []).length > REPORT_ROW_LIMIT }
}

export async function getLoginHistoryReportData(
  orgId: number,
  filters: ReportsFilters,
  driverUserId?: number | null
): Promise<Limited<LoginHistoryReportRow>> {
  const supabase = await createClient()
  let query = supabase
    .from("login_history")
    .select("id, login_at, ip_address, location, user_id")
    .eq("org_id", orgId)
    .gte("login_at", localDayBounds(filters.from, filters.to, filters.timeZone).start)
    .lt("login_at", localDayBounds(filters.from, filters.to, filters.timeZone).end)
    .order("login_at", { ascending: false })
    .limit(REPORT_ROW_LIMIT + 1)

  if (driverUserId) query = query.eq("user_id", driverUserId)

  const { data: all } = await query
  if (!all || all.length === 0) return { rows: [], truncated: false }
  const rows = all.slice(0, REPORT_ROW_LIMIT)

  const userIds = [
    ...new Set(rows.map((r) => r.user_id).filter((id): id is number => id != null)),
  ]
  const { data: users } = userIds.length
    ? await supabase
        .from("users")
        .select("id, name, email, mobile, user_type")
        .in("id", userIds)
    : { data: [] }
  const userMap = new Map((users ?? []).map((u) => [u.id, u]))

  const out = rows.map((r) => {
    const u = r.user_id ? userMap.get(r.user_id) : undefined
    return {
      id: r.id,
      loginAt: r.login_at ?? "",
      userName: u?.name?.trim() || `User #${r.user_id ?? "?"}`,
      email: u?.email ?? "—",
      mobile: u?.mobile ?? "—",
      userType: u?.user_type ?? "—",
      ipAddress: r.ip_address ?? "—",
      location: r.location ?? "—",
    }
  })
  return { rows: out, truncated: all.length > REPORT_ROW_LIMIT }
}

export async function getRunsHistoryReportData(
  orgId: number,
  filters: ReportsFilters,
  drivers: ReportDriverOption[]
): Promise<Limited<RunsHistoryReportRow>> {
  const supabase = await createClient()
  const build = (columns: string) => {
    let q = supabase
      .from("pull_in_out_history")
      .select(columns)
      .eq("org_id", orgId)
      .gte("time", localDayBounds(filters.from, filters.to, filters.timeZone).start)
      .lt("time", localDayBounds(filters.from, filters.to, filters.timeZone).end)
      .order("time", { ascending: false })
      .limit(REPORT_ROW_LIMIT + 1)
    if (filters.driverId) q = q.eq("driver_id", filters.driverId)
    return q
  }

  type RunRow = {
    id: number
    driver_id: number | null
    odometer_reading: string | null
    pull_type: string | null
    time: string | null
    vehicle_id?: number | null
  }
  // Databases without the vehicle_id migration fall back to the old columns.
  let res = await build("id, driver_id, odometer_reading, pull_type, time, vehicle_id")
  if (res.error) res = await build("id, driver_id, odometer_reading, pull_type, time")
  const fetched = (res.data ?? []) as unknown as RunRow[]
  const data = fetched.slice(0, REPORT_ROW_LIMIT)

  // Odometer belongs to the vehicle the reading was taken in, not the driver's current vehicle.
  const vehicleIds = [...new Set(data.map((r) => r.vehicle_id).filter((v): v is number => v != null))]
  const vehicleNames = new Map<number, string>()
  if (vehicleIds.length > 0) {
    const { data: vehicles } = await supabase
      .from("vehicles")
      .select("id, name, license_plate")
      .eq("org_id", orgId)
      .in("id", vehicleIds)
    for (const v of vehicles ?? []) {
      vehicleNames.set(v.id, [v.name, v.license_plate].filter(Boolean).join(" · ") || `Vehicle #${v.id}`)
    }
  }

  const driverMap = new Map(drivers.map((d) => [d.id, d]))
  const rows = data.map((r) => {
    const driverId = r.driver_id ?? 0
    const driver = driverMap.get(driverId)
    return {
      id: r.id,
      driverId,
      driverName: driver?.name ?? `Driver #${driverId}`,
      driverEmail: driver?.email ?? "—",
      vehicleName:
        r.vehicle_id != null
          ? (vehicleNames.get(r.vehicle_id) ?? `Vehicle #${r.vehicle_id}`)
          : (driver?.vehicleName ?? "—"),
      pullType: r.pull_type ?? "—",
      time: r.time ?? "",
      odometerReading: r.odometer_reading ?? "—",
    }
  })
  return { rows, truncated: fetched.length > REPORT_ROW_LIMIT }
}

export async function getDriverSummaryReportData(
  orgId: number,
  filters: ReportsFilters,
  drivers: ReportDriverOption[]
): Promise<DriverReportSummaryRow[]> {
  const supabase = await createClient()

  const tripsQuery = (columns: string) => {
    let q = supabase
      .from("trips")
      .select(columns)
      .eq("org_id", orgId)
      .gte("trip_date", filters.from)
      .lte("trip_date", filters.to)
      .not("driver_id", "is", null)
    if (filters.driverId) q = q.eq("driver_id", filters.driverId)
    return q.limit(20000)
  }

  let payoutsQuery = supabase
    .from("payment_run_items")
    .select("driver_id, net_amount, paid_amount, is_paid")
    .eq("org_id", orgId)
    .gte("trip_date", filters.from)
    .lte("trip_date", filters.to)

  let pullsQuery = supabase
    .from("pull_in_out_history")
    .select("driver_id, pull_type, time, odometer_reading")
    .eq("org_id", orgId)
    .gte("time", localDayBounds(filters.from, filters.to, filters.timeZone).start)
    .lt("time", localDayBounds(filters.from, filters.to, filters.timeZone).end)

  if (filters.driverId) {
    payoutsQuery = payoutsQuery.eq("driver_id", filters.driverId)
    pullsQuery = pullsQuery.eq("driver_id", filters.driverId)
  }

  const timeZone = filters.timeZone ?? "UTC"
  const [{ data: trips }, { data: payouts }, { data: pulls }, rules, sources, profiles] = await Promise.all([
    selectWithOptionalColumns<InsightTripRow>(
      tripsQuery,
      [
        "driver_id", "trip_status", "mileage", "funding_source", "trip_type", "appt_completed",
        "trip_date", "trip_time_only", "return_appointment_date", "return_trip_time_only",
        "actual_time", "charges_per_mile", "fixed_charges", "space_type", "wheel_chair", "extra_passengers",
      ],
      ["no_show_at", "billed_at"]
    ),
    payoutsQuery,
    pullsQuery,
    getDispatchRules(supabase, orgId),
    getFundingSourceRules(supabase, orgId),
    getSourceBillingProfiles(supabase, orgId).then(activeProfiles),
  ])

  const insights = driverInsights(
    (trips ?? []).map((t) => ({
      trip: {
        status: t.trip_status,
        driverId: t.driver_id,
        tripType: t.trip_type,
        apptCompleted: !!t.appt_completed,
        date: t.trip_date,
        pickupTime: t.trip_time_only,
        returnDate: t.return_appointment_date,
        returnPickupTime: t.return_trip_time_only,
        actualTime: t.actual_time,
        mileage: t.mileage,
        perMile: t.charges_per_mile,
        fixed: t.fixed_charges,
        charge: t.funding_source ? (profileChargeForRow(t, profiles.get(t.funding_source))?.amount ?? null) : null,
      } satisfies MetricTrip,
      rates: ratesForSource(t.funding_source ? sources.get(t.funding_source) : null, rules),
      noShow: t.trip_status === "cancelled" && !!t.no_show_at,
    })),
    Date.now(),
    rules.lateAfterMinutes,
    timeZone
  )

  const summary = new Map<number, DriverReportSummaryRow>()
  const driverList = filters.driverId
    ? drivers.filter((d) => d.id === filters.driverId)
    : drivers

  for (const d of driverList) {
    summary.set(d.id, {
      driverId: d.id,
      driverName: d.name,
      email: d.email,
      totalTrips: 0,
      completedTrips: 0,
      cancelledTrips: 0,
      noShowTrips: 0,
      scheduledMiles: 0,
      coveredMiles: 0,
      netEarnings: 0,
      paidEarnings: 0,
      pullEvents: 0,
      completionPercent: 0,
      onTimePercent: null,
      latePickups: 0,
      estRevenue: 0,
      billableMiles: 0,
      odometerMiles: 0,
      runMinutes: 0,
      runs: 0,
      spaceCounts: { amb: 0, wch: 0, str: 0, brk: 0 },
    })
  }

  for (const t of trips ?? []) {
    if (t.driver_id == null) continue
    const row = summary.get(t.driver_id)
    if (!row) continue
    row.totalTrips += 1
    if (t.trip_status === "completed") row.completedTrips += 1
    else if (t.trip_status === "cancelled" && t.no_show_at) row.noShowTrips += 1
    else if (t.trip_status === "cancelled") row.cancelledTrips += 1
    for (const kind of ["outbound", "return"] as const) {
      const leg = legMiles(t.mileage, kind)
      row.scheduledMiles += leg.miles
      row.coveredMiles += leg.milesCovered
    }
    if (t.trip_status === "completed") row.billableMiles += billableMiles(t.mileage)
    const space = t.space_type
    if (t.trip_status !== "cancelled" && space && space in row.spaceCounts) row.spaceCounts[space as keyof typeof row.spaceCounts] += 1
  }

  for (const p of payouts ?? []) {
    if (p.driver_id == null) continue
    const row = summary.get(p.driver_id)
    if (!row) continue
    row.netEarnings += Number(p.net_amount ?? 0)
    if (p.is_paid) row.paidEarnings += Number(p.paid_amount ?? p.net_amount ?? 0)
  }

  for (const pull of pulls ?? []) {
    if (pull.driver_id == null) continue
    const row = summary.get(pull.driver_id)
    if (!row) continue
    row.pullEvents += 1
  }
  const runs = runTotals(
    dailyRuns(
      (pulls ?? [])
        .filter((p) => p.driver_id != null && p.time)
        .map((p) => ({ driverId: p.driver_id as number, type: p.pull_type ?? "", time: p.time as string, odometer: p.odometer_reading })),
      timeZone
    )
  )
  for (const [id, t] of runs) {
    const row = summary.get(id)
    if (!row) continue
    row.runs = t.runs
    row.runMinutes = t.minutes
    row.odometerMiles = t.odometerMiles
  }
  for (const row of summary.values()) {
    row.scheduledMiles = Math.round(row.scheduledMiles * 100) / 100
    row.coveredMiles = Math.round(row.coveredMiles * 100) / 100
    row.billableMiles = Math.round(row.billableMiles * 100) / 100
  }

  for (const [id, k] of insights) {
    const row = summary.get(id)
    if (!row) continue
    row.completionPercent = k.completionPercent
    row.onTimePercent = k.onTimePercent
    row.latePickups = k.latePickups
    row.estRevenue = k.revenue
  }

  return Array.from(summary.values()).sort((a, b) => b.totalTrips - a.totalTrips)
}

type SourceTripRow = {
  funding_source: number | null
  trip_status: string | null
  mileage: unknown
  charges_per_mile: string | number | null
  fixed_charges: string | number | null
  trip_type: string | null
  space_type: string | null
  wheel_chair: boolean | null
  extra_passengers: unknown
  no_show_at?: string | null
  billed_at?: string | null
}

/** Per funding source: trips, cancellations, no-shows, billable miles and what is billed or still to bill. */
export async function getFundingSourceSummaryData(
  orgId: number,
  filters: ReportsFilters,
  fundingSources: ReportOption[]
): Promise<Limited<FundingSourceSummaryRow>> {
  const supabase = await createClient()
  const query = (columns: string) => {
    let q = supabase.from("trips").select(columns).eq("org_id", orgId).gte("trip_date", filters.from).lte("trip_date", filters.to)
    if (filters.driverId) q = q.eq("driver_id", filters.driverId)
    if (filters.fundingSourceId) q = q.eq("funding_source", filters.fundingSourceId)
    return q.limit(20001)
  }
  const [{ data }, rules, sources, profiles] = await Promise.all([
    selectWithOptionalColumns<SourceTripRow>(
      query,
      ["funding_source", "trip_status", "mileage", "charges_per_mile", "fixed_charges", "trip_type", "space_type", "wheel_chair", "extra_passengers"],
      ["no_show_at", "billed_at"]
    ),
    getDispatchRules(supabase, orgId),
    getFundingSourceRules(supabase, orgId),
    getSourceBillingProfiles(supabase, orgId).then(activeProfiles),
  ])
  const all = data ?? []
  const names = new Map(fundingSources.map((f) => [f.id, f.name]))
  const out = new Map<number | null, FundingSourceSummaryRow>()
  const round = (n: number) => Math.round(n * 100) / 100
  for (const t of all.slice(0, 20000)) {
    const id = t.funding_source ?? null
    const row =
      out.get(id) ??
      { sourceId: id, name: id == null ? "No funding source" : (names.get(id) ?? `Source #${id}`), trips: 0, completed: 0, cancelled: 0, noShows: 0, billableMiles: 0, estRevenue: 0, billed: 0, unbilledRevenue: 0 }
    out.set(id, row)
    if (t.trip_status === "cancelled") {
      if (t.no_show_at) row.noShows += 1
      else row.cancelled += 1
      continue
    }
    row.trips += 1
    if (t.billed_at) row.billed += 1
    if (t.trip_status !== "completed") continue
    row.completed += 1
    row.billableMiles = round(row.billableMiles + billableMiles(t.mileage))
    const revenue = estimatedRevenue(
      {
        status: t.trip_status,
        mileage: t.mileage,
        perMile: t.charges_per_mile,
        fixed: t.fixed_charges,
        charge: id != null ? (profileChargeForRow(t, profiles.get(id))?.amount ?? null) : null,
      },
      ratesForSource(id != null ? sources.get(id) : null, rules)
    )
    row.estRevenue = round(row.estRevenue + revenue)
    if (!t.billed_at) row.unbilledRevenue = round(row.unbilledRevenue + revenue)
  }
  return { rows: [...out.values()].sort((a, b) => b.estRevenue - a.estRevenue || b.trips - a.trips), truncated: all.length > 20000 }
}
