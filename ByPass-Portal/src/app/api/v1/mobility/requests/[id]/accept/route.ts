import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute } from "@/lib/mobility/handler"
import { loadRequest } from "@/lib/mobility/quick-server"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** An offered pilot takes the request. Only the first pilot wins (the request row is locked); the others get 409 already_taken. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const { error } = await ctx.db.rpc("accept_offer", { p_request_id: id })
    if (error) {
      if (error.message === "invalid_state") return apiError(error.details || "Go online first.", 409, "invalid_state")
      return mobilityDbError(error)
    }
    return apiOk(await loadRequest(ctx, id))
  })
}
