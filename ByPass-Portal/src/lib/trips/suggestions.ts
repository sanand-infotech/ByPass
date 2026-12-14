/**
 * Booking suggestions from a passenger's trip history, for the New trip form: the places they travel
 * between, their usual destination, and the details of their last trip to repeat it.
 * Pure functions (no I/O), so they can be unit tested.
 */

export type SuggestionAddress = { street: string; city: string; state: string; zipcode: string }
export type LatLon = { lat: number; lon: number }

/** The trip columns the suggestions read. */
export type HistoryTrip = {
  trip_date: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_time_only: string | null
  trip_type: string | null
  trip_way: string | null
  trip_status: string | null
  space_type: string | null
  funding_source: number | null
  authorization: string | null
  pickup_comment: string | null
  destination_name: string | null
  pick_up_address: unknown
  drop_off_address: unknown
  pickup_latlong: string | null
  drop_latlong: string | null
}

export type SuggestedPlace = {
  /** Normalized address, unique per place. */
  key: string
  label: string
  address: SuggestionAddress
  point: LatLon | null
  /** Trips that started or ended here. */
  uses: number
  /** Trips that ended here: the place is a destination, not a pickup. */
  dropOffs: number
  lastUsed: string | null
  isHome: boolean
}

export type RepeatTemplate = {
  fromDate: string | null
  pickup: SuggestionAddress
  pickupPoint: LatLon | null
  dropoff: SuggestionAddress
  dropoffPoint: LatLon | null
  destinationName: string | null
  pickupTime: string | null
  appointmentTime: string | null
  round: boolean
  returnTime: string | null
  spaceType: string | null
  fundingSourceId: number | null
  authorization: string | null
  notes: string | null
}

export type BookingSuggestions = {
  places: SuggestedPlace[]
  usualDestination: SuggestedPlace | null
  lastTrip: RepeatTemplate | null
  /** Most recent non-empty pickup note (gate codes, entrances): usually the same every trip. */
  usualNotes: string | null
  tripCount: number
}

export function toAddress(raw: unknown): SuggestionAddress | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "")
  const a = { street: s(o.street), city: s(o.city), state: s(o.state), zipcode: s(o.zipcode) }
  return a.street ? a : null
}

export function addressKey(a: SuggestionAddress): string {
  return [a.street, a.city, a.state, a.zipcode].map((p) => p.toLowerCase().replace(/[.,#]/g, "").replace(/\s+/g, " ").trim()).join("|")
}

export function parsePoint(raw: string | null | undefined): LatLon | null {
  if (!raw) return null
  const [a, b] = raw.split(",").map((p) => Number(p.trim()))
  if (!Number.isFinite(a) || !Number.isFinite(b) || (a === 0 && b === 0)) return null
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null
  return { lat: a, lon: b }
}

const hhmm = (t: string | null | undefined) => (t && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : null)
const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null)

/** Return legs and round-trip "B" rows are the ride home: their drop-off is the passenger's start point. */
function isReturnLeg(t: HistoryTrip): boolean {
  return t.trip_way === "return" || t.trip_way === "ret"
}

/**
 * @param trips  the passenger's trips, any order
 * @param home   the passenger's home address on file, if any
 * @param limit  how many places to return
 */
export function buildBookingSuggestions(
  trips: HistoryTrip[],
  home: SuggestionAddress | null,
  limit = 6
): BookingSuggestions {
  const sorted = [...trips].sort((x, y) => {
    const a = `${x.trip_date ?? ""}T${x.trip_time_only ?? ""}`
    const b = `${y.trip_date ?? ""}T${y.trip_time_only ?? ""}`
    return a < b ? 1 : a > b ? -1 : 0
  })
  const homeKey = home ? addressKey(home) : null
  const byKey = new Map<string, SuggestedPlace>()

  const add = (raw: unknown, point: string | null, label: string | null, date: string | null, dropOff: boolean) => {
    const a = toAddress(raw)
    if (!a) return
    const key = addressKey(a)
    const isHome = key === homeKey
    const existing = byKey.get(key)
    if (existing) {
      existing.uses += 1
      if (dropOff) existing.dropOffs += 1
      if (!existing.point) existing.point = parsePoint(point)
      // Keep the first (most recent) real name; "Home" is only a fallback label.
      if (label && (existing.label === a.street || existing.label === "Home") && !isHome) existing.label = label
      return
    }
    byKey.set(key, {
      key,
      label: isHome ? "Home" : (label ?? a.street),
      address: a,
      point: parsePoint(point),
      uses: 1,
      dropOffs: dropOff ? 1 : 0,
      lastUsed: date,
      isHome,
    })
  }

  for (const t of sorted) {
    const name = text(t.destination_name)
    // destination_name names the drop-off of that row; "Home" labels are not useful as a place name.
    const dropLabel = name && name.toLowerCase() !== "home" ? name : null
    add(t.pick_up_address, t.pickup_latlong, null, t.trip_date, false)
    add(t.drop_off_address, t.drop_latlong, dropLabel, t.trip_date, true)
  }

  if (home && homeKey && !byKey.has(homeKey)) {
    byKey.set(homeKey, { key: homeKey, label: "Home", address: home, point: null, uses: 0, dropOffs: 0, lastUsed: null, isHome: true })
  }

  const ranked = [...byKey.values()].sort((a, b) => {
    if (a.isHome !== b.isHome) return a.isHome ? -1 : 1
    if (b.uses !== a.uses) return b.uses - a.uses
    return (b.lastUsed ?? "").localeCompare(a.lastUsed ?? "")
  })

  // Usual destination: the non-home place they are most often dropped at on the way to an appointment.
  const outboundDrops = new Map<string, number>()
  for (const t of sorted) {
    if (isReturnLeg(t)) continue
    const a = toAddress(t.drop_off_address)
    if (!a) continue
    const key = addressKey(a)
    if (key === homeKey) continue
    outboundDrops.set(key, (outboundDrops.get(key) ?? 0) + 1)
  }
  let usualDestination: SuggestedPlace | null = null
  for (const [key, count] of outboundDrops) {
    const place = byKey.get(key)
    if (!place) continue
    if (!usualDestination || count > (outboundDrops.get(usualDestination.key) ?? 0)) usualDestination = place
  }

  const last = sorted.find((t) => t.trip_status !== "cancelled" && !isReturnLeg(t) && toAddress(t.pick_up_address) && toAddress(t.drop_off_address))
  const lastTrip: RepeatTemplate | null = last
    ? {
        fromDate: last.trip_date,
        pickup: toAddress(last.pick_up_address)!,
        pickupPoint: parsePoint(last.pickup_latlong),
        dropoff: toAddress(last.drop_off_address)!,
        dropoffPoint: parsePoint(last.drop_latlong),
        destinationName: text(last.destination_name),
        pickupTime: hhmm(last.trip_time_only),
        appointmentTime: hhmm(last.appointment_time_only),
        round: last.trip_type === "round",
        returnTime: last.trip_type === "round" ? hhmm(last.return_trip_time_only) : null,
        spaceType: text(last.space_type),
        fundingSourceId: last.funding_source ?? null,
        authorization: text(last.authorization),
        notes: text(last.pickup_comment),
      }
    : null

  const usualNotes = sorted.map((t) => text(t.pickup_comment)).find((n) => n !== null) ?? null

  return { places: ranked.slice(0, limit), usualDestination, lastTrip, usualNotes, tripCount: trips.length }
}

/** Straight-line miles between two points (haversine). */
export function straightLineMiles(a: LatLon, b: LatLon): number {
  const R = 3958.8
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}
