import { test } from "node:test"
import assert from "node:assert/strict"

import { parseLocation, trackingStage, type TrackingRow } from "./stage.ts"

const base: TrackingRow = { trip_status: "pending", trip_type: "one", appt_completed: false, driver_first_name: null, pickup_time: "09:15:00", return_pickup_time: null }

test("trackingStage walks through the ride", () => {
  assert.equal(trackingStage(base).headline, "Pickup at 9:15 AM")
  assert.equal(trackingStage({ ...base, driver_first_name: "Riley" }).headline, "Riley will pick you up at 9:15 AM")
  assert.equal(trackingStage({ ...base, trip_status: "started", driver_first_name: "Riley" }).step, 2)
  assert.equal(trackingStage({ ...base, trip_status: "pickedUp" }).step, 3)
  assert.equal(trackingStage({ ...base, trip_status: "completed" }).step, 4)
  const c = trackingStage({ ...base, trip_status: "cancelled" })
  assert.equal(c.cancelled, true)
  assert.equal(c.step, -1)
})

test("trackingStage: will call and the return leg", () => {
  assert.equal(trackingStage({ ...base, pickup_time: null }).headline, "Waiting for your call")
  const back = trackingStage({ ...base, trip_type: "round", appt_completed: true, return_pickup_time: null, driver_first_name: "Riley" })
  assert.equal(back.leg, "return")
  assert.equal(back.headline, "Call us when you're ready to go home")
  assert.equal(trackingStage({ ...base, trip_type: "round", appt_completed: true, return_pickup_time: "13:00", driver_first_name: "Riley" }).headline, "Riley will pick you up at 1:00 PM")
})

test("parseLocation", () => {
  assert.deepEqual(parseLocation("39.78, -89.65"), { lat: 39.78, lon: -89.65 })
  assert.equal(parseLocation("0,0"), null)
  assert.equal(parseLocation(null), null)
  assert.equal(parseLocation("100,5"), null)
})
