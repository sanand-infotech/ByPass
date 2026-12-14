import assert from "node:assert/strict"
import { test } from "node:test"

import { checkNewPassword } from "./password-policy.ts"
import { temporaryPassword } from "./temporary-password.ts"

test("temporary passwords are 12 chars, unambiguous, and meet the policy", () => {
  const seen = new Set<string>()
  for (let i = 0; i < 500; i++) {
    const p = temporaryPassword()
    assert.equal(p.length, 12)
    assert.doesNotMatch(p, /[0O1lI]/)
    assert.equal(checkNewPassword(p).ok, true, p)
    seen.add(p)
  }
  assert.equal(seen.size, 500)
})
