package com.sanand.bypass.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.Log
import com.google.firebase.messaging.FirebaseMessaging
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.core.DebugFlags
import com.sanand.bypass.data.mobility.QuickApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * A pilot or passenger push (`mobility-push` edge function): `data { type: offer | request | message | payment, request_id }`;
 * chat messages also carry `thread_id`, and `ride_id` instead of `request_id` for a shared ride.
 */
data class MobilityPushEvent(val type: String, val requestId: Long?, val rideId: Long? = null, val threadId: Long? = null) {
    companion object {
        private val TYPES = setOf("offer", "request", "message", "payment")

        fun from(data: Map<String, String?>): MobilityPushEvent? {
            val type = data["type"]?.lowercase()?.takeIf { it in TYPES } ?: return null
            return MobilityPushEvent(type, data["request_id"]?.toLongOrNull(), data["ride_id"]?.toLongOrNull(), data["thread_id"]?.toLongOrNull())
        }

        fun from(extras: Bundle?): MobilityPushEvent? {
            extras ?: return null
            return from(extras.keySet().associateWith { extras.get(it)?.toString() })
        }
    }
}

/**
 * Push for the public roles. Tokens go to `mobility.push_tokens` through the portal (`/push-token`), separate
 * from the office driver's `users.fcmToken`. Saved when the pilot or passenger home opens, removed on sign-out.
 */
object MobilityPush {
    private const val TAG = "MobilityPush"
    /** The channels the server names in `android.notification.channel_id`. */
    const val OFFERS_CHANNEL = "mobility_offers"
    const val TRIPS_CHANNEL = "mobility_trips"
    private const val PREFS = "mobility_push"
    private const val KEY_TOKEN = "saved_token"

    private val _events = MutableSharedFlow<MobilityPushEvent>(extraBufferCapacity = 8)
    /** Pushes that arrived or were tapped while the app runs: the screens reload at once instead of waiting to poll. */
    val events: SharedFlow<MobilityPushEvent> = _events.asSharedFlow()

    fun received(event: MobilityPushEvent) {
        _events.tryEmit(event)
    }

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (manager.getNotificationChannel(OFFERS_CHANNEL) == null) {
            manager.createNotificationChannel(
                NotificationChannel(OFFERS_CHANNEL, "Ride requests", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "New ride and parcel requests while you're online."
                },
            )
        }
        if (manager.getNotificationChannel(TRIPS_CHANNEL) == null) {
            manager.createNotificationChannel(
                NotificationChannel(TRIPS_CHANNEL, "Your trips", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Your pilot is coming or has arrived, cancellations and messages."
                },
            )
        }
    }

    fun channelFor(event: MobilityPushEvent): String = if (event.type == "offer") OFFERS_CHANNEL else TRIPS_CHANNEL

    private val prefs get() = ByPassApp.instance.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Saves this device's token for the signed-in pilot or passenger. */
    suspend fun register() {
        if (DebugFlags.mockData || !PushTokens.isAvailable) return
        ensureChannels(ByPassApp.instance)
        val token = fetchToken() ?: return
        save(token)
    }

    /** From [ByPassMessagingService.onNewToken]: only while a pilot or passenger is signed in. */
    suspend fun refreshed(token: String) {
        if (DebugFlags.mockData || ByPassApp.instance.auth.mobility.value?.account == null) return
        save(token)
    }

    /** Sign-out: stop this device's pushes. Runs while the session still allows the call. */
    suspend fun clear() {
        val token = prefs.getString(KEY_TOKEN, null) ?: return
        runCatching { QuickApi.removePushToken(token) }
            .onFailure { if (BuildConfig.DEBUG) Log.w(TAG, "removing the push token failed", it) }
        prefs.edit().remove(KEY_TOKEN).apply()
    }

    private suspend fun save(token: String) {
        runCatching { QuickApi.savePushToken(token) }
            .onSuccess { prefs.edit().putString(KEY_TOKEN, token).apply() }
            .onFailure { if (BuildConfig.DEBUG) Log.w(TAG, "saving the push token failed", it) }
    }

    private suspend fun fetchToken(): String? = suspendCancellableCoroutine { cont ->
        runCatching {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                cont.resume(if (task.isSuccessful) task.result else null)
            }
        }.onFailure { cont.resume(null) }
    }
}
