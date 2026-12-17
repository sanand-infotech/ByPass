import assert from "node:assert/strict"
import { test } from "node:test"

import { claimsAal, cleanTotpCode, hasVerifiedTotp, mfaGate, tokenAal, verifiedTotpIds } from "./mfa.ts"

test("a verified authenticator needs a code until the session is aal2", () => {
  assert.equal(mfaGate({ hasVerifiedFactor: true, aal: "aal1", required: false }), "challenge")
  assert.equal(mfaGate({ hasVerifiedFactor: true, aal: null, required: true }), "challenge")
  assert.equal(mfaGate({ hasVerifiedFactor: true, aal: "aal2", required: true }), "ok")
})

test("owners without an authenticator must set one up; others may skip it", () => {
  assert.equal(mfaGate({ hasVerifiedFactor: false, aal: "aal1", required: true }), "setup")
  assert.equal(mfaGate({ hasVerifiedFactor: false, aal: "aal1", required: false }), "ok")
})

test("only verified authenticator-app factors count", () => {
  assert.equal(hasVerifiedTotp(undefined), false)
  assert.equal(hasVerifiedTotp([{ factor_type: "totp", status: "unverified" }]), false)
  assert.equal(hasVerifiedTotp([{ factor_type: "phone", status: "verified" }]), false)
  assert.equal(hasVerifiedTotp([{ factor_type: "totp", status: "unverified" }, { factor_type: "totp", status: "verified" }]), true)
})

test("reads aal from a token payload and from claims", () => {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  assert.equal(tokenAal(`x.${b64({ aal: "aal2", sub: "a" })}.sig`), "aal2")
  assert.equal(tokenAal(`x.${b64({ aal: "aal1" })}.sig`), "aal1")
  assert.equal(tokenAal("not-a-jwt"), null)
  assert.equal(tokenAal(null), null)
  assert.equal(claimsAal({ aal: "aal2" }), "aal2")
  assert.equal(claimsAal({}), null)
})

test("codes are six digits, spaces ignored", () => {
  assert.equal(cleanTotpCode("123 456"), "123456")
  assert.equal(cleanTotpCode("12345"), null)
  assert.equal(cleanTotpCode("12a456"), null)
})

test("verifiedTotpIds lists only verified authenticator apps", () => {
  assert.deepEqual(
    verifiedTotpIds([
      { id: "a", factor_type: "totp", status: "verified" },
      { id: "b", factor_type: "totp", status: "unverified" },
      { id: "c", factor_type: "phone", status: "verified" },
    ]),
    ["a"]
  )
  assert.deepEqual(verifiedTotpIds(undefined), [])
})
