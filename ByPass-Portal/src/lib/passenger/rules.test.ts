import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  bookTripSchema,
  buildPassengerBooking,
  buildPassengerPatch,
  cancelTripSchema,
  feedbackSchema,
  leadTimeProblem,
  markNotificationsReadSchema,
  mergeVerifiedMileage,
  normalizeTime,
  passengerPermissions,
  passengerRuleConfig,
  scheduleProblem,
  updateProfileSchema,
  updateTripSchema,
  zonedToEpochMs,
  type PassengerRuleConfig,
  type PassengerTripState,
} from "./rules.ts"

const cfg: PassengerRuleConfig = { bookingLeadMinutes: 60, changeCutoffMinutes: 60, timeZone: "America/New_York" }
// 2026-07-15 08:00 in New York (EDT, UTC-4) is 12:00Z.
const NOW = Date.UTC(2026, 6, 15, 12, 0, 0)

const addr = { street: "1 Main St", city: "Columbus", state: "OH", zipcode: "43004" }
const clinic = { street: "9 Care Way", city: "Columbus", state: "OH", zipcode: "43004" }

function trip(over: Partial<PassengerTripState & { pick_up_address: unknown; drop_off_address: unknown }> = {}) {
  return {
    trip_status: "pending",
    trip_type: "one",
    appt_completed: false,
    trip_date: "2026-07-16",
    trip_time_only: "09:00:00",
    appointment_date: "2026-07-16",
    appointment_time_only: "10:00:00",
    return_trip_date: null,
    return_trip_time_only: null,
    return_appointment_date: null,
    return_appointment_time_only: null,
    pick_up_address: addr,
    drop_off_address: clinic,
    ...over,
  }
}

describe("time helpers", () => {
  it("normalizes 24 hour times and rejects the rest", () => {
    assert.equal(normalizeTime("09:30"), "09:30:00")
    assert.equal(normalizeTime("23:59:10"), "23:59:10")
    assert.equal(normalizeTime("9:30"), null)
    assert.equal(normalizeTime("24:00"), null)
  })

  it("converts New York wall-clock time across daylight saving", () => {
    assert.equal(zonedToEpochMs("2026-01-15", "09:00", "America/New_York"), Date.UTC(2026, 0, 15, 14, 0, 0))
    assert.equal(zonedToEpochMs("2026-07-15", "09:00", "America/New_York"), Date.UTC(2026, 6, 15, 13, 0, 0))
  })

  it("rejects impossible dates", () => {
    assert.equal(zonedToEpochMs("2026-02-30", "09:00", "America/New_York"), null)
  })

  it("reads limits from the environment and falls back on bad values", () => {
    const c = passengerRuleConfig({ PASSENGER_BOOKING_MIN_LEAD_MINUTES: "120", PASSENGER_CHANGE_CUTOFF_MINUTES: "x", PASSENGER_TIME_ZONE: "Asia/Kolkata" })
    assert.deepEqual(c, { bookingLeadMinutes: 120, changeCutoffMinutes: 60, timeZone: "Asia/Kolkata" })
  })
})

describe("schedule rules", () => {
  it("requires the appointment to follow the pickup", () => {
    const base = { tripDate: "2026-07-16", tripTime: "09:00", appointmentDate: null, appointmentTime: "08:00", isRound: false }
    assert.match(scheduleProblem(base) ?? "", /appointment cannot be before/)
    assert.equal(scheduleProblem({ ...base, appointmentTime: "10:00" }), null)
  })

  it("requires a round trip return after the appointment", () => {
    const base = { tripDate: "2026-07-16", tripTime: "09:00", appointmentDate: "2026-07-16", appointmentTime: "10:00", isRound: true }
    assert.match(scheduleProblem(base) ?? "", /return pickup date and time/)
    assert.match(scheduleProblem({ ...base, returnTripDate: "2026-07-16", returnTripTime: "09:30" }) ?? "", /return pickup cannot be before/)
    assert.equal(scheduleProblem({ ...base, returnTripDate: "2026-07-16", returnTripTime: "11:00" }), null)
  })

  it("enforces the booking lead time", () => {
    assert.match(leadTimeProblem("2026-07-15", "08:30", cfg, NOW) ?? "", /notice/)
    assert.equal(leadTimeProblem("2026-07-15", "09:30", cfg, NOW), null)
  })
})

describe("permissions", () => {
  it("allows everything on a pending trip well before pickup", () => {
    const p = passengerPermissions(trip(), cfg, NOW)
    assert.deepEqual(p.editableLegs, ["outbound"])
    assert.equal(p.canCancel && p.canEditSchedule && p.canVerifyLocation && p.canEditNotes, true)
    assert.equal(p.canGiveFeedback, false)
    assert.equal(p.lateCancellation, false)
  })

  it("closes schedule edits inside the cut-off but still allows a late cancel", () => {
    const p = passengerPermissions(trip({ trip_date: "2026-07-15", trip_time_only: "08:30:00", appointment_date: "2026-07-15" }), cfg, NOW)
    assert.equal(p.canEditSchedule, false)
    assert.equal(p.canCancel, true)
    assert.equal(p.lateCancellation, true)
  })

  it("locks the trip once the passenger is picked up", () => {
    const p = passengerPermissions(trip({ trip_status: "pickedUp" }), cfg, NOW)
    assert.equal(p.canCancel || p.canEditSchedule || p.canVerifyLocation || p.canEditNotes, false)
  })

  it("opens feedback only after the drop-off", () => {
    assert.equal(passengerPermissions(trip({ trip_status: "droppedOff" }), cfg, NOW).canGiveFeedback, true)
    assert.equal(passengerPermissions(trip({ trip_status: "completed" }), cfg, NOW).canGiveFeedback, true)
    assert.equal(passengerPermissions(trip({ trip_status: "cancelled" }), cfg, NOW).canGiveFeedback, false)
  })

  it("moves a round trip to its return leg once the appointment leg is done", () => {
    const t = trip({
      trip_type: "round", appt_completed: true,
      return_trip_date: "2026-07-16", return_trip_time_only: "12:00:00",
    })
    assert.deepEqual(passengerPermissions(t, cfg, NOW).editableLegs, ["return"])
  })
})

describe("booking", () => {
  const body = {
    tripDate: "2026-07-16", tripTime: "09:00", appointmentTime: "10:00",
    pickUpAddress: addr, dropOffAddress: clinic, spaceType: "wch" as const,
  }

  it("builds a pending, unassigned, unbilled trip owned by the passenger", () => {
    const row = buildPassengerBooking(3, 77, bookTripSchema.parse(body), { now: 1_700_000_123_456, rand: () => 0 })
    assert.equal(row.org_id, 3)
    assert.equal(row.passenger_id, 77)
    assert.equal(row.trip_status, "pending")
    assert.equal(row.driver_id, null)
    assert.equal(row.funding_source, null)
    assert.equal(row.charges_per_mile, null)
    assert.equal(row.fixed_charges, null)
    assert.equal(row.authorization, null)
    assert.equal(row.pick_up_otp, null)
    assert.equal(row.wheel_chair, true)
    assert.equal(row.trip_time_only, "09:00:00")
    assert.equal(row.appointment_date, "2026-07-16")
    assert.equal(row.location_verified_by_user, false)
  })

  it("rejects fields a passenger must never set", () => {
    for (const extra of [{ driverId: 5 }, { tripStatus: "completed" }, { chargesPerMile: 3 }, { fundingSourceId: 1 }, { passengerId: 9 }]) {
      assert.equal(bookTripSchema.safeParse({ ...body, ...extra }).success, false)
    }
  })

  it("requires an appointment time and complete addresses", () => {
    assert.equal(bookTripSchema.safeParse({ ...body, appointmentTime: undefined }).success, false)
    assert.equal(bookTripSchema.safeParse({ ...body, pickUpAddress: { street: "x" } }).success, false)
  })
})

describe("editing a trip", () => {
  const edit = (t: ReturnType<typeof trip>, v: Record<string, unknown>) =>
    buildPassengerPatch(t, updateTripSchema.parse(v), cfg, NOW)

  it("reschedules a pending trip and flags the change", () => {
    const r = edit(trip(), { tripTime: "09:30" })
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.patch.trip_time_only, "09:30:00")
      assert.equal(r.scheduleOrAddressChanged, true)
    }
  })

  it("keeps comment-only edits free of schedule side effects", () => {
    const r = edit(trip(), { pickupComment: "Gate code 1234" })
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.scheduleOrAddressChanged, false)
      assert.equal(r.resetVerification, false)
      assert.equal(r.patch.location_verified_by_user, undefined)
    }
  })

  it("allows notes after the cut-off but not the schedule", () => {
    const late = trip({ trip_date: "2026-07-15", trip_time_only: "08:30:00", appointment_date: "2026-07-15" })
    assert.equal(edit(late, { pickupComment: "I use a cane" }).ok, true)
    const r = edit(late, { tripTime: "08:45" })
    assert.equal(r.ok, false)
    if (!r.ok) assert.equal(r.code, "change_closed")
  })

  it("rejects an edit that breaks the order or the lead time", () => {
    const order = edit(trip(), { appointmentTime: "08:00" })
    assert.equal(order.ok === false && order.code, "invalid_schedule")
    const soon = edit(trip(), { tripDate: "2026-07-15", tripTime: "08:20", appointmentDate: "2026-07-15", appointmentTime: "09:00" })
    assert.equal(soon.ok === false && soon.code, "too_soon")
  })

  it("clears the old pins and the verified flag when an address moves", () => {
    const r = edit(trip(), { dropOffAddress: { ...clinic, street: "22 Other Rd" } })
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.patch.drop_latlong, null)
      assert.equal(r.patch.location_verified_by_user, false)
      assert.equal(r.resetVerification, true)
    }
  })

  it("keeps the pins when the same address is re-sent", () => {
    const r = edit(trip(), { pickUpAddress: { ...addr, street: "1  main st" } })
    assert.equal(r.ok, true)
    if (r.ok) assert.equal(r.patch.pickup_latlong, undefined)
  })

  it("refuses return-leg edits on a one-way trip", () => {
    const r = edit(trip(), { returnTripTime: "12:00" })
    assert.equal(r.ok === false && r.code, "invalid_request")
  })

  it("only lets the return leg change once the outbound leg is done", () => {
    const t = trip({ trip_type: "round", appt_completed: true, return_trip_date: "2026-07-16", return_trip_time_only: "12:00:00" })
    assert.equal(edit(t, { returnTripTime: "13:00" }).ok, true)
    const r = edit(t, { tripTime: "08:00" })
    assert.equal(r.ok === false && r.code, "change_closed")
  })

  it("refuses edits once the driver is on the way to the passenger's pickup", () => {
    const r = edit(trip({ trip_status: "started" }), { tripTime: "09:30" })
    assert.equal(r.ok === false && r.code, "change_closed")
  })

  it("rejects unknown fields and empty bodies", () => {
    assert.equal(updateTripSchema.safeParse({ driverId: 4 }).success, false)
    assert.equal(updateTripSchema.safeParse({}).success, false)
  })
})

describe("mileage, cancel, feedback and profile", () => {
  it("keeps the driver's miles_covered and ignores client miles", () => {
    const m = mergeVerifiedMileage({ pickup: { miles: 1, miles_covered: 6.2, customer_miles: 1 } }, 5.456, false) as unknown as Record<string, Record<string, number>>
    assert.equal(m.pickup.miles, 5.46)
    assert.equal(m.pickup.customer_miles, 5.46)
    assert.equal(m.pickup.miles_covered, 6.2)
    assert.equal(m.return.miles, 0)
    assert.equal(mergeVerifiedMileage(null, null, false), null)
  })

  it("sets both legs for a round trip", () => {
    const m = mergeVerifiedMileage(null, 4, true) as unknown as Record<string, Record<string, number>>
    assert.equal(m.return.miles, 4)
  })

  it("requires a cancellation reason", () => {
    assert.equal(cancelTripSchema.safeParse({ reason: " " }).success, false)
    assert.equal(cancelTripSchema.safeParse({ reason: "Appointment moved" }).success, true)
  })

  it("accepts half-star ratings only within 0.5 to 5", () => {
    assert.equal(feedbackSchema.safeParse({ rating: 4.5 }).success, true)
    assert.equal(feedbackSchema.safeParse({ rating: 4.3 }).success, false)
    assert.equal(feedbackSchema.safeParse({ rating: 0 }).success, false)
    assert.equal(feedbackSchema.safeParse({ rating: 5.5 }).success, false)
  })

  it("lets a passenger edit contact details but never admin fields", () => {
    assert.equal(updateProfileSchema.safeParse({ dropOffPhone: "6145550101", fcmToken: "tok" }).success, true)
    for (const bad of [{ clientCode: "X" }, { dob: "1990-01-01" }, { comment: "vip" }, { isActive: false }, { orgId: 2 }]) {
      assert.equal(updateProfileSchema.safeParse(bad).success, false)
    }
  })

  it("marks notifications read by ids or all, never both or neither", () => {
    assert.equal(markNotificationsReadSchema.safeParse({ ids: [1, 2] }).success, true)
    assert.equal(markNotificationsReadSchema.safeParse({ all: true }).success, true)
    assert.equal(markNotificationsReadSchema.safeParse({}).success, false)
    assert.equal(markNotificationsReadSchema.safeParse({ ids: [1], all: true }).success, false)
    assert.equal(markNotificationsReadSchema.safeParse({ ids: [] }).success, false)
    assert.equal(markNotificationsReadSchema.safeParse({ all: false }).success, false)
  })
})