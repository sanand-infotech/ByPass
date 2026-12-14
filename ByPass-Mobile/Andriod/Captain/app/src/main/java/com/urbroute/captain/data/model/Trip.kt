package com.urbroute.captain.data.model

import com.urbroute.captain.data.bool
import com.urbroute.captain.data.double
import com.urbroute.captain.data.int
import com.urbroute.captain.data.long
import com.urbroute.captain.data.obj
import com.urbroute.captain.data.str
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** `trips.trip_status` values (same strings as the Flutter and iOS apps). */
enum class TripStatus(val raw: String, val title: String) {
    Pending("pending", "Scheduled"),
    Started("started", "Started"),
    PickedUp("pickedUp", "Picked up"),
    Dropping("dropping", "Dropping off"),
    DroppedOff("droppedOff", "Dropped off"),
    Completed("completed", "Completed"),
    Cancelled("cancelled", "Cancelled"),
    InProgress("inProgress", "In progress"),
    DriverEnRoute("driverEnRoute", "En route"),
    DriverArrived("driverArrived", "Arrived");

    /** Finished for good. `droppedOff` is not final: a round trip waits there for its return leg. */
    val isFinal: Boolean get() = this == Completed || this == Cancelled

    companion object {
        fun from(raw: String?): TripStatus? = entries.firstOrNull { it.raw == raw }

        /** Still in progress on today's list (`getAllTripsForToday` in Flutter). */
        val activeForToday = listOf(Pending, Started, PickedUp, Dropping, DroppedOff)

        /** Everything on today's Trips tab: active plus finished. */
        val shownForToday = activeForToday + listOf(Completed, Cancelled)
    }
}

data class TripAddress(val street: String?, val city: String?, val state: String?, val zipcode: String?) {
    val singleLine: String
        get() = listOf(street, city, state, zipcode)
            .mapNotNull { it?.trim() }
            .filter { it.isNotEmpty() && it.lowercase() != "null" }
            .joinToString(", ")

    companion object {
        fun from(json: JsonObject?): TripAddress? = json?.let {
            TripAddress(it.str("street"), it.str("city"), it.str("state"), it.str("zipcode"))
        }
    }
}

data class PassengerUser(val id: Long?, val name: String?, val mobile: String?)

data class PassengerRef(val id: Long?, val clientCode: String?, val users: PassengerUser?) {
    companion object {
        fun from(json: JsonObject?): PassengerRef? = json?.let {
            val user = it.obj("users")?.let { u -> PassengerUser(u.long("id"), u.str("name"), u.str("mobile")) }
            PassengerRef(it.long("id"), it.str("client_code"), user)
        }
    }
}

/** Pickup and drop-off timestamps of one leg (ISO-8601 strings). */
data class TripLegTimes(val pickup: String? = null, val drop: String? = null) {
    // Always both keys, null included, like the Flutter toJson.
    fun toJson(): JsonObject = buildJsonObject {
        put("pickup", pickup?.let { JsonPrimitive(it) } ?: JsonNull)
        put("drop", drop?.let { JsonPrimitive(it) } ?: JsonNull)
    }

    companion object {
        fun from(json: JsonObject?) = TripLegTimes(json?.str("pickup"), json?.str("drop"))
    }
}

/** `trips.actual_time`: `{pickup: {...}, return: {...}}`. */
data class TripActualTime(val pickup: TripLegTimes = TripLegTimes(), val returnLeg: TripLegTimes = TripLegTimes()) {
    fun toJson(): JsonObject = buildJsonObject {
        put("pickup", pickup.toJson())
        put("return", returnLeg.toJson())
    }

    companion object {
        fun from(json: JsonObject?) = TripActualTime(TripLegTimes.from(json?.obj("pickup")), TripLegTimes.from(json?.obj("return")))
    }
}

/** Miles of one leg. Numbers may arrive as numbers or strings. */
data class TripLegMileage(val miles: Double = 0.0, val milesCovered: Double = 0.0, val customerMiles: Double = 0.0) {
    fun toJson(): JsonObject = buildJsonObject {
        put("miles", miles)
        put("miles_covered", milesCovered)
        put("customer_miles", customerMiles)
    }

    companion object {
        fun from(json: JsonObject?) = TripLegMileage(
            json?.double("miles") ?: 0.0, json?.double("miles_covered") ?: 0.0, json?.double("customer_miles") ?: 0.0
        )
    }
}

data class TripMileage(val pickup: TripLegMileage = TripLegMileage(), val returnLeg: TripLegMileage = TripLegMileage()) {
    fun toJson(): JsonObject = buildJsonObject {
        put("pickup", pickup.toJson())
        put("return", returnLeg.toJson())
    }

    companion object {
        fun from(json: JsonObject?) = TripMileage(TripLegMileage.from(json?.obj("pickup")), TripLegMileage.from(json?.obj("return")))
    }
}

/** `trips.signature_timestamp`: when the passenger signed for each leg. */
data class TripSignatureTimestamp(val pickup: String? = null, val returnLeg: String? = null) {
    fun toJson(): JsonObject = buildJsonObject {
        put("pickup", pickup?.let { JsonPrimitive(it) } ?: JsonNull)
        put("return", returnLeg?.let { JsonPrimitive(it) } ?: JsonNull)
    }

    companion object {
        fun from(json: JsonObject?) = TripSignatureTimestamp(json?.str("pickup"), json?.str("return"))
    }
}

/** A row of `trips` with its passenger, as selected with `*,passengers(*,users(*))`. */
data class Trip(
    val id: Long,
    val tripStatus: TripStatus?,
    val tripType: String? = null,
    val tripWay: String? = null,
    val tripNumber: String? = null,
    val pickUpAddress: TripAddress? = null,
    val dropOffAddress: TripAddress? = null,
    val pickupComment: String? = null,
    val dropOffComment: String? = null,
    val returnPickupComment: String? = null,
    val returnDropOffComment: String? = null,
    val destinationName: String? = null,
    val wheelChair: Boolean? = null,
    val orderIndex: Int? = null,
    val tripDate: String? = null,
    val appointmentDate: String? = null,
    val tripTimeOnly: String? = null,
    val appointmentTimeOnly: String? = null,
    val returnTripDate: String? = null,
    val returnTripTimeOnly: String? = null,
    val returnAppointmentTimeOnly: String? = null,
    val uniqueTripNumber: String? = null,
    val pickupLatLong: String? = null,
    val dropLatLong: String? = null,
    val apptCompleted: Boolean = false,
    val actualTime: TripActualTime = TripActualTime(),
    val mileage: TripMileage = TripMileage(),
    val signatureTimestamp: TripSignatureTimestamp = TripSignatureTimestamp(),
    val passengers: PassengerRef? = null,
    /** `trips.driver_id`. Read by the earnings engine; number or numeric string. */
    val driverId: Long? = null,
    /** `trips.space_type`: `amb`, `wch`, `str` or `brk`. */
    val spaceType: String? = null,
    /**
     * How many extra passengers ride along: the length of the `extra_passengers` jsonb array (a bare
     * number or numeric string is accepted too, as in the Flutter payment mapper). Null when absent.
     */
    val extraPassengerCount: Int? = null,
    /** `trips.return_appointment_date`: the day of a round trip's return leg. */
    val returnAppointmentDate: String? = null,
) {
    val passengerName: String
        get() = passengers?.users?.name?.trim().takeUnless { it.isNullOrEmpty() } ?: "Passenger"

    /**
     * Outbound pickup time for display, as the portal shows it: `trip_time_only` is the pickup and
     * `appointment_time_only` the appointment. No pickup time means a will-call leg.
     */
    val pickupTimeText: String get() = clockOrWillCall(tripTimeOnly)

    /** Outbound appointment time, when the trip has one. */
    val appointmentTimeText: String? get() = appointmentTimeOnly?.let { clock(it) }?.takeIf { it != "—" }

    val isRoundTrip: Boolean get() = tripType?.lowercase() == "round"

    /** Return pickup of a round trip ("Will call" when dispatch has no time yet); null for a one-way trip. */
    val returnPickupTimeText: String? get() = if (isRoundTrip) clockOrWillCall(returnTripTimeOnly) else null

    /** Return appointment time of a round trip, when it has one. */
    val returnAppointmentTimeText: String?
        get() = if (isRoundTrip) returnAppointmentTimeOnly?.let { clock(it) }?.takeIf { it != "—" } else null

    /** True while a round trip waits for its return leg. */
    val awaitingReturnLeg: Boolean get() = tripStatus == TripStatus.DroppedOff && apptCompleted

    /** The trip can still be run by the driver. */
    val isRunnable: Boolean get() = tripStatus?.isFinal == false

    val passengerPhoneDigits: String? get() = passengers?.users?.mobile?.filter { it.isDigit() || it == '+' }?.takeIf { it.isNotEmpty() }

    /** "Tue, Dec 8" when the trip is not today. */
    val laterDayText: String?
        get() {
            val raw = tripDate ?: appointmentDate ?: return null
            if (raw.length < 10) return null
            val date = runCatching { LocalDate.parse(raw.take(10)) }.getOrNull() ?: return null
            if (date == LocalDate.now()) return null
            return date.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.getDefault()))
        }

    companion object {
        fun from(json: JsonObject): Trip = Trip(
            id = json.long("id") ?: 0,
            tripStatus = TripStatus.from(json.str("trip_status")),
            tripType = json.str("trip_type"),
            tripWay = json.str("trip_way"),
            tripNumber = json.str("trip_number"),
            pickUpAddress = TripAddress.from(json.obj("pick_up_address")),
            dropOffAddress = TripAddress.from(json.obj("drop_off_address")),
            pickupComment = json.str("pickup_comment"),
            dropOffComment = json.str("drop_off_comment"),
            returnPickupComment = json.str("return_pickup_comment"),
            returnDropOffComment = json.str("return_drop_off_comment"),
            destinationName = json.str("destination_name"),
            wheelChair = json.bool("wheel_chair"),
            orderIndex = json.int("order_index"),
            tripDate = json.str("trip_date"),
            appointmentDate = json.str("appointment_date"),
            tripTimeOnly = json.str("trip_time_only"),
            appointmentTimeOnly = json.str("appointment_time_only"),
            returnTripDate = json.str("return_trip_date"),
            returnTripTimeOnly = json.str("return_trip_time_only"),
            returnAppointmentTimeOnly = json.str("return_appointment_time_only"),
            uniqueTripNumber = json.str("unique_trip_number"),
            pickupLatLong = json.str("pickup_latlong"),
            dropLatLong = json.str("drop_latlong"),
            apptCompleted = json.bool("appt_completed") ?: false,
            actualTime = TripActualTime.from(json.obj("actual_time")),
            mileage = TripMileage.from(json.obj("mileage")),
            signatureTimestamp = TripSignatureTimestamp.from(json.obj("signature_timestamp")),
            passengers = PassengerRef.from(json.obj("passengers")),
            driverId = flexibleLong(json["driver_id"]),
            spaceType = json.str("space_type"),
            extraPassengerCount = extraPassengerCount(json["extra_passengers"]),
            returnAppointmentDate = json.str("return_appointment_date"),
        )

        /** A whole number sent as a number or a numeric string; a fractional number is truncated (Dart `toInt`). */
        private fun flexibleLong(value: JsonElement?): Long? {
            val primitive = value as? JsonPrimitive ?: return null
            if (primitive is JsonNull) return null
            val text = primitive.content.trim()
            if (!primitive.isString && primitive.booleanOrNull != null) return null
            text.toLongOrNull()?.let { return it }
            if (primitive.isString) return null
            val number = text.toDoubleOrNull()?.takeIf { it.isFinite() && kotlin.math.abs(it) < 9.2e18 } ?: return null
            return number.toLong()
        }

        /** `extra_passengers`: a jsonb array (its length), a number, or a numeric string. Anything else is 0. */
        private fun extraPassengerCount(value: JsonElement?): Int? = when (value) {
            null, JsonNull -> null
            is JsonArray -> value.size
            else -> flexibleLong(value)?.coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong())?.toInt() ?: 0
        }

        /** "08:30:00" → "8:30 AM" in the phone's format; "—" when missing. */
        fun clock(raw: String?): String {
            if (raw == null || raw.length < 5) return "—"
            val parts = raw.split(":")
            val hour = parts.getOrNull(0)?.toIntOrNull() ?: return "—"
            val minute = parts.getOrNull(1)?.toIntOrNull() ?: return "—"
            return runCatching {
                LocalTime.of(hour, minute).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT))
            }.getOrDefault("—")
        }

        const val WILL_CALL = "Will call"

        /** True when a leg has no usable pickup time yet: dispatch sets it when the passenger calls. */
        fun isWillCall(raw: String?): Boolean {
            val parts = raw?.trim()?.split(":") ?: return true
            if (parts.size < 2) return true
            val hour = parts[0].toIntOrNull() ?: return true
            val minute = parts[1].toIntOrNull() ?: return true
            return hour !in 0..23 || minute !in 0..59
        }

        /** Like [clock], but "Will call" for a leg without a pickup time. */
        fun clockOrWillCall(raw: String?): String = if (isWillCall(raw)) WILL_CALL else clock(raw)

        /** Parses the "lat,lon" text the backend stores. (0,0) counts as missing. */
        fun coordinate(latLon: String?): LatLon? {
            val parts = latLon?.split(",") ?: return null
            if (parts.size != 2) return null
            val lat = parts[0].trim().toDoubleOrNull() ?: return null
            val lon = parts[1].trim().toDoubleOrNull() ?: return null
            if (lat == 0.0 && lon == 0.0) return null
            return LatLon(lat, lon)
        }
    }
}

data class LatLon(val latitude: Double, val longitude: Double) {
    /** "lat,lon" with 6 decimals, the format `trip_routes.lat_lon` and `drivers.last_location` use. */
    fun asText(): String = String.format(Locale.US, "%.6f,%.6f", latitude, longitude)
}
