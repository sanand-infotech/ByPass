import assert from "node:assert/strict"
import { test } from "node:test"

import {
  addDays,
  inr,
  invoiceStatusLabel,
  monthLabel,
  orgStatusLabel,
  previousMonth,
  serviceModelLabel,
  shortTime,
  statusLabel,
  statusTone,
  ticketNeedsUs,
  ticketStatusLabel,
  todayInIndia,
} from "./format.ts"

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

test("money in rupees with Indian grouping", () => {
  assert.equal(inr(123456.5), "₹1,23,456.50")
  assert.equal(inr(9440), "₹9,440")
  assert.equal(inr(0), "₹0")
})

test("month helpers", () => {
  assert.equal(monthLabel("2026-12"), "December 2026")
  assert.equal(previousMonth("2026-12-15"), "2026-11")
  assert.equal(previousMonth("2027-01-02"), "2026-12")
})

test("ticket and org status labels", () => {
  assert.equal(ticketStatusLabel("replied"), "New reply")
  assert.equal(ticketNeedsUs("open"), true)
  assert.equal(ticketNeedsUs("answered"), false)
  assert.equal(orgStatusLabel("deleted"), "Deleted")
  assert.equal(invoiceStatusLabel("issued"), "Unpaid")
})

test("fare amounts: paise shown in rupees, rupees typed in become paise", async () => {
  const { rupees, toPaise } = await import("./format.ts")
  assert.equal(rupees(3500), "₹35")
  assert.equal(rupees(3550), "₹35.50")
  assert.equal(rupees(null), "—")
  assert.equal(toPaise("35"), 3500)
  assert.equal(toPaise("35.5"), 3550)
  assert.equal(toPaise("0.07"), 7)
  assert.equal(toPaise("-1"), null)
  assert.equal(toPaise("1.234"), null)
  assert.equal(toPaise("abc"), null)
})
