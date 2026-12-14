"use server"

import { MUST_CHANGE_PASSWORD_KEY, checkNewPassword, mustChangePassword } from "@/lib/auth/password-policy"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export type SetFirstPasswordResult =
  | { ok: true }
  | { ok: false; error: string; field?: "newPassword" | "confirmPassword" }

/**
 * First sign-in with a temporary password: sets the person's own password and clears the
 * "must change password" flag, then refreshes their session so the new token no longer carries it.
 * Only works while the flag is set; otherwise Settings → Change password (which asks for the
 * current password) is the way.
 */
export async function setFirstPassword(input: {
  newPassword: string
  confirmPassword: string
}): Promise<SetFirstPasswordResult> {
  const newPassword = typeof input?.newPassword === "string" ? input.newPassword : ""
  const confirmPassword = typeof input?.confirmPassword === "string" ? input.confirmPassword : ""

  const policy = checkNewPassword(newPassword)
  if (!policy.ok) return { ok: false, error: policy.error, field: "newPassword" }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: "The passwords don't match.", field: "confirmPassword" }
  }

  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const authUserId = claimsData?.claims?.sub
  if (!authUserId) return { ok: false, error: "Your session has expired. Sign in again." }

  const admin = createAdminClient()
  if (!admin) return { ok: false, error: "Password changes aren't available right now. Try again later." }

  const { data: existing, error: lookupError } = await admin.auth.admin.getUserById(authUserId)
  if (lookupError || !existing?.user) return { ok: false, error: "Account not found." }
  if (!mustChangePassword(existing.user.app_metadata)) {
    return { ok: false, error: "Your password is already set. Use Settings → Change password to change it." }
  }

  // Through their own session, so it stays signed in (an admin password change would end it).
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) {
    return {
      ok: false,
      error: /different from the old/i.test(error.message)
        ? "Choose a password different from your temporary one."
        : "Couldn't save the password. Try again.",
      field: "newPassword",
    }
  }

  // Only the service role can write app_metadata, so the person can't clear this flag without a new password.
  const { error: flagError } = await admin.auth.admin.updateUserById(authUserId, {
    app_metadata: { ...(existing.user.app_metadata ?? {}), [MUST_CHANGE_PASSWORD_KEY]: false },
  })
  if (flagError) return { ok: false, error: "Your password was saved, but finishing setup failed. Try again." }

  // A fresh token without the flag (the console also double-checks with Supabase Auth, so this is best effort).
  await supabase.auth.refreshSession()
  return { ok: true }
}
