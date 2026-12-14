import { after, type NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { recordTripEvent } from "@/lib/trips/events"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { notifyDriverById, notifyRole, notifyTripPassenger } from "@/lib/services/trip-notify"

const claimSchema = z.object({
  driverId: z.number().int().positive().optional(),
})

function randomOtp() {
  return String(1000 + Math.floor(Math.random() * 9000))
}

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  const isDriverSelf = ctx.userType === "driver" && ctx.driverId !== null
  if (!ctx.canDispatch && !isDriverSelf) {
    return apiError("Forbidden: driver or dispatch access required.", 403, "forbidden")
  }

  const { id } = await params
  const tripId = Number(id)
  if (!tripId) return apiError("Invalid trip id.", 400, "invalid_request")

  let body: unknown = {}
  try {
    const raw = await req.text()
    if (raw.trim()) body = JSON.parse(raw)
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = claimSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const targetDriverId =
    ctx.canDispatch && parsed.data.driverId ? parsed.data.driverId : ctx.driverId

  if (!targetDriverId) {
    return apiError("driverId is required.", 400, "invalid_request")
  }
  if (isDriverSelf && !ctx.canDispatch && parsed.data.driverId && parsed.data.driverId !== ctx.driverId) {
    return apiError("Forbidden: drivers can only claim trips for themselves.", 403, "forbidden")
  }

  const { data: trip, error: tripErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id, trip_status, trip_type, pick_up_otp, return_pick_up_otp")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (tripErr) return apiError(tripErr.message, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (trip.trip_status === "completed") {
    return apiError("Completed trips cannot be claimed.", 400, "invalid_state")
  }

  // Drivers may only claim unassigned or cancelled trips (not steal active trips owned by another driver).
  if (
    isDriverSelf &&
    !ctx.canDispatch &&
    trip.driver_id !== null &&
    trip.driver_id !== targetDriverId &&
    trip.trip_status !== "cancelled"
  ) {
    return apiError(
      "Trip is already assigned to another driver.",
      409,
      "already_assigned"
    )
  }

  const updatePayload: Record<string, unknown> = {
    driver_id: targetDriverId,
    trip_status: "pending",
    pick_up_otp: trip.pick_up_otp || randomOtp(),
  }
  if (trip.trip_type === "round") {
    updatePayload.return_pick_up_otp = trip.return_pick_up_otp || randomOtp()
  }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("trips")
    .update(updatePayload as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .single()

  if (updateErr) return apiError(updateErr.message, 400)

  await recordTripEvent(ctx.supabase, {
    orgId: ctx.orgId,
    tripId,
    action: "assigned",
    userId: ctx.userId,
    source: "api",
    changes: [
      { field: "driver_id", from: trip.driver_id, to: targetDriverId },
      ...(trip.trip_status !== "pending" ? [{ field: "trip_status", from: trip.trip_status, to: "pending" }] : []),
    ],
    note: isDriverSelf && !ctx.canDispatch ? "Claimed by the driver" : null,
  })

  // Resolve any open declined-pool records for this trip.
  await ctx.supabase
    .from("trips_cancelled_by_users")
    .update({ is_resolved: true, accepted_by: targetDriverId } as never)
    .eq("trip_id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("is_resolved", false)

  // Push alerts run after the response. A missing token or notification outage never fails the claim.
  const claimedByOther = targetDriverId !== ctx.driverId
  const wasInPool = trip.driver_id === null || trip.trip_status === "cancelled"
  after(async () => {
    await Promise.allSettled([
      notifyTripPassenger(
        ctx.supabase,
        ctx.orgId,
        tripId,
        wasInPool ? "Trip Update" : "Driver Assigned",
        wasInPool
          ? "Good news! Your trip, which was previously canceled, has been accepted by another driver and will proceed as scheduled."
          : "A driver has been assigned to your trip."
      ),
      notifyRole(ctx.orgId, "desktop", tripId, "Trip Update", "Other Driver accepted the trip"),
      claimedByOther
        ? notifyDriverById(ctx.supabase, ctx.orgId, targetDriverId, tripId, "New Trip Assigned", "A trip has been assigned to you.")
        : Promise.resolve(false),
    ])
  })
  return apiOk({ trip: updated, claimedByDriverId: targetDriverId })
}
