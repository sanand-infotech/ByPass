import Foundation

/// Tolerant JSON coercion for the payment rows, ported from `asDouble` / `asInt` / `asString` / `asBool`
/// in the Flutter app's `model/payments/payment_enums.dart` and `payment_utils.dart`.
///
/// PostgREST returns `numeric` as either a JSON number or a string depending on the column, so every
/// money and rate read goes through these instead of a typed decode. Values are the `Any` produced by
/// `JSONSerialization` (NSNumber, String, NSNull, arrays, dictionaries).
enum PaymentJSON {
    /// Parses a PostgREST response body (a JSON array of objects) into rows.
    static func rows(from data: Data) throws -> [[String: Any]] {
        let object = try JSONSerialization.jsonObject(with: data)
        guard let array = object as? [Any] else {
            throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "Expected a JSON array of rows"))
        }
        return array.compactMap { $0 as? [String: Any] }
    }

    /// Dart `null`: a missing key or JSON null.
    static func isNull(_ value: Any?) -> Bool {
        guard let value else { return true }
        return value is NSNull
    }

    /// JSON booleans arrive as NSNumber too; Dart keeps them apart from numbers, and so do we.
    private static func number(_ value: Any?) -> NSNumber? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        return number
    }

    private static func isBoolean(_ value: Any?) -> Bool {
        guard let number = value as? NSNumber else { return false }
        return CFGetTypeID(number) == CFBooleanGetTypeID()
    }

    static func double(_ value: Any?, _ fallback: Double = 0) -> Double {
        doubleOrNil(value) ?? fallback
    }

    /// `asDoubleOrNull`.
    static func doubleOrNil(_ value: Any?) -> Double? {
        if let number = number(value) { return number.doubleValue }
        if let text = value as? String { return Double(text.trimmingCharacters(in: .whitespacesAndNewlines)) }
        return nil
    }

    static func int(_ value: Any?, _ fallback: Int64 = 0) -> Int64 {
        intOrNil(value) ?? fallback
    }

    /// `asIntOrNull`: an integer, a number truncated toward zero, or an integer string.
    static func intOrNil(_ value: Any?) -> Int64? {
        if let number = number(value) {
            guard number.doubleValue.isFinite else { return nil }
            return number.int64Value  // Truncates a fractional number, like Dart's `toInt()`.
        }
        if let text = value as? String { return Int64(text.trimmingCharacters(in: .whitespacesAndNewlines)) }
        return nil
    }

    static func string(_ value: Any?, _ fallback: String = "") -> String {
        if isNull(value) { return fallback }
        if let text = value as? String { return text }
        if isBoolean(value), let number = value as? NSNumber { return number.boolValue ? "true" : "false" }
        if let number = number(value) { return number.stringValue }
        return String(describing: value!)
    }

    static func stringOrNil(_ value: Any?) -> String? {
        isNull(value) ? nil : string(value)
    }

    static func bool(_ value: Any?, fallback: Bool = false) -> Bool {
        if isBoolean(value), let number = value as? NSNumber { return number.boolValue }
        if let value = value as? Bool { return value }
        if let number = number(value) { return number.doubleValue != 0 }
        if let text = value as? String {
            switch text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "true", "t", "1": return true
            case "false", "f", "0": return false
            default: break
            }
        }
        return fallback
    }

    static func dictionary(_ value: Any?) -> [String: Any]? {
        value as? [String: Any]
    }
}

/// Date handling with the same rules as Dart's `DateTime.tryParse` and the payment helpers
/// (`asDateOrNull`, `parseDate`, `parseTimestamp`, `combineDateAndTime`).
///
/// Dart quirk kept on purpose: a timestamp that carries a zone (`Z` or `+00:00`) parses to a UTC
/// `DateTime`, and its `.hour` / `.day` are then UTC wall-clock values. A zone-less string is local.
/// `PaymentInstant.isUTC` records which one it was so day and clock-time reads match the Dart engine.
struct PaymentInstant: Sendable, Hashable {
    let date: Date
    let isUTC: Bool
}

enum PaymentDates {
    /// Gregorian calendar in the device's current time zone (Dart's local `DateTime`).
    static var local: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }

    static var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    /// The same pattern Dart's `DateTime.parse` uses.
    nonisolated(unsafe) private static let pattern = try! NSRegularExpression(
        pattern: #"^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[ T](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?( ?[zZ]| ?([-+])(\d\d)(?::?(\d\d))?)?)?$"#
    )

    /// Dart `DateTime.tryParse`. Does not trim, like Dart.
    static func tryParse(_ text: String) -> PaymentInstant? {
        let range = NSRange(text.startIndex..., in: text)
        guard let match = pattern.firstMatch(in: text, range: range) else { return nil }
        func group(_ index: Int) -> String? {
            let r = match.range(at: index)
            guard r.location != NSNotFound, let swiftRange = Range(r, in: text) else { return nil }
            return String(text[swiftRange])
        }
        guard let year = Int(group(1) ?? ""), let month = Int(group(2) ?? ""), let day = Int(group(3) ?? "") else {
            return nil
        }
        let hour = Int(group(4) ?? "") ?? 0
        let minute = Int(group(5) ?? "") ?? 0
        let second = Int(group(6) ?? "") ?? 0
        var microsecond = 0
        if let fraction = group(7) {
            let digits = String(fraction.prefix(6)).padding(toLength: 6, withPad: "0", startingAt: 0)
            microsecond = Int(digits) ?? 0
        }
        let isUTC = group(8) != nil
        var components = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute, second: second)
        components.nanosecond = 0
        let calendar = isUTC ? utc : local
        guard var date = calendar.date(from: components) else { return nil }
        date = date.addingTimeInterval(Double(microsecond) / 1_000_000)
        if isUTC, let sign = group(9), let offsetHours = Int(group(10) ?? "") {
            let offsetMinutes = Int(group(11) ?? "") ?? 0
            let offset = Double(offsetHours * 3600 + offsetMinutes * 60)
            // "+05:00" means local = UTC + 5h, so UTC = local - 5h.
            date = date.addingTimeInterval(sign == "-" ? offset : -offset)
        }
        return PaymentInstant(date: date, isUTC: isUTC)
    }

    /// Local midnight of the given day.
    static func localDay(year: Int, month: Int, day: Int) -> Date? {
        local.date(from: DateComponents(year: year, month: month, day: day))
    }

    /// `asDateOrNull` / `parseDate`: the calendar day of the value (read in UTC when the text had a zone,
    /// as Dart does), returned as local midnight. `trim` mirrors `parseDate`, which trims first.
    static func parseDate(_ text: String?, trim: Bool = true) -> Date? {
        guard var text else { return nil }
        if trim { text = text.trimmingCharacters(in: .whitespacesAndNewlines) }
        if text.isEmpty { return nil }
        guard let instant = tryParse(text) else { return nil }
        let calendar = instant.isUTC ? utc : local
        let parts = calendar.dateComponents([.year, .month, .day], from: instant.date)
        guard let year = parts.year, let month = parts.month, let day = parts.day else { return nil }
        return localDay(year: year, month: month, day: day)
    }

    /// `parseTimestamp`: a full instant, trimmed first.
    static func parseTimestamp(_ text: String?) -> PaymentInstant? {
        guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return tryParse(text)
    }

    /// `combineDateAndTime`: a `date` column plus a `time` column ("HH:MM" or "HH:MM:SS") as LOCAL time.
    static func combine(date: Date?, time: String?) -> Date? {
        guard let date, let time else { return nil }
        let text = time.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count >= 2,
              let hours = Int(parts[0].trimmingCharacters(in: .whitespaces)),
              let minutes = Int(parts[1].trimmingCharacters(in: .whitespaces)) else { return nil }
        let calendar = local
        let day = calendar.dateComponents([.year, .month, .day], from: date)
        return calendar.date(from: DateComponents(year: day.year, month: day.month, day: day.day, hour: hours, minute: minutes))
    }

    /// Dart `b.difference(a).inMinutes`: whole minutes, truncated toward zero.
    static func wholeMinutes(from start: Date, to end: Date) -> Int64 {
        let micros = ((end.timeIntervalSinceReferenceDate - start.timeIntervalSinceReferenceDate) * 1_000_000).rounded()
        return Int64(micros) / 60_000_000
    }

    /// Local midnight of the day containing `date`.
    static func startOfDay(_ date: Date) -> Date {
        local.startOfDay(for: date)
    }
}
