import { createClient } from "@supabase/supabase-js"
import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { MUST_CHANGE_PASSWORD_KEY, checkNewPassword } from "@/lib/auth/password-policy"
import { createAdminClient } from "@/lib/supabase/admin"

const bodySchema = z.object({
  newPassword: z.string(),
  currentPassword: z.string().optional(),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * POST /api/v1/me/password  { newPassword, currentPassword? }
 *
 * Sets the signed-in user's password and clears the "must change password"
 * flag that new driver accounts start with. currentPassword is required
 * unless that flag is set (the user has just signed in with the temporary
 * one); when given it is always verified. The caller's session stays valid.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req, { allowPassenger: true, allowMissingDriver: true })
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return apiError("newPassword is required.", 400, "invalid_payload")
  }
  const { newPassword, currentPassword } = parsed.data

  const policy = checkNewPassword(newPassword, currentPassword)
  if (!policy.ok) return apiError(policy.error, 400, "weak_password")

  if (!ctx.mustChangePassword && !currentPassword) {
    return apiError("Enter your current password.", 400, "current_password_required")
  }

  const admin = createAdminClient()
  if (!admin) {
    return apiError("Password changes aren't available right now.", 503, "unconfigured")
  }

  const { data: existing, error: lookupError } = await admin.auth.admin.getUserById(
    ctx.authUserId
  )
  if (lookupError || !existing?.user) {
    return apiError("Account not found.", 404, "not_found")
  }

  if (currentPassword) {
    const email = existing.user.email
    if (!email || !(await passwordMatches(email, currentPassword))) {
      return apiError("Current password is incorrect.", 400, "wrong_password")
    }
  }

  const { error } = await admin.auth.admin.updateUserById(ctx.authUserId, {
    password: newPassword,
    app_metadata: { ...(existing.user.app_metadata ?? {}), [MUST_CHANGE_PASSWORD_KEY]: false },
  })
  if (error) {
    return apiError("Couldn't update the password. Try again.", 500, "update_failed")
  }

  return apiOk({ passwordChanged: true, mustChangePassword: false })
}

/** Checks a password with a throwaway anon client, then drops that session. */
async function passwordMatches(email: string, password: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return false
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.session) return false
  await client.auth.signOut({ scope: "local" }).catch(() => undefined)
  return true
}
