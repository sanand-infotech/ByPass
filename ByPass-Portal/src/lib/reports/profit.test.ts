import assert from "node:assert/strict"
import { test } from "node:test"

import { priceWithProfile, profileChargeForRow, profileFromRow, tripRatesWin, type ProfileTrip, type SourceBillingProfile } from "../billing/source-profile.ts"
import { filterTimeZones, formatOffset, isValidTimeZone, placeFromZone, cityFromZone, timeZoneOptions, zoneOffsetMinutes } from "../dates/time-zones.ts"
import { describeWeather, parseGeocoding, parseOpenMeteo, placeLabel, temperatureUnitFor } from "../weather/codes.ts"
import { bucketOf, isGrouping, summarizeProfit } from "./profit.ts"

// ---------- profit ----------
test("weeks start on the org's week start; months and years are calendar", () => {
  assert.deepEqual(bucketOf("2026-12-16", "week", 1).from, "2026-12-14") // Wed → Monday
  assert.deepEqual(bucketOf("2026-12-14", "week", 1).to, "2026-12-20")
  assert.deepEqual(bucketOf("2026-12-16", "week", 7).from, "2026-12-13") // Sunday start
  const m = bucketOf("2024-02-10", "month")
  assert.equal(m.to, "2024-02-29")
  assert.equal(m.label, "Feb 2024")
  assert.equal(bucketOf("2026-07-04", "year").key, "2026")
  assert.ok(isGrouping("month") && !isGrouping("day"))
})

test("summarizeProfit totals revenue, pay, profit and margin, with empty buckets kept", () => {
  const s = summarizeProfit(
    [
      { date: "2026-01-05", revenue: 100, sourceId: 1, priced: true },
      { date: "2026-01-20", revenue: 50.5, sourceId: 2, priced: true },
      { date: "2026-03-02", revenue: 0, sourceId: null, priced: false },
      { date: "2025-12-31", revenue: 999, sourceId: 1, priced: true }, // out of range
    ],
    [
      { date: "2026-01-06", amount: 60 },
      { date: "2026-03-10", amount: 20 },
    ],
    "month",
    { from: "2026-01-01", to: "2026-03-31" }
  )
  assert.equal(s.revenue, 150.5)
  assert.equal(s.driverPay, 80)
  assert.equal(s.profit, 70.5)
  assert.equal(s.margin, 46.84)
  assert.equal(s.trips, 3)
  assert.equal(s.unpricedTrips, 1)
  assert.deepEqual(s.buckets.map((b) => b.key), ["2026-01", "2026-02", "2026-03"])
  assert.equal(s.buckets[1].revenue, 0)
  assert.equal(s.buckets[1].margin, null)
  assert.equal(s.buckets[2].profit, -20)
})

// ---------- source billing profiles ----------
const profile: SourceBillingProfile = {
  id: 1,
  fundingSourceId: 7,
  name: "Broker A",
  isActive: true,
  baseFare: 20,
  perMileRate: 2,
  includedMiles: 5,
  minimumFare: 25,
  wheelchairSurcharge: 10,
  stretcherSurcharge: 40,
  extraPassengerSurcharge: 5,
  overrideTripRates: true,
  notes: null,
}
const trip = (over: Partial<ProfileTrip> = {}): ProfileTrip => ({
  tripType: "one",
  spaceType: "amb",
  mileage: { pickup: { miles: 15 } },
  perMile: null,
  fixed: null,
  billedAt: null,
  ...over,
})

test("one-way: base + miles beyond included × rate, never below the minimum", () => {
  assert.equal(priceWithProfile(trip(), profile)?.amount, 40) // 20 + (15-5)*2
  assert.equal(priceWithProfile(trip({ mileage: { pickup: { miles: 3 } } }), profile)?.amount, 25) // min fare
  assert.equal(priceWithProfile(trip({ mileage: { pickup: { customer_miles: "10", miles: 99 } } }), profile)?.amount, 30)
})

test("round trip prices each leg; surcharges apply per leg", () => {
  const r = priceWithProfile(trip({ tripType: "round", spaceType: "wch", mileage: { pickup: { miles: 15 }, return: { miles: 7 } } }), profile)
  // leg1: 40 + 10; leg2: max(25, 20 + 2*2 = 24) = 25 + 10
  assert.equal(r?.amount, 85)
  assert.equal(r?.legs, 2)
  assert.equal(priceWithProfile(trip({ spaceType: "str", wheelChair: true }), profile)?.amount, 80) // stretcher only
  assert.equal(priceWithProfile(trip({ extraPassengers: [{}, {}] }), profile)?.amount, 50)
})

test("who wins: override, typed rates, billed trips, inactive profile", () => {
  const typed = trip({ perMile: 3, fixed: 10 })
  assert.equal(tripRatesWin(typed, profile), false) // override on → profile prices it
  assert.equal(tripRatesWin(typed, { ...profile, overrideTripRates: false }), true)
  assert.equal(tripRatesWin(trip({ fixed: 40, billedAt: "2026-12-01" }), profile), true) // frozen
  assert.equal(tripRatesWin(trip({ billedAt: "2026-12-01" }), profile), false) // billed but nothing frozen
  assert.equal(priceWithProfile(trip(), { ...profile, isActive: false }), null)
  assert.equal(priceWithProfile(trip(), null), null)
})

test("profileFromRow parses numeric strings", () => {
  const p = profileFromRow({ id: "3", funding_source_id: 9, name: "X", base_fare: "12.50", per_mile_rate: "1.7500", override_trip_rates: false })
  assert.equal(p.baseFare, 12.5)
  assert.equal(p.perMileRate, 1.75)
  assert.equal(p.overrideTripRates, false)
  assert.equal(p.isActive, true)
})

// ---------- time zones ----------
test("time zone list covers the world and searches by place and offset", () => {
  const opts = timeZoneOptions(new Date("2026-01-15T12:00:00Z"))
  assert.ok(opts.length > 300, `only ${opts.length} zones`)
  assert.ok(opts.some((o) => o.id === "UTC"))
  const kolkata = opts.find((o) => o.id === "Asia/Kolkata")
  assert.equal(kolkata?.offsetLabel, "UTC+05:30")
  assert.equal(opts.find((o) => o.id === "America/New_York")?.offsetMinutes, -300)
  assert.ok(filterTimeZones(opts, "buenos aires").some((o) => o.id === "America/Argentina/Buenos_Aires"))
  assert.ok(filterTimeZones(opts, "+05:30").some((o) => o.id === "Asia/Kolkata"))
  assert.ok(filterTimeZones(opts, "utc-5").some((o) => o.id === "America/New_York"))
  assert.equal(filterTimeZones(opts, "").length, opts.length)
})

test("offsets follow daylight saving", () => {
  assert.equal(zoneOffsetMinutes("America/New_York", new Date("2026-07-01T12:00:00Z")), -240)
  assert.equal(zoneOffsetMinutes("UTC"), 0)
  assert.equal(formatOffset(-240), "UTC−04:00")
  assert.equal(formatOffset(345), "UTC+05:45")
  assert.ok(isValidTimeZone("Europe/London"))
  assert.ok(!isValidTimeZone("Mars/Olympus"))
  assert.ok(!isValidTimeZone(""))
  assert.equal(placeFromZone("America/Argentina/Buenos_Aires"), "Argentina / Buenos Aires")
  assert.equal(cityFromZone("America/New_York"), "New York")
})

// ---------- weather ----------
test("weather codes, units and parsing", () => {
  assert.deepEqual(describeWeather(0, true), { label: "Clear", icon: "sun" })
  assert.equal(describeWeather(0, false).icon, "moon")
  assert.equal(describeWeather(95).icon, "storm")
  assert.equal(describeWeather(1234).label, "Weather")
  assert.equal(temperatureUnitFor("mile"), "fahrenheit")
  assert.equal(temperatureUnitFor("km"), "celsius")
  const w = parseOpenMeteo(
    { current: { temperature_2m: 18.4, apparent_temperature: 17, weather_code: 3, is_day: 1, wind_speed_10m: 9 }, daily: { temperature_2m_max: [21], temperature_2m_min: [11] } },
    { temperatureUnit: "celsius", windUnit: "kmh" }
  )
  assert.equal(w?.temperature, 18.4)
  assert.equal(w?.high, 21)
  assert.equal(w?.isDay, true)
  assert.equal(parseOpenMeteo({ current: {} }, { temperatureUnit: "celsius", windUnit: "kmh" }), null)
  const places = parseGeocoding({ results: [{ name: "Springfield", admin1: "Illinois", country: "United States", country_code: "US", latitude: 39.8, longitude: -89.6, timezone: "America/Chicago" }, { name: 5 }] })
  assert.equal(places.length, 1)
  assert.equal(placeLabel(places[0]), "Springfield, Illinois, United States")
  assert.deepEqual(parseGeocoding(null), [])
})

test("profileChargeForRow reads trips table rows (text rates, billed state)", () => {
  const row = {
    trip_type: "round",
    space_type: "amb",
    wheel_chair: false,
    mileage: { pickup: { miles: 10 }, return: { miles: 10 } },
    extra_passengers: [],
    charges_per_mile: "",
    fixed_charges: null,
    billed_at: null,
  }
  const priced = profileChargeForRow(row, profile)
  assert.ok(priced)
  assert.equal(priced.legs, 2)
  // Billed with a frozen amount: the trip's own amount stands.
  assert.equal(profileChargeForRow({ ...row, fixed_charges: "55.00", charges_per_mile: "0", billed_at: "2026-12-01T00:00:00Z" }, profile), null)
  // No profile: nothing to price.
  assert.equal(profileChargeForRow(row, null), null)
})

test("all-time ranges start at the first period with data", () => {
  const s = summarizeProfit(
    [{ date: "2026-11-03", revenue: 10, sourceId: null, priced: true }],
    [],
    "month",
    { from: "2000-01-01", to: "2026-12-14" }
  )
  assert.equal(s.buckets[0].key, "2026-11")
  assert.equal(s.buckets.length, 2)
})
