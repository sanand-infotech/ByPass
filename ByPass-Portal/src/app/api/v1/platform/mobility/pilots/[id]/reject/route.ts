import type { NextRequest } from "next/server"

import { actorOf, fromResult, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { firstIssue } from "@/lib/mobility/rules"
import { reviewPilot } from "@/lib/platform/mobility"
import { rejectPilotSchema, uuidParam } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** { reason }: sends the application back. The pilot sees the reason and can fix it and submit again. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = uuidParam((await params).id)
    if (!id) return apiError("Invalid pilot.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    const parsed = rejectPilotSchema.safeParse(json.body)
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return fromResult(await reviewPilot(ctx.admin, actorOf(ctx), id, { approve: false, reason: parsed.data.reason }))
  })
}
