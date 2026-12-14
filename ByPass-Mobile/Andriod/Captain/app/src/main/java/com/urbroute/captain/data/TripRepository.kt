package com.urbroute.captain.data

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.mock.MockData
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import java.time.LocalDate

class MissingDriverProfile : Exception("Your driver profile is incomplete. Contact your administrator.")

/**
 * Trip queries via Portal REST API (`/api/v1/trips`).
 */
class TripRepository(private val user: DbUser) {
    /** Today's trips (active and finished today) in driver order, then active trips on later days. */
    suspend fun load(): List<Trip> {
        if (DebugFlags.mockData) {
            if (DebugFlags.mockEmpty) { kotlinx.coroutines.delay(600); return emptyList() }
            val today = MockData.trips()
            if (DebugFlags.mockAllDone) return today.filter { it.tripStatus?.isFinal == true }
            val accepted = MockOpenTripsBackend.acceptedTrips()
            return today + accepted.filter { a -> today.none { it.id == a.id } }.map(MockData::applyOverrides)
        }
        val orgId = user.orgId ?: throw MissingDriverProfile()
        val driverId = user.driverId ?: throw MissingDriverProfile()
        val _unused = orgId
        return coroutineScope {
            val today = async { fetchToday(driverId) }
            val later = runCatching { fetchLater(driverId) }.getOrDefault(emptyList())
            val todays = today.await()
            val seen = todays.map { it.id }.toSet()
            todays + later.filter { it.id !in seen }
        }
    }

    /** Finished and cancelled trips, newest first (latest 200). */
    suspend fun history(): List<Trip> {
        if (DebugFlags.mockData) return MockData.historyTrips()
        user.orgId ?: throw MissingDriverProfile()
        val driverId = user.driverId ?: throw MissingDriverProfile()
        return PortalApiFunctions.getTrips(
            scope = "history",
            statuses = listOf(TripStatus.DroppedOff.raw, TripStatus.Completed.raw, TripStatus.Cancelled.raw),
            driverId = driverId,
            limit = 200,
        )
    }

    /**
     * Every finished or cancelled trip, for Earnings. Pages through the backend limit so all-time totals are
     * not limited to the latest history page.
     */
    suspend fun earningsHistory(): List<Trip> {
        if (DebugFlags.mockData) return MockData.historyTrips()
        user.orgId ?: throw MissingDriverProfile()
        val driverId = user.driverId ?: throw MissingDriverProfile()
        val pageSize = 500
        val all = mutableListOf<Trip>()
        var offset = 0
        while (true) {
            val page = PortalApiFunctions.getTrips(
                scope = "history",
                statuses = listOf(TripStatus.DroppedOff.raw, TripStatus.Completed.raw, TripStatus.Cancelled.raw),
                driverId = driverId,
                limit = pageSize,
                offset = offset,
            )
            all += page
            if (page.size != pageSize) return all
            offset += pageSize
        }
    }

    private suspend fun fetchToday(driverId: Long): List<Trip> {
        val from = LocalDate.now()
        val to = from.plusDays(1)
        return PortalApiFunctions.getTrips(
            scope = "today",
            from = BackendDate.dayString(from),
            to = BackendDate.dayString(to),
            statuses = TripStatus.shownForToday.map { it.raw },
            driverId = driverId,
            limit = 200,
        )
    }

    private suspend fun fetchLater(driverId: Long): List<Trip> {
        val tomorrow = BackendDate.dayString(LocalDate.now().plusDays(1))
        return PortalApiFunctions.getTrips(
            scope = "later",
            from = tomorrow,
            statuses = TripStatus.activeForToday.map { it.raw },
            driverId = driverId,
            limit = 100,
        )
    }
}
