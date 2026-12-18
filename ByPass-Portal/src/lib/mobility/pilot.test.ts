import { test } from "node:test"
import assert from "node:assert/strict"
import {
  addDocumentSchema,
  documentPath,
  isOwnDocumentPath,
  missingDocuments,
  pilotOnboardingSchema,
  todayInIndia,
  uploadRequestSchema,
} from "./pilot.ts"

const ID = "6f1c2d3e-0000-4000-8000-000000000001"
const valid = {
  licenceNumber: "gj01 2020 0012345",
  licenceExpiry: "2030-05-01",
  vehicle: { type: "auto", make: " Bajaj ", model: "RE", colour: "Green", registration: "gj 01 ab-1234", seats: 3 },
}

test("pilot details are normalised", () => {
  const r = pilotOnboardingSchema("2026-12-18").safeParse(valid)
  assert.ok(r.success)
  assert.equal(r.data.licenceNumber, "GJ0120200012345")
  assert.equal(r.data.vehicle.registration, "GJ01AB1234")
  assert.equal(r.data.vehicle.make, "Bajaj")
})

test("an expired licence, a bad registration and too many seats are refused", () => {
  const schema = pilotOnboardingSchema("2026-12-18")
  const expired = schema.safeParse({ ...valid, licenceExpiry: "2026-12-18" })
  assert.equal(expired.success, false)
  assert.equal(expired.error?.issues[0].message, "Your driving licence has expired.")
  assert.equal(schema.safeParse({ ...valid, vehicle: { ...valid.vehicle, registration: "GJ1" } }).success, false)
  const seats = schema.safeParse({ ...valid, vehicle: { ...valid.vehicle, type: "bike", seats: 2 } })
  assert.equal(seats.success, false)
  assert.equal(seats.error?.issues[0].message, "That number of seats isn't possible for this vehicle.")
})

test("today is taken in India", () => {
  // 20:00 UTC on 18 Dec is already 19 Dec in India.
  assert.equal(todayInIndia(new Date("2026-12-18T20:00:00Z")), "2026-12-19")
})

test("uploads are JPG, PNG or PDF only", () => {
  assert.ok(uploadRequestSchema.safeParse({ kind: "photo", contentType: "image/jpeg" }).success)
  const r = uploadRequestSchema.safeParse({ kind: "photo", contentType: "image/gif" })
  assert.equal(r.success, false)
  assert.equal(r.error?.issues[0].message, "Upload a JPG, PNG or PDF file.")
  assert.equal(addDocumentSchema.safeParse({ kind: "selfie", path: "x" }).success, false)
})

test("a document path must be the caller's own and for the same document", () => {
  const path = documentPath(ID, "vehicle_rc", "application/pdf", "a1b2c3d4e5f6")
  assert.equal(path, `${ID}/vehicle_rc-a1b2c3d4e5f6.pdf`)
  assert.ok(isOwnDocumentPath(ID, "vehicle_rc", path))
  assert.equal(isOwnDocumentPath(ID, "insurance", path), false)
  assert.equal(isOwnDocumentPath("someone-else", "vehicle_rc", path), false)
  assert.equal(isOwnDocumentPath(ID, "vehicle_rc", `${ID}/vehicle_rc-../../x.pdf`), false)
})

test("missing documents follow pilot_submit: vehicle papers must be for the active vehicle", () => {
  assert.deepEqual(missingDocuments([], 7), ["driving_licence", "photo", "vehicle_rc", "insurance"])
  const docs = [
    { kind: "driving_licence", vehicleId: null, status: "approved" },
    { kind: "photo", vehicleId: null, status: "rejected" },
    { kind: "vehicle_rc", vehicleId: 6, status: "pending" },
    { kind: "insurance", vehicleId: 7, status: "pending" },
  ] as const
  assert.deepEqual(missingDocuments([...docs], 7), ["photo", "vehicle_rc"])
})
