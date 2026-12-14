package com.urbroute.captain.location

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.mock.MockData
import com.urbroute.captain.data.model.LatLon
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale
import kotlin.coroutines.resume

/** Address lookups (Android Geocoder) and one-off GPS fixes (fused location). Port of iOS Geocoder / OneShotLocation. */
object Geo {
    private val context: Context get() = CaptainApp.instance

    /** Address to map coordinate. Falls back to Portal `/api/v1/maps/geocode` if Android Geocoder fails. */
    suspend fun coordinate(address: String): LatLon? {
        if (DebugFlags.mockData) return MockData.geocode(address)
        val local = if (Geocoder.isPresent()) {
            withContext(Dispatchers.IO) {
                runCatching {
                    @Suppress("DEPRECATION")
                    Geocoder(context, Locale.US).getFromLocationName(address, 1)?.firstOrNull()
                        ?.let { LatLon(it.latitude, it.longitude) }
                }.getOrNull()
            }
        } else null
        return local ?: runCatching { PortalApiFunctions.geocode(address) }.getOrNull()
    }

    /** A short street address for a position, falling back to Portal `/api/v1/maps/reverse-geocode`. */
    suspend fun address(point: LatLon): String? {
        if (DebugFlags.mockData) return "1450 Market St, San Francisco, CA"
        val local = if (Geocoder.isPresent()) {
            withContext(Dispatchers.IO) {
                runCatching {
                    @Suppress("DEPRECATION")
                    val place = Geocoder(context, Locale.US).getFromLocation(point.latitude, point.longitude, 1)?.firstOrNull()
                        ?: return@runCatching null
                    val street = listOfNotNull(place.subThoroughfare, place.thoroughfare).joinToString(" ")
                    listOfNotNull(street.ifEmpty { place.featureName }, place.locality, place.adminArea)
                        .filter { it.isNotBlank() }
                        .takeIf { it.isNotEmpty() }
                        ?.joinToString(", ")
                }.getOrNull()
            }
        } else null
        return local ?: runCatching { PortalApiFunctions.reverseGeocode(point.latitude, point.longitude) }.getOrNull()
    }

    fun hasPermission(context: Context = this.context): Boolean =
        ContextCompat.checkSelfPermission(context, android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    sealed interface Fix {
        data class Success(val location: Location) : Fix
        data object Denied : Fix
        data object Unavailable : Fix
    }

    /**
     * One accurate position, then stops. The caller asks for permission first
     * (see `rememberLocationPermission`). Waits up to [timeoutMs].
     */
    @SuppressLint("MissingPermission")
    suspend fun fix(timeoutMs: Long = 12_000): Fix {
        if (DebugFlags.mockData) {
            return Fix.Success(Location("mock").apply { latitude = 37.7793; longitude = -122.4193; accuracy = 8f })
        }
        if (!hasPermission()) return Fix.Denied
        val client = LocationServices.getFusedLocationProviderClient(context)
        val cancel = CancellationTokenSource()
        val current = withTimeoutOrNull(timeoutMs) {
            suspendCancellableCoroutine<Location?> { cont ->
                client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cancel.token)
                    .addOnSuccessListener { cont.resume(it) }
                    .addOnFailureListener { cont.resume(null) }
                cont.invokeOnCancellation { cancel.cancel() }
            }
        }
        if (current != null) return Fix.Success(current)
        val last = suspendCancellableCoroutine<Location?> { cont ->
            client.lastLocation.addOnSuccessListener { cont.resume(it) }.addOnFailureListener { cont.resume(null) }
        }
        return if (last != null && System.currentTimeMillis() - last.time < 120_000) Fix.Success(last) else Fix.Unavailable
    }
}
