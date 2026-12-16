// Org metrics: how distances and money are shown and entered.
//
// Storage conventions (see backend migration 20261215000100):
//  - distances and per-distance rates are stored in MILES; the org's unit is applied at the edges
//  - money is stored as plain numbers in the org's currency; changing currency relabels, it
//    never converts with an exchange rate
// Pure and import-free so the unit tests can load it directly.

export const KM_PER_MILE = 1.609344

export const DISTANCE_UNITS = ["mile", "km"] as const
export type DistanceUnit = (typeof DISTANCE_UNITS)[number]

export const CURRENCIES = ["USD", "EUR", "INR", "GBP"] as const
export type CurrencyCode = (typeof CURRENCIES)[number]

export const CURRENCY_INFO: Record<CurrencyCode, { symbol: string; name: string; locale: string }> = {
  USD: { symbol: "$", name: "US dollar", locale: "en-US" },
  EUR: { symbol: "€", name: "Euro", locale: "de-DE" },
  INR: { symbol: "₹", name: "Indian rupee", locale: "en-IN" },
  GBP: { symbol: "£", name: "British pound", locale: "en-GB" },
}

export const DISTANCE_INFO: Record<DistanceUnit, { short: string; singular: string; plural: string }> = {
  mile: { short: "mi", singular: "mile", plural: "miles" },
  km: { short: "km", singular: "kilometre", plural: "kilometres" },
}

export type OrgMetrics = { distanceUnit: DistanceUnit; currency: CurrencyCode }

// ByPass runs in India: kilometres and rupees unless the organisation chooses otherwise.
export const DEFAULT_METRICS: OrgMetrics = { distanceUnit: "km", currency: "INR" }

export function asDistanceUnit(v: unknown): DistanceUnit {
  return v === "mile" ? "mile" : "km"
}

export function asCurrency(v: unknown): CurrencyCode {
  const c = typeof v === "string" ? v.trim().toUpperCase() : ""
  return (CURRENCIES as readonly string[]).includes(c) ? (c as CurrencyCode) : "INR"
}

/** A stored distance (miles) in the given unit. */
export function milesToUnit(miles: number, unit: DistanceUnit): number {
  return unit === "km" ? miles * KM_PER_MILE : miles
}

/** A distance entered in the given unit, back to stored miles. */
export function unitToMiles(value: number, unit: DistanceUnit): number {
  return unit === "km" ? value / KM_PER_MILE : value
}

/** A stored per-mile rate as a rate per the given unit (per km is cheaper per unit). */
export function perMileRateToUnit(ratePerMile: number, unit: DistanceUnit): number {
  return unit === "km" ? ratePerMile / KM_PER_MILE : ratePerMile
}

/** A rate entered per the given unit, back to the stored per-mile rate. */
export function unitRateToPerMile(ratePerUnit: number, unit: DistanceUnit): number {
  return unit === "km" ? ratePerUnit * KM_PER_MILE : ratePerUnit
}

/** "12.4 mi" / "19.96 km" from stored miles. */
export function formatDistance(miles: number | null | undefined, unit: DistanceUnit, digits = 1): string {
  if (miles == null || !Number.isFinite(miles)) return "—"
  return `${milesToUnit(miles, unit).toFixed(digits)} ${DISTANCE_INFO[unit].short}`
}

/** "40 km/h" (or "25 mph") from a speed stored in mph. */
export function formatSpeed(mph: number, unit: DistanceUnit): string {
  return `${Math.round(milesToUnit(mph, unit))} ${unit === "km" ? "km/h" : "mph"}`
}

/** "$1,234.50" / "₹1,234.50" / "1.234,50 €". */
export function formatMoney(amount: number | null | undefined, currency: CurrencyCode, digits = 2): string {
  if (amount == null || !Number.isFinite(amount)) return "—"
  const { locale } = CURRENCY_INFO[currency]
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount)
}

/** "$2.50 / mi" from a stored per-mile rate, in the org's unit. */
export function formatRate(ratePerMile: number | null | undefined, metrics: OrgMetrics): string {
  if (ratePerMile == null || !Number.isFinite(ratePerMile)) return "—"
  const perUnit = perMileRateToUnit(ratePerMile, metrics.distanceUnit)
  // Per-km rates are often fractions of a cent apart: keep up to 4 places, trimmed.
  const digits = metrics.distanceUnit === "km" ? 4 : 2
  const money = formatMoney(Math.round(perUnit * 10 ** digits) / 10 ** digits, metrics.currency, 2)
  return `${money} / ${DISTANCE_INFO[metrics.distanceUnit].short}`
}

/** Round a rate for an input box in the org's unit (km rates keep 4 places). */
export function rateForInput(ratePerMile: number | null | undefined, unit: DistanceUnit): string {
  if (ratePerMile == null || !Number.isFinite(ratePerMile)) return ""
  const v = perMileRateToUnit(ratePerMile, unit)
  return String(Math.round(v * 10_000) / 10_000)
}
