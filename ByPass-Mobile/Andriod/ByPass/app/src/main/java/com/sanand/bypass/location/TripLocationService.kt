package com.sanand.bypass.location

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.sanand.bypass.MainActivity
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Foreground service that keeps receiving fused GPS fixes while a trip leg is under way, also when the
 * driver has a navigation app in front (Android counterpart of iOS background location updates).
 *
 * It only produces locations: [TripRouteRecorder] collects [locations], throttles them and stores the
 * breadcrumbs in `trip_routes`. Start and stop it with [start] / [stop]; the caller asks for location
 * permission first.
 */
class TripLocationService : Service() {
    private var client: FusedLocationProviderClient? = null
    private var title = "Trip in progress"
    private var text = "Your route is recorded for mileage."

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            for (location in result.locations) {
                _latest.value = location
                _locations.tryEmit(location)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopUpdates()
            stopSelf()
            return START_NOT_STICKY
        }
        if (!Geo.hasPermission(this)) {
            // Starting a location foreground service without permission throws on Android 14.
            stopSelf()
            return START_NOT_STICKY
        }
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        intent?.getStringExtra(EXTRA_TITLE)?.let { title = it }
        intent?.getStringExtra(EXTRA_TEXT)?.let { text = it }
        runCatching { ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), type) }
            .onFailure { stopSelf(); return START_NOT_STICKY }
        startUpdates()
        return START_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun startUpdates() {
        if (client != null) return
        val fused = LocationServices.getFusedLocationProviderClient(this)
        client = fused
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 3_000L)
            .setMinUpdateIntervalMillis(1_000L)
            .setMinUpdateDistanceMeters(10f)
            .setWaitForAccurateLocation(false)
            .build()
        runCatching { fused.requestLocationUpdates(request, callback, Looper.getMainLooper()) }
        _isRunning.value = true
    }

    private fun stopUpdates() {
        client?.removeLocationUpdates(callback)
        client = null
        _isRunning.value = false
    }

    override fun onDestroy() {
        stopUpdates()
        super.onDestroy()
    }

    private fun notification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Trip tracking", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Shown while your route is recorded for mileage."
                    setShowBadge(false)
                },
            )
        }
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(open)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "trip_tracking"
        private const val NOTIFICATION_ID = 4107
        private const val ACTION_STOP = "com.sanand.bypass.location.STOP_TRIP_TRACKING"
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_TEXT = "text"

        private val _locations = MutableSharedFlow<Location>(extraBufferCapacity = 64)
        /** Every fix received while the service runs. */
        val locations: SharedFlow<Location> = _locations.asSharedFlow()

        private val _latest = MutableStateFlow<Location?>(null)
        /** Newest fix, also after the service stopped. */
        val latest: StateFlow<Location?> = _latest.asStateFlow()

        private val _isRunning = MutableStateFlow(false)
        val isRunning: StateFlow<Boolean> = _isRunning.asStateFlow()

        /** Starts recording. Call from the foreground, after location permission was granted. */
        fun start(context: Context, title: String? = null, text: String? = null): Boolean {
            if (!Geo.hasPermission(context)) return false
            val intent = Intent(context, TripLocationService::class.java)
            title?.let { intent.putExtra(EXTRA_TITLE, it) }
            text?.let { intent.putExtra(EXTRA_TEXT, it) }
            return runCatching { ContextCompat.startForegroundService(context, intent) }.isSuccess
        }

        fun stop(context: Context) {
            runCatching { context.stopService(Intent(context, TripLocationService::class.java)) }
            _isRunning.value = false
        }
    }
}
