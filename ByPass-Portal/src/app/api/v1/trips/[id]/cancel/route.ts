import { after, type NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { recordTripEvent } from "@/lib/trips/events"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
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

  if (fetchErr) return apiDbError(fetchErr, 500)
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

  if (trip.trip_status === "cancelled" && !releaseToPool) {
    return apiError("This trip is already cancelled.", 409, "invalid_state")
  }

  const event = {
    orgId: ctx.orgId,
    tripId,
    action: releaseToPool ? ("unassigned" as const) : ("cancelled" as const),
    userId: ctx.userId,
    source: "api" as const,
    changes: releaseToPool
      ? [{ field: "driver_id", from: trip.driver_id, to: null }]
      : [{ field: "trip_status", from: trip.trip_status, to: "cancelled" }],
    note: releaseToPool ? `Released to the declined pool: ${reason}` : reason,
  }
  // A driver may add history only to trips assigned to them (trip_events RLS), and releasing unassigns
  // the trip, so that one entry is written first. Everyone else's entry follows the change. One entry each.
  const eventBeforeUpdate = isDriverSelf && !ctx.canDispatch && releaseToPool
  if (eventBeforeUpdate) await recordTripEvent(ctx.supabase, event)

  const tripUpdate = releaseToPool
    ? { trip_status: "pending", driver_id: null }
    : { trip_status: "cancelled" }

  // Only change the trip if it is still as read: a concurrent claim or cancel wins, this call gets 409.
  let change = ctx.supabase
    .from("trips")
    .update(tripUpdate as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("trip_status", trip.trip_status as never)
  change = trip.driver_id === null ? change.is("driver_id", null) : change.eq("driver_id", trip.driver_id)
  const { data: updated, error: updateErr } = await change.select("*").maybeSingle()

  if (updateErr) return apiDbError(updateErr, 400)
  if (!updated) return apiError("The trip changed while you were cancelling it. Reload and try again.", 409, "conflict")
  if (!eventBeforeUpdate) await recordTripEvent(ctx.supabase, event)

  // The declined-pool row: an open entry when the trip goes back to the pool (other drivers see it), a
  // closed record when a driver cancels outright. A dispatch cancellation is not a driver decline.
  let declinedRecord: unknown = null
  if (releaseToPool || isDriverSelf) {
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

    if (decErr) {
      console.error(`[trips] declined-pool entry for trip ${tripId} failed`, decErr)
      if (releaseToPool) {
        // Without the pool entry no other driver would ever see the trip: put it back as it was.
        const { error: revertErr } = await ctx.supabase
          .from("trips")
          .update({ trip_status: trip.trip_status, driver_id: trip.driver_id } as never)
          .eq("id", tripId)
          .eq("org_id", ctx.orgId)
          .is("driver_id", null)
        if (revertErr) console.error(`[trips] reverting trip ${tripId} after a failed release failed`, revertErr)
        return apiError(
          revertErr
            ? "The trip was released but couldn't be listed for other drivers. Tell dispatch."
            : "Couldn't release the trip. Nothing was changed; try again.",
          500,
          "release_failed"
        )
      }
    }
    declinedRecord = declined ?? null
  }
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
