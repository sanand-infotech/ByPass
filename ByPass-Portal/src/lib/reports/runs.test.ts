import { test } from "node:test"
import assert from "node:assert/strict"

import { dailyRuns, hoursText, odometerValue, runTotals } from "./runs.ts"

test("pairs each pull-out with the next pull-in per driver", () => {
  const runs = dailyRuns([
    { driverId: 1, type: "pullIn", time: "2026-12-14T17:30:00", odometer: "12,410" },
    { driverId: 1, type: "pullOut", time: "2026-12-14T07:00:00", odometer: "12,300", vehicle: "Van 12" },
    { driverId: 2, type: "pullOut", time: "2026-12-14T08:00:00", odometer: "500" },
    { driverId: 2, type: "pullOut", time: "2026-12-15T08:00:00", odometer: "560" },
    { driverId: 2, type: "pullIn", time: "2026-12-15T12:15:00", odometer: "540" },
    { driverId: 3, type: "pullIn", time: "2026-12-15T12:00:00", odometer: "" },
    { driverId: 3, type: "other", time: "2026-12-15T12:00:00", odometer: "" },
  ])
  assert.equal(runs.length, 4)
  const d1 = runs.find((r) => r.driverId === 1)!
  assert.deepEqual([d1.date, d1.vehicle, d1.odometerBegin, d1.odometerEnd, d1.odometerMiles, d1.minutes], ["2026-12-14", "Van 12", 12300, 12410, 110, 630])
  const d2 = runs.filter((r) => r.driverId === 2)
  assert.equal(d2[0].pullIn, null, "a second pull-out leaves the first run open")
  assert.equal(d2[1].odometerMiles, null, "a lower end reading is a typo, not a run")
  assert.equal(d2[1].minutes, 255)
  const d3 = runs.find((r) => r.driverId === 3)!
  assert.equal(d3.pullOut, null)
  assert.equal(d3.date, "2026-12-15")

  const totals = runTotals(runs)
  assert.deepEqual(totals.get(1), { runs: 1, minutes: 630, odometerMiles: 110 })
  assert.deepEqual(totals.get(2), { runs: 2, minutes: 255, odometerMiles: 0 })
})

test("formatting", () => {
  assert.equal(odometerValue("12,345.6"), 12345.6)
  assert.equal(odometerValue("abc"), null)
  assert.equal(odometerValue(-5), null)
  assert.equal(hoursText(125), "2:05")
  assert.equal(hoursText(null), "—")
})

test("dailyRuns puts an evening run on the org's day, not the UTC day", () => {
  const events = [
    { driverId: 1, type: "pullOut", time: "2026-12-14T22:00:00+00:00", odometer: "100" },
    { driverId: 1, type: "pullIn", time: "2026-12-15T03:30:00+00:00", odometer: "160" },
  ]
  assert.equal(dailyRuns(events)[0].date, "2026-12-14")
  // A pull-out at 00:30 UTC is 6:30 PM the day before in Chicago.
  const late = [{ driverId: 1, type: "pullOut", time: "2026-12-15T00:30:00Z", odometer: "1" }]
  assert.equal(dailyRuns(late)[0].date, "2026-12-15")
  assert.equal(dailyRuns(late, "America/Chicago")[0].date, "2026-12-14")
  // Unparseable times are skipped rather than sorted as NaN.
  assert.equal(dailyRuns([{ driverId: 1, type: "pullIn", time: "later", odometer: null }]).length, 0)
})
