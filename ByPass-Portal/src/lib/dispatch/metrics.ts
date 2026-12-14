// Dispatch metrics: status groups for the Schedule and the KPI row on Home.
// Pure functions (relative .ts imports only) so the unit tests can load them.

import { zonedTimeToUtc } from "../dates/zone.ts"
import { billableMiles, priceLine, round2, toAmount, type Rates } from "../billing/bill.ts"

export type StatusGroup = "unassigned" | "assigned" | "willCall" | "inProgress" | "completed" | "cancelled"

export const STATUS_GROUPS: StatusGroup[] = ["unassigned", "assigned", "willCall", "inProgress", "completed", "cancelled"]

export const STATUS_GROUP_LABEL: Record<StatusGroup, string> = {
  unassigned: "Unassigned",
  assigned: "Assigned",
  willCall: "Will call",
  inProgress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
}

const IN_PROGRESS = new Set(["started", "pickedUp", "dropping", "droppedOff"])

export type MetricTrip = {
  status: string | null
  driverId: number | null
  tripType: string | null
  apptCompleted: boolean
  /** yyyy-mm-dd the outbound runs. */
  date: string | null
  /** Outbound pickup time "HH:MM[:SS]"; null = will call. */
  pickupTime: string | null
  returnDate: string | null
  returnPickupTime: string | null
  /** trips.actual_time: `{ pickup: { pickup, drop }, return: { pickup, drop } }`. */
  actualTime: unknown
  mileage: unknown
  perMile: string | number | null
  fixed: string | number | null
  /** The price a contractor source's billing profile sets for this trip; wins over the rates when set. */
  charge?: number | null
}

/**
 * Which Schedule group a trip falls in. A pending trip whose next leg has no
 * pickup time waits for the passenger's call (will call) whether or not a
 * driver is on it; otherwise it is assigned or unassigned by driver.
 */
export function statusGroup(t: Pick<MetricTrip, "status" | "driverId" | "tripType" | "apptCompleted" | "pickupTime" | "returnPickupTime">): StatusGroup {
  const s = t.status ?? "pending"
  if (s === "cancelled") return "cancelled"
  if (s === "completed") return "completed"
  if (IN_PROGRESS.has(s)) return "inProgress"
  const nextTime = t.tripType === "round" && t.apptCompleted ? t.returnPickupTime : t.pickupTime
  if (!nextTime) return "willCall"
  return t.driverId ? "assigned" : "unassigned"
}

/** Estimated revenue for one trip: its own rates, else the default rates. Cancelled trips earn nothing. */
export function estimatedRevenue(t: Pick<MetricTrip, "status" | "mileage" | "perMile" | "fixed" | "charge">, defaults: Rates): number {
  if (t.status === "cancelled") return 0
  if (t.charge != null) return t.charge
  const own = (v: string | number | null) => (v == null || v === "" ? null : toAmount(v))
  return priceLine({ miles: billableMiles(t.mileage), perMile: own(t.perMile), fixed: own(t.fixed) }, defaults).amount
}

export type GroupSummary = { group: StatusGroup; label: string; count: number; revenue: number }

export function summarizeGroups<T extends MetricTrip>(trips: T[], defaults: Rates): GroupSummary[] {
  const by = new Map<StatusGroup, { count: number; revenue: number }>(STATUS_GROUPS.map((g) => [g, { count: 0, revenue: 0 }]))
  for (const t of trips) {
    const g = by.get(statusGroup(t))!
    g.count++
    g.revenue += estimatedRevenue(t, defaults)
  }
  return STATUS_GROUPS.map((group) => ({ group, label: STATUS_GROUP_LABEL[group], count: by.get(group)!.count, revenue: round2(by.get(group)!.revenue) }))
}

/**
 * "yyyy-mm-dd" + "HH:MM[:SS]" read as wall-clock time in `timeZone` (the
 * org's zone: scheduled trip times are local), as a UTC instant. The drivers'
 * apps record actual times as true UTC instants, so the two only compare
 * correctly once the scheduled time is converted. An unknown zone is UTC.
 */
export function scheduledAt(date: string | null, time: string | null, timeZone = "UTC"): number | null {
  return zonedTimeToUtc(date, time, timeZone)
}

function actualPickup(actual: unknown, leg: "pickup" | "return"): number | null {
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return null
  const l = (actual as Record<string, unknown>)[leg]
  if (!l || typeof l !== "object" || Array.isArray(l)) return null
  const v = (l as Record<string, unknown>).pickup
  if (typeof v !== "string" && typeof v !== "number") return null
  const ms = typeof v === "number" ? v : Date.parse(v)
  return Number.isFinite(ms) ? ms : null
}

export type PickupLeg = { scheduled: number; actual: number | null }

/** The legs with a fixed pickup time (will-call legs have nothing to be late against). */
export function pickupLegs(t: MetricTrip, timeZone = "UTC"): PickupLeg[] {
  if (t.status === "cancelled") return []
  const legs: PickupLeg[] = []
  const out = scheduledAt(t.date, t.pickupTime, timeZone)
  if (out != null) legs.push({ scheduled: out, actual: actualPickup(t.actualTime, "pickup") })
  if (t.tripType === "round") {
    const back = scheduledAt(t.returnDate ?? t.date, t.returnPickupTime, timeZone)
    if (back != null) legs.push({ scheduled: back, actual: actualPickup(t.actualTime, "return") })
  }
  return legs
}

export type DayKpis = {
  trips: number
  completed: number
  completionPercent: number
  /** Legs picked up more than the threshold late, plus legs still waiting past it. */
  latePickups: number
  /** Of legs picked up so far, the share within the threshold; null when none picked up yet. */
  onTimePercent: number | null
  miles: number
  revenue: number
  /** Trips priced with no rates at all (neither their own nor a default). */
  unpriced: number
}

/**
 * KPIs for one day's trips. `now` decides which still-waiting legs already
 * count as late; `lateAfterMinutes` is the grace period before a pickup is late;
 * `timeZone` is the org's zone the scheduled times are written in.
 */
export function dayKpis(trips: MetricTrip[], now: number, lateAfterMinutes: number, defaults: Rates | Rates[], timeZone = "UTC"): DayKpis {
  const ratesAt = (i: number): Rates => (Array.isArray(defaults) ? (defaults[i] ?? { perMile: 0, fixed: 0 }) : defaults)
  const indexOf = new Map(trips.map((t, i) => [t, i]))
  const live = trips.filter((t) => t.status !== "cancelled")
  const completed = live.filter((t) => t.status === "completed").length
  const grace = lateAfterMinutes * 60_000
  let late = 0
  let picked = 0
  let onTime = 0
  let miles = 0
  let revenue = 0
  let unpriced = 0
  for (const t of live) {
    for (const leg of pickupLegs(t, timeZone)) {
      if (leg.actual != null) {
        picked++
        if (leg.actual - leg.scheduled > grace) late++
        else onTime++
      } else if (t.status !== "completed" && now - leg.scheduled > grace) {
        late++
      }
    }
    if (t.status === "completed") miles += billableMiles(t.mileage)
    const rates = ratesAt(indexOf.get(t)!)
    const r = estimatedRevenue(t, rates)
    if (r === 0 && toAmount(t.perMile) === 0 && toAmount(t.fixed) === 0 && rates.fixed === 0 && rates.perMile === 0) unpriced++
    revenue += r
  }
  return {
    trips: live.length,
    completed,
    completionPercent: live.length > 0 ? Math.round((completed / live.length) * 100) : 0,
    latePickups: late,
    onTimePercent: picked > 0 ? Math.round((onTime / picked) * 100) : null,
    miles: round2(miles),
    revenue: round2(revenue),
    unpriced,
  }
}

/** "+3", "−2", "0": signed change for "vs yesterday" captions. */
export function signedDelta(today: number, yesterday: number, decimals = 0): string {
  const d = round2(today - yesterday)
  const abs = Math.abs(d).toFixed(decimals)
  if (d > 0) return `+${abs}`
  if (d < 0) return `−${abs}`
  return "0"
}

export type DriverInsight = {
  completionPercent: number
  onTimePercent: number | null
  latePickups: number
  revenue: number
  noShows: number
}

/**
 * Per-driver performance over a period, from the same rules as the Home KPI
 * row: completion and on-time exclude cancelled trips; a no-show is a
 * cancelled trip with `noShowAt` set and is counted on its own.
 */
export function driverInsights(
  trips: Array<{ trip: MetricTrip; rates: Rates; noShow: boolean }>,
  now: number,
  lateAfterMinutes: number,
  timeZone = "UTC"
): Map<number, DriverInsight> {
  const byDriver = new Map<number, typeof trips>()
  for (const t of trips) {
    if (t.trip.driverId == null) continue
    const list = byDriver.get(t.trip.driverId) ?? []
    list.push(t)
    byDriver.set(t.trip.driverId, list)
  }
  const out = new Map<number, DriverInsight>()
  for (const [id, list] of byDriver) {
    const k = dayKpis(list.map((t) => t.trip), now, lateAfterMinutes, list.map((t) => t.rates), timeZone)
    out.set(id, {
      completionPercent: k.completionPercent,
      onTimePercent: k.onTimePercent,
      latePickups: k.latePickups,
      revenue: k.revenue,
      noShows: list.filter((t) => t.noShow).length,
    })
  }
  return out
}
