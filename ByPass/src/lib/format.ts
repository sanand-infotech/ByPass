// Display helpers for the console. Pure and import-free so the unit tests load them directly.

export type TripStatus = "pending" | "started" | "pickedUp" | "dropping" | "droppedOff" | "completed" | "cancelled"

export const TRIP_STATUSES: TripStatus[] = ["pending", "started", "pickedUp", "dropping", "droppedOff", "completed", "cancelled"]

const STATUS_LABEL: Record<TripStatus, string> = {
  pending: "Scheduled",
  started: "On the way",
  pickedUp: "Picked up",
  dropping: "Dropping",
  droppedOff: "Dropped off",
  completed: "Completed",
  cancelled: "Cancelled",
}

export function statusLabel(s: string): string {
  return STATUS_LABEL[s as TripStatus] ?? s
}

/** Badge colour family for a status: waiting, moving, done or cancelled. */
export function statusTone(s: string): "neutral" | "active" | "done" | "bad" {
  if (s === "completed" || s === "droppedOff") return "done"
  if (s === "cancelled") return "bad"
  if (s === "started" || s === "pickedUp" || s === "dropping") return "active"
  return "neutral"
}

export function serviceModelLabel(m: string): string {
  return m === "managed" ? "Managed by Sanand" : "Portal only"
}

/** yyyy-mm-dd for "now" in India. */
export function todayInIndia(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

/** yyyy-mm-dd shifted by whole days (calendar arithmetic, no time zone involved). */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** "Mon, 14 Dec" from yyyy-mm-dd. */
export function shortDate(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
}

/** "9:30 am" from "09:30" / "09:30:00". */
export function shortTime(t: string | null): string {
  if (!t) return "—"
  const [h, m] = t.split(":").map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return t
  const suffix = h >= 12 ? "pm" : "am"
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`
}
