// A trip's legs. A round trip is two journeys: home → destination for the
// appointment, then destination → home for the return. The database stores
// only the outbound addresses (pick_up_address, drop_off_address) plus the
// return times, so the return leg is the outbound one reversed.
// Import-free so the unit tests can load it directly.

export type LegAddress = { street: string; city: string; state: string; zipcode: string } | null

export type TripLeg = {
  kind: "outbound" | "return"
  from: LegAddress
  to: LegAddress
  /** Postgres "HH:MM:SS"; null means "Will Call". */
  pickupTime: string | null
  appointmentTime: string | null
  date: string | null
  pickupComment: string | null
  dropOffComment: string | null
}

export type LegSource = {
  tripType: string | null
  pickUpAddress: LegAddress
  dropOffAddress: LegAddress
  tripTimeOnly: string | null
  appointmentTimeOnly: string | null
  returnTripTimeOnly?: string | null
  returnAppointmentTimeOnly?: string | null
  tripDate?: string | null
  appointmentDate?: string | null
  returnTripDate?: string | null
  pickupComment?: string | null
  dropOffComment?: string | null
  returnPickupComment?: string | null
  returnDropOffComment?: string | null
}

export function isRoundTrip(t: { tripType: string | null }): boolean {
  return t.tripType === "round"
}

/** One leg for a one-way trip, two (outbound then return) for a round trip. */
export function tripLegs(t: LegSource): TripLeg[] {
  const outbound: TripLeg = {
    kind: "outbound",
    from: t.pickUpAddress,
    to: t.dropOffAddress,
    pickupTime: t.tripTimeOnly,
    appointmentTime: t.appointmentTimeOnly,
    date: t.tripDate ?? t.appointmentDate ?? null,
    pickupComment: presentText(t.pickupComment),
    dropOffComment: presentText(t.dropOffComment),
  }
  if (!isRoundTrip(t)) return [outbound]
  return [
    outbound,
    {
      kind: "return",
      from: t.dropOffAddress,
      to: t.pickUpAddress,
      pickupTime: t.returnTripTimeOnly ?? null,
      appointmentTime: t.returnAppointmentTimeOnly ?? null,
      date: t.returnTripDate ?? outbound.date,
      pickupComment: presentText(t.returnPickupComment),
      dropOffComment: presentText(t.returnDropOffComment),
    },
  ]
}

/**
 * Free text from the backend, or null when it's empty or a stringified
 * null ("null", "undefined") that older clients saved instead of nothing.
 */
export function presentText(v: string | null | undefined): string | null {
  const s = (v ?? "").trim()
  if (!s || /^(null|undefined|n\/a|na)$/i.test(s)) return null
  return s
}
