package com.sanand.bypass.location

import android.content.Context
import android.location.Location
import android.util.Log
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.data.mobility.RideApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Shares the pilot's position with `mobility.ping`, from [TripLocationService] fixes (a foreground service, so it
 * keeps going with the app in the background). Three reasons, one at a time:
 * - [Reason.SharedRide]: a shared ride is under way; booked passengers see it (every 5 s).
 * - [Reason.Online]: waiting for quick-ride requests; dispatch needs a fresh position (every 10 s, the server's
 *   `ping_online_s`; a position older than 30 s gets no offers).
 * - [Reason.QuickTrip]: on a quick trip; the passenger sees it (every 5 s).
 *
 * App-wide, so it keeps running when the pilot leaves the screen. Stopped on sign-out.
 */
object RidePinger {
    private const val TAG = "RidePinger"
    private const val TRIP_INTERVAL_MS = 5_000L
    private const val ONLINE_INTERVAL_MS = 10_000L
    /** `ping` ignores fixes closer than 2 s apart, and going online has just touched the row. */
    private const val FIRST_FIX_DELAY_MS = 2_500L

    sealed interface Reason {
        data class SharedRide(val rideId: Long) : Reason
        data object Online : Reason
        data class QuickTrip(val requestId: Long) : Reason
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null
    @Volatile private var lastSentAt = 0L

    private val _reason = MutableStateFlow<Reason?>(null)
    val reason: StateFlow<Reason?> = _reason.asStateFlow()

    private val _rideId = MutableStateFlow<Long?>(null)
    /** The shared ride whose position is being shared, or null. */
    val rideId: StateFlow<Long?> = _rideId.asStateFlow()

    /** A shared ride is under way. Returns false without location permission (the caller asks first). */
    fun start(context: Context, rideId: Long): Boolean = begin(
        context, Reason.SharedRide(rideId),
        "Ride under way", "Your passengers can see where you are until the last drop.",
    )

    /** Online for quick rides: dispatch needs to know where the pilot is. */
    fun online(context: Context): Boolean = begin(
        context, Reason.Online,
        "You're online", "Riders near you can send you requests. Go offline in ByPass to stop.",
    )

    /** On a quick trip: the passenger follows the pilot on the map. */
    fun quickTrip(context: Context, requestId: Long): Boolean = begin(
        context, Reason.QuickTrip(requestId),
        "Trip under way", "Your passenger can see where you are until the drop.",
    )

    /** Stops everything (sign-out). */
    fun stop(context: Context) {
        if (_reason.value == null && job == null) return
        stopCollecting()
        _reason.value = null
        _rideId.value = null
        TripLocationService.stop(context.applicationContext)
    }

    /** Stops only shared-ride sharing; quick-ride sharing keeps going. */
    fun stopSharedRide(context: Context) {
        if (_reason.value is Reason.SharedRide) stop(context)
    }

    /** Stops only quick-ride sharing (the pilot went offline). */
    fun stopQuick(context: Context) {
        if (_reason.value is Reason.Online || _reason.value is Reason.QuickTrip) stop(context)
    }

    private fun begin(context: Context, reason: Reason, title: String, text: String): Boolean {
        if (_reason.value == reason && job?.isActive == true) return true
        if (!Geo.hasPermission(context)) return false
        stopCollecting()
        // Restarting the running service only updates its notification.
        if (!TripLocationService.start(context.applicationContext, title = title, text = text)) {
            _reason.value = null
            _rideId.value = null
            return false
        }
        _reason.value = reason
        _rideId.value = (reason as? Reason.SharedRide)?.rideId
        val interval = if (reason == Reason.Online) ONLINE_INTERVAL_MS else TRIP_INTERVAL_MS
        lastSentAt = System.currentTimeMillis()
        job = scope.launch {
            launch {
                delay(FIRST_FIX_DELAY_MS)
                TripLocationService.latest.value?.let { send(it, 0) }
                // Heartbeat: the location service only reports after 10 m of movement, so a pilot waiting at a stand
                // gets no new fixes. Re-send the last one on time, or dispatch treats them as gone after 30 s.
                while (true) {
                    delay(interval)
                    TripLocationService.latest.value?.let { send(it, interval) }
                }
            }
            TripLocationService.locations.collect { send(it, interval) }
        }
        return true
    }

    private fun stopCollecting() {
        job?.cancel()
        job = null
    }

    private fun send(fix: Location, interval: Long) {
        val now = System.currentTimeMillis()
        if (interval > 0 && now - lastSentAt < interval) return
        lastSentAt = now
        scope.launch {
            runCatching {
                RideApi.ping(
                    fix.latitude,
                    fix.longitude,
                    heading = if (fix.hasBearing()) fix.bearing.toInt().mod(360) else null,
                    speedKmh = if (fix.hasSpeed()) fix.speed * 3.6 else null,
                    accuracyM = if (fix.hasAccuracy()) fix.accuracy.toDouble() else null,
                )
            }.onFailure { if (BuildConfig.DEBUG) Log.w(TAG, "ping failed: ${it.message}") }
        }
    }
}
