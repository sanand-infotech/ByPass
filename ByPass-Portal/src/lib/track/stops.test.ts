import { test } from "node:test"
import assert from "node:assert/strict"

import { buildDayStops, localToIso, type StopTripInput } from "./stops.ts"

const DATE = "2026-12-14"
const OFFSET = -360 // UTC−6
const at = (h: number, m: number) => localToIso(DATE, `${h}:${String(m).padStart(2, "0")}`, OFFSET)!

const HOME = { lat: 37.08, lon: -94.5 }
const CLINIC = { lat: 37.1, lon: -94.4 }

function trip(over: Partial<StopTripInput> = {}): StopTripInput {
  return {
    id: 1,
    tripNumber: "T1",
    status: "pending",
    passengerName: "A",
    spaceType: "amb",
    noShowAt: null,
    pickup: HOME,
    drop: CLINIC,
    pickupAddress: { line1: "1 Home St", line2: null },
    dropAddress: { line1: "2 Clinic Rd", line2: null },
    legs: [{ leg: "appt", pickupTime: "09:00", dropTime: "09:45", actualPickup: null, actualDrop: null }],
    ...over,
  }
}

test("local wall-clock times convert with the viewer's offset", () => {
  assert.equal(localToIso(DATE, "09:00", OFFSET), "2026-12-14T15:00:00.000Z")
  assert.equal(localToIso(DATE, null, OFFSET), null)
})

test("GPS arrival, on-time and late, and pickup before drop-off", () => {
  const points = [
    { ...HOME, at: at(6, 0) }, // driving past far too early: ignored
    { lat: 37.09, lon: -94.45, at: at(8, 50) },
    { ...HOME, at: at(9, 10) }, // within grace
    { ...CLINIC, at: at(10, 5) }, // 20 min late for the appointment
  ]
  const { stops, summary } = buildDayStops([trip({ status: "dropping" })], points, DATE, OFFSET)
  assert.deepEqual(stops.map((s) => [s.seq, s.kind]), [[1, "pickup"], [2, "drop"]])
  assert.equal(stops[0].arrivedAt, at(9, 10))
  assert.equal(stops[0].arrivedSource, "gps")
  assert.equal(stops[0].status, "done")
  assert.equal(stops[0].lateMinutes, 0)
  assert.equal(stops[1].status, "arrived") // reached by GPS, not confirmed in the app
  assert.equal(stops[1].lateMinutes, 20)
  assert.deepEqual(summary.pickups, { done: 1, total: 1 })
  assert.deepEqual(summary.drops, { done: 0, total: 1 })
  assert.equal(summary.onTime, 1)
})

test("app-recorded times win; the return leg runs back the other way", () => {
  const t = trip({
    status: "completed",
    legs: [
      { leg: "appt", pickupTime: "09:00", dropTime: "09:45", actualPickup: at(9, 2), actualDrop: at(9, 40) },
      { leg: "return", pickupTime: "11:00", dropTime: null, actualPickup: null, actualDrop: null },
    ],
  })
  const { stops, summary } = buildDayStops([t], [], DATE, OFFSET)
  assert.equal(stops.length, 4)
  assert.equal(stops[0].arrivedSource, "app")
  assert.equal(stops[2].leg, "return")
  assert.deepEqual([stops[2].lat, stops[2].lon], [CLINIC.lat, CLINIC.lon])
  assert.equal(stops[3].address?.line1, "1 Home St")
  assert.equal(summary.done, 4)
})

test("stops from several trips are ordered by time; cancelled and no-show are marked", () => {
  const late = trip({ id: 2, tripNumber: "T2", legs: [{ leg: "appt", pickupTime: "13:00", dropTime: null, actualPickup: null, actualDrop: null }] })
  const early = trip({ id: 3, tripNumber: "T3", noShowAt: at(8, 5), legs: [{ leg: "appt", pickupTime: "08:00", dropTime: null, actualPickup: null, actualDrop: null }] })
  const gone = trip({ id: 4, tripNumber: "T4", status: "cancelled" })
  const { stops, summary } = buildDayStops([late, early, gone], [], DATE, OFFSET)
  assert.deepEqual(
    stops.map((s) => `${s.tripNumber}:${s.kind}:${s.status}`),
    ["T3:pickup:noShow", "T3:drop:cancelled", "T4:pickup:cancelled", "T4:drop:cancelled", "T2:pickup:pending", "T2:drop:pending"]
  )
  assert.equal(summary.total, 3) // cancelled stops don't count
  assert.equal(summary.done, 1) // the no-show is resolved
})
