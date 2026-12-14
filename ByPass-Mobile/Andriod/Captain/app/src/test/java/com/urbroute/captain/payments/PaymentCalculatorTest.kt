package com.urbroute.captain.payments

import com.urbroute.captain.data.payments.ConfirmedRunItem
import com.urbroute.captain.data.payments.PaymentCalculator
import com.urbroute.captain.data.payments.PaymentDates
import com.urbroute.captain.data.payments.PaymentDistanceSource
import com.urbroute.captain.data.payments.PaymentDistanceUnit
import com.urbroute.captain.data.payments.PaymentLegInput
import com.urbroute.captain.data.payments.PaymentMath
import com.urbroute.captain.data.payments.PaymentProfile
import com.urbroute.captain.data.payments.PaymentProfileResolver
import com.urbroute.captain.data.payments.PaymentProfileScope
import com.urbroute.captain.data.payments.PaymentRoundMode
import com.urbroute.captain.data.payments.PaymentTripInput
import com.urbroute.captain.data.payments.TripEarnings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

/*
 * Ports of the desktop admin payment tests (desktopadmin/test/payment/) via the iOS
 * PaymentCalculatorTests, which pin the formula the driver app must reproduce to the cent.
 */

internal fun local(year: Int, month: Int, day: Int, hour: Int = 0, minute: Int = 0): Instant =
    PaymentDates.local(year, month, day, hour, minute)

internal fun dayOf(instant: Instant): LocalDate = instant.atZone(PaymentDates.zone).toLocalDate()

/** 2026-03-11 is a Wednesday; 2026-03-14 a Saturday. */
internal val wednesday = local(2026, 3, 11, 10, 0)
internal val saturdayNight = local(2026, 3, 14, 23, 30)

/** Test profile: like the Dart `_profile` helper, rounding defaults to none. */
internal fun profile(
    id: Long = 1, scope: PaymentProfileScope = PaymentProfileScope.Default, driverId: Long? = null, vehicleId: Long? = null,
    priority: Long = 100, isActive: Boolean = true, effectiveFrom: LocalDate? = null, effectiveTo: LocalDate? = null,
    distanceUnit: PaymentDistanceUnit = PaymentDistanceUnit.Mile, distanceSource: PaymentDistanceSource = PaymentDistanceSource.MilesCovered,
    baseFare: Double = 0.0, includedDistance: Double = 0.0, perUnitRate: Double = 0.0, perMinuteRate: Double = 0.0,
    minimumFare: Double = 0.0, maxBillableDistance: Double? = null, delayThresholdMinutes: Double = 0.0, delayRate: Double = 0.0,
    freeWaitMinutes: Double = 0.0, waitTimeRate: Double = 0.0, deadheadRate: Double = 0.0,
    nightMultiplier: Double = 1.0, weekendMultiplier: Double = 1.0, holidayMultiplier: Double = 1.0, roundTripMultiplier: Double = 1.0,
    accessibleSurcharge: Double = 0.0, extraPassengerSurcharge: Double = 0.0,
    payCancelledTrips: Boolean = false, cancellationFee: Double = 0.0,
    roundMode: PaymentRoundMode = PaymentRoundMode.None, roundIncrement: Double = 0.01,
) = PaymentProfile(
    id = id, name = "Standard", scope = scope, driverId = driverId, vehicleId = vehicleId, priority = priority,
    isActive = isActive, effectiveFrom = effectiveFrom, effectiveTo = effectiveTo,
    distanceUnit = distanceUnit, distanceSource = distanceSource,
    baseFare = baseFare, includedDistance = includedDistance, perUnitRate = perUnitRate, perMinuteRate = perMinuteRate,
    minimumFare = minimumFare, maxBillableDistance = maxBillableDistance,
    delayThresholdMinutes = delayThresholdMinutes, delayRate = delayRate,
    freeWaitMinutes = freeWaitMinutes, waitTimeRate = waitTimeRate, deadheadRate = deadheadRate,
    nightMultiplier = nightMultiplier, weekendMultiplier = weekendMultiplier, holidayMultiplier = holidayMultiplier,
    roundTripMultiplier = roundTripMultiplier, accessibleSurcharge = accessibleSurcharge,
    extraPassengerSurcharge = extraPassengerSurcharge,
    payCancelledTrips = payCancelledTrips, cancellationFee = cancellationFee,
    roundMode = roundMode, roundIncrement = roundIncrement,
)

internal fun trip(
    tripDate: Instant = wednesday, tripType: String = "one", spaceType: String = "amb", extraPassengers: Int = 0,
    cancelled: Boolean = false, isHoliday: Boolean = false,
    miles: Double = 0.0, plannedMiles: Double = 0.0, customerMiles: Double = 0.0,
    scheduledPickup: Instant? = null, actualPickup: Instant? = null, actualDrop: Instant? = null,
    waitMinutes: Double? = null, deadheadMinutes: Double = 0.0, inbound: PaymentLegInput? = null,
) = PaymentTripInput(
    tripId = 100, driverId = 7, vehicleId = 3, tripDate = dayOf(tripDate), tripType = tripType, spaceType = spaceType,
    extraPassengers = extraPassengers, cancelled = cancelled, isHoliday = isHoliday,
    outbound = PaymentLegInput(
        distanceCoveredMiles = miles, plannedMiles = plannedMiles, customerMiles = customerMiles,
        scheduledPickup = scheduledPickup, actualPickup = actualPickup, actualDrop = actualDrop,
        waitMinutes = waitMinutes, deadheadMinutes = deadheadMinutes,
    ),
    inbound = inbound,
)

internal fun roundTrip(
    outboundMiles: Double = 0.0, inboundMiles: Double = 0.0, plannedMiles: Double = 0.0, customerMiles: Double = 0.0,
    actualPickup: Instant? = null, actualDrop: Instant? = null,
    returnScheduled: Instant? = null, returnPickup: Instant? = null, returnDrop: Instant? = null,
) = trip(
    tripType = "round", miles = outboundMiles, plannedMiles = plannedMiles, customerMiles = customerMiles,
    actualPickup = actualPickup, actualDrop = actualDrop,
    inbound = PaymentLegInput(
        distanceCoveredMiles = inboundMiles, plannedMiles = plannedMiles, customerMiles = customerMiles,
        scheduledPickup = returnScheduled, actualPickup = returnPickup, actualDrop = returnDrop,
    ),
)

internal val calc = PaymentCalculator()

/** Exact double equality, like Swift's `==`. */
internal fun same(expected: Double, actual: Double) = assertEquals(expected, actual, 0.0)

class BaseAndDistanceTest {
    @Test fun addsBaseFareToDistanceTimesRate() {
        val result = calc.calculate(trip(miles = 10.0), profile(baseFare = 5.0, perUnitRate = 1.5))
        same(5.0, result.baseAmount)
        same(15.0, result.distanceAmount)
        same(20.0, result.subtotal)
        same(20.0, result.netAmount)
        assertFalse(result.skipped)
    }

    @Test fun workedExamplePaysFortyDollars() {
        // Base $20 covers 5 miles; 15 miles at $2 beyond the band = 20 + 10 * 2.
        val result = calc.calculate(trip(miles = 15.0), profile(baseFare = 20.0, includedDistance = 5.0, perUnitRate = 2.0))
        same(10.0, result.chargeableDistance)
        same(20.0, result.distanceAmount)
        same(40.0, result.netAmount)
    }

    @Test fun tripInsideIncludedBandPaysBaseOnly() {
        val inside = calc.calculate(trip(miles = 3.0), profile(baseFare = 20.0, includedDistance = 5.0, perUnitRate = 2.0))
        val onBoundary = calc.calculate(trip(miles = 5.0), profile(baseFare = 20.0, includedDistance = 5.0, perUnitRate = 2.0))
        same(0.0, inside.chargeableDistance)
        same(20.0, inside.netAmount)
        same(20.0, onBoundary.netAmount)
    }

    @Test fun billsTheSelectedDistanceSource() {
        val t = trip(miles = 10.0, plannedMiles = 20.0, customerMiles = 30.0)
        same(10.0, calc.calculate(t, profile(perUnitRate = 1.0)).distanceBilled)
        same(20.0, calc.calculate(t, profile(distanceSource = PaymentDistanceSource.PlannedMiles, perUnitRate = 1.0)).distanceBilled)
        same(30.0, calc.calculate(t, profile(distanceSource = PaymentDistanceSource.CustomerMiles, perUnitRate = 1.0)).distanceBilled)
    }

    @Test fun convertsIntoKilometres() {
        val km = calc.calculate(trip(miles = 10.0), profile(distanceUnit = PaymentDistanceUnit.Km, perUnitRate = 1.0))
        assertEquals(16.0934, km.distanceBilled, 0.0001)
        same(16.09, km.distanceAmount)
    }

    @Test fun capsAtMaxBillableDistance() {
        val result = calc.calculate(trip(miles = 50.0), profile(perUnitRate = 1.0, maxBillableDistance = 20.0))
        same(20.0, result.distanceBilled)
        assertTrue(result.distanceCapped)
        same(50.0, result.rawDistanceMiles)
        same(20.0, result.distanceAmount)
    }

    @Test fun reportedDistanceTimesRateReconciles() {
        val result = calc.calculate(trip(miles = 7.3), profile(distanceUnit = PaymentDistanceUnit.Km, perUnitRate = 0.85))
        same(11.7482, result.distanceBilled)
        same(9.99, result.distanceAmount)
        same(PaymentMath.toMoney(result.distanceBilled * 0.85), result.distanceAmount)
    }
}

class MinimumFareTest {
    @Test fun liftsTotalToMinimumFare() {
        val result = calc.calculate(trip(miles = 1.0), profile(perUnitRate = 1.0, minimumFare = 15.0))
        same(15.0, result.netAmount)
        assertTrue(result.minimumFareApplied)
    }

    @Test fun leavesTotalAboveMinimumAlone() {
        val result = calc.calculate(trip(miles = 100.0), profile(perUnitRate = 1.0, minimumFare = 15.0))
        same(100.0, result.netAmount)
        assertFalse(result.minimumFareApplied)
    }

    @Test fun minimumIsAFloorNotAMultipliedBase() {
        val result = calc.calculate(trip(tripType = "round", miles = 1.0), profile(perUnitRate = 1.0, minimumFare = 15.0, roundTripMultiplier = 2.0))
        same(15.0, result.netAmount)
    }

    @Test fun rounding() {
        same(10.5, calc.calculate(trip(miles = 10.04), profile(perUnitRate = 1.0, roundMode = PaymentRoundMode.Up, roundIncrement = 0.5)).netAmount)
        same(10.0, calc.calculate(trip(miles = 10.04), profile(perUnitRate = 1.0, roundMode = PaymentRoundMode.Down, roundIncrement = 0.5)).netAmount)
        same(10.0, calc.calculate(trip(miles = 10.2), profile(perUnitRate = 1.0, roundMode = PaymentRoundMode.Nearest, roundIncrement = 1.0)).netAmount)
    }

    @Test fun roundsHalfAwayFromZeroLikeDart() {
        same(3.0, PaymentMath.roundHalfAwayFromZero(2.5))
        same(-3.0, PaymentMath.roundHalfAwayFromZero(-2.5))
        same(0.0, PaymentMath.roundHalfAwayFromZero(0.49999999999999994))
        same(1.01, PaymentMath.toMoney(1.005 + 1e-12))
    }
}

class CancellationTest {
    @Test fun unpaidWhenProfileIgnoresCancellations() {
        val result = calc.calculate(trip(cancelled = true, miles = 10.0), profile(baseFare = 20.0, perUnitRate = 2.0))
        assertTrue(result.skipped)
        same(0.0, result.netAmount)
        assertTrue(result.skipReason!!.contains("not payable"))
        assertFalse(result.isBillable)
    }

    @Test fun paysFlatFeeWhenEnabled() {
        val result = calc.calculate(
            trip(cancelled = true, miles = 10.0),
            profile(baseFare = 20.0, perUnitRate = 2.0, payCancelledTrips = true, cancellationFee = 25.0),
        )
        assertFalse(result.skipped)
        same(25.0, result.netAmount)
        same(0.0, result.distanceAmount)
        same(1.0, result.multiplier)
        assertEquals("Cancelled trip paid as a flat cancellation fee", result.skipReason)
    }

    @Test fun minimumFareLiftsPayableCancellation() {
        val result = calc.calculate(trip(cancelled = true), profile(minimumFare = 15.0, payCancelledTrips = true, cancellationFee = 0.0))
        same(15.0, result.netAmount)
        assertTrue(result.minimumFareApplied)
    }

    @Test fun roundTripCancellationPaysOneFee() {
        val result = calc.calculate(
            trip(tripType = "round", cancelled = true, inbound = PaymentLegInput(distanceCoveredMiles = 10.0)),
            profile(payCancelledTrips = true, cancellationFee = 12.0),
        )
        same(12.0, result.netAmount)
        assertEquals(2, result.legCount)
    }

    @Test fun skipsWhenNoProfileMatched() {
        val result = calc.calculate(trip(), null)
        assertTrue(result.skipped)
        assertTrue(result.skipReason!!.contains("No payment profile"))
    }
}

class RoundTripTest {
    @Test fun billsBothLegs() {
        val result = calc.calculate(roundTrip(outboundMiles = 12.0, inboundMiles = 11.0), profile(perUnitRate = 1.0))
        same(23.0, result.distanceBilled)
        same(23.0, result.distanceAmount)
        assertEquals(2, result.legCount)
    }

    @Test fun includedDistanceAppliesOnceAcrossBothLegs() {
        val result = calc.calculate(roundTrip(outboundMiles = 7.3, inboundMiles = 6.5), profile(baseFare = 25.0, includedDistance = 5.0, perUnitRate = 2.10))
        same(8.8, result.chargeableDistance)
        same(43.48, result.netAmount)
    }

    @Test fun sumsLoadedTime() {
        val result = calc.calculate(
            roundTrip(
                actualPickup = local(2026, 3, 11, 9, 0), actualDrop = local(2026, 3, 11, 9, 20),
                returnPickup = local(2026, 3, 11, 11, 0), returnDrop = local(2026, 3, 11, 11, 35),
            ),
            profile(perMinuteRate = 0.5),
        )
        same(55.0, result.billableMinutes)
        same(27.5, result.timeAmount)
    }

    @Test fun paysDelayOnLateReturnLeg() {
        val result = calc.calculate(
            roundTrip(returnScheduled = local(2026, 3, 11, 11, 0), returnPickup = local(2026, 3, 11, 11, 12)),
            profile(delayThresholdMinutes = 5.0, delayRate = 0.5),
        )
        same(3.5, result.delayAmount)
    }

    @Test fun capsCombinedDistanceOnce() {
        val result = calc.calculate(roundTrip(outboundMiles = 30.0, inboundMiles = 30.0), profile(perUnitRate = 1.0, maxBillableDistance = 40.0))
        same(40.0, result.distanceBilled)
        assertTrue(result.distanceCapped)
    }

    @Test fun doesNotDoubleBillPlannedOrCustomerDistance() {
        val planned = calc.calculate(
            roundTrip(outboundMiles = 12.0, inboundMiles = 11.0, plannedMiles = 12.0),
            profile(distanceSource = PaymentDistanceSource.PlannedMiles, perUnitRate = 1.0),
        )
        val customer = calc.calculate(
            roundTrip(outboundMiles = 12.0, inboundMiles = 11.0, customerMiles = 30.0),
            profile(distanceSource = PaymentDistanceSource.CustomerMiles, perUnitRate = 1.0),
        )
        same(12.0, planned.distanceBilled)
        same(30.0, customer.distanceBilled)
    }
}

class MultiplierTest {
    @Test fun noNightDifferentialWhenClockTimeUnknown() {
        val result = calc.calculate(trip(), profile(baseFare = 10.0, nightMultiplier = 1.5))
        same(1.0, result.multiplier)
        assertTrue(result.multiplierBreakdown.isEmpty())
    }

    @Test fun nightWindowWrapsMidnight() {
        val inWindow = calc.calculate(trip(tripDate = saturdayNight, actualPickup = saturdayNight), profile(baseFare = 10.0, nightMultiplier = 1.5))
        val noon = local(2026, 3, 11, 12, 0)
        val outOfWindow = calc.calculate(trip(tripDate = noon, actualPickup = noon), profile(baseFare = 10.0, nightMultiplier = 1.5))
        same(1.5, inWindow.multiplier)
        same(15.0, inWindow.netAmount)
        same(10.0, outOfWindow.netAmount)
    }

    @Test fun weekendMultiplier() {
        val saturday = local(2026, 3, 14, 12)
        val sunday = local(2026, 3, 15, 12)
        val monday = local(2026, 3, 16, 12)
        val p = profile(baseFare = 10.0, weekendMultiplier = 1.2)
        same(1.2, calc.calculate(trip(tripDate = saturday, actualPickup = saturday), p).multiplier)
        same(1.2, calc.calculate(trip(tripDate = sunday, actualPickup = sunday), p).multiplier)
        same(1.0, calc.calculate(trip(tripDate = monday, actualPickup = monday), p).multiplier)
    }

    @Test fun multipliesFactorsTogether() {
        val result = calc.calculate(
            trip(tripDate = saturdayNight, tripType = "round", isHoliday = true, actualPickup = saturdayNight),
            profile(baseFare = 10.0, nightMultiplier = 1.5, weekendMultiplier = 1.2, holidayMultiplier = 2.0, roundTripMultiplier = 1.1),
        )
        assertEquals(3.96, result.multiplier, 0.0001)
        assertEquals(39.6, result.netAmount, 0.0001)
        assertEquals(listOf("night", "weekend", "holiday", "round_trip"), result.multiplierBreakdown.keys.toList())
    }

    @Test fun endToEndParatransitPayout() {
        val result = calc.calculate(
            trip(
                tripType = "round", spaceType = "wch", extraPassengers = 2, miles = 18.4,
                scheduledPickup = local(2026, 3, 11, 9, 0), actualPickup = local(2026, 3, 11, 9, 17), actualDrop = local(2026, 3, 11, 9, 52),
                waitMinutes = 8.0, deadheadMinutes = 10.0,
            ),
            profile(
                baseFare = 4.50, perUnitRate = 1.15, perMinuteRate = 0.35, minimumFare = 12.0,
                delayThresholdMinutes = 5.0, delayRate = 0.30, freeWaitMinutes = 5.0, waitTimeRate = 0.25, deadheadRate = 0.30,
                roundTripMultiplier = 1.1, accessibleSurcharge = 8.0, extraPassengerSurcharge = 3.0,
                roundMode = PaymentRoundMode.Nearest, roundIncrement = 0.05,
            ),
        )
        same(21.16, result.distanceAmount)
        same(12.25, result.timeAmount)
        same(3.6, result.delayAmount)
        same(0.75, result.waitAmount)
        same(3.0, result.deadheadAmount)
        same(11.0, result.surchargeAmount)
        same(56.26, result.subtotal)
        assertEquals(61.89, result.grossAmount, 0.01)
        same(61.9, result.netAmount)
        assertFalse(result.minimumFareApplied)
    }
}

class ResolverTest {
    @Test fun vehicleBeatsDriverBeatsDefault() {
        val def = profile(id = 1)
        val driver = profile(id = 2, scope = PaymentProfileScope.Driver, driverId = 7)
        val vehicle = profile(id = 3, scope = PaymentProfileScope.Vehicle, vehicleId = 3)
        assertEquals(3L, PaymentProfileResolver(listOf(def, driver, vehicle)).resolve(trip())?.id)
        assertEquals(2L, PaymentProfileResolver(listOf(def, driver)).resolve(trip())?.id)
        assertEquals(1L, PaymentProfileResolver(listOf(def, profile(id = 4, scope = PaymentProfileScope.Driver, driverId = 99))).resolve(trip())?.id)
    }

    @Test fun lowestPriorityThenHighestIdWins() {
        val a = profile(id = 1, priority = 50)
        val b = profile(id = 2, priority = 10)
        val c = profile(id = 3, priority = 10)
        assertEquals(3L, PaymentProfileResolver(listOf(a, b, c)).resolve(trip())?.id)
    }

    @Test fun ignoresInactiveAndOutOfDateProfiles() {
        val inactive = profile(id = 1, isActive = false)
        val expired = profile(id = 2, effectiveTo = LocalDate.of(2026, 3, 10))
        val future = profile(id = 3, effectiveFrom = LocalDate.of(2026, 3, 12))
        val today = profile(id = 4, effectiveFrom = LocalDate.of(2026, 3, 11), effectiveTo = LocalDate.of(2026, 3, 11))
        assertNull(PaymentProfileResolver(listOf(inactive, expired, future)).resolve(trip()))
        assertEquals(4L, PaymentProfileResolver(listOf(inactive, expired, future, today)).resolve(trip())?.id)
    }
}

class TripEarningsTest {
    private val estimate = calc.calculate(trip(miles = 15.0), profile(baseFare = 20.0, includedDistance = 5.0, perUnitRate = 2.0))

    @Test fun estimateWhenNoLedgerLine() {
        val earnings = TripEarnings(estimate, null, hasProfiles = true, vehicleId = 3)
        same(40.0, earnings.headlineAmount)
        assertFalse(earnings.isConfirmed)
        assertEquals("Not finalised yet", earnings.paymentStatus)
        assertEquals("USD", earnings.currency)
        assertFalse(earnings.looksWrong)
    }

    @Test fun confirmedFigureOverridesEstimate() {
        val line = ConfirmedRunItem(tripId = 100, currency = "USD", netAmount = 42.5, isPaid = false, paidAmount = 0.0)
        val earnings = TripEarnings(estimate, line, hasProfiles = true, vehicleId = 3)
        assertTrue(earnings.isConfirmed)
        same(42.5, earnings.headlineAmount)
        assertEquals("Pending", earnings.paymentStatus)
        assertTrue(earnings.diverges)
        same(2.5, earnings.divergenceAmount)
        assertTrue(earnings.looksWrong)
    }

    @Test fun paidStatus() {
        val paid = TripEarnings(estimate, ConfirmedRunItem(netAmount = 40.0, isPaid = true), hasProfiles = true, vehicleId = null)
        val settled = TripEarnings(estimate, ConfirmedRunItem(netAmount = 40.0, isPaid = false, paidAmount = 40.0), hasProfiles = true, vehicleId = null)
        assertTrue(paid.paymentStatus == "Paid" && paid.isPaid)
        assertTrue(settled.paymentStatus == "Paid" && !settled.isPaid)
        assertFalse(paid.diverges)
    }

    @Test fun formatsMoneyLikeDart() {
        assertEquals("USD 1,234.50", PaymentMath.formatMoney(1234.5, "USD"))
        assertEquals("-45.48", PaymentMath.formatMoney(-45.48))
        assertEquals("1,000,000.00", PaymentMath.formatMoney(1_000_000.0))
    }
}
