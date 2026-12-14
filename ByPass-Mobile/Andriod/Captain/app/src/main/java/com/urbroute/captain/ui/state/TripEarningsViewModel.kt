package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.urbroute.captain.data.TripEarningsRepository
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.payments.ConfirmedRunItem
import com.urbroute.captain.data.payments.PaymentCalculator
import com.urbroute.captain.data.payments.PaymentProfile
import com.urbroute.captain.data.payments.PaymentProfileResolver
import com.urbroute.captain.data.payments.PaymentTripInput
import com.urbroute.captain.data.payments.PaymentTripMapper
import com.urbroute.captain.data.payments.TripEarnings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import kotlin.coroutines.ContinuationInterceptor

/**
 * Per-trip earnings with no waiting. Port of the Flutter `TripEarningsService` (via the iOS view model).
 *
 * `PaymentCalculator` is pure, so once the profile list is cached the payout for any trip is a few
 * microseconds of arithmetic on data the app already holds: [earnings] is synchronous and safe to call
 * from list rows. [sync] refreshes the two caches in the background:
 *   * `payment_profiles`: the rate card
 *   * `payment_run_items`: the office's settled ledger lines (only after an admin generates a pay period)
 * The UI shows an estimate at once and upgrades to the confirmed figure when the ledger arrives.
 * A trip with no ledger line is the normal state for a recent trip, not an error.
 *
 * The caches are Compose state, so a composable that called [earnings] recomposes when a sync changes them.
 */
class TripEarningsViewModel(
    private val repository: TripEarningsRepository,
    /** Owns the shared refresh, so a caller leaving the screen does not cancel it for the others. */
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob()),
) {
    /** False until a sync returned at least one active profile. Screens use it to choose between "nothing yet" and a number. */
    var hasProfiles by mutableStateOf(false)
        private set

    /** True while a refresh runs. Refreshes are silent; cached values stay on screen. */
    var isSyncing by mutableStateOf(false)
        private set

    /** The last refresh's failure, for an optional quiet notice. Null when the last refresh worked. */
    var lastError by mutableStateOf<String?>(null)
        private set

    var lastSynced by mutableStateOf<Instant?>(null)
        private set

    private var profiles by mutableStateOf<List<PaymentProfile>>(emptyList())
    private var confirmedByTripId by mutableStateOf<Map<Long, ConfirmedRunItem>>(emptyMap())

    private val mapper = PaymentTripMapper()
    private val calculator = PaymentCalculator()
    private val lock = Any()
    private var inFlight: Deferred<Unit>? = null

    /** The driver's first vehicle, used to resolve vehicle-scoped profiles. */
    val vehicleId: Long? get() = repository.vehicleId

    /** The office's settled line for a trip, or null when no period covers it yet. */
    fun confirmed(tripId: Long): ConfirmedRunItem? = confirmedByTripId[tripId]

    /** Drops every cached figure (call on sign-out if the view model outlives the session). */
    fun clear() {
        profiles = emptyList()
        confirmedByTripId = emptyMap()
        hasProfiles = false
        lastError = null
        lastSynced = null
    }

    /**
     * Fetches the run item for a single just-completed trip and merges it into the cache without
     * waiting for a full sync. Called by [TripRunScreen] after each trip is completed so the
     * confirmed payout appears immediately on the earnings list.
     */
    suspend fun refreshForTrip(tripId: Long) {
        val confirmed = runCatching { repository.fetchRunItemForTrip(tripId) }.getOrNull()
        if (confirmed != null) {
            confirmedByTripId = confirmedByTripId + (tripId to confirmed)
        }
    }

    /**
     * Refreshes both caches. Safe to call on every appearance and pull-to-refresh: overlapping calls
     * share the running request. An empty result never wipes a cache filled by an earlier sync, and a
     * failure leaves both caches as they were.
     */
    suspend fun sync() {
        // Run on the caller's dispatcher (Main from Compose) so state writes stay on the UI thread.
        val dispatcher = currentCoroutineContext()[ContinuationInterceptor] ?: Dispatchers.Default
        val job = synchronized(lock) {
            inFlight?.takeIf { it.isActive }
                ?: scope.async(dispatcher) { performSync() }.also { inFlight = it }
        }
        job.await()
    }

    /** Only for a quick "refresh if old" on tab switches. */
    suspend fun syncIfStale(maxAge: Duration = Duration.ofMinutes(5)) {
        val synced = lastSynced
        if (synced != null && Duration.between(synced, Instant.now()) < maxAge) return
        sync()
    }

    private suspend fun performSync() {
        isSyncing = true
        lastError = null
        try {
            val (fetchedProfiles, fetchedRuns) = coroutineScope {
                val profileRows = async { repository.fetchProfiles() }
                val runRows = async { repository.fetchRunItems() }
                profileRows.await() to runRows.await()
            }

            // RLS scopes both queries, but an empty result must not wipe a populated cache.
            if (fetchedProfiles.isNotEmpty()) {
                val active = fetchedProfiles.filter { it.isActive }
                if (active != profiles) profiles = active
                hasProfiles = active.isNotEmpty()
            }
            if (fetchedRuns.isNotEmpty()) {
                val next = LinkedHashMap<Long, ConfirmedRunItem>()
                for (item in fetchedRuns) {
                    val tripId = item.tripId ?: continue
                    next[tripId] = item // Later rows win, as in Dart.
                }
                if (next != confirmedByTripId) confirmedByTripId = next
            }
            lastSynced = Instant.now()
        } catch (e: TimeoutCancellationException) {
            lastError = TIMEOUT_MESSAGE
        } catch (e: CancellationException) {
            // The scope went away; keep what we have.
            throw e
        } catch (e: PortalApiException) {
            lastError = e.message
        } catch (e: Exception) {
            lastError = if (isTimeout(e)) TIMEOUT_MESSAGE else "Could not refresh your earnings."
        } finally {
            isSyncing = false
        }
    }

    private fun isTimeout(error: Throwable): Boolean {
        var current: Throwable? = error
        var depth = 0
        while (current != null && depth < 8) {
            if (current.javaClass.simpleName.contains("Timeout")) return true
            current = current.cause
            depth++
        }
        return false
    }

    /**
     * The earnings for [trip]. Synchronous and cheap: safe to call from a composable or list row.
     * Before the first sync it reports `hasProfiles == false` and a skipped calculation.
     */
    fun earnings(trip: Trip): TripEarnings {
        val vehicleId = repository.vehicleId
        val confirmed = confirmedByTripId[trip.id]
        val hasProfiles = hasProfiles
        val input = mapper.input(trip, vehicleId)
        if (input == null) {
            // No driver or no trip date: show a "cannot be calculated" state instead of failing.
            val placeholder = PaymentTripInput(tripId = trip.id, driverId = trip.driverId ?: 0, vehicleId = null, tripDate = LocalDate.now())
            return TripEarnings(calculator.calculate(placeholder, null), confirmed, hasProfiles, vehicleId)
        }
        val cached = profiles
        val profile = if (cached.isEmpty()) null else PaymentProfileResolver(cached).resolve(input)
        return TripEarnings(calculator.calculate(input, profile), confirmed, hasProfiles, vehicleId)
    }

    private companion object {
        const val TIMEOUT_MESSAGE = "Took too long to refresh your earnings."
    }
}
