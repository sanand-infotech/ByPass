import assert from "node:assert/strict"
import { test } from "node:test"

import { isUrgentTicket, officeStatus, ticketDetailRows } from "./format.ts"

test("payment ticket rows match what the driver app shows", () => {
  const rows = ticketDetailRows(
    {
      issue: "wrong_amount",
      trip_label: "Trip 82 · Wed, 9 Dec · DARNELL DAIL",
      expected_amount: "5.00",
      received_amount: "3",
    },
    842
  )
  assert.deepEqual(rows, [
    { label: "Issue", value: "Amount is wrong" },
    { label: "Trip", value: "Trip 82 · Wed, 9 Dec · DARNELL DAIL" },
    { label: "Expected", value: "$5.00" },
    { label: "Received", value: "$3" },
  ])
})

test("trip falls back to the trip number, then the id", () => {
  assert.equal(ticketDetailRows({}, 7, "Trip 82_X")[0].value, "Trip 82_X")
  assert.equal(ticketDetailRows({}, 7)[0].value, "#7")
  assert.deepEqual(ticketDetailRows(null, null), [])
})

test("unknown codes are shown as-is and amounts keep an existing $", () => {
  const rows = ticketDetailRows({ issue: "something_new", expected_amount: "$9" }, null)
  assert.equal(rows[0].value, "something_new")
  assert.equal(rows[1].value, "$9")
})

test("office status wording", () => {
  assert.equal(officeStatus("open").needsOffice, true)
  assert.equal(officeStatus("replied").label, "Driver replied")
  assert.equal(officeStatus("answered").label, "Office replied")
  assert.equal(officeStatus("closed").needsOffice, false)
})

test("driver emergency and vehicle change tickets show their fields", () => {
  const emergency = {
    request: "trip_emergency",
    emergency: "breakdown",
    urgent: "true",
    trip_label: "Trip UR-1001",
    passenger_on_board: "true",
    needs_replacement_vehicle: "true",
    location: "37.78360,-122.41005",
  }
  const rows = Object.fromEntries(ticketDetailRows(emergency, 5).map((r) => [r.label, r.value]))
  assert.equal(rows["Request"], "Urgent help on a trip")
  assert.equal(rows["What happened"], "Vehicle broke down")
  assert.equal(rows["Passenger on board"], "Yes")
  assert.equal(rows["Replacement vehicle"], "Needed")
  assert.equal(rows["Driver location"], "37.78360,-122.41005")
  assert.equal(rows["Trip"], "Trip UR-1001")
  assert.equal(isUrgentTicket(emergency), true)

  const change = { request: "vehicle_change", reason: "capacity", current_vehicle: "7ABC123 · Toyota Sienna" }
  const changeRows = Object.fromEntries(ticketDetailRows(change, null).map((r) => [r.label, r.value]))
  assert.equal(changeRows["Request"], "A different vehicle")
  assert.equal(changeRows["Reason"], "Wrong size or no wheelchair access")
  assert.equal(changeRows["Current vehicle"], "7ABC123 · Toyota Sienna")
  assert.equal(isUrgentTicket(change), false)
  assert.equal(isUrgentTicket(null), false)
})

test("trip and passenger rows link when the viewer may open them", () => {
  const rows = ticketDetailRows({ passenger_name: "Pat" }, 42, "Trip 9", { trips: true, passengers: true, passengerId: 7 })
  assert.deepEqual(rows, [
    { label: "Trip", value: "Trip 9", href: "/trips?range=all&trip=42" },
    { label: "Passenger", value: "Pat", href: "/passengers/7" },
  ])
  const plain = ticketDetailRows({}, 42, null, { trips: false, passengers: false, passengerId: 7 })
  assert.deepEqual(plain, [
    { label: "Trip", value: "#42" },
    { label: "Passenger", value: "Passenger #7" },
  ])
})
