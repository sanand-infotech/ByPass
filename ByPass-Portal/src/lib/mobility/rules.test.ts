import { test } from "node:test"
import assert from "node:assert/strict"
import {
  addRoleSchema,
  describeMobilityError,
  normalizeIndianMobile,
  onboardingSchema,
  profileSchema,
} from "./rules.ts"

test("Indian mobile numbers are normalised to +91", () => {
  assert.equal(normalizeIndianMobile("98765 43210"), "+919876543210")
  assert.equal(normalizeIndianMobile("098765-43210"), "+919876543210")
  assert.equal(normalizeIndianMobile("+91 98765 43210"), "+919876543210")
  assert.equal(normalizeIndianMobile("919876543210"), "+919876543210")
})

test("numbers that aren't Indian mobiles are refused", () => {
  assert.equal(normalizeIndianMobile("5876543210"), null) // must start 6-9
  assert.equal(normalizeIndianMobile("987654321"), null) // 9 digits
  assert.equal(normalizeIndianMobile("+1 415 555 0100"), null)
})

test("onboarding needs a name, a mobile and at least one role", () => {
  const ok = onboardingSchema.safeParse({ name: " Ria ", mobile: "9876543210", roles: ["passenger", "pilot"] })
  assert.ok(ok.success)
  assert.equal(ok.data.name, "Ria")
  assert.equal(ok.data.mobile, "+919876543210")

  assert.equal(onboardingSchema.safeParse({ name: "Ria", mobile: "9876543210", roles: [] }).success, false)
  assert.equal(onboardingSchema.safeParse({ name: "Ria", mobile: "123", roles: ["passenger"] }).success, false)
  assert.equal(onboardingSchema.safeParse({ name: "", mobile: "9876543210", roles: ["passenger"] }).success, false)
  assert.equal(
    onboardingSchema.safeParse({ name: "Ria", mobile: "9876543210", roles: ["pilot", "pilot"] }).success,
    false
  )
  assert.equal(
    onboardingSchema.safeParse({ name: "Ria", mobile: "9876543210", roles: ["organization"] }).success,
    false,
    "organization can't be self-assigned"
  )
})

test("add role accepts only pilot and passenger", () => {
  assert.ok(addRoleSchema.safeParse({ role: "pilot" }).success)
  assert.equal(addRoleSchema.safeParse({ role: "super_admin" }).success, false)
})

test("a profile edit must change something", () => {
  assert.equal(profileSchema.safeParse({}).success, false)
  assert.ok(profileSchema.safeParse({ emergencyPhone: "98765 43210" }).success)
})

test("database function errors map to API errors", () => {
  assert.deepEqual(describeMobilityError({ code: "P0001", message: "already_onboarded" }), {
    status: 409,
    code: "already_onboarded",
    message: "Your account is already set up.",
  })
  assert.equal(describeMobilityError({ code: "P0001", message: "pilot_not_approved" })?.status, 403)
  assert.equal(describeMobilityError({ code: "23514", message: "check" })?.code, "invalid_input")
  assert.equal(describeMobilityError({ code: "42501", message: "permission denied" })?.status, 403)
  assert.equal(describeMobilityError({ code: "P0001", message: "something unknown" }), null)
  assert.equal(describeMobilityError(null), null)
})
