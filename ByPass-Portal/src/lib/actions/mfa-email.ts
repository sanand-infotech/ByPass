"use server"

import { createHmac } from "node:crypto"
import { revalidatePath } from "next/cache"

import { hasVerifiedTotp } from "@/lib/auth/mfa"
import {
  EMAIL_CODE_METADATA_KEY,
  EMAIL_CODE_TTL_MS,
  canSendEmailCode,
  checkEmailCode,
  emailCodeRecord,
  newEmailCode,
  readEmailCodeRecord,
} from "@/lib/auth/mfa-email-code"
import { getMfaState } from "@/lib/auth/mfa-server"
import { sendMfaEmailCode } from "@/lib/email/send-mfa-email-code"
import { safeRedirectPath } from "@/lib/security/ip"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/**
 * "Can't use your authenticator app?": after the password, a code sent to the account's email address
 * removes the authenticator so the person can get in (owners then set up a new one straight away).
 * Works on the /mfa page (aal1 session) and in Settings → Security.
 */

export type SendEmailCodeResult = { ok: true; sentTo: string } | { ok: false; error: string }
export type RedeemEmailCodeResult = { ok: true; next: string } | { ok: false; error: string }

const UNAVAILABLE = "Email codes aren't available right now. Use your authenticator app, or ask your organization owner."

/** HMAC key for the stored code hash, derived from a server-only secret (never sent anywhere). */
function codeKey(): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  return secret ? createHmac("sha256", secret).update("mfa-email-code-key:v1").digest("hex") : null
}

function maskEmail(email: string): string {
  const [name, domain] = email.split("@")
  if (!domain) return email
  return `${name.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, name.length - 2)))}@${domain}`
}

async function signedInWithAuthenticator() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  const user = data.user
  if (!user) return { error: "Your session has expired. Sign in again." } as const
  if (!hasVerifiedTotp(user.factors)) return { error: "Two-step sign-in isn't on for this account." } as const
  if (!user.email) return { error: "This account has no email address." } as const
  return { supabase, user, email: user.email } as const
}

export async function sendMyMfaEmailCode(): Promise<SendEmailCodeResult> {
  const me = await signedInWithAuthenticator()
  if ("error" in me) return { ok: false, error: me.error! }
  const admin = createAdminClient()
  const key = codeKey()
  if (!admin || !key || !process.env.SMTP_FROM_EMAIL) return { ok: false, error: UNAVAILABLE }

  // Read the stored record from Supabase Auth, not from the (possibly stale) token.
  const { data: fresh, error: readError } = await admin.auth.admin.getUserById(me.user.id)
  if (readError || !fresh.user) return { ok: false, error: UNAVAILABLE }
  const previous = readEmailCodeRecord(fresh.user.app_metadata)
  const now = Date.now()
  const allowed = canSendEmailCode(previous, now)
  if (!allowed.ok) return allowed

  const code = newEmailCode()
  const record = emailCodeRecord(key, me.user.id, code, now, previous)
  const { error: saveError } = await admin.auth.admin.updateUserById(me.user.id, {
    app_metadata: { [EMAIL_CODE_METADATA_KEY]: record },
  })
  if (saveError) return { ok: false, error: UNAVAILABLE }
  try {
    await sendMfaEmailCode({ to: me.email, code, minutes: EMAIL_CODE_TTL_MS / 60_000 })
  } catch (e) {
    console.error("sendMfaEmailCode failed", e instanceof Error ? e.message : e)
    return { ok: false, error: "We couldn't send the email right now. Try again in a minute." }
  }
  return { ok: true, sentTo: maskEmail(me.email) }
}

/**
 * Checks the emailed code; on success removes the authenticator app.
 * `then`: "setup" goes to /mfa/setup (Settings reset, and always for owners); "continue" goes to `next`.
 */
export async function redeemMyMfaEmailCode(input: { code?: unknown; then?: unknown; next?: unknown }): Promise<RedeemEmailCodeResult> {
  const me = await signedInWithAuthenticator()
  if ("error" in me) return { ok: false, error: me.error! }
  const admin = createAdminClient()
  const key = codeKey()
  if (!admin || !key) return { ok: false, error: UNAVAILABLE }

  const { data: fresh, error: readError } = await admin.auth.admin.getUserById(me.user.id)
  if (readError || !fresh.user) return { ok: false, error: UNAVAILABLE }
  const record = readEmailCodeRecord(fresh.user.app_metadata)
  const result = checkEmailCode(key, me.user.id, record, typeof input?.code === "string" ? input.code : "", Date.now())
  if (!result.ok) {
    if (record) {
      await admin.auth.admin.updateUserById(me.user.id, { app_metadata: { [EMAIL_CODE_METADATA_KEY]: result.next } })
    }
    return { ok: false, error: result.error }
  }

  // One use only: clear the code first, then remove the authenticator app(s).
  await admin.auth.admin.updateUserById(me.user.id, { app_metadata: { [EMAIL_CODE_METADATA_KEY]: null } })
  const { data: factors, error: listError } = await admin.auth.admin.mfa.listFactors({ userId: me.user.id })
  if (listError) return { ok: false, error: UNAVAILABLE }
  for (const f of factors?.factors ?? []) {
    if (f.factor_type !== "totp") continue
    const { error } = await admin.auth.admin.mfa.deleteFactor({ userId: me.user.id, id: f.id })
    if (error) return { ok: false, error: UNAVAILABLE }
  }
  await me.supabase.auth.refreshSession()

  const state = await getMfaState()
  revalidatePath("/settings")
  const toSetup = input?.then === "setup" || !!state?.required
  return { ok: true, next: toSetup ? "/mfa/setup" : safeRedirectPath(typeof input?.next === "string" ? input.next : null) }
}
