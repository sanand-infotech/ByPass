import { after, type NextRequest } from "next/server"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { feedbackSchema, passengerPermissions } from "@/lib/passenger/rules"
import {
  PASSENGER_TRIP_SELECT,
  authenticatePassenger,
  loadOwnTrip,
  presentTrip,
  ruleConfigFor,
  shortName,
  type PassengerTripRow,
} from "@/lib/passenger/server"
import { notifyRole } from "@/lib/services/trip-notify"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Rate a trip after drop-off. Sending again replaces the earlier rating. Stored as `{rating, feedback, created_at}`. */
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
  const parsed = feedbackSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }

  const existing = await loadOwnTrip(ctx, tripId)
  if (!existing) return apiError("Trip not found.", 404, "not_found")
  const cfg = await ruleConfigFor(ctx)
  if (!passengerPermissions(existing, cfg, Date.now()).canGiveFeedback) {
    return apiError("You can rate a trip after you have been dropped off.", 409, "invalid_state")
  }

  const { data: updated, error } = await ctx.supabase
    .from("trips")
    .update({
      passenger_feedback: {
        rating: parsed.data.rating,
        feedback: parsed.data.feedback,
        created_at: new Date().toISOString(),
      },
    } as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .select(PASSENGER_TRIP_SELECT as "*")
    .maybeSingle()
  if (error) return apiDbError(error, 400)
  if (!updated) return apiError("Trip not found.", 404, "not_found")

  const trip = updated as unknown as PassengerTripRow
  if (parsed.data.rating <= 2) {
    after(async () => {
      await notifyRole(
        ctx.orgId,
        "desktop",
        tripId,
        "Low Trip Rating",
        `${shortName(ctx.name)} rated trip ${trip.trip_number ?? `#${trip.id}`} ${parsed.data.rating} of 5.`
      )
    })
  }
  return apiOk(presentTrip(trip, cfg, new Map()))
}
