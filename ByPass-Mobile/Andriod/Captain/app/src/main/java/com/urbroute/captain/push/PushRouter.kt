package com.urbroute.captain.push

import android.os.Bundle
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow

/**
 * What a push is about. The backend (`trips_notifications` edge function) sends
 * `notification { title, body }` and `data { tripId }`, with no type key, so the kind comes from the title
 * (`TripEventTitles` in the Flutter app). A `type` data key is honoured if the backend adds one later.
 */
data class PushTarget(val tripId: Long?, val openTrip: Boolean) {
    companion object {
        /** Titles that mean "a trip needs a new driver": these open the Open trips tab. */
        private val openTripTitles = setOf("trip available")

        fun from(data: Map<String, String?>, title: String? = data["title"]): PushTarget? {
            val tripId = (data["tripId"] ?: data["trip_id"])?.trim()?.toLongOrNull()?.takeIf { it > 0 }
            val type = data["type"]?.lowercase()
            val openTrip = type == "open_trip" || type == "trip_available" ||
                title?.trim()?.lowercase() in openTripTitles
            if (tripId == null && !openTrip) return null
            return PushTarget(tripId, openTrip)
        }

        /** Reads a tapped notification's intent extras (FCM puts the data keys there). */
        fun from(extras: Bundle?): PushTarget? {
            extras ?: return null
            val data = extras.keySet().associateWith { key -> extras.get(key)?.toString() }
            return from(data, data["title"] ?: data[EXTRA_TITLE])
        }

        const val EXTRA_TITLE = "push_title"
    }
}

/** Hands pushes from the messaging service and tapped notifications to the signed-in screens. */
object PushRouter {
    private val _pending = MutableStateFlow<PushTarget?>(null)
    /** The notification the driver tapped, until the main screen opens it. Survives sign-in after a cold start. */
    val pending: StateFlow<PushTarget?> = _pending

    private val _received = MutableSharedFlow<PushTarget>(extraBufferCapacity = 8)
    /** Trip pushes that arrived while the app was running: the trip lists reload. */
    val received: SharedFlow<PushTarget> = _received.asSharedFlow()

    fun opened(target: PushTarget) { _pending.value = target }

    fun consume(): PushTarget? = _pending.value.also { _pending.value = null }

    fun received(target: PushTarget) { _received.tryEmit(target) }
}
