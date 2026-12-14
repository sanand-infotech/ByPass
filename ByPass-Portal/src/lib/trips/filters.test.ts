import { test } from "node:test"
import assert from "node:assert/strict"

import { lateRule, lateRangeRule, parseTripFilter, sanitizeSearch } from "./filters.ts"

test("parseTripFilter: known statuses, dashboard driver=unassigned link, fallback", () => {
  assert.equal(parseTripFilter("late"), "late")
  assert.equal(parseTripFilter(["completed"]), "completed")
  assert.equal(parseTripFilter(undefined, "unassigned"), "unassigned")
  assert.equal(parseTripFilter("nonsense"), "all")
  assert.equal(parseTripFilter(undefined), "all")
})

test("lateRule: past day all pending, future none, today before now", () => {
  assert.deepEqual(lateRule("2026-12-10", "2026-12-12", "10:00:00"), { kind: "all" })
  assert.deepEqual(lateRule("2026-12-13", "2026-12-12", "10:00:00"), { kind: "none" })
  assert.deepEqual(lateRule("2026-12-12", "2026-12-12", "10:00:00"), { kind: "before", time: "10:00:00" })
})

test("sanitizeSearch strips PostgREST filter syntax", () => {
  assert.equal(sanitizeSearch("  UR-12,3 (x) * % "), "UR-12 3 x")
  assert.equal(sanitizeSearch(['a"b']), "a b")
  assert.equal(sanitizeSearch(undefined), "")
  assert.equal(sanitizeSearch("x".repeat(100)).length, 60)
})

test("lateRangeRule: past ranges are all late, future ones none, ranges through today split at now", () => {
  const today = "2026-12-12"
  assert.deepEqual(lateRangeRule("2026-12-01", "2026-12-11", today, "10:00:00"), { kind: "all" })
  assert.deepEqual(lateRangeRule("2026-12-13", "2026-12-20", today, "10:00:00"), { kind: "none" })
  assert.deepEqual(lateRangeRule(today, today, today, "10:00:00"), { kind: "before", time: "10:00:00" })
  assert.deepEqual(lateRangeRule("2026-12-06", today, today, "10:00:00"), {
    kind: "or",
    clause: "appointment_date.lt.2026-12-12,and(appointment_date.eq.2026-12-12,appointment_time_only.lt.10:00:00)",
  })
})
