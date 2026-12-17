import assert from "node:assert/strict"
import { test } from "node:test"

import { mustChangePassword } from "./password-policy.ts"
import {
  TEMP_PASSWORD_RESEND_SECONDS,
  TEMP_PASSWORD_SENT_AT_KEY,
  secondsUntilResend,
  temporaryPasswordMetadata,
} from "./temporary-password-reset-policy.ts"

const NOW = Date.parse("2026-12-17T12:00:00.000Z")

test("no previous temporary password: can send now", () => {
  assert.equal(secondsUntilResend(undefined, NOW), 0)
  assert.equal(secondsUntilResend({}, NOW), 0)
  assert.equal(secondsUntilResend({ [TEMP_PASSWORD_SENT_AT_KEY]: "not a date" }, NOW), 0)
})

test("a temporary password sent moments ago blocks another for the rest of the minute", () => {
  const sent = { [TEMP_PASSWORD_SENT_AT_KEY]: new Date(NOW - 20_000).toISOString() }
  assert.equal(secondsUntilResend(sent, NOW), TEMP_PASSWORD_RESEND_SECONDS - 20)
  const old = { [TEMP_PASSWORD_SENT_AT_KEY]: new Date(NOW - 61_000).toISOString() }
  assert.equal(secondsUntilResend(old, NOW), 0)
  const future = { [TEMP_PASSWORD_SENT_AT_KEY]: new Date(NOW + 5_000).toISOString() }
  assert.equal(secondsUntilResend(future, NOW), TEMP_PASSWORD_RESEND_SECONDS)
})

test("saved metadata forces a new password and keeps other keys", () => {
  const meta = temporaryPasswordMetadata({ provider: "email", providers: ["email"] }, NOW)
  assert.equal(mustChangePassword(meta), true)
  assert.equal(meta.provider, "email")
  assert.deepEqual(meta.providers, ["email"])
  assert.equal(meta[TEMP_PASSWORD_SENT_AT_KEY], "2026-12-17T12:00:00.000Z")
  assert.equal(secondsUntilResend(meta, NOW), TEMP_PASSWORD_RESEND_SECONDS)
})
