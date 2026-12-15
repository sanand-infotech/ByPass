import { after, type NextRequest } from "next/server"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { buildPassengerPatch, updateTripSchema } from "@/lib/passenger/rules"
import {
  PASSENGER_TRIP_SELECT,
  activeDriverIds,
  authenticatePassenger,
  loadDriverCards,
  loadOwnTrip,
  presentTrip,
  ruleConfigFor,
  shortName,
  type PassengerTripRow,
} from "@/lib/passenger/server"
import { diffTrip, eventActionFor } from "@/lib/dispatch/rules"
import { notifyDriverById, notifyRole } from "@/lib/services/trip-notify"
import { recordTripEvent } from "@/lib/trips/events"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  const tripId = Number((await params).id)
  if (!tripId) return apiError("Invalid trip id.", 400, "invalid_request")

  const trip = await loadOwnTrip(ctx, tripId)
  if (!trip) return apiError("Trip not found.", 404, "not_found")
  const cfg = await ruleConfigFor(ctx)
  const cards = await loadDriverCards(ctx, trip.driver_id !== null ? [trip.driver_id] : [], activeDriverIds([trip]))
  return apiOk(presentTrip(trip, cfg, cards))
}

/**
 * Change a trip: pickup and drop-off addresses, dates and times, space type, escorts and notes.
 * Schedule and address edits are allowed while the trip is pending and before the change cut-off;
 * notes stay editable until the passenger is picked up. See `permissions` on the trip.
 */
export async function PATCH(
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
  const parsed = updateTripSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  const existing = await loadOwnTrip(ctx, tripId)
  if (!existing) return apiError("Trip not found.", 404, "not_found")
  const cfg = await ruleConfigFor(ctx)

  const result = buildPassengerPatch(existing, parsed.data, cfg, Date.now())
  if (!result.ok) return apiError(result.error, result.status, result.code)

  // Only write if the trip is still in the state we checked; a driver may have started it meanwhile.
  const { data: updated, error } = await ctx.supabase
    .from("trips")
    .update(result.patch as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .eq("trip_status", existing.trip_status as never)
    .select(PASSENGER_TRIP_SELECT as "*")
    .maybeSingle()
  if (error) return apiDbError(error, 400)
  if (!updated) {
    return apiError("The trip changed while you were editing. Reload and try again.", 409, "conflict")
  }

  const trip = updated as unknown as PassengerTripRow
  const changes = diffTrip(existing as Record<string, unknown>, result.patch)
  after(async () => {
    await recordTripEvent(ctx.supabase, {
      orgId: ctx.orgId,
      tripId,
      action: eventActionFor(changes),
      userId: ctx.userId,
      actorName: ctx.name,
      source: "api",
      changes,
      note: "Changed by the passenger",
    })
  })
  if (result.scheduleOrAddressChanged) {
    const who = shortName(ctx.name)
    const ref = trip.trip_number ?? `#${trip.id}`
    after(async () => {
      const jobs: Promise<boolean>[] = [
        notifyRole(
          ctx.orgId,
          "desktop",
          tripId,
          "Trip Changed by Passenger",
          `${who} changed trip ${ref}. Please review the new schedule and addresses.`
        ),
      ]
      if (trip.driver_id !== null) {
        jobs.push(
          notifyDriverById(
            ctx.supabase,
            ctx.orgId,
            trip.driver_id,
            tripId,
            "Trip Updated",
            `${who} changed the schedule or addresses for trip ${ref}. Please review the trip.`
          )
        )
      }
      await Promise.allSettled(jobs)
    })
  }

  const cards = await loadDriverCards(ctx, trip.driver_id !== null ? [trip.driver_id] : [], activeDriverIds([trip]))
  return apiOk(presentTrip(trip, cfg, cards))
}
