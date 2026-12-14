import type { SpaceType, TripStatus, TripType, TripWay } from "@/lib/supabase/database.types"

/** Postgres `time` columns come back as "HH:MM:SS". Ported from TimeDisplayHelper.displayTimeOrWillCall12Hour — a null time means the trip is "will call" (no fixed time), not missing data. */
export function formatTimeOrWillCall(time: string | null): string {
  if (!time) return "Will Call"
  const [h, m] = time.split(":")
  const hour = Number(h)
  if (!Number.isFinite(hour)) return "Will Call"
  const period = hour >= 12 ? "PM" : "AM"
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  return `${hour12}:${m} ${period}`
}

/** Ported from TimeDisplayHelper.formatTime, as used by Trips History's
 * Pick-Up/APPT columns ("hh:mm a, dd MMM, yyyy"). In the Flutter app this
 * formats one combined DateTime field; this schema splits that into a date
 * column and a nullable time column, so a present date with no time still
 * renders with a time component (defaulting to 00:00) rather than "Will
 * Call" — the datasource there only ever calls this after already checking
 * the date for null (→ "NA"), so a genuinely separate "date but no time"
 * case doesn't occur in the original either. */
export function formatDateTimeOrNA(date: string | null, time: string | null): string {
  if (!date) return "NA"
  const d = new Date(`${date}T${time ?? "00:00:00"}`)
  if (Number.isNaN(d.getTime())) return "NA"
  const datePart = d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" })
  const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
  return `${timePart}, ${datePart}`
}

export const TRIP_STATUS_LABEL: Record<TripStatus, string> = {
  pending: "Pending",
  started: "Started",
  pickedUp: "Picked up",
  dropping: "Dropping off",
  droppedOff: "Dropped off",
  completed: "Completed",
  cancelled: "Cancelled",
}

/** Badge variant for a trip status: green done, red cancelled, amber waiting, blue moving. */
export function tripStatusVariant(
  status: TripStatus | null
): "success" | "destructive" | "warning" | "info" | "outline" {
  switch (status) {
    case "completed":
      return "success"
    case "cancelled":
      return "destructive"
    case "pending":
      return "warning"
    case null:
      return "outline"
    default:
      return "info"
  }
}

export function formatTripType(type: TripType | null): string {
  if (type === "one") return "One Way"
  if (type === "round") return "Round Trip"
  return type ?? "—"
}

export function formatTripWay(way: TripWay | null): string {
  if (!way) return "—"
  return way.charAt(0).toUpperCase() + way.slice(1)
}

export function formatSpaceType(type: SpaceType | null): string {
  return type ? type.toUpperCase() : "—"
}

export function formatAddress(
  address: { street: string; city: string; state: string; zipcode: string } | null
): string {
  if (!address) return "—"
  const line = [address.street, address.city].filter(Boolean).join(", ")
  return line || "—"
}

export function formatAddressLine2(
  address: { street: string; city: string; state: string; zipcode: string } | null
): string {
  if (!address) return "—"
  const line = [address.state, address.zipcode].filter(Boolean).join(", ")
  return line || "—"
}

/** "Active" trips are the ones edit/complete/cancel apply to — mirrors the
 * `(pending || started) && !apptCompleted` check in trips_data_source.dart. */
export function isActiveTrip(status: TripStatus | null, apptCompleted: boolean): boolean {
  return (status === "pending" || status === "started") && !apptCompleted
}
