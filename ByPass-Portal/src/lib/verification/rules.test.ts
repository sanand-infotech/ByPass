import assert from "node:assert/strict"
import { test } from "node:test"

import { allowedDecisions, noteRequired, statusForDecision } from "./rules.ts"

test("submitted items can be verified or rejected", () => {
  assert.deepEqual(allowedDecisions("submitted"), ["verified", "rejected"])
})
test("a change request is approved or denied", () => {
  assert.deepEqual(allowedDecisions("change_requested"), ["change_approved", "change_denied"])
})
test("verified, rejected and change_approved offer no office action", () => {
  for (const s of ["verified", "rejected", "change_approved"] as const) {
    assert.deepEqual(allowedDecisions(s), [], s)
  }
})
test("denying a change re-locks the item as verified", () => {
  assert.equal(statusForDecision("change_denied"), "verified")
  assert.equal(statusForDecision("rejected"), "rejected")
})
test("rejections and denials need a note", () => {
  assert.equal(noteRequired("rejected"), true)
  assert.equal(noteRequired("change_denied"), true)
  assert.equal(noteRequired("verified"), false)
})
