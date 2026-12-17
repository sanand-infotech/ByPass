import assert from "node:assert/strict"
import { test } from "node:test"

import { cleanTotpCode, mfaRoute, verifiedTotpIds } from "./mfa.ts"

test("cleanTotpCode keeps 6 digits and drops spaces", () => {
  assert.equal(cleanTotpCode(" 123 456 "), "123456")
  assert.equal(cleanTotpCode("12345"), null)
  assert.equal(cleanTotpCode("12345a"), null)
  assert.equal(cleanTotpCode("1234567"), null)
})

test("mfaRoute follows the portal's answer", () => {
  assert.equal(mfaRoute({ ok: true }), "/")
  assert.equal(mfaRoute({ ok: false, status: 401, code: "mfa_required" }), "/mfa")
  assert.equal(mfaRoute({ ok: false, status: 403, code: "mfa_setup_required" }), "/mfa/setup")
  assert.equal(mfaRoute({ ok: false, status: 401, code: "invalid_supabase_token" }), "/login")
  assert.equal(mfaRoute({ ok: false, status: 403, code: "not_platform_admin" }), "/")
})

test("verifiedTotpIds lists only verified authenticator apps", () => {
  assert.deepEqual(
    verifiedTotpIds([
      { id: "a", factor_type: "totp", status: "verified" },
      { id: "b", factor_type: "totp", status: "unverified" },
    ]),
    ["a"]
  )
  assert.deepEqual(verifiedTotpIds(null), [])
})
