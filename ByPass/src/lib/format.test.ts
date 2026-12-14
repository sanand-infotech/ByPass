import assert from "node:assert/strict"
import { test } from "node:test"

import { addDays, serviceModelLabel, shortTime, statusLabel, statusTone, todayInIndia } from "./format.ts"

test("status labels and tones", () => {
  assert.equal(statusLabel("pending"), "Scheduled")
  assert.equal(statusLabel("pickedUp"), "Picked up")
  assert.equal(statusLabel("unknown"), "unknown")
  assert.equal(statusTone("completed"), "done")
  assert.equal(statusTone("cancelled"), "bad")
  assert.equal(statusTone("dropping"), "active")
  assert.equal(statusTone("pending"), "neutral")
})

test("service model label", () => {
  assert.equal(serviceModelLabel("managed"), "Managed by Sanand")
  assert.equal(serviceModelLabel("portal_only"), "Portal only")
})

test("todayInIndia uses IST", () => {
  assert.equal(todayInIndia(new Date("2026-12-14T19:00:00Z")), "2026-12-15")
  assert.equal(todayInIndia(new Date("2026-12-14T17:00:00Z")), "2026-12-14")
})

test("addDays crosses months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01")
  assert.equal(addDays("2026-03-01", -1), "2026-02-28")
})

test("shortTime", () => {
  assert.equal(shortTime("09:30:00"), "9:30 am")
  assert.equal(shortTime("12:05"), "12:05 pm")
  assert.equal(shortTime("00:15"), "12:15 am")
  assert.equal(shortTime(null), "—")
})
