import { test } from "node:test"
import assert from "node:assert/strict"

import { addDaysIso, billableMiles, billNumber, priceLine, sumBy, toAmount } from "./bill.ts"

test("toAmount reads text, numbers and currency strings", () => {
  assert.equal(toAmount("2.50"), 2.5)
  assert.equal(toAmount("$1,200.75"), 1200.75)
  assert.equal(toAmount(3), 3)
  assert.equal(toAmount(""), 0)
  assert.equal(toAmount(null), 0)
  assert.equal(toAmount("n/a"), 0)
})

test("billableMiles prefers customer miles, then covered, then scheduled, per leg", () => {
  assert.equal(
    billableMiles({
      pickup: { miles: 5, miles_covered: 6, customer_miles: "5.5" },
      return: { miles: 4, miles_covered: 4.2, customer_miles: "0" },
    }),
    9.7
  )
  assert.equal(billableMiles({ pickup: { miles: 6.2, milesCovered: 6.2 }, return: { miles: 0, milesCovered: 0 } }), 6.2)
  assert.equal(billableMiles({ pickup: { miles: 3 } }), 3)
  assert.equal(billableMiles(null), 0)
  assert.equal(billableMiles([]), 0)
})

test("priceLine uses the trip's own rates, or the defaults when it has none", () => {
  assert.deepEqual(priceLine({ miles: 10, perMile: 2, fixed: 15 }, { perMile: 9, fixed: 9 }), {
    miles: 10,
    perMile: 2,
    fixed: 15,
    amount: 35,
    usedDefault: false,
  })
  // Only a fixed charge set: the missing per-mile rate stays zero.
  assert.equal(priceLine({ miles: 10, perMile: null, fixed: 20 }, { perMile: 3, fixed: 0 }).amount, 20)
  const unpriced = priceLine({ miles: 4.25, perMile: null, fixed: 0 }, { perMile: 1.5, fixed: 10 })
  assert.equal(unpriced.amount, 16.38)
  assert.equal(unpriced.usedDefault, true)
  assert.equal(priceLine({ miles: 4, perMile: null, fixed: null }, { perMile: 0, fixed: 0 }).usedDefault, false)
})

test("sumBy rounds to cents", () => {
  assert.equal(sumBy([{ a: 0.1 }, { a: 0.2 }], (r) => r.a), 0.3)
})

test("billNumber and addDaysIso", () => {
  assert.equal(billNumber("source", 7, "2026-12-01", "2026-12-12"), "INV-S7-20261201-20261212")
  assert.equal(billNumber("driver", 12, "2026-12-01", "2026-12-31"), "PAY-D12-20261201-20261231")
  assert.equal(addDaysIso("2026-12-12", 30), "2027-01-11")
})
