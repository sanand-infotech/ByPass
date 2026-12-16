import { test } from "node:test"
import assert from "node:assert/strict"

import {
  chargesLocked,
  DEFAULT_RULES,
  defaultRatesFor,
  diffTrip,
  eventActionFor,
  noShowPlan,
  parseServiceLevels,
  rulesFromRow,
  straightMiles,
  suggestPickupTime,
  suggestReturnTime,
  willCallPickup,
} from "./rules.ts"

test("rulesFromRow: defaults, numeric strings and the distance mode", () => {
  assert.deepEqual(rulesFromRow(null), DEFAULT_RULES)
  const r = rulesFromRow({ pickup_calc: "distance", average_speed_mph: "30.00", default_per_mile_rate: "2.50", auto_cancel_return_on_no_show: false })
  assert.equal(r.pickupCalc, "distance")
  assert.equal(r.averageSpeedMph, 30)
  assert.equal(r.defaultPerMileRate, 2.5)
  assert.equal(r.autoCancelReturnOnNoShow, false)
  assert.equal(r.lateAfterMinutes, 15)
})

test("suggestPickupTime: fixed lead, distance lead, clamped to the day", () => {
  assert.equal(suggestPickupTime("10:00", DEFAULT_RULES), "09:30")
  const distance = { ...DEFAULT_RULES, pickupCalc: "distance" as const, averageSpeedMph: 26 }
  // 10 mi × 1.3 = 13 road miles at 26 mph = 30 min, plus the 30 min lead
  assert.equal(suggestPickupTime("10:00:00", distance, 10), "09:00")
  assert.equal(suggestPickupTime("10:00", distance, null), "09:30")
  assert.equal(suggestPickupTime("00:10", DEFAULT_RULES), "00:00")
  assert.equal(suggestPickupTime("nope", DEFAULT_RULES), null)
})

test("levels of service add load + unload time to the lead", () => {
  // wheelchair: 5 load + 5 unload on top of the 30 min lead
  assert.equal(suggestPickupTime("10:00", DEFAULT_RULES, null, "wch"), "09:20")
  assert.equal(suggestPickupTime("10:00", DEFAULT_RULES, null, "amb"), "09:30")
  const custom = { ...DEFAULT_RULES, serviceLevels: parseServiceLevels({ str: { load: 20, unload: "15" }, amb: { load: -3 } }) }
  assert.equal(suggestPickupTime("10:00", custom, null, "str"), "08:55")
  assert.equal(custom.serviceLevels.amb.load, 0)
})

test("suggestReturnTime and willCallPickup", () => {
  assert.equal(suggestReturnTime("10:30", DEFAULT_RULES), "11:30")
  assert.equal(suggestReturnTime("23:30", DEFAULT_RULES), "23:59")
  assert.equal(willCallPickup(14 * 60 + 50, DEFAULT_RULES), "15:05:00")
})

test("straightMiles", () => {
  const m = straightMiles("39.7817,-89.6501", "39.7990,-89.6440")
  assert.ok(m != null && m > 1.1 && m < 1.3, String(m))
  assert.equal(straightMiles(null, "1,1"), null)
  assert.equal(straightMiles("0,0", "1,1"), null)
})

test("defaultRatesFor: funding source rate card first, then the org's", () => {
  const org = { defaultBaseRate: 10, defaultPerMileRate: 1.5 }
  assert.deepEqual(defaultRatesFor({ base_rate: "20", per_mile_rate: null }, org), { fixed: 20, perMile: 0 })
  assert.deepEqual(defaultRatesFor({ base_rate: null, per_mile_rate: null }, org), { fixed: 10, perMile: 1.5 })
  assert.deepEqual(defaultRatesFor(null, org), { fixed: 10, perMile: 1.5 })
})

test("diffTrip lists only shown fields that really changed", () => {
  const before = { trip_time_only: "09:00:00", driver_id: 3, pick_up_otp: "1234", pickup_comment: null, pick_up_address: { city: "A", street: "1" } }
  const changes = diffTrip(before, {
    trip_time_only: "09:30",
    driver_id: 3,
    pick_up_otp: "9999",
    pickup_comment: "",
    pick_up_address: { street: "1", city: "A" },
  })
  assert.deepEqual(changes, [{ field: "trip_time_only", from: "09:00:00", to: "09:30" }])
  assert.deepEqual(diffTrip({ trip_time_only: "09:00:00" }, { trip_time_only: "09:00" }), [])
})

test("noShowPlan cancels the return leg only on the outbound of a round trip, when the org says so", () => {
  const now = "2026-12-12T10:00:00Z"
  assert.equal(noShowPlan({ trip_type: "round", appt_completed: false }, DEFAULT_RULES, now).returnCancelled, true)
  assert.equal(noShowPlan({ trip_type: "round", appt_completed: true }, DEFAULT_RULES, now).returnCancelled, false)
  assert.equal(noShowPlan({ trip_type: "one", appt_completed: false }, DEFAULT_RULES, now).returnCancelled, false)
  const off = noShowPlan({ trip_type: "round", appt_completed: false }, { autoCancelReturnOnNoShow: false }, now)
  assert.equal(off.returnCancelled, false)
  assert.equal(off.patch.trip_status, "cancelled")
  assert.equal(off.patch.no_show_at, now)
})

test("chargesLocked", () => {
  assert.equal(chargesLocked({ billed_at: "2026-12-01" }, { lock_charges_after_billed: true }), true)
  assert.equal(chargesLocked({ billed_at: "2026-12-01" }, { lock_charges_after_billed: false }), false)
  assert.equal(chargesLocked({ billed_at: null }, { lock_charges_after_billed: true }), false)
})

test("eventActionFor", () => {
  assert.equal(eventActionFor([{ field: "trip_status", from: "pending", to: "cancelled" }, { field: "driver_id", from: 1, to: null }]), "cancelled")
  assert.equal(eventActionFor([{ field: "driver_id", from: null, to: 4 }]), "assigned")
  assert.equal(eventActionFor([{ field: "driver_id", from: 4, to: null }]), "unassigned")
  assert.equal(eventActionFor([{ field: "trip_status", from: "pending", to: "started" }]), "status")
  assert.equal(eventActionFor([{ field: "trip_time_only", from: "09:00", to: "10:00" }, { field: "driver_id", from: null, to: 4 }]), "updated")
})

test("closest driver mode: settings row, and the estimate shown before the drivers are checked", () => {
  const r = rulesFromRow({ pickup_calc: "driver", arrive_early_minutes: 0, garage_address: " 1 Depot Rd ", garage_latlong: "39.8,-89.6" })
  assert.equal(r.pickupCalc, "driver")
  assert.equal(r.arriveEarlyMinutes, 0)
  assert.equal(r.garageAddress, "1 Depot Rd")
  assert.equal(r.garagePoint, "39.8,-89.6")
  assert.equal(rulesFromRow({ pickup_calc: "fixed" }).arriveEarlyMinutes, DEFAULT_RULES.arriveEarlyMinutes)
  const rules = { ...DEFAULT_RULES, pickupCalc: "driver" as const, averageSpeedMph: 26, arriveEarlyMinutes: 10 }
  assert.equal(suggestPickupTime("10:00", rules, 10), "09:20")
  assert.equal(suggestPickupTime("10:00", rules, null), "09:30")
})
