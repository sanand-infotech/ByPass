import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRequest } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The assigned pilot is at the pickup: allowed only within the city's arrive radius of the point, from their last ping. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const { error } = await ctx.db.rpc("arrived_pickup", { p_request_id: id })
    if (error) {
      if (error.message === "too_far") return apiError("You're not at the pickup point yet.", 422, "too_far")
      return mobilityDbError(error)
    }
    return apiOk(await loadRequest(ctx, id))
  })
}
