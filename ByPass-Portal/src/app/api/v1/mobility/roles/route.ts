import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { addRoleSchema, firstIssue } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, loadMe, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Adds Pilot or Passenger to an existing account (same login). Adding a role twice is harmless. */
export async function POST(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const parsed = addRoleSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")

  const { error } = await auth.ctx.db.rpc("add_role", { p_role: parsed.data.role })
  if (error) return mobilityDbError(error)

  const me = await loadMe(auth.ctx)
  if ("error" in me) return mobilityDbError(me.error)
  return apiOk(me.data)
}
