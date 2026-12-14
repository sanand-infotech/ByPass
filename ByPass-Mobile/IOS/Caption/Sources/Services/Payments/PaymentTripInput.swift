import Foundation

/// One leg of a trip: the outbound run, or the return run of a round trip.
/// Port of `PaymentLegInput` in the Flutter app's `model/payments/payment_trip_input.dart`.
///
/// `trips` stores legs separately (`mileage.pickup` / `mileage.return`, `actual_time.pickup` /
/// `actual_time.return`), so a formula that looks at only one of them underpays every round trip.
struct PaymentLegInput: Sendable, Hashable {
    /// Distance actually driven on this leg (`mileage.*.miles_covered`). Per leg, so legs are summed.
    var distanceCoveredMiles: Double = 0
    /// `mileage.*.miles`: the rider app writes the same outbound figure to BOTH legs, so never summed.
    var plannedMiles: Double = 0
    /// `mileage.*.customer_miles`: typed once at booking and written to both legs, so never summed.
    var customerMiles: Double = 0

    var scheduledPickup: Date? = nil
    var actualPickup: Date? = nil
    var actualDrop: Date? = nil
    /// True when `actualPickup` was parsed from a string with a zone (`Z`, `+00:00`). Dart then reads its
    /// clock time in UTC, which matters only for the night window; kept for parity with the admin engine.
    var actualPickupIsUTC = false

    /// Measured waiting on this leg. Not sourced from `trips` yet, so the mapper leaves it nil.
    var waitMinutes: Double? = nil
    /// Empty minutes on this leg: pull-out to pickup, dropoff to pull-in.
    var deadheadMinutes: Double = 0

    /// Minutes from actual pickup to actual drop (whole minutes, never negative).
    var loadedMinutes: Double {
        guard let actualPickup, let actualDrop else { return 0 }
        let minutes = Double(PaymentDates.wholeMinutes(from: actualPickup, to: actualDrop))
        return minutes < 0 ? 0 : minutes
    }

    /// Minutes the driver started later than scheduled on this leg.
    var lateMinutes: Double {
        guard let scheduledPickup, let actualPickup else { return 0 }
        let minutes = Double(PaymentDates.wholeMinutes(from: scheduledPickup, to: actualPickup))
        return minutes < 0 ? 0 : minutes
    }

    var wait: Double { waitMinutes ?? 0 }
}

/// The normalised, engine-facing view of one trip. Port of `PaymentTripInput`.
///
/// Values the `trips` table cannot supply (holiday calendar, measured waiting, shift boundaries) are
/// explicit inputs, so the caller and not the formula decides where they come from.
struct PaymentTripInput: Sendable, Hashable {
    var tripId: Int64
    var driverId: Int64
    var vehicleId: Int64? = nil
    /// Local day the trip ran on (local midnight). Drives effective-dating, weekend and holiday rules.
    var tripDate: Date
    /// `one` or `round`.
    var tripType = "one"
    /// `amb`, `wch`, `str` or `brk`.
    var spaceType = "amb"
    var wheelChair = false
    var extraPassengers = 0
    var cancelled = false
    var isHoliday = false
    var outbound = PaymentLegInput()
    /// The return leg of a round trip. Nil for one-way trips.
    var inbound: PaymentLegInput? = nil
    var currency = "USD"

    /// Sentinel for "no clock time available".
    static let unknownTimeOfDay = -1

    var isRoundTrip: Bool { tripType.lowercased() == "round" }

    /// Every leg that carries billable work.
    var legs: [PaymentLegInput] { inbound.map { [outbound, $0] } ?? [outbound] }

    var isAccessible: Bool { wheelChair || spaceType.lowercased() == "wch" }
    var isStretcher: Bool { spaceType.lowercased() == "str" }
    var hasExtraPassengers: Bool { extraPassengers > 0 }

    /// Trip distance to bill, in statute miles. Covered distance is summed across legs (each has its own
    /// GPS trace); planned and customer distances take the largest leg, because both legs hold the same
    /// outbound figure.
    func distance(for source: PaymentDistanceSource) -> Double {
        switch source {
        case .milesCovered:
            return legs.reduce(0.0) { $0 + ($1.distanceCoveredMiles < 0 ? 0 : $1.distanceCoveredMiles) }
        case .plannedMiles:
            return legMax(\.plannedMiles)
        case .customerMiles:
            return legMax(\.customerMiles)
        }
    }

    var loadedMinutes: Double { legs.reduce(0.0) { $0 + $1.loadedMinutes } }
    var lateMinutes: Double { legs.reduce(0.0) { $0 + $1.lateMinutes } }
    var waitMinutes: Double { legs.reduce(0.0) { $0 + $1.wait } }
    var deadheadMinutes: Double { legs.reduce(0.0) { $0 + $1.deadheadMinutes } }

    private func legMax(_ select: (PaymentLegInput) -> Double) -> Double {
        var max = 0.0
        for leg in legs where select(leg) > max { max = select(leg) }
        return max
    }

    /// Minutes past midnight of the outbound pickup, falling back to its scheduled time, or
    /// `unknownTimeOfDay` when neither exists. Callers must not treat unknown as midnight: 00:00 is inside
    /// the usual night band.
    var pickupMinutesOfDay: Int {
        let calendar: Calendar
        let stamp: Date
        if let actual = outbound.actualPickup {
            stamp = actual
            calendar = outbound.actualPickupIsUTC ? PaymentDates.utc : PaymentDates.local
        } else if let scheduled = outbound.scheduledPickup {
            stamp = scheduled
            calendar = PaymentDates.local
        } else {
            return Self.unknownTimeOfDay
        }
        let parts = calendar.dateComponents([.hour, .minute], from: stamp)
        return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
    }

    var isWeekend: Bool {
        let weekday = PaymentDates.local.component(.weekday, from: tripDate)
        return weekday == 7 || weekday == 1  // Saturday, Sunday
    }

    /// When the driver started work on this trip, across every leg (actual, else scheduled).
    var startAt: Date? {
        legs.flatMap { [$0.actualPickup, $0.scheduledPickup] }.compactMap { $0 }.min()
    }

    /// When the driver finished work on this trip, across every leg.
    var endAt: Date? {
        legs.flatMap { [$0.actualDrop, $0.actualPickup] }.compactMap { $0 }.max()
    }

    /// Stable per-day-per-driver key, used by a per-calendar-day guarantee.
    var driverDayKey: String {
        let parts = PaymentDates.local.dateComponents([.year, .month, .day], from: tripDate)
        return "\(driverId)_\(parts.year ?? 0)_\(parts.month ?? 0)_\(parts.day ?? 0)"
    }
}
