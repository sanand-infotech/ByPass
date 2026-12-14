// Pricing a trip with a contractor source's billing profile. Pure and import-free so node:test can load it.
//
// A profile prices each leg (a round trip has two): base fare + per-mile rate for the miles beyond the
// included miles, never below the minimum fare, plus surcharges for wheelchair/stretcher service and
// extra passengers. Billed trips keep the amount frozen on them, so later profile edits can't change an
// invoice that already went out.

export type SourceBillingProfile = {
  id: number
  fundingSourceId: number
  name: string
  isActive: boolean
  baseFare: number
  perMileRate: number
  includedMiles: number
  minimumFare: number
  wheelchairSurcharge: number
  stretcherSurcharge: number
  extraPassengerSurcharge: number
  overrideTripRates: boolean
  notes: string | null
}

export type ProfileTrip = {
  tripType: "one" | "round" | null
  /** "amb" | "wch" | "str" | "brk" */
  spaceType: string | null
  wheelChair?: boolean | null
  /** mileage JSON: { pickup: {...}, return: {...} } */
  mileage: unknown
  extraPassengers?: unknown
  /** The trip's own rates (null/0 when none typed). */
  perMile: number | null
  fixed: number | null
  billedAt: string | null
}

export type ProfilePrice = {
  amount: number
  miles: number
  legs: number
  /** How the amount was found: by the profile, or the trip's own rates won. */
  source: "profile" | "trip"
}

function num(v: unknown): number {
  if (v == null || v === "") return 0
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""))
  return Number.isFinite(n) ? n : 0
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function legMiles(leg: unknown): number {
  if (!leg || typeof leg !== "object" || Array.isArray(leg)) return 0
  const l = leg as Record<string, unknown>
  return num(l.customer_miles) || num(l.customerMiles) || num(l.miles_covered) || num(l.milesCovered) || num(l.miles)
}

function extraPassengerCount(v: unknown): number {
  if (Array.isArray(v)) return v.length
  if (typeof v === "number") return Math.max(0, Math.floor(v))
  if (v && typeof v === "object") return Object.keys(v).length
  return 0
}

/** True when the trip's own typed rates should be used instead of the profile. */
export function tripRatesWin(trip: ProfileTrip, profile: SourceBillingProfile | null): boolean {
  const hasOwn = (trip.perMile ?? 0) > 0 || (trip.fixed ?? 0) > 0
  if (!profile || !profile.isActive) return true
  // Billed trips are frozen at the amount written on them when they were billed.
  if (trip.billedAt && hasOwn) return true
  return hasOwn && !profile.overrideTripRates
}

/** Prices a trip with a profile. Returns null when the trip's own rates win (caller uses those). */
export function priceWithProfile(trip: ProfileTrip, profile: SourceBillingProfile | null): ProfilePrice | null {
  if (!profile || tripRatesWin(trip, profile)) return null
  const m = (trip.mileage && typeof trip.mileage === "object" ? trip.mileage : {}) as Record<string, unknown>
  const legs = trip.tripType === "round" ? [legMiles(m.pickup), legMiles(m.return)] : [legMiles(m.pickup) + legMiles(m.return)]

  const space = trip.spaceType
  const surcharge =
    (space === "str" ? profile.stretcherSurcharge : 0) +
    (space === "wch" || (space !== "str" && trip.wheelChair) ? profile.wheelchairSurcharge : 0) +
    extraPassengerCount(trip.extraPassengers) * profile.extraPassengerSurcharge

  let amount = 0
  for (const miles of legs) {
    const distance = Math.max(0, miles - profile.includedMiles)
    const fare = Math.max(profile.minimumFare, profile.baseFare + distance * profile.perMileRate)
    amount += fare + surcharge
  }
  return {
    amount: round2(amount),
    miles: round2(legs.reduce((s, x) => s + x, 0)),
    legs: legs.length,
    source: "profile",
  }
}

/** Parses a source_billing_profiles row (numeric columns arrive as strings). */
export function profileFromRow(r: Record<string, unknown>): SourceBillingProfile {
  return {
    id: Number(r.id),
    fundingSourceId: Number(r.funding_source_id),
    name: String(r.name ?? ""),
    isActive: r.is_active !== false,
    baseFare: num(r.base_fare),
    perMileRate: num(r.per_mile_rate),
    includedMiles: num(r.included_miles),
    minimumFare: num(r.minimum_fare),
    wheelchairSurcharge: num(r.wheelchair_surcharge),
    stretcherSurcharge: num(r.stretcher_surcharge),
    extraPassengerSurcharge: num(r.extra_passenger_surcharge),
    overrideTripRates: r.override_trip_rates !== false,
    notes: typeof r.notes === "string" ? r.notes : null,
  }
}

/** The trip columns a profile needs, as they come from the trips table. */
export type ProfileTripRow = {
  trip_type?: string | null
  space_type?: string | null
  wheel_chair?: boolean | null
  mileage?: unknown
  extra_passengers?: unknown
  charges_per_mile?: string | number | null
  fixed_charges?: string | number | null
  billed_at?: string | null
}

function ownRate(v: string | number | null | undefined): number | null {
  if (v == null || v === "") return null
  return num(v)
}

/** The profile's price for a trips row, or null when the trip's own (or default) rates apply. */
export function profileChargeForRow(row: ProfileTripRow, profile: SourceBillingProfile | null | undefined): ProfilePrice | null {
  if (!profile) return null
  return priceWithProfile(
    {
      tripType: row.trip_type === "round" ? "round" : row.trip_type === "one" ? "one" : null,
      spaceType: row.space_type ?? null,
      wheelChair: row.wheel_chair ?? null,
      mileage: row.mileage,
      extraPassengers: row.extra_passengers,
      perMile: ownRate(row.charges_per_mile),
      fixed: ownRate(row.fixed_charges),
      billedAt: row.billed_at ?? null,
    },
    profile
  )
}
