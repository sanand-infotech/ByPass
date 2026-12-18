import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { pilotOnboardingSchema } from "@/lib/mobility/pilot"
import { loadPilot } from "@/lib/mobility/pilot-server"
import { firstIssue } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Saves the licence and the vehicle. Allowed while the application is a draft or was rejected; a vehicle that
 * isn't approved yet is updated in place, so the pilot can fix a typo.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const parsed = pilotOnboardingSchema().safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
  const { licenceNumber, licenceExpiry, vehicle } = parsed.data

  const { error } = await auth.ctx.db.rpc("pilot_save_onboarding", {
    p_licence_number: licenceNumber,
    p_licence_expiry: licenceExpiry,
    p_vehicle_type: vehicle.type,
    p_make: vehicle.make,
    p_model: vehicle.model,
    p_colour: vehicle.colour,
    p_registration: vehicle.registration,
    p_seats: vehicle.seats,
    p_parcel_capable: vehicle.parcelCapable ?? true,
  })
  if (error) {
    // pilot_vehicles.registration is unique across pilots.
    if (error.code === "23505") return apiError("This registration number is already used by another pilot.", 409, "registration_taken")
    return mobilityDbError(error)
  }

  const pilot = await loadPilot(auth.ctx)
  if ("error" in pilot) return mobilityDbError(pilot.error)
  return apiOk(pilot.data)
}
