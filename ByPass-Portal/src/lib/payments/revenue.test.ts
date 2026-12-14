import { test } from "node:test"
import assert from "node:assert/strict"

import { billableMiles, resolveRevenueRates, tripRevenue } from "./revenue.ts"
import { calculateTripPayment, type PaymentTripInput } from "./calculator.ts"
import type { PaymentProfile } from "../data/payments.ts"

const leg = (customer: number, planned: number, covered: number) => ({
  customerMiles: customer,
  plannedMiles: planned,
  distanceCoveredMiles: covered,
  scheduledPickup: null,
  actualPickup: null,
  actualDrop: null,
  waitMinutes: null,
  deadheadMinutes: 0,
})

function trip(over: Partial<PaymentTripInput> = {}): PaymentTripInput {
  return {
    tripId: 1,
    driverId: 7,
    vehicleId: null,
    tripDate: new Date("2026-12-15T00:00:00"), // a Tuesday
    tripDateStr: "2026-12-15",
    tripType: "one",
    spaceType: "amb",
    wheelChair: false,
    extraPassengers: 0,
    cancelled: false,
    isHoliday: false,
    outbound: leg(0, 10, 11),
    inbound: null,
    ...over,
  }
}

function profile(over: Partial<PaymentProfile> = {}): PaymentProfile {
  return {
    id: 3, created_at: "", updated_at: "", org_id: 1, name: "Drivers", scope: "default",
    driver_id: null, vehicle_id: null, priority: 100, is_active: true, effective_from: null, effective_to: null,
    currency: "USD", distance_unit: "mile", distance_source: "miles_covered", base_fare: 5, included_distance: 0,
    per_unit_rate: 1.5, per_minute_rate: 0, minimum_fare: 0, max_billable_distance: null, max_billable_minutes: null,
    delay_threshold_minutes: 0, delay_rate: 0, free_wait_minutes: 0, wait_time_rate: 0, deadhead_rate: 0,
    night_multiplier: 1, night_start: "21:00", night_end: "06:00", weekend_multiplier: 1, holiday_multiplier: 1,
    round_trip_multiplier: 1, accessible_surcharge: 0, stretcher_surcharge: 0, stretcher_replaces_accessible: true,
    extra_passenger_surcharge: 0, pay_cancelled_trips: false, cancellation_fee: 0, auto_generate: false,
    daily_guarantee: 0, guarantee_basis: "per_calendar_day", guarantee_shift_gap_minutes: 480, round_mode: "nearest",
    round_increment: 0.01, extra_params: {}, notes: null, created_by: null, updated_by: null,
    ...over,
  } as PaymentProfile
}

test("billable miles: customer miles, else planned, else covered, per leg", () => {
  assert.equal(billableMiles([leg(8, 10, 11), leg(0, 9, 12), leg(0, 0, 4)]), 8 + 9 + 4)
})

test("rate card: the trip's own, then the funding source, then the org default; zeroes mean unset", () => {
  const src = { baseRate: 10, perMileRate: 2 }
  const org = { baseRate: 5, perMileRate: 1 }
  assert.deepEqual(resolveRevenueRates({ fixedCharges: "20", chargesPerMile: "0" }, src, org), { rates: { fixed: 20, perMile: 0 }, basis: "trip" })
  assert.deepEqual(resolveRevenueRates({ fixedCharges: 0, chargesPerMile: 0 }, src, org).basis, "funding_source")
  assert.deepEqual(resolveRevenueRates({}, { baseRate: null, perMileRate: null }, org).basis, "org_default")
  assert.equal(resolveRevenueRates({}, null, null).basis, "none")
})

test("trip revenue = fixed + per mile x billable miles; cancelled earns nothing", () => {
  const r = resolveRevenueRates({}, { baseRate: 10, perMileRate: 2 }, null)
  assert.equal(tripRevenue([leg(0, 10, 11)], r).amount, 30)
  assert.equal(tripRevenue([leg(0, 10, 11)], r, true).amount, 0)
})

test("per-distance pay is unchanged, and margin = revenue − pay", () => {
  const revenue = tripRevenue([leg(0, 10, 11)], resolveRevenueRates({}, { baseRate: 10, perMileRate: 2 }, null))
  const calc = calculateTripPayment(trip(), profile(), revenue)
  // $5 base + 11 covered miles x $1.50
  assert.equal(calc.netAmount, 21.5)
  assert.equal(calc.payModel, "per_distance")
  assert.equal(calc.tripRevenue, 30)
  assert.equal(calc.platformMargin, 8.5)
  // Without revenue, nothing about pay changes.
  const plain = calculateTripPayment(trip(), profile())
  assert.equal(plain.netAmount, 21.5)
  assert.equal(plain.platformMargin, null)
})

test("revenue share pays the percent of revenue; no revenue skips the trip", () => {
  const p = profile({ pay_model: "revenue_share", revenue_share_percent: 60 })
  const revenue = tripRevenue([leg(0, 10, 11)], resolveRevenueRates({}, { baseRate: 10, perMileRate: 2 }, null))
  const calc = calculateTripPayment(trip(), p, revenue)
  assert.equal(calc.payModel, "revenue_share")
  assert.equal(calc.netAmount, 18)
  assert.equal(calc.platformMargin, 12)
  assert.equal(calc.snapshot.revenue_share_percent, 60)

  const none = calculateTripPayment(trip(), p, tripRevenue([leg(0, 10, 11)], resolveRevenueRates({}, null, null)))
  assert.equal(none.skipped, true)
  assert.match(none.skipReason ?? "", /No trip revenue/)
})

test("revenue share respects the minimum fare and km reporting", () => {
  const p = profile({ pay_model: "revenue_share", revenue_share_percent: 10, minimum_fare: 5, distance_unit: "km" })
  const revenue = tripRevenue([leg(0, 10, 0)], resolveRevenueRates({ fixedCharges: 20 }, null, null))
  const calc = calculateTripPayment(trip(), p, revenue)
  assert.equal(calc.netAmount, 5)
  assert.equal(calc.minimumFareApplied, true)
  assert.ok(Math.abs(calc.distanceBilled - 16.0934) < 1e-3)
})
