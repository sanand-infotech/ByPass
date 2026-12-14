import "server-only"

import { getReportsFilterOptions, type ReportsFilters } from "@/lib/data/reports"
import { localDayBounds } from "@/lib/dates/zone"
import { dailyRuns } from "@/lib/reports/runs"
import { signatureDataUrl } from "@/lib/data/signatures"
import { reportLegs, vinTail, type ReportLeg } from "@/lib/reports/trip-legs"
import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"
import type { SpaceType } from "@/lib/supabase/database.types"

export type DriverLogLeg = ReportLeg & {
  tripId: number
  tripNumber: string
  passengerName: string
  spaceType: SpaceType | null
  noShow: boolean
  /** data: URL of the passenger's signature for this leg, if drawn. */
  signatureImage: string | null
  /** The trip's driver payout, on its first leg only (one payout covers both legs). */
  cost: number | null
  costPaid: boolean
}

export type DriverLogSheet = {
  driverId: number
  driverName: string
  licenseNo: string | null
  /** yyyy-mm-dd */
  date: string
  vehicle: { name: string | null; vinTail: string | null; plate: string | null } | null
  pullOut: { time: string; odometer: string | null } | null
  pullIn: { time: string; odometer: string | null } | null
  legs: DriverLogLeg[]
  totalCost: number
  anyUnpaid: boolean
  driverSignature: string | null
}

export const DRIVER_LOG_TRIP_LIMIT = 1500

type LogTripRow = {
  id: number
  trip_number: string | null
  trip_type: string | null
  trip_date: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_date: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  trip_status: string | null
  space_type: SpaceType | null
  pick_up_address: unknown
  drop_off_address: unknown
  passenger_id: number | null
  driver_id: number | null
  mileage: unknown
  actual_time: unknown
  signature_timestamp: unknown
  appt_sign: number[] | null
  return_sign: number[] | null
  no_show_at?: string | null
}

const dataUrl = signatureDataUrl

const present = (v: string | null | undefined) => {
  const s = (v ?? "").trim()
  return s && s !== "null" && s !== "undefined" ? s : null
}

/**
 * Driver trip logs: one sheet per driver per day with the day's pull-out and
 * pull-in, the vehicle, every leg driven with actual times and the
 * passenger's signature, the driver's payout per trip and their signature.
 * Cancelled trips are left out; no-shows stay (they are often billable).
 */
export async function getDriverLog(
  orgId: number,
  filters: Pick<ReportsFilters, "from" | "to" | "driverId" | "passengerId" | "fundingSourceId">
): Promise<{ sheets: DriverLogSheet[]; truncated: boolean; timeZone: string }> {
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
    if (filters.passengerId) q = q.eq("passenger_id", filters.passengerId)
    if (filters.fundingSourceId) q = q.eq("funding_source", filters.fundingSourceId)
    return q.order("trip_date").order("trip_time_only").limit(DRIVER_LOG_TRIP_LIMIT + 1)
  }
  const [{ data: tripData }, options] = await Promise.all([
    selectWithOptionalColumns<LogTripRow>(
      tripsQuery,
      [
        "id", "trip_number", "trip_type", "trip_date", "trip_time_only", "appointment_time_only", "return_trip_date",
        "return_trip_time_only", "return_appointment_time_only", "trip_status", "space_type", "pick_up_address",
        "drop_off_address", "passenger_id", "driver_id", "mileage", "actual_time", "signature_timestamp", "appt_sign", "return_sign",
      ],
      ["no_show_at"]
    ),
    getReportsFilterOptions(orgId),
  ])
  const fetched = tripData ?? []
  const trips = fetched
    .slice(0, DRIVER_LOG_TRIP_LIMIT)
    .filter((t) => t.trip_status !== "cancelled" || !!t.no_show_at)
  const timeZone = options.timeZone
  if (trips.length === 0) return { sheets: [], truncated: false, timeZone }

  const driverIds = [...new Set(trips.map((t) => t.driver_id as number))]
  const tripIds = trips.map((t) => t.id)
  const chunks: number[][] = []
  for (let i = 0; i < tripIds.length; i += 300) chunks.push(tripIds.slice(i, i + 300))

  const pullsQuery = (columns: string) =>
    supabase
      .from("pull_in_out_history")
      .select(columns)
      .eq("org_id", orgId)
      .in("driver_id", driverIds)
      .gte("time", localDayBounds(filters.from, filters.to, timeZone).start)
      .lt("time", localDayBounds(filters.from, filters.to, timeZone).end)
      .limit(10000)

  const [{ data: driverRows }, { data: vehicleRows }, pulls, ...payments] = await Promise.all([
    supabase.from("drivers").select("id, uuid, license_no").eq("org_id", orgId).in("id", driverIds),
    supabase.from("vehicles").select("id, name, vin, license_plate, driver_id").eq("org_id", orgId),
    selectWithOptionalColumns<{ driver_id: number | null; pull_type: string | null; time: string | null; odometer_reading: string | null; vehicle_id?: number | null }>(
      pullsQuery,
      ["driver_id", "pull_type", "time", "odometer_reading"],
      ["vehicle_id"]
    ),
    ...chunks.map((c) => supabase.from("payment_run_items").select("trip_id, net_amount, is_paid").eq("org_id", orgId).in("trip_id", c)),
  ])

  // Driver signatures: one image per driver, fetched once (not per trip row).
  const uuids = [...new Set((driverRows ?? []).map((d) => d.uuid).filter((u): u is string => !!u))]
  const { data: signatureRows } = uuids.length
    ? await supabase.from("users").select("uuid, signature").in("uuid", uuids)
    : { data: [] as { uuid: string | null; signature: number[] | null }[] }
  const signatureByUuid = new Map((signatureRows ?? []).map((u) => [u.uuid, dataUrl(u.signature)]))
  const driverById = new Map((driverRows ?? []).map((d) => [d.id, d]))
  const driverName = new Map(options.drivers.map((d) => [d.id, d.name]))
  const passengerName = new Map(options.passengers.map((p) => [p.id, p.name]))
  const vehicleById = new Map((vehicleRows ?? []).map((v) => [v.id, v]))
  const vehicleOfDriver = new Map<number, NonNullable<typeof vehicleRows>[number]>()
  for (const v of vehicleRows ?? []) if (v.driver_id != null && !vehicleOfDriver.has(v.driver_id)) vehicleOfDriver.set(v.driver_id, v)

  const payout = new Map<number, { net: number; paid: boolean }>()
  for (const { data } of payments) {
    for (const p of data ?? []) {
      if (p.trip_id == null) continue
      const cur = payout.get(p.trip_id) ?? { net: 0, paid: true }
      cur.net = Math.round((cur.net + Number(p.net_amount ?? 0)) * 100) / 100
      cur.paid = cur.paid && !!p.is_paid
      payout.set(p.trip_id, cur)
    }
  }

  const runs = dailyRuns(
    (pulls.data ?? [])
      .filter((p) => p.driver_id != null && p.time)
      .map((p) => ({
        driverId: p.driver_id as number,
        type: p.pull_type ?? "",
        time: p.time as string,
        odometer: p.odometer_reading,
        vehicle: p.vehicle_id != null ? String(p.vehicle_id) : null,
      })),
    timeZone
  )
  const rawOdometer = new Map<string, string | null>()
  for (const p of pulls.data ?? []) if (p.time) rawOdometer.set(`${p.driver_id}|${p.time}`, p.odometer_reading)

  const sheets = new Map<string, DriverLogSheet>()
  for (const t of trips) {
    const driverId = t.driver_id as number
    const date = (t.trip_date ?? "").slice(0, 10)
    const key = `${driverId}|${date}`
    let sheet = sheets.get(key)
    if (!sheet) {
      const run = runs.find((r) => r.driverId === driverId && r.date === date)
      const runVehicle = run?.vehicle ? vehicleById.get(Number(run.vehicle)) : undefined
      const v = runVehicle ?? vehicleOfDriver.get(driverId)
      const d = driverById.get(driverId)
      sheet = {
        driverId,
        driverName: driverName.get(driverId) ?? `Driver #${driverId}`,
        licenseNo: present(d?.license_no),
        date,
        vehicle: v ? { name: present(v.name), vinTail: vinTail(v.vin), plate: present(v.license_plate) } : null,
        pullOut: run?.pullOut ? { time: run.pullOut, odometer: present(rawOdometer.get(`${driverId}|${run.pullOut}`)) } : null,
        pullIn: run?.pullIn ? { time: run.pullIn, odometer: present(rawOdometer.get(`${driverId}|${run.pullIn}`)) } : null,
        legs: [],
        totalCost: 0,
        anyUnpaid: false,
        driverSignature: d?.uuid ? (signatureByUuid.get(d.uuid) ?? null) : null,
      }
      sheets.set(key, sheet)
    }
    const appt = dataUrl(t.appt_sign)
    const ret = dataUrl(t.return_sign)
    const pay = payout.get(t.id) ?? null
    const legs = reportLegs({
      tripType: t.trip_type,
      pickUpAddress: t.pick_up_address,
      dropOffAddress: t.drop_off_address,
      tripTime: t.trip_time_only,
      appointmentTime: t.appointment_time_only,
      returnTripTime: t.return_trip_time_only,
      returnAppointmentTime: t.return_appointment_time_only,
      tripDate: t.trip_date,
      returnTripDate: t.return_trip_date,
      mileage: t.mileage,
      actualTime: t.actual_time,
      signatureTimestamp: t.signature_timestamp,
      hasApptSign: !!appt,
      hasReturnSign: !!ret,
    })
    legs.forEach((leg, i) => {
      sheet.legs.push({
        ...leg,
        tripId: t.id,
        tripNumber: present(t.trip_number) ?? String(t.id),
        passengerName: (t.passenger_id && passengerName.get(t.passenger_id)) || "—",
        spaceType: t.space_type,
        noShow: t.trip_status === "cancelled",
        signatureImage: leg.signature === "appt" ? appt : leg.signature === "return" ? ret : null,
        cost: i === 0 && pay ? pay.net : null,
        costPaid: pay?.paid ?? false,
      })
    })
    if (pay) {
      sheet.totalCost = Math.round((sheet.totalCost + pay.net) * 100) / 100
      if (!pay.paid) sheet.anyUnpaid = true
    }
  }

  return {
    sheets: [...sheets.values()].sort((a, b) => a.driverName.localeCompare(b.driverName) || a.date.localeCompare(b.date)),
    truncated: fetched.length > DRIVER_LOG_TRIP_LIMIT,
    timeZone,
  }
}
