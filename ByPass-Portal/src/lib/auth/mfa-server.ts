import "server-only"

import { cleanTotpCode, hasVerifiedTotp, verifiedTotpIds, type Aal } from "@/lib/auth/mfa"
import { createClient } from "@/lib/supabase/server"

export type MfaState = {
  email: string | null
  /** The account has a verified authenticator app. */
  hasVerifiedFactor: boolean
  /** aal2 once this sign-in entered a code. */
  aal: Aal
  /** Owners must use two-step sign-in. */
  required: boolean
}

/**
 * Two-step sign-in state of the signed-in user, for the /mfa pages and Settings. Factors come from
 * Supabase Auth (getUser), not the cookie. Null when nobody is signed in.
 */
export async function getMfaState(): Promise<MfaState | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const [{ data: assurance }, { data: row }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.from("users").select("org_id").eq("uuid", user.id).maybeSingle(),
  ])
  let required = false
  if (row?.org_id) {
    const { data: org } = await supabase.from("org").select("admin").eq("id", row.org_id).maybeSingle()
    required = !!org?.admin && org.admin === user.id
  }

  return {
    email: user.email ?? null,
    hasVerifiedFactor: hasVerifiedTotp(user.factors),
    aal: assurance?.currentLevel === "aal2" ? "aal2" : "aal1",
    required,
  }
}

type ServerClient = Awaited<ReturnType<typeof createClient>>

/**
 * Asks for a fresh authenticator code before a sensitive change (password, removing the authenticator).
 * Checked here on the server with the user's own session, so the browser can't skip it.
 * `factors` must come from getUser (Supabase Auth), not the cookie.
 */
export async function verifyMyTotpCode(
  supabase: ServerClient,
  factors: unknown,
  rawCode: unknown
): Promise<{ ok: true } | { ok: false; error: string }> {
  const factorId = verifiedTotpIds(factors)[0]
  if (!factorId) return { ok: false, error: "Two-step sign-in isn't on for this account." }
  const code = typeof rawCode === "string" ? cleanTotpCode(rawCode) : null
  if (!code) return { ok: false, error: "Enter the 6-digit code from your authenticator app." }
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
  if (error) {
    return {
      ok: false,
      error: /rate|too many/i.test(error.message)
        ? "Too many attempts. Wait a minute, then try again."
        : "That code isn't right or has expired. Enter the current code from the app.",
    }
  }
  return { ok: true }
}
