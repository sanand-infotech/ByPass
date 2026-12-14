import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  addressKey,
  buildBookingSuggestions,
  parsePoint,
  straightLineMiles,
  toAddress,
  type HistoryTrip,
} from "./suggestions.ts"

const home = { street: "10 Elm St", city: "Springfield", state: "IL", zipcode: "62701" }
const clinic = { street: "800 Main St", city: "Springfield", state: "IL", zipcode: "62703" }
const dialysis = { street: "5 Health Way", city: "Springfield", state: "IL", zipcode: "62704" }

function trip(over: Partial<HistoryTrip>): HistoryTrip {
  return {
    trip_date: "2026-12-01",
    trip_time_only: "09:00:00",
    appointment_time_only: "09:30:00",
    return_trip_time_only: null,
    trip_type: "one",
    trip_way: "appt",
    trip_status: "completed",
    space_type: "amb",
    funding_source: null,
    authorization: null,
    pickup_comment: null,
    destination_name: null,
    pick_up_address: home,
    drop_off_address: clinic,
    pickup_latlong: "39.7990,-89.6440",
    drop_latlong: "39.8010,-89.6500",
    ...over,
  }
}

describe("address helpers", () => {
  it("reads only addresses with a street", () => {
    assert.deepEqual(toAddress({ street: " 1 A St ", city: "X", zipcode: 62701 }), { street: "1 A St", city: "X", state: "", zipcode: "62701" })
    assert.equal(toAddress({ city: "X" }), null)
    assert.equal(toAddress(null), null)
    assert.equal(toAddress(["x"]), null)
  })

  it("treats spacing, case and punctuation as the same place", () => {
    assert.equal(addressKey({ ...home, street: "10  elm st." }), addressKey(home))
  })

  it("parses points and rejects empty or impossible ones", () => {
    assert.deepEqual(parsePoint("39.8, -89.6"), { lat: 39.8, lon: -89.6 })
    assert.equal(parsePoint("0,0"), null)
    assert.equal(parsePoint("120,10"), null)
    assert.equal(parsePoint(""), null)
  })

  it("measures straight-line miles", () => {
    const m = straightLineMiles({ lat: 39.799, lon: -89.644 }, { lat: 39.801, lon: -89.65 })
    assert.ok(m > 0.3 && m < 0.4, `got ${m}`)
  })
})

describe("booking suggestions", () => {
  it("lists home first, then places by how often they are used", () => {
    const s = buildBookingSuggestions(
      [
        trip({ trip_date: "2026-12-01", drop_off_address: clinic, destination_name: "Springfield Clinic" }),
        trip({ trip_date: "2026-12-03", drop_off_address: dialysis, destination_name: "Dialysis Center" }),
        trip({ trip_date: "2026-12-05", drop_off_address: dialysis, destination_name: "Dialysis Center" }),
      ],
      home
    )
    assert.deepEqual(s.places.map((p) => p.label), ["Home", "Dialysis Center", "Springfield Clinic"])
    assert.equal(s.places[0].isHome, true)
    assert.equal(s.places[1].uses, 2)
    assert.equal(s.tripCount, 3)
  })

  it("picks the most frequent outbound destination, never home", () => {
    const s = buildBookingSuggestions(
      [
        trip({ drop_off_address: dialysis, destination_name: "Dialysis Center" }),
        trip({ drop_off_address: dialysis }),
        trip({ drop_off_address: clinic }),
        // ride home: drop-off is home, must not become the usual destination
        trip({ trip_way: "return", pick_up_address: dialysis, drop_off_address: home }),
        trip({ trip_way: "return", pick_up_address: dialysis, drop_off_address: home }),
        trip({ trip_way: "return", pick_up_address: dialysis, drop_off_address: home }),
      ],
      home
    )
    assert.equal(s.usualDestination?.label, "Dialysis Center")
  })

  it("does not label a place with a destination name of Home", () => {
    const s = buildBookingSuggestions([trip({ trip_way: "return", pick_up_address: clinic, drop_off_address: dialysis, destination_name: "Home" })], null)
    assert.equal(s.places.find((p) => p.address.street === dialysis.street)?.label, dialysis.street)
  })

  it("repeats the most recent trip that was not cancelled and is not a ride home", () => {
    const s = buildBookingSuggestions(
      [
        trip({ trip_date: "2026-12-01", drop_off_address: clinic, space_type: "amb" }),
        trip({
          trip_date: "2026-12-08",
          trip_type: "round",
          return_trip_time_only: "13:00:00",
          drop_off_address: dialysis,
          destination_name: "Dialysis Center",
          space_type: "wch",
          funding_source: 4,
          authorization: "AUTH-1",
          pickup_comment: "Gate 2",
        }),
        trip({ trip_date: "2026-12-09", trip_status: "cancelled", drop_off_address: clinic }),
        trip({ trip_date: "2026-12-10", trip_way: "return", pick_up_address: dialysis, drop_off_address: home }),
      ],
      home
    )
    assert.deepEqual(
      {
        from: s.lastTrip?.fromDate,
        drop: s.lastTrip?.dropoff.street,
        name: s.lastTrip?.destinationName,
        pick: s.lastTrip?.pickupTime,
        appt: s.lastTrip?.appointmentTime,
        round: s.lastTrip?.round,
        ret: s.lastTrip?.returnTime,
        space: s.lastTrip?.spaceType,
        funding: s.lastTrip?.fundingSourceId,
        auth: s.lastTrip?.authorization,
      },
      { from: "2026-12-08", drop: "5 Health Way", name: "Dialysis Center", pick: "09:00", appt: "09:30", round: true, ret: "13:00", space: "wch", funding: 4, auth: "AUTH-1" }
    )
    assert.equal(s.usualNotes, "Gate 2")
  })

  it("still offers home with no history, and nothing to repeat", () => {
    const s = buildBookingSuggestions([], home)
    assert.deepEqual(s.places.map((p) => p.label), ["Home"])
    assert.equal(s.lastTrip, null)
    assert.equal(s.usualDestination, null)
    assert.equal(s.usualNotes, null)
  })

  it("fills a missing point from an older trip to the same place", () => {
    const s = buildBookingSuggestions(
      [
        trip({ trip_date: "2026-12-05", drop_off_address: clinic, drop_latlong: null }),
        trip({ trip_date: "2026-12-01", drop_off_address: clinic, drop_latlong: "39.8,-89.65" }),
      ],
      null
    )
    assert.deepEqual(s.places.find((p) => p.address.street === clinic.street)?.point, { lat: 39.8, lon: -89.65 })
  })

  it("caps the number of places", () => {
    const many = Array.from({ length: 10 }, (_, i) => trip({ drop_off_address: { ...clinic, street: `${i + 1} Main St` } }))
    assert.equal(buildBookingSuggestions(many, home, 4).places.length, 4)
  })
})
