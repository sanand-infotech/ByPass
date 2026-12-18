import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { rejectSchema } from "@/lib/mobility/quick"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** An offered pilot declines. The request goes to the next pilots on the next dispatch run. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Offer not found.", 404, "not_found")
    const body = await readBody(req, rejectSchema)
    if ("response" in body) return body.response
    const { error } = await ctx.db.rpc("reject_offer", { p_request_id: id, p_reason: body.data.reason || null })
    if (error) return mobilityDbError(error)
    return apiOk({ rejected: true })
  })
}
