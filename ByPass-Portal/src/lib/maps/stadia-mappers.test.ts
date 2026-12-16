import { test } from "node:test"
import assert from "node:assert/strict"

import { decodePolyline, encodePolyline } from "../ola-maps/polyline.ts"
import { mapPeliasPredictions, mapPeliasResults, mapValhallaMatrix, mapValhallaRoute, preferHomeCountry, splitAddress, inTypedPlace, townQueries, townResult } from "./stadia-mappers.ts"

// Shapes from Stadia's geocoding (Pelias GeoJSON) and routing (Valhalla) responses.
const capitol = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [-93.6037, 41.5911] },
  properties: {
    gid: "openaddresses:address:us/ia/polk:abc",
    label: "1007 E Grand Ave, Des Moines, IA, USA",
    name: "1007 E Grand Ave",
    housenumber: "1007",
    street: "E Grand Ave",
    postalcode: "50319",
    locality: "Des Moines",
    county: "Polk County",
    region: "Iowa",
    region_a: "IA",
    country: "United States",
    country_a: "USA",
  },
}

test("a Pelias address becomes a portal geocode result with a two-letter state", () => {
  const [r] = mapPeliasResults({ features: [capitol] })
  assert.equal(r.formattedAddress, "1007 E Grand Ave, Des Moines, IA, USA")
  assert.equal(r.street, "1007 E Grand Ave")
  assert.equal(r.city, "Des Moines")
  assert.equal(r.state, "IA")
  assert.equal(r.zipcode, "50319")
  assert.equal(r.county, "Polk County")
  assert.equal(r.lat, 41.5911)
  assert.equal(r.lon, -93.6037)
  assert.equal(r.placeId, "openaddresses:address:us/ia/polk:abc")
})

test("features without coordinates are dropped, and an empty answer is an empty list", () => {
  assert.deepEqual(mapPeliasResults({ features: [{ properties: { label: "x" } }] }), [])
  assert.deepEqual(mapPeliasResults(null), [])
  assert.deepEqual(mapPeliasResults({}), [])
})

test("a place without a house number uses its name as the street", () => {
  const [r] = mapPeliasResults({
    features: [{ geometry: { coordinates: [-93.62, 41.58] }, properties: { name: "Broadlawns Medical Center", locality: "Des Moines" } }],
  })
  assert.equal(r.street, "Broadlawns Medical Center")
})

test("autocomplete predictions split the street from city, state and ZIP", () => {
  const [p] = mapPeliasPredictions({ features: [capitol] })
  assert.equal(p.mainText, "1007 E Grand Ave")
  assert.equal(p.secondaryText, "Des Moines, IA 50319")
  assert.equal(p.description, "1007 E Grand Ave, Des Moines, IA, USA")
  assert.equal(p.lat, 41.5911)
})

test("a two-leg Valhalla route becomes miles, minutes and one precision-5 polyline", () => {
  const a = { lat: 41.5911, lon: -93.6037 }
  const b = { lat: 41.5868, lon: -93.625 }
  const c = { lat: 41.6005, lon: -93.6091 }
  const route = mapValhallaRoute(
    {
      trip: {
        legs: [
          { shape: encodePolyline([a, b], 6), summary: { length: 1.4, time: 300 } },
          { shape: encodePolyline([b, c], 6), summary: { length: 1.1, time: 240 } },
        ],
        summary: { length: 2.5, time: 540, min_lat: 41.5868, min_lon: -93.625, max_lat: 41.6005, max_lon: -93.6037 },
      },
    },
    [a, c]
  )
  assert.ok(route)
  assert.equal(route.distanceMiles, 2.5)
  assert.equal(route.distanceMeters, Math.round(2.5 * 1609.344))
  assert.equal(route.durationMinutes, 9)
  assert.equal(route.legs.length, 2)
  assert.equal(route.legs[0].distanceMeters, Math.round(1.4 * 1609.344))
  // The shared point between legs appears once.
  assert.equal(route.points.length, 3)
  // Existing consumers decode at precision 5.
  const decoded = decodePolyline(route.encodedPolyline, 5)
  assert.equal(decoded.length, 3)
  assert.ok(Math.abs(decoded[2].lat - c.lat) < 1e-5)
  assert.deepEqual(route.bounds, {
    northeast: { lat: 41.6005, lon: -93.6037 },
    southwest: { lat: 41.5868, lon: -93.625 },
  })
})

test("no route is null", () => {
  assert.equal(mapValhallaRoute({}, []), null)
  assert.equal(mapValhallaRoute({ trip: { legs: [] } }, []), null)
})

test("a Valhalla matrix becomes rows of cells and marks unreachable pairs", () => {
  const m = mapValhallaMatrix({
    sources_to_targets: [[{ distance: 3.2, time: 420 }, { distance: null, time: null }]],
  })
  assert.equal(m.rows.length, 1)
  assert.equal(m.rows[0][0].distanceMiles, 3.2)
  assert.equal(m.rows[0][0].durationSeconds, 420)
  assert.equal(m.rows[0][0].status, "OK")
  assert.equal(m.rows[0][1].status, "ZERO_RESULTS")
  assert.equal(m.rows[0][1].destinationIndex, 1)
})

const feat = (gid: string, country: string, confidence?: number, lon = 0) => ({
  geometry: { coordinates: [lon, 1] },
  properties: { gid, label: gid, country_code: country, confidence },
})

test("search: home-country results win, abroad is used when home finds nothing", () => {
  const usHit = feat("us1", "US", 0.9)
  const ngHit = feat("ng1", "NG", 0.9)
  assert.deepEqual(preferHomeCountry({ features: [usHit] }, { features: [ngHit, usHit] }, "US", "search").features, [usHit])
  assert.deepEqual(preferHomeCountry({ features: [] }, { features: [ngHit] }, "US", "search").features, [ngHit])
  assert.deepEqual(preferHomeCountry(null, null, "US", "search").features, [])
})

test("search: a clearly better match abroad beats a US look-alike", () => {
  const lookAlike = feat("us1", "US", 0.5)
  const real = feat("ke1", "KE", 1)
  assert.equal(preferHomeCountry({ features: [lookAlike] }, { features: [real] }, "US", "search").features?.[0], real)
  const close = feat("ke2", "KE", 0.6)
  assert.equal(preferHomeCountry({ features: [lookAlike] }, { features: [close] }, "US", "search").features?.[0], lookAlike)
})

test("autocomplete: home suggestions first, then other countries, no duplicates, capped", () => {
  const us = [feat("us1", "US"), feat("us2", "US")]
  const world = [feat("us1", "US"), feat("gh1", "GH"), feat("gh2", "GH"), feat("gh3", "GH")]
  const out = preferHomeCountry({ features: us }, { features: world }, "US", "autocomplete", 4).features ?? []
  assert.deepEqual(out.map((f) => f.properties?.gid), ["us1", "us2", "gh1", "gh2"])
})

test("a street the map doesn't have falls back to its town, keeping the typed street", () => {
  const typed = splitAddress("12 Market Road, Riverside, Aba, Abia 450272")!
  assert.deepEqual(typed, { street: "12 Market Road", places: ["Riverside", "Aba", "Abia"], zipcode: "450272" })
  assert.deepEqual(townQueries(typed), ["Riverside, Aba, Abia", "Aba, Abia"])
  const nz = { geometry: { coordinates: [169, -44] }, properties: { gid: "nz", name: "12 Market Road", locality: "Wanaka", layer: "address" } }
  assert.equal(inTypedPlace(nz, typed), false)
  assert.equal(inTypedPlace({ properties: { locality: "Abá" } }, typed), true)
  // The town itself isn't the street: it must not replace what was typed.
  assert.equal(inTypedPlace({ properties: { locality: "Aba", layer: "locality" } }, typed), false)

  const aba = { geometry: { coordinates: [7.37, 5.11] }, properties: { gid: "aba", name: "Aba", label: "Aba, Abia, Nigeria", layer: "locality", region: "Abia" } }
  const hit = townResult({ features: [{ ...aba, properties: { ...aba.properties, name: "Aba South", layer: "county" } }, aba] }, typed)
  assert.equal(hit?.approximate, true)
  assert.equal(hit?.street, "12 Market Road, Riverside")
  assert.equal(hit?.city, "Aba")
  assert.equal(hit?.zipcode, "450272")
  assert.equal(townResult({ features: [nz] }, typed), null)
})

test("splitAddress: US addresses, trailing ZIP alone, and text with no town", () => {
  assert.deepEqual(splitAddress("1 Main St, Springfield, IL 62701-1234"), { street: "1 Main St", places: ["Springfield", "IL"], zipcode: "62701-1234" })
  assert.deepEqual(splitAddress("1 Main St, Springfield, 62701")?.places, ["Springfield"])
  assert.equal(splitAddress("Central Hospital"), null)
  assert.equal(splitAddress("1 Main St, 62701"), null)
})
