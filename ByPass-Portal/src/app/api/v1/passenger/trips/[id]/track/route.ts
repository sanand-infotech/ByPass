import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import {
  ACTIVE_STATUSES,
  authenticatePassenger,
  loadDriverCards,
  loadOwnTrip,
  parseLatLon,
} from "@/lib/passenger/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Live status for the "where is my driver" screen. Poll this (every 10 to 15 seconds). The driver's
 * position is returned only while the trip is in progress, so it is never exposed before or after.
 */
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

  const active = (ACTIVE_STATUSES as readonly string[]).includes(trip.trip_status ?? "")
  const cards =
    trip.driver_id !== null
      ? await loadDriverCards(ctx, [trip.driver_id], active ? new Set([trip.driver_id]) : new Set())
      : new Map()
  const driver = trip.driver_id !== null ? (cards.get(trip.driver_id) ?? null) : null

  return apiOk({
    tripId: trip.id,
    status: trip.trip_status,
    active,
    appointmentCompleted: trip.appt_completed === true,
    pickup: parseLatLon(trip.pickup_latlong),
    dropOff: parseLatLon(trip.drop_latlong),
    driver: driver
      ? { id: driver.id, name: driver.name, mobile: driver.mobile, vehicle: driver.vehicle }
      : null,
    driverLocation: active ? (driver?.location ?? null) : null,
    // Shown to the passenger so they can read it to the driver at pickup.
    pickUpOtp: trip.pick_up_otp ?? null,
    returnPickUpOtp: trip.return_pick_up_otp ?? null,
    updatedAt: new Date().toISOString(),
  })
}
