import { test } from "node:test"
import assert from "node:assert/strict"

import { buildDayTimeline, cleanPoints, dayWindow, metresBetween, simplifyPath, timeMarks, type TrackPoint } from "./day.ts"

const BASE = Date.parse("2026-12-12T08:00:00Z")
const at = (min: number) => new Date(BASE + min * 60_000).toISOString()

/** A point roughly `m` metres north of the origin. */
const north = (m: number) => 30.0 + m / 111_000

function stay(fromMin: number, toMin: number, lat: number, extra: Partial<TrackPoint> = {}): TrackPoint[] {
  const out: TrackPoint[] = []
  for (let t = fromMin; t <= toMin; t += 1) out.push({ lat: lat + (t % 2) * 0.00001, lon: -97.0, at: at(t), ...extra })
  return out
}

function drive(fromMin: number, toMin: number, fromM: number, toM: number, extra: Partial<TrackPoint> = {}): TrackPoint[] {
  const out: TrackPoint[] = []
  const steps = toMin - fromMin
  for (let k = 0; k <= steps; k++) {
    out.push({ lat: north(fromM + ((toM - fromM) * k) / steps), lon: -97.0, at: at(fromMin + k), ...extra })
  }
  return out
}

test("dayWindow converts local midnight to UTC", () => {
  assert.deepEqual(dayWindow("2026-12-12", 330), {
    start: "2026-12-11T18:30:00.000Z",
    end: "2026-12-12T18:30:00.000Z",
  })
  assert.equal(dayWindow("2026-12-12", -360).start, "2026-12-12T06:00:00.000Z")
  assert.equal(dayWindow("2026-12-12", 0).start, "2026-12-12T00:00:00.000Z")
})

test("a day of stop → drive → break → drive → stop", () => {
  const points = [
    ...stay(0, 10, north(0)), // depot
    ...drive(11, 20, 100, 5000, { tripId: 7 }), // trip 7
    ...stay(21, 40, north(5000), { onBreak: true }), // break
    ...drive(41, 50, 5000, 9000),
    ...stay(51, 60, north(9000)),
  ]
  const { entries, summary } = buildDayTimeline(
    points,
    [{ at: at(0), type: "pullOut", lat: north(0), lon: -97, address: "Depot", odometer: "1200", vehicle: "Van 1" }],
    [{ lat: north(9000), lon: -97.0, label: "City Clinic" }]
  )
  assert.deepEqual(
    entries.map((e) => e.kind),
    ["pull", "stop", "drive", "stop", "drive", "stop"]
  )
  const [, , firstDrive, breakStop, , lastStop] = entries
  assert.equal(firstDrive.kind === "drive" && firstDrive.tripId, 7)
  assert.equal(breakStop.kind === "stop" && breakStop.onBreak, true)
  assert.equal(lastStop.kind === "stop" && lastStop.label, "City Clinic")
  assert.equal(summary.stops, 3)
  // Parked there from arrival (min 20) until leaving (min 41).
  assert.equal(summary.breakMinutes, 21)
  assert.ok(summary.km > 8.9 && summary.km < 9.2, `km ${summary.km}`)
  assert.equal(summary.firstAt, at(0))
  assert.equal(summary.lastAt, at(60))
})

test("a long silence while moving is reported as a gap", () => {
  const points = [...drive(0, 5, 0, 2000), ...drive(40, 45, 6000, 8000)]
  const kinds = buildDayTimeline(points).entries.map((e) => e.kind)
  assert.deepEqual(kinds, ["drive", "gap", "drive"])
})

test("one stray GPS fix does not split a stop", () => {
  const points = [...stay(0, 6, north(0)), { lat: north(400), lon: -97, at: at(6.5) }, ...stay(7, 14, north(0))]
  const stops = buildDayTimeline(points).entries.filter((e) => e.kind === "stop")
  assert.equal(stops.length, 1)
  assert.equal(stops[0].kind === "stop" && stops[0].minutes, 14)
})

test("cleanPoints sorts, drops 0,0 and merges duplicate fixes keeping the trip tag", () => {
  const out = cleanPoints([
    { lat: 30, lon: -97, at: at(2) },
    { lat: 0, lon: 0, at: at(1) },
    { lat: 30, lon: -97, at: at(0) },
    { lat: 30, lon: -97, at: new Date(BASE + 500).toISOString(), tripId: 3 },
  ])
  assert.equal(out.length, 2)
  assert.equal(out[0].tripId, 3)
})

test("simplifyPath keeps the shape with far fewer points", () => {
  const line = drive(0, 200, 0, 20_000).map((p) => ({ lat: p.lat, lon: p.lon }))
  const simple = simplifyPath(line, 10)
  assert.equal(simple.length, 2)
  const corner = [...line.slice(0, 50), ...line.slice(0, 50).map((p) => ({ lat: line[49].lat, lon: p.lon + (p.lat - 30) }))]
  assert.ok(simplifyPath(corner, 10).length >= 3)
  assert.ok(metresBetween({ lat: 30, lon: -97 }, { lat: north(1000), lon: -97 }) - 1000 < 5)
})

test("a stop does not bridge hours without data", () => {
  const points = [{ lat: north(0), lon: -97, at: at(-280) }, ...stay(0, 10, north(0))]
  const kinds = buildDayTimeline(points).entries.map((e) => e.kind)
  assert.deepEqual(kinds, ["gap", "stop"])
})

test("silence before the pull-out is off shift; GPS drift is not a drive", () => {
  const points = [
    { lat: north(0), lon: -97, at: at(-120) },
    ...stay(0, 10, north(0)),
    // drifting within ~60 m for three minutes after the stop
    ...[11, 12, 13].map((t, k) => ({ lat: north(k % 2 ? 60 : 20), lon: -97, at: at(t) })),
  ]
  const { entries } = buildDayTimeline(points, [
    { at: at(0), type: "pullOut", lat: null, lon: null, address: null, odometer: null, vehicle: null },
  ])
  const gap = entries.find((e) => e.kind === "gap")
  assert.equal(gap?.kind === "gap" && gap.offShift, true)
  assert.equal(entries.filter((e) => e.kind === "drive").length, 0)
})

test("a silence during the shift is lost signal", () => {
  const points = [...drive(0, 5, 0, 2000), ...drive(40, 45, 6000, 8000)]
  const { entries } = buildDayTimeline(points, [
    { at: at(-5), type: "pullOut", lat: null, lon: null, address: null, odometer: null, vehicle: null },
  ])
  const gap = entries.find((e) => e.kind === "gap")
  assert.equal(gap?.kind === "gap" && gap.offShift, false)
})

test("time marks: every N minutes, first and last always included, end not crowded", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 14, 9, min)).toISOString()
  const pts = Array.from({ length: 31 }, (_, m) => ({ lat: 30 + m / 1000, lon: 76, at: at(m) }))
  const marks = timeMarks(pts, 10)
  assert.deepEqual(marks.map((m) => m.at), [at(0), at(10), at(20), at(30)])
  // A last point just after a mark replaces that mark instead of stacking on it.
  const crowded = timeMarks(pts.slice(0, 22), 10)
  assert.deepEqual(crowded.map((m) => m.at), [at(0), at(10), at(21)])
  assert.deepEqual(timeMarks([], 10), [])
  assert.equal(timeMarks(pts.slice(0, 1), 10).length, 1)
})

test("drives carry time marks", () => {
  const { entries } = buildDayTimeline(drive(0, 30, 0, 15_000), [], [])
  const d = entries.find((e) => e.kind === "drive")
  assert.ok(d && d.kind === "drive" && d.marks.length >= 3)
})
