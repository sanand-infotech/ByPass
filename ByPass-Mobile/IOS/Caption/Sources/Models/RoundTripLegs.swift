import Foundation

/// Round trips stored as two rows (numbers ending A and B, or trip_way appt / return). Port of the Flutter
/// `groupTrips`: legs pair up by passenger and trip number without the A/B suffix.
enum RoundTripLegs {
    private static func number(_ t: Trip) -> String { (t.tripNumber ?? "").trimmingCharacters(in: .whitespaces).uppercased() }
    private static func base(_ t: Trip) -> String {
        var n = number(t)
        while let last = n.last, "ABCTR".contains(last) { n.removeLast() }
        return n
    }

    static func isLegB(_ t: Trip) -> Bool {
        let n = number(t)
        return n.hasSuffix("B") || n.hasSuffix("R") || n.hasSuffix("C") || (t.tripWay ?? "").lowercased() == "return"
    }

    private static func isLegA(_ t: Trip) -> Bool {
        let n = number(t)
        return n.hasSuffix("A") || n.hasSuffix("T") || (t.tripWay ?? "").lowercased() == "appt"
    }

    private static func key(_ t: Trip) -> String? {
        if number(t).isEmpty || !(isLegA(t) || isLegB(t)) { return nil }
        return "\(t.passengers?.id.map(String.init) ?? "nil")_\(base(t))"
    }

    /// The other leg of this trip's round trip, if both rows are in the list.
    static func partner(of trip: Trip, in all: [Trip]) -> Trip? {
        guard let k = key(trip) else { return nil }
        let wantB = !isLegB(trip)
        return all.first { $0.id != trip.id && key($0) == k && isLegB($0) == wantB }
    }

    /// Leg B waits behind leg A: it is not offered until leg A is finished.
    static func waitsForOutbound(_ trip: Trip, in all: [Trip]) -> Bool {
        guard isLegB(trip), let a = partner(of: trip, in: all) else { return false }
        return !(a.tripStatus?.isFinal ?? false)
    }

    /// Fills a leg B pickup from leg A's drop-off (the previous drop-off becomes the new pickup).
    static func withLinkedAddresses(_ trips: [Trip]) -> [Trip] {
        trips.map { t in
            guard isLegB(t), (t.pickUpAddress?.singleLine ?? "").isEmpty,
                  let drop = partner(of: t, in: trips)?.dropOffAddress else { return t }
            var copy = t
            copy.pickUpAddress = drop
            return copy
        }
    }

    /// A round trip's third stop: where the passenger is taken back to (leg B's drop-off, else the pickup address).
    static func returnDrop(of trip: Trip, in all: [Trip]) -> TripAddress? {
        guard trip.isRoundTrip, !isLegB(trip) else { return nil }
        return partner(of: trip, in: all)?.dropOffAddress ?? trip.pickUpAddress
    }
}
