/**
 * Password rules for driver accounts. Pure (no imports) so the portal API,
 * its tests and the copy shown in the apps all agree on one definition.
 */

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 72 // bcrypt, which Supabase Auth uses, ignores bytes past 72

/** app_metadata key that forces a new password on next sign-in. Only the
 * service role can write app_metadata, so a driver can't clear it themselves. */
export const MUST_CHANGE_PASSWORD_KEY = "must_change_password"

export type PasswordCheck = { ok: true } | { ok: false; error: string }

export function checkNewPassword(next: string, current?: string | null): PasswordCheck {
  if (typeof next !== "string" || next.length === 0) {
    return { ok: false, error: "Enter a new password." }
  }
  if (next.trim() !== next) {
    return { ok: false, error: "Password can't start or end with a space." }
  }
  if (next.length < PASSWORD_MIN) {
    return { ok: false, error: `Password must be at least ${PASSWORD_MIN} characters.` }
  }
  if (new TextEncoder().encode(next).length > PASSWORD_MAX) {
    return { ok: false, error: `Password must be at most ${PASSWORD_MAX} characters.` }
  }
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) {
    return { ok: false, error: "Password must include at least one letter and one number." }
  }
  if (current && next === current) {
    return { ok: false, error: "Choose a password different from your temporary one." }
  }
  return { ok: true }
}

/** Reads the flag from a Supabase auth user's app_metadata. */
export function mustChangePassword(appMetadata: unknown): boolean {
  return (
    !!appMetadata &&
    typeof appMetadata === "object" &&
    (appMetadata as Record<string, unknown>)[MUST_CHANGE_PASSWORD_KEY] === true
  )
}
