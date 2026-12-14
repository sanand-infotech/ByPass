/**
 * What actually happened on a trip, read from the columns the driver apps write while running it:
 * actual_time, mileage, signature_timestamp, appt_sign / return_sign, passenger_feedback and
 * driver_feedback. Pure: no I/O, so the rules are unit tested.
 */

export type Feedback = { rating: number | null; text: string | null; at: string | null }

export type Punctuality = "early" | "on_time" | "late"

export type LegReport = {
  /** ISO timestamps from the driver's phone. */
  pickedUpAt: string | null
  droppedOffAt: string | null
  signedAt: string | null
  /** data:image/png;base64,… when the passenger signed on the driver's phone. */
  signature: string | null
  scheduledPickup: string | null
  appointment: string | null
  /** Minutes after the scheduled pick-up (negative: early). */
  pickupDelayMinutes: number | null
  /** Minutes after the appointment at drop-off (negative: early). Outbound leg only. */
  arrivalDelayMinutes: number | null
  arrival: Punctuality | null
  rideMinutes: number | null
  /** GPS distance the driver covered, planned route distance and the distance billed. */
  milesCovered: number | null
  routeMiles: number | null
  billedMiles: number | null
}

export type TripReport = {
  timeZone: string
  outbound: LegReport
  /** Round trips only. */
  return: LegReport | null
  passengerFeedback: Feedback | null
  driverFeedback: Feedback | null
  cancelledByPassenger: boolean
  cancellationReason: string | null
  /** False when the driver app recorded nothing (e.g. a trip completed from the portal). */
  hasRunData: boolean
}

export type ReportRow = {
  trip_type: string | null
  trip_status: string | null
  trip_date: string | null
  appointment_date: string | null
  return_trip_date: string | null
  trip_time_only: string | null
  appointment_time_only: string | null
  return_trip_time_only: string | null
  return_appointment_time_only: string | null
  actual_time: unknown
  mileage: unknown
  signature_timestamp: unknown
  appt_sign: unknown
  return_sign: unknown
  passenger_feedback: unknown
  driver_feedback: unknown
  cancelled_by_passenger: boolean | null
  user_cancellation_reason: string | null
}

/** A drop-off up to this many minutes after the appointment still counts as on time. */
export const ON_TIME_GRACE_MINUTES = 5
/** Arriving this much earlier than the appointment is "early" (a long wait for the passenger). */
export const EARLY_MINUTES = 30
const MAX_SIGNATURE_BYTES = 400_000

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null

function iso(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

function text(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null
}

export function parseFeedback(v: unknown): Feedback | null {
  const o = obj(v)
  if (!o) return null
  const rating = Number(o.rating)
  const f: Feedback = {
    rating: Number.isFinite(rating) && rating > 0 ? Math.min(5, rating) : null,
    text: text(o.feedback) ?? text(o.text) ?? text(o.comment),
    at: iso(o.created_at),
  }
  return f.rating === null && f.text === null ? null : f
}

/** PNG bytes (int[] column) as a data URL, or null when absent, not a PNG or implausibly large. */
export function signatureDataUrl(v: unknown): string | null {
  if (!Array.isArray(v) || v.length < 8 || v.length > MAX_SIGNATURE_BYTES) return null
  const bytes = new Uint8Array(v.length)
  for (let i = 0; i < v.length; i++) {
    const b = Number(v[i])
    if (!Number.isInteger(b) || b < 0 || b > 255) return null
    bytes[i] = b
  }
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (!magic.every((m, i) => bytes[i] === m)) return null
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/png;base64,${btoa(binary)}`
}

/** Epoch ms of a wall-clock date and time in `timeZone`. */
export function wallClockMs(date: string | null, time: string | null, timeZone: string): number | null {
  if (!date || !time || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const m = /^(\d{1,2}):(\d{2})/.exec(time)
  if (!m) return null
  const [y, mo, d] = date.split("-").map(Number)
  const guess = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]))
  const offset = (at: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(at))
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value)
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(at / 1000) * 1000
  }
  try {
    const first = guess - offset(guess)
    return guess - offset(first)
  } catch {
    return null
  }
}

const minutesBetween = (fromMs: number | null, toIso: string | null) =>
  fromMs === null || toIso === null ? null : Math.round((Date.parse(toIso) - fromMs) / 60_000)

function punctuality(delay: number | null): Punctuality | null {
  if (delay === null) return null
  if (delay > ON_TIME_GRACE_MINUTES) return "late"
  if (delay < -EARLY_MINUTES) return "early"
  return "on_time"
}

function leg(
  key: "pickup" | "return",
  row: ReportRow,
  timeZone: string,
  schedule: { date: string | null; pickup: string | null; appointment: string | null; checkArrival: boolean }
): LegReport {
  const actual = obj(obj(row.actual_time)?.[key])
  const miles = obj(obj(row.mileage)?.[key])
  const pickedUpAt = iso(actual?.pickup)
  const droppedOffAt = iso(actual?.drop)
  const pickupDelay = minutesBetween(wallClockMs(schedule.date, schedule.pickup, timeZone), pickedUpAt)
  const arrivalDelay = schedule.checkArrival
    ? minutesBetween(wallClockMs(schedule.date, schedule.appointment, timeZone), droppedOffAt)
    : null
  const ride = pickedUpAt && droppedOffAt ? Math.round((Date.parse(droppedOffAt) - Date.parse(pickedUpAt)) / 60_000) : null
  return {
    pickedUpAt,
    droppedOffAt,
    signedAt: iso(obj(row.signature_timestamp)?.[key]),
    signature: signatureDataUrl(key === "pickup" ? row.appt_sign : row.return_sign),
    scheduledPickup: schedule.pickup ? schedule.pickup.slice(0, 5) : null,
    appointment: schedule.appointment ? schedule.appointment.slice(0, 5) : null,
    pickupDelayMinutes: pickupDelay,
    arrivalDelayMinutes: arrivalDelay,
    arrival: punctuality(arrivalDelay),
    rideMinutes: ride !== null && ride >= 0 ? ride : null,
    milesCovered: num(miles?.miles_covered ?? miles?.milesCovered),
    routeMiles: num(miles?.miles),
    billedMiles: num(miles?.customer_miles),
  }
}

const legHasData = (l: LegReport) =>
  !!(l.pickedUpAt || l.droppedOffAt || l.signedAt || l.signature || l.milesCovered)

export function buildTripReport(row: ReportRow, timeZone: string): TripReport {
  const tripDate = row.trip_date ?? row.appointment_date
  const outbound = leg("pickup", row, timeZone, {
    date: tripDate,
    pickup: row.trip_time_only,
    appointment: row.appointment_time_only,
    checkArrival: true,
  })
  const isRound = row.trip_type === "round"
  const ret = isRound
    ? leg("return", row, timeZone, {
        date: row.return_trip_date ?? tripDate,
        pickup: row.return_trip_time_only,
        appointment: row.return_appointment_time_only,
        // The ride home has no appointment to make; its "by" time is a soft target.
        checkArrival: false,
      })
    : null
  return {
    timeZone,
    outbound,
    return: ret,
    passengerFeedback: parseFeedback(row.passenger_feedback),
    driverFeedback: parseFeedback(row.driver_feedback),
    cancelledByPassenger: row.cancelled_by_passenger === true,
    cancellationReason: row.trip_status === "cancelled" ? text(row.user_cancellation_reason) : null,
    hasRunData: legHasData(outbound) || (ret !== null && legHasData(ret)),
  }
}
