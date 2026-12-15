import type { NextRequest } from "next/server"
import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight } from "@/lib/api/response"
import { listInbox } from "@/lib/notifications/inbox"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * The signed-in user's in-app inbox (drivers, dispatch, passengers), newest first. A row is saved for every push,
 * so a missed push is still readable. Query: unread=1 for unread only, limit (max 100, default 30), offset.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  return listInbox(auth.ctx.supabase, auth.ctx.userId, req.nextUrl.searchParams)
}
