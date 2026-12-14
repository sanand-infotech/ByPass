import { test } from "node:test"
import assert from "node:assert/strict"

import { presentText, tripLegs } from "./legs.ts"

const home = { street: "1246 FAIRMOUNT AVE", city: "COUNCIL BLUFFS", state: "IA", zipcode: "51503" }
const clinic = { street: "612 S MAIN ST", city: "COUNCIL BLUFFS", state: "IA", zipcode: "51503" }

test("a one-way trip has a single leg", () => {
  const legs = tripLegs({
    tripType: "one",
    pickUpAddress: home,
    dropOffAddress: clinic,
    tripTimeOnly: "07:00:00",
    appointmentTimeOnly: "07:30:00",
    returnTripTimeOnly: "12:00:00",
  })
  assert.equal(legs.length, 1)
  assert.deepEqual([legs[0].from, legs[0].to], [home, clinic])
})

test("a round trip adds the return leg from the destination back home", () => {
  const legs = tripLegs({
    tripType: "round",
    pickUpAddress: home,
    dropOffAddress: clinic,
    tripTimeOnly: "07:00:00",
    appointmentTimeOnly: "07:30:00",
    returnTripTimeOnly: null,
    returnAppointmentTimeOnly: null,
    tripDate: "2026-12-11",
    returnPickupComment: "null",
    returnDropOffComment: "Ring the bell",
  })
  assert.equal(legs.length, 2)
  const [out, back] = legs
  assert.equal(out.kind, "outbound")
  assert.equal(back.kind, "return")
  assert.deepEqual([back.from, back.to], [clinic, home])
  assert.equal(back.pickupTime, null) // Will Call
  assert.equal(back.date, "2026-12-11")
  assert.equal(back.pickupComment, null)
  assert.equal(back.dropOffComment, "Ring the bell")
})

test("the return leg uses its own date when the return is on another day", () => {
  const [, back] = tripLegs({
    tripType: "round",
    pickUpAddress: home,
    dropOffAddress: clinic,
    tripTimeOnly: null,
    appointmentTimeOnly: null,
    tripDate: "2026-12-11",
    returnTripDate: "2026-12-12",
  })
  assert.equal(back.date, "2026-12-12")
})

test("presentText drops empty and stringified nulls", () => {
  assert.equal(presentText("null"), null)
  assert.equal(presentText(" NULL "), null)
  assert.equal(presentText("undefined"), null)
  assert.equal(presentText(""), null)
  assert.equal(presentText(null), null)
  assert.equal(presentText("AUTH-123"), "AUTH-123")
})
