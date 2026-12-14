package com.urbroute.captain.data

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.mock.MockData
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import java.time.Instant

/** A trip a driver declined, waiting for another driver. One row of `trips_cancelled_by_users` with its trip. */
data class OpenTrip(
    val id: Long,
    val createdAt: Instant?,
    val cancelledBy: Long?,
    val reason: String?,
    val tripId: Long,
    val trip: Trip?,
) {
    companion object {
        fun from(json: JsonObject) = OpenTrip(
            id = json.long("id") ?: 0,
            createdAt = BackendDate.parse(json.str("created_at")),
            cancelledBy = json.long("cancelled_by"),
            reason = json.str("reason"),
            tripId = json.long("trip_id") ?: 0,
            trip = json.obj("trips")?.let { runCatching { Trip.from(it) }.getOrNull() },
        )
    }
}

/** Reasons offered when declining, same list as cancel_ride_page.dart. */
enum class DeclineReason(val title: String) {
    VehicleBreakdown("Vehicle Breakdown"),
    DriverHealth("Driver Health Issue"),
    RoadBlocked("Road Blocked"),
    RiderIssue("Rider having an issue"),
    Other("Other"),
}

sealed class OpenTripError(message: String) : Exception(message) {
    class AlreadyTaken : OpenTripError("Another driver already accepted this trip.")
    /** The database did not let this driver take the trip (no rows changed). */
    class NotAllowed : OpenTripError("Your account is not allowed to take this trip yet. Ask dispatch to assign it to you.")
}

interface OpenTripsBackend {
    /** The signed-in driver's id, to mark trips they declined themselves. */
    val driverId: Long
    suspend fun fetchOpen(): List<OpenTrip>
    suspend fun decline(trip: Trip, reason: String)
    suspend fun accept(openTrip: OpenTrip)

    companion object {
        fun forUser(user: DbUser): OpenTripsBackend? {
            if (DebugFlags.mockData) return MockOpenTripsBackend
            val driverId = user.driverId ?: return null
            // Open trips belong to an organisation: without one there is nothing to show.
            if (user.orgId == null) return null
            return LiveOpenTripsBackend(driverId)
        }
    }
}

/** Open trips backend routed through the Portal REST API (`/api/v1/declined-trips`, `/api/v1/trips/:id/claim`, `/api/v1/trips/:id/cancel`). */
class LiveOpenTripsBackend(override val driverId: Long) : OpenTripsBackend {
    override suspend fun fetchOpen(): List<OpenTrip> = PortalApiFunctions.getOpenTrips()

    /**
     * Releases the trip to the open pool. The portal notifies the passenger, dispatch and the other drivers
     * itself (/trips/:id/cancel), and refuses those alerts from the app, so nothing is sent from here.
     */
    override suspend fun decline(trip: Trip, reason: String) {
        PortalApiFunctions.declineTrip(trip.id, reason, releaseToPool = true)
    }

    /**
     * Claims the open trip via `/api/v1/trips/:id/claim`. The portal notifies the passenger and dispatch
     * itself; sending them from the app as well gave the passenger the same notice twice.
     */
    override suspend fun accept(openTrip: OpenTrip) {
        try {
            PortalApiFunctions.claimTrip(openTrip.tripId)
        } catch (e: PortalApiException) {
            when {
                e.statusCode == 409 || e.code == "already_assigned" -> throw OpenTripError.AlreadyTaken()
                e.statusCode == 403 -> throw OpenTripError.NotAllowed()
                else -> throw e
            }
        }
    }
}

/** In-memory open trips for design mode (`mockData`). */
object MockOpenTripsBackend : OpenTripsBackend {
    override val driverId: Long = 7
    private val lock = Mutex()
    private var rows: MutableList<OpenTrip>? = null
    private val accepted = mutableListOf<Trip>()

    private fun seed() = MockData.openTripSamples().mapIndexed { index, trip ->
        OpenTrip(id = 900L + index, createdAt = Instant.now().minusSeconds(1800L * (index + 1)),
            cancelledBy = 12, reason = if (index == 0) "Vehicle Breakdown" else "Driver Health Issue", tripId = trip.id, trip = trip)
    }.toMutableList()

    suspend fun acceptedTrips(): List<Trip> = lock.withLock { accepted.toList() }

    override suspend fun fetchOpen(): List<OpenTrip> {
        delay(400)
        return lock.withLock { (rows ?: seed().also { rows = it }).toList() }
    }

    override suspend fun decline(trip: Trip, reason: String) {
        delay(400)
        lock.withLock {
            val current = rows ?: seed().also { rows = it }
            current.add(0, OpenTrip(1000L + current.size, Instant.now(), driverId, reason, trip.id, trip))
        }
    }

    override suspend fun accept(openTrip: OpenTrip) {
        delay(400)
        lock.withLock {
            val current = rows ?: seed().also { rows = it }
            if (current.none { it.id == openTrip.id }) throw OpenTripError.AlreadyTaken()
            current.removeAll { it.id == openTrip.id }
            openTrip.trip?.let { accepted.add(it.copy(tripStatus = TripStatus.Pending)) }
        }
    }
}
