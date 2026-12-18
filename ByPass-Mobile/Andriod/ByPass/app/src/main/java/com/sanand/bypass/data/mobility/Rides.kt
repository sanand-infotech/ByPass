package com.sanand.bypass.data.mobility

import com.sanand.bypass.data.array
import com.sanand.bypass.data.bool
import com.sanand.bypass.data.double
import com.sanand.bypass.data.int
import com.sanand.bypass.data.long
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import kotlinx.serialization.json.JsonObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Shared (scheduled) rides from `/api/v1/mobility/rides` and `/bookings`. Free of Android types so the rules can be
 * unit-tested; the portal and the database functions check everything again.
 */

/** A place picked from search or the map. */
data class Place(val name: String, val address: String?, val lat: Double, val lng: Double) {
    companion object {
        fun from(o: JsonObject): Place? {
            val lat = o.double("lat") ?: return null
            val lng = o.double("lng") ?: return null
            return Place(o.str("name") ?: o.str("address") ?: return null, o.str("address"), lat, lng)
        }
    }
}

data class RideBooking(
    val id: Long,
    val rideId: Long,
    val seats: Int,
    val farePaise: Int,
    /** cash or upi_qr. */
    val paymentMethod: String,
    /** confirmed, picked_up, completed, cancelled or no_show. */
    val status: String,
    val cancelledBy: String?,
    val cancelReason: String?,
    val passengerName: String?,
) {
    val isActive: Boolean get() = status == "confirmed" || status == "picked_up"

    companion object {
        fun from(o: JsonObject): RideBooking = RideBooking(
            id = o.long("id") ?: 0,
            rideId = o.long("rideId") ?: 0,
            seats = o.int("seats") ?: 1,
            farePaise = o.int("farePaise") ?: 0,
            paymentMethod = o.str("paymentMethod") ?: "cash",
            status = o.str("status") ?: "confirmed",
            cancelledBy = o.str("cancelledBy"),
            cancelReason = o.str("cancelReason"),
            passengerName = o.obj("passenger")?.str("name"),
        )
    }
}

data class RideVehicle(val type: String, val make: String, val model: String, val colour: String, val registration: String) {
    val description: String get() = listOf(colour, make, model).filter { it.isNotBlank() }.joinToString(" ")
}

data class Ride(
    val id: Long,
    /** open, started, completed or cancelled. */
    val status: String,
    val from: Place,
    val to: Place,
    val departAt: Instant,
    val etaAt: Instant,
    val routeKm: Double,
    val routeMin: Int,
    val seatsTotal: Int,
    val seatsBooked: Int,
    val seatsLeft: Int,
    val pricePerSeatPaise: Int,
    val notes: String?,
    val cancelReason: String?,
    val startedAt: Instant?,
    val pilotId: String?,
    val pilotName: String?,
    val vehicle: RideVehicle?,
    val isMine: Boolean,
    val myBooking: RideBooking?,
    /** Every booking, for the pilot only. */
    val bookings: List<RideBooking>,
) {
    val isLive: Boolean get() = status == "open" || status == "started"

    companion object {
        fun from(o: JsonObject): Ride {
            fun place(key: String): Place {
                val p = o.obj(key)
                return Place(p?.str("name") ?: "", null, p?.double("lat") ?: 0.0, p?.double("lng") ?: 0.0)
            }
            return Ride(
                id = o.long("id") ?: 0,
                status = o.str("status") ?: "open",
                from = place("from"),
                to = place("to"),
                departAt = RideRules.instant(o.str("departAt")) ?: Instant.EPOCH,
                etaAt = RideRules.instant(o.str("etaAt")) ?: Instant.EPOCH,
                routeKm = o.double("routeKm") ?: 0.0,
                routeMin = o.int("routeMin") ?: 0,
                seatsTotal = o.int("seatsTotal") ?: 0,
                seatsBooked = o.int("seatsBooked") ?: 0,
                seatsLeft = o.int("seatsLeft") ?: 0,
                pricePerSeatPaise = o.int("pricePerSeatPaise") ?: 0,
                notes = o.str("notes"),
                cancelReason = o.str("cancelReason"),
                startedAt = RideRules.instant(o.str("startedAt")),
                pilotId = o.obj("pilot")?.str("id"),
                pilotName = o.obj("pilot")?.str("name"),
                vehicle = o.obj("vehicle")?.let { v ->
                    RideVehicle(v.str("type") ?: "", v.str("make") ?: "", v.str("model") ?: "", v.str("colour") ?: "", v.str("registration") ?: "")
                },
                isMine = o.bool("isMine") == true,
                myBooking = o.obj("myBooking")?.let(RideBooking::from),
                bookings = o.array("bookings")?.mapNotNull { (it as? JsonObject)?.let(RideBooking::from) }.orEmpty(),
            )
        }
    }
}

/** Route and price limits for a ride the pilot is about to offer. */
data class RideQuote(
    val quoteId: String,
    val routeKm: Double,
    val routeMin: Int,
    val etaAt: Instant?,
    val capPaise: Int,
    val suggestedPaise: Int,
    val maxSeats: Int,
) {
    companion object {
        fun from(o: JsonObject): RideQuote = RideQuote(
            quoteId = o.str("quoteId") ?: "",
            routeKm = o.double("routeKm") ?: 0.0,
            routeMin = o.int("routeMin") ?: 0,
            etaAt = RideRules.instant(o.str("etaAt")),
            capPaise = o.int("capPaise") ?: 0,
            suggestedPaise = o.int("suggestedPaise") ?: 0,
            maxSeats = o.int("maxSeats") ?: 1,
        )
    }
}

/** The pilot's live position, read by a passenger whose ride has started. */
data class PilotPosition(val lat: Double, val lng: Double, val heading: Int?, val updatedAt: Instant?)

object RideRules {
    val INDIA: ZoneId = ZoneId.of("Asia/Kolkata")
    const val MIN_LEAD_MINUTES = 15L
    const val MAX_AHEAD_DAYS = 30L
    const val MIN_PRICE_PAISE = 1000
    /** The pilot can start from this long before departure. */
    const val START_EARLY_MINUTES = 30L
    /** A booked passenger can be marked as a no-show this long after the start. */
    const val NO_SHOW_AFTER_MINUTES = 10L

    fun instant(raw: String?): Instant? = raw?.let { runCatching { Instant.parse(it) }.getOrNull() ?: runCatching { java.time.OffsetDateTime.parse(it).toInstant() }.getOrNull() }

    /** 4000 → "₹40", 4050 → "₹40.50". */
    fun money(paise: Int): String {
        val rupees = paise / 100
        val rest = paise % 100
        val whole = String.format(Locale("en", "IN"), "%,d", rupees)
        return if (rest == 0) "₹$whole" else "₹$whole.${rest.toString().padStart(2, '0')}"
    }

    /** "40" or "40.5" → paise; null when it isn't a price. */
    fun parseRupees(text: String): Int? {
        val t = text.trim().removePrefix("₹").trim()
        if (!Regex("""^\d{1,5}(\.\d{1,2})?$""").matches(t)) return null
        val parts = t.split('.')
        val paise = (parts.getOrNull(1) ?: "").padEnd(2, '0')
        return parts[0].toInt() * 100 + paise.toInt()
    }

    fun priceProblem(paise: Int?, capPaise: Int): String? = when {
        paise == null -> "Enter a price per seat."
        paise < MIN_PRICE_PAISE -> "The lowest price is ${money(MIN_PRICE_PAISE)} a seat."
        paise > capPaise -> "The highest price for this route is ${money(capPaise)} a seat."
        else -> null
    }

    /** Departure in India time from a date and a time of day. */
    fun departAt(date: LocalDate, time: LocalTime): Instant = ZonedDateTime.of(date, time, INDIA).toInstant()

    fun departProblem(at: Instant, now: Instant = Instant.now()): String? = when {
        at.isBefore(now.plus(Duration.ofMinutes(MIN_LEAD_MINUTES))) -> "Choose a time at least $MIN_LEAD_MINUTES minutes from now."
        at.isAfter(now.plus(Duration.ofDays(MAX_AHEAD_DAYS))) -> "Rides can be offered up to $MAX_AHEAD_DAYS days ahead."
        else -> null
    }

    fun canStart(ride: Ride, now: Instant = Instant.now()): Boolean =
        ride.status == "open" && !now.isBefore(ride.departAt.minus(Duration.ofMinutes(START_EARLY_MINUTES))) &&
            ride.bookings.any { it.status == "confirmed" }

    fun canNoShow(ride: Ride, now: Instant = Instant.now()): Boolean =
        ride.status == "started" && ride.startedAt != null && !now.isBefore(ride.startedAt.plus(Duration.ofMinutes(NO_SHOW_AFTER_MINUTES)))

    /** The passenger may cancel until departure, while the ride is still open. */
    fun passengerCanCancel(ride: Ride, now: Instant = Instant.now()): Boolean =
        ride.status == "open" && ride.myBooking?.status == "confirmed" && now.isBefore(ride.departAt)

    /** The passenger sees the pilot on the map once the ride has started and they're booked on it. */
    fun canTrack(ride: Ride): Boolean = ride.status == "started" && ride.myBooking?.isActive == true

    fun rideStatusLabel(status: String): String = when (status) {
        "open" -> "Scheduled"
        "started" -> "On the way"
        "completed" -> "Completed"
        "cancelled" -> "Cancelled"
        else -> status
    }

    fun bookingStatusLabel(status: String): String = when (status) {
        "confirmed" -> "Booked"
        "picked_up" -> "On board"
        "completed" -> "Dropped"
        "cancelled" -> "Cancelled"
        "no_show" -> "No-show"
        else -> status
    }

    fun paymentLabel(method: String): String = if (method == "upi_qr") "UPI" else "Cash"

    private val dayFormat = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH)
    private val timeFormat = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH)

    /** "Today, 9:30 AM", "Tomorrow, 6:00 PM" or "Fri 19 Dec, 9:30 AM", in India time. */
    fun whenLabel(at: Instant, today: LocalDate = LocalDate.now(INDIA)): String {
        val z = at.atZone(INDIA)
        val day = when (z.toLocalDate()) {
            today -> "Today"
            today.plusDays(1) -> "Tomorrow"
            else -> z.format(dayFormat)
        }
        return "$day, ${z.format(timeFormat)}"
    }

    fun timeLabel(at: Instant): String = at.atZone(INDIA).format(timeFormat)

    fun dayLabel(date: LocalDate, today: LocalDate = LocalDate.now(INDIA)): String = when (date) {
        today -> "Today"
        today.plusDays(1) -> "Tomorrow"
        else -> date.format(dayFormat)
    }

    fun seatsLabel(n: Int): String = if (n == 1) "1 seat" else "$n seats"

    fun durationLabel(minutes: Int): String = if (minutes < 60) "$minutes min" else "${minutes / 60} h ${minutes % 60} min".replace(" 0 min", "")
}
