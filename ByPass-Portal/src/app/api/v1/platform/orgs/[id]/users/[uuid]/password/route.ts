import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { resetOrgUserPassword } from "@/lib/platform/org-admin"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** { mode: "temporary" } returns a new temporary password once; { mode: "email" } emails a reset code. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; uuid: string }> }) {
  return platformRoute(req, async (ctx) => {
    const p = await params
    const orgId = idParam(p.id)
    if (!orgId || !UUID.test(p.uuid)) return apiError("Invalid organisation or user id.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await resetOrgUserPassword(ctx.admin, orgId, p.uuid, json.body, actorOf(ctx)))
  })
}
