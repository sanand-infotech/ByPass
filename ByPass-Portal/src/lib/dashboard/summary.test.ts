import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  attentionItems,
  driverRequestFeed,
  completionPercent,
  driversOnShift,
  expiryCutoff,
  firstName,
  greetingForHour,
  hoursWorked,
} from "./summary.ts"

describe("greeting", () => {
  test("morning, afternoon and evening boundaries", () => {
    assert.equal(greetingForHour(0), "Good morning")
    assert.equal(greetingForHour(11), "Good morning")
    assert.equal(greetingForHour(12), "Good afternoon")
    assert.equal(greetingForHour(16), "Good afternoon")
    assert.equal(greetingForHour(17), "Good evening")
    assert.equal(greetingForHour(23), "Good evening")
  })
  test("first name, with email fallback", () => {
    assert.equal(firstName("  Avery  Admin "), "Avery")
    assert.equal(firstName(null, "ops.lead@example.com"), "ops.lead")
    assert.equal(firstName("", ""), null)
  })
})

test("completionPercent", () => {
  assert.equal(completionPercent({ total: 0, completed: 0 }), 0)
  assert.equal(completionPercent({ total: 8, completed: 3 }), 38)
  assert.equal(completionPercent({ total: 4, completed: 4 }), 100)
})

describe("shift hours", () => {
  const dayStart = new Date("2026-12-12T00:00:00Z")
  const now = new Date("2026-12-12T12:00:00Z")
  test("counts only today's part of a shift, and open shifts run to now", () => {
    const shifts = [
      { driverId: 1, start: "2026-12-11T20:00:00Z", end: "2026-12-12T02:00:00Z" }, // 2h today
      { driverId: 2, start: "2026-12-12T08:00:00Z", end: "2026-12-12T10:30:00Z" }, // 2.5h
      { driverId: 3, start: "2026-12-12T09:00:00Z", end: null }, // 3h open
    ]
    assert.equal(hoursWorked(shifts, dayStart, now), 7.5)
    assert.equal(driversOnShift(shifts), 1)
  })
  test("no shifts", () => {
    assert.equal(hoursWorked([], dayStart, now), 0)
    assert.equal(driversOnShift([]), 0)
  })
})

describe("attention", () => {
  const zero = { documentsToReview: 0, documentChangeRequests: 0, profileRequests: 0, ticketsNeedingReply: 0, unresolvedDeclined: 0, unassignedToday: 0, lateTrips: 0, openDisputes: 0, expiringVehicles: 0, expiringLicences: 0 }
  test("nothing to do gives an empty list", () => {
    assert.deepEqual(attentionItems(zero), [])
  })
  test("only non-zero items, urgent ones first", () => {
    const items = attentionItems({ ...zero, documentsToReview: 2, lateTrips: 1, ticketsNeedingReply: 3 })
    assert.deepEqual(items.map((i) => i.key), ["late", "tickets", "docs"])
    assert.equal(items[0].tone, "warning")
  })
  test("driver change requests are their own item and link to the right tab", () => {
    const items = attentionItems({ ...zero, documentChangeRequests: 1, profileRequests: 2, documentsToReview: 3 })
    assert.deepEqual(items.map((i) => i.key), ["changes", "profile", "docs"])
    assert.equal(items[0].href, "/driver-verification?tab=documents")
    assert.equal(items[1].href, "/driver-verification?tab=profile")
  })
})

describe("driverRequestFeed", () => {
  const names = (id: number) => (id === 12 ? "Riley" : `Driver #${id}`)
  test("names who asked for what, change requests first, newest first", () => {
    const feed = driverRequestFeed(
      {
        documents: [
          { id: 1, driver_id: 12, kind: "profile_photo", review_status: "change_requested", updated_at: "2026-12-10T10:00:00Z", created_at: "2026-12-01T00:00:00Z" },
          { id: 2, driver_id: 11, kind: "driving_licence", review_status: "submitted", updated_at: "2026-12-12T09:00:00Z", created_at: "2026-12-12T09:00:00Z" },
          { id: 3, driver_id: 11, kind: "national_id", review_status: "verified", updated_at: "2026-12-12T11:00:00Z", created_at: "2026-12-12T11:00:00Z" },
        ],
        vehicles: [{ id: 4, driver_id: 12, review_status: "change_requested", updated_at: null, created_at: "2026-12-11T08:00:00Z" }],
        profile: [{ id: 5, driver_id: 12, field: "mobile", created_at: "2026-12-12T08:00:00Z" }],
      },
      names
    )
    assert.deepEqual(
      feed.map((r) => `${r.driverName} ${r.what}`),
      [
        "Riley wants to change their mobile number",
        "Riley wants to change their vehicle paperwork",
        "Riley wants to change their profile photo",
        "Driver #11 sent their driving licence for review",
      ]
    )
    assert.equal(feed[0].href, "/driver-verification?tab=profile")
    assert.equal(feed[1].href, "/driver-verification?tab=vehicles")
  })
  test("respects the limit", () => {
    const profile = Array.from({ length: 8 }, (_, i) => ({ id: i, driver_id: 1, field: "email", created_at: `2026-12-0${i + 1}T00:00:00Z` }))
    assert.equal(driverRequestFeed({ documents: [], vehicles: [], profile }, names, 3).length, 3)
  })
})

test("expiryCutoff is today plus 30 days (UTC)", () => {
  assert.equal(expiryCutoff(new Date("2026-12-12T23:30:00Z")), "2027-01-11")
})
