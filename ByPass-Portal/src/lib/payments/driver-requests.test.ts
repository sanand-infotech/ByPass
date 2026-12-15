import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { checkEarlySettlement, confirmedLineFor, type RequestRunItem, type RequestTrip } from "./driver-requests.ts"

const trips: RequestTrip[] = [
  { id: 1, driver_id: 7, trip_status: "completed" },
  { id: 2, driver_id: 7, trip_status: "completed" },
  { id: 3, driver_id: 8, trip_status: "completed" },
  { id: 4, driver_id: 7, trip_status: "pickedUp" },
]
const item = (trip_id: number, net: number, paid = 0, is_paid = false): RequestRunItem => ({ trip_id, driver_id: 7, net_amount: net, paid_amount: paid, is_paid })

describe("checkEarlySettlement", () => {
  it("recomputes the amount when every trip has a pay line", () => {
    const r = checkEarlySettlement({ driverId: 7, tripIds: [1, 2], requestedAmount: 55, trips, runItems: [item(1, 30), item(2, 25.5, 0.5)] })
    assert.deepEqual(r, { ok: true, amount: 55, verified: true, outstanding: { 1: 30, 2: 25 }, estimatedTripIds: [] })
  })

  it("rejects asking for more than the pay lines owe", () => {
    const r = checkEarlySettlement({ driverId: 7, tripIds: [1], requestedAmount: 500, trips, runItems: [item(1, 30)] })
    assert.equal(r.ok === false && r.code, "amount_mismatch")
  })

  it("keeps the driver's estimate for trips not in a pay run yet, flagged unverified", () => {
    const r = checkEarlySettlement({ driverId: 7, tripIds: [1, 2], requestedAmount: 70, trips, runItems: [item(1, 30)] })
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.verified, false)
      assert.deepEqual(r.estimatedTripIds, [2])
      assert.equal(r.amount, 70)
    }
  })

  it("refuses another driver's trip, an unfinished trip, a paid trip and duplicates", () => {
    assert.equal((checkEarlySettlement({ driverId: 7, tripIds: [3], requestedAmount: 10, trips, runItems: [] }) as { code: string }).code, "forbidden")
    assert.equal((checkEarlySettlement({ driverId: 7, tripIds: [99], requestedAmount: 10, trips, runItems: [] }) as { code: string }).code, "forbidden")
    assert.equal((checkEarlySettlement({ driverId: 7, tripIds: [4], requestedAmount: 10, trips, runItems: [] }) as { code: string }).code, "invalid_state")
    assert.equal((checkEarlySettlement({ driverId: 7, tripIds: [1], requestedAmount: 10, trips, runItems: [item(1, 30, 30, true)] }) as { code: string }).code, "already_paid")
    assert.equal((checkEarlySettlement({ driverId: 7, tripIds: [1, 1], requestedAmount: 10, trips, runItems: [] }) as { code: string }).code, "invalid_request")
  })

  it("requires a positive amount", () => {
    assert.equal(checkEarlySettlement({ driverId: 7, tripIds: [1], requestedAmount: 0, trips, runItems: [] }).ok, false)
  })
})

describe("confirmedLineFor", () => {
  it("uses the database line, never the client's amount", () => {
    assert.deepEqual(confirmedLineFor({ id: 5, ...item(1, 42.129) }, { driverId: 7, tripId: 1 }), { id: 5, amount: 42.13 })
  })

  it("ignores a line for another trip or driver", () => {
    assert.equal(confirmedLineFor({ id: 5, ...item(2, 10) }, { driverId: 7, tripId: 1 }), null)
    assert.equal(confirmedLineFor({ id: 5, ...item(1, 10), driver_id: 8 }, { driverId: 7, tripId: 1 }), null)
    assert.equal(confirmedLineFor(null, { driverId: 7, tripId: 1 }), null)
  })
})
