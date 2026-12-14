package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.data.payments.ConfirmedRunItem
import com.urbroute.captain.data.payments.EarlySettlementLine
import com.urbroute.captain.data.payments.EarlySettlementRequest
import com.urbroute.captain.data.payments.EarlySettlementScope
import com.urbroute.captain.data.payments.EarlySettlementStatus
import com.urbroute.captain.data.payments.PaymentDates
import com.urbroute.captain.data.payments.PayoutQuery
import com.urbroute.captain.data.payments.PayoutQueryDraft
import com.urbroute.captain.data.payments.PayoutQueryReason
import com.urbroute.captain.data.payments.SettlementBackend
import com.urbroute.captain.data.payments.SettlementError
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.ui.theme.BrandColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import java.time.Instant
import java.time.LocalDate

/**
 * Where a trip's money is. Worked out from what the app already holds: the trip, its earnings (estimate or
 * the office's ledger line in `payment_run_items`), the org's schedule and the driver's early requests.
 * Port of iOS `TripSettlement`.
 */
sealed interface TripSettlement {
    /** Earnings are still loading. */
    data object Loading : TripSettlement

    /** Nothing is owed: cancelled, not billable, or no pay rate. */
    data class NotPayable(val reason: String) : TripSettlement

    /**
     * Completed, not settled yet: goes into the regular weekly settlement prepared on [runDate].
     * [declined] is an earlier early request the office turned down.
     */
    data class AwaitingWeekly(override val amount: Double, val runDate: LocalDate, val declined: EarlySettlementRequest?) : TripSettlement

    /** In an open early settlement request. */
    data class EarlyRequested(override val amount: Double, val request: EarlySettlementRequest) : TripSettlement

    /** The office has settled it (ledger line), payment not sent yet. */
    data class SettledPending(val line: ConfirmedRunItem) : TripSettlement

    /** Paid through the regular settlement. */
    data class Paid(val line: ConfirmedRunItem) : TripSettlement

    /** Paid through an early settlement request (no ledger line read yet). */
    data class PaidEarly(val request: EarlySettlementRequest, override val amount: Double) : TripSettlement

    val title: String
        get() = when (this) {
            Loading -> "Loading"
            is NotPayable -> reason
            is AwaitingWeekly -> "Unsettled"
            is EarlyRequested -> if (request.status == EarlySettlementStatus.Approved) "Early settlement approved" else "Early settlement requested"
            is SettledPending -> "Settled · payment pending"
            is Paid, is PaidEarly -> "Paid"
        }

    fun color(brand: BrandColors): Color = when (this) {
        Loading, is NotPayable -> brand.muted
        is AwaitingWeekly -> brand.info
        is EarlyRequested, is SettledPending -> brand.warning
        is Paid, is PaidEarly -> brand.success
    }

    /** Unsettled trips can be put in an early settlement request. */
    val isEligibleForEarly: Boolean
        get() = when (this) {
            is AwaitingWeekly -> amount > 0
            is SettledPending -> line.outstanding > 0
            else -> false
        }

    val isPaid: Boolean get() = this is Paid || this is PaidEarly

    /** The amount shown for the trip, when there is one. Awaiting, requested and paid-early states carry their own. */
    val amount: Double?
        get() = when (this) {
            is SettledPending -> line.netAmount
            is Paid -> line.netAmount
            else -> null
        }

    /** Transaction / reference number for paid trips. */
    val reference: String?
        get() = when (this) {
            is Paid -> line.paymentReference
            is PaidEarly -> request.paymentReference
            else -> null
        }

    val paidAt: Instant?
        get() = when (this) {
            is Paid -> line.paidAt
            is PaidEarly -> request.paidAt
            else -> null
        }
}

/**
 * Settlement schedule, early requests and payment queries for the signed-in driver. Port of iOS
 * `SettlementViewModel`. Its fields are Compose state, so screens recompose when a load or a request changes them.
 */
class SettlementViewModel(private val backend: SettlementBackend) {
    var schedule by mutableStateOf(SettlementSchedule())
        private set
    var requests by mutableStateOf<List<EarlySettlementRequest>>(emptyList())
        private set
    var queries by mutableStateOf<List<PayoutQuery>>(emptyList())
        private set
    /** False until the backend has the early settlement table. */
    var earlyEnabled by mutableStateOf(true)
        private set
    var isLoaded by mutableStateOf(false)
        private set

    /** The finished trips Earnings last loaded: the trips an early request can include. */
    var allTrips by mutableStateOf<List<Trip>>(emptyList())

    suspend fun load() = coroutineScope {
        val loadedSchedule = async { runCatchingSafe { backend.fetchSchedule() } }
        val loadedQueries = async { runCatchingSafe { backend.fetchQueries() } }
        try {
            requests = backend.fetchEarlyRequests()
            earlyEnabled = true
        } catch (e: CancellationException) {
            throw e
        } catch (e: SettlementError.NotEnabled) {
            earlyEnabled = false
        } catch (e: Exception) {
            // Keep what we had; the screen still works without request history.
        }
        loadedSchedule.await()?.let { schedule = it }
        loadedQueries.await()?.let { queries = it }
        isLoaded = true
    }

    private suspend fun <T> runCatchingSafe(block: suspend () -> T?): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    // region Status

    fun settlement(trip: Trip, model: TripEarningsViewModel?): TripSettlement {
        if (model == null) return TripSettlement.NotPayable("No pay rate")
        val result = model.earnings(trip)
        result.confirmed?.let { line ->
            if (line.isPaid || line.outstanding <= 0) return TripSettlement.Paid(line)
            openRequest(trip.id)?.let { return TripSettlement.EarlyRequested(line.netAmount, it) }
            return TripSettlement.SettledPending(line)
        }
        requests.firstOrNull { it.status == EarlySettlementStatus.Paid && trip.id in it.tripIds }?.let {
            return TripSettlement.PaidEarly(it, result.headlineAmount)
        }
        if (model.lastSynced == null && model.lastError == null) return TripSettlement.Loading
        if (trip.tripStatus != TripStatus.Completed) {
            return TripSettlement.NotPayable(if (trip.tripStatus == TripStatus.Cancelled) "Cancelled · not payable" else "Not finished")
        }
        if (!result.hasProfiles) return TripSettlement.NotPayable("No pay rate")
        if (result.isSkipped || !result.isBillable) return TripSettlement.NotPayable("Not payable")
        openRequest(trip.id)?.let { return TripSettlement.EarlyRequested(result.headlineAmount, it) }
        val declined = requests.firstOrNull { it.status == EarlySettlementStatus.Rejected && trip.id in it.tripIds }
        return TripSettlement.AwaitingWeekly(result.headlineAmount, schedule.runDate(tripDay(trip)), declined)
    }

    fun openRequest(tripId: Long): EarlySettlementRequest? =
        requests.firstOrNull { it.status.isOpen && tripId in it.tripIds }

    fun openQuery(tripId: Long): PayoutQuery? = queries.firstOrNull { it.tripId == tripId && it.isOpen }

    fun latestQuery(tripId: Long): PayoutQuery? = queries.firstOrNull { it.tripId == tripId }

    /** Trips that can go in an early settlement request. */
    fun eligible(trips: List<Trip>, model: TripEarningsViewModel?): List<Trip> =
        trips.filter { settlement(it, model).isEligibleForEarly }

    /** Eligible trips completed in the current settlement week. */
    fun weekToDate(trips: List<Trip>, model: TripEarningsViewModel?, now: LocalDate = schedule.today()): List<Trip> {
        val week = schedule.week(now)
        return eligible(trips, model).filter { tripDay(it) in week }
    }

    fun tripDay(trip: Trip): LocalDate = PaymentDates.parseDate(trip.tripDate ?: trip.appointmentDate) ?: LocalDate.now()

    /** What a trip adds to an early request: the outstanding part of a settled line, else the shown amount. */
    fun requestAmount(trip: Trip, model: TripEarningsViewModel?): Double = when (val status = settlement(trip, model)) {
        is TripSettlement.SettledPending -> status.line.outstanding
        else -> status.amount ?: 0.0
    }

    // endregion

    // region Actions

    suspend fun requestEarly(trips: List<Trip>, scope: EarlySettlementScope, note: String?, model: TripEarningsViewModel?) {
        val lines = trips.mapNotNull { trip ->
            val status = settlement(trip, model)
            val amount = status.amount
            if (!status.isEligibleForEarly || amount == null) return@mapNotNull null
            if (status is TripSettlement.SettledPending) {
                EarlySettlementLine(trip.id, status.line.outstanding, isConfirmed = true)
            } else {
                EarlySettlementLine(trip.id, amount, isConfirmed = false)
            }
        }
        if (lines.isEmpty()) return
        val trimmed = note?.trim()?.takeIf { it.isNotEmpty() }
        val saved = backend.requestEarlySettlement(scope, lines, schedule.currency, trimmed)
        requests = listOf(saved) + requests
    }

    suspend fun raiseQuery(trip: Trip, reason: PayoutQueryReason, details: String?, model: TripEarningsViewModel?) {
        val result = model?.earnings(trip)
        val draft = PayoutQueryDraft(
            tripId = trip.id,
            reason = reason,
            details = details?.trim()?.takeIf { it.isNotEmpty() },
            reportedAmount = result?.headlineAmount ?: 0.0,
            currency = result?.currency ?: "USD",
            profileId = result?.calculation?.profile?.id,
            profileName = result?.calculation?.profile?.name,
            confirmed = result?.confirmed,
        )
        val saved = backend.raiseQuery(draft)
        queries = listOf(saved) + queries
    }

    // endregion
}
