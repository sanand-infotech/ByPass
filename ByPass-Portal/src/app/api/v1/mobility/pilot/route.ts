import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { loadPilot } from "@/lib/mobility/pilot-server"
import { authenticateMobilityRequest, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The caller's pilot application: status, licence, vehicle, documents and what's still missing. */
export async function GET(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const pilot = await loadPilot(auth.ctx)
  if ("error" in pilot) return mobilityDbError(pilot.error)
  if (!pilot.data) return apiError("Add the Pilot role first.", 403, "role_required")
  return apiOk(pilot.data)
}
