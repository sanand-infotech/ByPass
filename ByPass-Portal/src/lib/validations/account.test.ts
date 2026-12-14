import { test } from "node:test"
import assert from "node:assert/strict"

import { changePasswordSchema, profileSchema, toAddressJson } from "./account.ts"

const ok = { name: "Avery Admin", mobile: "+1 (555) 000-0001", street: "", city: "", state: "", zipcode: "" }

test("profileSchema accepts a normal profile and trims", () => {
  const v = profileSchema.parse({ ...ok, name: "  Avery  " })
  assert.equal(v.name, "Avery")
})

test("profileSchema rejects a too-short name and a bad phone", () => {
  assert.equal(profileSchema.safeParse({ ...ok, name: "A" }).success, false)
  assert.equal(profileSchema.safeParse({ ...ok, mobile: "call me" }).success, false)
  assert.equal(profileSchema.safeParse({ ...ok, mobile: "" }).success, true)
})

test("toAddressJson: blank address becomes null", () => {
  assert.equal(toAddressJson(ok), null)
  assert.deepEqual(toAddressJson({ street: "1 Main", city: "", state: "", zipcode: "" }), {
    street: "1 Main",
    city: "",
    state: "",
    zipcode: "",
  })
})

test("changing a password needs the current one, a 6-30 character new one and a matching confirmation", () => {
  const ok = changePasswordSchema.safeParse({ currentPassword: "old-pass", newPassword: "new-pass-1", confirmPassword: "new-pass-1" })
  assert.equal(ok.success, true)

  const missingCurrent = changePasswordSchema.safeParse({ currentPassword: "", newPassword: "new-pass-1", confirmPassword: "new-pass-1" })
  assert.equal(missingCurrent.error?.issues[0]?.path[0], "currentPassword")

  const short = changePasswordSchema.safeParse({ currentPassword: "old-pass", newPassword: "abc", confirmPassword: "abc" })
  assert.equal(short.error?.issues[0]?.path[0], "newPassword")

  const long = changePasswordSchema.safeParse({ currentPassword: "old-pass", newPassword: "x".repeat(31), confirmPassword: "x".repeat(31) })
  assert.equal(long.error?.issues[0]?.path[0], "newPassword")

  const mismatch = changePasswordSchema.safeParse({ currentPassword: "old-pass", newPassword: "new-pass-1", confirmPassword: "new-pass-2" })
  assert.equal(mismatch.error?.issues[0]?.path[0], "confirmPassword")

  const same = changePasswordSchema.safeParse({ currentPassword: "same-pass", newPassword: "same-pass", confirmPassword: "same-pass" })
  assert.equal(same.error?.issues[0]?.path[0], "newPassword")
})
