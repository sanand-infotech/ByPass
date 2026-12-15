import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { preferencesView, type PushAudience } from "@/lib/notifications/push-categories"
import {
  loadMutedCategories,
  loadOrgPushSettings,
  PushSettingsUnavailable,
  saveMutedCategories,
} from "@/lib/notifications/push-settings"

export async function OPTIONS() {
  return apiCorsPreflight()
}

function audienceOf(userType: string): PushAudience {
  return userType === "driver" || userType === "passenger" ? userType : "desktop"
}

async function view(orgId: number, userId: number, audience: PushAudience) {
  const [org, muted] = await Promise.all([loadOrgPushSettings(orgId), loadMutedCategories([userId])])
  return { categories: preferencesView(audience, org, muted.get(userId) ?? []), available: org.available }
}

/**
 * The signed-in user's push choices: every notification kind for their role, whether the organization sends it,
 * whether it is locked on, and whether they muted it. A muted kind still reaches the in-app inbox.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth
  return apiOk(await view(ctx.orgId, ctx.userId, audienceOf(ctx.userType)))
}

const bodySchema = z.object({ muted: z.array(z.string().min(1).max(40)).max(50) }).strict()

/** Saves the user's muted kinds: `{ muted: ["support", "payments"] }`. Unknown keys are dropped; locked kinds still arrive. */
export async function PATCH(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return apiError(parsed.error.issues[0]?.message || "Invalid payload", 400, "invalid_payload")

  // Only kinds this role can see are stored.
  const audience = audienceOf(ctx.userType)
  const allowed = new Set(preferencesView(audience, { disabled: [], locked: [] }, []).map((c) => c.key as string))
  try {
    await saveMutedCategories(ctx.userId, ctx.orgId, parsed.data.muted.filter((k) => allowed.has(k)))
  } catch (err) {
    if (err instanceof PushSettingsUnavailable && err.reason === "not_enabled") {
      return apiError("Notification preferences are not enabled yet.", 501, "not_enabled")
    }
    return apiError("Could not save notification preferences.", 500, "save_failed")
  }
  return apiOk(await view(ctx.orgId, ctx.userId, audience))
}
