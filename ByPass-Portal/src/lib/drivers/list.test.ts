import { test } from "node:test"
import assert from "node:assert/strict"

import {
  countDrivers,
  driverStatus,
  driversOnShiftNow,
  filterDrivers,
  needsAttention,
  parseDriverStatusFilter,
  type DriverRowLike,
} from "./list.ts"

test("driverStatus: inactive beats shift, shift beats break", () => {
  assert.equal(driverStatus({ isInactive: true, onBreak: true, onShift: true }), "inactive")
  assert.equal(driverStatus({ isInactive: false, onBreak: true, onShift: true }), "on_shift")
  assert.equal(driverStatus({ isInactive: false, onBreak: true, onShift: false }), "on_break")
  assert.equal(driverStatus({ isInactive: false, onBreak: false, onShift: false }), "available")
})

test("driversOnShiftNow: open pull-out within a day counts, closed or stale does not", () => {
  const now = new Date("2026-12-12T12:00:00Z")
  const live = driversOnShiftNow(
    [
      { driver_id: 1, pull_type: "pullOut", time: "2026-12-12T08:00:00Z" },
      { driver_id: 2, pull_type: "pullOut", time: "2026-12-12T07:00:00Z" },
      { driver_id: 2, pull_type: "pullIn", time: "2026-12-12T11:00:00Z" },
      { driver_id: 3, pull_type: "pullOut", time: "2026-12-10T08:00:00Z" },
    ],
    now
  )
  assert.deepEqual([...live], [1])
})

const row = (o: Partial<DriverRowLike>): DriverRowLike => ({
  name: "Riley Driver",
  email: "riley@example.test",
  mobile: "555-0100",
  status: "available",
  licence: null,
  docsPending: 0,
  vehicles: [],
  ...o,
})

test("needsAttention: pending docs or licence expiring, never for inactive drivers", () => {
  assert.equal(needsAttention(row({ docsPending: 1 })), true)
  assert.equal(needsAttention(row({ licence: { state: "expiring", days: 10 } })), true)
  assert.equal(needsAttention(row({ licence: { state: "ok", days: 90 } })), false)
  assert.equal(needsAttention(row({ status: "inactive", docsPending: 3 })), false)
})

test("filterDrivers: search matches name, email, phone and vehicle; status narrows", () => {
  const rows = [
    row({ name: "Riley Driver", vehicles: ["Van 12"] }),
    row({ name: "Dana Newdriver", email: "dana@example.test", status: "on_shift" }),
    row({ name: "Sam Off", email: "sam@example.test", status: "inactive" }),
  ]
  assert.equal(filterDrivers(rows, "van 12", "all").length, 1)
  assert.equal(filterDrivers(rows, "DANA@", "all")[0].name, "Dana Newdriver")
  assert.equal(filterDrivers(rows, "", "on_shift").length, 1)
  assert.equal(filterDrivers(rows, "riley", "inactive").length, 0)
})

test("countDrivers and parseDriverStatusFilter", () => {
  const c = countDrivers([row({}), row({ status: "on_break", docsPending: 2 }), row({ status: "inactive" })])
  assert.equal(c.all, 3)
  assert.equal(c.available, 1)
  assert.equal(c.on_break, 1)
  assert.equal(c.inactive, 1)
  assert.equal(c.attention, 1)
  assert.equal(parseDriverStatusFilter("on_shift"), "on_shift")
  assert.equal(parseDriverStatusFilter(["attention"]), "attention")
  assert.equal(parseDriverStatusFilter("bogus"), "all")
})
