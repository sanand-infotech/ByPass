import "server-only"

import { fetchProfiles, fetchSettings } from "@/lib/data/payments"
import { computeTripPayments } from "@/lib/payments/compute"
import {
  buildLedgerRows,
  PAYABLE_TRIP_STATUSES,
  type LedgerCalc,
  type LedgerRow,
  type LedgerRunItem,
  type LedgerTripInput,
} from "@/lib/payments/ledger"
import { createClient } from "@/lib/supabase/server"

const MAX_TRIPS = 2000
const CHUNK = 300

type Supabase = Awaited<ReturnType<typeof createClient>>

export type TripLedger = {
  rows: LedgerRow[]
  /** False when the org has no active pay profile: every trip calculates as not payable. */
  hasProfiles: boolean
  /** More finished trips than the ledger shows; narrow the dates. */
  truncated: boolean
}

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK))
  return out
}

function addressLine(json: unknown): string {
  if (!json || typeof json !== "object" || Array.isArray(json)) return ""
  const a = json as Record<string, unknown>
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "")
  return [s("street"), s("city"), [s("state"), s("zipcode")].filter(Boolean).join(" ")].filter(Boolean).join(", ")
}

/** GPS miles the driver app recorded, both legs. */
function gpsMiles(mileage: unknown): number {
  if (!mileage || typeof mileage !== "object" || Array.isArray(mileage)) return 0
  const m = mileage as Record<string, unknown>
  const leg = (v: unknown) => {
    if (!v || typeof v !== "object") return 0
    const n = Number((v as Record<string, unknown>).miles_covered)
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  return Math.round((leg(m.pickup) + leg(m.return)) * 100) / 100
}

async function namesFor(supabase: Supabase, rows: Array<Record<string, unknown>>) {
  const ids = (col: string) => [...new Set(rows.map((r) => Number(r[col])).filter((n) => Number.isInteger(n) && n > 0))]
  const passengerIds = ids("passenger_id")
  const driverIds = ids("driver_id")
  const passengers: Array<{ id: number; uuid: string | null }> = []
  const drivers: Array<{ id: number; uuid: string | null }> = []
  for (const c of chunks(passengerIds)) {
    const { data } = await supabase.from("passengers").select("id, uuid").in("id", c)
    passengers.push(...(data ?? []))
  }
  for (const c of chunks(driverIds)) {
    const { data } = await supabase.from("drivers").select("id, uuid").in("id", c)
    drivers.push(...(data ?? []))
  }
  const uuids = [...new Set([...passengers, ...drivers].map((r) => r.uuid).filter((u): u is string => !!u))]
  const nameByUuid = new Map<string, string>()
  for (const c of chunks(uuids)) {
    const { data } = await supabase.from("users").select("uuid, name").in("uuid", c)
    for (const u of data ?? []) if (u.uuid && u.name) nameByUuid.set(u.uuid, u.name)
  }
  const nameOf = (list: Array<{ id: number; uuid: string | null }>) =>
    new Map(list.map((r) => [r.id, (r.uuid && nameByUuid.get(r.uuid)) || ""]))
  return { passengerName: nameOf(passengers), driverName: nameOf(drivers) }
}

/** Pay lines for these trips, one per trip (a paid line wins, then the newest), with their period status. */
async function runItemsFor(supabase: Supabase, orgId: number, tripIds: number[]): Promise<Map<number, LedgerRunItem>> {
  type Item = {
    id: number
    trip_id: number | null
    payment_period_id: number
    distance_billed: number
    gross_amount: number
    adjustment_amount: number
    net_amount: number
    is_paid: boolean
    currency: string
  }
  const items: Item[] = []
  for (const c of chunks(tripIds)) {
    const { data, error } = await supabase
      .from("payment_run_items")
      .select("id, trip_id, payment_period_id, distance_billed, gross_amount, adjustment_amount, net_amount, is_paid, currency")
      .eq("org_id", orgId)
      .in("trip_id", c)
    if (error) throw new Error("Couldn't load pay lines.")
    items.push(...((data ?? []) as Item[]))
  }
  const periodIds = [...new Set(items.map((i) => i.payment_period_id))]
  const statusById = new Map<number, string>()
  for (const c of chunks(periodIds)) {
    const { data } = await supabase.from("payment_periods").select("id, status").eq("org_id", orgId).in("id", c)
    for (const p of data ?? []) statusById.set(p.id, p.status)
  }
  const out = new Map<number, LedgerRunItem>()
  for (const i of items) {
    if (i.trip_id == null) continue
    const cur = out.get(i.trip_id)
    if (cur && (cur.isPaid || (!i.is_paid && cur.id > i.id))) continue
    out.set(i.trip_id, {
      id: i.id,
      periodId: i.payment_period_id,
      periodStatus: statusById.get(i.payment_period_id) ?? "draft",
      distanceBilled: Number(i.distance_billed ?? 0),
      grossAmount: Number(i.gross_amount ?? 0),
      adjustmentAmount: Number(i.adjustment_amount ?? 0),
      netAmount: Number(i.net_amount ?? 0),
      isPaid: !!i.is_paid,
      currency: i.currency || "INR",
    })
  }
  return out
}

/** Bonus per trip: the sum of its live positive trip adjustments, in any period. */
async function bonusesFor(supabase: Supabase, orgId: number, tripIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  for (const c of chunks(tripIds)) {
    const { data, error } = await supabase
      .from("payment_adjustments")
      .select("trip_id, amount")
      .eq("org_id", orgId)
      .eq("is_deleted", false)
      .gt("amount", 0)
      .in("trip_id", c)
    if (error) throw new Error("Couldn't load bonuses.")
    for (const a of data ?? []) {
      if (a.trip_id != null) out.set(a.trip_id, (out.get(a.trip_id) ?? 0) + Number(a.amount ?? 0))
    }
  }
  return out
}

/** The trip ledger for Driver Earnings: every finished trip in the dates, with pay, bonus and status. */
export async function fetchTripLedger({
  orgId,
  from,
  to,
  driverId,
  includeTripPayment = false,
}: {
  orgId: number
  from: string
  to: string
  driverId?: number
  /** Only for people who may see what the company is paid (billing view access). */
  includeTripPayment?: boolean
}): Promise<TripLedger> {
  const supabase = await createClient()
  let query = supabase
    .from("trips")
    .select("*")
    .eq("org_id", orgId)
    .gte("trip_date", from)
    .lte("trip_date", to)
    .not("driver_id", "is", null)
    .in("trip_status", [...PAYABLE_TRIP_STATUSES])
    .order("trip_date", { ascending: false })
    .order("id", { ascending: false })
    .limit(MAX_TRIPS + 1)
  if (driverId) query = query.eq("driver_id", driverId)
  const [tripsRes, settings, profiles] = await Promise.all([query, fetchSettings(orgId), fetchProfiles(orgId)])
  if (tripsRes.error) throw new Error("Couldn't load the trips.")

  const all = (tripsRes.data ?? []) as Array<Record<string, unknown>>
  const truncated = all.length > MAX_TRIPS
  const rows = truncated ? all.slice(0, MAX_TRIPS) : all
  const tripIds = rows.map((r) => Number(r.id))

  const [names, runItems, bonuses, computed] = await Promise.all([
    namesFor(supabase, rows),
    runItemsFor(supabase, orgId, tripIds),
    bonusesFor(supabase, orgId, tripIds),
    computeTripPayments(supabase, orgId, rows, settings, profiles),
  ])

  const calcs = new Map<number, LedgerCalc>(
    computed.map(({ trip, calc }) => [
      trip.tripId,
      {
        skipped: calc.skipped,
        skipReason: calc.skipReason,
        distanceBilled: calc.distanceBilled,
        grossAmount: calc.grossAmount,
        netAmount: calc.netAmount,
        currency: settings?.currency || calc.currency || "INR",
      },
    ])
  )

  const paymentByTrip = new Map(
    computed.map(({ trip, revenue }) => [trip.tripId, revenue.basis === "none" ? null : revenue.amount])
  )

  const trips: LedgerTripInput[] = rows.map((r) => {
    const id = Number(r.id)
    const driver = Number(r.driver_id)
    return {
      tripId: id,
      tripNumber: String(r.trip_number ?? `#${id}`),
      tripDate: String(r.trip_date ?? "").slice(0, 10),
      tripStatus: String(r.trip_status ?? ""),
      driverId: driver,
      driverName: names.driverName.get(driver) || `Driver #${driver}`,
      passengerName: names.passengerName.get(Number(r.passenger_id)) || "",
      pickup: addressLine(r.pick_up_address),
      dropoff: addressLine(r.drop_off_address),
      gpsMiles: gpsMiles(r.mileage),
      tripPayment: includeTripPayment ? (paymentByTrip.get(id) ?? null) : null,
    }
  })

  return {
    rows: buildLedgerRows(trips, calcs, runItems, bonuses),
    hasProfiles: profiles.some((p) => p.is_active),
    truncated,
  }
}
