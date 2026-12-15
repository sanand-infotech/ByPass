import type { NextRequest } from "next/server"
import { apiCorsPreflight } from "@/lib/api/response"
import { listInbox } from "@/lib/notifications/inbox"
import { authenticatePassenger } from "@/lib/passenger/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The passenger's in-app inbox, newest first. A row is saved whenever a push is sent, so a missed push (or a
 * phone with no push token) is still readable here.
 * Query: unread=1 for unread only, limit (max 100, default 30), offset.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  return listInbox(auth.ctx.supabase, auth.ctx.userId, req.nextUrl.searchParams)
}
