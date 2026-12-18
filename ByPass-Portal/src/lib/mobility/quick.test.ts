import { test } from "node:test"
import assert from "node:assert/strict"
import { availabilitySchema, estimateSchema, etaPickupMinutes, quickFare, requestSchema } from "./quick.ts"

const auto = { base_paise: 3000, per_km_paise: 1200, per_min_paise: 150, minimum_paise: 4000 }

test("fare follows the design example: auto, 6.2 km, 18 min is ₹132", () => {
  assert.equal(quickFare(auto, 6.2, 18), 13200)
})

test("short trips pay the minimum, and fares round up to the rupee", () => {
  assert.equal(quickFare(auto, 0.3, 1), 4000)
  assert.equal(quickFare({ ...auto, minimum_paise: 0 }, 1, 1), 4400) // 3000 + 1200 + 150 = 4350 -> ₹44
  assert.equal(quickFare({ ...auto, minimum_paise: 0 }, 1, 0), 4200) // exactly ₹42 stays ₹42
})

test("pickup ETA from the nearest pilot", () => {
  assert.equal(etaPickupMinutes(null), null)
  assert.equal(etaPickupMinutes(100), 2)
  assert.equal(etaPickupMinutes(2000), 10) // 2.8 km at 20 km/h = 8.4 -> 9, +1
})

test("estimate needs two points at least 300 m apart", () => {
  const a = { lat: 22.9917, lng: 72.3817, name: "Sanand Circle" }
  assert.equal(estimateSchema.safeParse({ pickup: a, drop: { ...a, lat: 22.992 } }).success, false)
  assert.equal(estimateSchema.safeParse({ pickup: a, drop: { lat: 23.0258, lng: 72.5074, name: "Iscon" } }).success, true)
})

test("request and availability input", () => {
  assert.equal(requestSchema.safeParse({ quoteId: "x", vehicleType: "auto" }).success, false)
  const ok = requestSchema.parse({ quoteId: "6b81d03b-93b0-4d87-b02b-6baa93074ace", vehicleType: "auto" })
  assert.equal(ok.paymentMethod, "cash")
  assert.equal(availabilitySchema.safeParse({}).success, false)
  assert.equal(availabilitySchema.safeParse({ online: true }).success, true)
})
