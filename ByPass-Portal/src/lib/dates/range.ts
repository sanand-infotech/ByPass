// Shared date-range logic for list pages (Trips, Past trips, Declined trips,
// Driver earnings, Reports). Works on yyyy-mm-dd strings in UTC so server and
// browser agree, and has no imports so unit tests can load it directly.

export type RangePreset = "today" | "7d" | "30d" | "year" | "all" | "custom"

export const RANGE_PRESET_LABEL: Record<Exclude<RangePreset, "custom">, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  year: "This year",
  all: "All time",
}

export const DEFAULT_PRESETS: Exclude<RangePreset, "custom">[] = ["today", "7d", "30d", "year"]

/** Earliest date "All time" reaches back to. */
export const ALL_TIME_FROM = "2000-01-01"

export type DateRange = { from: string; to: string; preset: RangePreset }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_DATE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Inclusive number of days from `from` to `to`. */
export function rangeDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

export function presetRange(preset: Exclude<RangePreset, "custom">, today: string): { from: string; to: string } {
  switch (preset) {
    case "today":
      return { from: today, to: today }
    case "7d":
      return { from: addDays(today, -6), to: today }
    case "30d":
      return { from: addDays(today, -29), to: today }
    case "year":
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }
    case "all":
      return { from: ALL_TIME_FROM, to: today }
  }
}

/** Names the preset a from/to pair matches, or "custom". */
export function detectPreset(from: string, to: string, today: string, presets = [...DEFAULT_PRESETS, "all" as const]): RangePreset {
  for (const p of presets) {
    const r = presetRange(p, today)
    if (r.from === from && r.to === to) return p
  }
  return "custom"
}

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/**
 * Reads ?range=, ?from=/&to= and the older single-day ?date= from a page's
 * search params. Explicit dates win over a preset name; a reversed range is
 * swapped; anything invalid falls back to `fallback`.
 */
export function resolveDateRange(
  params: Params,
  today: string,
  fallback: Exclude<RangePreset, "custom"> | { from: string; to: string } = "today"
): DateRange {
  const date = one(params.date)
  if (isIsoDate(date)) return { from: date, to: date, preset: detectPreset(date, date, today) }

  let from = one(params.from)
  let to = one(params.to)
  const hasFrom = isIsoDate(from)
  const hasTo = isIsoDate(to)
  if (hasFrom || hasTo) {
    from = hasFrom ? from! : to!
    to = hasTo ? to! : from
    if (from > to) [from, to] = [to, from]
    return { from, to, preset: detectPreset(from, to, today) }
  }

  const range = one(params.range)
  if (range === "today" || range === "7d" || range === "30d" || range === "year" || range === "all") {
    return { ...presetRange(range, today), preset: range }
  }

  if (typeof fallback === "string") return { ...presetRange(fallback, today), preset: fallback }
  return { ...fallback, preset: detectPreset(fallback.from, fallback.to, today) }
}

/** The same-length window just before (-1) or after (+1) this one. */
export function shiftRange(from: string, to: string, direction: -1 | 1): { from: string; to: string } {
  const len = rangeDays(from, to)
  // Whole calendar years step by a year, so "This year" → last year.
  if (from.endsWith("-01-01") && to.endsWith("-12-31") && from.slice(0, 4) === to.slice(0, 4)) {
    const y = Number(from.slice(0, 4)) + direction
    return { from: `${y}-01-01`, to: `${y}-12-31` }
  }
  return { from: addDays(from, direction * len), to: addDays(to, direction * len) }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function short(date: string, withYear: boolean) {
  const [y, m, d] = date.split("-").map(Number)
  return `${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ""}`
}

/** "Dec 12, 2026", "Dec 6 – 12, 2026", "Dec 28, 2026 – Jan 3, 2027". */
export function formatRange(from: string, to: string): string {
  if (from === to) return short(from, true)
  if (from === ALL_TIME_FROM) return `Up to ${short(to, true)}`
  const sameYear = from.slice(0, 4) === to.slice(0, 4)
  if (sameYear && from.slice(5, 7) === to.slice(5, 7)) {
    return `${short(from, false)} – ${Number(to.slice(8, 10))}, ${to.slice(0, 4)}`
  }
  return sameYear ? `${short(from, false)} – ${short(to, true)}` : `${short(from, true)} – ${short(to, true)}`
}
