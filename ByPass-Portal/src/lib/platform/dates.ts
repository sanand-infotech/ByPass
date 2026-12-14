// Date helpers for the ByPass root console's API. Pure and import-free so the unit tests load them directly.

/** A real calendar date written yyyy-mm-dd ("2026-02-30" is rejected). */
export function isValidDateString(v: string | null | undefined): boolean {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Today's date (yyyy-mm-dd) in an IANA time zone; UTC when the zone is unknown. */
export function todayIsoInZone(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
    return `${get("year")}-${get("month")}-${get("day")}`
  } catch {
    return now.toISOString().slice(0, 10)
  }
}
