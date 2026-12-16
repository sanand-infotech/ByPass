import { test } from "node:test"
import assert from "node:assert/strict"

import { driverCapabilities, planAutoAssign, planPickup, roadKey, vehicleCapabilities, type PlanDriver, type PlanTrip } from "./auto-assign.ts"

// Points on a line running north, `northMiles` straight-line miles from the origin.
const at = (northMiles: number) => `${(40 + northMiles / 69.09).toFixed(5)},-75.00000`
const H = (h: number, m = 0) => h * 60 + m

function trip(id: number, over: Partial<PlanTrip> = {}): PlanTrip {
  return {
    id,
    label: `T${id}`,
    spaceType: "amb",
    tripType: "one",
    pickupMinutes: H(9),
    appointmentMinutes: null,
    pickupPoint: at(0),
    dropPoint: at(5),
    ...over,
  }
}

function driver(id: number, over: Partial<PlanDriver> = {}): PlanDriver {
  return { id, name: `D${id}`, active: true, capabilities: null, start: at(0), trips: [], ...over }
}

test("wheelchair and stretcher trips need a capable vehicle; ambulatory fits any", () => {
  const drivers = [driver(1, { capabilities: [] }), driver(2, { capabilities: ["wch"] })]
  const plan = planAutoAssign(
    [trip(1, { spaceType: "wch" }), trip(2, { spaceType: "str", pickupMinutes: H(13) }), trip(3, { spaceType: "amb", pickupMinutes: H(9) })],
    drivers
  )
  assert.equal(plan.assignments.find((a) => a.tripId === 1)?.driverId, 2)
  assert.equal(plan.assignments.find((a) => a.tripId === 3)?.driverId, 1)
  assert.match(plan.unassignable.find((u) => u.tripId === 2)?.reason ?? "", /stretcher/)
})

test("unknown capability: proposed for review after known-capable drivers, or refused", () => {
  const t = trip(1, { spaceType: "wch" })
  const unknownOnly = planAutoAssign([t], [driver(1, { capabilities: null })])
  assert.equal(unknownOnly.assignments[0].driverId, 1)
  assert.equal(unknownOnly.assignments[0].needsReview, true)
  assert.match(unknownOnly.assignments[0].reason, /check it/)

  // A known-capable driver further away still wins over an unknown one at the pickup.
  const both = planAutoAssign([t], [driver(1, { capabilities: null }), driver(2, { capabilities: ["wch"], start: at(3) })])
  assert.equal(both.assignments[0].driverId, 2)
  assert.equal(both.assignments[0].needsReview, false)

  const strict = planAutoAssign([t], [driver(1, { capabilities: null })], { unknownCapability: "refuse" })
  assert.equal(strict.assignments.length, 0)
  assert.equal(strict.unassignable[0].tripId, 1)
})

test("never double-books: overlapping trips go to different drivers, or stay unassigned", () => {
  const trips = [trip(1, { pickupMinutes: H(9) }), trip(2, { pickupMinutes: H(9, 5) })]
  const two = planAutoAssign(trips, [driver(1), driver(2)])
  assert.equal(two.assignments.length, 2)
  assert.notEqual(two.assignments[0].driverId, two.assignments[1].driverId)

  const one = planAutoAssign(trips, [driver(1)])
  assert.deepEqual(one.assignments.map((a) => a.tripId), [1])
  assert.equal(one.unassignable[0].tripId, 2)
  assert.match(one.unassignable[0].reason, /busy/)

  // A driver's existing trip blocks the slot too.
  const booked = planAutoAssign([trip(3, { pickupMinutes: H(9, 10) })], [driver(1, { trips: [trip(99, { pickupMinutes: H(9) })] })])
  assert.equal(booked.assignments.length, 0)
  assert.match(booked.unassignable[0].reason, /busy/)
})

test("prefers the shortest deadhead from the previous drop-off", () => {
  // D1 starts near the pickup; D2 starts 10 mi away.
  const plan = planAutoAssign([trip(1, { pickupPoint: at(1) })], [driver(2, { start: at(11) }), driver(1, { start: at(0) })])
  assert.equal(plan.assignments[0].driverId, 1)
  assert.ok((plan.assignments[0].deadheadMiles ?? 99) < 2)

  // D1 ends an 8:00 trip at mile 20, so D2 (start at mile 0) is closer for a 10:00 pickup at mile 1.
  const later = planAutoAssign(
    [trip(2, { pickupMinutes: H(10), pickupPoint: at(1), dropPoint: at(3) })],
    [driver(1, { trips: [trip(98, { pickupMinutes: H(8), pickupPoint: at(18), dropPoint: at(20) })] }), driver(2, { start: at(0) })]
  )
  assert.equal(later.assignments[0].driverId, 2)
  assert.match(later.assignments[0].reason, /start location/)
})

test("equally close drivers: the one with fewer trips that day gets it", () => {
  const busy = driver(1, { trips: [trip(90, { pickupMinutes: H(6), dropPoint: at(0) }), trip(91, { pickupMinutes: H(7), pickupPoint: at(5), dropPoint: at(0) })] })
  const free = driver(2, { start: at(0.3) })
  const plan = planAutoAssign([trip(1, { pickupMinutes: H(12) })], [busy, free])
  assert.equal(plan.assignments[0].driverId, 2)

  // Spread a run of identical, non-overlapping trips across two drivers at the same spot.
  const run = [H(8), H(10), H(12), H(14)].map((p, i) => trip(i + 1, { pickupMinutes: p, pickupPoint: at(0), dropPoint: at(0) }))
  const spread = planAutoAssign(run, [driver(1), driver(2)])
  const per = (id: number) => spread.assignments.filter((a) => a.driverId === id).length
  assert.equal(per(1), 2)
  assert.equal(per(2), 2)
})

test("unreachable in time: a far previous drop-off rules the driver out", () => {
  // D1 drops off at mile 40 around 9:25; a 9:45 pickup at mile 0 needs ~2 h at 25 mph.
  const d1 = driver(1, { trips: [trip(97, { pickupMinutes: H(8, 30), pickupPoint: at(35), dropPoint: at(40), durationMinutes: 45 })] })
  const plan = planAutoAssign([trip(1, { pickupMinutes: H(9, 45), pickupPoint: at(0) })], [d1])
  assert.equal(plan.assignments.length, 0)
  assert.match(plan.unassignable[0].reason, /reach the pickup/)

  // At a much higher speed it fits.
  const fast = planAutoAssign([trip(1, { pickupMinutes: H(11), pickupPoint: at(0) })], [d1], { speedMph: 60 })
  assert.equal(fast.assignments[0]?.driverId, 1)
})

test("a new trip must not make the driver late for their next existing trip", () => {
  const d1 = driver(1, { trips: [trip(96, { pickupMinutes: H(10), pickupPoint: at(30), dropPoint: at(31) })] })
  const plan = planAutoAssign([trip(1, { pickupMinutes: H(9), pickupPoint: at(0), dropPoint: at(2) })], [d1], { relaxedPass: false })
  assert.equal(plan.assignments.length, 0)
  assert.match(plan.unassignable[0].reason, /late for their next trip/)
})

test("leftovers get a relaxed second pass, proposed as Tight and unticked for review", () => {
  // Strictly ~10:50 at trip 96's pickup (10:00); at 35 mph with no buffer it is about on time.
  const d1 = driver(1, { trips: [trip(96, { pickupMinutes: H(10), pickupPoint: at(30), dropPoint: at(31) })] })
  const plan = planAutoAssign([trip(1, { pickupMinutes: H(9), pickupPoint: at(0), dropPoint: at(2) })], [d1])
  assert.equal(plan.assignments.length, 1)
  const a = plan.assignments[0]
  assert.equal(a.tight, true)
  assert.equal(a.needsReview, true)
  assert.match(a.reason, /^Tight timing/)
})

test("the relaxed pass never double-books and never fixes vehicle or shift problems", () => {
  const busy = planAutoAssign([trip(1, { pickupMinutes: H(9, 5) })], [driver(1, { trips: [trip(99, { pickupMinutes: H(9) })] })])
  assert.equal(busy.assignments.length, 0)
  assert.match(busy.unassignable[0].reason, /^No driver fits: every driver is already busy then\.$/)

  const wch = planAutoAssign([trip(1, { spaceType: "wch" })], [driver(1, { capabilities: [] })])
  assert.equal(wch.assignments.length, 0)

  const off = planAutoAssign([trip(1)], [driver(1, { shifts: [] })])
  assert.equal(off.assignments.length, 0)
  assert.match(off.unassignable[0].reason, /every driver is off that day/)
})

test("one shared reason reads as a sentence", () => {
  const d1 = driver(1, { trips: [trip(97, { pickupMinutes: H(8, 30), pickupPoint: at(35), dropPoint: at(40), durationMinutes: 45 })] })
  const plan = planAutoAssign([trip(1, { pickupMinutes: H(9, 45), pickupPoint: at(0) })], [d1])
  assert.equal(plan.unassignable[0].reason, "No driver fits: no driver can reach the pickup in time.")
})

test("round trip: the broker's return time wins over a longer outbound estimate", () => {
  // 50 miles each way estimates ~2.5 h, but the return is booked 1 h after the pickup.
  const round = trip(1, {
    tripType: "round",
    pickupMinutes: H(13, 45),
    returnPickupMinutes: H(14, 45),
    pickupPoint: at(0),
    dropPoint: at(5),
    legMiles: 50,
  })
  const plan = planAutoAssign([round], [driver(1)])
  assert.equal(plan.assignments.length, 1)
  assert.match(plan.assignments[0].reason, /planned to the booked return time/)
  assert.equal(plan.assignments[0].needsReview, false)
})

test("round trip with the return at or before the outbound pickup is left for the dispatcher", () => {
  const bad = trip(1, { tripType: "round", pickupMinutes: H(14), returnPickupMinutes: H(13), pickupPoint: at(0), dropPoint: at(5) })
  const plan = planAutoAssign([bad], [driver(1)])
  assert.equal(plan.assignments.length, 0)
  assert.match(plan.unassignable[0].reason, /check the times/)
})

test("round trip: both legs block the same driver; the return is its own time block", () => {
  const round = trip(1, {
    tripType: "round",
    pickupMinutes: H(8),
    appointmentMinutes: H(8, 45),
    returnPickupMinutes: H(12),
    pickupPoint: at(0),
    dropPoint: at(5),
  })
  // A 12:05 trip clashes with the return leg, a 10:00 trip fits between the legs.
  const clash = trip(2, { pickupMinutes: H(12, 5), pickupPoint: at(5), dropPoint: at(6) })
  const between = trip(3, { pickupMinutes: H(10), pickupPoint: at(5), dropPoint: at(6) })
  const plan = planAutoAssign([round, clash, between], [driver(1)])
  assert.deepEqual(plan.assignments.map((a) => a.tripId).sort(), [1, 3])
  assert.match(plan.assignments.find((a) => a.tripId === 1)!.reason, /return at 12:00 PM/)
  assert.equal(plan.unassignable[0].tripId, 2)

  // An existing round trip's return leg blocks its driver in the afternoon.
  const d1 = driver(1, { trips: [{ ...round, id: 50 }] })
  const afternoon = planAutoAssign([trip(4, { pickupMinutes: H(12), pickupPoint: at(5) })], [d1, driver(2, { start: at(20) })])
  assert.equal(afternoon.assignments[0].driverId, 2)

  // Outbound done: only the return leg is planned.
  const returnOnly = planAutoAssign([{ ...round, apptCompleted: true }], [driver(1, { trips: [trip(60, { pickupMinutes: H(8), dropPoint: at(5) })] })])
  assert.equal(returnOnly.assignments[0].driverId, 1)
})

test("will-call trips, shifts and inactive drivers", () => {
  const plan = planAutoAssign([trip(1, { pickupMinutes: null })], [driver(1)])
  assert.match(plan.unassignable[0].reason, /Will call/)

  const shifts = planAutoAssign(
    [trip(2, { pickupMinutes: H(7) }), trip(3, { pickupMinutes: H(15) })],
    [driver(1, { shifts: [{ start: H(6), end: H(14) }] }), driver(2, { shifts: [] }), driver(3, { active: false })]
  )
  assert.equal(shifts.assignments.find((a) => a.tripId === 2)?.driverId, 1)
  assert.match(shifts.unassignable.find((u) => u.tripId === 3)?.reason ?? "", /shift|off/)
})

test("trips are placed in pickup-time order", () => {
  // Input out of order; the earlier trip gets the only driver.
  const plan = planAutoAssign([trip(2, { pickupMinutes: H(9, 10) }), trip(1, { pickupMinutes: H(9) })], [driver(1)])
  assert.deepEqual(plan.assignments.map((a) => a.tripId), [1])
})

test("vehicleCapabilities reads the free-text vehicle fields", () => {
  assert.deepEqual(vehicleCapabilities({ name: "Van 3 WCH" }), ["wch"])
  assert.deepEqual(vehicleCapabilities({ vehicle_group: "Stretcher" }), ["str"])
  assert.deepEqual(vehicleCapabilities({ mas_vehicle_type: "SDN", capacity_type: "4" }), [])
  assert.equal(vehicleCapabilities({ name: "Transit", capacity_type: "5" }), null)
  assert.deepEqual(driverCapabilities([null, ["wch"], []]), ["wch"])
  assert.equal(driverCapabilities([null]), null)
})

test("reasons show the deadhead in the organisation's distance unit", () => {
  const trips = [trip(1, { pickupPoint: at(3) })]
  const drivers = [driver(1, { start: at(0) })]
  assert.match(planAutoAssign(trips, drivers).assignments[0].reason, /\d+\.\d mi from/)
  assert.match(planAutoAssign(trips, drivers, { distanceUnit: "km" }).assignments[0].reason, /\d+\.\d km from/)
})

// The passenger is at mile 0, the appointment at 10:00, the ride takes 20 min and they should arrive 10 min early.
const pickupReq = (over = {}) => ({
  trip: { id: 0, label: "this trip", spaceType: "amb", tripType: "one", pickupPoint: at(0), dropPoint: at(6) },
  appointmentMinutes: H(10),
  rideMinutes: 20,
  arriveEarlyMinutes: 10,
  ...over,
})

test("planPickup: pickup is appointment - ride - early arrival, and the fewest empty miles come first", () => {
  const plan = planPickup(pickupReq(), [driver(1, { start: at(8), startLabel: "the garage" }), driver(2, { start: at(2) })])
  assert.equal(plan.idealMinutes, H(9, 30))
  assert.deepEqual(plan.options.map((o) => o.driverId), [2, 1])
  assert.equal(plan.options[1].fromLabel, "the garage")
  assert.equal(plan.options[0].pickupMinutes, H(9, 30))
})

test("planPickup: after an earlier trip the driver comes from its drop-off, not the garage", () => {
  // Driver 1's garage is far, but their 8:00 trip drops off a mile away.
  const near = driver(1, { start: at(30), trips: [trip(7, { pickupMinutes: H(8), pickupPoint: at(4), dropPoint: at(1) })] })
  const plan = planPickup(pickupReq(), [driver(2, { start: at(3) }), near])
  assert.equal(plan.options[0].driverId, 1)
  assert.equal(plan.options[0].fromLabel, "the drop-off of trip T7")
  assert.equal(plan.options[0].deadheadMiles, 1.3)
})

test("planPickup: the pickup moves to when the closest driver can be there, but never past on time", () => {
  // Drops off at the pickup address at 9:25, free at 9:35 with the buffer: 5 min after the ideal 9:30.
  const busy = (until: number) => driver(1, { trips: [trip(7, { pickupMinutes: until - 25, durationMinutes: 25, pickupPoint: at(9), dropPoint: at(0) })] })
  const moved = planPickup(pickupReq(), [busy(H(9, 25)), driver(2, { start: at(5) })])
  assert.equal(moved.options[0].driverId, 1)
  assert.equal(moved.options[0].pickupMinutes, H(9, 35))
  // Free at 9:45: the passenger would be late, so the farther driver is the only option.
  const late = planPickup(pickupReq(), [busy(H(9, 35)), driver(2, { start: at(5) })])
  assert.deepEqual(late.options.map((o) => o.driverId), [2])
  assert.match(late.unavailable[0].reason, /trip T7/)
})

test("planPickup: load time, round trips, vehicles, shifts and far-away drivers", () => {
  const wch = planPickup(pickupReq({ trip: { ...pickupReq().trip, spaceType: "wch" } }), [driver(1, { capabilities: [] }), driver(2, { capabilities: ["wch"] })], {
    serviceLevels: { amb: { load: 0, unload: 0 }, wch: { load: 5, unload: 5 }, str: { load: 0, unload: 0 }, brk: { load: 0, unload: 0 } },
  })
  assert.equal(wch.idealMinutes, H(9, 20))
  assert.deepEqual(wch.options.map((o) => o.driverId), [2])

  // Free in the morning but busy at the 11:00 return.
  const noReturn = driver(1, { trips: [trip(8, { pickupMinutes: H(11), durationMinutes: 40 })] })
  const round = planPickup(pickupReq({ trip: { ...pickupReq().trip, tripType: "round", returnPickupMinutes: H(11) } }), [noReturn, driver(2)])
  assert.deepEqual(round.options.map((o) => o.driverId), [2])

  const rest = planPickup(pickupReq(), [driver(1, { shifts: [] }), driver(2, { start: "5.10000,7.36000" }), driver(3, { active: false })])
  assert.deepEqual(rest.options, [])
  assert.deepEqual(rest.unavailable.map((u) => u.driverId), [1, 2])
  assert.equal(planPickup(pickupReq({ appointmentMinutes: 10 }), [driver(1)]).idealMinutes, null)
})

test("planPickup: real road distances replace the estimate", () => {
  const road = new Map([[roadKey(at(2), at(0)), { miles: 12, minutes: 25 }]])
  const plan = planPickup(pickupReq(), [driver(1, { start: at(2) }), driver(2, { start: at(5) })], { road })
  assert.deepEqual(plan.options.map((o) => [o.driverId, o.deadheadMiles]), [[2, 6.5], [1, 12]])
})
