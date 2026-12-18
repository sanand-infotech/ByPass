import type { NextRequest } from "next/server"

import { actorOf, fromResult, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { firstIssue } from "@/lib/mobility/rules"
import { restoreAccount } from "@/lib/platform/mobility"
import { restoreSchema, uuidParam } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** { role? }: lifts the suspension of the whole account, or of one role. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = uuidParam((await params).id)
    if (!id) return apiError("Invalid account.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    const parsed = restoreSchema.safeParse(json.body ?? {})
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return fromResult(await restoreAccount(ctx.admin, actorOf(ctx), id, parsed.data))
  })
}
