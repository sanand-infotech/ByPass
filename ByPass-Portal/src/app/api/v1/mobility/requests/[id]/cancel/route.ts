import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { loadRequest } from "@/lib/mobility/quick-server"
import { optionalReasonSchema } from "@/lib/mobility/rides"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * Cancels a trip. The passenger can until the ride starts (no reason needed); the pilot needs a reason. The other
 * side is told by push and on the live channel.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const body = await readBody(req, optionalReasonSchema)
    if ("response" in body) return body.response
    const { error } = await ctx.db.rpc("cancel_request", { p_request_id: id, p_reason: body.data.reason || null })
    if (error) {
      if (error.message === "reason_required") return apiError("Add a short reason for the passenger.", 422, "reason_required")
      if (error.message === "invalid_state") return apiError("This trip can't be cancelled now.", 409, "invalid_state")
      return mobilityDbError(error)
    }
    return apiOk(await loadRequest(ctx, id))
  })
}
