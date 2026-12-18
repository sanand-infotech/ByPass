import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { DOCUMENT_LABELS } from "@/lib/mobility/pilot"
import { loadPilot } from "@/lib/mobility/pilot-server"
import { authenticateMobilityRequest, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Sends the application for review: draft or rejected → submitted. Everything must be filled in first. */
export async function POST(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const before = await loadPilot(auth.ctx)
  if ("error" in before) return mobilityDbError(before.error)
  if (!before.data) return apiError("Add the Pilot role first.", 403, "role_required")
  if (!before.data.licenceNumber || !before.data.vehicle) {
    return apiError("Add your licence and vehicle details first.", 422, "incomplete")
  }
  if (before.data.missing.length) {
    const names = before.data.missing.map((k) => DOCUMENT_LABELS[k]).join(", ")
    return apiError(`Upload these first: ${names}.`, 422, "incomplete")
  }

  const { error } = await auth.ctx.db.rpc("pilot_submit")
  if (error) return mobilityDbError(error)

  const pilot = await loadPilot(auth.ctx)
  if ("error" in pilot) return mobilityDbError(pilot.error)
  return apiOk(pilot.data)
}
