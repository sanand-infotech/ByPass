// Turns a driver's raw GPS points for one day into a readable timeline
// (pull-out → drive → stop → break → … → pull-in) and light map paths.
// Pure and import-free so the unit tests can load it directly.

export type TrackPoint = {
  lat: number
  lon: number
  /** ISO timestamp. */
  at: string
  onBreak?: boolean
  /** Set for breadcrumbs recorded during a trip. */
  tripId?: number | null
}

export type PullEvent = {
  at: string
  type: "pullOut" | "pullIn"
  lat: number | null
  lon: number | null
  address: string | null
  odometer: string | null
  vehicle: string | null
}

export type Place = { lat: number; lon: number; label: string }

export type TimeMark = { lat: number; lon: number; at: string }

export type TimelineEntry =
  | {
      kind: "pull"
      at: string
      pullType: "pullOut" | "pullIn"
      lat: number | null
      lon: number | null
      label: string | null
      odometer: string | null
      vehicle: string | null
    }
  | {
      kind: "drive"
      start: string
      end: string
      minutes: number
      km: number
      tripId: number | null
      onBreak: boolean
      /** Simplified [lat, lon] path for the map. */
      path: Array<[number, number]>
      /** Where the driver was at roughly even intervals (first and last point included), for time pins. */
      marks: TimeMark[]
    }
  | {
      kind: "stop"
      start: string
      end: string
      minutes: number
      lat: number
      lon: number
      label: string | null
      onBreak: boolean
    }
  | {
      kind: "gap"
      start: string
      end: string
      minutes: number
      /** Between a pull-in and the next pull-out (or before the first pull-out): not working, rather than lost signal. */
      offShift: boolean
    }

export type DaySummary = {
  points: number
  km: number
  drivingMinutes: number
  stoppedMinutes: number
  breakMinutes: number
  stops: number
  firstAt: string | null
  lastAt: string | null
}

export type DayOptions = {
  /** Points within this many metres of a stop's first point belong to the stop. */
  stopRadiusM?: number
  /** Shortest pause that counts as a stop. */
  minStopMinutes?: number
  /** Longer than this with no points (and having moved) is shown as "no signal". */
  gapMinutes?: number
  /** Douglas–Peucker tolerance for map paths. */
  simplifyM?: number
  /** How close a stop must be to a known place to take its name. */
  placeRadiusM?: number
  /** Minutes between time pins along a drive. */
  markEveryMinutes?: number
}

const DEFAULTS: Required<DayOptions> = {
  stopRadiusM: 100,
  minStopMinutes: 5,
  gapMinutes: 15,
  simplifyM: 10,
  placeRadiusM: 150,
  markEveryMinutes: 10,
}

/** UTC instants of local midnight → next midnight for a yyyy-mm-dd and a UTC offset in minutes (IST = 330). */
export function dayWindow(date: string, utcOffsetMinutes: number): { start: string; end: string } {
  const [y, m, d] = date.split("-").map(Number)
  const start = Date.UTC(y, m - 1, d) - utcOffsetMinutes * 60_000
  return { start: new Date(start).toISOString(), end: new Date(start + 86_400_000).toISOString() }
}

export function metresBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_000
  const rad = (x: number) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

const ms = (iso: string) => Date.parse(iso)
const minutesBetween = (a: string, b: string) => Math.max(0, Math.round((ms(b) - ms(a)) / 60_000))
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places

/** Sorted by time, with exact repeats and unusable coordinates dropped. */
export function cleanPoints(points: TrackPoint[]): TrackPoint[] {
  const ok = points.filter(
    (p) =>
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lon) <= 180 &&
      !(p.lat === 0 && p.lon === 0) &&
      !Number.isNaN(ms(p.at))
  )
  ok.sort((a, b) => ms(a.at) - ms(b.at))
  const out: TrackPoint[] = []
  for (const p of ok) {
    const prev = out.at(-1)
    // The app and trip recorder can report the same fix twice; keep the trip-tagged one.
    if (prev && Math.abs(ms(p.at) - ms(prev.at)) < 2000 && metresBetween(prev, p) < 5) {
      if (p.tripId && !prev.tripId) out[out.length - 1] = p
      continue
    }
    out.push(p)
  }
  return out
}

/** Douglas–Peucker on a local flat projection; iterative so long days can't overflow the stack. */
export function simplifyPath(points: Array<{ lat: number; lon: number }>, toleranceM: number): Array<[number, number]> {
  if (points.length <= 2) return points.map((p) => [p.lat, p.lon])
  const lat0 = (points[0].lat * Math.PI) / 180
  const xy = points.map((p) => [p.lon * 111_320 * Math.cos(lat0), p.lat * 110_574] as const)
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = xy[a]
    const [bx, by] = xy[b]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let worst = -1
    let worstD = 0
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i]
      let d: number
      if (len2 === 0) d = Math.hypot(px - ax, py - ay)
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
        d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
      }
      if (d > worstD) {
        worstD = d
        worst = i
      }
    }
    if (worst !== -1 && worstD > toleranceM) {
      keep[worst] = 1
      stack.push([a, worst], [worst, b])
    }
  }
  const out: Array<[number, number]> = []
  keep.forEach((k, i) => k && out.push([round(points[i].lat, 6), round(points[i].lon, 6)]))
  return out
}

/**
 * Points along a drive at least `everyMinutes` apart, always including the
 * first and last, so the map can show what time the driver was where.
 */
export function timeMarks(points: TrackPoint[], everyMinutes: number): TimeMark[] {
  if (points.length === 0) return []
  const step = Math.max(1, everyMinutes) * 60_000
  const out: TimeMark[] = []
  let lastAt = -Infinity
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const t = Date.parse(p.at)
    const isLast = i === points.length - 1
    if (t - lastAt >= step || isLast) {
      // Don't crowd the end pin onto a mark taken moments before.
      if (isLast && out.length > 1 && t - lastAt < step / 3) out.pop()
      out.push({ lat: p.lat, lon: p.lon, at: p.at })
      lastAt = t
    }
  }
  return out
}

function nearestPlace(p: { lat: number; lon: number }, places: Place[], radius: number): string | null {
  let best: string | null = null
  let bestD = radius
  for (const pl of places) {
    const d = metresBetween(p, pl)
    if (d <= bestD) {
      bestD = d
      best = pl.label
    }
  }
  return best
}

function majority(pts: TrackPoint[], test: (p: TrackPoint) => boolean) {
  return pts.filter(test).length * 2 > pts.length
}

function dominantTrip(pts: TrackPoint[]): number | null {
  const counts = new Map<number, number>()
  for (const p of pts) if (p.tripId) counts.set(p.tripId, (counts.get(p.tripId) ?? 0) + 1)
  let best: number | null = null
  let bestN = 0
  for (const [id, n] of counts) if (n > bestN) [best, bestN] = [id, n]
  return best != null && bestN * 2 >= pts.length ? best : null
}

/**
 * Builds the day: stops are runs of points that stay within `stopRadiusM`
 * for at least `minStopMinutes`; everything between stops is driving, split
 * where the phone went quiet for longer than `gapMinutes`. Break state comes
 * from the points themselves (the driver's "on break" switch).
 */
export function buildDayTimeline(
  rawPoints: TrackPoint[],
  pulls: PullEvent[] = [],
  places: Place[] = [],
  options: DayOptions = {}
): { entries: TimelineEntry[]; summary: DaySummary } {
  const o = { ...DEFAULTS, ...options }
  const pts = cleanPoints(rawPoints)
  const n = pts.length
  const minStop = o.minStopMinutes * 60_000
  const gap = o.gapMinutes * 60_000

  const stops: Array<[number, number]> = []
  // A stop never bridges a silence: hours without data aren't "parked", they're unknown.
  // `last` is the stop's latest point; the time since it must not be a silence.
  const near = (first: number, last: number, b: number) =>
    metresBetween(pts[first], pts[b]) <= o.stopRadiusM && ms(pts[b].at) - ms(pts[last].at) <= gap
  for (let i = 0; i < n; ) {
    let j = i
    for (;;) {
      if (j + 1 < n && near(i, j, j + 1)) {
        j++
        continue
      }
      // Up to two stray fixes inside a stop (GPS drift) don't end it.
      let k = j + 2
      while (k < n && k <= j + 3 && !near(i, j, k)) k++
      if (k < n && k <= j + 3) {
        j = k
        continue
      }
      break
    }
    if (ms(pts[j].at) - ms(pts[i].at) >= minStop) {
      stops.push([i, j])
      i = j + 1
    } else i++
  }

  const entries: TimelineEntry[] = []

  const pushDrive = (a: number, b: number) => {
    if (b <= a) return
    const seg = pts.slice(a, b + 1)
    let metres = 0
    let reach = 0
    for (let k = 1; k < seg.length; k++) {
      metres += metresBetween(seg[k - 1], seg[k])
      reach = Math.max(reach, metresBetween(seg[0], seg[k]))
    }
    // GPS drift around one spot adds up to "distance" without going anywhere.
    if (metres < 50 || reach < o.stopRadiusM) return
    entries.push({
      kind: "drive",
      start: seg[0].at,
      end: seg[seg.length - 1].at,
      minutes: minutesBetween(seg[0].at, seg[seg.length - 1].at),
      km: round(metres / 1000, 2),
      tripId: dominantTrip(seg),
      onBreak: majority(seg, (p) => !!p.onBreak),
      path: simplifyPath(seg, o.simplifyM),
      marks: timeMarks(seg, o.markEveryMinutes),
    })
  }

  const pushMoving = (a: number, b: number) => {
    let segStart = a
    for (let k = a; k < b; k++) {
      if (ms(pts[k + 1].at) - ms(pts[k].at) > gap) {
        pushDrive(segStart, k)
        entries.push({
          kind: "gap",
          start: pts[k].at,
          end: pts[k + 1].at,
          minutes: minutesBetween(pts[k].at, pts[k + 1].at),
          offShift: false,
        })
        segStart = k + 1
      }
    }
    pushDrive(segStart, b)
  }

  let cursor = 0
  for (const [i, j] of stops) {
    pushMoving(cursor, i)
    const seg = pts.slice(i, j + 1)
    const lat = seg.reduce((s, p) => s + p.lat, 0) / seg.length
    const lon = seg.reduce((s, p) => s + p.lon, 0) / seg.length
    entries.push({
      kind: "stop",
      start: pts[i].at,
      end: pts[j].at,
      minutes: minutesBetween(pts[i].at, pts[j].at),
      lat: round(lat, 6),
      lon: round(lon, 6),
      label: nearestPlace({ lat, lon }, places, o.placeRadiusM),
      onBreak: majority(seg, (p) => !!p.onBreak),
    })
    cursor = j
  }
  if (n > 0) pushMoving(cursor, n - 1)

  for (const p of pulls) {
    entries.push({
      kind: "pull",
      at: p.at,
      pullType: p.type,
      lat: p.lat,
      lon: p.lon,
      label: p.address || (p.lat != null && p.lon != null ? nearestPlace({ lat: p.lat, lon: p.lon }, places, o.placeRadiusM) : null),
      odometer: p.odometer,
      vehicle: p.vehicle,
    })
  }

  const startOf = (e: TimelineEntry) => ms(e.kind === "pull" ? e.at : e.start)
  // Pull-outs sort before anything at the same instant, pull-ins after.
  const tie = (e: TimelineEntry) => (e.kind === "pull" ? (e.pullType === "pullOut" ? -1 : 1) : 0)
  entries.sort((a, b) => startOf(a) - startOf(b) || tie(a) - tie(b))

  // A silence counts as off shift when the last pull before it was a pull-in, or it ends at the first pull-out.
  const sortedPulls = [...pulls].sort((a, b) => ms(a.at) - ms(b.at))
  for (const e of entries) {
    if (e.kind !== "gap") continue
    const before = sortedPulls.filter((p) => ms(p.at) <= ms(e.start)).at(-1)
    const firstOutAfter = sortedPulls.find((p) => p.type === "pullOut" && ms(p.at) >= ms(e.start))
    e.offShift =
      before?.type === "pullIn" ||
      (!!firstOutAfter && ms(firstOutAfter.at) <= ms(e.end) + 60_000 && before?.type !== "pullOut")
  }

  const drives = entries.filter((e) => e.kind === "drive")
  const stopEntries = entries.filter((e) => e.kind === "stop")
  return {
    entries,
    summary: {
      points: n,
      km: round(drives.reduce((s, e) => s + e.km, 0), 1),
      drivingMinutes: drives.reduce((s, e) => s + e.minutes, 0),
      stoppedMinutes: stopEntries.filter((e) => !e.onBreak).reduce((s, e) => s + e.minutes, 0),
      breakMinutes:
        stopEntries.filter((e) => e.onBreak).reduce((s, e) => s + e.minutes, 0) +
        drives.filter((e) => e.onBreak).reduce((s, e) => s + e.minutes, 0),
      stops: stopEntries.length,
      firstAt: n ? pts[0].at : null,
      lastAt: n ? pts[n - 1].at : null,
    },
  }
}
