import Foundation

/// The itemised output of `PaymentCalculator.calculate`. Port of `PaymentCalculation` in the Flutter
/// app's `services/payments/payment_calculator.dart` (a verbatim copy of the desktop admin one).
struct PaymentCalculation: Sendable, Hashable {
    var tripId: Int64
    var driverId: Int64
    var vehicleId: Int64? = nil
    var profile: PaymentProfile? = nil

    /// True when the trip earns nothing (no profile, or an unpaid cancellation). See `skipReason`.
    var skipped = false
    /// Why it was skipped, or a note such as "Cancelled trip paid as a flat cancellation fee".
    var skipReason: String? = nil

    var distanceBilled: Double = 0
    var distanceUnit: PaymentDistanceUnit = .mile
    /// The distance the profile selected, still in miles, before conversion.
    var rawDistanceMiles: Double = 0
    var distanceCapped = false
    /// Distance covered by the base fare, in `distanceUnit`.
    var includedDistance: Double = 0
    /// Distance charged at the per-unit rate: `distanceBilled - includedDistance`, floored at zero.
    var chargeableDistance: Double = 0
    var billableMinutes: Double = 0

    var baseAmount: Double = 0
    var distanceAmount: Double = 0
    var timeAmount: Double = 0
    var waitAmount: Double = 0
    var delayAmount: Double = 0
    var deadheadAmount: Double = 0
    var surchargeAmount: Double = 0

    var subtotal: Double = 0
    var multiplier: Double = 1
    /// Applied factors by name: `night`, `weekend`, `holiday`, `round_trip`. (Unordered, unlike Dart's map.)
    var multiplierBreakdown: [String: Double] = [:]

    var grossAmount: Double = 0
    var netAmount: Double = 0
    /// True when the minimum fare lifted the result above the formula total.
    var minimumFareApplied = false
    /// How many legs were billed. A round trip reports 2.
    var legCount = 1

    var isBillable: Bool { !skipped && netAmount > 0 }
}

/// The payment formula. Pure: no network, no clock reads. Port of `PaymentCalculator`.
///
/// Calculation order (pinned by the desktop admin tests):
///   1. cancellations are excluded unless the profile pays them
///   2. distance is selected by the profile, converted to its unit, then capped by `max_billable_distance`
///   3. loaded time is capped by `max_billable_minutes`
///   4. waiting is charged only beyond `free_wait_minutes`
///   5. lateness is charged only beyond `delay_threshold_minutes`
///   6. deadhead is charged per minute
///   7. flat surcharges apply once each
///   8. applicable multipliers are multiplied together
///   9. the result is rounded, then lifted to `minimum_fare` if needed
///
/// `daily_guarantee` is NOT applied per trip; it is a per day / per shift floor (see the helpers below).
struct PaymentCalculator: Sendable {
    init() {}

    func calculate(trip: PaymentTripInput, profile: PaymentProfile?) -> PaymentCalculation {
        guard let profile else {
            return PaymentCalculation(
                tripId: trip.tripId, driverId: trip.driverId, vehicleId: trip.vehicleId,
                skipped: true, skipReason: "No payment profile matched this trip"
            )
        }

        if trip.cancelled {
            guard profile.payCancelledTrips else {
                return PaymentCalculation(
                    tripId: trip.tripId, driverId: trip.driverId, vehicleId: trip.vehicleId, profile: profile,
                    skipped: true, skipReason: "Cancelled trip is not payable under this profile"
                )
            }
            var fee = PaymentMath.applyRounding(profile.cancellationFee, mode: profile.roundMode, increment: profile.roundIncrement)
            // A payable cancellation is still a trip the driver turned out for, so the minimum fare applies.
            var minimumFareApplied = false
            if fee < profile.minimumFare {
                fee = PaymentMath.toMoney(profile.minimumFare)
                minimumFareApplied = true
            }
            return PaymentCalculation(
                tripId: trip.tripId, driverId: trip.driverId, vehicleId: trip.vehicleId, profile: profile,
                skipReason: "Cancelled trip paid as a flat cancellation fee",
                baseAmount: fee, subtotal: fee, grossAmount: fee, netAmount: fee,
                minimumFareApplied: minimumFareApplied, legCount: trip.legs.count
            )
        }

        let rawMiles = trip.distance(for: profile.distanceSource)
        let converted = PaymentMath.convertMiles(rawMiles, to: profile.distanceUnit)

        // Bill from the reported (4 dp) value, so printed distance x printed rate reproduces the money.
        let billableDistance: Double
        var distanceCapped = false
        if let maxDistance = profile.maxBillableDistance, converted > maxDistance {
            billableDistance = PaymentMath.toQuantity(maxDistance)
            distanceCapped = true
        } else {
            billableDistance = PaymentMath.toQuantity(converted)
        }

        // The base fare covers the first `includedDistance` units (already in the profile's unit);
        // the per-unit rate only counts beyond that band.
        let chargeableDistance = max(billableDistance - profile.includedDistance, 0)
        let distanceAmount = PaymentMath.toMoney(chargeableDistance * profile.perUnitRate)

        var loadedMinutes = trip.loadedMinutes
        if let maxMinutes = profile.maxBillableMinutes, loadedMinutes > maxMinutes {
            loadedMinutes = maxMinutes
        }
        let timeAmount = PaymentMath.toMoney(loadedMinutes * profile.perMinuteRate)

        let billableWait = max(trip.waitMinutes - profile.freeWaitMinutes, 0)
        let waitAmount = PaymentMath.toMoney(billableWait * profile.waitTimeRate)

        let billableDelay = max(trip.lateMinutes - profile.delayThresholdMinutes, 0)
        let delayAmount = PaymentMath.toMoney(billableDelay * profile.delayRate)

        let deadheadAmount = PaymentMath.toMoney(trip.deadheadMinutes * profile.deadheadRate)

        var surcharge = 0.0
        let stretcher = trip.isStretcher
        let accessible = trip.isAccessible
        if stretcher && profile.stretcherReplacesAccessible {
            // Stretcher vans are usually also accessible; charging both double-bills unless opted in.
            surcharge += profile.stretcherSurcharge
        } else {
            if accessible { surcharge += profile.accessibleSurcharge }
            if stretcher { surcharge += profile.stretcherSurcharge }
        }
        if trip.hasExtraPassengers { surcharge += profile.extraPassengerSurcharge }
        let surchargeAmount = PaymentMath.toMoney(surcharge)

        let subtotal = PaymentMath.toMoney(
            profile.baseFare + distanceAmount + timeAmount + waitAmount + delayAmount + deadheadAmount + surchargeAmount
        )

        var breakdown: [String: Double] = [:]
        var multiplier = 1.0
        if isWithinNightWindow(start: profile.nightStartMinutes, end: profile.nightEndMinutes, minutesOfDay: trip.pickupMinutesOfDay) {
            multiplier *= profile.nightMultiplier
            breakdown["night"] = profile.nightMultiplier
        }
        if trip.isWeekend {
            multiplier *= profile.weekendMultiplier
            breakdown["weekend"] = profile.weekendMultiplier
        }
        if trip.isHoliday {
            multiplier *= profile.holidayMultiplier
            breakdown["holiday"] = profile.holidayMultiplier
        }
        if trip.isRoundTrip {
            multiplier *= profile.roundTripMultiplier
            breakdown["round_trip"] = profile.roundTripMultiplier
        }

        let grossAmount = PaymentMath.toMoney(subtotal * multiplier)
        var netAmount = PaymentMath.applyRounding(grossAmount, mode: profile.roundMode, increment: profile.roundIncrement)
        var minimumFareApplied = false
        if netAmount < profile.minimumFare {
            netAmount = PaymentMath.toMoney(profile.minimumFare)
            minimumFareApplied = true
        }

        return PaymentCalculation(
            tripId: trip.tripId, driverId: trip.driverId, vehicleId: trip.vehicleId, profile: profile,
            distanceBilled: billableDistance,
            distanceUnit: profile.distanceUnit,
            rawDistanceMiles: PaymentMath.toQuantity(rawMiles),
            distanceCapped: distanceCapped,
            includedDistance: PaymentMath.toQuantity(profile.includedDistance),
            chargeableDistance: PaymentMath.toQuantity(chargeableDistance),
            billableMinutes: PaymentMath.toQuantity(loadedMinutes),
            baseAmount: PaymentMath.toMoney(profile.baseFare),
            distanceAmount: distanceAmount,
            timeAmount: timeAmount,
            waitAmount: waitAmount,
            delayAmount: delayAmount,
            deadheadAmount: deadheadAmount,
            surchargeAmount: surchargeAmount,
            subtotal: subtotal,
            multiplier: PaymentMath.toQuantity(multiplier),
            multiplierBreakdown: breakdown,
            grossAmount: grossAmount,
            netAmount: netAmount,
            minimumFareApplied: minimumFareApplied,
            legCount: trip.legs.count
        )
    }

    // MARK: Guarantee helpers (applied to a period's totals, never per trip)

    /// Lifts a driver-day total to the profile's `daily_guarantee`.
    func applyDriverDayGuarantee(dayTotal: Double, guarantee: Double, roundMode: PaymentRoundMode = .nearest, roundIncrement: Double = 0.01) -> Double {
        if guarantee <= 0 { return PaymentMath.toMoney(dayTotal) }
        if dayTotal >= guarantee { return PaymentMath.toMoney(dayTotal) }
        return PaymentMath.applyRounding(guarantee, mode: roundMode, increment: roundIncrement)
    }

    /// Groups trips into `driverId_yyyy_M_d` buckets.
    func groupByDriverDay(_ trips: [PaymentTripInput]) -> [String: [PaymentTripInput]] {
        var grouped: [String: [PaymentTripInput]] = [:]
        for trip in trips { grouped[trip.driverDayKey, default: []].append(trip) }
        return grouped
    }

    /// Splits each driver's trips into contiguous shifts: a new shift starts when the idle gap since the
    /// previous trip's end exceeds `gapMinutes`. Trips with no timestamps get a shift per calendar day.
    func groupIntoShifts(_ trips: [PaymentTripInput], gapMinutes: Int = 480) -> [String: [PaymentTripInput]] {
        var byDriver: [Int64: [PaymentTripInput]] = [:]
        var driverOrder: [Int64] = []
        for trip in trips {
            if byDriver[trip.driverId] == nil { driverOrder.append(trip.driverId) }
            byDriver[trip.driverId, default: []].append(trip)
        }

        var shifts: [String: [PaymentTripInput]] = [:]
        for driverId in driverOrder {
            let sorted = (byDriver[driverId] ?? []).sorted { a, b in
                switch (a.startAt, b.startAt) {
                case (nil, nil): return a.tripDate < b.tripDate
                case (nil, _): return false
                case (_, nil): return true
                case let (aStart?, bStart?): return aStart < bStart
                }
            }

            var currentKey = ""
            var previousEnd: Date?
            for trip in sorted {
                let start = trip.startAt
                let end = trip.endAt
                let startsNewShift: Bool
                if let previousEnd, let start {
                    startsNewShift = PaymentDates.wholeMinutes(from: previousEnd, to: start) > Int64(gapMinutes)
                } else {
                    startsNewShift = true
                }
                if startsNewShift {
                    let stamp = start ?? PaymentDates.startOfDay(trip.tripDate)
                    let millis = Int64((stamp.timeIntervalSince1970 * 1000).rounded(.down))
                    currentKey = "\(driverId)_shift_\(millis)"
                    if shifts[currentKey] == nil { shifts[currentKey] = [] }
                }
                shifts[currentKey, default: []].append(trip)

                if let candidate = end ?? start, previousEnd.map({ candidate > $0 }) ?? true {
                    previousEnd = candidate
                }
            }
        }
        return shifts
    }

    /// Groups trips for guarantee purposes according to the profile's basis.
    func groupForGuarantee(_ trips: [PaymentTripInput], profile: PaymentProfile) -> [String: [PaymentTripInput]] {
        profile.guaranteeBasis == .perWorkingShift
            ? groupIntoShifts(trips, gapMinutes: profile.guaranteeShiftGapMinutes)
            : groupByDriverDay(trips)
    }

    /// Total uplift a guarantee adds across every group (earned once per day or shift, not per trip).
    func applyGuaranteeAcrossGroups(groupTotals: [String: Double], profile: PaymentProfile) -> Double {
        var uplift = 0.0
        for total in groupTotals.values {
            let floored = applyDriverDayGuarantee(
                dayTotal: total, guarantee: profile.dailyGuarantee,
                roundMode: profile.roundMode, roundIncrement: profile.roundIncrement
            )
            if floored > total { uplift += floored - total }
        }
        return PaymentMath.toMoney(uplift)
    }

    /// True when `minutesOfDay` is inside the window `start`..<`end` (wrapping past midnight allowed).
    /// A zero-length window never matches, and neither does an unknown time (negative).
    func isWithinNightWindow(start startMinutes: Int, end endMinutes: Int, minutesOfDay: Int) -> Bool {
        if minutesOfDay < 0 { return false }
        let day = 24 * 60
        let start = ((startMinutes % day) + day) % day
        let end = ((endMinutes % day) + day) % day
        if start == end { return false }
        let t = minutesOfDay % day
        if start < end { return t >= start && t < end }
        return t >= start || t < end
    }
}
