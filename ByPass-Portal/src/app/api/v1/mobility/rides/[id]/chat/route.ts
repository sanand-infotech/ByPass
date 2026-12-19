import type { NextRequest } from "next/server"

import { checkCallerLimit, callerLimiter } from "@/lib/mobility/limits"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { loadChat, sendChat } from "@/lib/mobility/chat-server"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { messageSchema } from "@/lib/mobility/quick"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The ride's chat: messages after `?after=<id>` (all when absent), newest last. Marks them read. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Chat not found.", 404, "not_found")
    const after = Number(req.nextUrl.searchParams.get("after") ?? 0)
    const chat = await loadChat(ctx, "scheduled_ride", id, Number.isFinite(after) && after > 0 ? after : 0)
    if (!chat) return apiError("The chat opens once the ride is booked.", 404, "not_found")
    return apiOk(chat)
  })
}

/** Sends a message (text, a quick reply, or the sender's location). Phone numbers in text are masked. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const wait = checkCallerLimit(callerLimiter, "chat", ctx.authUserId)
    if (wait) return apiError("Too many messages. Wait a moment.", 429, "rate_limited", { retryAfter: wait })
    const id = idParam((await params).id)
    if (!id) return apiError("Chat not found.", 404, "not_found")
    const body = await readBody(req, messageSchema)
    if ("response" in body) return body.response
    return sendChat(ctx, "scheduled_ride", id, body.data)
  })
}
