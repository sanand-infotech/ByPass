import "server-only"

import { createClient as createStatelessClient } from "@supabase/supabase-js"

import { secondsUntilResend, temporaryPasswordMetadata } from "@/lib/auth/temporary-password-reset-policy"
import { temporaryPassword } from "@/lib/auth/temporary-password"
import { sendTemporaryPasswordEmail } from "@/lib/email/send-temporary-password"
import { createAdminClient } from "@/lib/supabase/admin"
import { isMissingFunction, isRateLimited } from "@/lib/validations/password-reset"

/** Who is resetting: someone who signs in to the portal, or a driver in the ByPass app. */
export type ResetAudience = "portal" | "driver"

export type SendResetCodeResult =
  | { ok: true }
  | { ok: false; reason: "no_account" | "rate_limited" | "failed"; error: string }

const EXISTS_FUNCTION: Record<ResetAudience, string> = {
  portal: "portal_email_exists",
  driver: "driver_email_exists",
}

const NO_ACCOUNT: Record<ResetAudience, string> = {
  portal: "There's no portal account for this email. Check the address, or ask your administrator to set one up.",
  driver: "There's no driver account for this email. Check the address, or ask your dispatcher.",
}

/**
 * Sends a password reset code (Supabase recovery OTP) only when the email belongs to an active account of
 * that kind. Supabase Auth alone answers "sent" for any address but sends nothing for unknown ones.
 * Runs on a cookie-less anon client: nothing here touches a session. `email` must already be normalised.
 */
export async function sendPasswordResetCode(email: string, audience: ResetAudience): Promise<SendResetCodeResult> {
  const supabase = createStatelessClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  const { data: exists, error: checkError } = await supabase.rpc(EXISTS_FUNCTION[audience] as never, { p_email: email } as never)
  if (checkError) {
    // A database without the *_email_exists migration can't answer: send as before rather than block resets.
    if (!isMissingFunction(checkError)) {
      console.error(`${EXISTS_FUNCTION[audience]} failed`, checkError.message)
      return { ok: false, reason: "failed", error: "We couldn't check that email right now. Try again in a moment." }
    }
  } else if (exists !== true) {
    return { ok: false, reason: "no_account", error: NO_ACCOUNT.portal }
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email)
  if (error) {
    if (isRateLimited(error)) {
      return { ok: false, reason: "rate_limited", error: "A code was sent a moment ago. Wait a minute, then try again." }
    }
    console.error("resetPasswordForEmail failed", error.message)
    return { ok: false, reason: "failed", error: "We couldn't send the code right now. Try again in a moment." }
  }
  return { ok: true }
}

export type SendTemporaryPasswordResult =
  | { ok: true }
  | { ok: false; reason: "no_account" | "rate_limited" | "failed"; error: string }

/**
 * Portal Forgot password with a temporary password: when the email belongs to an active portal (desktop)
 * account, emails a new random password and makes it the account's password, flagged so the next sign-in
 * must choose a new one (the console sends them to /set-password until they do).
 *
 * The email goes out before the password changes, so a mail failure never leaves someone locked out.
 * The old password stops working once the temporary one is set. `email` must already be normalised.
 */
export async function sendTemporaryPassword(email: string): Promise<SendTemporaryPasswordResult> {
  const admin = createAdminClient()
  if (!admin) {
    console.error("sendTemporaryPassword: service role key is not configured")
    return { ok: false, reason: "failed", error: "Password resets aren't available right now. Try again later." }
  }

  const { data: rows, error: lookupError } = await admin
    .from("users")
    .select("uuid, email, name, org_id, is_active")
    // Case-insensitive match with LIKE wildcards escaped ("_" is common in email addresses).
    .ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`))
    .eq("user_type", "desktop")
    .limit(5)
  if (lookupError) {
    console.error("sendTemporaryPassword: user lookup failed", lookupError.message)
    return { ok: false, reason: "failed", error: "We couldn't check that email right now. Try again in a moment." }
  }
  const row = (rows ?? []).find((r) => r.uuid && r.is_active !== false && r.email?.trim().toLowerCase() === email)
  if (!row?.uuid) return { ok: false, reason: "no_account", error: NO_ACCOUNT.portal }

  const { data: authData, error: authError } = await admin.auth.admin.getUserById(row.uuid)
  // The sign-in itself must use this email too, or the temporary password would be for another login.
  if (authError || !authData?.user || authData.user.email?.toLowerCase() !== email) {
    return { ok: false, reason: "no_account", error: NO_ACCOUNT.portal }
  }
  const authUser = authData.user

  const now = Date.now()
  const wait = secondsUntilResend(authUser.app_metadata, now)
  if (wait > 0) {
    return {
      ok: false,
      reason: "rate_limited",
      error: `A temporary password was sent a moment ago. Check your inbox, or try again in ${wait} seconds.`,
    }
  }

  const { data: org } = row.org_id
    ? await admin.from("org").select("org_name").eq("id", row.org_id).maybeSingle()
    : { data: null }

  const password = temporaryPassword()
  try {
    await sendTemporaryPasswordEmail({
      to: email,
      name: row.name ?? null,
      orgName: org?.org_name ?? null,
      temporaryPassword: password,
    })
  } catch (err) {
    console.error("sendTemporaryPassword: email failed", err instanceof Error ? err.message : "unknown error")
    return { ok: false, reason: "failed", error: "We couldn't send the email right now. Try again in a moment." }
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(row.uuid, {
    password,
    app_metadata: temporaryPasswordMetadata(authUser.app_metadata, now),
  })
  if (updateError) {
    console.error("sendTemporaryPassword: password update failed", updateError.message)
    return {
      ok: false,
      reason: "failed",
      error: "We couldn't finish resetting your password. Ignore that email and try again in a moment.",
    }
  }
  return { ok: true }
}
