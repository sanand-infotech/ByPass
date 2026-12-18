/**
 * Two-step sign-in (authenticator app, Supabase TOTP). Every platform admin must use it; the portal's
 * platform API refuses sessions without it (mfa_required / mfa_setup_required). Pure, for the tests.
 */

/** A 6-digit authenticator code with spaces removed, or null when it isn't one. */
export function cleanTotpCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, "")
  return /^\d{6}$/.test(code) ? code : null
}

/** Ids of a Supabase user's verified authenticator apps (TOTP). */
export function verifiedTotpIds(factors: unknown): string[] {
  if (!Array.isArray(factors)) return []
  return factors
    .filter((f) => f && typeof f === "object" && f.factor_type === "totp" && f.status === "verified" && typeof f.id === "string")
    .map((f) => f.id as string)
}

/** Where the console sends a signed-in user, from the portal's answer to /me. */
export function mfaRoute(me: { ok: boolean; status?: number; code?: string }): "/" | "/login" | "/mfa" | "/mfa/setup" {
  if (me.ok) return "/"
  if (me.code === "mfa_required") return "/mfa"
  if (me.code === "mfa_setup_required") return "/mfa/setup"
  if (me.status === 401) return "/login"
  return "/"
}
