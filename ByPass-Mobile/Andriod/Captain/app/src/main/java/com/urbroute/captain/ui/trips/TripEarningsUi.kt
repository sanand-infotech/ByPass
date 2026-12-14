package com.urbroute.captain.ui.trips

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.TripEarningsViewModel

/** What the trip screens need from the earnings engine. */
interface TripEarningsSource {
    /** The earnings column for [trip], or null while the first sync is still running. */
    fun display(trip: Trip): TripEarningsDisplay?

    /** Refreshes pay rates and settled lines (pull to refresh). */
    suspend fun refresh()
}

private object NoEarnings : TripEarningsSource {
    override fun display(trip: Trip): TripEarningsDisplay? = null
    override suspend fun refresh() {}
}

/**
 * Same rules as iOS: the office's settled figure first, then the on-device estimate from the org's pay
 * rates, otherwise why there is no figure. Reads the view model's Compose state, so rows update after a sync.
 */
private class ViewModelEarnings(private val model: TripEarningsViewModel) : TripEarningsSource {
    override fun display(trip: Trip): TripEarningsDisplay? {
        val result = model.earnings(trip)
        result.confirmed?.let { line ->
            return TripEarningsDisplay(line.netAmount, result.currency, result.paymentStatus, isConfirmed = true)
        }
        if (!result.hasProfiles) {
            // Still loading the first time; afterwards the org simply has no pay rate for drivers.
            if (model.lastSynced == null && model.lastError == null) return null
            return TripEarningsDisplay(null, "USD", "No pay rate", isConfirmed = false)
        }
        if (result.isSkipped || !result.isBillable) {
            return TripEarningsDisplay(null, result.currency, "Not payable", isConfirmed = false)
        }
        return TripEarningsDisplay(result.headlineAmount, result.currency, "Estimate", isConfirmed = false)
    }

    override suspend fun refresh() = model.sync()
}

@Composable
fun rememberTripEarnings(): TripEarningsSource {
    val model = LocalTripEarnings.current
    return remember(model) { model?.let(::ViewModelEarnings) ?: NoEarnings }
}
