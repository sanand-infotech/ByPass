/** Pure helpers for the home dashboard (no I/O, unit tested). */

export type Greeting = "Good morning" | "Good afternoon" | "Good evening"

/** Greeting for a local hour (0-23): morning until 11:59, afternoon until 16:59, evening after. */
export function greetingForHour(hour: number): Greeting {
  if (hour < 12) return "Good morning"
  if (hour < 17) return "Good afternoon"
  return "Good evening"
}

/** First name for the greeting; falls back to the email's local part, then null. */
export function firstName(name: string | null | undefined, email?: string | null): string | null {
  const n = (name ?? "").trim().split(/\s+/)[0]
  if (n) return n
  const local = (email ?? "").split("@")[0]?.trim()
  return local ? local : null
}

export type TodayBreakdown = {
  total: number
  completed: number
  cancelled: number
  inProgress: number
  upcoming: number
}

/** Share of today's (non-cancelled) trips that are completed, 0-100. */
export function completionPercent(b: Pick<TodayBreakdown, "total" | "completed">): number {
  return b.total > 0 ? Math.round((b.completed / b.total) * 100) : 0
}

export type ShiftSpan = { driverId: number; start: string; end: string | null }

/**
 * Hours the fleet has worked since `dayStart`: each shift counts the part that
 * overlaps [dayStart, now]; an open shift runs until `now`.
 */
export function hoursWorked(shifts: ShiftSpan[], dayStart: Date, now: Date): number {
  let ms = 0
  for (const s of shifts) {
    const start = Math.max(new Date(s.start).getTime(), dayStart.getTime())
    const end = Math.min(s.end ? new Date(s.end).getTime() : now.getTime(), now.getTime())
    if (end > start) ms += end - start
  }
  return Math.round((ms / 3_600_000) * 10) / 10
}

/** Drivers whose latest shift is still open (pulled out, not yet pulled in). */
export function driversOnShift(shifts: ShiftSpan[]): number {
  return new Set(shifts.filter((s) => s.end == null).map((s) => s.driverId)).size
}

export type AttentionInput = {
  /** New uploads (documents + vehicle paperwork) waiting for a first review. */
  documentsToReview: number
  /** Verified documents, the profile photo or vehicle paperwork a driver asked to change. */
  documentChangeRequests: number
  /** Pending requests to change a profile detail (name, phone, email...). */
  profileRequests: number
  ticketsNeedingReply: number
  unresolvedDeclined: number
  unassignedToday: number
  lateTrips: number
  openDisputes: number
  expiringVehicles: number
  expiringLicences: number
}

export type AttentionItem = {
  key: string
  label: string
  count: number
  href: string
  tone: "warning" | "default"
}

/** Only items that need action, most urgent first. */
export function attentionItems(a: AttentionInput): AttentionItem[] {
  const all: AttentionItem[] = [
    { key: "late", label: "Trips past their pickup time", count: a.lateTrips, href: "/trips?when=today&status=late", tone: "warning" },
    { key: "unassigned", label: "Trips today without a driver", count: a.unassignedToday, href: "/trips?when=today&driver=unassigned", tone: "warning" },
    { key: "tickets", label: "Support tickets waiting for a reply", count: a.ticketsNeedingReply, href: "/support-tickets", tone: "warning" },
    { key: "changes", label: "Document & photo change requests", count: a.documentChangeRequests, href: "/driver-verification?tab=documents", tone: "warning" },
    { key: "profile", label: "Profile detail change requests", count: a.profileRequests, href: "/driver-verification?tab=profile", tone: "warning" },
    { key: "docs", label: "New driver documents to review", count: a.documentsToReview, href: "/driver-verification?tab=documents", tone: "default" },
    { key: "declined", label: "Declined trips not yet resolved", count: a.unresolvedDeclined, href: "/declined-trips", tone: "default" },
    { key: "disputes", label: "Open pay disputes", count: a.openDisputes, href: "/driver-earnings", tone: "default" },
    { key: "vehicles", label: "Vehicle registrations expiring or expired", count: a.expiringVehicles, href: "/vehicles?status=expiring", tone: "default" },
    { key: "licences", label: "Driver licences expiring or expired", count: a.expiringLicences, href: "/drivers?status=attention", tone: "default" },
  ]
  return all.filter((i) => i.count > 0)
}

/* ---------------------------- Driver requests feed ---------------------------- */

export type DriverRequest = {
  key: string
  driverName: string
  /** e.g. "wants to change their profile photo" */
  what: string
  at: string
  href: string
  /** A change to something already verified, rather than a new upload. */
  isChange: boolean
}

const DOC_LABEL: Record<string, string> = {
  profile_photo: "profile photo",
  driving_licence: "driving licence",
  national_id: "national ID",
  vehicle_registration: "vehicle registration",
}

const FIELD_LABEL: Record<string, string> = {
  name: "name",
  mobile: "mobile number",
  alternate_phone: "alternate phone",
  email: "email",
  blood_group: "blood group",
}

type DocLike = { id: number; driver_id: number; kind: string; review_status: string; updated_at: string | null; created_at: string }
type VehicleLike = { id: number; driver_id: number; review_status: string; updated_at: string | null; created_at: string }
type ProfileLike = { id: number; driver_id: number; field: string; created_at: string }

/**
 * The newest things drivers sent from the app that the office has to act on:
 * change requests on verified items, profile-detail requests and new uploads.
 * Change requests come before new uploads; newest first within each.
 */
export function driverRequestFeed(
  input: { documents: DocLike[]; vehicles: VehicleLike[]; profile: ProfileLike[] },
  nameOf: (driverId: number) => string,
  limit = 5
): DriverRequest[] {
  const all: DriverRequest[] = [
    ...input.documents.flatMap((d) => {
      const doc = DOC_LABEL[d.kind] ?? d.kind.replace(/_/g, " ")
      if (d.review_status === "change_requested")
        return [{ key: `doc-${d.id}`, driverName: nameOf(d.driver_id), what: `wants to change their ${doc}`, at: d.updated_at ?? d.created_at, href: "/driver-verification?tab=documents", isChange: true }]
      if (d.review_status === "submitted")
        return [{ key: `doc-${d.id}`, driverName: nameOf(d.driver_id), what: `sent their ${doc} for review`, at: d.updated_at ?? d.created_at, href: "/driver-verification?tab=documents", isChange: false }]
      return []
    }),
    ...input.vehicles.flatMap((v) => {
      if (v.review_status === "change_requested")
        return [{ key: `veh-${v.id}`, driverName: nameOf(v.driver_id), what: "wants to change their vehicle paperwork", at: v.updated_at ?? v.created_at, href: "/driver-verification?tab=vehicles", isChange: true }]
      if (v.review_status === "submitted")
        return [{ key: `veh-${v.id}`, driverName: nameOf(v.driver_id), what: "sent vehicle paperwork for review", at: v.updated_at ?? v.created_at, href: "/driver-verification?tab=vehicles", isChange: false }]
      return []
    }),
    ...input.profile.map((r) => ({
      key: `pro-${r.id}`,
      driverName: nameOf(r.driver_id),
      what: `wants to change their ${FIELD_LABEL[r.field] ?? r.field.replace(/_/g, " ")}`,
      at: r.created_at,
      href: "/driver-verification?tab=profile",
      isChange: true,
    })),
  ]
  return all
    .sort((a, b) => (a.isChange === b.isChange ? b.at.localeCompare(a.at) : a.isChange ? -1 : 1))
    .slice(0, limit)
}

/** yyyy-mm-dd cut-off: anything on or before this date is expired or expires within `days`. */
export function expiryCutoff(now: Date, days = 30): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
