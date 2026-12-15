import { test } from "node:test"
import assert from "node:assert/strict"

import {
  adjustmentsByTrip,
  applyTripAdjustments,
  computePeriodTotals,
  describeTripAdjustment,
  driverLevelAdjustmentTotal,
  parseBonusAmount,
  resolveBonusReason,
  tripAdjustmentTotal,
} from "./bonus.ts"

test("parseBonusAmount accepts positive amounts and rounds to cents", () => {
  assert.deepEqual(parseBonusAmount("15"), { ok: true, amount: 15 })
  assert.deepEqual(parseBonusAmount(" 12.345 "), { ok: true, amount: 12.35 })
  assert.deepEqual(parseBonusAmount(7.5), { ok: true, amount: 7.5 })
})

test("parseBonusAmount rejects empty, zero, negative, non-numeric and huge amounts", () => {
  for (const bad of ["", "  ", "abc", "0", "-5", "0.001", "10000.01", Number.NaN, Infinity]) {
    assert.equal(parseBonusAmount(bad as string | number).ok, false, `expected ${String(bad)} to be rejected`)
  }
  assert.deepEqual(parseBonusAmount("10000"), { ok: true, amount: 10000 })
})

test("resolveBonusReason uses the quick pick, with an optional note", () => {
  assert.deepEqual(resolveBonusReason("Long-distance pickup", ""), { ok: true, reason: "Long-distance pickup" })
  assert.deepEqual(resolveBonusReason("Long-distance pickup", "  28 mi   to pickup "), {
    ok: true,
    reason: "Long-distance pickup: 28 mi to pickup",
  })
})

test("resolveBonusReason needs free text for Other and caps the length", () => {
  assert.equal(resolveBonusReason("Other", "   ").ok, false)
  assert.deepEqual(resolveBonusReason("Other", "Snow day"), { ok: true, reason: "Snow day" })
  assert.equal(resolveBonusReason("Other", "x".repeat(201)).ok, false)
})

const adj = (id: number, trip_id: number | null, amount: number, driver_id = 7) => ({
  id,
  trip_id,
  driver_id,
  amount,
  reason: "r",
})

test("trip and driver-level adjustment sums keep the two apart", () => {
  const list = [adj(1, 10, 15), adj(2, 10, 2.5), adj(3, 11, -4), adj(4, null, 20), adj(5, null, -5)]
  assert.equal(tripAdjustmentTotal(list, 10), 17.5)
  assert.equal(tripAdjustmentTotal(list, 11), -4)
  assert.equal(tripAdjustmentTotal(list, 99), 0)
  assert.equal(driverLevelAdjustmentTotal(list), 15)
  const grouped = adjustmentsByTrip(list)
  assert.deepEqual([...grouped.keys()], [10, 11])
  assert.deepEqual(grouped.get(10)!.map((a) => a.id), [1, 2])
})

test("tripAdjustmentTotal reads string amounts (numeric columns) and avoids float drift", () => {
  const list = [
    { id: 1, trip_id: 3, driver_id: 1, amount: "0.1" },
    { id: 2, trip_id: 3, driver_id: 1, amount: "0.2" },
  ]
  assert.equal(tripAdjustmentTotal(list, 3), 0.3)
})

test("describeTripAdjustment labels bonuses and deductions", () => {
  assert.equal(describeTripAdjustment(15, "Long-distance pickup"), "+₹15.00 bonus · Long-distance pickup")
  assert.equal(describeTripAdjustment(-5, null), "−₹5.00 deduction")
})

test("applyTripAdjustments adds a bonus on top of the run's net, keeping the guarantee uplift", () => {
  // Run: calculated net 40, uplift 3 => adjustment 3, net 43, revenue 60.
  const line = {
    net_amount: 43,
    adjustment_amount: 3,
    snapshot: { guarantee_uplift: 3, trip_revenue: 60, platform_margin: 17 },
  }
  assert.deepEqual(applyTripAdjustments(line, 15, 15), {
    adjustment_amount: 18,
    net_amount: 58,
    platform_margin: 2,
  })
})

test("applyTripAdjustments removing the only bonus returns the run's numbers", () => {
  const line = { net_amount: "58", adjustment_amount: "18", snapshot: { guarantee_uplift: 3, trip_revenue: 60 } }
  assert.deepEqual(applyTripAdjustments(line, 0, -15), { adjustment_amount: 3, net_amount: 43, platform_margin: 17 })
})

test("applyTripAdjustments without a recorded uplift infers it from the previous adjustments", () => {
  // Older line: adjustment 7 = uplift 2 + earlier bonus 5. A new bonus of 10 brings the trip total to 15.
  const line = { net_amount: 47, adjustment_amount: 7, snapshot: null }
  assert.deepEqual(applyTripAdjustments(line, 15, 10), { adjustment_amount: 17, net_amount: 57, platform_margin: null })
})

test("applyTripAdjustments is idempotent: same total, same line", () => {
  const line = { net_amount: 43, adjustment_amount: 3, snapshot: { guarantee_uplift: 3 } }
  const once = applyTripAdjustments(line, 15, 15)
  const again = applyTripAdjustments({ ...line, ...once }, 15, 0)
  assert.equal(again.net_amount, once.net_amount)
  assert.equal(again.adjustment_amount, once.adjustment_amount)
})

test("computePeriodTotals matches the pay run: lines plus driver-level adjustments only", () => {
  const items = [
    { driver_id: 7, gross_amount: 40, adjustment_amount: 15, deduction_amount: 0, net_amount: 55, paid_amount: 0, is_paid: false },
    { driver_id: 7, gross_amount: 30, adjustment_amount: 0, deduction_amount: 0, net_amount: 30, paid_amount: 30, is_paid: true },
    { driver_id: 8, gross_amount: 20.1, adjustment_amount: 0, net_amount: 20.2, paid_amount: 5, is_paid: false },
  ]
  // The trip bonus (15 on trip 10) is already in the first line; only the driver-level 20 is added.
  const totals = computePeriodTotals(items, [adj(1, 10, 15), adj(2, null, 20)])
  assert.deepEqual(totals, {
    tripCount: 3,
    driverCount: 2,
    totalGross: 90.1,
    totalAdjustments: 35,
    totalDeductions: 0,
    totalNet: 125.2,
    totalPaid: 30,
  })
})
