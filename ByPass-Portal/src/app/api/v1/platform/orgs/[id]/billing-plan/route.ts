import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { getBillingPlan, saveBillingPlan } from "@/lib/platform/billing"

type Ctx = { params: Promise<{ id: string }> }

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    return apiOk(await getBillingPlan(ctx.admin, orgId))
  })
}

/** Saves what Sanand charges this organisation. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return platformRoute(req, async (ctx) => {
    const orgId = idParam((await params).id)
    if (!orgId) return apiError("Invalid organisation id.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    return fromResult(await saveBillingPlan(ctx.admin, orgId, json.body, actorOf(ctx)))
  })
}
