import { test } from "node:test"
import assert from "node:assert/strict"

import { dayKpis, driverInsights, estimatedRevenue, scheduledAt, signedDelta, statusGroup, summarizeGroups, type MetricTrip } from "./metrics.ts"
import { validTimeZone } from "../dates/zone.ts"

const base: MetricTrip = {
  status: "pending",
  driverId: null,
  tripType: "one",
  apptCompleted: false,
  date: "2026-12-12",
  pickupTime: "09:00:00",
  returnDate: null,
  returnPickupTime: null,
  actualTime: null,
  mileage: { pickup: { customer_miles: "10" }, return: { customer_miles: 0 } },
  perMile: "2",
  fixed: "5",
}
const none = { perMile: 0, fixed: 0 }

test("statusGroup splits pending trips by driver and will call", () => {
  assert.equal(statusGroup(base), "unassigned")
  assert.equal(statusGroup({ ...base, driverId: 3 }), "assigned")
  assert.equal(statusGroup({ ...base, driverId: 3, pickupTime: null }), "willCall")
  // Round trip with the outbound done and no return time yet: waiting for the call back.
  assert.equal(statusGroup({ ...base, tripType: "round", apptCompleted: true, driverId: 3 }), "willCall")
  assert.equal(statusGroup({ ...base, tripType: "round", apptCompleted: true, returnPickupTime: "14:00" }), "unassigned")
  assert.equal(statusGroup({ ...base, status: "pickedUp" }), "inProgress")
  assert.equal(statusGroup({ ...base, status: "completed" }), "completed")
  assert.equal(statusGroup({ ...base, status: "cancelled" }), "cancelled")
})

test("estimatedRevenue uses trip rates, then defaults; cancelled earns nothing", () => {
  assert.equal(estimatedRevenue(base, none), 25)
  assert.equal(estimatedRevenue({ ...base, perMile: null, fixed: "" }, { perMile: 1.5, fixed: 10 }), 25)
  assert.equal(estimatedRevenue({ ...base, status: "cancelled" }, none), 0)
})

test("summarizeGroups counts and sums per group in a fixed order", () => {
  const g = summarizeGroups([base, { ...base, driverId: 2 }, { ...base, status: "cancelled" }], none)
  assert.deepEqual(
    g.map((x) => [x.group, x.count, x.revenue]),
    [
      ["unassigned", 1, 25],
      ["assigned", 1, 25],
      ["willCall", 0, 0],
      ["inProgress", 0, 0],
      ["completed", 0, 0],
      ["cancelled", 1, 0],
    ]
  )
})

test("dayKpis: late, on-time, completion, miles and revenue", () => {
  const now = Date.parse("2026-12-12T12:00:00Z")
  const trips: MetricTrip[] = [
    // picked up 5 min late: on time with a 15 min grace
    { ...base, status: "completed", actualTime: { pickup: { pickup: "2026-12-12T09:05:00Z" } } },
    // picked up 30 min late
    { ...base, status: "completed", pickupTime: "10:00", actualTime: { pickup: { pickup: "2026-12-12T10:30:00Z" } } },
    // still waiting at noon for an 11:00 pickup: late
    { ...base, pickupTime: "11:00:00" },
    // 11:50 pickup still inside the grace period
    { ...base, pickupTime: "11:50:00" },
    // will call: nothing to be late against
    { ...base, pickupTime: null },
    // cancelled: left out entirely
    { ...base, status: "cancelled", pickupTime: "08:00" },
  ]
  const k = dayKpis(trips, now, 15, none)
  assert.equal(k.trips, 5)
  assert.equal(k.completed, 2)
  assert.equal(k.completionPercent, 40)
  assert.equal(k.latePickups, 2)
  assert.equal(k.onTimePercent, 50)
  assert.equal(k.miles, 20)
  assert.equal(k.revenue, 125)
  assert.equal(k.unpriced, 0)
})

test("dayKpis: no pickups yet means no on-time figure; unpriced trips are counted", () => {
  const k = dayKpis([{ ...base, perMile: null, fixed: null }], Date.parse("2026-12-12T08:00:00Z"), 15, none)
  assert.equal(k.onTimePercent, null)
  assert.equal(k.unpriced, 1)
  assert.equal(k.latePickups, 0)
})

test("signedDelta", () => {
  assert.equal(signedDelta(5, 2), "+3")
  assert.equal(signedDelta(2, 5), "−3")
  assert.equal(signedDelta(2, 2), "0")
  assert.equal(signedDelta(10.5, 10, 1), "+0.5")
})

test("driverInsights groups by driver and counts no-shows apart", () => {
  const base = {
    tripType: "oneWay", apptCompleted: false, date: "2026-12-01", pickupTime: "09:00",
    returnDate: null, returnPickupTime: null, mileage: { miles: 10 }, perMile: null, fixed: null,
  }
  const rates = { perMile: 2, fixed: 5 }
  const onTime = { pickup: { pickup: "2026-12-01T09:05:00Z" } }
  const late = { pickup: { pickup: "2026-12-01T09:40:00Z" } }
  const trips = [
    { trip: { ...base, status: "completed", driverId: 1, actualTime: onTime }, rates, noShow: false },
    { trip: { ...base, status: "completed", driverId: 1, actualTime: late }, rates, noShow: false },
    { trip: { ...base, status: "cancelled", driverId: 1, actualTime: null }, rates, noShow: true },
    { trip: { ...base, status: "pending", driverId: 2, actualTime: null }, rates, noShow: false },
    { trip: { ...base, status: "completed", driverId: null, actualTime: onTime }, rates, noShow: false },
  ]
  const now = Date.parse("2026-12-01T08:00:00Z")
  const m = driverInsights(trips, now, 15)
  assert.equal(m.size, 2)
  const d1 = m.get(1)!
  assert.equal(d1.completionPercent, 100)
  assert.equal(d1.onTimePercent, 50)
  assert.equal(d1.latePickups, 1)
  assert.equal(d1.noShows, 1)
  assert.ok(d1.revenue > 0)
  assert.equal(m.get(2)!.onTimePercent, null)
  assert.equal(m.get(2)!.completionPercent, 0)
})

test("scheduledAt reads scheduled times as the org's wall clock", () => {
  const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())
  assert.equal(iso(scheduledAt("2026-12-01", "08:30")), "2026-12-01T08:30:00.000Z")
  assert.equal(iso(scheduledAt("2026-12-01", "08:30", "America/Chicago")), "2026-12-01T14:30:00.000Z")
  assert.equal(iso(scheduledAt("2026-07-01", "08:30:15", "America/Chicago")), "2026-07-01T13:30:15.000Z")
  assert.equal(iso(scheduledAt("2026-12-01", "23:45", "America/New_York")), "2026-12-02T04:45:00.000Z")
  assert.equal(iso(scheduledAt("2026-12-01", "08:30", "Asia/Kolkata")), "2026-12-01T03:00:00.000Z")
  // DST: 2026-03-08 02:30 does not exist in New York; 2026-11-01 01:30 happens twice.
  assert.equal(iso(scheduledAt("2026-03-08", "03:30", "America/New_York")), "2026-03-08T07:30:00.000Z")
  assert.ok(scheduledAt("2026-03-08", "02:30", "America/New_York") != null)
  assert.ok(scheduledAt("2026-11-01", "01:30", "America/New_York") != null)
  assert.equal(iso(scheduledAt("2026-12-01", "08:30", "Not/AZone")), "2026-12-01T08:30:00.000Z")
  assert.equal(scheduledAt("2026-12-01", "bad", "America/Chicago"), null)
  assert.equal(validTimeZone(" America/Chicago "), "America/Chicago")
  assert.equal(validTimeZone(""), null)
  assert.equal(validTimeZone("Not/AZone"), null)
})

test("driverInsights compares UTC actual times with local scheduled times", () => {
  const trip = {
    status: "completed", driverId: 7, tripType: "oneWay", apptCompleted: false, date: "2026-12-01", pickupTime: "08:30",
    returnDate: null, returnPickupTime: null, mileage: null, perMile: null, fixed: null,
    actualTime: { pickup: { pickup: "2026-12-01T14:35:00Z" } }, // 8:35 in Chicago
  }
  const now = Date.parse("2026-12-02T00:00:00Z")
  const rows = [{ trip, rates: { perMile: 0, fixed: 0 }, noShow: false }]
  assert.equal(driverInsights(rows, now, 15, "America/Chicago").get(7)!.onTimePercent, 100)
  assert.equal(driverInsights(rows, now, 15, "America/Chicago").get(7)!.latePickups, 0)
  // Read as UTC it would look six hours late, which was the old behaviour.
  assert.equal(driverInsights(rows, now, 15).get(7)!.latePickups, 1)
})
