// What the org earns for a trip: the payer's rate card applied to the trip's billable miles.
// Pure and import-free so the unit tests can load it directly.
//
// Rate card, first that has one: the trip's own charges (set when created or edited), then its
// funding source's rate card, then the org's default rates (dispatch settings). Per-mile rates are
// stored per mile; the org's display unit never changes the result.

export type RevenueLeg = { customerMiles: number; plannedMiles: number; distanceCoveredMiles: number }

export type RevenueRates = { fixed: number; perMile: number }

export type RevenueBasis = "trip" | "funding_source" | "org_default" | "none"

export type TripRevenue = {
  amount: number
  miles: number
  rates: RevenueRates
  basis: RevenueBasis
}

const money = (v: number) => Math.round(v * 100) / 100

function num(v: unknown): number | null {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Miles the payer pays for: per leg, the customer (broker) miles when given, else the planned
 * route miles, else the miles the driver actually covered.
 */
export function billableMiles(legs: RevenueLeg[]): number {
  return legs.reduce((sum, l) => {
    const m = l.customerMiles > 0 ? l.customerMiles : l.plannedMiles > 0 ? l.plannedMiles : l.distanceCoveredMiles
    return sum + Math.max(0, m)
  }, 0)
}

export function resolveRevenueRates(
  trip: { fixedCharges?: unknown; chargesPerMile?: unknown },
  source: { baseRate?: unknown; perMileRate?: unknown } | null | undefined,
  orgDefault: { baseRate?: unknown; perMileRate?: unknown } | null | undefined
): { rates: RevenueRates; basis: RevenueBasis } {
  const pick = (fixed: unknown, perMile: unknown) => {
    const f = num(fixed)
    const p = num(perMile)
    // Zeroes are what imports and blank forms write: they mean "not set", not "free".
    return (f ?? 0) > 0 || (p ?? 0) > 0 ? { fixed: Math.max(0, f ?? 0), perMile: Math.max(0, p ?? 0) } : null
  }
  const own = pick(trip.fixedCharges, trip.chargesPerMile)
  if (own) return { rates: own, basis: "trip" }
  const fromSource = source ? pick(source.baseRate, source.perMileRate) : null
  if (fromSource) return { rates: fromSource, basis: "funding_source" }
  const fromOrg = orgDefault ? pick(orgDefault.baseRate, orgDefault.perMileRate) : null
  if (fromOrg) return { rates: fromOrg, basis: "org_default" }
  return { rates: { fixed: 0, perMile: 0 }, basis: "none" }
}

/** Revenue of one trip. Cancelled trips earn nothing here (late-cancel fees are billed separately). */
export function tripRevenue(
  legs: RevenueLeg[],
  resolved: { rates: RevenueRates; basis: RevenueBasis },
  cancelled = false
): TripRevenue {
  const miles = billableMiles(legs)
  if (cancelled || resolved.basis === "none") {
    return { amount: 0, miles, rates: resolved.rates, basis: cancelled ? resolved.basis : "none" }
  }
  return {
    amount: money(resolved.rates.fixed + resolved.rates.perMile * miles),
    miles,
    rates: resolved.rates,
    basis: resolved.basis,
  }
}
