import assert from "node:assert/strict"
import { test } from "node:test"

import {
  addDays,
  detectPreset,
  formatRange,
  isIsoDate,
  presetRange,
  rangeDays,
  resolveDateRange,
  shiftRange,
} from "./range.ts"

const TODAY = "2026-12-12"

test("presets cover today, the last 7 and 30 days, this year and all time", () => {
  assert.deepEqual(presetRange("today", TODAY), { from: TODAY, to: TODAY })
  assert.deepEqual(presetRange("7d", TODAY), { from: "2026-12-06", to: TODAY })
  assert.deepEqual(presetRange("30d", TODAY), { from: "2026-11-13", to: TODAY })
  assert.deepEqual(presetRange("year", TODAY), { from: "2026-01-01", to: "2026-12-31" })
  assert.deepEqual(presetRange("all", TODAY), { from: "2000-01-01", to: TODAY })
  assert.equal(rangeDays("2026-12-06", TODAY), 7)
  assert.equal(rangeDays("2026-11-13", TODAY), 30)
})

test("date maths crosses months, years and leap days", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01")
  assert.equal(addDays("2028-03-01", -1), "2028-02-29")
  assert.equal(isIsoDate("2026-02-30"), false)
  assert.equal(isIsoDate("2026-2-3"), false)
  assert.equal(isIsoDate("2028-02-29"), true)
})

test("resolveDateRange: a preset name, explicit dates, the old ?date= and fallbacks", () => {
  assert.deepEqual(resolveDateRange({ range: "7d" }, TODAY), { from: "2026-12-06", to: TODAY, preset: "7d" })
  assert.deepEqual(resolveDateRange({ from: "2026-12-01", to: "2026-12-05" }, TODAY), {
    from: "2026-12-01",
    to: "2026-12-05",
    preset: "custom",
  })
  // Explicit dates that happen to match a preset are labelled as that preset.
  assert.equal(resolveDateRange({ from: "2026-01-01", to: "2026-12-31" }, TODAY).preset, "year")
  // Reversed ranges are swapped; a lone from or to becomes a single day.
  assert.deepEqual(resolveDateRange({ from: "2026-12-09", to: "2026-12-01" }, TODAY), {
    from: "2026-12-01",
    to: "2026-12-09",
    preset: "custom",
  })
  assert.deepEqual(resolveDateRange({ to: "2026-12-20" }, TODAY), { from: "2026-12-20", to: "2026-12-20", preset: "custom" })
  assert.deepEqual(resolveDateRange({ date: TODAY }, TODAY), { from: TODAY, to: TODAY, preset: "today" })
  // Junk falls back.
  assert.deepEqual(resolveDateRange({ range: "forever", from: "nope" }, TODAY), { from: TODAY, to: TODAY, preset: "today" })
  assert.equal(resolveDateRange({}, TODAY, "30d").preset, "30d")
  assert.deepEqual(resolveDateRange({}, TODAY, { from: "2026-12-01", to: TODAY }), {
    from: "2026-12-01",
    to: TODAY,
    preset: "custom",
  })
})

test("detectPreset names matching windows", () => {
  assert.equal(detectPreset(TODAY, TODAY, TODAY), "today")
  assert.equal(detectPreset("2026-12-06", TODAY, TODAY), "7d")
  assert.equal(detectPreset("2000-01-01", TODAY, TODAY), "all")
  assert.equal(detectPreset("2026-12-05", TODAY, TODAY), "custom")
})

test("shiftRange steps a window back or forward by its own length", () => {
  assert.deepEqual(shiftRange(TODAY, TODAY, -1), { from: "2026-12-11", to: "2026-12-11" })
  assert.deepEqual(shiftRange("2026-12-06", TODAY, 1), { from: "2026-12-13", to: "2026-12-19" })
  assert.deepEqual(shiftRange("2026-01-01", "2026-12-31", -1), { from: "2025-01-01", to: "2025-12-31" })
})

test("formatRange reads naturally", () => {
  assert.equal(formatRange(TODAY, TODAY), "Dec 12, 2026")
  assert.equal(formatRange("2026-12-06", TODAY), "Dec 6 – 12, 2026")
  assert.equal(formatRange("2026-11-13", TODAY), "Nov 13 – Dec 12, 2026")
  assert.equal(formatRange("2026-12-28", "2027-01-03"), "Dec 28, 2026 – Jan 3, 2027")
  assert.equal(formatRange("2000-01-01", TODAY), "Up to Dec 12, 2026")
})
