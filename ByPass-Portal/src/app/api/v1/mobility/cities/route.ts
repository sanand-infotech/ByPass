import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { authenticateMobilityRequest, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Cities where ByPass runs (active only), for onboarding and the profile. */
export async function GET(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const { data, error } = await auth.ctx.db.from("cities").select("id, name, state").eq("active", true).order("name")
  if (error) return mobilityDbError(error)
  return apiOk((data ?? []).map((c) => ({ id: c.id, name: c.name, state: c.state })))
}
