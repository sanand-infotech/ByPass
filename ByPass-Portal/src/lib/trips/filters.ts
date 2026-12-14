/** Trip list filters shared by the Trips page and the dashboard links into it. */

export type TripFilter = "all" | "unassigned" | "late" | "pending" | "active" | "completed" | "cancelled"

export const TRIP_FILTERS: { value: TripFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unassigned", label: "No driver" },
  { value: "late", label: "Late" },
  { value: "pending", label: "Pending" },
  { value: "active", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
]

export const IN_PROGRESS = ["started", "pickedUp", "dropping", "droppedOff"] as const

/**
 * Reads `?status=` (and the dashboard's older `?driver=unassigned`) into a
 * filter. Unknown values fall back to "all".
 */
export function parseTripFilter(
  status: string | string[] | undefined,
  driver?: string | string[] | undefined
): TripFilter {
  const s = Array.isArray(status) ? status[0] : status
  const d = Array.isArray(driver) ? driver[0] : driver
  if (d === "unassigned") return "unassigned"
  return TRIP_FILTERS.some((f) => f.value === s) ? (s as TripFilter) : "all"
}

/**
 * Which pending trips count as "late" on `date`: on a past day every pending
 * trip is late, on a future day none are, today it's those whose appointment
 * time has already passed.
 */
export function lateRule(date: string, today: string, nowTime: string): { kind: "all" } | { kind: "none" } | { kind: "before"; time: string } {
  if (date < today) return { kind: "all" }
  if (date > today) return { kind: "none" }
  return { kind: "before", time: nowTime }
}

/**
 * "Late" over a date range (pending trips past their appointment). A range
 * that ends before today is all late; one that starts after today has none;
 * a single day that is today uses the time; a longer range that includes
 * today is earlier days plus today's trips before now.
 */
export function lateRangeRule(
  from: string,
  to: string,
  today: string,
  nowTime: string
): { kind: "all" } | { kind: "none" } | { kind: "before"; time: string } | { kind: "or"; clause: string } {
  if (from === to) return lateRule(from, today, nowTime)
  if (to < today) return { kind: "all" }
  if (from > today) return { kind: "none" }
  return {
    kind: "or",
    clause: `appointment_date.lt.${today},and(appointment_date.eq.${today},appointment_time_only.lt.${nowTime})`,
  }
}

/**
 * Makes free text safe to drop into a PostgREST `or=(...)` filter: removes
 * the characters that filter syntax gives meaning to and caps the length.
 */
export function sanitizeSearch(q: string | string[] | undefined): string {
  const raw = Array.isArray(q) ? q[0] : q
  return (raw ?? "")
    .replace(/[,()*%\\:"']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
}
