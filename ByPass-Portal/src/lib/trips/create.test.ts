import { test } from "node:test"
import assert from "node:assert/strict"

import { addressChanged, buildTripInsert, buildTripUpdate, createTripSchema, missingAddressError, randomOtp, serializeLatLon, tripAssignedMessage } from "./create.ts"

const base = {
  passengerId: 7,
  tripDate: "2026-12-14",
  tripTime: "09:30",
  pickUpAddress: { street: "10 Elm St", city: "Springfield", state: "IL", zipcode: "62701" },
  dropOffAddress: { street: "5 Health Way", city: "Springfield", state: "IL", zipcode: "62704" },
}

test("createTripSchema applies the same defaults as the REST API", () => {
  const v = createTripSchema.parse(base)
  assert.equal(v.tripType, "one")
  assert.equal(v.tripWay, "appt")
  assert.equal(v.spaceType, "amb")
  assert.equal(v.wheelChair, false)
  assert.equal(createTripSchema.safeParse({ ...base, tripDate: "14/12/2026" }).success, false)
  assert.equal(createTripSchema.safeParse({ ...base, passengerId: 0 }).success, false)
})

test("buildTripInsert: one-way trip has no return leg and no OTP without a driver", () => {
  const row = buildTripInsert(3, createTripSchema.parse(base), { now: 1765700000123 })
  assert.equal(row.org_id, 3)
  assert.equal(row.trip_number, "BP-000123")
  assert.equal(row.unique_trip_number, "3_BP-000123")
  assert.equal(row.trip_status, "pending")
  assert.equal(row.appointment_date, "2026-12-14")
  assert.equal(row.appointment_time_only, "09:30")
  assert.equal(row.return_trip_date, null)
  assert.equal(row.pick_up_otp, null)
  assert.equal(row.return_pick_up_otp, null)
})

test("buildTripInsert: round trip with a driver gets both OTPs and a return date", () => {
  const v = createTripSchema.parse({ ...base, tripType: "round", driverId: 12, returnTripTime: "13:00", pickupLatlong: { lat: 1.5, lon: 2.5 } })
  const row = buildTripInsert(3, v, { now: 1, rand: () => 0.5 })
  assert.equal(row.return_trip_date, "2026-12-14")
  assert.equal(row.return_trip_time_only, "13:00")
  assert.equal(row.pick_up_otp, "5500")
  assert.equal(row.return_pick_up_otp, "5500")
  assert.equal(row.pickup_latlong, "1.5,2.5")
})

test("helpers", () => {
  assert.equal(serializeLatLon(null), null)
  assert.equal(serializeLatLon("1,2"), "1,2")
  assert.match(randomOtp(), /^\d{4}$/)
  assert.deepEqual(tripAssignedMessage({ tripNumber: "BP-1", date: "2026-12-14", time: "09:30:00", passengerName: "Jo" }), {
    title: "New trip assigned",
    message: "Trip BP-1 for Jo on 2026-12-14 at 09:30 has been assigned to you.",
  })
})

const editInput = (over: Record<string, unknown> = {}) =>
  createTripSchema.parse({
    passengerId: 2,
    driverId: null,
    tripDate: "2026-12-20",
    tripTime: "09:30",
    pickUpAddress: { street: "22 Oak Ave", city: "Austin", state: "TX", zipcode: "78701" },
    dropOffAddress: { street: "500 Medical Pkwy", city: "Austin", state: "TX", zipcode: "78705" },
    ...over,
  })

test("buildTripUpdate moves the date and time and leaves codes alone without a driver", () => {
  const patch = buildTripUpdate(editInput(), { driverId: null, pickUpOtp: null, returnPickUpOtp: null })
  assert.equal(patch.trip_date, "2026-12-20")
  assert.equal(patch.appointment_date, "2026-12-20")
  assert.equal(patch.trip_time_only, "09:30")
  assert.equal(patch.pick_up_otp, null)
  assert.equal(patch.return_trip_date, null)
  assert.equal(patch.return_appointment_time_only, null)
  // Columns the form doesn't edit are not touched.
  assert.equal("trip_status" in patch, false)
  assert.equal("trip_number" in patch, false)
  assert.equal("charges_per_mile" in patch, false)
  assert.equal("pickup_latlong" in patch, false)
})

test("buildTripUpdate keeps existing pickup codes and adds them when a driver is first assigned", () => {
  const kept = buildTripUpdate(editInput({ driverId: 12 }), { driverId: 12, pickUpOtp: "4821", returnPickUpOtp: null })
  assert.equal(kept.pick_up_otp, "4821")
  const added = buildTripUpdate(
    editInput({ driverId: 12, tripType: "round", returnTripTime: "14:00" }),
    { driverId: null, pickUpOtp: null, returnPickUpOtp: null },
    { rand: () => 0.5 }
  )
  assert.match(String(added.pick_up_otp), /^\d{4}$/)
  assert.match(String(added.return_pick_up_otp), /^\d{4}$/)
  assert.equal(added.return_trip_date, "2026-12-20")
  assert.equal(added.return_trip_time_only, "14:00")
  assert.equal("return_appointment_time_only" in added, false)
})

test("buildTripUpdate writes new coordinates only when they were looked up", () => {
  const patch = buildTripUpdate(editInput({ pickupLatlong: { lat: 30.1, lon: -97.7 }, dropLatlong: null }), {
    driverId: null,
    pickUpOtp: null,
    returnPickUpOtp: null,
  })
  assert.equal(patch.pickup_latlong, "30.1,-97.7")
  assert.equal(patch.drop_latlong, null)
})

test("addressChanged ignores case and spacing", () => {
  const a = { street: "22 Oak Ave", city: "Austin", state: "TX", zipcode: "78701" }
  assert.equal(addressChanged(a, { street: " 22  oak ave ", city: "AUSTIN", state: "tx", zipcode: "78701" }), false)
  assert.equal(addressChanged(a, { ...a, street: "24 Oak Ave" }), true)
  assert.equal(addressChanged(null, { street: "" }), false)
})

test("the portal form needs both a pick-up and a drop-off street", () => {
  const full = { street: "1007 E Grand Ave", city: "Des Moines", state: "IA", zipcode: "50319" }
  assert.equal(missingAddressError({ pickUpAddress: full, dropOffAddress: full }), null)
  assert.equal(missingAddressError({ pickUpAddress: full, dropOffAddress: { street: "  ", city: "", state: "", zipcode: "" } }), "Add the drop-off address.")
  assert.equal(missingAddressError({ pickUpAddress: {}, dropOffAddress: full }), "Add the pick-up address.")
})
