import Foundation

/// Port of `model/payments/payment_math.dart` (itself a verbatim copy of the desktop admin app's).
/// The driver app runs the same formula the admin app uses to build payroll, so any change here must be
/// made there too, or the number a driver sees stops being the number they are paid.
///
/// Rounding note: Dart's `round()` / `roundToDouble()` round half away from zero, which is Swift's
/// default `rounded()` rule (`.toNearestOrAwayFromZero`).
enum PaymentMath {
    /// Exact: 1 statute mile = 1.609344 km.
    static let kmPerMile = 1.609344
    static let milesPerKm = 1.0 / kmPerMile

    /// Converts a distance in statute miles into `unit`.
    static func convertMiles(_ miles: Double, to unit: PaymentDistanceUnit) -> Double {
        unit == .km ? miles * kmPerMile : miles
    }

    /// Rounds using the profile's mode and increment.
    static func applyRounding(_ value: Double, mode: PaymentRoundMode, increment: Double) -> Double {
        if increment <= 0 { return toMoney(value) }
        let units = value / increment
        let rounded: Double
        switch mode {
        case .none: rounded = value
        case .nearest: rounded = units.rounded() * increment
        case .up: rounded = units.rounded(.up) * increment
        case .down: rounded = units.rounded(.down) * increment
        }
        return toMoney(rounded)
    }

    /// Snaps a value to 2 decimal places without leaving binary float noise.
    static func toMoney(_ value: Double) -> Double {
        (value * 100).rounded() / 100
    }

    /// Snaps a non-monetary quantity (distance, minutes, a multiplier) to 4 decimal places, matching the
    /// `numeric(12,4)` columns that store them.
    static func toQuantity(_ value: Double) -> Double {
        (value * 10_000).rounded() / 10_000
    }

    /// `formatMoney`: thousands separator and two decimals, optionally prefixed with a currency code.
    static func formatMoney(_ value: Double, currency: String = "") -> String {
        let negative = value < 0
        let fixed = String(format: "%.2f", abs(value))
        let parts = fixed.split(separator: ".")
        let whole = Array(parts[0])
        var grouped = ""
        for (i, digit) in whole.enumerated() {
            if i > 0 && (whole.count - i) % 3 == 0 { grouped.append(",") }
            grouped.append(digit)
        }
        let sign = negative ? "-" : ""
        let fraction = parts.count > 1 ? String(parts[1]) : "00"
        return currency.isEmpty ? "\(sign)\(grouped).\(fraction)" : "\(sign)\(currency) \(grouped).\(fraction)"
    }
}
