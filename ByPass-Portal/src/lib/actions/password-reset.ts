"use server"

import { headers } from "next/headers"

import { sendTemporaryPassword } from "@/lib/auth/password-reset"
import { guardPublicForm } from "@/lib/security/form-guard"
import { resetEmailSchema } from "@/lib/validations/password-reset"

export type RequestTemporaryPasswordResult =
  | { ok: true; email: string }
  | { ok: false; error: string; reason: "invalid" | "no_account" | "rate_limited" | "failed" }

/**
 * Forgot password: emails a temporary password, only to an active portal (desktop) account.
 * Signing in with it sends the person to /set-password to choose their own.
 */
export async function requestTemporaryPassword(input: unknown): Promise<RequestTemporaryPasswordResult> {
  const parsed = resetEmailSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid email address.", reason: "invalid" }
  }
  const guard = await guardPublicForm({ form: "password_reset", email: parsed.data.email, headers: await headers() })
  if (!guard.ok) return { ok: false, error: guard.message, reason: "rate_limited" }

  const result = await sendTemporaryPassword(parsed.data.email)
  if (!result.ok && result.reason !== "no_account") await guard.cancel()
  return result.ok ? { ok: true, email: parsed.data.email } : result
}
