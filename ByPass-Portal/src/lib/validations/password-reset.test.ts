import { test } from "node:test"
import assert from "node:assert/strict"

import {
  isMissingFunction,
  isRateLimited,
  resetCodeSchema,
  resetEmailSchema,
  resetNewPasswordSchema,
} from "./password-reset.ts"

test("reset email is trimmed and lower-cased", () => {
  const r = resetEmailSchema.safeParse({ email: "  Admin@Example.TEST " })
  assert.equal(r.success && r.data.email, "admin@example.test")
  assert.equal(resetEmailSchema.safeParse({ email: "not-an-email" }).success, false)
})

test("verification code takes 6 to 10 digits, spaces removed", () => {
  const r = resetCodeSchema.safeParse({ code: "123 456" })
  assert.equal(r.success && r.data.code, "123456")
  assert.equal(resetCodeSchema.safeParse({ code: "1234567890" }).success, true)
  assert.equal(resetCodeSchema.safeParse({ code: "12345" }).success, false)
  assert.equal(resetCodeSchema.safeParse({ code: "12345a" }).success, false)
  assert.equal(resetCodeSchema.safeParse({ code: "" }).success, false)
})

test("new password keeps the 6-30 rule and must match", () => {
  assert.equal(resetNewPasswordSchema.safeParse({ newPassword: "new-pass-1", confirmPassword: "new-pass-1" }).success, true)
  const short = resetNewPasswordSchema.safeParse({ newPassword: "abc", confirmPassword: "abc" })
  assert.equal(short.success, false)
  const long = resetNewPasswordSchema.safeParse({ newPassword: "x".repeat(31), confirmPassword: "x".repeat(31) })
  assert.equal(long.success, false)
  const mismatch = resetNewPasswordSchema.safeParse({ newPassword: "new-pass-1", confirmPassword: "new-pass-2" })
  assert.equal(mismatch.success, false)
  assert.deepEqual(!mismatch.success && mismatch.error.issues[0]?.path, ["confirmPassword"])
})

test("rate limit and missing-function errors are recognised", () => {
  assert.equal(isRateLimited({ status: 429 }), true)
  assert.equal(isRateLimited({ code: "over_email_send_rate_limit" }), true)
  assert.equal(isRateLimited({ message: "For security purposes, you can only request this after 42 seconds." }), true)
  assert.equal(isRateLimited({ status: 400, message: "Token has expired or is invalid" }), false)
  assert.equal(isMissingFunction({ code: "PGRST202" }), true)
  assert.equal(isMissingFunction({ code: "42883" }), true)
  assert.equal(isMissingFunction({ code: "42501", message: "permission denied" }), false)
})
