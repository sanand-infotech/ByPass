package com.urbroute.captain.ui.run

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.MissingDriverProfile
import com.urbroute.captain.data.Notifier
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripActualTime
import com.urbroute.captain.data.model.TripMileage
import com.urbroute.captain.data.model.TripSignatureTimestamp
import com.urbroute.captain.data.model.TripStatus
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

// Port of iOS Services/TripRunService.swift: completion plan, the writes made while running a trip,
// passenger notification texts and distance helpers.

/**
 * Which leg of a trip a completion signature closes, and the status that follows.
 *
 * A round trip closes one leg per signature: the outbound leg ends in `droppedOff` with
 * `appt_completed = true`, the return leg ends in `completed`. Anything else is a single leg that ends in `completed`.
 */
data class TripCompletionPlan(
    val isRoundTrip: Boolean,
    val isOneWayTrip: Boolean,
    /** Round trip, outbound leg: passenger delivered to the appointment, return still to come. */
    val isAppointmentPhase: Boolean,
    /** Round trip, return leg. */
    val isReturnPhase: Boolean,
    val completesPickupLeg: Boolean,
    val completesReturnLeg: Boolean,
    val nextStatus: TripStatus,
) {
    companion object {
        fun of(tripType: String?, apptCompleted: Boolean, tripWay: String?, tripNumber: String?): TripCompletionPlan {
            val way = (tripWay ?: "").trim().lowercase()
            val number = (tripNumber ?: "").trim().uppercase()
            // A discrete leg-B row (its own DB row for the return leg).
            if (way == "return" || number.endsWith("B")) {
                return TripCompletionPlan(
                    isRoundTrip = true, isOneWayTrip = false, isAppointmentPhase = false, isReturnPhase = true,
                    completesPickupLeg = false, completesReturnLeg = true, nextStatus = TripStatus.Completed,
                )
            }
            val isDiscreteLegA = number.endsWith("A")
            val round = (tripType ?: "").trim().lowercase() == "round" && !isDiscreteLegA
            val appointment = round && !apptCompleted
            val returnPhase = round && apptCompleted
            return TripCompletionPlan(
                isRoundTrip = round,
                isOneWayTrip = !round,
                isAppointmentPhase = appointment,
                isReturnPhase = returnPhase,
                completesPickupLeg = !round || appointment,
                completesReturnLeg = returnPhase,
                nextStatus = if (appointment) TripStatus.DroppedOff else TripStatus.Completed,
            )
        }

        fun of(trip: Trip) = of(trip.tripType, trip.apptCompleted, trip.tripWay, trip.tripNumber)
    }
}

/**
 * Fields written to `trips` when the trip moves forward. Null fields are left out of the update, so each
 * step only touches what the Flutter app touches at that step.
 */
data class TripPatch(
    val tripStatus: TripStatus,
    val apptCompleted: Boolean,
    val actualTime: TripActualTime,
    val mileage: TripMileage? = null,
    val pickupComment: String? = null,
    val returnPickupComment: String? = null,
    val dropOffComment: String? = null,
    val returnDropOffComment: String? = null,
    /** PNG bytes stored as an integer array, the format the Flutter app and the admin portal read. */
    val apptSign: ByteArray? = null,
    val returnSign: ByteArray? = null,
    val signatureTimestamp: TripSignatureTimestamp? = null,
) {
    fun toJson(): JsonObject = buildJsonObject {
        put("trip_status", tripStatus.raw)
        put("appt_completed", apptCompleted)
        put("actual_time", actualTime.toJson())
        mileage?.let { put("mileage", it.toJson()) }
        pickupComment?.let { put("pickup_comment", it) }
        returnPickupComment?.let { put("return_pickup_comment", it) }
        dropOffComment?.let { put("drop_off_comment", it) }
        returnDropOffComment?.let { put("return_drop_off_comment", it) }
        apptSign?.let { put("appt_sign", it.asIntArrayJson()) }
        returnSign?.let { put("return_sign", it.asIntArrayJson()) }
        signatureTimestamp?.let { put("signature_timestamp", it.toJson()) }
    }

    private fun ByteArray.asIntArrayJson() = JsonArray(map { JsonPrimitive(it.toInt() and 0xFF) })

    override fun equals(other: Any?): Boolean = this === other
    override fun hashCode(): Int = System.identityHashCode(this)
}

/** One GPS breadcrumb from `trip_routes`. */
data class RoutePoint(val latitude: Double, val longitude: Double, val recordedAt: Instant? = null)

/** Backend calls made while running a trip. Same tables, columns and edge function as the Flutter app. */
interface TripRunBackend {
    suspend fun update(tripId: Long, patch: TripPatch)
    suspend fun addRoutePoint(tripId: Long, latitude: Double, longitude: Double)
    suspend fun routePoints(tripId: Long): List<RoutePoint>
    suspend fun setDriverEvents(last: String?, next: String?)
    suspend fun uploadSignature(path: String, png: ByteArray)
    suspend fun saveFeedback(tripId: Long, rating: Double, text: String)
    /** Push notification to the passenger (fire and forget, like the Flutter app). */
    suspend fun notifyPassenger(userId: Long, title: String, message: String, tripId: Long)
    /** Passenger did not show up: the portal cancels the trip. True when the return leg was cancelled too. */
    suspend fun markNoShow(tripId: Long, note: String?): Boolean

    companion object {
        /** Backend for running trips as this driver. Design mode gets an in-memory version. */
        fun forUser(user: DbUser): TripRunBackend {
            if (DebugFlags.mockData) return MockTripRunBackend()
            val driverId = user.driverId ?: throw MissingDriverProfile()
            return LiveTripRunBackend(driverId, user.orgId)
        }
    }
}

class LiveTripRunBackend(private val driverId: Long, private val orgId: Long?) : TripRunBackend {
    override suspend fun update(tripId: Long, patch: TripPatch) {
        PortalApiFunctions.updateTripRun(tripId, patch)
    }

    override suspend fun addRoutePoint(tripId: Long, latitude: Double, longitude: Double) {
        PortalApiFunctions.addTrackPoint(tripId, latitude, longitude)
    }

    override suspend fun routePoints(tripId: Long): List<RoutePoint> =
        PortalApiFunctions.getTrackPoints(tripId)

    override suspend fun setDriverEvents(last: String?, next: String?) {
        PortalApiFunctions.setDriverEvents(driverId, last, next)
    }

    override suspend fun uploadSignature(path: String, png: ByteArray) {
        PortalApiFunctions.uploadSignature(path, png)
    }

    override suspend fun saveFeedback(tripId: Long, rating: Double, text: String) {
        PortalApiFunctions.saveTripFeedback(tripId, rating, text)
    }

    override suspend fun notifyPassenger(userId: Long, title: String, message: String, tripId: Long) {
        val org = orgId ?: return
        Notifier.send(userId, title, message, tripId, org)
    }

    override suspend fun markNoShow(tripId: Long, note: String?): Boolean =
        PortalApiFunctions.markNoShow(tripId, note)
}

/** In-memory backend for design runs (`mockData`): the flow works end to end, nothing is sent. */
class MockTripRunBackend : TripRunBackend {
    private val lock = Mutex()
    private val points = mutableMapOf<Long, MutableList<RoutePoint>>()

    override suspend fun update(tripId: Long, patch: TripPatch) {
        delay(300)
        // Keep the new status for the rest of the design run, so lists and detail screens follow the trip.
        com.urbroute.captain.data.mock.MockData.recordStatus(tripId, patch.tripStatus, patch.apptCompleted, patch.actualTime)
    }

    override suspend fun addRoutePoint(tripId: Long, latitude: Double, longitude: Double) {
        lock.withLock { points.getOrPut(tripId) { mutableListOf() } += RoutePoint(latitude, longitude, Instant.now()) }
    }

    override suspend fun routePoints(tripId: Long): List<RoutePoint> {
        val recorded = lock.withLock { points[tripId]?.toList() }
        if (recorded != null && recorded.size > 1) return recorded
        // A short sample drive so the summary shows a distance.
        val now = Instant.now()
        return listOf(
            RoutePoint(37.7793, -122.4193, now.minusSeconds(600)),
            RoutePoint(37.7840, -122.4090, now.minusSeconds(300)),
            RoutePoint(37.7895, -122.4010, now),
        )
    }

    override suspend fun setDriverEvents(last: String?, next: String?) {}
    override suspend fun uploadSignature(path: String, png: ByteArray) {}
    override suspend fun saveFeedback(tripId: Long, rating: Double, text: String) = delay(300)
    override suspend fun notifyPassenger(userId: Long, title: String, message: String, tripId: Long) {}
    override suspend fun markNoShow(tripId: Long, note: String?): Boolean {
        delay(300)
        com.urbroute.captain.data.mock.MockData.recordNoShow(tripId)
        // The portal's default rule cancels the return leg with the outbound one.
        return true
    }
}

/** Notification text per status, copied from `TripEventTitles` / `TripEventMsg` in the Flutter app. */
object TripNotification {
    fun content(status: TripStatus): Pair<String, String>? = when (status) {
        TripStatus.Started -> "Driver En Route" to "Your driver is on the way to pick you up. Please be prepared to meet the driver at the designated location."
        TripStatus.PickedUp -> "Onboarded" to "You have been picked up by the driver. Please ensure you have all your belongings and enjoy your ride."
        TripStatus.Dropping -> "On the Way to Destination" to "You are now on the way to your destination. Sit back and relax while we take you there."
        TripStatus.DroppedOff -> "Arrived at Destination" to "You have reached your destination. Please make sure to take all your belongings with you before leaving the vehicle."
        TripStatus.Completed -> "Trip Completed" to "Your trip has been successfully completed. We hope you had a pleasant journey."
        else -> null
    }
}

object RouteDistance {
    /** Kilometres to statute miles, the factor the Flutter route preview uses. */
    const val MILES_PER_KILOMETRE = 0.621371192237334

    /** Sum of great-circle distances along the GPS breadcrumbs, in miles. */
    fun miles(points: List<RoutePoint>): Double {
        if (points.size < 2) return 0.0
        var kilometres = 0.0
        for (i in 1 until points.size) kilometres += haversineKilometres(points[i - 1], points[i])
        return kilometres * MILES_PER_KILOMETRE
    }

    /**
     * Estimated road distance between two points, in miles, used only when too few GPS points were
     * recorded. iOS asks Apple Maps for a driving route; Android has no keyless routing service, so this
     * is the straight-line distance scaled by a typical urban detour factor.
     */
    fun estimatedRoadMiles(start: RoutePoint, end: RoutePoint): Double? {
        val straight = haversineKilometres(start, end) * MILES_PER_KILOMETRE
        return if (straight > 0) straight * ROAD_DETOUR_FACTOR else null
    }

    private const val ROAD_DETOUR_FACTOR = 1.3

    private fun haversineKilometres(a: RoutePoint, b: RoutePoint): Double {
        val earthRadius = 6371.0088
        val dLat = Math.toRadians(b.latitude - a.latitude)
        val dLon = Math.toRadians(b.longitude - a.longitude)
        val lat1 = Math.toRadians(a.latitude)
        val lat2 = Math.toRadians(b.latitude)
        val h = sin(dLat / 2) * sin(dLat / 2) + cos(lat1) * cos(lat2) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * earthRadius * asin(min(1.0, sqrt(h)))
    }
}

/** ISO-8601 in UTC with milliseconds, as iOS `ISO8601DateFormatter` with fractional seconds writes it. */
internal fun runTimestamp(instant: Instant = Instant.now()): String =
    DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSXXX").withZone(ZoneOffset.UTC).format(instant)
