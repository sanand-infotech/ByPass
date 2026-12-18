import { test } from "node:test"
import assert from "node:assert/strict"
import {
  approvalBlocker,
  documentReviewSchema,
  fareRuleSchema,
  parseAccountFilters,
  parseVerification,
  rejectPilotSchema,
  restoredRoleStatus,
} from "./mobility-rules.ts"

test("the pilot list defaults to the review queue", () => {
  assert.equal(parseVerification(null), "submitted")
  assert.equal(parseVerification("nonsense"), "submitted")
  assert.equal(parseVerification("approved"), "approved")
  assert.equal(parseVerification("all"), null)
})

test("account search text can't break out of the filter", () => {
  const f = parseAccountFilters(new URLSearchParams("role=pilot&status=x&q=asha),id.eq.1(@x.in"))
  assert.equal(f.role, "pilot")
  assert.equal(f.status, undefined)
  assert.equal(f.q, "ashaid.eq.1@x.in")
  assert.equal(parseAccountFilters(new URLSearchParams("q=%2B91 98765")).q, "+91 98765")
})

test("rejections need a reason; a rejected document needs a note", () => {
  assert.equal(rejectPilotSchema.safeParse({ reason: " " }).success, false)
  assert.ok(documentReviewSchema.safeParse({ status: "approved" }).success)
  assert.equal(documentReviewSchema.safeParse({ status: "rejected" }).success, false)
  assert.ok(documentReviewSchema.safeParse({ status: "rejected", note: "Photo is blurred" }).success)
})

test("a restored pilot is active only once approved", () => {
  assert.equal(restoredRoleStatus("pilot", "approved"), "active")
  assert.equal(restoredRoleStatus("pilot", "submitted"), "pending")
  assert.equal(restoredRoleStatus("passenger", null), "active")
})

test("an application with a missing or rejected document can't be approved", () => {
  const docs = [
    { kind: "driving_licence", vehicleId: null, status: "pending" },
    { kind: "photo", vehicleId: null, status: "pending" },
    { kind: "vehicle_rc", vehicleId: 3, status: "rejected" },
    { kind: "insurance", vehicleId: 3, status: "approved" },
  ] as const
  assert.match(approvalBlocker([...docs], 3, true) ?? "", /Vehicle RC/)
  const fixed = docs.map((d) => (d.kind === "vehicle_rc" ? { ...d, status: "pending" as const } : d))
  assert.equal(approvalBlocker(fixed, 3, true), null)
  assert.match(approvalBlocker(fixed, null, true) ?? "", /vehicle details/)
})

test("fare rules: whole paise, service-specific fields", () => {
  const base = {
    cityId: 1, vehicleType: "auto", service: "ride", basePaise: 3000, perKmPaise: 1500, perMinPaise: 100,
    minimumPaise: 4000, freeWaitMin: 3, waitPerMinPaise: 100, commissionPct: 10,
  }
  const ok = fareRuleSchema.safeParse(base)
  assert.ok(ok.success)
  assert.equal(ok.data.parcelMaxKg, null)
  assert.equal(fareRuleSchema.safeParse({ ...base, basePaise: 30.5 }).success, false)
  assert.equal(fareRuleSchema.safeParse({ ...base, commissionPct: 120 }).success, false)
  const parcel = fareRuleSchema.safeParse({ ...base, service: "parcel" })
  assert.equal(parcel.error?.issues[0].message, "Parcels need a maximum weight.")
  assert.ok(fareRuleSchema.safeParse({ ...base, service: "parcel", parcelMaxKg: 20 }).success)
  assert.equal(fareRuleSchema.safeParse({ ...base, service: "shared", vehicleType: "bike", sharedMaxPerKmPaise: 900 }).success, false)
})
