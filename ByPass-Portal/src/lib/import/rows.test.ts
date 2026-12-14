import { test } from "node:test"
import assert from "node:assert/strict"

import {
  cleanRow,
  duplicateTripNumbers,
  isValidPhone,
  isValidTime,
  PASSENGER_COLUMNS,
  rowIssues,
  TRIP_COLUMNS,
} from "./rows.ts"

const trip = {
  tripNumber: "10042A",
  tripDate: "2026-12-08",
  name: "Jane Doe",
  memberPhone: "+15551234567",
  street: "120 Main St",
  city: "Austin",
  state: "TX",
  zipcode: "78701",
  dropStreet: "500 Medical Pkwy",
  dropCity: "Austin",
  dropState: "TX",
  dropZipcode: "78705",
  pickupTime: "08:30",
  appointmentTime: "9:00 AM",
  destinationName: "City Clinic",
  destinationPhone: "",
}

test("a complete trip row has no issues", () => {
  assert.deepEqual(rowIssues(trip, TRIP_COLUMNS), {})
})

test("missing and malformed trip fields are flagged per column", () => {
  const issues = rowIssues(
    { ...trip, tripNumber: " ", tripDate: "12/08/2026", pickupTime: "25:00", memberPhone: "call me" },
    TRIP_COLUMNS
  )
  assert.equal(issues.tripNumber, "Trip # is required")
  assert.equal(issues.tripDate, "Use YYYY-MM-DD")
  assert.equal(issues.pickupTime, "Use HH:MM or h:mm AM/PM")
  assert.equal(issues.memberPhone, "Not a phone number")
  assert.equal(issues.city, undefined)
})

test("optional passenger fields are only checked when filled", () => {
  const base = { name: "Jo", phone: "555 123 4567", street: "", city: "", state: "", zipcode: "", email: "", dob: "" }
  assert.deepEqual(rowIssues(base, PASSENGER_COLUMNS), {})
  const bad = rowIssues({ ...base, email: "jo@", dob: "2026-02-30" }, PASSENGER_COLUMNS)
  assert.equal(bad.email, "Not an email address")
  assert.equal(bad.dob, "Use YYYY-MM-DD")
})

test("time and phone rules", () => {
  assert.ok(isValidTime("8:30"))
  assert.ok(isValidTime("12:05 pm"))
  assert.ok(!isValidTime("13:00 PM"))
  assert.ok(!isValidTime("8.30"))
  assert.ok(isValidPhone("(555) 123-4567"))
  assert.ok(!isValidPhone("12345"))
})

test("cleanRow trims and duplicateTripNumbers ignores case", () => {
  assert.deepEqual(cleanRow({ a: "  x ", b: undefined }), { a: "x", b: undefined })
  assert.deepEqual([...duplicateTripNumbers([{ tripNumber: "1A" }, { tripNumber: "1a " }, { tripNumber: "1B" }])], ["1A"])
})
