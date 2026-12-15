import { test } from "node:test"
import assert from "node:assert/strict"

import {
  chargeColumns,
  estimatedMilesOf,
  flatPriceOf,
  parseMiles,
  parseMoney,
  readTripMoneyInput,
  sumTripLegs,
  tidyNumberCell,
  withCustomerMiles,
  withoutTripMoney,
} from "./trip-money.ts"

test("parseMoney reads the amounts sheets and forms use", () => {
  assert.equal(parseMoney("30"), 30)
  assert.equal(parseMoney("113.14"), 113.14)
  assert.equal(parseMoney("$1,113.14"), 1113.14)
  assert.equal(parseMoney(" $ 22.81 "), 22.81)
  assert.equal(parseMoney("USD 22.81"), 22.81)
  assert.equal(parseMoney("22.81 USD"), 22.81)
  assert.equal(parseMoney(".5"), 0.5)
  assert.equal(parseMoney("0"), 0)
  assert.equal(parseMoney(113.14000000000001), 113.14)
  assert.equal(parseMoney("28.230000000000004"), 28.23)
})

test("parseMoney refuses blanks, negatives and text", () => {
  for (const v of ["", "   ", "-5", "(5.00)", "abc", "1.2.3", "$", null, undefined, Number.NaN, -1, {}]) {
    assert.equal(parseMoney(v), null, String(v))
  }
})

test("parseMiles reads miles with or without a unit", () => {
  assert.equal(parseMiles("1.53"), 1.53)
  assert.equal(parseMiles("8.4600000000000009"), 8.46)
  assert.equal(parseMiles("1,204.5"), 1204.5)
  assert.equal(parseMiles("12 mi"), 12)
  assert.equal(parseMiles("3 miles"), 3)
  assert.equal(parseMiles("5"), 5)
  assert.equal(parseMiles(""), null)
  assert.equal(parseMiles("-2"), null)
  assert.equal(parseMiles("n/a"), null)
})

test("tidyNumberCell cleans what parses and keeps what doesn't for the preview to flag", () => {
  assert.equal(tidyNumberCell("$1,113.14", parseMoney), "1113.14")
  assert.equal(tidyNumberCell("8.4600000000000009", parseMiles), "8.46")
  assert.equal(tidyNumberCell(" oops ", parseMoney), "oops")
  assert.equal(tidyNumberCell("", parseMoney), "")
})

test("sumTripLegs adds each leg's cost and miles once", () => {
  assert.deepEqual(
    sumTripLegs([
      { tripNumber: "10042A", tripCost: "30", tripMiles: "1.51" },
      { tripNumber: "10042B", tripCost: "30", tripMiles: "1.53" },
    ]),
    { cost: 60, miles: 3.04 }
  )
  assert.deepEqual(
    sumTripLegs([
      { tripNumber: "77A", tripCost: "99.63", tripMiles: "42.57" },
      { tripNumber: "77B", tripCost: "89.25", tripMiles: "42.36" },
      { tripNumber: "77c", tripCost: "$10", tripMiles: "" },
    ]),
    { cost: 198.88, miles: 84.93 }
  )
})

test("sumTripLegs counts a repeated row once and leaves missing values null", () => {
  assert.deepEqual(
    sumTripLegs([
      { tripNumber: "5A", tripCost: "22", tripMiles: "4" },
      { tripNumber: "5a ", tripCost: "22", tripMiles: "4" },
    ]),
    { cost: 22, miles: 4 }
  )
  assert.deepEqual(sumTripLegs([{ tripNumber: "9T", tripMiles: "5" }, { tripNumber: "9R", tripMiles: "7" }]), { cost: null, miles: 12 })
  assert.deepEqual(sumTripLegs([{ tripNumber: "9", tripCost: "", tripMiles: "" }]), { cost: null, miles: null })
  assert.deepEqual(sumTripLegs([{ tripNumber: "9A", tripCost: "30" }, { tripNumber: "9B", tripCost: "abc" }]), { cost: 30, miles: null })
})

test("withCustomerMiles writes the trip's miles on both legs of a round trip and keeps GPS miles", () => {
  const existing = {
    pickup: { miles: 4.2, miles_covered: 4.6, customer_miles: "0" },
    return: { miles: 4.1, miles_covered: 3.9, customer_miles: "0" },
    note: "kept",
  }
  assert.deepEqual(withCustomerMiles(existing, 8.5, true), {
    pickup: { miles: 4.2, miles_covered: 4.6, customer_miles: 8.5 },
    return: { miles: 4.1, miles_covered: 3.9, customer_miles: 8.5 },
    note: "kept",
  })
})

test("withCustomerMiles zeroes the return leg of a one-way trip and builds legs when there is no JSON", () => {
  assert.deepEqual(withCustomerMiles(null, 12, false), {
    pickup: { miles: 0, miles_covered: 0, customer_miles: 12 },
    return: { miles: 0, miles_covered: 0, customer_miles: 0 },
  })
  assert.deepEqual(withCustomerMiles({ pickup: { miles_covered: 2 } }, null, true), {
    pickup: { miles: 0, miles_covered: 2, customer_miles: 0 },
    return: { miles: 0, miles_covered: 0, customer_miles: 0 },
  })
})

test("estimatedMilesOf reads the larger leg, not the sum", () => {
  assert.equal(estimatedMilesOf(withCustomerMiles(null, 8.5, true)), 8.5)
  assert.equal(estimatedMilesOf({ pickup: { customer_miles: "3" }, return: { customer_miles: "0" } }), 3)
  assert.equal(estimatedMilesOf({ pickup: { customer_miles: "0" } }), null)
  assert.equal(estimatedMilesOf(null), null)
})

test("flatPriceOf is the trip's own flat price only", () => {
  assert.equal(flatPriceOf("113.14", "0"), 113.14)
  assert.equal(flatPriceOf("30", null), 30)
  assert.equal(flatPriceOf("0", "0"), null)
  assert.equal(flatPriceOf("10", "2.5"), null)
  assert.equal(flatPriceOf(null, null), null)
})

test("readTripMoneyInput: missing means unchanged, blank means clear, junk is refused", () => {
  assert.deepEqual(readTripMoneyInput({ passengerId: 1 }), { ok: true, value: {} })
  assert.deepEqual(readTripMoneyInput({ expectedPayment: "$113.14", estimatedMiles: "50.08" }), {
    ok: true,
    value: { expectedPayment: 113.14, estimatedMiles: 50.08 },
  })
  assert.deepEqual(readTripMoneyInput({ expectedPayment: "", estimatedMiles: null }), {
    ok: true,
    value: { expectedPayment: null, estimatedMiles: null },
  })
  assert.equal(readTripMoneyInput({ expectedPayment: "-4" }).ok, false)
  assert.equal(readTripMoneyInput({ estimatedMiles: "far" }).ok, false)
  assert.deepEqual(readTripMoneyInput(null), { ok: true, value: {} })
})

test("chargeColumns writes a flat price or clears both", () => {
  assert.deepEqual(chargeColumns(113.14), { fixed_charges: "113.14", charges_per_mile: "0" })
  assert.deepEqual(chargeColumns(null), { fixed_charges: null, charges_per_mile: null })
})

test("withoutTripMoney drops the money columns from a row or a list", () => {
  const row = { id: 1, fixed_charges: "30", charges_per_mile: "0", mileage: {} }
  assert.deepEqual(withoutTripMoney(row), { id: 1, mileage: {} })
  assert.deepEqual(withoutTripMoney([row, row]), [{ id: 1, mileage: {} }, { id: 1, mileage: {} }])
  assert.equal(row.fixed_charges, "30")
  assert.equal(withoutTripMoney(null), null)
})

test("rupee amounts and km distances are read too", () => {
  assert.equal(parseMoney("₹1,113.14"), 1113.14)
  assert.equal(parseMoney("INR 22.81"), 22.81)
  assert.equal(parseMoney("Rs. 30"), 30)
  assert.equal(parseMiles("12 km"), 12)
  assert.equal(parseMiles("3.5 kms"), 3.5)
})
