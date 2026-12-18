import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bookSchema,
  distanceMeters,
  firstName,
  indiaDateTime,
  parseSearch,
  pickupSchema,
  publishSchema,
  quoteSchema,
  rupees,
  sharedPrice,
  toEwkt,
} from "./rides.ts"

const NOW = new Date("2026-12-18T10:00:00Z")
const now = () => NOW
const ahmedabad = { lat: 23.0225, lng: 72.5714, name: "Ahmedabad" }
const vadodara = { lat: 22.3072, lng: 73.1812, name: "Vadodara" }

test("seat price: cap is per km, suggestion is 80% to the nearest ₹10", () => {
  // Design example: 150 km at ₹3/km → cap ₹450, suggested ₹360.
  assert.deepEqual(sharedPrice(150, 300), { capPaise: 45000, suggestedPaise: 36000 })
  // Short trips never go below ₹10.
  assert.deepEqual(sharedPrice(2, 300), { capPaise: 1000, suggestedPaise: 1000 })
  // 112.4 km → cap ₹337.20, 80% = ₹269.76 → ₹270.
  assert.deepEqual(sharedPrice(112.4, 300), { capPaise: 33720, suggestedPaise: 27000 })
})

test("a quote needs two real places, far enough apart, and a departure 15 min to 30 days away", () => {
  const ok = quoteSchema(now).safeParse({ from: ahmedabad, to: vadodara, departAt: "2026-12-19T03:30:00Z" })
  assert.ok(ok.success)
  const soon = quoteSchema(now).safeParse({ from: ahmedabad, to: vadodara, departAt: "2026-12-18T10:10:00Z" })
  assert.equal(soon.error?.issues[0].message, "Choose a departure at least 15 minutes from now.")
  assert.equal(quoteSchema(now).safeParse({ from: ahmedabad, to: vadodara, departAt: "2027-02-01T03:30:00Z" }).success, false)
  const same = quoteSchema(now).safeParse({ from: ahmedabad, to: { ...ahmedabad, name: "Also Ahmedabad" }, departAt: "2026-12-19T03:30:00Z" })
  assert.equal(same.error?.issues[0].message, "The start and the destination are too close.")
})

test("publishing checks the price floor and the seat count", () => {
  const base = { quoteId: "8b0e3c1e-2f1a-4c55-9a51-0d6d3b6d2b11", departAt: "2026-12-19T03:30:00Z", seats: 3, pricePerSeatPaise: 25000 }
  assert.ok(publishSchema(now).safeParse(base).success)
  assert.equal(publishSchema(now).safeParse({ ...base, pricePerSeatPaise: 500 }).error?.issues[0].message, "The lowest price is ₹10 a seat.")
  assert.equal(publishSchema(now).safeParse({ ...base, seats: 0 }).success, false)
})

test("search parameters", () => {
  const ok = parseSearch(new URLSearchParams("fromLat=23.02&fromLng=72.57&toLat=22.30&toLng=73.18&date=2026-12-19&seats=2"))
  assert.deepEqual(ok, { from: { lat: 23.02, lng: 72.57 }, to: { lat: 22.3, lng: 73.18 }, date: "2026-12-19", seats: 2 })
  assert.deepEqual(parseSearch(new URLSearchParams("fromLat=23&fromLng=72&toLat=22&toLng=73&date=2026-12-19")).valueOf(), {
    from: { lat: 23, lng: 72 }, to: { lat: 22, lng: 73 }, date: "2026-12-19", seats: 1,
  })
  assert.ok("error" in parseSearch(new URLSearchParams("fromLat=&fromLng=72&toLat=22&toLng=73&date=2026-12-19")))
  assert.ok("error" in parseSearch(new URLSearchParams("fromLat=23&fromLng=72&toLat=22&toLng=73&date=19-12-2026")))
  assert.ok("error" in parseSearch(new URLSearchParams("fromLat=23&fromLng=72&toLat=22&toLng=73&date=2026-12-19&seats=5")))
})

test("booking and pickup inputs", () => {
  assert.deepEqual(bookSchema.parse({ seats: 2 }), { seats: 2, paymentMethod: "cash" })
  assert.equal(bookSchema.safeParse({ seats: 5 }).success, false)
  assert.ok(pickupSchema.safeParse({ otp: "0427" }).success)
  assert.equal(pickupSchema.safeParse({ otp: "427" }).success, false)
})

test("helpers", () => {
  const km = distanceMeters(ahmedabad, vadodara) / 1000
  assert.ok(km > 100 && km < 105, `Ahmedabad–Vadodara straight line is ~102 km, got ${km}`)
  assert.equal(toEwkt({ lat: 23.02, lng: 72.57 }), "SRID=4326;POINT(72.57 23.02)")
  assert.equal(rupees(13200), "₹132")
  assert.equal(rupees(13250), "₹132.50")
  assert.equal(firstName("  Neha  Patel "), "Neha")
  assert.match(indiaDateTime("2026-12-19T03:30:00Z"), /19 Dec.*9:00/)
})
