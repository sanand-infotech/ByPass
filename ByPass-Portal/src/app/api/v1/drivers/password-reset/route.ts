import type { NextRequest } from "next/server"

import { verifyRestApiKey } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"
import { sendPasswordResetCode } from "@/lib/auth/password-reset"
import { guardPublicForm } from "@/lib/security/form-guard"
import { resetEmailSchema } from "@/lib/validations/password-reset"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * POST /api/v1/drivers/password-reset
 *
 * Forgot password in the driver app, step 1. Needs the API key only: the driver is not signed in.
 * Sends a verification code (Supabase recovery OTP) only when the email belongs to an active driver.
 * The app then verifies the code and sets the new password with Supabase Auth.
 */
export async function POST(req: NextRequest) {
  const keyError = verifyRestApiKey(req)
  if (keyError) return keyError

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const parsed = resetEmailSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Enter a valid email address.", 400, "invalid_payload")
  }

  // Caps repeated codes per email and per IP, so this endpoint can't be used to flood an inbox.
  const guard = await guardPublicForm({ form: "password_reset", email: parsed.data.email, headers: req.headers })
  if (!guard.ok) return apiDbError(guard, 429, "rate_limited")

  const result = await sendPasswordResetCode(parsed.data.email, "driver")
  if (!result.ok) {
    if (result.reason !== "no_account") await guard.cancel()
    const status = result.reason === "no_account" ? 404 : result.reason === "rate_limited" ? 429 : 502
    return apiError(result.error, status, result.reason)
  }
  return apiOk({ sent: true })
}
