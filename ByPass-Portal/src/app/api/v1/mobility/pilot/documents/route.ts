import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { addDocumentSchema, isOwnDocumentPath, VEHICLE_DOCUMENTS } from "@/lib/mobility/pilot"
import { DOCUMENTS_BUCKET, loadPilot } from "@/lib/mobility/pilot-server"
import { firstIssue } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Step 2 of adding a document: records a file uploaded through POST /pilot/documents/upload. Replaces an earlier
 * file of the same type that wasn't approved. Licence and RC/insurance expiry dates are optional.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const parsed = addDocumentSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
  const { kind, path, expiresOn } = parsed.data
  if (!isOwnDocumentPath(auth.ctx.authUserId, kind, path)) {
    return apiError("That file can't be used here.", 422, "invalid_path")
  }

  const pilot = await loadPilot(auth.ctx)
  if ("error" in pilot) return mobilityDbError(pilot.error)
  if (!pilot.data) return apiError("Add the Pilot role first.", 403, "role_required")
  if (!pilot.data.canEdit) return apiError("Your application is with our team; documents can't change now.", 409, "invalid_state")
  const vehicleId = VEHICLE_DOCUMENTS.includes(kind) ? (pilot.data.vehicle?.id ?? null) : null
  if (VEHICLE_DOCUMENTS.includes(kind) && vehicleId === null) {
    return apiError("Add your vehicle details first.", 409, "vehicle_required")
  }

  // The upload must really be there before it's recorded.
  const slash = path.indexOf("/")
  const { data: found, error: listError } = await auth.ctx.sb.storage
    .from(DOCUMENTS_BUCKET)
    .list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 1 })
  if (listError) return apiError("Could not check the upload. Try again.", 502, "upload_unavailable")
  if (!found?.some((f) => f.name === path.slice(slash + 1))) {
    return apiError("The file hasn't finished uploading. Try again.", 409, "upload_missing")
  }

  const { error } = await auth.ctx.db.rpc("pilot_add_document", {
    p_kind: kind,
    p_storage_path: path,
    p_vehicle_id: vehicleId,
    p_expires_on: expiresOn ?? null,
  })
  if (error) return mobilityDbError(error)

  const after = await loadPilot(auth.ctx)
  if ("error" in after) return mobilityDbError(after.error)
  return apiOk(after.data, 201)
}
