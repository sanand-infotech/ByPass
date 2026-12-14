import { test } from "node:test"
import assert from "node:assert/strict"

import { describeSmtpError, smtpConnection, smtpFailureHint } from "./smtp-config.ts"

function smtpErr(props: Record<string, unknown>, message = "failed") {
  return Object.assign(new Error(message), props)
}

test("587 and default use STARTTLS, 465 uses implicit TLS", () => {
  assert.deepEqual(smtpConnection({}), { port: 587, secure: false })
  assert.deepEqual(smtpConnection({ SMTP_PORT: "587" }), { port: 587, secure: false })
  assert.deepEqual(smtpConnection({ SMTP_PORT: " 465 " }), { port: 465, secure: true })
  assert.deepEqual(smtpConnection({ SMTP_PORT: "abc" }), { port: 587, secure: false })
})

test("SMTP_SECURE overrides the port guess", () => {
  assert.equal(smtpConnection({ SMTP_PORT: "2465", SMTP_SECURE: "true" }).secure, true)
  assert.equal(smtpConnection({ SMTP_PORT: "465", SMTP_SECURE: "false" }).secure, false)
})

test("describes auth failures with code and reply, masking addresses", () => {
  const s = describeSmtpError(
    smtpErr({
      code: "EAUTH",
      command: "AUTH PLAIN",
      responseCode: 535,
      response: "535-5.7.8 Username and Password not accepted for someone@example.com",
    })
  )
  assert.match(s, /code=EAUTH/)
  assert.match(s, /reply=535/)
  assert.match(s, /<email>/)
  assert.doesNotMatch(s, /someone@example\.com/)
})

test("falls back to the message and handles non-errors", () => {
  assert.equal(describeSmtpError(smtpErr({ code: "ETIMEDOUT" }, "Greeting never received")),
    "code=ETIMEDOUT Greeting never received")
  assert.equal(describeSmtpError("x"), "unknown error")
  assert.ok(describeSmtpError(smtpErr({}, "y".repeat(500))).length <= 202)
})

test("hints point at the likely setting", () => {
  assert.match(smtpFailureHint(smtpErr({ code: "EAUTH" })), /sign-in/)
  assert.match(smtpFailureHint(smtpErr({ code: "ETIMEDOUT" })), /host and port/)
  assert.match(smtpFailureHint(smtpErr({ responseCode: 553 })), /sender or recipient/)
  assert.match(smtpFailureHint(new Error("?")), /didn't accept/)
})
