// Weekly shift pattern for a driver: at most one shift per weekday.
// Pure (no imports) so the unit tests can load it.

export const WEEKDAY_LABEL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const

export type ShiftDay = {
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number
  /** "HH:MM" */
  start: string
  /** "HH:MM"; at or before start means the shift ends the next day. */
  end: string
  vehicleId: number | null
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}

/** Shift length in minutes; an end at or before the start runs past midnight. */
export function shiftMinutes(start: string, end: string): number {
  const d = minutes(end) - minutes(start)
  return d > 0 ? d : d + 24 * 60
}

export function isOvernight(day: Pick<ShiftDay, "start" | "end">): boolean {
  return minutes(day.end) <= minutes(day.start)
}

export function weeklyHours(days: ShiftDay[]): number {
  const total = days.reduce((sum, d) => sum + shiftMinutes(d.start, d.end), 0)
  return Math.round((total / 60) * 10) / 10
}

/** First problem with a week, or null when it can be saved. */
export function validateShiftDays(days: ShiftDay[]): string | null {
  const seen = new Set<number>()
  for (const d of days) {
    if (!Number.isInteger(d.weekday) || d.weekday < 0 || d.weekday > 6) return "Pick a day of the week."
    const name = WEEKDAY_LABEL[d.weekday]
    if (seen.has(d.weekday)) return `${name} has more than one shift.`
    seen.add(d.weekday)
    if (!HHMM.test(d.start) || !HHMM.test(d.end)) return `${name}: enter start and end times.`
    if (d.start === d.end) return `${name}: the shift must end at a different time than it starts.`
  }
  return null
}

/** The pattern's shift for a yyyy-mm-dd date, if any. */
export function shiftForDate(date: string, days: ShiftDay[]): ShiftDay | null {
  const ms = Date.parse(`${date.slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(ms)) return null
  const weekday = new Date(ms).getUTCDay()
  return days.find((d) => d.weekday === weekday) ?? null
}

/** "07:30" -> "7:30 AM" */
export function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number)
  const suffix = h < 12 ? "AM" : "PM"
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`
}

export function formatShift(day: Pick<ShiftDay, "start" | "end">): string {
  return `${formatClock(day.start)} – ${formatClock(day.end)}${isOvernight(day) ? " (next day)" : ""}`
}
