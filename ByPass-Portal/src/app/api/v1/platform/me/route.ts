import type { NextRequest } from "next/server"

import { authenticatePlatformRequest } from "@/lib/api/platform-auth"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Whether the session belongs to a ByPass platform admin (403 otherwise). */
export async function GET(req: NextRequest) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  return apiOk({ userId: auth.ctx.authUserId, email: auth.ctx.email, isPlatformAdmin: true })
}
