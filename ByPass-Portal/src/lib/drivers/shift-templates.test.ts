import { test } from "node:test"
import assert from "node:assert/strict"

import { formatShift, shiftForDate, shiftMinutes, validateShiftDays, weeklyHours } from "./shift-templates.ts"

test("shift length handles overnight shifts", () => {
  assert.equal(shiftMinutes("07:00", "15:30"), 510)
  assert.equal(shiftMinutes("22:00", "06:00"), 480)
})

test("weekly hours and formatting", () => {
  const week = [
    { weekday: 1, start: "07:00", end: "15:00", vehicleId: null },
    { weekday: 2, start: "22:00", end: "02:30", vehicleId: 1 },
  ]
  assert.equal(weeklyHours(week), 12.5)
  assert.equal(formatShift(week[0]), "7:00 AM – 3:00 PM")
  assert.equal(formatShift(week[1]), "10:00 PM – 2:30 AM (next day)")
})

test("validation catches duplicates, bad times and zero-length shifts", () => {
  assert.equal(validateShiftDays([]), null)
  assert.match(validateShiftDays([
    { weekday: 1, start: "07:00", end: "15:00", vehicleId: null },
    { weekday: 1, start: "16:00", end: "18:00", vehicleId: null },
  ])!, /Monday has more than one/)
  assert.match(validateShiftDays([{ weekday: 3, start: "7", end: "15:00", vehicleId: null }])!, /Wednesday/)
  assert.match(validateShiftDays([{ weekday: 0, start: "09:00", end: "09:00", vehicleId: null }])!, /different time/)
  assert.match(validateShiftDays([{ weekday: 7, start: "09:00", end: "10:00", vehicleId: null }])!, /day of the week/)
})

test("shiftForDate picks the weekday", () => {
  const week = [{ weekday: 6, start: "08:00", end: "12:00", vehicleId: null }]
  assert.equal(shiftForDate("2026-12-12", week)?.weekday, 6) // a Saturday
  assert.equal(shiftForDate("2026-12-13", week), null)
})
