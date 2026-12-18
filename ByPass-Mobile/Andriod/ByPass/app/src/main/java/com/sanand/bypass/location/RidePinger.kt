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
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Shares the pilot's position while a shared ride is under way: fixes from [TripLocationService] (a foreground
 * service, so it keeps going with the app in the background), at most one `mobility.ping` every
 * [INTERVAL_MS]. Booked passengers see it through the `pilot_position` view; nobody else can.
 *
 * App-wide, so it keeps running when the pilot leaves the ride screen. Started when a ride starts (or the app
 * finds one already started), stopped when no ride is under way or on sign-out.
 */
object RidePinger {
    private const val TAG = "RidePinger"
    private const val INTERVAL_MS = 5_000L

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null
    private var lastSentAt = 0L

    private val _rideId = MutableStateFlow<Long?>(null)
    /** The ride whose position is being shared, or null. */
    val rideId: StateFlow<Long?> = _rideId.asStateFlow()

    /** Returns false without location permission (the caller asks first). */
    fun start(context: Context, rideId: Long): Boolean {
        if (_rideId.value == rideId && job?.isActive == true) return true
        if (!Geo.hasPermission(context)) return false
        stopCollecting()
        _rideId.value = rideId
        val started = TripLocationService.start(
            context.applicationContext,
            title = "Ride under way",
            text = "Your passengers can see where you are until the last drop.",
        )
        if (!started) {
            _rideId.value = null
            return false
        }
        TripLocationService.latest.value?.let { send(it) }
        job = scope.launch { TripLocationService.locations.collect { send(it) } }
        return true
    }

    fun stop(context: Context) {
        if (_rideId.value == null && job == null) return
        stopCollecting()
        _rideId.value = null
        TripLocationService.stop(context.applicationContext)
    }

    private fun stopCollecting() {
        job?.cancel()
        job = null
    }

    private fun send(fix: Location) {
        val now = System.currentTimeMillis()
        if (now - lastSentAt < INTERVAL_MS) return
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
