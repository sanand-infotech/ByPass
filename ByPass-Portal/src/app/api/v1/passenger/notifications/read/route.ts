import type { NextRequest } from "next/server"
import { apiCorsPreflight } from "@/lib/api/response"
import { markInboxRead } from "@/lib/notifications/inbox"
import { authenticatePassenger } from "@/lib/passenger/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Mark notifications read: `{ ids: [1, 2] }` or `{ all: true }`. Only the passenger's own rows can change. */
export async function POST(req: NextRequest) {
  const auth = await authenticatePassenger(req)
  if ("response" in auth) return auth.response
  return markInboxRead(auth.ctx.supabase, auth.ctx.userId, req)
}
