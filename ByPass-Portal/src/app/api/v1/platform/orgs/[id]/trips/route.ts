import type { NextRequest } from "next/server"

import { authenticatePlatformRequest } from "@/lib/api/platform-auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { createTripForOrg } from "@/lib/platform/data"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Books a trip in the organisation (same body as POST /api/v1/trips). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  const orgId = Number((await params).id)
  if (!Number.isInteger(orgId) || orgId <= 0) return apiError("Invalid organisation id.", 400)
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const result = await createTripForOrg(auth.ctx.admin, orgId, body, { email: auth.ctx.email })
  if (!result.ok) return apiError(result.error, result.status ?? 400)
  return apiOk({ id: result.id, tripNumber: result.tripNumber, date: result.date }, 201)
}
