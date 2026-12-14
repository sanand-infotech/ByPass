package com.urbroute.captain.push

import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.urbroute.captain.BuildConfig
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiFunctions
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * FCM token in `users.fcmToken`, the column the `trips_notifications` edge function reads. Same as the Flutter
 * `setFcmToken`: saved after sign-in and on refresh, set to "" on sign-out.
 */
object PushTokens {
    private const val TAG = "UrbanCaptainPush"

    /** False when the build has no google-services.json, so push is off. */
    val isAvailable: Boolean
        get() = runCatching { FirebaseApp.getApps(CaptainApp.instance).isNotEmpty() }.getOrDefault(false)

    /** Saves this device's token for the signed-in driver. Called once the main screen opens. */
    suspend fun register(userId: Long) {
        if (DebugFlags.mockData) return
        if (!isAvailable) {
            log("Firebase not configured (no google-services.json); push registration skipped.")
            return
        }
        val token = fetchToken() ?: return
        save(userId, token)
    }

    /** Called from [CaptainMessagingService.onNewToken]. Saved only while a driver is signed in. */
    suspend fun refreshed(token: String) {
        val userId = CaptainApp.instance.auth.currentUser?.id ?: return
        if (DebugFlags.mockData) return
        save(userId, token)
    }

    /** Sign-out: the driver must stop getting this device's pushes. Runs before the session ends (RLS). */
    suspend fun clear(userId: Long) {
        if (DebugFlags.mockData) return
        save(userId, "")
    }

    private suspend fun save(userId: Long, token: String) {
        runCatching {
            PortalApiFunctions.updateFcmToken(token)
        }.onFailure { if (BuildConfig.DEBUG) Log.w(TAG, "saving the push token failed", it) }
            .onSuccess { log(if (token.isEmpty()) "push token cleared" else "push token saved") }
    }

    private suspend fun fetchToken(): String? = suspendCancellableCoroutine { cont ->
        runCatching {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (!task.isSuccessful) log("FCM token unavailable: ${task.exception?.message}")
                cont.resume(if (task.isSuccessful) task.result else null)
            }
        }.onFailure { cont.resume(null) }
    }

    private fun log(message: String) {
        if (BuildConfig.DEBUG) Log.d(TAG, message)
    }
}
