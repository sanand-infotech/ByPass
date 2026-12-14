package com.urbroute.captain.data.payments

/**
 * Picks the single payment profile that governs a trip. Port of the Flutter app's
 * `services/payments/payment_profile_resolver.dart`.
 *
 * Precedence: an active, in-force VEHICLE profile for the trip's vehicle, then a DRIVER profile for the
 * trip's driver, then the org DEFAULT. Within a tier the lowest `priority` wins; ties go to the higher id.
 */
class PaymentProfileResolver(val profiles: List<PaymentProfile>) {
    fun resolve(trip: PaymentTripInput): PaymentProfile? {
        for (scope in listOf(PaymentProfileScope.Vehicle, PaymentProfileScope.Driver, PaymentProfileScope.Default)) {
            val found = best { profile ->
                profile.scope == scope && profile.matches(trip.driverId, trip.vehicleId, trip.tripDate)
            }
            if (found != null) return found
        }
        return null
    }

    /** Resolves for many trips at once, keyed by trip id. */
    fun resolveAll(trips: List<PaymentTripInput>): Map<Long, PaymentProfile?> =
        trips.associateTo(LinkedHashMap()) { it.tripId to resolve(it) }

    private inline fun best(test: (PaymentProfile) -> Boolean): PaymentProfile? {
        var best: PaymentProfile? = null
        for (profile in profiles) {
            if (!test(profile)) continue
            val current = best
            if (current == null ||
                profile.priority < current.priority ||
                (profile.priority == current.priority && profile.id > current.id)
            ) {
                best = profile
            }
        }
        return best
    }
}
