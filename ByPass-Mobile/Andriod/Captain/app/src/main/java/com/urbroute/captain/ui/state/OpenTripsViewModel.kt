package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.urbroute.captain.data.OpenTrip
import com.urbroute.captain.data.OpenTripError
import com.urbroute.captain.data.OpenTripsBackend
import com.urbroute.captain.data.model.Trip

/** Trips declined by drivers in this org, which any driver can accept. Also used to decline a trip. */
class OpenTripsViewModel(private val backend: OpenTripsBackend) {
    sealed interface State {
        data object Loading : State
        data object Loaded : State
        data class Failed(val message: String) : State
    }

    var state by mutableStateOf<State>(State.Loading)
        private set
    var items by mutableStateOf<List<OpenTrip>>(emptyList())
        private set
    var acceptingId by mutableStateOf<Long?>(null)
        private set

    val driverId: Long get() = backend.driverId

    suspend fun load() {
        if (state != State.Loaded) state = State.Loading
        try {
            items = backend.fetchOpen()
            state = State.Loaded
        } catch (e: Exception) {
            if (items.isEmpty()) state = State.Failed("We could not load open trips. Pull down to try again.")
        }
    }

    /** Takes the trip. Returns an error message to show, or null when it worked. */
    suspend fun accept(item: OpenTrip): String? {
        acceptingId = item.id
        return try {
            backend.accept(item)
            items = items.filterNot { it.id == item.id }
            null
        } catch (e: OpenTripError) {
            items = items.filterNot { it.id == item.id }
            e.message
        } catch (e: Exception) {
            "We could not accept this trip. Check your connection and try again."
        } finally {
            acceptingId = null
        }
    }

    /** Throws on failure; the caller shows the error. */
    suspend fun decline(trip: Trip, reason: String) {
        backend.decline(trip, reason)
        load()
    }
}
