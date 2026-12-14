package com.urbroute.captain.ui.components

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import com.urbroute.captain.location.Geo

/**
 * Returns a function that asks for location permission (fine + coarse) if needed, then calls back with
 * whether it is granted. Calls back immediately when already granted.
 */
@Composable
fun rememberLocationPermission(): (onResult: (Boolean) -> Unit) -> Unit {
    val pending = remember { arrayOfNulls<(Boolean) -> Unit>(1) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val granted = result.values.any { it }
        pending[0]?.invoke(granted)
        pending[0] = null
    }
    val current = rememberUpdatedState(launcher)
    return remember {
        { onResult ->
            if (Geo.hasPermission()) onResult(true)
            else {
                pending[0] = onResult
                current.value.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
            }
        }
    }
}

/** Asks for notification permission on Android 13+ (needed for the trip tracking notification). */
@Composable
fun rememberNotificationPermission(): () -> Unit {
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    return remember {
        {
            if (Build.VERSION.SDK_INT >= 33) launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
}
