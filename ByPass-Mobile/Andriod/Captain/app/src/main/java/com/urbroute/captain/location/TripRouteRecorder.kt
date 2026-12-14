package com.urbroute.captain.location

import android.location.Location
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.model.LatLon
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.abs

/**
 * Records GPS breadcrumbs while a trip is under way. Port of iOS `TripRouteRecorder`.
 *
 * Fixes come from [TripLocationService] (a foreground service, so recording continues while the driver
 * uses a navigation app). Every 5 seconds and 20 metres, whichever comes later, a point is passed to
 * [addPoint] (which writes `trip_routes`). In design mode (`mockData`) a short drive is simulated
 * without the service or any network call.
 */
class TripRouteRecorder(
    private val scope: CoroutineScope,
    private val addPoint: suspend (latitude: Double, longitude: Double) -> Unit,
) {
    private var collector: Job? = null
    private var lastSent: Location? = null
    /** Newest usable fix, whether or not it was sent. */
    private var latest: Location? = null
    private val pending = mutableListOf<Job>()

    private val _isRecording = MutableStateFlow(false)
    val isRecording: StateFlow<Boolean> = _isRecording.asStateFlow()

    private val _points = MutableStateFlow<List<LatLon>>(emptyList())
    /** Points stored by this recorder, in order. */
    val points: StateFlow<List<LatLon>> = _points.asStateFlow()

    private val minimumIntervalMs = 5_000L
    private val minimumDistanceM = 20f

    /** Starts recording. Returns false when location permission is missing (nothing is recorded). */
    fun start(): Boolean {
        if (_isRecording.value) return true
        if (DebugFlags.mockData) {
            _isRecording.value = true
            collector = scope.launch { simulateDrive() }
            return true
        }
        val context = CaptainApp.instance
        if (!Geo.hasPermission(context)) return false
        _isRecording.value = true
        TripLocationService.latest.value?.let { if (isUsable(it)) latest = it }
        collector = scope.launch {
            TripLocationService.locations.collect { record(it) }
        }
        TripLocationService.start(context)
        return true
    }

    fun stop() {
        if (!_isRecording.value) return
        _isRecording.value = false
        collector?.cancel()
        collector = null
        if (!DebugFlags.mockData) TripLocationService.stop(CaptainApp.instance)
    }

    /** Waits for breadcrumbs that are still being sent. */
    suspend fun flush() {
        val jobs = pending.toList()
        pending.clear()
        jobs.forEach { it.join() }
    }

    /**
     * A fresh fix of where the driver is now. Uses the newest fix if it is recent and accurate, otherwise
     * asks for one and waits up to [timeoutMs]. Null when no fix arrives in time.
     */
    suspend fun currentFix(timeoutMs: Long = 10_000): Location? {
        latest?.let { if (isFresh(it)) return it }
        if (DebugFlags.mockData) return latest ?: mockLocation(MOCK_ROUTE.first())
        if (!Geo.hasPermission()) return latest
        return when (val fix = Geo.fix(timeoutMs)) {
            is Geo.Fix.Success -> fix.location.also { if (isUsable(it)) latest = it }
            else -> latest
        }
    }

    /** Saves this exact point now (pickup and final drop-off positions), bypassing the throttle. */
    suspend fun save(location: Location) {
        lastSent = location
        runCatching { addPoint(location.latitude, location.longitude) }
        _points.value = _points.value + LatLon(location.latitude, location.longitude)
    }

    private fun isUsable(location: Location) = !location.hasAccuracy() || location.accuracy <= 100f

    private fun isFresh(location: Location): Boolean =
        abs(System.currentTimeMillis() - location.time) <= 15_000 && (!location.hasAccuracy() || location.accuracy <= 65f)

    private fun record(location: Location, throttle: Boolean = true) {
        if (!isUsable(location)) return
        latest = location
        if (!_isRecording.value) return
        val last = lastSent
        if (throttle && last != null) {
            if (location.time - last.time < minimumIntervalMs || location.distanceTo(last) < minimumDistanceM) return
        }
        lastSent = location
        val lat = location.latitude
        val lon = location.longitude
        _points.value = _points.value + LatLon(lat, lon)
        // Only recent uploads can still be in flight; keep the list short on long trips.
        pending.removeAll { it.isCompleted }
        if (pending.size >= 20) pending.subList(0, pending.size - 19).clear()
        pending += scope.launch { runCatching { addPoint(lat, lon) } }
    }

    /** Design mode: drives along Market Street, one point every 1.5 seconds. */
    private suspend fun simulateDrive() {
        var index = _points.value.size.coerceAtMost(MOCK_ROUTE.lastIndex)
        while (scope.isActive && _isRecording.value) {
            record(mockLocation(MOCK_ROUTE[index]), throttle = false)
            if (index < MOCK_ROUTE.lastIndex) index++
            delay(1_500)
        }
    }

    private fun mockLocation(point: LatLon) = Location("mock").apply {
        latitude = point.latitude
        longitude = point.longitude
        accuracy = 8f
        time = System.currentTimeMillis()
    }

    private companion object {
        /** Civic Center to the Ferry Building, interpolated. */
        val MOCK_ROUTE: List<LatLon> = run {
            val corners = listOf(
                LatLon(37.7793, -122.4193), LatLon(37.7816, -122.4153), LatLon(37.7840, -122.4090),
                LatLon(37.7868, -122.4048), LatLon(37.7895, -122.4010), LatLon(37.7936, -122.3958),
            )
            corners.zipWithNext().flatMap { (a, b) ->
                (0 until 6).map { step ->
                    val t = step / 6.0
                    LatLon(a.latitude + (b.latitude - a.latitude) * t, a.longitude + (b.longitude - a.longitude) * t)
                }
            } + corners.last()
        }
    }
}
