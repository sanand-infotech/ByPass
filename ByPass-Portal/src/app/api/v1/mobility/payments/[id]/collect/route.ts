import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { collectSchema } from "@/lib/mobility/payments"
import { getPayment } from "@/lib/mobility/payments-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The pilot got the money: cash in hand, or the UPI payment showed on their phone. Marks it collected with how it
 * was paid (the payer may have switched from cash to UPI). The payer is told by push. Only once, only the pilot.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Payment not found.", 404, "not_found")
    const body = await readBody(req, collectSchema)
    if ("response" in body) return body.response
    const before = await getPayment(ctx, id)
    if (!before || before.role !== "pilot") return apiError("Payment not found.", 404, "not_found")
    if (before.status !== "due") return apiError("This payment is already recorded.", 409, "invalid_state")
    const { error } = await ctx.db.rpc("collect_payment", { p_payment_id: id, p_method: body.data.method })
    if (error) return mobilityDbError(error)
    return apiOk(await getPayment(ctx, id))
  })
}
