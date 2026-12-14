import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { buildShifts, expiryState, shiftDays, summarizeDrivers, type PullEvent } from "./history.ts"

const ev = (driver: number, type: string, time: string, odo: string): PullEvent => ({
  driver_id: driver,
  pull_type: type,
  time,
  odometer_reading: odo,
})

const events: PullEvent[] = [
  ev(1, "pullOut", "2026-12-01T08:00:00Z", "8000"),
  ev(1, "pullIn", "2026-12-01T16:00:00Z", "8500"),
  ev(2, "pullOut", "2026-12-05T08:00:00Z", "8500"),
  ev(2, "pullIn", "2026-12-06T09:00:00Z", "8900"),
  ev(1, "pullOut", "2026-12-10T08:00:00Z", "8900"),
]

describe("summarizeDrivers", () => {
  const s = summarizeDrivers(events)
  test("most recent driver first and flagged as latest", () => {
    assert.deepEqual(s.map((d) => d.driverId), [1, 2])
    assert.equal(s[0].isLatest, true)
    assert.equal(s[1].isLatest, false)
  })
  test("km driven is highest minus lowest reading by that driver", () => {
    assert.equal(s[0].kmDriven, 900)
    assert.equal(s[1].kmDriven, 400)
    assert.equal(s[0].readings, 3)
  })
  test("single reading gives no km; rows without driver or time are ignored", () => {
    const one = summarizeDrivers([ev(3, "pullOut", "2026-12-01T00:00:00Z", "100"), { driver_id: null, pull_type: "pullIn", time: "2026-12-02T00:00:00Z", odometer_reading: "5" }])
    assert.equal(one.length, 1)
    assert.equal(one[0].kmDriven, null)
  })
})

describe("buildShifts / shiftDays", () => {
  const shifts = buildShifts(events)
  test("pairs pull-out with the same driver's next pull-in; latest first", () => {
    assert.equal(shifts.length, 3)
    assert.deepEqual(shifts[0], { driverId: 1, start: "2026-12-10T08:00:00Z", end: null })
    assert.equal(shifts[2].end, "2026-12-01T16:00:00Z")
  })
  test("a shift spanning midnight covers both days; an open shift runs to now", () => {
    const days = shiftDays(shifts, new Date("2026-12-12T12:00:00Z"))
    assert.deepEqual([...(days.get(2) as Set<string>)].sort(), ["2026-12-05", "2026-12-06"])
    assert.deepEqual([...(days.get(1) as Set<string>)].sort(), ["2026-12-01", "2026-12-10", "2026-12-11", "2026-12-12"])
  })
  test("pull-in without a pull-out is ignored", () => {
    assert.deepEqual(buildShifts([ev(9, "pullIn", "2026-12-01T10:00:00Z", "1")]), [])
  })
})

describe("expiryState", () => {
  const now = new Date("2026-12-12T10:00:00Z")
  test("classifies expired, expiring and ok", () => {
    assert.deepEqual(expiryState("2026-12-01", now), { state: "expired", days: -11 })
    assert.deepEqual(expiryState("2027-01-05", now), { state: "expiring", days: 24 })
    assert.equal(expiryState("2027-06-01", now)?.state, "ok")
    assert.equal(expiryState("2026-12-12", now)?.state, "expiring")
  })
  test("missing or invalid dates give null", () => {
    assert.equal(expiryState(null, now), null)
    assert.equal(expiryState("nope", now), null)
  })
})
