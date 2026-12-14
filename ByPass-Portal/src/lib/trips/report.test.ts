import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildTripReport, parseFeedback, signatureDataUrl, wallClockMs, type ReportRow } from "./report.ts"

const TZ = "America/Chicago" // CST (UTC-6) on 2026-12-08
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]

function row(over: Partial<ReportRow> = {}): ReportRow {
  return {
    trip_type: "one",
    trip_status: "completed",
    trip_date: "2026-12-08",
    appointment_date: "2026-12-08",
    return_trip_date: null,
    trip_time_only: "09:00:00",
    appointment_time_only: "09:30:00",
    return_trip_time_only: null,
    return_appointment_time_only: null,
    actual_time: { pickup: { pickup: "2026-12-08T15:04:00Z", drop: "2026-12-08T15:27:00Z" }, return: { pickup: null, drop: null } },
    mileage: { pickup: { miles: 5.4, miles_covered: 6.13, customer_miles: "5.4" }, return: { miles: 0, miles_covered: 0, customer_miles: "0" } },
    signature_timestamp: { pickup: "2026-12-08T15:27:30Z", return: null },
    appt_sign: PNG,
    return_sign: null,
    passenger_feedback: null,
    driver_feedback: null,
    cancelled_by_passenger: false,
    user_cancellation_reason: null,
    ...over,
  }
}

describe("wallClockMs", () => {
  it("reads wall-clock times in the org zone", () => {
    assert.equal(wallClockMs("2026-12-08", "09:00:00", TZ), Date.UTC(2026, 11, 8, 15, 0))
    assert.equal(wallClockMs("2026-07-08", "09:00", TZ), Date.UTC(2026, 6, 8, 14, 0))
    assert.equal(wallClockMs(null, "09:00", TZ), null)
    assert.equal(wallClockMs("2026-12-08", "", TZ), null)
  })
})

describe("trip report", () => {
  it("reports times, delays, ride length and miles for a one-way trip", () => {
    const r = buildTripReport(row(), TZ)
    assert.equal(r.outbound.pickedUpAt, "2026-12-08T15:04:00.000Z")
    assert.equal(r.outbound.pickupDelayMinutes, 4)
    assert.equal(r.outbound.arrivalDelayMinutes, -3)
    assert.equal(r.outbound.arrival, "on_time")
    assert.equal(r.outbound.rideMinutes, 23)
    assert.deepEqual([r.outbound.milesCovered, r.outbound.routeMiles, r.outbound.billedMiles], [6.13, 5.4, 5.4])
    assert.equal(r.outbound.signedAt, "2026-12-08T15:27:30.000Z")
    assert.ok(r.outbound.signature?.startsWith("data:image/png;base64,"))
    assert.equal(r.return, null)
    assert.equal(r.hasRunData, true)
  })

  it("flags a late arrival past the grace period, and an early one", () => {
    const late = buildTripReport(row({ actual_time: { pickup: { pickup: "2026-12-08T15:20:00Z", drop: "2026-12-08T15:40:00Z" } } }), TZ)
    assert.equal(late.outbound.arrival, "late")
    assert.equal(late.outbound.arrivalDelayMinutes, 10)
    const early = buildTripReport(row({ actual_time: { pickup: { pickup: "2026-12-08T14:20:00Z", drop: "2026-12-08T14:45:00Z" } } }), TZ)
    assert.equal(early.outbound.arrival, "early")
  })

  it("reports the return leg of a round trip without judging its arrival", () => {
    const r = buildTripReport(
      row({
        trip_type: "round",
        return_trip_time_only: "13:00:00",
        actual_time: {
          pickup: { pickup: "2026-12-08T15:04:00Z", drop: "2026-12-08T15:27:00Z" },
          return: { pickup: "2026-12-08T19:10:00Z", drop: "2026-12-08T19:31:00Z" },
        },
        return_sign: PNG,
      }),
      TZ
    )
    assert.equal(r.return?.pickupDelayMinutes, 10)
    assert.equal(r.return?.arrival, null)
    assert.equal(r.return?.rideMinutes, 21)
    assert.ok(r.return?.signature)
  })

  it("has no run data when the driver app recorded nothing", () => {
    const r = buildTripReport(
      row({ actual_time: null, mileage: null, signature_timestamp: null, appt_sign: null }),
      TZ
    )
    assert.equal(r.hasRunData, false)
    assert.equal(r.outbound.pickupDelayMinutes, null)
    assert.equal(r.outbound.arrival, null)
  })

  it("shows the cancellation reason only on cancelled trips", () => {
    assert.equal(buildTripReport(row({ user_cancellation_reason: "Old reason" }), TZ).cancellationReason, null)
    const c = buildTripReport(row({ trip_status: "cancelled", cancelled_by_passenger: true, user_cancellation_reason: "Appointment moved" }), TZ)
    assert.equal(c.cancellationReason, "Appointment moved")
    assert.equal(c.cancelledByPassenger, true)
  })

  it("ignores negative ride lengths from clock errors", () => {
    const r = buildTripReport(row({ actual_time: { pickup: { pickup: "2026-12-08T15:30:00Z", drop: "2026-12-08T15:00:00Z" } } }), TZ)
    assert.equal(r.outbound.rideMinutes, null)
  })
})

describe("feedback and signatures", () => {
  it("reads feedback from either app", () => {
    assert.deepEqual(parseFeedback({ rating: 4.5, feedback: "Great", created_at: "2026-12-08T16:00:00Z" }), {
      rating: 4.5,
      text: "Great",
      at: "2026-12-08T16:00:00.000Z",
    })
    assert.deepEqual(parseFeedback({ rating: 3 }), { rating: 3, text: null, at: null })
    assert.equal(parseFeedback({ rating: 0, feedback: " " }), null)
    assert.equal(parseFeedback("x"), null)
  })

  it("accepts only real PNG bytes", () => {
    assert.ok(signatureDataUrl(PNG))
    assert.equal(signatureDataUrl([1, 2, 3, 4, 5, 6, 7, 8, 9]), null)
    assert.equal(signatureDataUrl([...PNG.slice(0, 8), 300]), null)
    assert.equal(signatureDataUrl(null), null)
  })
})
