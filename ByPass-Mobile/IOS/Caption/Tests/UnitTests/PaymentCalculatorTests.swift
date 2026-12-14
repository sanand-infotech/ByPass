import Foundation
import Testing
@testable import UrbanCaptain

/// Ports of the desktop admin payment tests (desktopadmin/test/payment/), which pin the formula the
/// driver app must reproduce to the cent.

func local(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0, _ minute: Int = 0) -> Date {
    PaymentDates.local.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
}

/// 2026-03-11 is a Wednesday; 2026-03-14 a Saturday.
let wednesday = local(2026, 3, 11, 10, 0)
let saturdayNight = local(2026, 3, 14, 23, 30)

/// Test profile: like the Dart `_profile` helper, rounding defaults to none.
func profile(
    id: Int64 = 1, scope: PaymentProfileScope = .defaultScope, driverId: Int64? = nil, vehicleId: Int64? = nil,
    priority: Int64 = 100, isActive: Bool = true, effectiveFrom: Date? = nil, effectiveTo: Date? = nil,
    distanceUnit: PaymentDistanceUnit = .mile, distanceSource: PaymentDistanceSource = .milesCovered,
    baseFare: Double = 0, includedDistance: Double = 0, perUnitRate: Double = 0, perMinuteRate: Double = 0,
    minimumFare: Double = 0, maxBillableDistance: Double? = nil, delayThresholdMinutes: Double = 0, delayRate: Double = 0,
    freeWaitMinutes: Double = 0, waitTimeRate: Double = 0, deadheadRate: Double = 0,
    nightMultiplier: Double = 1, weekendMultiplier: Double = 1, holidayMultiplier: Double = 1, roundTripMultiplier: Double = 1,
    accessibleSurcharge: Double = 0, extraPassengerSurcharge: Double = 0,
    payCancelledTrips: Bool = false, cancellationFee: Double = 0,
    roundMode: PaymentRoundMode = .none, roundIncrement: Double = 0.01
) -> PaymentProfile {
    PaymentProfile(
        id: id, name: "Standard", scope: scope, driverId: driverId, vehicleId: vehicleId, priority: priority,
        isActive: isActive, effectiveFrom: effectiveFrom, effectiveTo: effectiveTo,
        distanceUnit: distanceUnit, distanceSource: distanceSource,
        baseFare: baseFare, includedDistance: includedDistance, perUnitRate: perUnitRate, perMinuteRate: perMinuteRate,
        minimumFare: minimumFare, maxBillableDistance: maxBillableDistance,
        delayThresholdMinutes: delayThresholdMinutes, delayRate: delayRate,
        freeWaitMinutes: freeWaitMinutes, waitTimeRate: waitTimeRate, deadheadRate: deadheadRate,
        nightMultiplier: nightMultiplier, weekendMultiplier: weekendMultiplier, holidayMultiplier: holidayMultiplier,
        roundTripMultiplier: roundTripMultiplier, accessibleSurcharge: accessibleSurcharge,
        extraPassengerSurcharge: extraPassengerSurcharge,
        payCancelledTrips: payCancelledTrips, cancellationFee: cancellationFee,
        roundMode: roundMode, roundIncrement: roundIncrement
    )
}

func trip(
    tripDate: Date = wednesday, tripType: String = "one", spaceType: String = "amb", extraPassengers: Int = 0,
    cancelled: Bool = false, isHoliday: Bool = false,
    miles: Double = 0, plannedMiles: Double = 0, customerMiles: Double = 0,
    scheduledPickup: Date? = nil, actualPickup: Date? = nil, actualDrop: Date? = nil,
    waitMinutes: Double? = nil, deadheadMinutes: Double = 0, inbound: PaymentLegInput? = nil
) -> PaymentTripInput {
    PaymentTripInput(
        tripId: 100, driverId: 7, vehicleId: 3, tripDate: tripDate, tripType: tripType, spaceType: spaceType,
        extraPassengers: extraPassengers, cancelled: cancelled, isHoliday: isHoliday,
        outbound: PaymentLegInput(
            distanceCoveredMiles: miles, plannedMiles: plannedMiles, customerMiles: customerMiles,
            scheduledPickup: scheduledPickup, actualPickup: actualPickup, actualDrop: actualDrop,
            waitMinutes: waitMinutes, deadheadMinutes: deadheadMinutes
        ),
        inbound: inbound
    )
}

func roundTrip(
    outboundMiles: Double = 0, inboundMiles: Double = 0, plannedMiles: Double = 0, customerMiles: Double = 0,
    actualPickup: Date? = nil, actualDrop: Date? = nil,
    returnScheduled: Date? = nil, returnPickup: Date? = nil, returnDrop: Date? = nil
) -> PaymentTripInput {
    trip(
        tripType: "round", miles: outboundMiles, plannedMiles: plannedMiles, customerMiles: customerMiles,
        actualPickup: actualPickup, actualDrop: actualDrop,
        inbound: PaymentLegInput(
            distanceCoveredMiles: inboundMiles, plannedMiles: plannedMiles, customerMiles: customerMiles,
            scheduledPickup: returnScheduled, actualPickup: returnPickup, actualDrop: returnDrop
        )
    )
}

let calc = PaymentCalculator()

@Suite("Base fare and per-mile distance")
struct BaseAndDistanceTests {
    @Test func addsBaseFareToDistanceTimesRate() {
        let result = calc.calculate(trip: trip(miles: 10), profile: profile(baseFare: 5, perUnitRate: 1.5))
        #expect(result.baseAmount == 5)
        #expect(result.distanceAmount == 15)
        #expect(result.subtotal == 20)
        #expect(result.netAmount == 20)
        #expect(!result.skipped)
    }

    @Test func workedExamplePaysFortyDollars() {
        // Base $20 covers 5 miles; 15 miles at $2 beyond the band = 20 + 10 * 2.
        let result = calc.calculate(trip: trip(miles: 15), profile: profile(baseFare: 20, includedDistance: 5, perUnitRate: 2))
        #expect(result.chargeableDistance == 10)
        #expect(result.distanceAmount == 20)
        #expect(result.netAmount == 40)
    }

    @Test func tripInsideIncludedBandPaysBaseOnly() {
        let inside = calc.calculate(trip: trip(miles: 3), profile: profile(baseFare: 20, includedDistance: 5, perUnitRate: 2))
        let onBoundary = calc.calculate(trip: trip(miles: 5), profile: profile(baseFare: 20, includedDistance: 5, perUnitRate: 2))
        #expect(inside.chargeableDistance == 0)
        #expect(inside.netAmount == 20)
        #expect(onBoundary.netAmount == 20)
    }

    @Test func billsTheSelectedDistanceSource() {
        let t = trip(miles: 10, plannedMiles: 20, customerMiles: 30)
        #expect(calc.calculate(trip: t, profile: profile(perUnitRate: 1)).distanceBilled == 10)
        #expect(calc.calculate(trip: t, profile: profile(distanceSource: .plannedMiles, perUnitRate: 1)).distanceBilled == 20)
        #expect(calc.calculate(trip: t, profile: profile(distanceSource: .customerMiles, perUnitRate: 1)).distanceBilled == 30)
    }

    @Test func convertsIntoKilometres() {
        let km = calc.calculate(trip: trip(miles: 10), profile: profile(distanceUnit: .km, perUnitRate: 1))
        #expect(abs(km.distanceBilled - 16.0934) < 0.0001)
        #expect(km.distanceAmount == 16.09)
    }

    @Test func capsAtMaxBillableDistance() {
        let result = calc.calculate(trip: trip(miles: 50), profile: profile(perUnitRate: 1, maxBillableDistance: 20))
        #expect(result.distanceBilled == 20)
        #expect(result.distanceCapped)
        #expect(result.rawDistanceMiles == 50)
        #expect(result.distanceAmount == 20)
    }

    @Test func reportedDistanceTimesRateReconciles() {
        let result = calc.calculate(trip: trip(miles: 7.3), profile: profile(distanceUnit: .km, perUnitRate: 0.85))
        #expect(result.distanceBilled == 11.7482)
        #expect(result.distanceAmount == 9.99)
        #expect(result.distanceAmount == PaymentMath.toMoney(result.distanceBilled * 0.85))
    }
}

@Suite("Minimum fare and rounding")
struct MinimumFareTests {
    @Test func liftsTotalToMinimumFare() {
        let result = calc.calculate(trip: trip(miles: 1), profile: profile(perUnitRate: 1, minimumFare: 15))
        #expect(result.netAmount == 15)
        #expect(result.minimumFareApplied)
    }

    @Test func leavesTotalAboveMinimumAlone() {
        let result = calc.calculate(trip: trip(miles: 100), profile: profile(perUnitRate: 1, minimumFare: 15))
        #expect(result.netAmount == 100)
        #expect(!result.minimumFareApplied)
    }

    @Test func minimumIsAFloorNotAMultipliedBase() {
        let result = calc.calculate(trip: trip(tripType: "round", miles: 1), profile: profile(perUnitRate: 1, minimumFare: 15, roundTripMultiplier: 2))
        #expect(result.netAmount == 15)
    }

    @Test func rounding() {
        #expect(calc.calculate(trip: trip(miles: 10.04), profile: profile(perUnitRate: 1, roundMode: .up, roundIncrement: 0.5)).netAmount == 10.5)
        #expect(calc.calculate(trip: trip(miles: 10.04), profile: profile(perUnitRate: 1, roundMode: .down, roundIncrement: 0.5)).netAmount == 10)
        #expect(calc.calculate(trip: trip(miles: 10.2), profile: profile(perUnitRate: 1, roundMode: .nearest, roundIncrement: 1)).netAmount == 10)
    }
}

@Suite("Cancelled trips")
struct CancellationTests {
    @Test func unpaidWhenProfileIgnoresCancellations() {
        let result = calc.calculate(trip: trip(cancelled: true, miles: 10), profile: profile(baseFare: 20, perUnitRate: 2))
        #expect(result.skipped)
        #expect(result.netAmount == 0)
        #expect(result.skipReason?.contains("not payable") == true)
        #expect(!result.isBillable)
    }

    @Test func paysFlatFeeWhenEnabled() {
        let result = calc.calculate(
            trip: trip(cancelled: true, miles: 10),
            profile: profile(baseFare: 20, perUnitRate: 2, payCancelledTrips: true, cancellationFee: 25)
        )
        #expect(!result.skipped)
        #expect(result.netAmount == 25)
        #expect(result.distanceAmount == 0)
        #expect(result.multiplier == 1)
        #expect(result.skipReason == "Cancelled trip paid as a flat cancellation fee")
    }

    @Test func minimumFareLiftsPayableCancellation() {
        let result = calc.calculate(trip: trip(cancelled: true), profile: profile(minimumFare: 15, payCancelledTrips: true, cancellationFee: 0))
        #expect(result.netAmount == 15)
        #expect(result.minimumFareApplied)
    }

    @Test func roundTripCancellationPaysOneFee() {
        let result = calc.calculate(
            trip: trip(tripType: "round", cancelled: true, inbound: PaymentLegInput(distanceCoveredMiles: 10)),
            profile: profile(payCancelledTrips: true, cancellationFee: 12)
        )
        #expect(result.netAmount == 12)
        #expect(result.legCount == 2)
    }

    @Test func skipsWhenNoProfileMatched() {
        let result = calc.calculate(trip: trip(), profile: nil)
        #expect(result.skipped)
        #expect(result.skipReason?.contains("No payment profile") == true)
    }
}

@Suite("Round trip legs")
struct RoundTripTests {
    @Test func billsBothLegs() {
        let result = calc.calculate(trip: roundTrip(outboundMiles: 12, inboundMiles: 11), profile: profile(perUnitRate: 1))
        #expect(result.distanceBilled == 23)
        #expect(result.distanceAmount == 23)
        #expect(result.legCount == 2)
    }

    @Test func includedDistanceAppliesOnceAcrossBothLegs() {
        let result = calc.calculate(trip: roundTrip(outboundMiles: 7.3, inboundMiles: 6.5), profile: profile(baseFare: 25, includedDistance: 5, perUnitRate: 2.10))
        #expect(result.chargeableDistance == 8.8)
        #expect(result.netAmount == 43.48)
    }

    @Test func sumsLoadedTime() {
        let result = calc.calculate(
            trip: roundTrip(actualPickup: local(2026, 3, 11, 9, 0), actualDrop: local(2026, 3, 11, 9, 20),
                            returnPickup: local(2026, 3, 11, 11, 0), returnDrop: local(2026, 3, 11, 11, 35)),
            profile: profile(perMinuteRate: 0.5)
        )
        #expect(result.billableMinutes == 55)
        #expect(result.timeAmount == 27.5)
    }

    @Test func paysDelayOnLateReturnLeg() {
        let result = calc.calculate(
            trip: roundTrip(returnScheduled: local(2026, 3, 11, 11, 0), returnPickup: local(2026, 3, 11, 11, 12)),
            profile: profile(delayThresholdMinutes: 5, delayRate: 0.5)
        )
        #expect(result.delayAmount == 3.5)
    }

    @Test func capsCombinedDistanceOnce() {
        let result = calc.calculate(trip: roundTrip(outboundMiles: 30, inboundMiles: 30), profile: profile(perUnitRate: 1, maxBillableDistance: 40))
        #expect(result.distanceBilled == 40)
        #expect(result.distanceCapped)
    }

    @Test func doesNotDoubleBillPlannedOrCustomerDistance() {
        let planned = calc.calculate(trip: roundTrip(outboundMiles: 12, inboundMiles: 11, plannedMiles: 12), profile: profile(distanceSource: .plannedMiles, perUnitRate: 1))
        let customer = calc.calculate(trip: roundTrip(outboundMiles: 12, inboundMiles: 11, customerMiles: 30), profile: profile(distanceSource: .customerMiles, perUnitRate: 1))
        #expect(planned.distanceBilled == 12)
        #expect(customer.distanceBilled == 30)
    }
}

@Suite("Multipliers and surcharges")
struct MultiplierTests {
    @Test func noNightDifferentialWhenClockTimeUnknown() {
        let result = calc.calculate(trip: trip(), profile: profile(baseFare: 10, nightMultiplier: 1.5))
        #expect(result.multiplier == 1)
        #expect(result.multiplierBreakdown.isEmpty)
    }

    @Test func nightWindowWrapsMidnight() {
        let inWindow = calc.calculate(trip: trip(tripDate: saturdayNight, actualPickup: saturdayNight), profile: profile(baseFare: 10, nightMultiplier: 1.5))
        let noon = local(2026, 3, 11, 12, 0)
        let outOfWindow = calc.calculate(trip: trip(tripDate: noon, actualPickup: noon), profile: profile(baseFare: 10, nightMultiplier: 1.5))
        #expect(inWindow.multiplier == 1.5)
        #expect(inWindow.netAmount == 15)
        #expect(outOfWindow.netAmount == 10)
    }

    @Test func weekendMultiplier() {
        let saturday = local(2026, 3, 14, 12), sunday = local(2026, 3, 15, 12), monday = local(2026, 3, 16, 12)
        let p = profile(baseFare: 10, weekendMultiplier: 1.2)
        #expect(calc.calculate(trip: trip(tripDate: saturday, actualPickup: saturday), profile: p).multiplier == 1.2)
        #expect(calc.calculate(trip: trip(tripDate: sunday, actualPickup: sunday), profile: p).multiplier == 1.2)
        #expect(calc.calculate(trip: trip(tripDate: monday, actualPickup: monday), profile: p).multiplier == 1)
    }

    @Test func multipliesFactorsTogether() {
        let result = calc.calculate(
            trip: trip(tripDate: saturdayNight, tripType: "round", isHoliday: true, actualPickup: saturdayNight),
            profile: profile(baseFare: 10, nightMultiplier: 1.5, weekendMultiplier: 1.2, holidayMultiplier: 2, roundTripMultiplier: 1.1)
        )
        #expect(abs(result.multiplier - 3.96) < 0.0001)
        #expect(abs(result.netAmount - 39.6) < 0.0001)
        #expect(Set(result.multiplierBreakdown.keys) == ["night", "weekend", "holiday", "round_trip"])
    }

    @Test func endToEndParatransitPayout() {
        let result = calc.calculate(
            trip: trip(
                tripType: "round", spaceType: "wch", extraPassengers: 2, miles: 18.4,
                scheduledPickup: local(2026, 3, 11, 9, 0), actualPickup: local(2026, 3, 11, 9, 17), actualDrop: local(2026, 3, 11, 9, 52),
                waitMinutes: 8, deadheadMinutes: 10
            ),
            profile: profile(
                baseFare: 4.50, perUnitRate: 1.15, perMinuteRate: 0.35, minimumFare: 12,
                delayThresholdMinutes: 5, delayRate: 0.30, freeWaitMinutes: 5, waitTimeRate: 0.25, deadheadRate: 0.30,
                roundTripMultiplier: 1.1, accessibleSurcharge: 8, extraPassengerSurcharge: 3,
                roundMode: .nearest, roundIncrement: 0.05
            )
        )
        #expect(result.distanceAmount == 21.16)
        #expect(result.timeAmount == 12.25)
        #expect(result.delayAmount == 3.6)
        #expect(result.waitAmount == 0.75)
        #expect(result.deadheadAmount == 3)
        #expect(result.surchargeAmount == 11)
        #expect(result.subtotal == 56.26)
        #expect(abs(result.grossAmount - 61.89) < 0.01)
        #expect(result.netAmount == 61.9)
        #expect(!result.minimumFareApplied)
    }
}

@Suite("Profile resolution")
struct ResolverTests {
    @Test func vehicleBeatsDriverBeatsDefault() {
        let def = profile(id: 1)
        let driver = profile(id: 2, scope: .driver, driverId: 7)
        let vehicle = profile(id: 3, scope: .vehicle, vehicleId: 3)
        #expect(PaymentProfileResolver([def, driver, vehicle]).resolve(for: trip())?.id == 3)
        #expect(PaymentProfileResolver([def, driver]).resolve(for: trip())?.id == 2)
        #expect(PaymentProfileResolver([def, profile(id: 4, scope: .driver, driverId: 99)]).resolve(for: trip())?.id == 1)
    }

    @Test func lowestPriorityThenHighestIdWins() {
        let a = profile(id: 1, priority: 50), b = profile(id: 2, priority: 10), c = profile(id: 3, priority: 10)
        #expect(PaymentProfileResolver([a, b, c]).resolve(for: trip())?.id == 3)
    }

    @Test func ignoresInactiveAndOutOfDateProfiles() {
        let inactive = profile(id: 1, isActive: false)
        let expired = profile(id: 2, effectiveTo: local(2026, 3, 10))
        let future = profile(id: 3, effectiveFrom: local(2026, 3, 12))
        let today = profile(id: 4, effectiveFrom: local(2026, 3, 11), effectiveTo: local(2026, 3, 11))
        #expect(PaymentProfileResolver([inactive, expired, future]).resolve(for: trip()) == nil)
        #expect(PaymentProfileResolver([inactive, expired, future, today]).resolve(for: trip())?.id == 4)
    }
}

@Suite("Trip earnings")
struct TripEarningsTests {
    let estimate = calc.calculate(trip: trip(miles: 15), profile: profile(baseFare: 20, includedDistance: 5, perUnitRate: 2))

    @Test func estimateWhenNoLedgerLine() {
        let earnings = TripEarnings(calculation: estimate, confirmed: nil, hasProfiles: true, vehicleId: 3)
        #expect(earnings.headlineAmount == 40)
        #expect(!earnings.isConfirmed)
        #expect(earnings.paymentStatus == "Not finalised yet")
        #expect(earnings.currency == "USD")
        #expect(!earnings.looksWrong)
    }

    @Test func confirmedFigureOverridesEstimate() {
        let line = ConfirmedRunItem(tripId: 100, currency: "USD", netAmount: 42.5, isPaid: false, paidAmount: 0)
        let earnings = TripEarnings(calculation: estimate, confirmed: line, hasProfiles: true, vehicleId: 3)
        #expect(earnings.isConfirmed)
        #expect(earnings.headlineAmount == 42.5)
        #expect(earnings.paymentStatus == "Pending")
        #expect(earnings.diverges)
        #expect(earnings.divergenceAmount == 2.5)
        #expect(earnings.looksWrong)
    }

    @Test func paidStatus() {
        let paid = TripEarnings(calculation: estimate, confirmed: ConfirmedRunItem(netAmount: 40, isPaid: true), hasProfiles: true, vehicleId: nil)
        let settled = TripEarnings(calculation: estimate, confirmed: ConfirmedRunItem(netAmount: 40, isPaid: false, paidAmount: 40), hasProfiles: true, vehicleId: nil)
        #expect(paid.paymentStatus == "Paid" && paid.isPaid)
        #expect(settled.paymentStatus == "Paid" && !settled.isPaid)
        #expect(!paid.diverges)
    }

    @Test func formatsMoneyLikeDart() {
        #expect(PaymentMath.formatMoney(1234.5, currency: "USD") == "USD 1,234.50")
        #expect(PaymentMath.formatMoney(-45.48) == "-45.48")
        #expect(PaymentMath.formatMoney(1_000_000) == "1,000,000.00")
    }
}
