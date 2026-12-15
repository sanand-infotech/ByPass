package com.sanand.bypass.ui.run

import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.data.BackendDate
import com.sanand.bypass.data.model.Trip
import com.sanand.bypass.data.model.TripStatus
import com.sanand.bypass.location.Directions
import com.sanand.bypass.location.TripRouteRecorder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Runs one trip step by step, the way the Flutter `TripPage` does. Port of iOS `TripRunModel`:
 * 1. Head to pickup (status `started`, opens navigation, starts GPS breadcrumbs)
 * 2. Passenger picked up (status `pickedUp`, optional note)
 * 3. Head to drop-off (status `dropping`, opens navigation)
 * 4. Drop-off: passenger signs, the measured route is confirmed, and the leg is closed
 *    (`completed`, or `droppedOff` after the outbound leg of a round trip).
 * After a completed trip the driver can leave feedback.
 */
class TripRunModel(initial: Trip, private val backend: TripRunBackend) : ViewModel() {
    enum class Step(val number: Int) { ToPickup(1), Pickup(2), ToDropOff(3), DropOff(4) }

    enum class Outcome {
        /** Trip fully completed: show the feedback screen. */
        Completed,
        /** Outbound leg of a round trip closed: the return leg is next. */
        ReturnLegReady,
        /** The passenger did not show up and the trip was cancelled as a no-show. */
        NoShow,
    }

    /** How the distance of the closing leg was measured. */
    enum class DistanceSource {
        /** Recorded GPS path from pickup to the final drop-off position. */
        Gps,
        /** Too few GPS points: estimated road distance from the pickup to the final position. */
        RoadEstimate,
        /** Nothing to measure from. */
        Unavailable,
    }

    var trip by mutableStateOf(initial)
        private set
    var step by mutableStateOf(stepFor(initial))
        private set
    var isBusy by mutableStateOf(false)
        private set
    var errorMessage by mutableStateOf<String?>(null)
    var outcome by mutableStateOf<Outcome?>(null)
        private set
    /** Measured miles for the leg being closed, shown before the driver confirms. */
    var measuredMiles by mutableStateOf<Double?>(null)
        private set
    var measuredPoints by mutableIntStateOf(0)
        private set
    var distanceSource by mutableStateOf(DistanceSource.Unavailable)
        private set
    /** After a no-show: true when the portal also cancelled the return leg of a round trip. */
    var noShowReturnCancelled by mutableStateOf(false)
        private set
    /** True when the driver's position at drop-off was captured and saved to the route. */
    var finalPositionCaptured by mutableStateOf(false)
        private set

    val plan: TripCompletionPlan = TripCompletionPlan.of(initial)

    /** Side effects (driver events, passenger notification) outlive the screen, like iOS `Task.detached`. */
    private val sideEffects = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val recorder = TripRouteRecorder(viewModelScope) { lat, lon -> backend.addRoutePoint(initial.id, lat, lon) }

    /** True while the trip is under way and its route should be recorded. */
    val isUnderWay: Boolean
        get() = trip.tripStatus == TripStatus.Started || trip.tripStatus == TripStatus.PickedUp || trip.tripStatus == TripStatus.Dropping

    val isRecording get() = recorder.isRecording

    /** Where the driver is now (lat, lon), for an emergency report. Null when there is no fix within ~5 s. */
    suspend fun currentLocation(): Pair<Double, Double>? =
        recorder.currentFix(5_000)?.let { it.latitude to it.longitude }

    /** The passenger is in the vehicle: picked up and not yet dropped off. */
    val passengerOnBoard: Boolean get() = step == Step.ToDropOff || step == Step.DropOff

    // Recording of a trip already under way is resumed by the screen once it has opened
    // (see TripRunScreen), so starting the location service does not stall the open animation.

    /** Starts recording again after location permission was granted on a resumed trip. */
    fun resumeRecording() {
        if (isUnderWay && outcome == null) recorder.start()
    }

    // Addresses

    /** The return leg of a single-row round trip runs in reverse: from the appointment back home. */
    private val reversesAddresses: Boolean
        get() = plan.isReturnPhase && trip.apptCompleted && !(trip.tripNumber ?: "").uppercase().endsWith("B") &&
            (trip.tripWay ?: "").lowercase() != "return"

    val pickupAddress: String
        get() {
            val address = (if (reversesAddresses) trip.dropOffAddress else trip.pickUpAddress)?.singleLine?.takeIf { it.isNotEmpty() }
            return address ?: (if (reversesAddresses) trip.destinationName else null) ?: "Pickup address not set"
        }

    val dropOffAddress: String
        get() {
            val address = (if (reversesAddresses) trip.pickUpAddress else trip.dropOffAddress)?.singleLine?.takeIf { it.isNotEmpty() }
            return address ?: (if (reversesAddresses) null else trip.destinationName) ?: "Drop-off address not set"
        }

    val legTitle: String
        get() = when {
            plan.isReturnPhase -> "Return trip"
            plan.isAppointmentPhase -> "To appointment"
            else -> "One-way trip"
        }

    /** Stored coordinate of this leg's pickup or drop-off, if the trip has one. */
    private fun legCoordinate(pickup: Boolean) = Trip.coordinate(
        if (reversesAddresses) (if (pickup) trip.dropLatLong else trip.pickupLatLong)
        else (if (pickup) trip.pickupLatLong else trip.dropLatLong),
    )

    /**
     * What "Get directions" navigates to for this leg's pickup or drop-off: the address text when it has a
     * street, else the stored coordinate, else the destination name (see [Directions.destination]).
     */
    fun navigationDestination(toPickup: Boolean): String? {
        // Same leg swap as [pickupAddress] / [dropOffAddress].
        val fromPickupSide = toPickup != reversesAddresses
        return Directions.destination(
            address = if (fromPickupSide) trip.pickUpAddress else trip.dropOffAddress,
            latLon = if (fromPickupSide) trip.pickupLatLong else trip.dropLatLong,
            fallbackName = if (fromPickupSide) null else trip.destinationName,
        )
    }

    // Steps

    /** Step 1: mark the trip started and begin recording the route. */
    suspend fun headToPickup(): Boolean {
        val ok = save(
            TripPatch(TripStatus.Started, trip.apptCompleted, trip.actualTime),
            "Started- ${trip.passengerName}" to "Pick up- ${trip.passengerName}",
        )
        if (ok) {
            recorder.start()
            step = Step.Pickup
        }
        return ok
    }

    /** Step 2: passenger is on board. Stamps the pickup time of the current leg. */
    suspend fun confirmPickup(note: String): Boolean {
        // Mark where the passenger got in: the measured leg starts at this point.
        isBusy = true
        recorder.currentFix(6_000)?.let { recorder.save(it) }
        isBusy = false

        val now = runTimestamp()
        val times = if (trip.apptCompleted) {
            trip.actualTime.copy(returnLeg = trip.actualTime.returnLeg.copy(pickup = now))
        } else {
            trip.actualTime.copy(pickup = trip.actualTime.pickup.copy(pickup = now))
        }
        val trimmed = note.trim()
        var patch = TripPatch(TripStatus.PickedUp, trip.apptCompleted, times)
        if (trimmed.isNotEmpty()) {
            patch = if (trip.apptCompleted) patch.copy(returnPickupComment = trimmed) else patch.copy(pickupComment = trimmed)
        }
        val ok = save(patch, "Picked Up- ${trip.passengerName}" to "Reach at Destination- ${trip.passengerName}")
        if (ok) {
            var updated = trip.copy(actualTime = times)
            if (trimmed.isNotEmpty()) {
                updated = if (trip.apptCompleted) updated.copy(returnPickupComment = trimmed) else updated.copy(pickupComment = trimmed)
            }
            trip = updated
            step = Step.ToDropOff
        }
        return ok
    }

    /**
     * The passenger did not show up at the pickup. The portal cancels the trip, records the no-show in
     * the trip history and applies the org's return-leg rule; recording stops and the run ends.
     * Only offered before the passenger is on board.
     */
    suspend fun markNoShow(note: String): Boolean {
        if (!canMarkNoShow) return false
        isBusy = true
        errorMessage = null
        val returnCancelled = try {
            backend.markNoShow(trip.id, note.trim().takeIf { it.isNotEmpty() })
        } catch (e: Exception) {
            if (BuildConfig.DEBUG) Log.w("ByPass", "[trip-run] no-show failed: $e")
            errorMessage = com.sanand.bypass.data.api.NoShowResult.errorMessage(e)
            return false
        } finally {
            isBusy = false
        }
        recorder.stop()
        noShowReturnCancelled = returnCancelled
        trip = trip.copy(tripStatus = TripStatus.Cancelled)
        outcome = Outcome.NoShow
        val name = trip.passengerName
        sideEffects.launch { runCatching { backend.setDriverEvents("No Show- $name", "No upcoming trips") } }
        return true
    }

    /** A no-show is marked at the pickup, once the driver has arrived and before the passenger is on board. */
    val canMarkNoShow: Boolean
        get() = outcome == null && step == Step.Pickup && trip.tripStatus?.isFinal == false

    /** Step 3: heading to the drop-off. */
    suspend fun headToDropOff(): Boolean {
        val ok = save(
            TripPatch(TripStatus.Dropping, trip.apptCompleted, trip.actualTime),
            "Heading to Drop Off- ${trip.passengerName}" to "Reach at Destination- ${trip.passengerName}",
        )
        if (ok) {
            recorder.start()
            step = Step.DropOff
        }
        return ok
    }

    /** When the passenger got in on the leg being closed, from `actual_time`. */
    private val legStart: Instant?
        get() = BackendDate.parse(if (plan.completesReturnLeg) trip.actualTime.returnLeg.pickup else trip.actualTime.pickup.pickup)

    /**
     * Step 4a: capture where the driver is now (the drop-off) and measure the distance driven with the
     * passenger, from pickup to this final position. Only the points recorded since this leg's pickup count.
     */
    suspend fun measureRoute() {
        isBusy = true
        try {
            // 1. Final position: the driver's location at drop-off, saved as the last point of the route.
            val finalFix = recorder.currentFix(10_000)
            if (finalFix != null) recorder.save(finalFix)
            finalPositionCaptured = finalFix != null
            recorder.flush()

            // 2. The points of this leg only.
            val allPoints = runCatching { backend.routePoints(trip.id) }.getOrDefault(emptyList())
            var legPoints = allPoints
            legStart?.let { start ->
                // Small margin for the difference between the phone clock and the server clock.
                val from = start.minusSeconds(20)
                val filtered = allPoints.filter { (it.recordedAt ?: Instant.MAX) >= from }
                if (filtered.isNotEmpty()) legPoints = filtered
            }
            if (finalFix != null) {
                val last = legPoints.lastOrNull()
                if (last == null || last.latitude != finalFix.latitude || last.longitude != finalFix.longitude) {
                    legPoints = legPoints + RoutePoint(finalFix.latitude, finalFix.longitude, Instant.ofEpochMilli(finalFix.time))
                }
            }
            measuredPoints = legPoints.size

            // 3. Distance along the recorded path; with too few points, the road distance from pickup to here.
            if (legPoints.size >= 3) {
                measuredMiles = RouteDistance.miles(legPoints)
                distanceSource = DistanceSource.Gps
                return
            }
            val start = legPoints.firstOrNull()?.takeIf { legPoints.size > 1 }
                ?: legCoordinate(pickup = true)?.let { RoutePoint(it.latitude, it.longitude) }
            val end = finalFix?.let { RoutePoint(it.latitude, it.longitude) }
                ?: legCoordinate(pickup = false)?.let { RoutePoint(it.latitude, it.longitude) }
            // A stored pin in the wrong place (another country) must never turn into hundreds of paid miles.
            val road = (if (start != null && end != null) RouteDistance.estimatedRoadMiles(start, end) else null)
                ?.takeIf { it <= MAX_ROAD_ESTIMATE_MILES }
            if (road != null) {
                measuredMiles = road
                distanceSource = DistanceSource.RoadEstimate
            } else {
                measuredMiles = RouteDistance.miles(legPoints)
                distanceSource = if (legPoints.size >= 2) DistanceSource.Gps else DistanceSource.Unavailable
            }
        } finally {
            isBusy = false
        }
    }

    /** Step 4b: close the leg with the passenger's signature and the measured miles. */
    suspend fun finish(signature: ByteArray, note: String) {
        val miles = measuredMiles ?: 0.0
        val now = runTimestamp()

        var times = trip.actualTime
        if (plan.completesPickupLeg) times = times.copy(pickup = times.pickup.copy(drop = now))
        if (plan.completesReturnLeg) {
            times = times.copy(returnLeg = times.returnLeg.copy(pickup = times.returnLeg.pickup ?: now, drop = now))
        }

        var mileage = trip.mileage
        if (plan.completesPickupLeg) mileage = mileage.copy(pickup = mileage.pickup.copy(milesCovered = miles))
        if (plan.completesReturnLeg) mileage = mileage.copy(returnLeg = mileage.returnLeg.copy(milesCovered = miles))

        // Signature and note go to the same columns the Flutter app uses for each leg.
        val stamps = if (plan.isAppointmentPhase) trip.signatureTimestamp.copy(pickup = now) else trip.signatureTimestamp.copy(returnLeg = now)
        val trimmed = note.trim().takeIf { it.isNotEmpty() }
        val patch = TripPatch(
            tripStatus = plan.nextStatus,
            apptCompleted = plan.isAppointmentPhase,
            actualTime = times,
            mileage = mileage,
            apptSign = signature.takeIf { plan.isAppointmentPhase },
            returnSign = signature.takeIf { !plan.isAppointmentPhase },
            signatureTimestamp = stamps,
            dropOffComment = trimmed?.takeIf { plan.isAppointmentPhase },
            returnDropOffComment = trimmed?.takeIf { !plan.isAppointmentPhase },
        )

        val name = trip.passengerName
        val events = when {
            plan.isAppointmentPhase -> "Appointment Completed- $name" to "Return Trip- $name"
            plan.isOneWayTrip -> "Trip Completed- $name" to "No upcoming trips"
            else -> "Return Trip Completed- $name" to "No upcoming trips"
        }

        // A copy in Storage as well, like Flutter. The database column is the record, so a failed upload does not stop the trip.
        isBusy = true
        val leg = if (plan.isAppointmentPhase) "appt" else "return"
        val path = "trip_${trip.id}_${leg}_signature_${System.currentTimeMillis()}.png"
        runCatching { backend.uploadSignature(path, signature) }

        if (!save(patch, events)) return
        recorder.stop()
        trip = trip.copy(
            tripStatus = plan.nextStatus,
            apptCompleted = plan.isAppointmentPhase,
            actualTime = times,
            mileage = mileage,
            signatureTimestamp = stamps,
        )
        outcome = if (plan.nextStatus == TripStatus.Completed) Outcome.Completed else Outcome.ReturnLegReady
    }

    suspend fun sendFeedback(rating: Int, text: String): Boolean {
        isBusy = true
        errorMessage = null
        return try {
            backend.saveFeedback(trip.id, rating.toDouble(), text.trim())
            true
        } catch (e: Exception) {
            errorMessage = "Could not send your feedback. Check your connection and try again."
            false
        } finally {
            isBusy = false
        }
    }

    /** Stops GPS recording when the screen closes before the trip is finished. */
    fun pause() = recorder.stop()

    /**
     * Merges a fresh copy of the trip from the server without overwriting the model's own authoritative fields
     * (status, actualTime, mileage, signatures). Called whenever [TripsViewModel] delivers a newer version of
     * this trip — e.g. dispatch changed the pickup address or passenger contact mid-run.
     */
    fun applyExternalUpdate(fresh: Trip) {
        // Skip if this is just an echo of our own optimistic update — same status and no field changes.
        if (fresh.id != trip.id) return
        trip = trip.copy(
            pickUpAddress = fresh.pickUpAddress,
            dropOffAddress = fresh.dropOffAddress,
            pickupLatLong = fresh.pickupLatLong,
            dropLatLong = fresh.dropLatLong,
            passengers = fresh.passengers,
            destinationName = fresh.destinationName,
            pickupComment = fresh.pickupComment,
            dropOffComment = fresh.dropOffComment,
            returnPickupComment = fresh.returnPickupComment,
            returnDropOffComment = fresh.returnDropOffComment,
        )
    }

    override fun onCleared() {
        recorder.stop()
        sideEffects.cancel()
        super.onCleared()
    }

    // Saving

    private suspend fun save(patch: TripPatch, events: Pair<String, String>): Boolean {
        isBusy = true
        errorMessage = null
        try {
            backend.update(trip.id, patch)
        } catch (e: Exception) {
            if (BuildConfig.DEBUG) Log.w("ByPass", "[trip-run] update failed: $e")
            errorMessage = "Could not update the trip. Check your connection and try again."
            return false
        } finally {
            isBusy = false
        }
        trip = trip.copy(tripStatus = patch.tripStatus)
        val tripId = trip.id
        val passengerId = trip.passengers?.users?.id
        // Driver events and the passenger notification are side effects; they never block the trip.
        sideEffects.launch {
            runCatching { backend.setDriverEvents(events.first, events.second) }
            val content = TripNotification.content(patch.tripStatus)
            if (passengerId != null && content != null) {
                runCatching { backend.notifyPassenger(passengerId, content.first, content.second, tripId) }
            }
        }
        return true
    }

    companion object {
        /** Where to resume, from the stored status (Flutter keeps the same order of steps). */
        fun stepFor(trip: Trip): Step = when (trip.tripStatus) {
            TripStatus.Started -> Step.Pickup
            TripStatus.PickedUp -> Step.ToDropOff
            TripStatus.Dropping -> Step.DropOff
            else -> Step.ToPickup
        }
    }
}

/** Longest believable single leg for a road estimate; beyond it the stored pins are wrong. */
private const val MAX_ROAD_ESTIMATE_MILES = 300.0
