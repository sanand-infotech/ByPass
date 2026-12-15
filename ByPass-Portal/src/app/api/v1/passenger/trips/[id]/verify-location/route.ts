import { after, type NextRequest } from "next/server"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { hasMapServiceCredentials, olaDirections } from "@/lib/ola-maps/client"
import { mergeVerifiedMileage, passengerPermissions, verifyLocationSchema } from "@/lib/passenger/rules"
import {
  PASSENGER_TRIP_SELECT,
  authenticatePassenger,
  loadOwnTrip,
  presentTrip,
  ruleConfigFor,
  shortName,
  type PassengerTripRow,
} from "@/lib/passenger/server"
import { serializeLatLon } from "@/lib/trips/create"
import { notifyDriverById } from "@/lib/services/trip-notify"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The passenger confirms where they will be picked up and dropped off (the pins on the map).
 * Distance is computed on the server from the route between the two pins; the client never
 * sends miles, because `customer_miles` can be a billing distance source.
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
  const parsed = verifyLocationSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  }
  const { pickupLatlong, dropLatlong } = parsed.data

  const existing = await loadOwnTrip(ctx, tripId)
  if (!existing) return apiError("Trip not found.", 404, "not_found")
  const cfg = await ruleConfigFor(ctx)
  if (!passengerPermissions(existing, cfg, Date.now()).canVerifyLocation) {
    return apiError("Locations can no longer be confirmed for this trip.", 409, "invalid_state")
  }

  let routeMiles: number | null = null
  if (hasMapServiceCredentials()) {
    try {
      const route = await olaDirections(
        { lat: pickupLatlong.lat, lon: pickupLatlong.lon },
        { lat: dropLatlong.lat, lon: dropLatlong.lon }
      )
      routeMiles = route && route.distanceMiles > 0 ? route.distanceMiles : null
    } catch (err) {
      console.warn(`[passenger] route distance for trip ${tripId} unavailable`, err)
    }
  }

  const { data: current } = await ctx.supabase
    .from("trips")
    .select("mileage")
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .maybeSingle()
  const mileage = mergeVerifiedMileage(current?.mileage, routeMiles, existing.trip_type === "round")

  const patch: Record<string, unknown> = {
    location_verified_by_user: true,
    pickup_latlong: serializeLatLon(pickupLatlong),
    drop_latlong: serializeLatLon(dropLatlong),
  }
  if (mileage) patch.mileage = mileage

  const { data: updated, error } = await ctx.supabase
    .from("trips")
    .update(patch as never)
    .eq("id", tripId)
    .eq("org_id", ctx.orgId)
    .eq("passenger_id", ctx.passengerId)
    .in("trip_status", ["pending", "started"] as never)
    .select(PASSENGER_TRIP_SELECT as "*")
    .maybeSingle()
  if (error) return apiDbError(error, 400)
  if (!updated) return apiError("The trip changed. Reload and try again.", 409, "conflict")

  const trip = updated as unknown as PassengerTripRow
  if (trip.driver_id !== null) {
    const who = shortName(ctx.name)
    after(async () => {
      await notifyDriverById(
        ctx.supabase,
        ctx.orgId,
        trip.driver_id as number,
        tripId,
        "Passenger Location Verified",
        `${who} has verified their location.`
      )
    })
  }
  return apiOk({ ...presentTrip(trip, cfg, new Map()), distanceMiles: routeMiles })
}
