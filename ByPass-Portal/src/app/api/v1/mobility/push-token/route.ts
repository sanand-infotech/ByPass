import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { pushTokenSchema } from "@/lib/mobility/quick"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Saves this phone's push token for the signed-in pilot or passenger (offers, trip updates). */
export async function POST(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const body = await readBody(req, pushTokenSchema)
    if ("response" in body) return body.response
    const { error } = await ctx.db.rpc("register_push_token", { p_token: body.data.token, p_platform: body.data.platform })
    if (error) return mobilityDbError(error)
    return apiOk({ saved: true })
  })
}

/** On sign-out: stop pushes to this phone. */
export async function DELETE(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const body = await readBody(req, pushTokenSchema.pick({ token: true }))
    if ("response" in body) return body.response
    const { error } = await ctx.db.rpc("remove_push_token", { p_token: body.data.token })
    if (error) return mobilityDbError(error)
    return apiOk({ removed: true })
  })
}
