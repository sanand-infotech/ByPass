import { test } from "node:test"
import assert from "node:assert/strict"
import { availabilitySchema, estimateSchema, etaPickupMinutes, isTripPhotoPath, messageSchema, parcelFare, parcelSpecSchema, quickFare, receiverSchema, requestSchema, tripPhotoPath } from "./quick.ts"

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

test("parcel fare adds the size surcharge, rounded up to the rupee", () => {
  const rule = { base_paise: 3000, per_km_paise: 1200, per_min_paise: 100, minimum_paise: 5000, parcel_medium_paise: 2000, parcel_large_paise: 4050 }
  const small = quickFare(rule, 6.79, 10) // 3000 + 8148 + 1000 = 12148 → ₹122
  assert.equal(small, 12200)
  assert.equal(parcelFare(rule, 6.79, 10, "small"), 12200)
  assert.equal(parcelFare(rule, 6.79, 10, "medium"), 14200)
  assert.equal(parcelFare(rule, 6.79, 10, "large"), 16300) // ₹40.50 surcharge → ₹41
  assert.equal(parcelFare({ ...rule, parcel_medium_paise: null, parcel_large_paise: null }, 6.79, 10, "large"), 12200)
})

test("parcel estimate needs size and weight; receiver phone is normalised", () => {
  const place = (lat: number, lng: number) => ({ lat, lng, name: "X" })
  assert.equal(estimateSchema.safeParse({ pickup: place(23.0225, 72.5714), drop: place(23.05, 72.53), kind: "parcel" }).success, false)
  assert.equal(
    estimateSchema.safeParse({ pickup: place(23.0225, 72.5714), drop: place(23.05, 72.53), kind: "parcel", parcel: { size: "small", weightKg: 2 } }).success,
    true,
  )
  assert.equal(parcelSpecSchema.safeParse({ size: "small", weightKg: 51 }).success, false)
  const ok = receiverSchema.safeParse({ receiverName: "Ravi", receiverPhone: "98765 43210", contents: "Documents", receiverEmail: "" })
  assert.equal(ok.success, true)
  if (ok.success) {
    assert.equal(ok.data.receiverPhone, "+919876543210")
    assert.equal(ok.data.receiverEmail, undefined)
  }
  assert.equal(receiverSchema.safeParse({ receiverName: "Ravi", receiverPhone: "12345", contents: "Documents" }).success, false)
})

test("trip photo paths are tied to the request", () => {
  const path = tripPhotoPath(33, "delivery_photo", "image/jpeg", "a".repeat(24))
  assert.equal(path, `requests/33/delivery-${"a".repeat(24)}.jpg`)
  assert.equal(isTripPhotoPath(33, path), true)
  assert.equal(isTripPhotoPath(34, path), false)
  assert.equal(isTripPhotoPath(33, "requests/33/../34/delivery-aaaaaaaaaaaaaaaaaaaaaaaa.jpg"), false)
  assert.equal(isTripPhotoPath(33, null), false)
})

test("chat messages: text, quick replies from the list, locations with coordinates", () => {
  assert.equal(messageSchema.safeParse({ body: "Gate 2" }).success, true)
  assert.equal(messageSchema.safeParse({ body: "   " }).success, false)
  assert.equal(messageSchema.safeParse({ kind: "quick_reply", body: "I'm here" }).success, true)
  assert.equal(messageSchema.safeParse({ kind: "quick_reply", body: "Send money" }).success, false)
  assert.equal(messageSchema.safeParse({ kind: "location", lat: 23.02, lng: 72.57 }).success, true)
  assert.equal(messageSchema.safeParse({ kind: "location" }).success, false)
})
