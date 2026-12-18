import type { NextRequest } from "next/server"

import { actorOf, fromResult, platformRoute, readJson } from "@/lib/api/platform-route"
import { apiCorsPreflight, apiError } from "@/lib/api/response"
import { idParam } from "@/lib/mobility/handler"
import { adminPaymentSchema } from "@/lib/mobility/payments"
import { firstIssue } from "@/lib/mobility/rules"
import { setPaymentStatus } from "@/lib/platform/mobility"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * `{ status: "refunded" | "waived" | "disputed" | "collected", note }`: refund a paid fare, waive or dispute one, or
 * record one paid some other way. A reason is required; `409 invalid_state` if the change doesn't fit the payment.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return platformRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Payment not found.", 404, "not_found")
    const json = await readJson(req)
    if ("response" in json) return json.response
    const parsed = adminPaymentSchema.safeParse(json.body)
    if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
    return fromResult(await setPaymentStatus(ctx.admin, actorOf(ctx), id, parsed.data.status, parsed.data.note))
  })
}
