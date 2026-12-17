import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { resetOrgUserTwoStep } from "@/lib/platform/org-admin"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Removes the person's authenticator app (lost phone). They set it up again at their next sign-in if required. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string; uuid: string }> }) {
  return platformRoute(req, async (ctx) => {
    const p = await params
    const orgId = idParam(p.id)
    if (!orgId || !UUID.test(p.uuid)) return apiError("Invalid organisation or user id.", 400)
    return fromResult(await resetOrgUserTwoStep(ctx.admin, orgId, p.uuid, actorOf(ctx)))
  })
}
