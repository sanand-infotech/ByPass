import type { NextRequest } from "next/server"

import { idParam, platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { listAudit } from "@/lib/platform/org-admin"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** What the console has done to this organisation, newest first. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    return apiOk({ items: await listAudit(ctx.admin, orgId) })
  })
}
