import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  averageRating,
  formatMoney,
  parseFeedback,
  parseRange,
  rangeStartDate,
  summarizeEarnings,
} from "./profile-format.ts"

describe("range", () => {
  test("defaults to 30 days and rejects junk", () => {
    assert.equal(parseRange(undefined), "30d")
    assert.equal(parseRange("nope"), "30d")
    assert.equal(parseRange("7d"), "7d")
    assert.equal(parseRange(["all", "7d"]), "all")
  })
  test("window includes today (7 days = today and the 6 before)", () => {
    const now = new Date("2026-12-12T10:00:00Z")
    assert.equal(rangeStartDate("7d", now), "2026-12-06")
    assert.equal(rangeStartDate("30d", now), "2026-11-13")
    assert.equal(rangeStartDate("all", now), null)
  })
})

describe("summarizeEarnings", () => {
  const items = [
    { trip_date: "2026-12-11", net_amount: 40, paid_amount: 40, is_paid: true },
    { trip_date: "2026-12-05", net_amount: 25.5, paid_amount: 0, is_paid: false },
    { trip_date: "2026-10-01", net_amount: 100, paid_amount: 100, is_paid: true },
  ]
  test("lifetime counts everything", () => {
    assert.deepEqual(summarizeEarnings(items, null), {
      trips: 3,
      net: 165.5,
      paid: 140,
      unpaid: 25.5,
      average: 55.17,
    })
  })
  test("range filter excludes older and undated trips", () => {
    const s = summarizeEarnings([...items, { trip_date: null, net_amount: 9, paid_amount: 0, is_paid: false }], "2026-12-06")
    assert.equal(s.trips, 1)
    assert.equal(s.net, 40)
  })
  test("empty is all zeros", () => {
    assert.deepEqual(summarizeEarnings([], null), { trips: 0, net: 0, paid: 0, unpaid: 0, average: 0 })
  })
})

describe("feedback", () => {
  test("reads rating and text, tolerating other key names", () => {
    assert.deepEqual(parseFeedback({ rating: 5, feedback: " great " }), { rating: 5, text: "great" })
    assert.deepEqual(parseFeedback({ stars: "4", comment: "ok" }), { rating: 4, text: "ok" })
    assert.deepEqual(parseFeedback({ rating: 5 }), { rating: 5, text: null })
  })
  test("empty or non-object feedback is ignored", () => {
    for (const v of [null, undefined, "x", [], {}, { rating: null }, { feedback: "  " }]) {
      assert.equal(parseFeedback(v), null, JSON.stringify(v))
    }
  })
  test("average ignores entries without a rating", () => {
    assert.equal(averageRating([{ rating: 5, text: null }, { rating: 4, text: "x" }, { rating: null, text: "y" }, null]), 4.5)
    assert.equal(averageRating([null]), null)
  })
})

test("formatMoney", () => {
  assert.equal(formatMoney(1234.5), "₹1,234.50")
  assert.equal(formatMoney(123456.5), "₹1,23,456.50")
  assert.equal(formatMoney(1234.5, "USD"), "$1,234.50")
  assert.equal(formatMoney(5, "NOPE"), "NOPE 5.00")
})
