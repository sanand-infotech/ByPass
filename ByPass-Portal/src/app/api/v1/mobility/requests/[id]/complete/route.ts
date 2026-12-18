import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRequest } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The pilot ends the trip at the drop. The payment (fare + waiting) is recorded as due, collected in cash or by UPI. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    // Rides need no code at the drop; parcels (Day 11) will send the receiver's code and a photo.
    const { data, error } = await ctx.db.rpc("complete_request", { p_request_id: id, p_code: null, p_photo_path: null })
    if (error) return mobilityDbError(error)
    const result = data as { ok: boolean; payment_id?: number }
    if (!result.ok) return apiError("This trip can't be completed yet.", 409, "invalid_state")
    return apiOk({ request: await loadRequest(ctx, id), paymentId: result.payment_id ?? null })
  })
}
