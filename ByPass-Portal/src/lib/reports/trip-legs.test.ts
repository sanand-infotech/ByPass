import { test } from "node:test"
import assert from "node:assert/strict"

import { addressText, imageMime, legSignature, reportLegs, vinTail, type ReportLeg, type ReportLegInput, legGaps, tripVerified } from "./trip-legs.ts"

const base: ReportLegInput = {
  tripType: "round",
  pickUpAddress: { street: "1 Home St", city: "Springfield", state: "IL", zipcode: "62701" },
  dropOffAddress: { street: "2 Clinic Rd", city: "Springfield", state: "IL", zipcode: "62702" },
  tripTime: "08:30:00",
  appointmentTime: "09:00:00",
  returnTripTime: "13:00:00",
  returnAppointmentTime: null,
  tripDate: "2026-12-14",
  returnTripDate: null,
  mileage: { pickup: { miles: 6.2, miles_covered: 6.5 }, return: { miles: 6.2, milesCovered: 7 } },
  actualTime: { pickup: { pickup: "2026-12-14T14:32:00Z", drop: "2026-12-14T14:55:00Z" }, return: { pickup: 1797278400000 } },
  signatureTimestamp: { pickup: "2026-12-14T14:33:00Z", return: null },
  hasApptSign: true,
  hasReturnSign: false,
}

test("a round trip has an outbound and a reversed return leg", () => {
  const [out, back] = reportLegs(base)
  assert.equal(out.kind, "outbound")
  assert.equal(out.from, "1 Home St, Springfield, IL, 62701")
  assert.equal(back.from, "2 Clinic Rd, Springfield, IL, 62702")
  assert.equal(back.to, "1 Home St, Springfield, IL, 62701")
  assert.equal(back.pickupTime, "13:00:00")
  assert.equal(back.date, "2026-12-14")
  assert.deepEqual([out.miles, out.milesCovered, back.miles, back.milesCovered], [6.2, 6.5, 6.2, 7])
  assert.equal(out.actualPickup, "2026-12-14T14:32:00.000Z")
  assert.equal(back.actualPickup, new Date(1797278400000).toISOString())
  assert.equal(back.actualDropoff, null)
  assert.equal(out.signature, "appt")
  assert.equal(back.signature, null)
})

test("one-way trips read the signature the apps write to return_sign", () => {
  const one = { ...base, tripType: "one", hasApptSign: false, hasReturnSign: true, signatureTimestamp: { return: "2026-12-14T14:33:00Z" } }
  const legs = reportLegs(one)
  assert.equal(legs.length, 1)
  assert.equal(legs[0].signature, "return")
  assert.equal(legs[0].verifiedAt, "2026-12-14T14:33:00.000Z")
  // Older clients wrote it to appt_sign.
  assert.equal(legSignature({ ...one, hasReturnSign: false, hasApptSign: true }, "outbound").signature, "appt")
  // E-verified without a drawing.
  const ev = legSignature({ ...one, hasReturnSign: false }, "outbound")
  assert.equal(ev.signature, null)
  assert.equal(ev.verifiedAt, "2026-12-14T14:33:00.000Z")
})

test("helpers", () => {
  assert.equal(addressText(null), "—")
  assert.equal(addressText({ street: "null", city: "Springfield" }), "Springfield")
  assert.equal(imageMime([0x89, 0x50, 0x4e, 0x47, 1]), "image/png")
  assert.equal(imageMime([0xff, 0xd8, 0, 0]), "image/jpeg")
  assert.equal(imageMime([1, 2, 3, 4]), null)
  assert.equal(vinTail("1hgcm82633a004352"), "004352")
  assert.equal(vinTail("  "), null)
})

test("a trip is verified only when every leg has times and a signature", () => {
  const leg = (over: Partial<ReportLeg>): ReportLeg => ({
    kind: "outbound", date: "2026-12-14", pickupTime: "08:30", appointmentTime: null, from: "A", to: "B",
    miles: 1, milesCovered: 1, actualPickup: "2026-12-14T14:32:00Z", actualDropoff: "2026-12-14T14:55:00Z",
    signature: "appt", verifiedAt: null, ...over,
  })
  assert.deepEqual(legGaps(leg({})), [])
  assert.deepEqual(legGaps(leg({ signature: null, verifiedAt: "2026-12-14T14:56:00Z" })), [])
  assert.deepEqual(legGaps(leg({ actualDropoff: null, signature: null })), ["drop-off time", "passenger signature"])
  assert.equal(tripVerified("completed", [leg({}), leg({ kind: "return", signature: null, verifiedAt: "x" })]), true)
  assert.equal(tripVerified("completed", [leg({}), leg({ kind: "return", actualPickup: null })]), false)
  assert.equal(tripVerified("pickedUp", [leg({})]), false)
  assert.equal(tripVerified("completed", []), false)
})
