package com.urbroute.captain.data.payments

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * One leg of a trip: the outbound run, or the return run of a round trip.
 * Port of `PaymentLegInput` in the Flutter app's `model/payments/payment_trip_input.dart`.
 *
 * `trips` stores legs separately (`mileage.pickup` / `mileage.return`, `actual_time.pickup` /
 * `actual_time.return`), so a formula that looks at only one of them underpays every round trip.
 */
data class PaymentLegInput(
    /** Distance actually driven on this leg (`mileage.*.miles_covered`). Per leg, so legs are summed. */
    val distanceCoveredMiles: Double = 0.0,
    /** `mileage.*.miles`: the rider app writes the same outbound figure to BOTH legs, so never summed. */
    val plannedMiles: Double = 0.0,
    /** `mileage.*.customer_miles`: typed once at booking and written to both legs, so never summed. */
    val customerMiles: Double = 0.0,
    val scheduledPickup: Instant? = null,
    val actualPickup: Instant? = null,
    val actualDrop: Instant? = null,
    /**
     * True when [actualPickup] was parsed from a string with a zone (`Z`, `+00:00`). Dart then reads its
     * clock time in UTC, which matters only for the night window; kept for parity with the admin engine.
     */
    val actualPickupIsUtc: Boolean = false,
    /** Measured waiting on this leg. Not sourced from `trips` yet, so the mapper leaves it null. */
    val waitMinutes: Double? = null,
    /** Empty minutes on this leg: pull-out to pickup, dropoff to pull-in. */
    val deadheadMinutes: Double = 0.0,
) {
    /** Minutes from actual pickup to actual drop (whole minutes, never negative). */
    val loadedMinutes: Double
        get() {
            if (actualPickup == null || actualDrop == null) return 0.0
            val minutes = PaymentDates.wholeMinutes(actualPickup, actualDrop).toDouble()
            return if (minutes < 0) 0.0 else minutes
        }

    /** Minutes the driver started later than scheduled on this leg. */
    val lateMinutes: Double
        get() {
            if (scheduledPickup == null || actualPickup == null) return 0.0
            val minutes = PaymentDates.wholeMinutes(scheduledPickup, actualPickup).toDouble()
            return if (minutes < 0) 0.0 else minutes
        }

    val wait: Double get() = waitMinutes ?: 0.0
}

/**
 * The normalised, engine-facing view of one trip. Port of `PaymentTripInput`.
 *
 * Values the `trips` table cannot supply (holiday calendar, measured waiting, shift boundaries) are
 * explicit inputs, so the caller and not the formula decides where they come from.
 */
data class PaymentTripInput(
    val tripId: Long,
    val driverId: Long,
    val vehicleId: Long? = null,
    /** Local day the trip ran on. Drives effective-dating, weekend and holiday rules. */
    val tripDate: LocalDate,
    /** `one` or `round`. */
    val tripType: String = "one",
    /** `amb`, `wch`, `str` or `brk`. */
    val spaceType: String = "amb",
    val wheelChair: Boolean = false,
    val extraPassengers: Int = 0,
    val cancelled: Boolean = false,
    val isHoliday: Boolean = false,
    val outbound: PaymentLegInput = PaymentLegInput(),
    /** The return leg of a round trip. Null for one-way trips. */
    val inbound: PaymentLegInput? = null,
    val currency: String = "USD",
) {
    val isRoundTrip: Boolean get() = tripType.lowercase() == "round"

    /** Every leg that carries billable work. */
    val legs: List<PaymentLegInput> get() = if (inbound != null) listOf(outbound, inbound) else listOf(outbound)

    val isAccessible: Boolean get() = wheelChair || spaceType.lowercase() == "wch"
    val isStretcher: Boolean get() = spaceType.lowercase() == "str"
    val hasExtraPassengers: Boolean get() = extraPassengers > 0

    /**
     * Trip distance to bill, in statute miles. Covered distance is summed across legs (each has its own
     * GPS trace); planned and customer distances take the largest leg, because both legs hold the same
     * outbound figure.
     */
    fun distance(source: PaymentDistanceSource): Double = when (source) {
        PaymentDistanceSource.MilesCovered ->
            legs.fold(0.0) { sum, leg -> sum + if (leg.distanceCoveredMiles < 0) 0.0 else leg.distanceCoveredMiles }
        PaymentDistanceSource.PlannedMiles -> legMax { it.plannedMiles }
        PaymentDistanceSource.CustomerMiles -> legMax { it.customerMiles }
    }

    val loadedMinutes: Double get() = legs.fold(0.0) { sum, leg -> sum + leg.loadedMinutes }
    val lateMinutes: Double get() = legs.fold(0.0) { sum, leg -> sum + leg.lateMinutes }
    val waitMinutes: Double get() = legs.fold(0.0) { sum, leg -> sum + leg.wait }
    val deadheadMinutes: Double get() = legs.fold(0.0) { sum, leg -> sum + leg.deadheadMinutes }

    private inline fun legMax(select: (PaymentLegInput) -> Double): Double {
        var max = 0.0
        for (leg in legs) if (select(leg) > max) max = select(leg)
        return max
    }

    /**
     * Minutes past midnight of the outbound pickup, falling back to its scheduled time, or
     * [UNKNOWN_TIME_OF_DAY] when neither exists. Callers must not treat unknown as midnight: 00:00 is inside
     * the usual night band.
     */
    val pickupMinutesOfDay: Int
        get() {
            val time = when {
                outbound.actualPickup != null ->
                    outbound.actualPickup.atZone(if (outbound.actualPickupIsUtc) ZoneOffset.UTC else PaymentDates.zone)
                outbound.scheduledPickup != null -> outbound.scheduledPickup.atZone(PaymentDates.zone)
                else -> return UNKNOWN_TIME_OF_DAY
            }
            return time.hour * 60 + time.minute
        }

    val isWeekend: Boolean get() = tripDate.dayOfWeek == DayOfWeek.SATURDAY || tripDate.dayOfWeek == DayOfWeek.SUNDAY

    /** When the driver started work on this trip, across every leg (actual, else scheduled). */
    val startAt: Instant? get() = legs.flatMap { listOf(it.actualPickup, it.scheduledPickup) }.filterNotNull().minOrNull()

    /** When the driver finished work on this trip, across every leg. */
    val endAt: Instant? get() = legs.flatMap { listOf(it.actualDrop, it.actualPickup) }.filterNotNull().maxOrNull()

    /** Stable per-day-per-driver key, used by a per-calendar-day guarantee. */
    val driverDayKey: String get() = "${driverId}_${tripDate.year}_${tripDate.monthValue}_${tripDate.dayOfMonth}"

    companion object {
        /** Sentinel for "no clock time available". */
        const val UNKNOWN_TIME_OF_DAY = -1
    }
}
