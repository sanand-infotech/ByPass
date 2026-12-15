import { after, type NextRequest } from "next/server"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { cancelTripSchema, passengerPermissions } from "@/lib/passenger/rules"
import {
  PASSENGER_TRIP_SELECT,
  authenticatePassenger,
  loadOwnTrip,
  presentTrip,
  ruleConfigFor,
  shortName,
  type PassengerTripRow,
} from "@/lib/passenger/server"
import { notifyDriverById, notifyRole } from "@/lib/services/trip-notify"
import { recordTripEvent } from "@/lib/trips/events"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Cancel the passenger's trip before pickup. The driver and dispatch are notified. A cancel inside
 * the change cut-off still goes through and is flagged `lateCancellation` so the office can apply
 * its policy.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const tripId = Number((await params).id)
  if (!tripId) return apiError("Invalid trip id.", 400, "invalid_request")

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = cancelTripSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  const existing = await loadOwnTrip(ctx, tripId)
  if (!existing) return apiError("Trip not found.", 404, "not_found")
  const cfg = await ruleConfigFor(ctx)
  const perms = passengerPermissions(existing, cfg, Date.now())
  if (!perms.canCancel) {
    return apiError(
      existing.trip_status === "cancelled"
        ? "This trip is already cancelled."
        : "This trip can no longer be cancelled here. Call dispatch.",
      409,
      "invalid_state"
    )
  }

  const { data: updated, error } = await ctx.supabase
    .from("trips")
    .update({
      trip_status: "cancelled",
      cancelled_by_passenger: true,
      user_cancellation_reason: parsed.data.reason,
    } as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .in("trip_status", ["pending", "started"] as never)
    .select(PASSENGER_TRIP_SELECT as "*")
    .maybeSingle()
  if (error) return apiDbError(error, 400)
  if (!updated) {
    return apiError("The trip changed and can no longer be cancelled here. Call dispatch.", 409, "conflict")
  }

  const trip = updated as unknown as PassengerTripRow
  const who = shortName(ctx.name)
  const ref = trip.trip_number ?? `#${trip.id}`
  const late = perms.lateCancellation
  after(async () => {
    await recordTripEvent(ctx.supabase, {
      orgId: ctx.orgId,
      tripId,
      action: "cancelled",
      userId: ctx.userId,
      actorName: ctx.name,
      source: "api",
      note: `Cancelled by the passenger${late ? " (late)" : ""}: ${parsed.data.reason}`,
    })
    const jobs: Promise<boolean>[] = [
      notifyRole(
        ctx.orgId,
        "desktop",
        tripId,
        late ? "Late Trip Cancellation" : "Trip Cancelled by Passenger",
        `${who} cancelled trip ${ref}${late ? " close to pickup" : ""}. Reason: ${parsed.data.reason}`
      ),
    ]
    if (existing.driver_id !== null) {
      jobs.push(
        notifyDriverById(
          ctx.supabase,
          ctx.orgId,
          existing.driver_id,
          tripId,
          "Trip Cancelled by Passenger",
          "The passenger has cancelled the trip. You are now available for new trip requests."
        )
      )
    }
    await Promise.allSettled(jobs)
  })

  return apiOk({ ...presentTrip(trip, cfg, new Map()), lateCancellation: late })
}
