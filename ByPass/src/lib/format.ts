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

/** ₹1,23,456.50 (Indian grouping). Whole rupees drop the paise. */
export function inr(amount: number): string {
  const whole = Number.isInteger(Math.round(amount * 100) / 100)
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

export function orgStatusLabel(s: string): string {
  return s === "disabled" ? "Disabled" : s === "deleted" ? "Deleted" : "Active"
}

export function orgStatusTone(s: string): "done" | "amber" | "bad" {
  return s === "disabled" ? "amber" : s === "deleted" ? "bad" : "done"
}

/** Ticket status from the ByPass team's side: who has to act next. */
export function ticketStatusLabel(s: string): string {
  if (s === "answered") return "Answered"
  if (s === "replied") return "New reply"
  if (s === "closed") return "Closed"
  return "Open"
}

export function ticketNeedsUs(s: string): boolean {
  return s === "open" || s === "replied"
}

export function invoiceStatusLabel(s: string): string {
  return s === "paid" ? "Paid" : s === "void" ? "Void" : "Unpaid"
}

/** "December 2026" from "2026-12". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number)
  if (!y || !m) return month
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
}

/** "2026-11" for a day in December 2026. */
export function previousMonth(todayIso: string): string {
  const [y, m] = todayIso.split("-").map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`
}

/** "14 Dec 2026, 9:30 am" from an ISO timestamp, India time. */
export function dateTime(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
}

/** "14 Dec 2026" from yyyy-mm-dd. */
export function longDate(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
}

export const VERIFICATION_LABEL: Record<string, string> = {
  draft: "Filling in",
  submitted: "Waiting for review",
  approved: "Approved",
  rejected: "Sent back",
}

export function verificationTone(v: string): "neutral" | "amber" | "done" | "bad" {
  return v === "submitted" ? "amber" : v === "approved" ? "done" : v === "rejected" ? "bad" : "neutral"
}

export const DOCUMENT_LABEL: Record<string, string> = {
  driving_licence: "Driving licence",
  photo: "Pilot's photo",
  vehicle_rc: "Vehicle RC",
  insurance: "Vehicle insurance",
}

export const VEHICLE_LABEL: Record<string, string> = { bike: "Bike", auto: "Auto", car: "Car" }

/** 3500 paise → "₹35", 3550 → "₹35.50". */
export function rupees(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "—"
  const r = paise / 100
  return `₹${r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** "35", "35.5" (rupees, from a form) → 3550 paise; null if it isn't a non-negative amount with at most 2 decimals. */
export function toPaise(raw: string): number | null {
  const v = raw.trim()
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null
  return Math.round(Number(v) * 100)
}
