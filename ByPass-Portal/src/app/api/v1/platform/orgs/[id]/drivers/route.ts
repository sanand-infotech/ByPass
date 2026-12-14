import type { NextRequest } from "next/server"

import { authenticatePlatformRequest } from "@/lib/api/platform-auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { listOrgDrivers, organizationExists } from "@/lib/platform/data"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The organisation's drivers (id, name, mobile, active), for the console's booking form. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  const orgId = Number((await params).id)
  if (!Number.isInteger(orgId) || orgId <= 0) return apiError("Invalid organisation id.", 400)
  if (!(await organizationExists(auth.ctx.admin, orgId))) return apiError("Organisation not found.", 404)
  try {
    return apiOk({ items: await listOrgDrivers(auth.ctx.admin, orgId) })
  } catch (e) {
    return apiError(e instanceof Error ? e.message : "Could not load drivers.", 500)
  }
}
