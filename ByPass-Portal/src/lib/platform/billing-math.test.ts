import assert from "node:assert/strict"
import { test } from "node:test"

import { addDays, computeInvoiceAmounts, invoiceNumber, monthPeriod, previousMonth } from "./billing-math.ts"

test("monthly fee plus trips past the included ones, plus GST", () => {
  const a = computeInvoiceAmounts({ monthlyFee: 5000, perTripFee: 12.5, includedTrips: 100, taxPercent: 18 }, 340)
  assert.equal(a.billableTrips, 240)
  assert.equal(a.tripAmount, 3000)
  assert.equal(a.subtotal, 8000)
  assert.equal(a.taxAmount, 1440)
  assert.equal(a.total, 9440)
})

test("fewer trips than included charges only the monthly fee", () => {
  const a = computeInvoiceAmounts({ monthlyFee: 999, perTripFee: 10, includedTrips: 50, taxPercent: 0 }, 12)
  assert.equal(a.billableTrips, 0)
  assert.equal(a.total, 999)
})

test("rounds to paise and ignores negative input", () => {
  const a = computeInvoiceAmounts({ monthlyFee: -5, perTripFee: 3.333, includedTrips: -1, taxPercent: 18 }, 3)
  assert.equal(a.monthlyFee, 0)
  assert.equal(a.perTripFee, 3.33)
  assert.equal(a.tripAmount, 9.99)
  assert.equal(a.taxAmount, 1.8)
  assert.equal(a.total, 11.79)
})

test("month periods", () => {
  assert.deepEqual(monthPeriod("2026-02"), { start: "2026-02-01", end: "2026-02-28" })
  assert.deepEqual(monthPeriod("2028-02"), { start: "2028-02-01", end: "2028-02-29" })
  assert.deepEqual(monthPeriod("2026-12"), { start: "2026-12-01", end: "2026-12-31" })
  assert.equal(monthPeriod("2026-13"), null)
  assert.equal(monthPeriod("2026-1"), null)
  assert.equal(monthPeriod(null), null)
})

test("previous month and due dates", () => {
  assert.equal(previousMonth("2026-12-14"), "2026-11")
  assert.equal(previousMonth("2027-01-03"), "2026-12")
  assert.equal(addDays("2026-12-31", 15), "2027-01-15")
})

test("invoice numbers", () => {
  assert.equal(invoiceNumber(7, "2026-12", 1), "BP-INV-202612-0007")
  assert.equal(invoiceNumber(12345, "2026-01", 2), "BP-INV-202601-12345-2")
})
