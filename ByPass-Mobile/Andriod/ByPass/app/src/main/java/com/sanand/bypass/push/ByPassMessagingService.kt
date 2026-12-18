package com.sanand.bypass.push

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.sanand.bypass.MainActivity
import com.sanand.bypass.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * FCM entry point. Port of the Flutter `onMessage` / `onTokenRefresh` handling:
 * - a new token is saved to `users.fcmToken`;
 * - a push that arrives while the app is open is shown as a heads-up notification (the system does not show
 *   it in that case) and the trip lists reload.
 * Pushes that arrive in the background are shown by the system on [CHANNEL_ID]; tapping one opens
 * [MainActivity] with the data keys (tripId) as extras.
 */
class ByPassMessagingService : FirebaseMessagingService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        scope.launch { PushTokens.refreshed(token) }
        scope.launch { MobilityPush.refreshed(token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val title = message.notification?.title ?: message.data["title"]
        val body = message.notification?.body ?: message.data["body"] ?: message.data["message"]
        val mobility = MobilityPushEvent.from(message.data)
        if (mobility != null) {
            MobilityPush.received(mobility)
            if (title != null || body != null) show(this, title, body, message.data, MobilityPush.channelFor(mobility))
            return
        }
        PushTarget.from(message.data, title)?.let(PushRouter::received)
        if (title != null || body != null) show(this, title, body, message.data)
    }

    companion object {
        const val CHANNEL_ID = "trip_updates"

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager.getNotificationChannel(CHANNEL_ID) != null) return
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Trip updates", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "New, changed, cancelled and open trips from dispatch."
                },
            )
        }

        fun show(context: Context, title: String?, body: String?, data: Map<String, String>, channel: String = CHANNEL_ID) {
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return
            ensureChannel(context)
            MobilityPush.ensureChannels(context)
            val id = (System.currentTimeMillis() / 1000).toInt()
            val intent = Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .apply {
                    data.forEach { (key, value) -> putExtra(key, value) }
                    if (title != null) putExtra(PushTarget.EXTRA_TITLE, title)
                }
            val open = PendingIntent.getActivity(
                context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_stat_trip)
                .setColor(ContextCompat.getColor(context, R.color.brand_yellow))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            runCatching { NotificationManagerCompat.from(context).notify(id, notification) }
        }
    }
}
