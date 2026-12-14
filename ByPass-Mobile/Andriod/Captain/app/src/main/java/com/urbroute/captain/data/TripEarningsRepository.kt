package com.urbroute.captain.data

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.payments.ConfirmedRunItem
import com.urbroute.captain.data.payments.PaymentDistanceSource
import com.urbroute.captain.data.payments.PaymentDistanceUnit
import com.urbroute.captain.data.payments.PaymentProfile
import com.urbroute.captain.data.payments.PaymentProfileScope
import com.urbroute.captain.data.payments.PaymentRoundMode
import kotlinx.coroutines.delay

/**
 * Reads the rate cards and settled ledger lines behind `TripEarningsViewModel`.
 * Same two queries as the Flutter `TripEarningsService.sync` and the iOS `TripEarningsBackend`.
 */
interface TripEarningsRepository {
    /** The signed-in driver's `drivers.id`. */
    val driverId: Long

    /**
     * The driver's first assigned vehicle. `trips` has no vehicle column, and the admin engine resolves
     * vehicle profiles from the driver's first vehicle the same way.
     */
    val vehicleId: Long?

    /** `payment_profiles` (RLS scopes them to the driver's org). */
    suspend fun fetchProfiles(): List<PaymentProfile>

    /**
     * `payment_run_items` for this driver — all pages. Also returns open disputes in the same call,
     * eliminating the duplicate API request that `SettlementViewModel` previously made separately.
     */
    suspend fun fetchRunItems(): List<ConfirmedRunItem>

    /**
     * Fetches the settled run item for a single trip, used for a focused refresh after trip completion.
     * Returns null when no pay period covers the trip yet.
     */
    suspend fun fetchRunItemForTrip(tripId: Long): ConfirmedRunItem?

    companion object {
        /** Null when the signed-in user has no driver row (the earnings UI then shows nothing). */
        fun forUser(user: DbUser): TripEarningsRepository? {
            val driver = user.drivers.firstOrNull()
            if (DebugFlags.mockData) {
                return MockTripEarningsRepository(driver?.id ?: 7, driver?.vehicles?.firstOrNull()?.id ?: 3)
            }
            if (driver == null) return null
            return LiveTripEarningsRepository(driver.id, driver.vehicles.firstOrNull()?.id)
        }
    }
}

class LiveTripEarningsRepository(override val driverId: Long, override val vehicleId: Long?) : TripEarningsRepository {
    override suspend fun fetchProfiles(): List<PaymentProfile> =
        PortalApiFunctions.getPaymentProfiles()

    override suspend fun fetchRunItems(): List<ConfirmedRunItem> {
        val pageSize = 500
        val all = mutableListOf<ConfirmedRunItem>()
        var offset = 0
        while (true) {
            val page = PortalApiFunctions.getDriverEarnings(limit = pageSize, offset = offset).items
            all += page
            if (page.size < pageSize) return all
            offset += pageSize
        }
    }

    override suspend fun fetchRunItemForTrip(tripId: Long): ConfirmedRunItem? =
        PortalApiFunctions.getTripRunItem(tripId).runItem
}

/**
 * Sample rate card and ledger for design mode (`mockData`): a USD default profile ($25 base covering
 * 5 mi, then $2.10/mi, $5 wheelchair surcharge, $25 minimum, cancellations unpaid), a confirmed,
 * still-pending ledger line for mock trip 6 and a paid line (with a transaction ID) for history trip 31. Same data as the iOS `MockTripEarningsBackend`.
 */
class MockTripEarningsRepository(
    override val driverId: Long = 7,
    override val vehicleId: Long? = 3,
) : TripEarningsRepository {
    override suspend fun fetchProfiles(): List<PaymentProfile> {
        delay(300)
        return listOf(PROFILE)
    }

    override suspend fun fetchRunItems(): List<ConfirmedRunItem> {
        delay(500)
        return RUN_ITEMS
    }

    override suspend fun fetchRunItemForTrip(tripId: Long): ConfirmedRunItem? =
        RUN_ITEMS.firstOrNull { it.tripId == tripId }

    companion object {
        val PROFILE = PaymentProfile(
            id = 1, orgId = 1, name = "Standard rate", scope = PaymentProfileScope.Default,
            currency = "USD", distanceUnit = PaymentDistanceUnit.Mile, distanceSource = PaymentDistanceSource.MilesCovered,
            baseFare = 25.0, includedDistance = 5.0, perUnitRate = 2.10, minimumFare = 25.0,
            accessibleSurcharge = 5.0,
            payCancelledTrips = false,
            roundMode = PaymentRoundMode.Nearest, roundIncrement = 0.01,
        )

        /**
         * Trip 6 (round trip, 7.3 + 6.5 mi covered): the estimate is 25 + 8.8 x 2.10 = $43.48; the office
         * added a $2.00 adjustment, so the confirmed figure is $45.48, not paid yet.
         */
        val RUN_ITEMS = listOf(
            ConfirmedRunItem(
                id = 501, tripId = 6, driverId = 7, paymentPeriodId = 12, profileId = 1, profileName = "Standard rate",
                profileScope = PaymentProfileScope.Default, currency = "USD", distanceBilled = 13.8,
                distanceUnit = PaymentDistanceUnit.Mile, baseAmount = 25.0, distanceAmount = 18.48,
                adjustmentAmount = 2.0, multiplier = 1.0, grossAmount = 43.48, netAmount = 45.48,
                isPaid = false, paidAmount = 0.0,
            ),
            // Trip 31, last week: settled and paid by bank transfer.
            ConfirmedRunItem(
                id = 488, tripId = 31, driverId = 7, paymentPeriodId = 11, profileId = 1, profileName = "Standard rate",
                profileScope = PaymentProfileScope.Default, currency = "USD", distanceBilled = 4.1,
                distanceUnit = PaymentDistanceUnit.Mile, baseAmount = 25.0, distanceAmount = 0.0, multiplier = 1.0,
                grossAmount = 25.0, netAmount = 25.0, isPaid = true,
                paidAt = java.time.Instant.now().minus(java.time.Duration.ofDays(1)), paidAmount = 25.0,
                paymentReference = "ACH-20261206-48812",
            ),
        )
    }
}
