import { test } from "node:test"
import assert from "node:assert/strict"

import { splitAddress } from "./stadia-mappers.ts"
import { addressInTypedTown, townFrom } from "./typed-town.ts"

const result = (name: string, formattedAddress: string, city: string, over = {}) => ({
  placeId: name, name, formattedAddress, city, lat: 18.5, lon: 73.8, street: name, county: "", state: "MH", zipcode: "", country: "India", ...over,
})

test("a street in the typed town or area counts; one elsewhere in the state doesn't", () => {
  const typed = splitAddress("12 Karve Road, Kothrud, Pune, Maharashtra 411038")!
  assert.equal(addressInTypedTown(result("Karve Road", "Karve Road, Kothrud, Pune, Maharashtra, 411038, India", "Pune"), typed), true)
  assert.equal(addressInTypedTown(result("Karve Road", "Karve Road, Nashik, Maharashtra, India", "Nashik"), typed), false)
  // Whole words only: Punewadi isn't Pune.
  assert.equal(addressInTypedTown(result("Karve Road", "Karve Road, Punewadi, Maharashtra, India", "Punewadi"), typed), false)
  assert.equal(addressInTypedTown(result("X", "X, Goa, India", "Panaji"), splitAddress("1 Beach Road, Goa")!), true)
})

test("the town keeps the street, area and PIN code as typed", () => {
  const typed = splitAddress("12 Gully No 4, Kothrud, Pune, Maharashtra 411038")!
  const town = townFrom([result("Satara", "Satara, Maharashtra, India", "Satara"), result("Pune", "Pune, Maharashtra, India", "Pune")], typed)
  assert.equal(town?.street, "12 Gully No 4, Kothrud")
  assert.equal(town?.city, "Pune")
  assert.equal(town?.zipcode, "411038")
  assert.equal(town?.approximate, true)
  assert.equal(townFrom([result("Satara", "Satara, Maharashtra, India", "Satara")], typed), null)
})
