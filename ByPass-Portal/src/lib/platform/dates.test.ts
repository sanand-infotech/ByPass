import assert from "node:assert/strict"
import { test } from "node:test"

import { isValidDateString, todayIsoInZone } from "./dates.ts"

test("isValidDateString accepts real dates only", () => {
  assert.equal(isValidDateString("2026-12-14"), true)
  assert.equal(isValidDateString("2026-02-30"), false)
  assert.equal(isValidDateString("2026-1-5"), false)
  assert.equal(isValidDateString(""), false)
  assert.equal(isValidDateString(null), false)
})

test("todayIsoInZone uses the zone's calendar day", () => {
  // 20:00 UTC on 14 Dec is already 15 Dec in India (UTC+05:30).
  const now = new Date("2026-12-14T20:00:00Z")
  assert.equal(todayIsoInZone("Asia/Kolkata", now), "2026-12-15")
  assert.equal(todayIsoInZone("UTC", now), "2026-12-14")
})

test("todayIsoInZone falls back to UTC for an unknown zone", () => {
  const now = new Date("2026-12-14T20:00:00Z")
  assert.equal(todayIsoInZone("Not/AZone", now), "2026-12-14")
})
