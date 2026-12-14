import { test } from "node:test"
import assert from "node:assert/strict"

import {
  asCurrency,
  asDistanceUnit,
  formatDistance,
  formatMoney,
  formatRate,
  milesToUnit,
  perMileRateToUnit,
  rateForInput,
  unitRateToPerMile,
  unitToMiles,
} from "./units.ts"

test("distances convert both ways", () => {
  assert.equal(milesToUnit(10, "mile"), 10)
  assert.ok(Math.abs(milesToUnit(10, "km") - 16.09344) < 1e-9)
  assert.ok(Math.abs(unitToMiles(16.09344, "km") - 10) < 1e-9)
  assert.equal(formatDistance(10, "km"), "16.1 km")
  assert.equal(formatDistance(null, "mile"), "—")
})

test("rates convert inversely to distances and round-trip", () => {
  // $2.00 per mile is $1.2427 per km.
  assert.ok(Math.abs(perMileRateToUnit(2, "km") - 1.242742) < 1e-6)
  assert.ok(Math.abs(unitRateToPerMile(perMileRateToUnit(2.37, "km"), "km") - 2.37) < 1e-9)
  assert.equal(rateForInput(2, "km"), "1.2427")
  assert.equal(rateForInput(2, "mile"), "2")
  // Pay is the same whichever unit you look at it in.
  const miles = 12.5
  const pay = (unit: "mile" | "km") => milesToUnit(miles, unit) * perMileRateToUnit(2, unit)
  assert.ok(Math.abs(pay("km") - pay("mile")) < 1e-9)
})

test("money formats per currency", () => {
  assert.equal(formatMoney(1234.5, "USD"), "$1,234.50")
  assert.equal(formatMoney(1234.5, "GBP"), "£1,234.50")
  assert.equal(formatMoney(1234.5, "INR"), "₹1,234.50")
  assert.match(formatMoney(1234.5, "EUR"), /1\.234,50\s€/)
  assert.equal(formatRate(2, { distanceUnit: "mile", currency: "USD" }), "$2.00 / mi")
})

test("unknown values fall back safely", () => {
  assert.equal(asCurrency("jpy"), "INR")
  assert.equal(asCurrency(" inr "), "INR")
  assert.equal(asDistanceUnit("KM"), "km")
  assert.equal(asDistanceUnit("mile"), "mile")
  assert.equal(asDistanceUnit("km"), "km")
})
