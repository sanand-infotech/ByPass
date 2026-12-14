import assert from "node:assert/strict"
import { test } from "node:test"

import { checkNewPassword, mustChangePassword } from "./password-policy.ts"

test("accepts a reasonable password", () => {
  assert.deepEqual(checkNewPassword("Captain2026"), { ok: true })
})

test("rejects short, letter-only, digit-only and padded passwords", () => {
  assert.equal(checkNewPassword("abc12").ok, false)
  assert.equal(checkNewPassword("abcdefghij").ok, false)
  assert.equal(checkNewPassword("1234567890").ok, false)
  assert.equal(checkNewPassword(" Captain2026").ok, false)
  assert.equal(checkNewPassword("").ok, false)
})

test("rejects passwords over 72 bytes", () => {
  assert.equal(checkNewPassword("a1" + "x".repeat(71)).ok, false)
  assert.equal(checkNewPassword("a1" + "x".repeat(70)).ok, true)
})

test("rejects reusing the temporary password", () => {
  const r = checkNewPassword("Temp12345", "Temp12345")
  assert.equal(r.ok, false)
})

test("reads the must-change flag strictly", () => {
  assert.equal(mustChangePassword({ must_change_password: true }), true)
  assert.equal(mustChangePassword({ must_change_password: "true" }), false)
  assert.equal(mustChangePassword({}), false)
  assert.equal(mustChangePassword(null), false)
})
