import Foundation

/// A read-only view of a driver / vehicle / default payment formula: one row of `public.payment_profiles`.
/// Port of the Flutter app's `model/payments/payment_profile.dart`. The driver app never writes it.
///
/// Every rate is expressed in `currency` per `distanceUnit`. Dates are local midnight.
/// `extra_params` is not kept: the formula never reads it, and `[String: Any]` is not `Sendable`.
struct PaymentProfile: Sendable, Hashable, Identifiable {
    var id: Int64 = 0
    var orgId: Int64 = 0
    var name: String
    var scope: PaymentProfileScope = .defaultScope
    var driverId: Int64? = nil
    var vehicleId: Int64? = nil
    var priority: Int64 = 100
    var isActive = true
    var effectiveFrom: Date? = nil
    var effectiveTo: Date? = nil
    var currency = "INR"
    var distanceUnit: PaymentDistanceUnit = .mile
    var distanceSource: PaymentDistanceSource = .milesCovered

    /// Flat amount paid for the trip, covering the first `includedDistance` units.
    var baseFare: Double = 0
    /// Distance already covered by `baseFare`, in `distanceUnit`. With base $20 and 5 miles included,
    /// a 15 mile trip bills `20 + (15 - 5) * perUnitRate`. Zero charges every mile.
    var includedDistance: Double = 0
    var perUnitRate: Double = 0
    var perMinuteRate: Double = 0
    var minimumFare: Double = 0
    var maxBillableDistance: Double? = nil
    var maxBillableMinutes: Double? = nil

    var delayThresholdMinutes: Double = 0
    var delayRate: Double = 0
    var freeWaitMinutes: Double = 0
    var waitTimeRate: Double = 0
    var deadheadRate: Double = 0

    var nightMultiplier: Double = 1
    var nightStartMinutes = 21 * 60
    var nightEndMinutes = 6 * 60
    var weekendMultiplier: Double = 1
    var holidayMultiplier: Double = 1
    var roundTripMultiplier: Double = 1

    var accessibleSurcharge: Double = 0
    var stretcherSurcharge: Double = 0
    /// When true a stretcher trip is charged only the stretcher surcharge (stretcher vans are also accessible).
    var stretcherReplacesAccessible = true
    var extraPassengerSurcharge: Double = 0

    var payCancelledTrips = false
    var cancellationFee: Double = 0

    var autoGenerate = false
    var dailyGuarantee: Double = 0
    var guaranteeBasis: PaymentGuaranteeBasis = .perCalendarDay
    var guaranteeShiftGapMinutes = 480

    var roundMode: PaymentRoundMode = .nearest
    var roundIncrement = 0.01
    var notes: String? = nil
    var updatedAt: Date? = nil

    var isDefault: Bool { scope == .defaultScope }

    /// Whether this profile is in force on `date` (inclusive on both ends, compared by local day).
    func isEffective(on date: Date) -> Bool {
        let day = PaymentDates.startOfDay(date)
        if let effectiveFrom, day < PaymentDates.startOfDay(effectiveFrom) { return false }
        if let effectiveTo, day > PaymentDates.startOfDay(effectiveTo) { return false }
        return true
    }

    /// Whether this profile is a candidate for the given driver / vehicle on `tripDate`.
    func matches(tripDriverId: Int64, tripVehicleId: Int64?, tripDate: Date) -> Bool {
        guard isActive, isEffective(on: tripDate) else { return false }
        switch scope {
        case .defaultScope: return true
        case .driver: return driverId == tripDriverId
        case .vehicle: return vehicleId != nil && vehicleId == tripVehicleId
        }
    }
}

extension PaymentProfile {
    /// `PaymentProfile.fromJson`, with the same fallbacks.
    init(json: [String: Any]) {
        func double(_ key: String, _ fallback: Double = 0) -> Double { PaymentJSON.double(json[key], fallback) }
        func optionalDouble(_ key: String) -> Double? {
            PaymentJSON.isNull(json[key]) ? nil : PaymentJSON.double(json[key])
        }
        func optionalInt(_ key: String) -> Int64? {
            PaymentJSON.isNull(json[key]) ? nil : PaymentJSON.int(json[key])
        }
        func date(_ key: String) -> Date? {
            PaymentJSON.isNull(json[key]) ? nil : PaymentDates.parseDate(PaymentJSON.string(json[key]), trim: false)
        }
        self.init(
            id: PaymentJSON.int(json["id"]),
            orgId: PaymentJSON.int(json["org_id"]),
            name: PaymentJSON.string(json["name"], "Untitled profile"),
            scope: .parse(json["scope"]),
            driverId: optionalInt("driver_id"),
            vehicleId: optionalInt("vehicle_id"),
            priority: PaymentJSON.int(json["priority"], 100),
            isActive: PaymentJSON.bool(json["is_active"], fallback: true),
            effectiveFrom: date("effective_from"),
            effectiveTo: date("effective_to"),
            currency: PaymentJSON.string(json["currency"], "INR"),
            distanceUnit: .parse(json["distance_unit"]),
            distanceSource: .parse(json["distance_source"]),
            baseFare: double("base_fare"),
            includedDistance: double("included_distance"),
            perUnitRate: double("per_unit_rate"),
            perMinuteRate: double("per_minute_rate"),
            minimumFare: double("minimum_fare"),
            maxBillableDistance: optionalDouble("max_billable_distance"),
            maxBillableMinutes: optionalDouble("max_billable_minutes"),
            delayThresholdMinutes: double("delay_threshold_minutes"),
            delayRate: double("delay_rate"),
            freeWaitMinutes: double("free_wait_minutes"),
            waitTimeRate: double("wait_time_rate"),
            deadheadRate: double("deadhead_rate"),
            nightMultiplier: double("night_multiplier", 1),
            nightStartMinutes: Self.minutes(fromTime: json["night_start"], fallback: 21 * 60),
            nightEndMinutes: Self.minutes(fromTime: json["night_end"], fallback: 6 * 60),
            weekendMultiplier: double("weekend_multiplier", 1),
            holidayMultiplier: double("holiday_multiplier", 1),
            roundTripMultiplier: double("round_trip_multiplier", 1),
            accessibleSurcharge: double("accessible_surcharge"),
            stretcherSurcharge: double("stretcher_surcharge"),
            stretcherReplacesAccessible: PaymentJSON.bool(json["stretcher_replaces_accessible"], fallback: true),
            extraPassengerSurcharge: double("extra_passenger_surcharge"),
            payCancelledTrips: PaymentJSON.bool(json["pay_cancelled_trips"]),
            cancellationFee: double("cancellation_fee"),
            autoGenerate: PaymentJSON.bool(json["auto_generate"]),
            dailyGuarantee: double("daily_guarantee"),
            guaranteeBasis: .parse(json["guarantee_basis"]),
            guaranteeShiftGapMinutes: Int(PaymentJSON.int(json["guarantee_shift_gap_minutes"], 480)),
            roundMode: .parse(json["round_mode"]),
            roundIncrement: double("round_increment", 0.01),
            notes: PaymentJSON.stringOrNil(json["notes"]),
            updatedAt: PaymentJSON.isNull(json["updated_at"]) ? nil : PaymentDates.tryParse(PaymentJSON.string(json["updated_at"]))?.date
        )
    }

    /// Parses a Postgres `time` ("21:00", "21:00:00") to minutes past midnight.
    static func minutes(fromTime raw: Any?, fallback: Int) -> Int {
        let text = PaymentJSON.string(raw).trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return fallback }
        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count >= 2, let hours = Int(parts[0]), let minutes = Int(parts[1]) else { return fallback }
        return hours * 60 + minutes
    }

    /// "HH:mm" for minutes past midnight.
    static func timeString(minutes: Int) -> String {
        let normalized = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60)
        return String(format: "%02d:%02d", normalized / 60, normalized % 60)
    }

    /// Whether `profile` may be shown to a driver (port of `payment_profile_visibility.dart`): same org,
    /// active, and aimed at this driver, one of their vehicles, or the org default. The org check matters
    /// because driver and vehicle ids are only unique within an org.
    ///
    /// Not applied by `TripEarningsViewModel`, matching the Flutter `TripEarningsService`, which relies on
    /// RLS and filters only on `isActive`.
    func isVisible(toDriver driverId: Int64, orgId driverOrgId: Int64, vehicleIds: Set<Int64>) -> Bool {
        guard isActive else { return false }
        guard orgId > 0, orgId == driverOrgId else { return false }
        if scope == .driver && self.driverId != driverId { return false }
        if scope == .vehicle && !(vehicleId.map(vehicleIds.contains) ?? false) { return false }
        return true
    }
}
