import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest, isStaff } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { getFundingSourceRules } from "@/lib/data/dispatch-settings"
import { chargesLocked, diffTrip, eventActionFor } from "@/lib/dispatch/rules"
import { recordTripEvent } from "@/lib/trips/events"
import { withoutTripMoney } from "@/lib/trips/trip-money"

const latLonOrString = z
  .union([z.string(), z.object({ lat: z.number(), lon: z.number() })])
  .nullable()
  .optional()

const updateTripSchema = z.object({
  driverId: z.number().int().positive().nullable().optional(),
  tripStatus: z
    .enum([
      "pending",
      "started",
      "pickedUp",
      "dropping",
      "droppedOff",
      "completed",
      "cancelled",
    ])
    .optional(),
  tripDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  tripTime: z.string().min(4).optional(),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  appointmentTime: z.string().nullable().optional(),
  returnTripDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  returnTripTime: z.string().nullable().optional(),
  returnAppointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  returnAppointmentTime: z.string().nullable().optional(),
  tripType: z.enum(["one", "round"]).optional(),
  tripWay: z.enum(["appt", "ret", "custom"]).optional(),
  spaceType: z.enum(["amb", "wch", "str", "brk"]).optional(),
  wheelChair: z.boolean().optional(),
  fundingSourceId: z.number().int().positive().nullable().optional(),
  pickUpAddress: z.record(z.string(), z.unknown()).optional(),
  dropOffAddress: z.record(z.string(), z.unknown()).optional(),
  pickupLatlong: latLonOrString,
  dropLatlong: latLonOrString,
  locationVerifiedByUser: z.boolean().optional(),
  apptCompleted: z.boolean().optional(),
  pickupComment: z.string().nullable().optional(),
  dropoffComment: z.string().nullable().optional(),
  returnPickupComment: z.string().nullable().optional(),
  returnDropoffComment: z.string().nullable().optional(),
  authorization: z.string().nullable().optional(),
  chargesPerMile: z.union([z.string(), z.number()]).nullable().optional(),
  fixedCharges: z.union([z.string(), z.number()]).nullable().optional(),
  extraPassengers: z.array(z.record(z.string(), z.unknown())).optional(),
  actualTime: z.record(z.string(), z.unknown()).optional(),
  mileage: z.record(z.string(), z.unknown()).optional(),
  apptSign: z.array(z.number().int().min(0).max(255)).nullable().optional(),
  returnSign: z.array(z.number().int().min(0).max(255)).nullable().optional(),
  signatureTimestamp: z.record(z.string(), z.unknown()).nullable().optional(),
  driverFeedback: z.record(z.string(), z.unknown()).nullable().optional(),
})

function randomOtp() {
  return String(1000 + Math.floor(Math.random() * 9000))
}

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const { id } = await params
  const tripId = Number(id)
  if (!tripId) return apiError("Invalid trip id.", 400, "invalid_request")

  const { data, error } = await ctx.supabase
    .from("trips")
    .select("*, passengers(*, users(id, name, mobile))" as "*")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (error) return apiDbError(error, 500)
  if (!data) return apiError("Trip not found.", 404, "not_found")
  // Drivers read only their own trips; the open pool (with less passenger detail) is /declined-trips.
  if (ctx.userType === "driver" && !ctx.canDispatch && data.driver_id !== ctx.driverId) {
    return apiError("Forbidden: trip is not assigned to you.", 403, "forbidden")
  }
  // What the org is paid for a trip is office-only: drivers and passengers get the trip without it.
  return apiOk(isStaff(ctx) ? data : withoutTripMoney(data))
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId !== null
  if (!ctx.canDispatch && !isDriverSelf) {
    return apiError("Forbidden: dispatch write permission required.", 403, "forbidden")
  }

  const { id } = await params
  const tripId = Number(id)
  if (!tripId) return apiError("Invalid trip id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = updateTripSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const v = parsed.data
  const { data: existing } = await ctx.supabase
    .from("trips")
    .select("*")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (!existing) return apiError("Trip not found.", 404, "not_found")

  // A billed trip under a funding source that locks charges keeps its charges and funding source.
  const chargeFieldChanged =
    (v.chargesPerMile !== undefined && String(v.chargesPerMile ?? "") !== String(existing.charges_per_mile ?? "")) ||
    (v.fixedCharges !== undefined && String(v.fixedCharges ?? "") !== String(existing.fixed_charges ?? "")) ||
    (v.fundingSourceId !== undefined && v.fundingSourceId !== existing.funding_source)
  if (chargeFieldChanged && existing.billed_at && existing.funding_source) {
    const source = (await getFundingSourceRules(ctx.supabase, ctx.orgId, [existing.funding_source])).get(existing.funding_source)
    if (chargesLocked(existing, source ? { lock_charges_after_billed: source.lockChargesAfterBilled } : null)) {
      return apiError(`This trip has been billed to ${source?.name ?? "its funding source"}, which locks charges after billing.`, 409, "charges_locked")
    }
  }

  if (isDriverSelf && !ctx.canDispatch) {
    if (existing.driver_id !== ctx.driverId) {
      return apiError("Forbidden: trip is not assigned to this driver.", 403, "forbidden")
    }
    const dispatcherOnlyKeys = [
      v.driverId,
      v.tripDate,
      v.tripTime,
      v.appointmentDate,
      v.appointmentTime,
      v.returnTripDate,
      v.returnTripTime,
      v.returnAppointmentDate,
      v.returnAppointmentTime,
      v.tripType,
      v.tripWay,
      v.spaceType,
      v.wheelChair,
      v.fundingSourceId,
      v.pickUpAddress,
      v.dropOffAddress,
      v.pickupLatlong,
      v.dropLatlong,
      v.authorization,
      v.chargesPerMile,
      v.fixedCharges,
      v.extraPassengers,
    ]
    if (dispatcherOnlyKeys.some((val) => val !== undefined)) {
      return apiError(
        "Forbidden: drivers may only update tripStatus, apptCompleted, locationVerifiedByUser, actualTime, mileage, or comments.",
        403,
        "forbidden"
      )
    }
  }

  const patch: Record<string, unknown> = {}
  if (v.driverId !== undefined) {
    patch.driver_id = v.driverId
    if (v.driverId) {
      patch.pick_up_otp = existing.pick_up_otp || randomOtp()
      if ((v.tripType ?? existing.trip_type) === "round") {
        patch.return_pick_up_otp = existing.return_pick_up_otp || randomOtp()
      }
    }
  }
  if (v.tripStatus !== undefined) patch.trip_status = v.tripStatus
  if (v.tripDate !== undefined) patch.trip_date = v.tripDate
  if (v.tripTime !== undefined) patch.trip_time_only = v.tripTime
  if (v.appointmentDate !== undefined) patch.appointment_date = v.appointmentDate
  if (v.appointmentTime !== undefined) patch.appointment_time_only = v.appointmentTime
  if (v.returnTripDate !== undefined) patch.return_trip_date = v.returnTripDate
  if (v.returnTripTime !== undefined) patch.return_trip_time_only = v.returnTripTime
  if (v.returnAppointmentDate !== undefined) patch.return_appointment_date = v.returnAppointmentDate
  if (v.returnAppointmentTime !== undefined) patch.return_appointment_time_only = v.returnAppointmentTime
  if (v.tripType !== undefined) patch.trip_type = v.tripType
  if (v.tripWay !== undefined) patch.trip_way = v.tripWay
  if (v.spaceType !== undefined) patch.space_type = v.spaceType
  if (v.wheelChair !== undefined) patch.wheel_chair = v.wheelChair
  if (v.fundingSourceId !== undefined) patch.funding_source = v.fundingSourceId
  if (v.pickUpAddress !== undefined) patch.pick_up_address = v.pickUpAddress
  if (v.dropOffAddress !== undefined) patch.drop_off_address = v.dropOffAddress
  if (v.pickupLatlong !== undefined) {
    patch.pickup_latlong =
      v.pickupLatlong === null || typeof v.pickupLatlong === "string"
        ? v.pickupLatlong
        : `${v.pickupLatlong.lat},${v.pickupLatlong.lon}`
  }
  if (v.dropLatlong !== undefined) {
    patch.drop_latlong =
      v.dropLatlong === null || typeof v.dropLatlong === "string"
        ? v.dropLatlong
        : `${v.dropLatlong.lat},${v.dropLatlong.lon}`
  }
  if (v.locationVerifiedByUser !== undefined) {
    patch.location_verified_by_user = v.locationVerifiedByUser
  }
  if (v.apptCompleted !== undefined) patch.appt_completed = v.apptCompleted
  if (v.pickupComment !== undefined) patch.pickup_comment = v.pickupComment
  if (v.dropoffComment !== undefined) patch.drop_off_comment = v.dropoffComment
  if (v.returnPickupComment !== undefined) patch.return_pickup_comment = v.returnPickupComment
  if (v.returnDropoffComment !== undefined) patch.return_drop_off_comment = v.returnDropoffComment
  if (v.authorization !== undefined) patch.authorization = v.authorization
  if (v.chargesPerMile !== undefined) {
    patch.charges_per_mile = v.chargesPerMile != null ? String(v.chargesPerMile) : null
  }
  if (v.fixedCharges !== undefined) {
    patch.fixed_charges = v.fixedCharges != null ? String(v.fixedCharges) : null
  }
  if (v.extraPassengers !== undefined) patch.extra_passengers = v.extraPassengers
  if (v.actualTime !== undefined) patch.actual_time = v.actualTime
  if (v.mileage !== undefined) patch.mileage = v.mileage
  if (v.apptSign !== undefined) patch.appt_sign = v.apptSign
  if (v.returnSign !== undefined) patch.return_sign = v.returnSign
  if (v.signatureTimestamp !== undefined) patch.signature_timestamp = v.signatureTimestamp
  if (v.driverFeedback !== undefined) patch.driver_feedback = v.driverFeedback

  if (Object.keys(patch).length === 0) {
    return apiError("No updatable fields provided.", 400, "invalid_request")
  }

  const { data, error } = await ctx.supabase
    .from("trips")
    .update(patch as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .select("*, passengers(*, users(id, name, mobile))" as "*")
    .maybeSingle()

  if (error) return apiDbError(error, 400)
  if (!data) return apiError("Trip not found.", 404, "not_found")

  const changes = diffTrip(existing as Record<string, unknown>, patch)
  if (changes.length > 0) {
    await recordTripEvent(ctx.supabase, {
      orgId: ctx.orgId,
      tripId,
      action: eventActionFor(changes),
      userId: ctx.userId,
      source: "api",
      changes,
    })
  }
  return apiOk(isStaff(ctx) ? data : withoutTripMoney(data))
}
