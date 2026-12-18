import { test } from "node:test"
import assert from "node:assert/strict"

import { ADMIN_NEXT, adminPaymentSchema, collectSchema, earningsRange, historySchema, receiptNumber, SAMPLE_UPI_ID, upiUri } from "./payments.ts"

test("UPI link: amount in rupees, INR, names encoded, no '+' for spaces", () => {
  const u = upiUri({ payeeVpa: SAMPLE_UPI_ID, payeeName: "Vikram Joshi", amountPaise: 14200, note: "ByPass trip 37" })
  assert.equal(u, "upi://pay?pa=sample-only%40example&pn=Vikram%20Joshi&am=142.00&cu=INR&tn=ByPass%20trip%2037")
  assert.ok(upiUri({ payeeVpa: "a@b", payeeName: "A", amountPaise: 5, note: "x" }).includes("am=0.05"))
})

test("the sample UPI address can't receive money (reserved example domain)", () => {
  assert.match(SAMPLE_UPI_ID, /@example$/)
})

test("receipt numbers", () => {
  assert.equal(receiptNumber(42), "BP-000042")
  assert.equal(receiptNumber(1234567), "BP-1234567")
})

test("collect needs cash or UPI; history defaults", () => {
  assert.equal(collectSchema.safeParse({ method: "upi_qr" }).success, true)
  assert.equal(collectSchema.safeParse({ method: "card" }).success, false)
  assert.deepEqual(historySchema.parse({}), { as: "payer", limit: 30 })
  assert.equal(historySchema.safeParse({ limit: "99" }).success, false)
})

test("earnings periods are India days, Monday weeks and calendar months", () => {
  // 18 Dec 2026, 23:30 UTC = Sat 19 Dec, 05:00 in India.
  const now = new Date("2026-12-18T23:30:00Z")
  const day = earningsRange("today", now)
  assert.equal(day.from.toISOString(), "2026-12-18T18:30:00.000Z") // 19 Dec 00:00 IST
  assert.equal(day.to.toISOString(), "2026-12-19T18:30:00.000Z")
  const week = earningsRange("week", now)
  assert.equal(week.from.toISOString(), "2026-12-13T18:30:00.000Z") // Mon 14 Dec 00:00 IST
  assert.equal(week.to.toISOString(), "2026-12-20T18:30:00.000Z")
  const month = earningsRange("month", now)
  assert.equal(month.from.toISOString(), "2026-11-30T18:30:00.000Z") // 1 Dec 00:00 IST
  assert.equal(month.to.toISOString(), "2026-12-31T18:30:00.000Z")
})

test("admin changes follow the payment's life; a reason is required", () => {
  assert.deepEqual(ADMIN_NEXT.due, ["collected", "waived", "disputed"])
  assert.ok(!ADMIN_NEXT.due.includes("refunded")) // nothing was paid yet
  assert.deepEqual(ADMIN_NEXT.refunded, [])
  assert.equal(adminPaymentSchema.safeParse({ status: "refunded", note: "  " }).success, false)
  assert.equal(adminPaymentSchema.safeParse({ status: "due", note: "reset" }).success, false)
  assert.equal(adminPaymentSchema.safeParse({ status: "refunded", note: "Overcharged, route blocked" }).success, true)
})
