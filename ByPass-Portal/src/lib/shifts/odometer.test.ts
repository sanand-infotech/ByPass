import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  buildPullIdentifier,
  checkOdometerSequence,
  formatOdometer,
  parseOdometer,
} from "./odometer.ts"

describe("parseOdometer", () => {
  test("accepts plain, formatted and unit-suffixed values", () => {
    assert.equal(parseOdometer("8000"), 8000)
    assert.equal(parseOdometer(" 48,210.5 km "), 48210.5)
    assert.equal(parseOdometer(0), 0)
  })
  test("rejects junk, negatives and absurd values", () => {
    for (const bad of ["", "abc", "-5", "1e5", "12.3.4", "99999999", NaN, null, undefined]) {
      assert.equal(parseOdometer(bad), null, String(bad))
    }
  })
})

describe("checkOdometerSequence", () => {
  const prev = { reading: 8000, time: "2026-12-01T08:00:00Z" }
  const next = { reading: 8600, time: "2026-12-03T08:00:00Z" }

  test("first reading for a vehicle is always fine", () => {
    assert.deepEqual(checkOdometerSequence({ reading: 123, previous: null, next: null }), { ok: true })
  })
  test("equal or higher than previous is fine", () => {
    assert.equal(checkOdometerSequence({ reading: 8000, previous: prev, next: null }).ok, true)
    assert.equal(checkOdometerSequence({ reading: 8500, previous: prev, next: null }).ok, true)
  })
  test("lower than previous is rejected with the conflicting reading", () => {
    const r = checkOdometerSequence({ reading: 7999, previous: prev, next: null })
    assert.equal(r.ok, false)
    if (!r.ok) {
      assert.equal(r.code, "odometer_decreased")
      assert.equal(r.conflictReading, 8000)
    }
  })
  test("back-dated reading must stay below the next one", () => {
    assert.equal(checkOdometerSequence({ reading: 8300, previous: prev, next }).ok, true)
    const r = checkOdometerSequence({ reading: 8700, previous: prev, next })
    assert.equal(r.ok, false)
    if (!r.ok) assert.equal(r.code, "odometer_exceeds_later")
  })
})

test("formatOdometer keeps integers and trims decimals", () => {
  assert.equal(formatOdometer(8500), "8500")
  assert.equal(formatOdometer(8500.04), "8500")
  assert.equal(formatOdometer(8500.25), "8500.3")
})

describe("buildPullIdentifier", () => {
  const t = "2026-12-10T07:45:00.000Z"
  test("matches the mobile key format", () => {
    assert.equal(buildPullIdentifier(19, "pullOut", t), "19_2026_12_10_out")
    assert.equal(buildPullIdentifier(19, "pullIn", t), "19_2026_12_10_in")
  })
  test("suffix keeps same-day pulls distinct", () => {
    const a = buildPullIdentifier(19, "pullOut", t, true)
    const b = buildPullIdentifier(19, "pullOut", "2026-12-10T12:00:00.000Z", true)
    assert.notEqual(a, b)
    assert.ok(a.startsWith("19_2026_12_10_out_"))
  })
})
