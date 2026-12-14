package com.urbroute.captain.data.payments

import java.time.Instant
import kotlin.math.max

/**
 * The itemised output of [PaymentCalculator.calculate]. Port of `PaymentCalculation` in the Flutter
 * app's `services/payments/payment_calculator.dart` (a verbatim copy of the desktop admin one).
 */
data class PaymentCalculation(
    val tripId: Long,
    val driverId: Long,
    val vehicleId: Long? = null,
    val profile: PaymentProfile? = null,

    /** True when the trip earns nothing (no profile, or an unpaid cancellation). See [skipReason]. */
    val skipped: Boolean = false,
    /** Why it was skipped, or a note such as "Cancelled trip paid as a flat cancellation fee". */
    val skipReason: String? = null,

    val distanceBilled: Double = 0.0,
    val distanceUnit: PaymentDistanceUnit = PaymentDistanceUnit.Mile,
    /** The distance the profile selected, still in miles, before conversion. */
    val rawDistanceMiles: Double = 0.0,
    val distanceCapped: Boolean = false,
    /** Distance covered by the base fare, in [distanceUnit]. */
    val includedDistance: Double = 0.0,
    /** Distance charged at the per-unit rate: `distanceBilled - includedDistance`, floored at zero. */
    val chargeableDistance: Double = 0.0,
    val billableMinutes: Double = 0.0,

    val baseAmount: Double = 0.0,
    val distanceAmount: Double = 0.0,
    val timeAmount: Double = 0.0,
    val waitAmount: Double = 0.0,
    val delayAmount: Double = 0.0,
    val deadheadAmount: Double = 0.0,
    val surchargeAmount: Double = 0.0,

    val subtotal: Double = 0.0,
    val multiplier: Double = 1.0,
    /** Applied factors by name, in Dart's order: `night`, `weekend`, `holiday`, `round_trip`. */
    val multiplierBreakdown: Map<String, Double> = emptyMap(),

    val grossAmount: Double = 0.0,
    val netAmount: Double = 0.0,
    /** True when the minimum fare lifted the result above the formula total. */
    val minimumFareApplied: Boolean = false,
    /** How many legs were billed. A round trip reports 2. */
    val legCount: Int = 1,
) {
    val isBillable: Boolean get() = !skipped && netAmount > 0
}

/**
 * The payment formula. Pure: no network, no clock reads. Port of `PaymentCalculator`.
 *
 * Calculation order (pinned by the desktop admin tests):
 *   1. cancellations are excluded unless the profile pays them
 *   2. distance is selected by the profile, converted to its unit, then capped by `max_billable_distance`
 *   3. loaded time is capped by `max_billable_minutes`
 *   4. waiting is charged only beyond `free_wait_minutes`
 *   5. lateness is charged only beyond `delay_threshold_minutes`
 *   6. deadhead is charged per minute
 *   7. flat surcharges apply once each
 *   8. applicable multipliers are multiplied together
 *   9. the result is rounded, then lifted to `minimum_fare` if needed
 *
 * `daily_guarantee` is NOT applied per trip; it is a per day / per shift floor (see the helpers below).
 */
class PaymentCalculator {
    fun calculate(trip: PaymentTripInput, profile: PaymentProfile?): PaymentCalculation {
        if (profile == null) {
            return PaymentCalculation(
                tripId = trip.tripId, driverId = trip.driverId, vehicleId = trip.vehicleId,
                skipped = true, skipReason = "No payment profile matched this trip",
            )
        }

        if (trip.cancelled) {
            if (!profile.payCancelledTrips) {
                return PaymentCalculation(
                    tripId = trip.tripId, driverId = trip.driverId, vehicleId = trip.vehicleId, profile = profile,
                    skipped = true, skipReason = "Cancelled trip is not payable under this profile",
                )
            }
            var fee = PaymentMath.applyRounding(profile.cancellationFee, profile.roundMode, profile.roundIncrement)
            // A payable cancellation is still a trip the driver turned out for, so the minimum fare applies.
            var minimumFareApplied = false
            if (fee < profile.minimumFare) {
                fee = PaymentMath.toMoney(profile.minimumFare)
                minimumFareApplied = true
            }
            return PaymentCalculation(
                tripId = trip.tripId, driverId = trip.driverId, vehicleId = trip.vehicleId, profile = profile,
                skipReason = "Cancelled trip paid as a flat cancellation fee",
                baseAmount = fee, subtotal = fee, grossAmount = fee, netAmount = fee,
                minimumFareApplied = minimumFareApplied, legCount = trip.legs.size,
            )
        }

        val rawMiles = trip.distance(profile.distanceSource)
        val converted = PaymentMath.convertMiles(rawMiles, profile.distanceUnit)

        // Bill from the reported (4 dp) value, so printed distance x printed rate reproduces the money.
        val maxDistance = profile.maxBillableDistance
        val distanceCapped = maxDistance != null && converted > maxDistance
        val billableDistance = PaymentMath.toQuantity(if (distanceCapped) maxDistance!! else converted)

        // The base fare covers the first `includedDistance` units (already in the profile's unit);
        // the per-unit rate only counts beyond that band.
        val chargeableDistance = max(billableDistance - profile.includedDistance, 0.0)
        val distanceAmount = PaymentMath.toMoney(chargeableDistance * profile.perUnitRate)

        var loadedMinutes = trip.loadedMinutes
        val maxMinutes = profile.maxBillableMinutes
        if (maxMinutes != null && loadedMinutes > maxMinutes) loadedMinutes = maxMinutes
        val timeAmount = PaymentMath.toMoney(loadedMinutes * profile.perMinuteRate)

        val billableWait = max(trip.waitMinutes - profile.freeWaitMinutes, 0.0)
        val waitAmount = PaymentMath.toMoney(billableWait * profile.waitTimeRate)

        val billableDelay = max(trip.lateMinutes - profile.delayThresholdMinutes, 0.0)
        val delayAmount = PaymentMath.toMoney(billableDelay * profile.delayRate)

        val deadheadAmount = PaymentMath.toMoney(trip.deadheadMinutes * profile.deadheadRate)

        var surcharge = 0.0
        val stretcher = trip.isStretcher
        val accessible = trip.isAccessible
        if (stretcher && profile.stretcherReplacesAccessible) {
            // Stretcher vans are usually also accessible; charging both double-bills unless opted in.
            surcharge += profile.stretcherSurcharge
        } else {
            if (accessible) surcharge += profile.accessibleSurcharge
            if (stretcher) surcharge += profile.stretcherSurcharge
        }
        if (trip.hasExtraPassengers) surcharge += profile.extraPassengerSurcharge
        val surchargeAmount = PaymentMath.toMoney(surcharge)

        val subtotal = PaymentMath.toMoney(
            profile.baseFare + distanceAmount + timeAmount + waitAmount + delayAmount + deadheadAmount + surchargeAmount,
        )

        val breakdown = LinkedHashMap<String, Double>()
        var multiplier = 1.0
        if (isWithinNightWindow(profile.nightStartMinutes, profile.nightEndMinutes, trip.pickupMinutesOfDay)) {
            multiplier *= profile.nightMultiplier
            breakdown["night"] = profile.nightMultiplier
        }
        if (trip.isWeekend) {
            multiplier *= profile.weekendMultiplier
            breakdown["weekend"] = profile.weekendMultiplier
        }
        if (trip.isHoliday) {
            multiplier *= profile.holidayMultiplier
            breakdown["holiday"] = profile.holidayMultiplier
        }
        if (trip.isRoundTrip) {
            multiplier *= profile.roundTripMultiplier
            breakdown["round_trip"] = profile.roundTripMultiplier
        }

        val grossAmount = PaymentMath.toMoney(subtotal * multiplier)
        var netAmount = PaymentMath.applyRounding(grossAmount, profile.roundMode, profile.roundIncrement)
        var minimumFareApplied = false
        if (netAmount < profile.minimumFare) {
            netAmount = PaymentMath.toMoney(profile.minimumFare)
            minimumFareApplied = true
        }

        return PaymentCalculation(
            tripId = trip.tripId, driverId = trip.driverId, vehicleId = trip.vehicleId, profile = profile,
            distanceBilled = billableDistance,
            distanceUnit = profile.distanceUnit,
            rawDistanceMiles = PaymentMath.toQuantity(rawMiles),
            distanceCapped = distanceCapped,
            includedDistance = PaymentMath.toQuantity(profile.includedDistance),
            chargeableDistance = PaymentMath.toQuantity(chargeableDistance),
            billableMinutes = PaymentMath.toQuantity(loadedMinutes),
            baseAmount = PaymentMath.toMoney(profile.baseFare),
            distanceAmount = distanceAmount,
            timeAmount = timeAmount,
            waitAmount = waitAmount,
            delayAmount = delayAmount,
            deadheadAmount = deadheadAmount,
            surchargeAmount = surchargeAmount,
            subtotal = subtotal,
            multiplier = PaymentMath.toQuantity(multiplier),
            multiplierBreakdown = breakdown,
            grossAmount = grossAmount,
            netAmount = netAmount,
            minimumFareApplied = minimumFareApplied,
            legCount = trip.legs.size,
        )
    }

    // Guarantee helpers (applied to a period's totals, never per trip)

    /** Lifts a driver-day total to the profile's `daily_guarantee`. */
    fun applyDriverDayGuarantee(
        dayTotal: Double,
        guarantee: Double,
        roundMode: PaymentRoundMode = PaymentRoundMode.Nearest,
        roundIncrement: Double = 0.01,
    ): Double {
        if (guarantee <= 0) return PaymentMath.toMoney(dayTotal)
        if (dayTotal >= guarantee) return PaymentMath.toMoney(dayTotal)
        return PaymentMath.applyRounding(guarantee, roundMode, roundIncrement)
    }

    /** Groups trips into `driverId_yyyy_M_d` buckets. */
    fun groupByDriverDay(trips: List<PaymentTripInput>): Map<String, List<PaymentTripInput>> =
        trips.groupByTo(LinkedHashMap()) { it.driverDayKey }

    /**
     * Splits each driver's trips into contiguous shifts: a new shift starts when the idle gap since the
     * previous trip's end exceeds [gapMinutes]. Trips with no timestamps get a shift per calendar day.
     */
    fun groupIntoShifts(trips: List<PaymentTripInput>, gapMinutes: Int = 480): Map<String, List<PaymentTripInput>> {
        val byDriver = LinkedHashMap<Long, MutableList<PaymentTripInput>>()
        for (trip in trips) byDriver.getOrPut(trip.driverId) { mutableListOf() }.add(trip)

        val shifts = LinkedHashMap<String, MutableList<PaymentTripInput>>()
        for ((driverId, driverTrips) in byDriver) {
            val sorted = driverTrips.sortedWith { a, b ->
                val aStart = a.startAt
                val bStart = b.startAt
                when {
                    aStart == null && bStart == null -> a.tripDate.compareTo(b.tripDate)
                    aStart == null -> 1
                    bStart == null -> -1
                    else -> aStart.compareTo(bStart)
                }
            }

            var currentKey = ""
            var previousEnd: Instant? = null
            for (trip in sorted) {
                val start = trip.startAt
                val end = trip.endAt
                val startsNewShift = if (previousEnd != null && start != null) {
                    PaymentDates.wholeMinutes(previousEnd, start) > gapMinutes.toLong()
                } else {
                    true
                }
                if (startsNewShift) {
                    val stamp = start ?: PaymentDates.startOfDay(trip.tripDate)
                    currentKey = "${driverId}_shift_${stamp.toEpochMilli()}"
                    shifts.getOrPut(currentKey) { mutableListOf() }
                }
                shifts.getOrPut(currentKey) { mutableListOf() }.add(trip)

                val candidate = end ?: start
                if (candidate != null && (previousEnd == null || candidate > previousEnd)) previousEnd = candidate
            }
        }
        return shifts
    }

    /** Groups trips for guarantee purposes according to the profile's basis. */
    fun groupForGuarantee(trips: List<PaymentTripInput>, profile: PaymentProfile): Map<String, List<PaymentTripInput>> =
        if (profile.guaranteeBasis == PaymentGuaranteeBasis.PerWorkingShift) {
            groupIntoShifts(trips, profile.guaranteeShiftGapMinutes)
        } else {
            groupByDriverDay(trips)
        }

    /** Total uplift a guarantee adds across every group (earned once per day or shift, not per trip). */
    fun applyGuaranteeAcrossGroups(groupTotals: Map<String, Double>, profile: PaymentProfile): Double {
        var uplift = 0.0
        for (total in groupTotals.values) {
            val floored = applyDriverDayGuarantee(total, profile.dailyGuarantee, profile.roundMode, profile.roundIncrement)
            if (floored > total) uplift += floored - total
        }
        return PaymentMath.toMoney(uplift)
    }

    /**
     * True when [minutesOfDay] is inside the window [startMinutes]..<[endMinutes] (wrapping past midnight
     * allowed). A zero-length window never matches, and neither does an unknown time (negative).
     */
    fun isWithinNightWindow(startMinutes: Int, endMinutes: Int, minutesOfDay: Int): Boolean {
        if (minutesOfDay < 0) return false
        val day = 24 * 60
        val start = ((startMinutes % day) + day) % day
        val end = ((endMinutes % day) + day) % day
        if (start == end) return false
        val t = minutesOfDay % day
        if (start < end) return t >= start && t < end
        return t >= start || t < end
    }
}
