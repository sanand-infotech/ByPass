// A driver's day as a stop manifest: every pickup and drop-off of the day's
// trips, in the order they were (or are planned to be) served, with when the
// driver actually got there. Arrival comes from the app's recorded time when
// it set one, otherwise from the GPS trail (first fix within the radius).
// Pure and import-free so the unit tests can load it directly.

export type StopStatus = "done" | "arrived" | "pending" | "noShow" | "cancelled"

export type StopLegInput = {
  leg: "appt" | "return"
  /** "HH:MM[:SS]" local wall-clock times, only when their date is the day viewed. */
  pickupTime: string | null
  dropTime: string | null
  /** ISO timestamps the app recorded (trips.actual_time). */
  actualPickup: string | null
  actualDrop: string | null
}

export type StopAddress = { line1: string; line2: string | null } | null

export type StopTripInput = {
  id: number
  tripNumber: string
  status: string | null
  passengerName: string | null
  spaceType: string | null
  noShowAt: string | null
  /** The outbound pickup / drop-off; a return leg runs the other way. */
  pickup: { lat: number; lon: number } | null
  drop: { lat: number; lon: number } | null
  pickupAddress: StopAddress
  dropAddress: StopAddress
  legs: StopLegInput[]
}

export type DayStop = {
  key: string
  /** 1-based order of the day. */
  seq: number
  tripId: number
  tripNumber: string
  leg: "appt" | "return"
  kind: "pickup" | "drop"
  passengerName: string | null
  spaceType: string | null
  address: StopAddress
  lat: number | null
  lon: number | null
  scheduledAt: string | null
  arrivedAt: string | null
  arrivedSource: "app" | "gps" | null
  status: StopStatus
  /** Minutes past the scheduled time (0 = on time); null when either time is unknown. */
  lateMinutes: number | null
}

export type StopSummary = {
  total: number
  done: number
  pickups: { done: number; total: number }
  drops: { done: number; total: number }
  /** Stops with both a schedule and an arrival. */
  timed: number
  onTime: number
}

export type StopOptions = {
  /** How close a GPS fix must be to count as arriving. */
  arriveRadiusM?: number
  /** Ignore passes this long before the scheduled time (the driver driving by earlier). */
  earlyWindowMinutes?: number
  /** A pickup this many minutes after its time is still on time. Drop-offs (appointments) get none. */
  pickupGraceMinutes?: number
}

const DEFAULTS: Required<StopOptions> = { arriveRadiusM: 150, earlyWindowMinutes: 90, pickupGraceMinutes: 15 }

const ms = (iso: string) => Date.parse(iso)

function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6_371_000
  const rad = (x: number) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Local "yyyy-mm-dd" + "HH:MM[:SS]" at a UTC offset in minutes → ISO instant. */
export function localToIso(date: string, time: string | null, utcOffsetMinutes: number): string | null {
  if (!time) return null
  const [y, mo, d] = date.split("-").map(Number)
  const [h, mi] = time.split(":").map(Number)
  if (![y, mo, d, h, mi].every(Number.isFinite)) return null
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - utcOffsetMinutes * 60_000).toISOString()
}

function validIso(s: string | null): string | null {
  return s && !Number.isNaN(ms(s)) ? new Date(ms(s)).toISOString() : null
}

/** First GPS fix within the radius at or after `notBefore`. Points must be sorted by time. */
export function firstArrival(
  points: Array<{ lat: number; lon: number; at: string }>,
  at: { lat: number; lon: number },
  radiusM: number,
  notBefore: number
): string | null {
  for (const p of points) {
    if (ms(p.at) < notBefore) continue
    if (metres(p, at) <= radiusM) return p.at
  }
  return null
}

const PICKED_UP = new Set(["pickedUp", "dropping", "droppedOff", "completed"])
const DROPPED = new Set(["droppedOff", "completed"])

export function buildDayStops(
  trips: StopTripInput[],
  points: Array<{ lat: number; lon: number; at: string }>,
  date: string,
  utcOffsetMinutes: number,
  options: StopOptions = {}
): { stops: DayStop[]; summary: StopSummary } {
  const o = { ...DEFAULTS, ...options }
  const pts = [...points].sort((a, b) => ms(a.at) - ms(b.at))
  const stops: Omit<DayStop, "seq">[] = []

  for (const t of trips) {
    const cancelled = t.status === "cancelled"
    const noShow = !!t.noShowAt
    // Return legs come after the outbound one, so their GPS search starts after it.
    const legs = [...t.legs].sort((a, b) => (a.leg === b.leg ? 0 : a.leg === "appt" ? -1 : 1))
    let after = -Infinity

    for (const leg of legs) {
      const outbound = leg.leg === "appt"
      const from = outbound ? t.pickup : t.drop
      const to = outbound ? t.drop : t.pickup
      const fromAddr = outbound ? t.pickupAddress : t.dropAddress
      const toAddr = outbound ? t.dropAddress : t.pickupAddress
      const pickupAt = localToIso(date, leg.pickupTime, utcOffsetMinutes)
      const dropAt = localToIso(date, leg.dropTime, utcOffsetMinutes)

      const arrive = (where: { lat: number; lon: number } | null, scheduled: string | null, app: string | null) => {
        const fromApp = validIso(app)
        if (fromApp) return { at: fromApp, source: "app" as const }
        if (!where) return { at: null, source: null }
        const notBefore = Math.max(after, scheduled ? ms(scheduled) - o.earlyWindowMinutes * 60_000 : -Infinity)
        const gps = firstArrival(pts, where, o.arriveRadiusM, notBefore)
        return gps ? { at: gps, source: "gps" as const } : { at: null, source: null }
      }

      const pu = arrive(from, pickupAt, leg.actualPickup)
      if (pu.at) after = ms(pu.at)
      const dr = arrive(to, dropAt, leg.actualDrop)
      if (dr.at) after = ms(dr.at)

      // Trip status only describes the outbound leg once a return leg exists.
      const statusApplies = outbound || t.status === "completed"
      const puDone = !!validIso(leg.actualPickup) || (statusApplies && !!t.status && PICKED_UP.has(t.status))
      const drDone = !!validIso(leg.actualDrop) || (statusApplies && !!t.status && DROPPED.has(t.status))

      const statusOf = (kind: "pickup" | "drop", done: boolean, arrived: boolean): StopStatus => {
        if (cancelled) return "cancelled"
        if (noShow && outbound) return kind === "pickup" ? "noShow" : "cancelled"
        if (done) return "done"
        return arrived ? "arrived" : "pending"
      }
      const late = (scheduled: string | null, arrived: string | null, grace: number) =>
        scheduled && arrived ? Math.max(0, Math.round((ms(arrived) - ms(scheduled)) / 60_000) - grace) : null

      stops.push({
        key: `${t.id}-${leg.leg}-pickup`,
        tripId: t.id,
        tripNumber: t.tripNumber,
        leg: leg.leg,
        kind: "pickup",
        passengerName: t.passengerName,
        spaceType: t.spaceType,
        address: fromAddr,
        lat: from?.lat ?? null,
        lon: from?.lon ?? null,
        scheduledAt: pickupAt,
        arrivedAt: pu.at,
        arrivedSource: pu.source,
        status: statusOf("pickup", puDone, !!pu.at),
        lateMinutes: late(pickupAt, pu.at, o.pickupGraceMinutes),
      })
      stops.push({
        key: `${t.id}-${leg.leg}-drop`,
        tripId: t.id,
        tripNumber: t.tripNumber,
        leg: leg.leg,
        kind: "drop",
        passengerName: t.passengerName,
        spaceType: t.spaceType,
        address: toAddr,
        lat: to?.lat ?? null,
        lon: to?.lon ?? null,
        scheduledAt: dropAt,
        arrivedAt: dr.at,
        arrivedSource: dr.source,
        status: statusOf("drop", drDone, !!dr.at),
        lateMinutes: late(dropAt, dr.at, 0),
      })
    }
  }

  // Served order: when the driver got there, else when it's planned; a trip's pickup before its drop-off.
  // Stops are pushed as pickup, drop pairs, so a drop's pickup is the entry before it.
  const sortAt: number[] = []
  stops.forEach((s, i) => {
    const own = s.arrivedAt ?? s.scheduledAt
    let t = own ? ms(own) : Infinity
    if (s.kind === "drop") {
      const pickupAt = sortAt[i - 1]
      // Never before its own pickup; with no time of its own, right after it.
      if (pickupAt !== Infinity && (t === Infinity || t < pickupAt)) t = pickupAt + 1
    }
    sortAt.push(t)
  })
  const out: DayStop[] = stops
    .map((s, i) => ({ s, t: sortAt[i], i }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t === Infinity ? 1 : b.t === Infinity ? -1 : a.t - b.t))
    .map(({ s }, i) => ({ ...s, seq: i + 1 }))

  const live = out.filter((s) => s.status !== "cancelled")
  const count = (k: "pickup" | "drop") => ({
    done: live.filter((s) => s.kind === k && (s.status === "done" || s.status === "noShow")).length,
    total: live.filter((s) => s.kind === k).length,
  })
  const timed = out.filter((s) => s.lateMinutes != null)
  return {
    stops: out,
    summary: {
      total: live.length,
      done: live.filter((s) => s.status === "done" || s.status === "noShow").length,
      pickups: count("pickup"),
      drops: count("drop"),
      timed: timed.length,
      onTime: timed.filter((s) => s.lateMinutes === 0).length,
    },
  }
}
