import { z } from "zod"
import { buildTripInsert, serializeLatLon, type CreateTripInput } from "../trips/create.ts"

/**
 * Business rules for the passenger REST API (/api/v1/passenger/*): what a passenger may
 * book, change, cancel and rate, and when. Pure functions so the rules can be unit tested.
 *
 * Times in `trips` are wall-clock strings in the organization's time zone; only the lead
 * time and change cut-off need that zone. Ordering checks compare the strings directly.
 */

export const DEFAULT_TIME_ZONE = "America/New_York"

export type PassengerRuleConfig = {
  /** Minimum minutes between "now" and the requested pickup when booking or rescheduling. */
  bookingLeadMinutes: number
  /** Schedule and address edits are closed this many minutes before the next pickup. */
  changeCutoffMinutes: number
  timeZone: string
}

export function passengerRuleConfig(env: Record<string, string | undefined> = process.env): PassengerRuleConfig {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v)
    return v !== undefined && v.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
  }
  return {
    bookingLeadMinutes: num(env.PASSENGER_BOOKING_MIN_LEAD_MINUTES, 60),
    changeCutoffMinutes: num(env.PASSENGER_CHANGE_CUTOFF_MINUTES, 60),
    timeZone: env.PASSENGER_TIME_ZONE?.trim() || DEFAULT_TIME_ZONE,
  }
}

// ----------------------------------------------------------------------------- time helpers

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/

/** "9:30" is rejected on purpose; the apps send 24 hour HH:MM or HH:MM:SS. Returns HH:MM:SS. */
export function normalizeTime(value: string): string | null {
  const m = TIME_RE.exec(value.trim())
  return m ? `${m[1]}:${m[2]}:${m[3] ?? "00"}` : null
}

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"))
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

/** Epoch ms of a wall-clock date and time in `timeZone`, or null when the inputs are invalid. */
export function zonedToEpochMs(date: string, time: string, timeZone: string): number | null {
  const t = normalizeTime(time)
  if (!t || !isRealDate(date)) return null
  const [y, mo, d] = date.split("-").map(Number)
  const [hh, mm, ss] = t.split(":").map(Number)
  const guess = Date.UTC(y, mo - 1, d, hh, mm, ss)
  try {
    const first = guess - zoneOffsetMs(guess, timeZone)
    const second = guess - zoneOffsetMs(first, timeZone)
    return second
  } catch {
    return null
  }
}

export function minutesUntil(date: string, time: string, timeZone: string, nowMs: number): number | null {
  const at = zonedToEpochMs(date, time, timeZone)
  return at === null ? null : Math.floor((at - nowMs) / 60_000)
}

/** Sortable key for a wall-clock moment, or null when either part is missing or invalid. */
function stamp(date: string | null | undefined, time: string | null | undefined): string | null {
  if (!date || !time || !isRealDate(date)) return null
  const t = normalizeTime(time)
  return t ? `${date}T${t}` : null
}

// ----------------------------------------------------------------------------- schemas

const dateStr = z.string().refine(isRealDate, "Use a real yyyy-mm-dd date")
const timeStr = z.string().refine((v) => normalizeTime(v) !== null, "Use a 24 hour HH:MM time")
const spaceType = z.enum(["amb", "wch", "str", "brk"])
const comment = z.string().trim().max(500).nullable().optional()

export const passengerAddressSchema = z
  .object({
    street: z.string().trim().min(1).max(200),
    city: z.string().trim().min(1).max(100),
    state: z.string().trim().min(1).max(50),
    zipcode: z.string().trim().min(3).max(12),
  })
  .strict()

const point = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })

export const extraPassengerSchema = z.object({
  number: z.string().trim().max(40),
  spaceType,
})

export const bookTripSchema = z
  .object({
    tripDate: dateStr,
    tripTime: timeStr,
    appointmentDate: dateStr.nullable().optional(),
    appointmentTime: timeStr,
    tripType: z.enum(["one", "round"]).default("one"),
    returnTripDate: dateStr.nullable().optional(),
    returnTripTime: timeStr.nullable().optional(),
    returnAppointmentDate: dateStr.nullable().optional(),
    returnAppointmentTime: timeStr.nullable().optional(),
    spaceType: spaceType.default("amb"),
    wheelChair: z.boolean().optional(),
    pickUpAddress: passengerAddressSchema,
    dropOffAddress: passengerAddressSchema,
    pickupLatlong: point.nullable().optional(),
    dropLatlong: point.nullable().optional(),
    destinationName: z.string().trim().max(150).nullable().optional(),
    destinationPhone: z.string().trim().max(30).nullable().optional(),
    pickupComment: comment,
    dropoffComment: comment,
    returnPickupComment: comment,
    returnDropoffComment: comment,
    extraPassengers: z.array(extraPassengerSchema).max(4).optional(),
  })
  .strict()

export type BookTripInput = z.infer<typeof bookTripSchema>

export const updateTripSchema = z
  .object({
    tripDate: dateStr.optional(),
    tripTime: timeStr.optional(),
    appointmentDate: dateStr.optional(),
    appointmentTime: timeStr.optional(),
    returnTripDate: dateStr.optional(),
    returnTripTime: timeStr.optional(),
    returnAppointmentDate: dateStr.optional(),
    returnAppointmentTime: timeStr.optional(),
    spaceType: spaceType.optional(),
    wheelChair: z.boolean().optional(),
    pickUpAddress: passengerAddressSchema.optional(),
    dropOffAddress: passengerAddressSchema.optional(),
    pickupLatlong: point.nullable().optional(),
    dropLatlong: point.nullable().optional(),
    destinationName: z.string().trim().max(150).nullable().optional(),
    destinationPhone: z.string().trim().max(30).nullable().optional(),
    pickupComment: comment,
    dropoffComment: comment,
    returnPickupComment: comment,
    returnDropoffComment: comment,
    extraPassengers: z.array(extraPassengerSchema).max(4).optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), "No updatable fields provided.")

export type UpdateTripInput = z.infer<typeof updateTripSchema>

export const cancelTripSchema = z
  .object({ reason: z.string().trim().min(3, "Please give a reason.").max(500) })
  .strict()

export const feedbackSchema = z
  .object({
    rating: z
      .number()
      .min(0.5)
      .max(5)
      .refine((n) => Number.isInteger(n * 2), "Rating moves in steps of 0.5."),
    feedback: z.string().trim().max(1000).optional().default(""),
  })
  .strict()

/** Mark specific notifications read, or all of them. Exactly one of `ids` or `all`. */
export const markNotificationsReadSchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1).max(200).optional(),
    all: z.literal(true).optional(),
  })
  .strict()
  .refine((v) => (v.ids !== undefined) !== (v.all !== undefined), "Send either ids or all: true.")

export const verifyLocationSchema = z
  .object({ pickupLatlong: point, dropLatlong: point })
  .strict()

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    address: passengerAddressSchema.nullable().optional(),
    homeAddress: z.string().trim().max(250).nullable().optional(),
    homeAddress2: z.string().trim().max(250).nullable().optional(),
    dropOffAddress: z.string().trim().max(250).nullable().optional(),
    dropOffPhone: z.string().trim().max(30).nullable().optional(),
    fcmToken: z.string().max(4096).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), "No updatable fields provided.")

// ----------------------------------------------------------------------------- trip state rules

export type PassengerTripState = {
  trip_status: string | null
  trip_type: string | null
  appt_completed: boolean | null
  trip_date: string | null
  trip_time_only: string | null
  appointment_date: string | null
  appointment_time_only: string | null
  return_trip_date: string | null
  return_trip_time_only: string | null
  return_appointment_date: string | null
  return_appointment_time_only: string | null
}

export type PassengerTripPermissions = {
  /** Pickup and drop-off pins can still be confirmed. */
  canVerifyLocation: boolean
  /** Comments and escort details can still change. */
  canEditNotes: boolean
  /** Schedule and addresses can still change (also needs the cut-off not to have passed). */
  canEditSchedule: boolean
  canCancel: boolean
  canGiveFeedback: boolean
  /** Which leg a schedule edit applies to. */
  editableLegs: Array<"outbound" | "return">
  /** True when a cancel now falls inside the change cut-off, so dispatch may treat it as late. */
  lateCancellation: boolean
}

const PRE_PICKUP = new Set(["pending", "started"])

/** The leg that has not been driven yet: the outbound leg, or the return leg once the appointment leg is done. */
export function nextLeg(t: PassengerTripState): "outbound" | "return" {
  return t.trip_type === "round" && t.appt_completed === true ? "return" : "outbound"
}

export function nextPickupStamp(t: PassengerTripState): string | null {
  return nextLeg(t) === "return"
    ? stamp(t.return_trip_date, t.return_trip_time_only)
    : stamp(t.trip_date, t.trip_time_only)
}

export function passengerPermissions(
  t: PassengerTripState,
  cfg: PassengerRuleConfig,
  nowMs: number
): PassengerTripPermissions {
  const status = t.trip_status ?? ""
  const preDriving = PRE_PICKUP.has(status)
  const stampValue = nextPickupStamp(t)
  const minutes = stampValue
    ? minutesUntil(stampValue.slice(0, 10), stampValue.slice(11), cfg.timeZone, nowMs)
    : null
  const insideCutoff = minutes !== null && minutes < cfg.changeCutoffMinutes
  const canEditSchedule = status === "pending" && !insideCutoff
  const legs: Array<"outbound" | "return"> = []
  if (canEditSchedule) {
    if (nextLeg(t) === "outbound") legs.push("outbound")
    if (t.trip_type === "round") legs.push("return")
  }
  return {
    canVerifyLocation: preDriving,
    canEditNotes: preDriving,
    canEditSchedule,
    canCancel: preDriving,
    canGiveFeedback: status === "droppedOff" || status === "completed",
    editableLegs: legs,
    lateCancellation: preDriving && insideCutoff,
  }
}

/** Why a schedule is not acceptable, or null. Compares wall-clock stamps, so no time zone is needed. */
export function scheduleProblem(s: {
  tripDate: string | null | undefined
  tripTime: string | null | undefined
  appointmentDate: string | null | undefined
  appointmentTime: string | null | undefined
  isRound: boolean
  returnTripDate?: string | null
  returnTripTime?: string | null
  returnAppointmentDate?: string | null
  returnAppointmentTime?: string | null
}): string | null {
  const pickup = stamp(s.tripDate, s.tripTime)
  const appt = stamp(s.appointmentDate ?? s.tripDate, s.appointmentTime)
  if (!pickup) return "A valid pickup date and time is required."
  if (!appt) return "A valid appointment time is required."
  if (appt < pickup) return "The appointment cannot be before the pickup."
  if (s.isRound) {
    const retPickup = stamp(s.returnTripDate, s.returnTripTime)
    if (!retPickup) return "A round trip needs a return pickup date and time."
    if (retPickup < appt) return "The return pickup cannot be before the appointment."
    const retAppt = stamp(s.returnAppointmentDate ?? s.returnTripDate, s.returnAppointmentTime ?? s.returnTripTime)
    if (retAppt && retAppt < retPickup) return "The return appointment cannot be before the return pickup."
  }
  return null
}

/** Booking and rescheduling both need the pickup far enough ahead for dispatch to assign a driver. */
export function leadTimeProblem(
  pickupDate: string,
  pickupTime: string,
  cfg: PassengerRuleConfig,
  nowMs: number
): string | null {
  const minutes = minutesUntil(pickupDate, pickupTime, cfg.timeZone, nowMs)
  if (minutes === null) return "A valid pickup date and time is required."
  if (minutes < cfg.bookingLeadMinutes) {
    return cfg.bookingLeadMinutes >= 60
      ? `Trips need at least ${Math.round(cfg.bookingLeadMinutes / 60)} hour(s) notice. Call dispatch for sooner pickups.`
      : `Trips need at least ${cfg.bookingLeadMinutes} minutes notice. Call dispatch for sooner pickups.`
  }
  return null
}

// ----------------------------------------------------------------------------- builders

/**
 * The `trips` row for a passenger booking. Built on the same builder as dispatch so rows are
 * identical, then locked down: no driver, no funding source, no charges, status pending.
 */
export function buildPassengerBooking(
  orgId: number,
  passengerId: number,
  v: BookTripInput,
  opts: { now?: number; rand?: () => number } = {}
) {
  const isRound = v.tripType === "round"
  const input: CreateTripInput = {
    passengerId,
    driverId: null,
    fundingSourceId: null,
    tripDate: v.tripDate,
    tripTime: normalizeTime(v.tripTime) as string,
    appointmentDate: v.appointmentDate ?? v.tripDate,
    appointmentTime: normalizeTime(v.appointmentTime) as string,
    returnTripDate: isRound ? (v.returnTripDate ?? null) : null,
    returnTripTime: isRound && v.returnTripTime ? normalizeTime(v.returnTripTime) : null,
    returnAppointmentDate: isRound ? (v.returnAppointmentDate ?? v.returnTripDate ?? null) : null,
    returnAppointmentTime: isRound && v.returnAppointmentTime ? normalizeTime(v.returnAppointmentTime) : null,
    tripType: v.tripType,
    tripWay: "appt",
    spaceType: v.spaceType,
    wheelChair: v.wheelChair ?? v.spaceType === "wch",
    pickUpAddress: v.pickUpAddress,
    dropOffAddress: v.dropOffAddress,
    pickupLatlong: v.pickupLatlong ?? null,
    dropLatlong: v.dropLatlong ?? null,
    pickupComment: v.pickupComment ?? null,
    dropoffComment: v.dropoffComment ?? null,
    returnPickupComment: v.returnPickupComment ?? null,
    returnDropoffComment: v.returnDropoffComment ?? null,
    authorization: null,
    chargesPerMile: null,
    fixedCharges: null,
    extraPassengers: v.extraPassengers,
  }
  const row = buildTripInsert(orgId, input, opts)
  return {
    ...row,
    trip_way: "appt" as const,
    destination_name: v.destinationName ?? null,
    destination_phone: v.destinationPhone ?? null,
    location_verified_by_user: false,
    cancelled_by_passenger: false,
    appt_completed: false,
  }
}

export type PatchResult =
  | { ok: true; patch: Record<string, unknown>; scheduleOrAddressChanged: boolean; resetVerification: boolean }
  | { ok: false; status: number; code: string; error: string }

const SCHEDULE_KEYS = [
  "tripDate", "tripTime", "appointmentDate", "appointmentTime",
  "returnTripDate", "returnTripTime", "returnAppointmentDate", "returnAppointmentTime",
  "spaceType", "wheelChair", "pickUpAddress", "dropOffAddress", "pickupLatlong", "dropLatlong",
] as const
const OUTBOUND_KEYS = ["tripDate", "tripTime", "appointmentDate", "appointmentTime", "pickupComment", "dropoffComment"] as const
const RETURN_KEYS = ["returnTripDate", "returnTripTime", "returnAppointmentDate", "returnAppointmentTime", "returnPickupComment", "returnDropoffComment"] as const

type ExistingForPatch = PassengerTripState & {
  pick_up_address: unknown
  drop_off_address: unknown
}

function sameAddress(a: unknown, b: unknown): boolean {
  const norm = (x: unknown) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
    return ["street", "city", "state", "zipcode"].map((k) => String(o[k] ?? "").trim().toLowerCase().replace(/\s+/g, " ")).join("|")
  }
  return norm(a) === norm(b)
}

/** Validates a passenger edit against the trip's state and builds the column patch. */
export function buildPassengerPatch(
  existing: ExistingForPatch,
  v: UpdateTripInput,
  cfg: PassengerRuleConfig,
  nowMs: number
): PatchResult {
  const perms = passengerPermissions(existing, cfg, nowMs)
  const fail = (status: number, code: string, error: string): PatchResult => ({ ok: false, status, code, error })
  const isRound = existing.trip_type === "round"

  const touchesSchedule = SCHEDULE_KEYS.some((k) => v[k] !== undefined)
  const touchesNotes = (["pickupComment", "dropoffComment", "returnPickupComment", "returnDropoffComment", "extraPassengers", "destinationName", "destinationPhone"] as const).some(
    (k) => v[k] !== undefined
  )
  if (touchesNotes && !perms.canEditNotes) {
    return fail(409, "invalid_state", "This trip can no longer be changed. Call dispatch.")
  }
  if (touchesSchedule && !perms.canEditSchedule) {
    return fail(
      409,
      "change_closed",
      existing.trip_status === "pending"
        ? "Schedule and address changes are closed this close to pickup. Call dispatch."
        : "This trip can no longer be changed. Call dispatch."
    )
  }
  if (!isRound && RETURN_KEYS.some((k) => v[k] !== undefined)) {
    return fail(400, "invalid_request", "This is a one-way trip; it has no return leg.")
  }
  if (!perms.editableLegs.includes("outbound") && OUTBOUND_KEYS.slice(0, 4).some((k) => v[k] !== undefined)) {
    return fail(409, "change_closed", "The outbound leg is already complete. Only the return leg can change.")
  }

  const merged = {
    tripDate: v.tripDate ?? existing.trip_date,
    tripTime: v.tripTime ?? existing.trip_time_only,
    appointmentDate: v.appointmentDate ?? existing.appointment_date,
    appointmentTime: v.appointmentTime ?? existing.appointment_time_only,
    returnTripDate: v.returnTripDate ?? existing.return_trip_date,
    returnTripTime: v.returnTripTime ?? existing.return_trip_time_only,
    returnAppointmentDate: v.returnAppointmentDate ?? existing.return_appointment_date,
    returnAppointmentTime: v.returnAppointmentTime ?? existing.return_appointment_time_only,
  }
  if (touchesSchedule) {
    // Once the outbound leg is done its times are history, so only the return leg is checked.
    const legsDone = nextLeg(existing) === "return"
    const problem = legsDone
      ? scheduleProblem({
          tripDate: merged.returnTripDate, tripTime: merged.returnTripTime,
          appointmentDate: merged.returnAppointmentDate ?? merged.returnTripDate,
          appointmentTime: merged.returnAppointmentTime ?? merged.returnTripTime,
          isRound: false,
        })
      : scheduleProblem({ ...merged, isRound })
    if (problem) return fail(400, "invalid_schedule", problem)
    const next = legsDone
      ? { d: merged.returnTripDate, t: merged.returnTripTime }
      : { d: merged.tripDate, t: merged.tripTime }
    const changedPickup =
      (legsDone ? (v.returnTripDate ?? v.returnTripTime) : (v.tripDate ?? v.tripTime)) !== undefined
    if (changedPickup && next.d && next.t) {
      const lead = leadTimeProblem(next.d, next.t, cfg, nowMs)
      if (lead) return fail(400, "too_soon", lead)
    }
  }

  const patch: Record<string, unknown> = {}
  const setTime = (col: string, val: string | undefined) => {
    if (val !== undefined) patch[col] = normalizeTime(val)
  }
  if (v.tripDate !== undefined) patch.trip_date = v.tripDate
  setTime("trip_time_only", v.tripTime)
  if (v.appointmentDate !== undefined) patch.appointment_date = v.appointmentDate
  setTime("appointment_time_only", v.appointmentTime)
  if (v.returnTripDate !== undefined) patch.return_trip_date = v.returnTripDate
  setTime("return_trip_time_only", v.returnTripTime)
  if (v.returnAppointmentDate !== undefined) patch.return_appointment_date = v.returnAppointmentDate
  setTime("return_appointment_time_only", v.returnAppointmentTime)
  if (v.spaceType !== undefined) {
    patch.space_type = v.spaceType
    if (v.wheelChair === undefined) patch.wheel_chair = v.spaceType === "wch"
  }
  if (v.wheelChair !== undefined) patch.wheel_chair = v.wheelChair
  if (v.destinationName !== undefined) patch.destination_name = v.destinationName
  if (v.destinationPhone !== undefined) patch.destination_phone = v.destinationPhone
  if (v.pickupComment !== undefined) patch.pickup_comment = v.pickupComment
  if (v.dropoffComment !== undefined) patch.drop_off_comment = v.dropoffComment
  if (v.returnPickupComment !== undefined) patch.return_pickup_comment = v.returnPickupComment
  if (v.returnDropoffComment !== undefined) patch.return_drop_off_comment = v.returnDropoffComment
  if (v.extraPassengers !== undefined) patch.extra_passengers = v.extraPassengers

  let addressChanged = false
  if (v.pickUpAddress !== undefined) {
    patch.pick_up_address = v.pickUpAddress
    if (!sameAddress(v.pickUpAddress, existing.pick_up_address)) addressChanged = true
  }
  if (v.dropOffAddress !== undefined) {
    patch.drop_off_address = v.dropOffAddress
    if (!sameAddress(v.dropOffAddress, existing.drop_off_address)) addressChanged = true
  }
  // A moved address makes the old pins wrong, so clear them unless new ones came with the edit.
  if (v.pickupLatlong !== undefined) patch.pickup_latlong = serializeLatLon(v.pickupLatlong)
  else if (v.pickUpAddress !== undefined && addressChanged) patch.pickup_latlong = null
  if (v.dropLatlong !== undefined) patch.drop_latlong = serializeLatLon(v.dropLatlong)
  else if (v.dropOffAddress !== undefined && addressChanged) patch.drop_latlong = null

  const pinsTouched = v.pickupLatlong !== undefined || v.dropLatlong !== undefined
  const resetVerification = addressChanged || pinsTouched
  if (resetVerification) patch.location_verified_by_user = false

  const scheduleOrAddressChanged =
    addressChanged ||
    (["tripDate", "appointmentDate", "returnTripDate", "returnAppointmentDate"] as const).some((k) => v[k] !== undefined) ||
    (["tripTime", "appointmentTime", "returnTripTime", "returnAppointmentTime"] as const).some((k) => v[k] !== undefined) ||
    v.spaceType !== undefined ||
    v.wheelChair !== undefined

  if (Object.keys(patch).length === 0) return fail(400, "invalid_request", "No updatable fields provided.")
  return { ok: true, patch, scheduleOrAddressChanged, resetVerification }
}

/**
 * Mileage after a passenger confirms the pins. The passenger never types miles: `miles` and
 * `customer_miles` come from the server-side route. The driver's `miles_covered` is kept.
 */
export function mergeVerifiedMileage(existing: unknown, routeMiles: number | null, isRound: boolean) {
  const base = (existing && typeof existing === "object" ? existing : {}) as Record<string, Record<string, unknown> | undefined>
  if (routeMiles === null) return null
  const miles = Math.round(routeMiles * 100) / 100
  const leg = (prev: Record<string, unknown> | undefined) => ({
    ...(prev ?? {}),
    miles,
    customer_miles: miles,
    miles_covered: prev?.miles_covered ?? 0,
  })
  return {
    ...base,
    pickup: leg(base.pickup),
    return: isRound ? leg(base.return) : (base.return ?? { miles: 0, miles_covered: 0, customer_miles: 0 }),
  }
}
