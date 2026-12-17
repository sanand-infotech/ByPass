/**
 * Rules for "Forgot password → email a temporary password". Pure (no imports beyond the password
 * policy) so they can be unit tested and shared by the portal page and the driver app's API.
 */

import { MUST_CHANGE_PASSWORD_KEY } from "./password-policy.ts"

/** app_metadata key holding when the last temporary password was emailed (ISO time). */
export const TEMP_PASSWORD_SENT_AT_KEY = "temp_password_sent_at"

/** One temporary password per account per minute, on top of the per-email and per-IP hourly caps. */
export const TEMP_PASSWORD_RESEND_SECONDS = 60

/** Seconds to wait before another temporary password may be sent to this account (0 = now is fine). */
export function secondsUntilResend(appMetadata: unknown, nowMs: number): number {
  if (!appMetadata || typeof appMetadata !== "object") return 0
  const raw = (appMetadata as Record<string, unknown>)[TEMP_PASSWORD_SENT_AT_KEY]
  if (typeof raw !== "string") return 0
  const sentMs = Date.parse(raw)
  if (!Number.isFinite(sentMs)) return 0
  const elapsed = (nowMs - sentMs) / 1000
  if (elapsed < 0) return TEMP_PASSWORD_RESEND_SECONDS // clock skew: treat as just sent
  return Math.max(0, Math.ceil(TEMP_PASSWORD_RESEND_SECONDS - elapsed))
}

/**
 * The app_metadata to save with a new temporary password: keeps everything else, forces a new password
 * on the next sign-in, and records when it was sent (for the resend wait).
 */
export function temporaryPasswordMetadata(appMetadata: unknown, nowMs: number): Record<string, unknown> {
  const base = appMetadata && typeof appMetadata === "object" ? (appMetadata as Record<string, unknown>) : {}
  return {
    ...base,
    [MUST_CHANGE_PASSWORD_KEY]: true,
    [TEMP_PASSWORD_SENT_AT_KEY]: new Date(nowMs).toISOString(),
  }
}
