import { test } from "node:test"
import assert from "node:assert/strict"

import { periodDays, pickCurrentVehicle, pickVehiclePaperwork } from "./paperwork.ts"

test("a vehicle shows its newest verified paperwork, else the newest", () => {
  const a = { id: 1, review_status: "verified", updated_at: "2026-11-01T00:00:00Z" }
  const b = { id: 2, review_status: "submitted", updated_at: "2026-12-01T00:00:00Z" }
  const c = { id: 3, review_status: "verified", updated_at: "2026-11-20T00:00:00Z" }
  assert.equal(pickVehiclePaperwork([a, b, c])?.id, 3)
  assert.equal(pickVehiclePaperwork([b])?.id, 2)
  assert.equal(pickVehiclePaperwork([]), null)
})

test("the current vehicle of a driver", () => {
  assert.equal(pickCurrentVehicle([], []), null)
  assert.equal(pickCurrentVehicle([7], []), 7)
  assert.equal(
    pickCurrentVehicle([7, 9], [
      { vehicle_id: 7, assigned_at: "2026-12-01T00:00:00Z" },
      { vehicle_id: 9, assigned_at: "2026-12-10T00:00:00Z" },
    ]),
    9
  )
  assert.equal(pickCurrentVehicle([9, 7], []), 7)
})

test("assignment period length in days", () => {
  const now = new Date("2026-12-12T12:00:00Z")
  assert.equal(periodDays({ assignedAt: "2026-12-02T12:00:00Z", unassignedAt: "2026-12-05T12:00:00Z" }, now), 3)
  assert.equal(periodDays({ assignedAt: "2026-12-10T12:00:00Z", unassignedAt: null }, now), 2)
})
