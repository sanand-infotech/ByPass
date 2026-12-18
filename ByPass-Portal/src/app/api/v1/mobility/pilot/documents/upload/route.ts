import { randomBytes } from "node:crypto"
import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { documentPath, uploadRequestSchema, VEHICLE_DOCUMENTS } from "@/lib/mobility/pilot"
import { DOCUMENTS_BUCKET, loadPilot } from "@/lib/mobility/pilot-server"
import { firstIssue } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Step 1 of adding a document: a one-time upload URL for a file in the caller's own folder. The app PUTs the
 * file there (JPG, PNG or PDF, up to 10 MB), then calls POST /pilot/documents with the returned path.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const parsed = uploadRequestSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
  const { kind, contentType } = parsed.data

  const pilot = await loadPilot(auth.ctx)
  if ("error" in pilot) return mobilityDbError(pilot.error)
  if (!pilot.data) return apiError("Add the Pilot role first.", 403, "role_required")
  if (!pilot.data.canEdit) return apiError("Your application is with our team; documents can't change now.", 409, "invalid_state")
  if (VEHICLE_DOCUMENTS.includes(kind) && !pilot.data.vehicle) {
    return apiError("Add your vehicle details first.", 409, "vehicle_required")
  }

  const path = documentPath(auth.ctx.authUserId, kind, contentType, randomBytes(12).toString("hex"))
  // Signed with the caller's session: storage checks they may write to this folder.
  const { data, error } = await auth.ctx.sb.storage.from(DOCUMENTS_BUCKET).createSignedUploadUrl(path)
  if (error || !data) return apiError("Could not prepare the upload. Try again.", 502, "upload_unavailable")
  return apiOk({ path, uploadUrl: data.signedUrl, token: data.token, contentType, maxBytes: 10 * 1024 * 1024 })
}
