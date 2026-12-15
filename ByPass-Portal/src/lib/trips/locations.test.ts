import { test } from "node:test"
import assert from "node:assert/strict"

import { addressQuery, pointLooksWrong, samePlace } from "./locations.ts"

test("India (default): points in India are kept; points abroad, missing or 0,0 are re-checked", () => {
  assert.equal(pointLooksWrong("19.0760,72.8777"), false) // Mumbai
  assert.equal(pointLooksWrong("12.9716,77.5946"), false) // Bengaluru
  assert.equal(pointLooksWrong("11.6234,92.7265"), false) // Port Blair
  assert.equal(pointLooksWrong("41.5911,-93.6037"), true) // Des Moines
  assert.equal(pointLooksWrong("0,0"), true)
  assert.equal(pointLooksWrong(null), true)
  assert.equal(pointLooksWrong("garbage"), true)
})

test("US: US points are kept, points in India are re-checked", () => {
  assert.equal(pointLooksWrong("41.5911,-93.6037", "US"), false)
  assert.equal(pointLooksWrong("21.3069,-157.8583", "us"), false) // Honolulu
  assert.equal(pointLooksWrong("19.0760,72.8777", "US"), true)
})

test("a country without bounds, or none: only missing points are re-checked", () => {
  assert.equal(pointLooksWrong("48.8566,2.3522", "FR"), false)
  assert.equal(pointLooksWrong("48.8566,2.3522", null), false)
  assert.equal(pointLooksWrong(null, "FR"), true)
})

test("the lookup text needs a street", () => {
  assert.equal(addressQuery({ street: "12 MG Road", city: "Bengaluru", state: "KA", zipcode: "560001" }), "12 MG Road, Bengaluru, KA 560001")
  assert.equal(addressQuery({ street: "", city: "Bengaluru" }), "")
  assert.equal(addressQuery(null), "")
})

test("samePlace matches points within about a kilometre, and never a missing point", () => {
  assert.equal(samePlace("6.5244,3.3792", "6.5249,3.3790"), true)
  assert.equal(samePlace("6.5244,3.3792", "6.6244,3.3792"), false)
  assert.equal(samePlace(null, "6.5244,3.3792"), false)
})
