import "server-only"

import { createClient as createStatelessClient } from "@supabase/supabase-js"

import { isMissingFunction, isRateLimited } from "@/lib/validations/password-reset"

/** Who is resetting: someone who signs in to the portal, or a driver in the Urban Captain app. */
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
    return { ok: false, reason: "no_account", error: NO_ACCOUNT[audience] }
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
