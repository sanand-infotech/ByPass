import { z } from "zod"

import type { SpaceType, TripStatus, TripType, TripWay } from "../supabase/database.types.ts"

/**
 * Trip creation rules shared by the REST API (POST /api/v1/trips) and the
 * portal's "New trip" form, so both create identical rows.
 */

const latLonOrString = z
  .union([z.string(), z.object({ lat: z.number(), lon: z.number() })])
  .nullable()
  .optional()

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a yyyy-mm-dd date")

export const createTripSchema = z.object({
  passengerId: z.number().int().positive(),
  driverId: z.number().int().positive().nullable().optional(),
  fundingSourceId: z.number().int().positive().nullable().optional(),
  tripDate: dateStr,
  tripTime: z.string().min(4),
  appointmentDate: dateStr.nullable().optional(),
  appointmentTime: z.string().nullable().optional(),
  returnTripDate: dateStr.nullable().optional(),
  returnTripTime: z.string().nullable().optional(),
  returnAppointmentDate: dateStr.nullable().optional(),
  returnAppointmentTime: z.string().nullable().optional(),
  tripType: z.enum(["one", "round"]).default("one"),
  tripWay: z.enum(["appt", "ret", "custom"]).default("appt"),
  spaceType: z.enum(["amb", "wch", "str", "brk"]).default("amb"),
  wheelChair: z.boolean().optional().default(false),
  pickUpAddress: z.record(z.string(), z.unknown()),
  dropOffAddress: z.record(z.string(), z.unknown()),
  pickupLatlong: latLonOrString,
  dropLatlong: latLonOrString,
  pickupComment: z.string().nullable().optional(),
  dropoffComment: z.string().nullable().optional(),
  returnPickupComment: z.string().nullable().optional(),
  returnDropoffComment: z.string().nullable().optional(),
  authorization: z.string().nullable().optional(),
  chargesPerMile: z.union([z.string(), z.number()]).nullable().optional(),
  fixedCharges: z.union([z.string(), z.number()]).nullable().optional(),
  extraPassengers: z.array(z.record(z.string(), z.unknown())).optional(),
  /** Clinic or place name at the drop-off, shown to the driver and used for booking suggestions. */
  destinationName: z.string().trim().max(150).nullable().optional(),
})

export type CreateTripInput = z.infer<typeof createTripSchema>

export function serializeLatLon(val: string | { lat: number; lon: number } | null | undefined): string | null {
  if (!val) return null
  return typeof val === "string" ? val : `${val.lat},${val.lon}`
}

export function randomOtp(rand: () => number = Math.random) {
  return String(1000 + Math.floor(rand() * 9000))
}

/** Builds the `trips` insert row. `now` and `rand` are injectable for tests. */
export function buildTripInsert(
  orgId: number,
  v: CreateTripInput,
  opts: { now?: number; rand?: () => number } = {}
) {
  const now = opts.now ?? Date.now()
  const rand = opts.rand ?? Math.random
  const generatedNumber = `BP-${now.toString().slice(-6)}`
  const isRound = v.tripType === "round"

  return {
    org_id: orgId,
    trip_number: generatedNumber,
    unique_trip_number: `${orgId}_${generatedNumber}`,
    passenger_id: v.passengerId,
    driver_id: v.driverId ?? null,
    funding_source: v.fundingSourceId ?? null,
    trip_date: v.tripDate,
    trip_time_only: v.tripTime,
    appointment_date: v.appointmentDate ?? v.tripDate,
    appointment_time_only: v.appointmentTime ?? v.tripTime,
    return_trip_date: isRound ? (v.returnTripDate ?? v.tripDate) : null,
    return_trip_time_only: isRound ? (v.returnTripTime ?? null) : null,
    return_appointment_date: isRound ? (v.returnAppointmentDate ?? v.returnTripDate ?? v.tripDate) : null,
    return_appointment_time_only: isRound ? (v.returnAppointmentTime ?? null) : null,
    trip_type: v.tripType as TripType,
    trip_way: v.tripWay as TripWay,
    space_type: v.spaceType as SpaceType,
    wheel_chair: v.wheelChair,
    trip_status: "pending" as TripStatus,
    pick_up_address: v.pickUpAddress,
    drop_off_address: v.dropOffAddress,
    pickup_latlong: serializeLatLon(v.pickupLatlong),
    drop_latlong: serializeLatLon(v.dropLatlong),
    pickup_comment: v.pickupComment ?? null,
    drop_off_comment: v.dropoffComment ?? null,
    return_pickup_comment: isRound ? (v.returnPickupComment ?? null) : null,
    return_drop_off_comment: isRound ? (v.returnDropoffComment ?? null) : null,
    authorization: v.authorization ?? null,
    charges_per_mile: v.chargesPerMile != null ? String(v.chargesPerMile) : null,
    fixed_charges: v.fixedCharges != null ? String(v.fixedCharges) : null,
    extra_passengers: v.extraPassengers ?? null,
    destination_name: v.destinationName || null,
    pick_up_otp: v.driverId ? randomOtp(rand) : null,
    return_pick_up_otp: v.driverId && isRound ? randomOtp(rand) : null,
  }
}

/** Plain-language summary for the driver's push notification. */
export function tripAssignedMessage(t: { tripNumber: string; date: string | null; time: string | null; passengerName: string | null }) {
  const when = [t.date, t.time ? t.time.slice(0, 5) : null].filter(Boolean).join(" at ")
  return {
    title: "New trip assigned",
    message: `Trip ${t.tripNumber}${t.passengerName ? ` for ${t.passengerName}` : ""}${when ? ` on ${when}` : ""} has been assigned to you.`,
  }
}

export type ExistingTripForUpdate = {
  driverId: number | null
  pickUpOtp: string | null
  returnPickUpOtp: string | null
}

/**
 * The columns an edit from the trip form changes. Fields the form doesn't
 * show (charges, extra passengers, drop-off comments, status) are left
 * alone. A trip that now has a driver gets pickup codes if it had none, and
 * a switch to one-way clears the return leg.
 */
export function buildTripUpdate(
  v: CreateTripInput,
  existing: ExistingTripForUpdate,
  opts: { rand?: () => number } = {}
) {
  const rand = opts.rand ?? Math.random
  const isRound = v.tripType === "round"
  const hasDriver = v.driverId != null

  const patch: Record<string, unknown> = {
    passenger_id: v.passengerId,
    driver_id: v.driverId ?? null,
    funding_source: v.fundingSourceId ?? null,
    trip_date: v.tripDate,
    trip_time_only: v.tripTime,
    appointment_date: v.appointmentDate ?? v.tripDate,
    appointment_time_only: v.appointmentTime ?? v.tripTime,
    return_trip_date: isRound ? (v.returnTripDate ?? v.tripDate) : null,
    return_trip_time_only: isRound ? (v.returnTripTime ?? null) : null,
    return_appointment_date: isRound ? (v.returnAppointmentDate ?? v.returnTripDate ?? v.tripDate) : null,
    trip_type: v.tripType as TripType,
    trip_way: v.tripWay as TripWay,
    space_type: v.spaceType as SpaceType,
    wheel_chair: v.wheelChair,
    pick_up_address: v.pickUpAddress,
    drop_off_address: v.dropOffAddress,
    pickup_comment: v.pickupComment ?? null,
    authorization: v.authorization ?? null,
    pick_up_otp: hasDriver ? (existing.pickUpOtp ?? randomOtp(rand)) : existing.pickUpOtp,
    return_pick_up_otp: isRound
      ? hasDriver
        ? (existing.returnPickUpOtp ?? randomOtp(rand))
        : existing.returnPickUpOtp
      : null,
  }
  if (!isRound) patch.return_appointment_time_only = null
  if (v.destinationName !== undefined) patch.destination_name = v.destinationName || null
  if (v.pickupLatlong !== undefined) patch.pickup_latlong = serializeLatLon(v.pickupLatlong)
  if (v.dropLatlong !== undefined) patch.drop_latlong = serializeLatLon(v.dropLatlong)
  return patch
}

/**
 * The portal's New trip / Edit trip form needs both addresses: a trip saved without a drop-off
 * can't be routed, priced or driven. Returns the message to show, or null when both are there.
 * (The REST API keeps its own rules, so integrations that send coordinates only still work.)
 */
export function missingAddressError(v: { pickUpAddress: Record<string, unknown>; dropOffAddress: Record<string, unknown> }): string | null {
  const street = (a: Record<string, unknown>) => String(a?.street ?? "").trim()
  if (!street(v.pickUpAddress)) return "Add the pick-up address."
  if (!street(v.dropOffAddress)) return "Add the drop-off address."
  return null
}

/** True when two {street, city, state, zipcode} addresses differ (ignoring case and spacing). */
export function addressChanged(a: unknown, b: unknown): boolean {
  const norm = (x: unknown) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
    return ["street", "city", "state", "zipcode"].map((k) => String(o[k] ?? "").trim().toLowerCase().replace(/\s+/g, " ")).join("|")
  }
  return norm(a) !== norm(b)
}
