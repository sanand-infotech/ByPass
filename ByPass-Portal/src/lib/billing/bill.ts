// Bill (invoice / statement) maths for Reports → Billing. Pure functions with
// no imports so the unit tests can load them directly.

export type BillKind = "source" | "driver" | "passenger"

export const BILL_KIND_LABEL: Record<BillKind, string> = {
  source: "Contractor source",
  driver: "Driver",
  passenger: "Passenger",
}

export const BILL_TITLE: Record<BillKind, string> = {
  source: "Invoice",
  driver: "Driver pay statement",
  passenger: "Invoice",
}

export function isBillKind(v: unknown): v is BillKind {
  return v === "source" || v === "driver" || v === "passenger"
}

/** A number from the text/numeric columns trips use for charges and miles. */
export function toAmount(v: unknown): number {
  if (v == null || v === "") return 0
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""))
  return Number.isFinite(n) ? n : 0
}

function legMiles(leg: unknown): number {
  if (!leg || typeof leg !== "object" || Array.isArray(leg)) return 0
  const l = leg as Record<string, unknown>
  // What the customer is billed for wins; then what the driver drove; then the plan.
  return (
    toAmount(l.customer_miles) ||
    toAmount(l.customerMiles) ||
    toAmount(l.miles_covered) ||
    toAmount(l.milesCovered) ||
    toAmount(l.miles)
  )
}

/**
 * Billable miles for a trip: each leg (outbound "pickup" and "return") counts
 * its customer miles, else miles covered, else scheduled miles. One-way trips
 * have a zero return leg, so summing both legs is right for every trip way.
 */
export function billableMiles(mileage: unknown): number {
  if (!mileage || typeof mileage !== "object" || Array.isArray(mileage)) return 0
  const m = mileage as Record<string, unknown>
  return round2(legMiles(m.pickup) + legMiles(m.return))
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export type Rates = { perMile: number; fixed: number }

export type ChargeLine = {
  miles: number
  /** The trip's own rates, or null where the trip has none set. */
  perMile: number | null
  fixed: number | null
}

export type PricedLine = {
  miles: number
  perMile: number
  fixed: number
  amount: number
  /** True when the default rates filled in for missing trip rates. */
  usedDefault: boolean
  /** Name of the contractor source billing profile that set the amount, when one did. */
  profile?: string
}

/**
 * Prices one trip: fixed charge + miles × rate. A trip with neither rate set
 * uses the bill's default rates instead, so trips booked without charges can
 * still be billed; a trip with only one rate keeps the other at zero.
 */
export function priceLine(
  line: ChargeLine & { profile?: { name: string; amount: number; miles: number } | null },
  defaults: Rates
): PricedLine {
  if (line.profile) {
    return { miles: line.profile.miles, perMile: 0, fixed: 0, amount: round2(line.profile.amount), usedDefault: false, profile: line.profile.name }
  }
  const hasOwn = (line.perMile ?? 0) > 0 || (line.fixed ?? 0) > 0
  const perMile = hasOwn ? (line.perMile ?? 0) : defaults.perMile
  const fixed = hasOwn ? (line.fixed ?? 0) : defaults.fixed
  return {
    miles: line.miles,
    perMile,
    fixed,
    amount: round2(fixed + line.miles * perMile),
    usedDefault: !hasOwn && (defaults.perMile > 0 || defaults.fixed > 0),
  }
}

export function sumBy<T>(rows: T[], pick: (row: T) => number): number {
  return round2(rows.reduce((s, r) => s + pick(r), 0))
}

/** "INV-S7-20261201-20261212" — stable for the same party and period. */
export function billNumber(kind: BillKind, partyId: number, from: string, to: string): string {
  const prefix = kind === "driver" ? "PAY" : "INV"
  const letter = kind === "source" ? "S" : kind === "driver" ? "D" : "P"
  return `${prefix}-${letter}${partyId}-${from.replaceAll("-", "")}-${to.replaceAll("-", "")}`
}

/** Calendar date `days` after an ISO date. */
export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
