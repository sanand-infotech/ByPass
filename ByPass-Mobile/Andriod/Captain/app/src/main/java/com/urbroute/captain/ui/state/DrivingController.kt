package com.urbroute.captain.ui.state

import android.annotation.SuppressLint
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.data.DriverStatusService
import com.urbroute.captain.location.Geo
import kotlinx.coroutines.launch

/**
 * Driving / On break and location reporting, like Flutter and iOS: report every 10 s or 5 m while driving;
 * going on break stops reporting and sets `on_break`.
 *
 * Now a [ViewModel] so its [viewModelScope] survives configuration changes — in-flight backend calls
 * (setOnBreak, location reports) are no longer cancelled on rotation.
 */
class DrivingController(private val service: DriverStatusService?) : ViewModel() {
    enum class Mode { OnBreak, Driving }

    var mode by mutableStateOf(Mode.OnBreak)
        private set
    var message by mutableStateOf<String?>(null)
        private set

    private val client by lazy { LocationServices.getFusedLocationProviderClient(CaptainApp.instance) }
    private var lastReport = 0L

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val location = result.lastLocation ?: return
            report(location.latitude, location.longitude, location.speed.toDouble().coerceAtLeast(0.0))
        }
    }

    @SuppressLint("MissingPermission")
    fun startDriving() {
        if (service == null) {
            mode = Mode.Driving
            return
        }
        if (!Geo.hasPermission()) {
            message = "Location is off for Urban Captain. Turn it on so your office can see your route."
            return
        }
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10_000)
            .setMinUpdateDistanceMeters(5f)
            .build()
        client.requestLocationUpdates(request, callback, Looper.getMainLooper())
        // Set mode optimistically so the UI reflects the intent immediately.
        mode = Mode.Driving
        message = null
        viewModelScope.launch {
            runCatching { service.setOnBreak(false) }
                .onFailure {
                    // Roll back: the backend didn't accept the state change.
                    mode = Mode.OnBreak
                    runCatching { client.removeLocationUpdates(callback) }
                    message = "Could not start sharing your location. Check your connection and try again."
                }
        }
    }

    /**
     * Stops reporting and tells the backend `on_break`. Mode is set optimistically; if the backend
     * call fails it is retried silently on the next sync — going offline is safer than staying stuck online.
     */
    fun goOnBreak() {
        runCatching { client.removeLocationUpdates(callback) }
        mode = Mode.OnBreak
        message = null
        val service = service ?: return
        viewModelScope.launch {
            runCatching { service.setOnBreak(true) }
                .onFailure { message = "Could not update your break status. Check your connection." }
        }
    }

    /** Syncs the backend to on-break at startup if the driver is showing offline (e.g. the app was force-closed while driving). */
    fun syncOffline() {
        if (mode != Mode.OnBreak) return
        val service = service ?: return
        viewModelScope.launch { runCatching { service.setOnBreak(true) } }
    }

    fun clearMessage() { message = null }

    private fun report(latitude: Double, longitude: Double, speed: Double) {
        val service = service ?: return
        if (mode != Mode.Driving) return
        val now = System.currentTimeMillis()
        if (now - lastReport < 10_000) return
        lastReport = now
        viewModelScope.launch {
            runCatching { service.report(latitude, longitude, speed, onBreak = false) }
                .onSuccess { if (message != null) message = null }
                .onFailure { message = "Location update failed. Retrying with the next fix." }
        }
    }

    fun stop() {
        runCatching { client.removeLocationUpdates(callback) }
    }

    override fun onCleared() {
        stop()
        super.onCleared()
    }
}
