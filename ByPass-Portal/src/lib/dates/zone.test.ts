import { test } from "node:test"
import assert from "node:assert/strict"

import { instant, localDate, localDayBounds, validTimeZone, zoneClock, zoneStamp, zonedTimeToUtc } from "./zone.ts"

const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString())

test("zonedTimeToUtc handles DST gaps and repeats", () => {
  // 02:30 on 2026-03-08 does not exist in New York: it resolves after the gap.
  assert.equal(iso(zonedTimeToUtc("2026-03-08", "02:30", "America/New_York")), "2026-03-08T07:30:00.000Z")
  // 01:30 on 2026-11-01 happens twice: the first (EDT) one wins.
  assert.equal(iso(zonedTimeToUtc("2026-11-01", "01:30", "America/New_York")), "2026-11-01T05:30:00.000Z")
  assert.equal(iso(zonedTimeToUtc("2026-11-01", "03:00", "America/New_York")), "2026-11-01T08:00:00.000Z")
  assert.equal(zonedTimeToUtc(null, "08:00", "America/New_York"), null)
})

test("instant reads stored timestamps; offset-less ones are UTC", () => {
  assert.equal(iso(instant("2026-12-14T18:30:00+00:00")), "2026-12-14T18:30:00.000Z")
  assert.equal(iso(instant("2026-12-14 18:30:00")), "2026-12-14T18:30:00.000Z")
  assert.equal(iso(instant("2026-12-14T18:30:00.123")), "2026-12-14T18:30:00.123Z")
  assert.equal(instant("soon"), null)
  assert.equal(instant(""), null)
})

test("localDate and localDayBounds follow the org's calendar day", () => {
  // 00:30 UTC on the 15th is still the evening of the 14th in Chicago.
  assert.equal(localDate("2026-12-15T00:30:00Z", "America/Chicago"), "2026-12-14")
  assert.equal(localDate("2026-12-15T00:30:00Z"), "2026-12-15")
  assert.deepEqual(localDayBounds("2026-12-14", "2026-12-14", "America/Chicago"), {
    start: "2026-12-14T06:00:00.000Z",
    end: "2026-12-15T06:00:00.000Z",
  })
  assert.deepEqual(localDayBounds("2026-12-01", "2026-12-31"), {
    start: "2026-12-01T00:00:00.000Z",
    end: "2027-01-01T00:00:00.000Z",
  })
  // A DST day is 23 hours long.
  const b = localDayBounds("2026-03-08", "2026-03-08", "America/New_York")
  assert.equal((Date.parse(b.end) - Date.parse(b.start)) / 3_600_000, 23)
})

test("zoneClock and zoneStamp format in the org zone", () => {
  assert.equal(zoneClock("2026-12-14T14:32:00Z", "America/Chicago").replace(/\s/g, " "), "8:32 AM")
  assert.equal(zoneClock(null, "America/Chicago"), "—")
  assert.match(zoneStamp("2026-12-15T00:30:00Z", "America/Chicago").replace(/\s/g, " "), /^Dec 14, 2026, 6:30 PM$/)
  assert.equal(validTimeZone("Mars/Base"), null)
})
