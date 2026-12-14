package com.urbroute.captain.data

import com.urbroute.captain.BuildConfig
import com.urbroute.captain.core.AppConfig
import com.urbroute.captain.data.api.PortalApiFunctions
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.net.HttpURLConnection
import java.net.URL

/**
 * Dispatches trip notifications. When `backend.url` is configured, posts to the backend
 * `/api/v1/notifications` with the user's Supabase session; otherwise goes through the
 * Portal REST API (`/api/v1/notifications/trip`). Failures never block the action.
 */
object Notifier {
    suspend fun send(
        userId: Long,
        title: String,
        message: String,
        tripId: Long,
        orgId: Long,
        userType: String? = null,
    ) {
        try {
            val backendUrl = AppConfig.backendApiUrl
            if (backendUrl != null) {
                sendViaBackend(userId, title, message, tripId, orgId, userType)
            } else {
                PortalApiFunctions.sendTripNotification(
                    userId = userId,
                    title = title,
                    message = message,
                    tripId = tripId,
                    userType = userType ?: "passenger",
                )
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (BuildConfig.DEBUG) {
                android.util.Log.w("UrbanCaptain", "Notification API request failed", error)
            }
        }
    }

    private suspend fun sendViaBackend(
        userId: Long,
        title: String,
        message: String,
        tripId: Long,
        orgId: Long,
        userType: String?,
    ) = withContext(Dispatchers.IO) {
        val authToken = SupabaseProvider.client.auth.currentSessionOrNull()?.accessToken
            ?: throw IllegalStateException("No authenticated Supabase session for backend request")
        val body = buildJsonObject {
            put("userId", userId)
            put("title", title)
            put("message", message)
            put("tripId", tripId)
            if (userType != null) put("userType", userType)
            put("orgId", orgId)
        }.toString()
        val connection = URL(AppConfig.notificationsUrl).openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 15_000
        connection.readTimeout = 15_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.setRequestProperty("Authorization", "Bearer $authToken")
        connection.outputStream.use { it.write(body.toByteArray()) }
        val status = connection.responseCode
        if (status !in 200..299 && BuildConfig.DEBUG) {
            android.util.Log.w("UrbanCaptain", "Notification API returned HTTP $status")
        }
        connection.disconnect()
    }
}
