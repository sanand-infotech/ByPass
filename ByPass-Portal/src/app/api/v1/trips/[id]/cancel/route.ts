import { after, type NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { recordTripEvent } from "@/lib/trips/events"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { notifyDriverById, notifyRole, notifyTripPassenger } from "@/lib/services/trip-notify"

const cancelTripSchema = z.object({
  reason: z.string().trim().min(1).max(500).optional(),
  releaseToPool: z.boolean().optional(),
})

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
    return apiError("Forbidden: dispatch or driver access required.", 403, "forbidden")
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

  const parsed = cancelTripSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const { data: trip, error: fetchErr } = await ctx.supabase
    .from("trips")
    .select("id, driver_id, trip_status")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()

  if (fetchErr) return apiError(fetchErr.message, 500)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  if (trip.trip_status === "completed") {
    return apiError("Cannot cancel a completed trip.", 400, "invalid_state")
  }

  if (isDriverSelf && !ctx.canDispatch && trip.driver_id !== ctx.driverId) {
    return apiError("Forbidden: trip is not assigned to this driver.", 403, "forbidden")
  }

  // Drivers declining/cancelling default to releasing the trip to the declined pool for another driver;
  // dispatchers default to hard cancelling unless releaseToPool is explicitly true.
  const releaseToPool =
    parsed.data.releaseToPool ?? (isDriverSelf && !ctx.canDispatch)
  const reason =
    parsed.data.reason ??
    (isDriverSelf ? "Declined by driver" : "Cancelled by dispatch")

  let declinedRecord: unknown = null
  if (releaseToPool || trip.driver_id) {
    const { data: declined, error: decErr } = await ctx.supabase
      .from("trips_cancelled_by_users")
      .insert({
        org_id: ctx.orgId,
        trip_id: tripId,
        cancelled_by: isDriverSelf ? ctx.driverId : trip.driver_id,
        reason,
        is_resolved: !releaseToPool,
      } as never)
      .select("*")
      .maybeSingle()

    if (decErr) return apiError(decErr.message, 400)
    declinedRecord = declined
  }

  // History is written while the trip is still assigned: a driver may only add events to their own trips
  // (trip_events RLS), and releasing the trip unassigns it. Same order as the declined record above.
  await recordTripEvent(ctx.supabase, {
    orgId: ctx.orgId,
    tripId,
    action: releaseToPool ? "unassigned" : "cancelled",
    userId: ctx.userId,
    source: "api",
    changes: releaseToPool
      ? [{ field: "driver_id", from: trip.driver_id, to: null }]
      : [{ field: "trip_status", from: trip.trip_status, to: "cancelled" }],
    note: releaseToPool ? `Released to the declined pool: ${reason}` : reason,
  })

  const tripUpdate = releaseToPool
    ? { trip_status: "pending", driver_id: null }
    : { trip_status: "cancelled" }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("trips")
    .update(tripUpdate as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .select("*")
    .single()

  if (updateErr) return apiError(updateErr.message, 400)
  await recordTripEvent(ctx.supabase, {
    orgId: ctx.orgId,
    tripId,
    action: releaseToPool ? "unassigned" : "cancelled",
    userId: ctx.userId,
    source: "api",
    changes: releaseToPool
      ? [{ field: "driver_id", from: trip.driver_id, to: null }]
      : [{ field: "trip_status", from: trip.trip_status, to: "cancelled" }],
    note: releaseToPool ? `Released to the declined pool: ${reason}` : reason,
  })
  const previousDriverId = trip.driver_id
  after(async () => {
    const jobs: Promise<boolean>[] = [
      notifyTripPassenger(
        ctx.supabase,
        ctx.orgId,
        tripId,
        "Trip Cancellation",
        releaseToPool
          ? "We regret to inform you that your trip has been cancelled."
          : "Your trip has been cancelled."
      ),
    ]
    if (isDriverSelf) {
      jobs.push(
        notifyRole(
          ctx.orgId,
          "desktop",
          tripId,
          "Trip Cancellation Alert",
          "A scheduled trip has been canceled by driver. Please review the details and take appropriate action."
        )
      )
    } else if (previousDriverId) {
      jobs.push(
        notifyDriverById(
          ctx.supabase,
          ctx.orgId,
          previousDriverId,
          tripId,
          "Trip Cancelled",
          releaseToPool ? "Dispatch has released one of your trips." : "Dispatch has cancelled one of your trips."
        )
      )
    }
    if (releaseToPool) {
      jobs.push(
        notifyRole(
          ctx.orgId,
          "driver",
          tripId,
          "Trip Available",
          "A trip has been canceled and needs a new driver. If you are available to take this trip, please respond as soon as possible."
        )
      )
    }
    await Promise.allSettled(jobs)
  })
  return apiOk({
    trip: updated,
    releasedToPool: releaseToPool,
    declinedEntry: declinedRecord,
  })
}
