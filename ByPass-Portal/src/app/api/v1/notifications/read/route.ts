import type { NextRequest } from "next/server"
import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight } from "@/lib/api/response"
import { markInboxRead } from "@/lib/notifications/inbox"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Mark the caller's notifications read: `{ ids: [1, 2] }` or `{ all: true }`. */
export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  return markInboxRead(auth.ctx.supabase, auth.ctx.userId, req)
}
