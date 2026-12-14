import Foundation

/// Picks the single payment profile that governs a trip. Port of the Flutter app's
/// `services/payments/payment_profile_resolver.dart`.
///
/// Precedence: an active, in-force VEHICLE profile for the trip's vehicle, then a DRIVER profile for the
/// trip's driver, then the org DEFAULT. Within a tier the lowest `priority` wins; ties go to the higher id.
struct PaymentProfileResolver: Sendable {
    let profiles: [PaymentProfile]

    init(_ profiles: [PaymentProfile]) {
        self.profiles = profiles
    }

    func resolve(for trip: PaymentTripInput) -> PaymentProfile? {
        for scope in [PaymentProfileScope.vehicle, .driver, .defaultScope] {
            let found = best { profile in
                profile.scope == scope
                    && profile.matches(tripDriverId: trip.driverId, tripVehicleId: trip.vehicleId, tripDate: trip.tripDate)
            }
            if let found { return found }
        }
        return nil
    }

    /// Resolves for many trips at once, keyed by trip id.
    func resolveAll(_ trips: [PaymentTripInput]) -> [Int64: PaymentProfile?] {
        var result: [Int64: PaymentProfile?] = [:]
        for trip in trips { result[trip.tripId] = .some(resolve(for: trip)) }
        return result
    }

    private func best(where test: (PaymentProfile) -> Bool) -> PaymentProfile? {
        var best: PaymentProfile?
        for profile in profiles where test(profile) {
            guard let current = best else {
                best = profile
                continue
            }
            if profile.priority < current.priority || (profile.priority == current.priority && profile.id > current.id) {
                best = profile
            }
        }
        return best
    }
}
