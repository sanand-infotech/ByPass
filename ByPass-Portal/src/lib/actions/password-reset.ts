"use server"

import { headers } from "next/headers"

import { sendPasswordResetCode } from "@/lib/auth/password-reset"
import { guardPublicForm } from "@/lib/security/form-guard"
import { resetEmailSchema } from "@/lib/validations/password-reset"

export type RequestResetCodeResult =
  | { ok: true; email: string }
  | { ok: false; error: string; reason: "invalid" | "no_account" | "rate_limited" | "failed" }

/** Forgot password, step 1: a code is sent only to an active portal (desktop) account. */
export async function requestPasswordResetCode(input: unknown): Promise<RequestResetCodeResult> {
  const parsed = resetEmailSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid email address.", reason: "invalid" }
  }
  const guard = await guardPublicForm({ form: "password_reset", email: parsed.data.email, headers: await headers() })
  if (!guard.ok) return { ok: false, error: guard.message, reason: "rate_limited" }

  const result = await sendPasswordResetCode(parsed.data.email, "portal")
  if (!result.ok && result.reason !== "no_account") await guard.cancel()
  return result.ok ? { ok: true, email: parsed.data.email } : result
}
