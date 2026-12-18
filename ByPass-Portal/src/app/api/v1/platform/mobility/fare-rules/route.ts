import type { NextRequest } from "next/server"

import { actorOf, fromResult, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { firstIssue } from "@/lib/mobility/rules"
import { listFareRules, saveFareRule } from "@/lib/platform/mobility"
import { fareRuleSchema } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Cities and the active fare rule for each city, vehicle and service. */
export async function GET(req: NextRequest) {
  return platformRoute(req, async (ctx) => apiOk(await listFareRules(ctx.admin)))
}

/** A new version of one rule (amounts in paise). The old version is kept for trips that used it. */
export async function POST(req: NextRequest) {
  return platformRoute(req, async (ctx) => {
    const json = await readJson(req)
    if ("response" in json) return json.response
    const parsed = fareRuleSchema.safeParse(json.body)
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return fromResult(await saveFareRule(ctx.admin, actorOf(ctx), parsed.data), 201)
  })
}
