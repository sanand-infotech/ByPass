import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { eraseOrganization, getOrganization, listOrgUsers, updateOrganization } from "@/lib/platform/org-admin"
import { getBillingPlan } from "@/lib/platform/billing"

type Ctx = { params: Promise<{ id: string }> }

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** One organisation with its people and billing plan. */
export async function GET(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    const org = await getOrganization(ctx.admin, orgId)
    if (!org) return apiError("Organisation not found.", 404)
    const [users, plan] = await Promise.all([listOrgUsers(ctx.admin, orgId, org.ownerUuid), getBillingPlan(ctx.admin, orgId)])
    return apiOk({ org, users, plan })
  })
}

/** Rename, city, time zone, service model. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await updateOrganization(ctx.admin, orgId, json.body, actorOf(ctx)))
  })
}

/** Erases a deleted organisation and all of its data. Body: { confirmName }. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await eraseOrganization(ctx.admin, orgId, json.body, actorOf(ctx)))
  })
}
