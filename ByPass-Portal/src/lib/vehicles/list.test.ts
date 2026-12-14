import { test } from "node:test"
import assert from "node:assert/strict"

import { countVehicles, filterVehicles, parseVehicleFilter } from "./list.ts"

const now = new Date("2026-12-12T12:00:00Z")
const v = (o: Record<string, unknown>) => ({
  name: "Van",
  licensePlate: null,
  vin: null,
  make: null,
  model: null,
  driverName: null,
  driverId: null,
  inActive: false,
  expiration: null,
  ...o,
})

const fleet = [
  v({ name: "Van 12", licensePlate: "ABC123", driverId: 12, driverName: "Riley Driver", expiration: "2027-06-01" }),
  v({ name: "Van 14", expiration: "2026-12-20" }),
  v({ name: "Old Bus", inActive: true, expiration: "2025-01-01" }),
]

test("countVehicles: active fleet excludes inactive; expiring needs 30 days or less", () => {
  assert.deepEqual(countVehicles(fleet, now), { all: 2, assigned: 1, unassigned: 1, expiring: 1, inactive: 1 })
})

test("filterVehicles: search by plate or driver within a filter", () => {
  assert.equal(filterVehicles(fleet, "abc", "all", now)[0].name, "Van 12")
  assert.equal(filterVehicles(fleet, "riley", "unassigned", now).length, 0)
  assert.equal(filterVehicles(fleet, "", "expiring", now)[0].name, "Van 14")
  assert.equal(filterVehicles(fleet, "bus", "all", now).length, 0)
  assert.equal(filterVehicles(fleet, "bus", "inactive", now).length, 1)
})

test("parseVehicleFilter", () => {
  assert.equal(parseVehicleFilter("expiring"), "expiring")
  assert.equal(parseVehicleFilter(["inactive"]), "inactive")
  assert.equal(parseVehicleFilter("x"), "all")
})
