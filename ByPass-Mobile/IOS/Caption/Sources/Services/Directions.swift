import Foundation

/// Builds the link that hands a trip stop to Apple Maps for turn-by-turn directions.
///
/// The address text wins over the stored coordinate: many trips carry coordinates from an earlier
/// geocoder that were wrong (US addresses placed in India), "0,0" or empty, while the address the
/// office typed is always what the driver needs. Coordinates are used only when the stop has no street.
/// Port of Android `Directions`.
enum Directions {
    /// What to navigate to: "street, city, state, zip" when the stop has a street; otherwise a valid
    /// stored "lat,lon"; otherwise whatever part of the address there is; otherwise `fallbackName`
    /// (e.g. the destination's name). Nil when there is nothing to navigate to.
    static func destination(address: TripAddress?, latLon: String?, fallbackName: String? = nil) -> String? {
        let line = address?.singleLine.nonBlank
        if let street = address?.street?.nonBlank, street.lowercased() != "null", let line {
            return line
        }
        if let coordinate = coordinate(latLon) { return coordinate }
        if let line { return line }
        if let name = fallbackName?.nonBlank, name.lowercased() != "null" { return name }
        return nil
    }

    /// A stored "lat,lon" as "lat,lon" text, or nil when it is empty, "0,0", not two numbers, or
    /// out of range (which also catches a "lon,lat" pair for US longitudes, |lon| > 90).
    static func coordinate(_ latLon: String?) -> String? {
        guard let parts = latLon?.split(separator: ",", omittingEmptySubsequences: false), parts.count == 2 else { return nil }
        let latText = parts[0].trimmingCharacters(in: .whitespaces)
        let lonText = parts[1].trimmingCharacters(in: .whitespaces)
        guard let lat = Double(latText), let lon = Double(lonText),
              !(lat == 0 && lon == 0), (-90...90).contains(lat), (-180...180).contains(lon) else { return nil }
        return "\(latText),\(lonText)"
    }

    /// Apple Maps driving directions from the current location to `destination`.
    /// The documented maps.apple.com link opens the Maps app on iPhone.
    static func appleMapsURL(destination: String) -> URL {
        URL(string: "https://maps.apple.com/?daddr=\(encode(destination))&dirflg=d")!
    }

    /// Percent-encodes everything but RFC 3986 unreserved characters (UTF-8; spaces become %20).
    /// Stricter than `URLQueryItem`, which leaves "+" (read as a space) and other separators alone.
    static func encode(_ text: String) -> String {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return text.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }
}

private extension String {
    var nonBlank: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
