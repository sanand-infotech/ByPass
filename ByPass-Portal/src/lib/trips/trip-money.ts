// What the org is paid for a trip (the broker's "Trip Cost") and its estimated miles: office-only
// numbers that drivers and passengers must not see. Pure and import-free so node:test can load it.
//
// Where they live:
//   * price -> trips.fixed_charges (charges_per_mile "0"): revenue.ts / bill.ts use a trip's own
//     charges before its funding source's rates or the org defaults.
//   * miles -> trips.mileage.{pickup,return}.customer_miles: the trip's WHOLE estimated miles, written on
//     both legs of a round trip (the driver-pay calculators read it that way and take the larger leg).
//     The legs' other fields (miles, miles_covered: route and GPS miles) are always kept.

/** Rounds to cents (or hundredths of a mile), dropping float noise such as 8.4600000000000009. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

const PLAIN_NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)$/

function parseNonNegative(v: unknown, strip: RegExp): number | null {
  if (v == null) return null
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? round2(v) : null
  if (typeof v !== "string") return null
  const s = v.trim().replace(strip, "").replace(/[,\s]/g, "")
  if (!s || !PLAIN_NUMBER.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? round2(n) : null
}

/**
 * An amount from a sheet cell or form field: "₹1,113.14", "INR 22.81", "Rs. 30", "$1,113.14", "USD 22.81", 113.14 -> number.
 * Blank, negative ("-5", "(5.00)") or anything else that isn't an amount -> null.
 */
export function parseMoney(v: unknown): number | null {
  return parseNonNegative(v, /^(?:usd|us\$|\$|inr|rs\.?|₹)|\$|₹|(?:usd|inr)$/gi)
}

/** A distance from a sheet cell or form field: "50.08", "1,204.5", "12 mi", "3 miles", "12 km" -> number; otherwise null. */
export function parseMiles(v: unknown): number | null {
  return parseNonNegative(v, /\s*(?:miles?|mi|kms?|kilometres?|kilometers?)\.?$/i)
}

/** "113.14", "30", "22.5": how an amount or miles value is written back into a cell or a text column. */
export function formatNumber(n: number): string {
  return String(round2(n))
}

/** A cell as the import preview should show it: tidied when it parses ("$1,113.14" -> "1113.14"), as typed when it doesn't. */
export function tidyNumberCell(raw: string, parse: (v: unknown) => number | null): string {
  const n = parse(raw)
  return n == null ? raw.trim() : formatNumber(n)
}

export type LegMoney = { tripNumber: string; tripCost?: string | null; tripMiles?: string | null }

/**
 * One trip's price and miles from its legs (an MTM sheet has one row per leg: 10042A, 10042B ...).
 * Each distinct leg counts once, so a row repeated in the sheet isn't paid twice. A value is null when no
 * leg had one; legs with a blank cell add nothing.
 */
export function sumTripLegs(legs: LegMoney[]): { cost: number | null; miles: number | null } {
  const seen = new Set<string>()
  let cost: number | null = null
  let miles: number | null = null
  for (const leg of legs) {
    const key = leg.tripNumber.trim().toUpperCase()
    if (seen.has(key)) continue
    seen.add(key)
    const c = parseMoney(leg.tripCost)
    const m = parseMiles(leg.tripMiles)
    if (c != null) cost = round2((cost ?? 0) + c)
    if (m != null) miles = round2((miles ?? 0) + m)
  }
  return { cost, miles }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v)
}

/**
 * The mileage JSON with the trip's estimated miles as customer_miles: on the outbound leg, and on the
 * return leg of a round trip (0 there for one-way trips, which have no return). Everything else in the
 * JSON is kept as it was, including the GPS `miles_covered` and route `miles` of each leg.
 */
export function withCustomerMiles(existing: unknown, miles: number | null, isRound: boolean): Record<string, unknown> {
  const base = isRecord(existing) ? existing : {}
  const value = miles == null ? 0 : round2(miles)
  const leg = (prev: unknown, customer: number) => ({
    miles: 0,
    miles_covered: 0,
    ...(isRecord(prev) ? prev : {}),
    customer_miles: customer,
  })
  return { ...base, pickup: leg(base.pickup, value), return: leg(base.return, isRound ? value : 0) }
}

/** The trip's estimated miles as stored: the larger leg's customer_miles (both legs carry the whole trip). Null when none. */
export function estimatedMilesOf(mileage: unknown): number | null {
  if (!isRecord(mileage)) return null
  const leg = (v: unknown) => (isRecord(v) ? (parseMiles(v.customer_miles) ?? 0) : 0)
  const m = Math.max(leg(mileage.pickup), leg(mileage.return))
  return m > 0 ? m : null
}

/**
 * What the trip itself says it pays, when that is a flat amount (fixed charge, no per-mile rate): the
 * imported "Trip Cost" or the amount typed in the trip form. Null when the trip has no own price or is
 * priced per mile.
 */
export function flatPriceOf(fixedCharges: unknown, chargesPerMile: unknown): number | null {
  const fixed = parseMoney(fixedCharges)
  const perMile = parseMoney(chargesPerMile)
  if (perMile != null && perMile > 0) return null
  return fixed != null && fixed > 0 ? fixed : null
}

export type TripMoneyInput = {
  /** Undefined: leave as is. Null: clear (the trip falls back to its funding source's rates). */
  expectedPayment?: number | null
  estimatedMiles?: number | null
}

/**
 * Reads the trip form's "Expected payment" and "Estimated miles" from an action's raw input. A key that
 * is missing means "unchanged"; an empty value means "clear". Anything else must be a non-negative number.
 */
export function readTripMoneyInput(input: unknown): { ok: true; value: TripMoneyInput } | { ok: false; error: string } {
  if (!isRecord(input)) return { ok: true, value: {} }
  const value: TripMoneyInput = {}
  const read = (key: "expectedPayment" | "estimatedMiles", parse: (v: unknown) => number | null, label: string) => {
    if (!(key in input) || input[key] === undefined) return null
    const raw = input[key]
    if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
      value[key] = null
      return null
    }
    const n = parse(raw)
    if (n == null) return `${label} must be a number like ${key === "expectedPayment" ? "113.14" : "12.5"}.`
    value[key] = n
    return null
  }
  const error =
    read("expectedPayment", parseMoney, "Expected payment") ?? read("estimatedMiles", parseMiles, "Estimated miles")
  return error ? { ok: false, error } : { ok: true, value }
}

/** The trips columns for an expected payment: a flat fixed charge with no per-mile rate, or neither when cleared. */
export function chargeColumns(expectedPayment: number | null): { fixed_charges: string | null; charges_per_mile: string | null } {
  return expectedPayment == null
    ? { fixed_charges: null, charges_per_mile: null }
    : { fixed_charges: formatNumber(expectedPayment), charges_per_mile: "0" }
}

/** Trip columns that say what the org is paid. Never sent to drivers or passengers. */
export const TRIP_MONEY_COLUMNS = ["fixed_charges", "charges_per_mile"] as const

/** A copy of a trips row (or of each row in a list) without the money columns. */
export function withoutTripMoney<T>(row: T): T {
  if (Array.isArray(row)) return row.map((r) => withoutTripMoney(r)) as T
  if (!isRecord(row)) return row
  const copy: Record<string, unknown> = { ...row }
  for (const c of TRIP_MONEY_COLUMNS) delete copy[c]
  return copy as T
}
