package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.urbroute.captain.data.TripRepository
import com.urbroute.captain.data.model.LatLon
import com.urbroute.captain.data.model.RoundTripLegs
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.location.Geo
import kotlinx.coroutines.launch
import java.time.Instant

/** Shared trip state for the Home map, the Trips list and the trip screens. Port of iOS TripsViewModel. */
class TripsViewModel(private val repository: TripRepository) : ViewModel() {
    sealed interface State {
        data object Loading : State
        data class Loaded(val trips: List<Trip>) : State
        data class Failed(val message: String) : State
    }

    var state by mutableStateOf<State>(State.Loading)
        private set
    var lastUpdated by mutableStateOf<Instant?>(null)
        private set
    /** Pickup coordinates by trip id, for map pins. */
    var coordinates by mutableStateOf<Map<Long, LatLon>>(emptyMap())
        private set
    var isRefreshing by mutableStateOf(false)
        private set

    val trips: List<Trip> get() = (state as? State.Loaded)?.trips ?: emptyList()
    /** Trips still to do, in driver order. A round trip waiting for its return leg stays here. */
    val upcoming: List<Trip> get() = trips.filter { it.tripStatus?.isFinal != true && !RoundTripLegs.waitsForOutbound(it, trips) }
    /** Trips finished today. */
    val done: List<Trip> get() = trips.filter { it.tripStatus?.isFinal == true }
    val next: Trip? get() = upcoming.firstOrNull()

    /** Trips by id, rebuilt only when the list changes, so screens look a trip up without scanning the list. */
    private var indexSource: List<Trip>? = null
    private var index: Map<Long, Trip> = emptyMap()

    fun trip(id: Long): Trip? {
        val list = trips
        if (list !== indexSource) {
            index = list.associateBy { it.id }
            indexSource = list
        }
        return index[id] ?: known[id]
    }

    /** Finished trips from Trip history and Earnings, so their trip and earnings screens can find them by id. */
    private var known by mutableStateOf<Map<Long, Trip>>(emptyMap())

    /** Remembers trips loaded outside today's list (history, earnings). Today's list still wins for the same id. */
    fun remember(trips: List<Trip>) {
        if (trips.isEmpty()) return
        known = known + trips.associateBy { it.id }
    }

    /**
     * Applies a trip changed on this device (started, picked up, dropped off, completed) to today's list
     * immediately so it moves between Upcoming and Completed without waiting for the next reload.
     * Also updates [known] so history/earnings screens find the latest copy.
     * Safe to call even before the first [load] completes — in that case the patch is stored in [known]
     * and will be overwritten by the full list once loading finishes.
     */
    fun update(trip: Trip) {
        // Always keep known up to date so TripRunScreen can always find it.
        known = known + (trip.id to trip)
        val loaded = state as? State.Loaded ?: return
        if (loaded.trips.none { it.id == trip.id }) return
        state = State.Loaded(loaded.trips.map { if (it.id == trip.id) trip else it })
    }

    fun latest(trip: Trip): Trip = trip(trip.id) ?: trip

    /** Launch a background reload without requiring the caller to be in a coroutine context. */
    fun loadAsync() {
        viewModelScope.launch { load() }
    }

    suspend fun load() {
        if (state !is State.Loaded) state = State.Loading
        isRefreshing = true
        try {
            val loaded = RoundTripLegs.withLinkedAddresses(repository.load())
            state = State.Loaded(loaded)
            lastUpdated = Instant.now()
            resolveCoordinates(loaded)
        } catch (e: Exception) {
            if (com.urbroute.captain.CaptainApp.instance.auth.handleAuthFailure(e)) return
            state = State.Failed("We could not load today's trips. Pull down to try again.")
        } finally {
            isRefreshing = false
        }
    }

    private suspend fun resolveCoordinates(trips: List<Trip>) {
        val resolved = mutableMapOf<Long, LatLon>()
        for (trip in trips) {
            val stored = Trip.coordinate(trip.pickupLatLong)
            if (stored != null) { resolved[trip.id] = stored; continue }
            val address = trip.pickUpAddress?.singleLine?.takeIf { it.isNotBlank() } ?: continue
            Geo.coordinate(address)?.let { resolved[trip.id] = it }
        }
        coordinates = resolved
    }
}
