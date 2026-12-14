import Foundation

/// Enumerations mirroring the `payment_*` Postgres enums. Port of the Flutter app's
/// `model/payments/payment_enums.dart`. Parsing is case-insensitive and falls back to the same
/// default as Dart for unknown values.
private func parseEnum<T: CaseIterable>(_ raw: Any?, fallback: T, dbValue: (T) -> String) -> T {
    let needle = PaymentJSON.string(raw).trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    return T.allCases.first { dbValue($0).lowercased() == needle } ?? fallback
}

/// Who a payment profile applies to.
enum PaymentProfileScope: String, CaseIterable, Sendable, Hashable {
    case defaultScope = "default"
    case driver
    case vehicle

    var label: String {
        switch self {
        case .defaultScope: "Default"
        case .driver: "Driver"
        case .vehicle: "Vehicle"
        }
    }

    /// The literal stored in Postgres.
    var dbValue: String { rawValue }

    static func parse(_ raw: Any?) -> PaymentProfileScope {
        parseEnum(raw, fallback: .defaultScope, dbValue: \.dbValue)
    }
}

/// The unit a profile's `per_unit_rate` is denominated in.
enum PaymentDistanceUnit: String, CaseIterable, Sendable, Hashable {
    case mile
    case km

    var label: String { self == .mile ? "Miles" : "Kilometres" }
    var shortLabel: String { self == .mile ? "mi" : "km" }
    var dbValue: String { rawValue }

    static func parse(_ raw: Any?) -> PaymentDistanceUnit {
        parseEnum(raw, fallback: .mile, dbValue: \.dbValue)
    }
}

/// Which `trips.mileage` sub-field the formula bills on.
enum PaymentDistanceSource: String, CaseIterable, Sendable, Hashable {
    case milesCovered = "miles_covered"
    case plannedMiles = "miles"
    case customerMiles = "customer_miles"

    var label: String {
        switch self {
        case .milesCovered: "Distance actually driven"
        case .plannedMiles: "Planned route distance"
        case .customerMiles: "Customer-provided distance"
        }
    }

    var dbValue: String { rawValue }

    static func parse(_ raw: Any?) -> PaymentDistanceSource {
        parseEnum(raw, fallback: .milesCovered, dbValue: \.dbValue)
    }
}

/// What a `daily_guarantee` is measured against.
enum PaymentGuaranteeBasis: String, CaseIterable, Sendable, Hashable {
    case perCalendarDay = "per_calendar_day"
    case perWorkingShift = "per_working_shift"

    var label: String {
        switch self {
        case .perCalendarDay: "Per calendar day"
        case .perWorkingShift: "Per working shift"
        }
    }

    var dbValue: String { rawValue }

    static func parse(_ raw: Any?) -> PaymentGuaranteeBasis {
        parseEnum(raw, fallback: .perCalendarDay, dbValue: \.dbValue)
    }
}

enum PaymentRoundMode: String, CaseIterable, Sendable, Hashable {
    case none, nearest, up, down

    var label: String {
        switch self {
        case .none: "No rounding"
        case .nearest: "Nearest"
        case .up: "Round up"
        case .down: "Round down"
        }
    }

    var dbValue: String { rawValue }

    static func parse(_ raw: Any?) -> PaymentRoundMode {
        parseEnum(raw, fallback: .nearest, dbValue: \.dbValue)
    }
}
