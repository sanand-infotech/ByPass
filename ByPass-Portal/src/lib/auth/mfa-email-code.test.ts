import assert from "node:assert/strict"
import { test } from "node:test"

import {
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_CODE_TTL_MS,
  canSendEmailCode,
  checkEmailCode,
  emailCodeRecord,
  newEmailCode,
  readEmailCodeRecord,
} from "./mfa-email-code.ts"

const KEY = "test-key"
const UID = "11111111-1111-1111-1111-111111111111"
const T0 = 1_800_000_000_000

test("a new code is 6 digits", () => {
  for (let i = 0; i < 50; i++) assert.match(newEmailCode(), /^\d{6}$/)
})

test("the right code passes; a wrong one counts an attempt", () => {
  const rec = emailCodeRecord(KEY, UID, "123456", T0, null)
  assert.deepEqual(checkEmailCode(KEY, UID, rec, "123 456", T0 + 1000), { ok: true })
  const wrong = checkEmailCode(KEY, UID, rec, "654321", T0 + 1000)
  assert.equal(wrong.ok, false)
  assert.equal(!wrong.ok && wrong.next?.attempts, 1)
})

test("the code is bound to the user and the key", () => {
  const rec = emailCodeRecord(KEY, UID, "123456", T0, null)
  assert.equal(checkEmailCode(KEY, "someone-else", rec, "123456", T0).ok, false)
  assert.equal(checkEmailCode("other-key", UID, rec, "123456", T0).ok, false)
})

test("expired or over-tried codes fail even when right", () => {
  const rec = emailCodeRecord(KEY, UID, "123456", T0, null)
  assert.equal(checkEmailCode(KEY, UID, rec, "123456", T0 + EMAIL_CODE_TTL_MS + 1).ok, false)
  assert.equal(checkEmailCode(KEY, UID, { ...rec, attempts: EMAIL_CODE_MAX_ATTEMPTS }, "123456", T0).ok, false)
})

test("sending is limited to one a minute and five an hour", () => {
  const rec = emailCodeRecord(KEY, UID, "123456", T0, null)
  assert.equal(canSendEmailCode(null, T0).ok, true)
  assert.equal(canSendEmailCode(rec, T0 + 30_000).ok, false)
  assert.equal(canSendEmailCode(rec, T0 + 61_000).ok, true)
  const busy = { ...rec, sends: [T0, T0 + 1, T0 + 2, T0 + 3, T0 + 4] }
  assert.equal(canSendEmailCode(busy, T0 + 120_000).ok, false)
  assert.equal(canSendEmailCode(busy, T0 + 61 * 60 * 1000).ok, true)
})

test("readEmailCodeRecord ignores junk", () => {
  assert.equal(readEmailCodeRecord(null), null)
  assert.equal(readEmailCodeRecord({ mfa_email_code: "x" }), null)
  const rec = emailCodeRecord(KEY, UID, "123456", T0, null)
  assert.deepEqual(readEmailCodeRecord({ mfa_email_code: rec }), rec)
})
