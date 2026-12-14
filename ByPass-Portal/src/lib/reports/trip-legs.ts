// One report row per leg of a trip: a round trip is the outbound journey and
// the return (the outbound addresses reversed), each with its own miles,
// actual pickup / arrival times and passenger signature.
// Pure (relative .ts imports only) so the unit tests can load it.

import { presentText, type LegAddress } from "../trips/legs.ts"

export type LegKind = "outbound" | "return"

export type ReportLegInput = {
  tripType: string | null
  pickUpAddress: unknown
  dropOffAddress: unknown
  tripTime: string | null
  appointmentTime: string | null
  returnTripTime: string | null
  returnAppointmentTime: string | null
  tripDate: string | null
  returnTripDate: string | null
  mileage: unknown
  actualTime: unknown
  signatureTimestamp: unknown
  /** Whether trips.appt_sign / trips.return_sign hold an image. */
  hasApptSign: boolean
  hasReturnSign: boolean
}

export type ReportLeg = {
  kind: LegKind
  date: string | null
  /** Scheduled pickup "HH:MM[:SS]"; null = will call. */
  pickupTime: string | null
  appointmentTime: string | null
  from: string
  to: string
  /** Planned miles for this leg. */
  miles: number
  /** Miles the driver recorded for this leg. */
  milesCovered: number
  /** ISO timestamps from trips.actual_time. */
  actualPickup: string | null
  actualDropoff: string | null
  /** Which signature column holds this leg's image, if any. */
  signature: "appt" | "return" | null
  /** When the passenger confirmed in the app without drawing a signature. */
  verifiedAt: string | null
}

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[,\s]/g, ""))
  return Number.isFinite(n) ? n : 0
}

/** "1 Main St, Springfield, IL, 62701"; "—" when empty. */
export function addressText(v: unknown): string {
  const a = obj(v) as LegAddress | null
  if (!a) return "—"
  const parts = [a.street, a.city, a.state, a.zipcode].map((p) => presentText(String(p ?? ""))).filter(Boolean)
  return parts.length ? parts.join(", ") : "—"
}

/** Planned and covered miles of one leg, reading both snake_case and camelCase keys. */
export function legMiles(mileage: unknown, kind: LegKind): { miles: number; milesCovered: number } {
  const leg = obj(obj(mileage)?.[kind === "outbound" ? "pickup" : "return"])
  if (!leg) return { miles: 0, milesCovered: 0 }
  return { miles: num(leg.miles), milesCovered: num(leg.miles_covered ?? leg.milesCovered) }
}

function iso(v: unknown): string | null {
  if (v == null || v === "") return null
  const ms = typeof v === "number" ? v : Date.parse(String(v))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** Actual pickup and arrival of one leg from trips.actual_time. */
export function legActual(actual: unknown, kind: LegKind): { pickup: string | null; drop: string | null } {
  const leg = obj(obj(actual)?.[kind === "outbound" ? "pickup" : "return"])
  return { pickup: iso(leg?.pickup), drop: iso(leg?.drop) }
}

/**
 * Where a leg's passenger signature lives. The apps write a one-way trip's
 * signature to return_sign (timestamp under "return"), and a round trip's
 * outbound to appt_sign ("pickup") and its return to return_sign ("return");
 * a one-way trip falls back to appt_sign for clients that wrote it there.
 */
export function legSignature(
  t: Pick<ReportLegInput, "tripType" | "hasApptSign" | "hasReturnSign" | "signatureTimestamp">,
  kind: LegKind
): { signature: "appt" | "return" | null; verifiedAt: string | null } {
  const ts = obj(t.signatureTimestamp)
  const round = t.tripType === "round"
  if (kind === "return" || !round) {
    if (!round && !t.hasReturnSign && t.hasApptSign) return { signature: "appt", verifiedAt: iso(ts?.pickup) ?? iso(ts?.return) }
    return { signature: t.hasReturnSign ? "return" : null, verifiedAt: iso(ts?.return) ?? (round ? null : iso(ts?.pickup)) }
  }
  return { signature: t.hasApptSign ? "appt" : null, verifiedAt: iso(ts?.pickup) }
}

/** The trip's legs in order: outbound, then the return for a round trip. */
export function reportLegs(t: ReportLegInput): ReportLeg[] {
  const kinds: LegKind[] = t.tripType === "round" ? ["outbound", "return"] : ["outbound"]
  return kinds.map((kind) => {
    const out = kind === "outbound"
    const { miles, milesCovered } = legMiles(t.mileage, kind)
    const actual = legActual(t.actualTime, kind)
    return {
      kind,
      date: out ? t.tripDate : (t.returnTripDate ?? t.tripDate),
      pickupTime: out ? t.tripTime : t.returnTripTime,
      appointmentTime: out ? t.appointmentTime : t.returnAppointmentTime,
      from: addressText(out ? t.pickUpAddress : t.dropOffAddress),
      to: addressText(out ? t.dropOffAddress : t.pickUpAddress),
      miles,
      milesCovered,
      actualPickup: actual.pickup,
      actualDropoff: actual.drop,
      ...legSignature(t, kind),
    }
  })
}

/** Image type of stored signature bytes, or null when they aren't an image we can show. */
export function imageMime(bytes: ArrayLike<number> | null | undefined): "image/png" | "image/jpeg" | null {
  if (!bytes || bytes.length < 4) return null
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png"
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg"
  return null
}

/** Last six characters of a VIN, as trip logs ask for. */
export function vinTail(vin: string | null | undefined): string | null {
  const v = presentText(vin)?.replace(/\s/g, "")
  return v ? v.slice(-6).toUpperCase() : null
}

/** What is missing for a leg to count as verified service, in plain words; empty when verified. */
export function legGaps(l: Pick<ReportLeg, "actualPickup" | "actualDropoff" | "signature" | "verifiedAt">): string[] {
  const gaps: string[] = []
  if (!l.actualPickup) gaps.push("pickup time")
  if (!l.actualDropoff) gaps.push("drop-off time")
  if (!l.signature && !l.verifiedAt) gaps.push("passenger signature")
  return gaps
}

/**
 * Verified service: the trip is completed and, on every leg, the driver
 * recorded the actual pickup and drop-off and the passenger signed (or
 * confirmed in the app).
 */
export function tripVerified(status: string | null, legs: ReportLeg[]): boolean {
  return status === "completed" && legs.length > 0 && legs.every((l) => legGaps(l).length === 0)
}
