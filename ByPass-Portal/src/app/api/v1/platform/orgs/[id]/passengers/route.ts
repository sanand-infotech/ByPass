import type { NextRequest } from "next/server"

import { authenticatePlatformRequest } from "@/lib/api/platform-auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { createPassengerRecord, createPassengerSchema } from "@/lib/passengers/create-record"
import { listOrgPassengers, NOT_ACTIVE_MESSAGE, organizationExists, organizationStatus } from "@/lib/platform/data"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The organisation's passengers (id, name, mobile, active), for the console's booking form. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  const orgId = Number((await params).id)
  if (!Number.isInteger(orgId) || orgId <= 0) return apiError("Invalid organisation id.", 400)
  if (!(await organizationExists(auth.ctx.admin, orgId))) return apiError("Organisation not found.", 404)
  try {
    return apiOk({ items: await listOrgPassengers(auth.ctx.admin, orgId) })
  } catch (e) {
    return apiError(e instanceof Error ? e.message : "Could not load passengers.", 500)
  }
}

/** Adds a passenger to the organisation (same body and records as POST /api/v1/passengers). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  const orgId = Number((await params).id)
  if (!Number.isInteger(orgId) || orgId <= 0) return apiError("Invalid organisation id.", 400)
  const status = await organizationStatus(auth.ctx.admin, orgId)
  if (!status) return apiError("Organisation not found.", 404)
  if (status !== "active") return apiError(NOT_ACTIVE_MESSAGE, 409, "org_not_active")
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = createPassengerSchema.safeParse(body)
  if (!parsed.success) return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")
  const created = await createPassengerRecord(auth.ctx.admin, orgId, parsed.data)
  if (!created.ok) return apiDbError(created.dbError, 400)
  return apiOk(created.passenger, 201)
}
