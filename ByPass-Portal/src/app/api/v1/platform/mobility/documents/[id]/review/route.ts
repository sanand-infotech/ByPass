import type { NextRequest } from "next/server"

import { actorOf, fromResult, idParam, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { firstIssue } from "@/lib/mobility/rules"
import { reviewDocument } from "@/lib/platform/mobility"
import { documentReviewSchema } from "@/lib/platform/mobility-rules"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** { status: "approved" | "rejected", note }: a note is required when rejecting. Returns the whole application. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Invalid document.", 400)
    const json = await readJson(req)
    if ("response" in json) return json.response
    const parsed = documentReviewSchema.safeParse(json.body)
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return fromResult(await reviewDocument(ctx.admin, actorOf(ctx), id, parsed.data))
  })
}
