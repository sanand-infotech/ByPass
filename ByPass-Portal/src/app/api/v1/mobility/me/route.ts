import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { authenticateMobilityRequest, loadMe, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The signed-in person's mobility account, roles, pilot status and org role. Works before onboarding. */
export async function GET(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response
  const me = await loadMe(auth.ctx)
  if ("error" in me) return mobilityDbError(me.error)
  return apiOk(me.data)
}
