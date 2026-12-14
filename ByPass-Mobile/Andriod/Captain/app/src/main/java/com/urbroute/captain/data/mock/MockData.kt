package com.urbroute.captain.data.mock

import com.urbroute.captain.data.BackendDate
import com.urbroute.captain.data.model.DbDriver
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.DbVehicle
import com.urbroute.captain.data.model.LatLon
import com.urbroute.captain.data.model.PassengerRef
import com.urbroute.captain.data.model.PassengerUser
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripActualTime
import com.urbroute.captain.data.model.TripAddress
import com.urbroute.captain.data.model.TripLegMileage
import com.urbroute.captain.data.model.TripLegTimes
import com.urbroute.captain.data.model.TripMileage
import com.urbroute.captain.data.model.TripStatus
import kotlinx.coroutines.delay
import java.time.LocalDate

/** Sample data for design review and UI tests (`--ez mockData true`). Same data as the iOS MockData. */
object MockData {
    val user = DbUser(
        id = 1, uuid = null, email = "driver@example.com", name = "Alex Driver",
        userType = "driver", isActive = true, orgId = 1, signature = listOf(1),
        drivers = listOf(
            DbDriver(
                7, "O+",
                listOf(
                    DbVehicle(
                        3, "7ABC123", "Toyota", "Sienna", "5TDKK3DC8ES123456",
                        name = "Van 12", color = "Silver", year = "2021", capacityType = "Wheelchair accessible",
                        vehicleGroup = "Paratransit", masVehicleType = "Wheelchair van", expiration = "2027-03-31",
                    ),
                ),
            ),
        ),
        mobile = "+1 415 555 0199",
    )

    /** Fake coordinates around San Francisco, so the map shows pins. */
    fun geocode(address: String): LatLon {
        val seed = address.sumOf { it.code }
        val latOffset = ((seed % 40) - 20) / 1000.0
        val lonOffset = (((seed / 40) % 40) - 20) / 1000.0
        return LatLon(37.7825 + latOffset, -122.4100 + lonOffset)
    }

    private val statusOverrides = java.util.concurrent.ConcurrentHashMap<Long, (Trip) -> Trip>()

    /** Design mode: remember a status change made during this run. */
    fun recordStatus(tripId: Long, status: TripStatus, apptCompleted: Boolean, actualTime: com.urbroute.captain.data.model.TripActualTime) {
        statusOverrides[tripId] = { it.copy(tripStatus = status, apptCompleted = apptCompleted, actualTime = actualTime) }
    }

    /** Design mode: the passenger was marked a no-show, so the trip is cancelled. */
    fun recordNoShow(tripId: Long) {
        statusOverrides[tripId] = { it.copy(tripStatus = TripStatus.Cancelled) }
    }

    /** Applies status changes made during this run to a mock trip. */
    fun applyOverrides(trip: Trip): Trip = statusOverrides[trip.id]?.invoke(trip) ?: trip

    suspend fun trips(): List<Trip> {
        delay(600)
        return baseTrips().map(::applyOverrides)
    }

    private fun baseTrips(): List<Trip> {
        return listOf(
            trip(1, "Maria Gonzalez", TripStatus.PickedUp, "08:30:00", "1450 Market St", "94102", "St. Mary Clinic", "350 Parnassus Ave", "94143", wheelchair = true),
            trip(2, "James Carter", TripStatus.Pending, "10:15:00", "77 Geary Blvd", "94108", "Dialysis Center", "2200 Post St", "94115", wheelchair = false, type = "one"),
            trip(3, "Priya Shah", TripStatus.DroppedOff, "12:45:00", "900 Howard St", "94103", "Veterans Hospital", "4150 Clement St", "94121", wheelchair = false, apptCompleted = true),
            // Round trip whose return is a will-call: dispatch sets the time when the passenger calls.
            trip(4, "Tom Nguyen", TripStatus.Started, "15:00:00", "15 Fell St", "94102", "Physical Therapy", "1600 Divisadero St", "94115", wheelchair = true,
                returnTime = null),
            trip(5, "Lena Brooks", TripStatus.Completed, "07:00:00", "300 Castro St", "94114", "Eye Clinic", "1 Daniel Burnham Ct", "94109", wheelchair = false, type = "one",
                mileage = mileage(out = 4.2 to 4.6),
                actualTime = times(out = "07:04:00" to "07:23:00")),
            // Round trip, both legs driven. Has a confirmed ledger line in MockTripEarningsRepository.
            trip(6, "Daniel Okafor", TripStatus.Completed, "06:15:00", "2100 Lombard St", "94123", "Imaging Center", "1825 4th St", "94158", wheelchair = false, apptCompleted = true,
                returnTime = "07:40:00",
                mileage = mileage(out = 6.8 to 7.3, back = 6.8 to 6.5),
                actualTime = times(out = "06:18:00" to "06:49:00", back = "07:44:00" to "08:12:00")),
            trip(8, "Grace Lee", TripStatus.Cancelled, "11:00:00", "455 Hyde St", "94109", "Pharmacy Pickup", "3 Embarcadero Ctr", "94111", wheelchair = false, type = "one"),
        )
    }

    /**
     * Finished trips for Trip history and Earnings: today's finished trips plus last week's, so every
     * settlement state shows: paid with a transaction ID (31), unsettled (32), in an early request (33).
     * Same as iOS `MockData.historyTrips()`.
     */
    suspend fun historyTrips(): List<Trip> {
        val todays = trips().filter { it.tripStatus?.isFinal == true }
        return todays + listOf(
            trip(31, "Marcus Lee", TripStatus.Completed, "09:10:00", "1 Ferry Building", "94111", "UCSF Mission Bay", "1825 4th St", "94158",
                wheelchair = false, type = "one", mileage = mileage(out = 3.9 to 4.1), daysAgo = 9),
            trip(32, "Sofia Ramirez", TripStatus.Completed, "14:20:00", "2400 Mission St", "94110", "Dialysis Center", "2200 Post St", "94115",
                wheelchair = true, type = "one", mileage = mileage(out = 5.6 to 5.9), daysAgo = 2),
            trip(33, "Henry Wu", TripStatus.Completed, "10:05:00", "600 Montgomery St", "94111", "Kaiser Permanente", "2425 Geary Blvd", "94115",
                wheelchair = false, type = "one", mileage = mileage(out = 7.2 to 7.5), daysAgo = 3),
        ).map(::applyOverrides)
    }

    /** Trips other drivers declined, for the Open trips tab. */
    fun openTripSamples(): List<Trip> = listOf(
        trip(21, "Robert Kim", TripStatus.Cancelled, "13:30:00", "500 Folsom St", "94105", "Kaiser Permanente", "2425 Geary Blvd", "94115", wheelchair = true),
        trip(22, "Aisha Bello", TripStatus.Cancelled, "16:00:00", "1200 Valencia St", "94110", "Dental Care", "450 Sutter St", "94108", wheelchair = false, type = "one"),
    )

    fun trip(
        id: Long, name: String, status: TripStatus, time: String,
        pStreet: String, pZip: String, dest: String, dStreet: String, dZip: String,
        wheelchair: Boolean, type: String = "round", apptCompleted: Boolean = false,
        returnTime: String? = "17:30:00", mileage: TripMileage = TripMileage(), actualTime: TripActualTime = TripActualTime(),
        daysAgo: Long = 0,
    ): Trip {
        val day = if (daysAgo == 0L) today() else BackendDate.dayString(LocalDate.now().minusDays(daysAgo))
        return Trip(
            id = id, tripStatus = status, tripType = type,
            pickUpAddress = TripAddress(pStreet, "San Francisco", "CA", pZip),
            dropOffAddress = TripAddress(dStreet, "San Francisco", "CA", dZip),
            destinationName = dest, wheelChair = wheelchair, orderIndex = id.toInt(),
            tripDate = day,
            tripTimeOnly = time, appointmentTimeOnly = time,
            returnTripTimeOnly = returnTime, returnAppointmentTimeOnly = returnTime,
            uniqueTripNumber = "UR-${1000 + id}", apptCompleted = apptCompleted,
            actualTime = actualTime, mileage = mileage,
            passengers = PassengerRef(id, "C$id", PassengerUser(500 + id, name, "+1 415 555 01$id")),
            driverId = 7, spaceType = if (wheelchair) "wch" else "amb", extraPassengerCount = 0,
            returnAppointmentDate = if (type == "round") day else null,
        )
    }

    /** Today as the backend's `date` text ("yyyy-MM-dd"). */
    private fun today(): String = BackendDate.dayString(LocalDate.now())

    /** Planned and covered miles per leg: `miles to milesCovered`. */
    private fun mileage(out: Pair<Double, Double>, back: Pair<Double, Double>? = null) = TripMileage(
        pickup = TripLegMileage(miles = out.first, milesCovered = out.second),
        returnLeg = back?.let { TripLegMileage(miles = it.first, milesCovered = it.second) } ?: TripLegMileage(),
    )

    /** Actual pickup and drop clock times per leg, today, as the zone-less local ISO text Flutter writes. */
    private fun times(out: Pair<String, String>, back: Pair<String, String>? = null): TripActualTime {
        fun stamp(clock: String) = "${today()}T$clock.000"
        return TripActualTime(
            pickup = TripLegTimes(stamp(out.first), stamp(out.second)),
            returnLeg = back?.let { TripLegTimes(stamp(it.first), stamp(it.second)) } ?: TripLegTimes(),
        )
    }
}
