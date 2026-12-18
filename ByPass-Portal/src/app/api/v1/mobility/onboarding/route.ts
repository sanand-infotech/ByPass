import type { NextRequest } from "next/server"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { firstIssue, onboardingSchema } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, loadMe, mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * First sign-in with Apple or Google: name, mobile, city, emergency contact and roles.
 * Passenger is active at once; pilot waits for Super Admin approval.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response

  const parsed = onboardingSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(firstIssue(parsed.error), 422, "invalid_input")
  const v = parsed.data

  const { error } = await auth.ctx.db.rpc("onboard", {
    p_name: v.name,
    p_mobile: v.mobile,
    p_city_id: v.cityId ?? null,
    p_emergency_name: v.emergencyName ?? null,
    p_emergency_phone: v.emergencyPhone ?? null,
    p_roles: v.roles,
  })
  if (error) return mobilityDbError(error)

  const me = await loadMe(auth.ctx)
  if ("error" in me) return mobilityDbError(me.error)
  return apiOk(me.data, 201)
}
