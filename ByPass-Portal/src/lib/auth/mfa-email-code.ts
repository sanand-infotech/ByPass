import { createHmac, randomInt, timingSafeEqual } from "node:crypto"

/**
 * Email sign-in codes for two-step sign-in recovery ("can't use my authenticator app"). Pure: the secret
 * key and the clock are passed in, so the tests need no server.
 *
 * Only a keyed hash of the code is stored (in the user's Supabase app_metadata, written with the service
 * role). app_metadata is visible inside the user's own token, so a plain hash of 6 digits could be brute
 * forced offline; the HMAC key never leaves the server, which rules that out.
 */

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000
export const EMAIL_CODE_MAX_ATTEMPTS = 5
export const EMAIL_CODE_RESEND_MS = 60 * 1000
export const EMAIL_CODE_MAX_SENDS_PER_HOUR = 5

/** Stored under app_metadata.mfa_email_code. */
export type EmailCodeRecord = {
  h: string
  exp: number
  attempts: number
  sentAt: number
  /** Send times in the last hour (for the hourly limit). */
  sends: number[]
}

export const EMAIL_CODE_METADATA_KEY = "mfa_email_code"

export function newEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0")
}

export function hashEmailCode(key: string, userId: string, code: string, exp: number): string {
  return createHmac("sha256", key).update(`mfa-email-code:v1:${userId}:${exp}:${code}`).digest("hex")
}

export function readEmailCodeRecord(appMetadata: unknown): EmailCodeRecord | null {
  if (!appMetadata || typeof appMetadata !== "object") return null
  const r = (appMetadata as Record<string, unknown>)[EMAIL_CODE_METADATA_KEY]
  if (!r || typeof r !== "object") return null
  const v = r as Partial<EmailCodeRecord>
  if (typeof v.h !== "string" || typeof v.exp !== "number" || typeof v.sentAt !== "number") return null
  return {
    h: v.h,
    exp: v.exp,
    attempts: typeof v.attempts === "number" ? v.attempts : 0,
    sentAt: v.sentAt,
    sends: Array.isArray(v.sends) ? v.sends.filter((t): t is number => typeof t === "number") : [],
  }
}

export type SendDecision = { ok: true } | { ok: false; error: string }

/** Whether a new code may be sent now (one a minute, five an hour). */
export function canSendEmailCode(previous: EmailCodeRecord | null, now: number): SendDecision {
  if (!previous) return { ok: true }
  if (now - previous.sentAt < EMAIL_CODE_RESEND_MS) {
    return { ok: false, error: "A code was sent a moment ago. Wait a minute before asking for another." }
  }
  const recent = previous.sends.filter((t) => now - t < 60 * 60 * 1000)
  if (recent.length >= EMAIL_CODE_MAX_SENDS_PER_HOUR) {
    return { ok: false, error: "Too many codes requested. Try again in an hour." }
  }
  return { ok: true }
}

/** The record to store for a freshly generated code. */
export function emailCodeRecord(
  key: string,
  userId: string,
  code: string,
  now: number,
  previous: EmailCodeRecord | null
): EmailCodeRecord {
  const exp = now + EMAIL_CODE_TTL_MS
  const sends = [...(previous?.sends ?? []).filter((t) => now - t < 60 * 60 * 1000), now]
  return { h: hashEmailCode(key, userId, code, exp), exp, attempts: 0, sentAt: now, sends }
}

export type CheckResult =
  | { ok: true }
  | { ok: false; error: string; /** Record to store (attempts counted), or null to clear it. */ next: EmailCodeRecord | null }

/** Checks a code against the stored record. Every wrong try counts; the code dies after 5 or 10 minutes. */
export function checkEmailCode(key: string, userId: string, record: EmailCodeRecord | null, raw: string, now: number): CheckResult {
  if (!record) return { ok: false, error: "Ask for a code first.", next: null }
  if (now > record.exp) return { ok: false, error: "That code has expired. Ask for a new one.", next: { ...record, h: "", exp: 0 } }
  if (record.attempts >= EMAIL_CODE_MAX_ATTEMPTS || !record.h) {
    return { ok: false, error: "Too many wrong codes. Ask for a new one.", next: record }
  }
  const code = raw.replace(/\s+/g, "")
  const expected = Buffer.from(record.h, "hex")
  const actual = Buffer.from(/^\d{6}$/.test(code) ? hashEmailCode(key, userId, code, record.exp) : "", "hex")
  if (actual.length === expected.length && timingSafeEqual(actual, expected)) return { ok: true }
  const attempts = record.attempts + 1
  return {
    ok: false,
    error:
      attempts >= EMAIL_CODE_MAX_ATTEMPTS ? "Too many wrong codes. Ask for a new one." : "That code isn't right. Check the latest email.",
    next: { ...record, attempts },
  }
}
