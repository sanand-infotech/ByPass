// Org time-zone helpers. Scheduled trip dates and times are the org's wall
// clock; the drivers' apps record events (actual pickups, pull-outs,
// signatures) as true UTC instants. These convert between the two with Intl
// only, so the module has no imports and the unit tests can load it.

/** A valid IANA zone name (trimmed), else null. */
export function validTimeZone(tz: string | null | undefined): string | null {
  const name = tz?.trim()
  if (!name) return null
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name })
    return name
  } catch {
    return null
  }
}

const partsFormat = new Map<string, Intl.DateTimeFormat>()
function wallParts(ms: number, timeZone: string) {
  let f = partsFormat.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    })
    partsFormat.set(timeZone, f)
  }
  const parts = f.formatToParts(new Date(ms))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return { year: n("year"), month: n("month"), day: n("day"), hour: n("hour") % 24, minute: n("minute"), second: n("second") }
}

/** How far `timeZone`'s wall clock is ahead of UTC at instant `ms`, in ms. */
function zoneOffset(ms: number, timeZone: string): number {
  const p = wallParts(ms, timeZone)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
}

/**
 * "yyyy-mm-dd" + "HH:MM[:SS]" read as wall-clock time in `timeZone`, as a
 * UTC instant (ms). An unknown zone is treated as UTC. A wall time that a
 * DST change skips resolves to the instant just after the gap; one that
 * happens twice resolves to the first.
 */
export function zonedTimeToUtc(date: string | null, time: string | null, timeZone = "UTC"): number | null {
  if (!date || !time) return null
  const t = time.length === 5 ? `${time}:00` : time.slice(0, 8)
  const asUtc = Date.parse(`${date.slice(0, 10)}T${t}Z`)
  if (Number.isNaN(asUtc)) return null
  const zone = validTimeZone(timeZone)
  if (!zone || zone === "UTC") return asUtc
  const first = asUtc - zoneOffset(asUtc, zone)
  const second = asUtc - zoneOffset(first, zone)
  const fits = [first, second].filter((c) => c + zoneOffset(c, zone) === asUtc)
  // Two fits: the wall time happens twice (take the first). None: it falls in a gap.
  return fits.length > 0 ? Math.min(...fits) : Math.max(first, second)
}

/** Parses a stored timestamp; one without an offset is taken as UTC. */
export function instant(value: string | number | null | undefined): number | null {
  if (value == null || value === "") return null
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  const s = value.trim()
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s) ? `${s.replace(" ", "T")}Z` : s)
  return Number.isNaN(ms) ? null : ms
}

/** The org-local calendar date (yyyy-mm-dd) of a stored timestamp. */
export function localDate(value: string | number | null | undefined, timeZone = "UTC"): string | null {
  const ms = instant(value)
  if (ms == null) return null
  const zone = validTimeZone(timeZone) ?? "UTC"
  const p = wallParts(ms, zone)
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`
}

/**
 * The UTC bounds of org-local days `from`..`to` (inclusive), as ISO strings
 * for a timestamptz filter: `gte(start)` and `lt(end)`.
 */
export function localDayBounds(from: string, to: string, timeZone = "UTC"): { start: string; end: string } {
  const next = new Date(`${to.slice(0, 10)}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const start = zonedTimeToUtc(from, "00:00", timeZone) ?? Date.parse(`${from}T00:00:00Z`)
  const end = zonedTimeToUtc(next.toISOString().slice(0, 10), "00:00", timeZone) ?? next.getTime()
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
}

/** "8:32 AM" in `timeZone`; "—" when there is no time. */
export function zoneClock(value: string | number | null | undefined, timeZone = "UTC"): string {
  const ms = instant(value)
  if (ms == null) return value ? String(value) : "—"
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: validTimeZone(timeZone) ?? "UTC" })
}

/** "Dec 14, 2026, 8:32 AM" in `timeZone`; "—" when there is no time. */
export function zoneStamp(value: string | number | null | undefined, timeZone = "UTC"): string {
  const ms = instant(value)
  if (ms == null) return value ? String(value) : "—"
  return new Date(ms).toLocaleString("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: validTimeZone(timeZone) ?? "UTC",
  })
}

/** Today's date (yyyy-mm-dd) on the org's wall clock. */
export function todayInZone(timeZone = "UTC"): string {
  return localDate(Date.now(), timeZone) ?? new Date().toISOString().slice(0, 10)
}
