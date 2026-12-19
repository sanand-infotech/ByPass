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

/**
 * Quick rides (on-demand, like a taxi) from `/api/v1/mobility/estimate`, `/requests` and `/pilot/offers`. Free of
 * Android types so the rules can be unit-tested; the database checks every step again under row locks.
 */

/** One vehicle choice on the price screen. */
data class QuickOption(val vehicleType: VehicleType, val farePaise: Int, val pilotsNearby: Int, val etaPickupMin: Int) {
    val available: Boolean get() = pilotsNearby > 0
}

data class QuickEstimate(
    val quoteId: String,
    val expiresAt: Instant?,
    val routeKm: Double,
    val routeMin: Int,
    val options: List<QuickOption>,
) {
    companion object {
        fun from(o: JsonObject): QuickEstimate = QuickEstimate(
            quoteId = o.str("quoteId").orEmpty(),
            expiresAt = RideRules.instant(o.str("expiresAt")),
            routeKm = o.double("routeKm") ?: 0.0,
            routeMin = o.int("routeMin") ?: 0,
            options = o.array("options").orEmpty().mapNotNull { el ->
                val v = el as? JsonObject ?: return@mapNotNull null
                QuickOption(
                    vehicleType = VehicleType.fromKey(v.str("vehicleType")) ?: return@mapNotNull null,
                    farePaise = v.int("farePaise") ?: return@mapNotNull null,
                    pilotsNearby = v.int("pilotsNearby") ?: 0,
                    etaPickupMin = v.int("etaPickupMin") ?: 0,
                )
            },
        )
    }
}

data class QuickPoint(val name: String, val lat: Double?, val lng: Double?)

data class QuickRequest(
    val id: Long,
    /** ride or parcel. */
    val kind: String,
    /** searching, accepted, arrived_pickup, in_progress, arrived_drop, completed, cancelled or expired. */
    val status: String,
    val pickup: QuickPoint,
    val drop: QuickPoint,
    val vehicleType: VehicleType?,
    val estKm: Double,
    val estMin: Int,
    val farePaise: Int,
    val waitPaise: Int,
    val totalPaise: Int,
    /** cash or upi_qr. */
    val paymentMethod: String,
    val createdAt: Instant?,
    val acceptedAt: Instant?,
    val arrivedAt: Instant?,
    val startedAt: Instant?,
    val completedAt: Instant?,
    val cancelledBy: String?,
    val cancelReason: String?,
    val isRequester: Boolean,
    val isPilot: Boolean,
    val pilotId: String?,
    val pilotName: String?,
    val passengerName: String?,
    val vehicle: RideVehicle?,
    val pilotPosition: PilotPosition?,
    /** Parcels only: what is sent and to whom. */
    val parcel: ParcelInfo? = null,
    /** Once completed: what is due or paid. */
    val payment: QuickPayment? = null,
) {
    val isParcel: Boolean get() = kind == "parcel"

    val isOpen: Boolean get() = status in QuickRules.OPEN
    val isOnTrip: Boolean get() = status in QuickRules.ACTIVE

    companion object {
        fun from(o: JsonObject): QuickRequest {
            fun point(key: String) = o.obj(key).let { p -> QuickPoint(p?.str("name").orEmpty(), p?.double("lat"), p?.double("lng")) }
            return QuickRequest(
                id = o.long("id") ?: 0,
                kind = o.str("kind") ?: "ride",
                status = o.str("status") ?: "searching",
                pickup = point("pickup"),
                drop = point("drop"),
                vehicleType = VehicleType.fromKey(o.str("vehicleType")),
                estKm = o.double("estKm") ?: 0.0,
                estMin = o.int("estMin") ?: 0,
                farePaise = o.int("farePaise") ?: 0,
                waitPaise = o.int("waitPaise") ?: 0,
                totalPaise = o.int("totalPaise") ?: o.int("farePaise") ?: 0,
                paymentMethod = o.str("paymentMethod") ?: "cash",
                createdAt = RideRules.instant(o.str("createdAt")),
                acceptedAt = RideRules.instant(o.str("acceptedAt")),
                arrivedAt = RideRules.instant(o.str("arrivedAt")),
                startedAt = RideRules.instant(o.str("startedAt")),
                completedAt = RideRules.instant(o.str("completedAt")),
                cancelledBy = o.str("cancelledBy"),
                cancelReason = o.str("cancelReason"),
                isRequester = o.bool("isRequester") == true,
                isPilot = o.bool("isPilot") == true,
                pilotId = o.obj("pilot")?.str("id"),
                pilotName = o.obj("pilot")?.str("name"),
                passengerName = o.obj("passenger")?.str("name"),
                vehicle = o.obj("vehicle")?.let { v ->
                    RideVehicle(v.str("type").orEmpty(), v.str("make").orEmpty(), v.str("model").orEmpty(), v.str("colour").orEmpty(), v.str("registration").orEmpty())
                },
                pilotPosition = o.obj("pilotPosition")?.let { p ->
                    val lat = p.double("lat") ?: return@let null
                    val lng = p.double("lng") ?: return@let null
                    PilotPosition(lat, lng, p.int("heading"), RideRules.instant(p.str("updatedAt")))
                },
                parcel = o.obj("parcel")?.let { p ->
                    ParcelInfo(
                        receiverName = p.str("receiverName").orEmpty(),
                        receiverPhone = p.str("receiverPhone"),
                        size = ParcelSize.fromKey(p.str("size")) ?: ParcelSize.Small,
                        weightKg = p.double("weightKg"),
                        contents = p.str("contents").orEmpty(),
                        notes = p.str("notes"),
                        pickupPhoto = p.bool("pickupPhoto") == true,
                        deliveryPhoto = p.bool("deliveryPhoto") == true,
                    )
                },
                payment = o.obj("payment")?.let { p ->
                    QuickPayment(
                        id = p.long("id") ?: return@let null,
                        amountPaise = p.int("amountPaise") ?: 0,
                        method = p.str("method") ?: "cash",
                        status = p.str("status") ?: "due",
                        collectedAt = RideRules.instant(p.str("collectedAt")),
                    )
                },
            )
        }
    }
}

enum class ParcelSize(val key: String, val label: String, val hint: String) {
    Small("small", "Small", "Documents, keys, a phone"),
    Medium("medium", "Medium", "A shoebox or a small bag"),
    Large("large", "Large", "A big box or a suitcase");

    companion object {
        fun fromKey(key: String?): ParcelSize? = entries.firstOrNull { it.key == key }
    }
}

data class ParcelInfo(
    val receiverName: String,
    /** The sender and the pilot see it; the tracking page doesn't. */
    val receiverPhone: String?,
    val size: ParcelSize,
    val weightKg: Double?,
    val contents: String,
    val notes: String?,
    val pickupPhoto: Boolean,
    val deliveryPhoto: Boolean,
)

/** Who gets the parcel, as the sender types it. */
data class ParcelReceiver(val name: String, val phone: String, val contents: String, val notes: String?)

data class QuickPayment(val id: Long, val amountPaise: Int, val method: String, val status: String, val collectedAt: Instant?) {
    val paid: Boolean get() = status == "collected"
}

/** Parcel rules shared with the portal (`quick.ts`): checked here so the sender sees the problem at once. */
object ParcelRules {
    const val MAX_WEIGHT_KG = 50.0

    /** "98765 43210", "+91 98765-43210" or "098765 43210" → "+919876543210"; null if it isn't an Indian mobile. */
    fun normalizePhone(raw: String): String? = IndianMobile.normalize(raw)

    /** Weight in kg from what was typed ("2", "1.5", "1,5"), or null if it isn't a sensible weight. */
    fun weight(text: String): Double? = text.trim().replace(',', '.').toDoubleOrNull()?.takeIf { it > 0 && it <= MAX_WEIGHT_KG }

    /** "3 kg", "1.5 kg". */
    fun kgLabel(kg: Double): String = if (kg % 1.0 == 0.0) "${kg.toInt()} kg" else String.format(java.util.Locale.US, "%.1f kg", kg)

    fun receiverProblem(name: String, phone: String, contents: String): String? = when {
        name.isBlank() -> "Add the receiver's name."
        normalizePhone(phone) == null -> "Add the receiver's 10-digit mobile number."
        contents.isBlank() -> "Say what's in the parcel."
        contents.trim().length > 200 -> "Keep the contents under 200 characters."
        else -> null
    }

    fun senderStatus(r: QuickRequest): String = when (r.status) {
        "searching" -> "Finding a pilot"
        "accepted" -> "Pilot on the way to pickup"
        "arrived_pickup" -> "Pilot is at the pickup"
        "in_progress" -> "Parcel on the way"
        "arrived_drop" -> "Pilot is at the drop"
        "completed" -> "Delivered"
        "cancelled" -> if (r.cancelledBy == "passenger") "You cancelled" else "Cancelled"
        "expired" -> "No pilot found"
        else -> r.status
    }

    fun pilotStatus(r: QuickRequest): String = when (r.status) {
        "accepted" -> "Go to pickup"
        "arrived_pickup" -> "Collect the parcel"
        "in_progress" -> "Deliver the parcel"
        "arrived_drop" -> "Hand over the parcel"
        "completed" -> "Delivered"
        "cancelled" -> "Cancelled"
        else -> r.status
    }

    /** What the sender sends the receiver. The code is after # so it never reaches a server log. */
    fun shareText(receiverName: String?, trackUrl: String?, code: String?): String = buildString {
        append("Hi${receiverName?.substringBefore(' ')?.let { " $it" } ?: ""}, a parcel is on its way to you with ByPass.")
        if (code != null) append(" Give the pilot this delivery code when it arrives: $code.")
        if (trackUrl != null) append(" Track it here: $trackUrl")
    }
}

/** A request offered to this pilot: what they need to decide, no passenger name until they accept. */
data class QuickOffer(
    val requestId: Long,
    val kind: String,
    val vehicleType: VehicleType?,
    val pickup: QuickPoint,
    val dropName: String,
    val distanceM: Int,
    val estKm: Double,
    val estMin: Int,
    val farePaise: Int,
    val paymentMethod: String,
    val expiresAt: Instant?,
) {
    companion object {
        fun from(o: JsonObject): QuickOffer? {
            val id = o.long("requestId") ?: return null
            val p = o.obj("pickup")
            return QuickOffer(
                requestId = id,
                kind = o.str("kind") ?: "ride",
                vehicleType = VehicleType.fromKey(o.str("vehicleType")),
                pickup = QuickPoint(p?.str("name").orEmpty(), p?.double("lat"), p?.double("lng")),
                dropName = o.str("dropName").orEmpty(),
                distanceM = o.int("distanceM") ?: 0,
                estKm = o.double("estKm") ?: 0.0,
                estMin = o.int("estMin") ?: 0,
                farePaise = o.int("farePaise") ?: 0,
                paymentMethod = o.str("paymentMethod") ?: "cash",
                expiresAt = RideRules.instant(o.str("expiresAt")),
            )
        }
    }
}

/** The pilot's availability as the server sees it. */
data class Availability(val state: String, val quickRide: Boolean, val parcels: Boolean) {
    val online: Boolean get() = state != "offline"

    companion object {
        fun from(o: JsonObject) = Availability(o.str("state") ?: "offline", o.bool("quickRide") == true, o.bool("parcels") == true)
    }
}

object QuickRules {
    /** Still waiting for a pilot, or on the way. */
    val OPEN = setOf("searching", "accepted", "arrived_pickup", "in_progress", "arrived_drop")
    /** A pilot is assigned and the trip isn't over. */
    val ACTIVE = setOf("accepted", "arrived_pickup", "in_progress", "arrived_drop")

    /** The pickup and the drop must be at least this far apart (same rule as the portal). */
    const val MIN_TRIP_M = 300.0

    fun tripProblem(pickup: Place?, drop: Place?): String? = when {
        pickup == null -> "Choose where to be picked up."
        drop == null -> "Choose where you're going."
        distanceM(pickup.lat, pickup.lng, drop.lat, drop.lng) < MIN_TRIP_M -> "The pickup and the drop are too close."
        else -> null
    }

    fun passengerStatus(r: QuickRequest): String = when (r.status) {
        "searching" -> "Finding a pilot"
        "accepted" -> "Pilot on the way"
        "arrived_pickup" -> "Pilot has arrived"
        "in_progress", "arrived_drop" -> "On the way"
        "completed" -> "Trip complete"
        "cancelled" -> if (r.cancelledBy == "passenger") "You cancelled" else "Cancelled"
        "expired" -> "No pilot found"
        else -> r.status
    }

    fun pilotStatus(r: QuickRequest): String = when (r.status) {
        "accepted" -> "Go to pickup"
        "arrived_pickup" -> "At pickup"
        "in_progress", "arrived_drop" -> "On trip"
        "completed" -> "Completed"
        "cancelled" -> "Cancelled"
        else -> r.status
    }

    /** The passenger can cancel until they are on board. */
    fun passengerCanCancel(r: QuickRequest): Boolean = r.status in setOf("searching", "accepted", "arrived_pickup")

    /** The pilot can cancel (with a reason) until the trip starts. */
    fun pilotCanCancel(r: QuickRequest): Boolean = r.status in setOf("accepted", "arrived_pickup")

    /** Whole seconds left on an offer, never below 0. */
    fun secondsLeft(expiresAt: Instant?, now: Instant = Instant.now()): Int =
        expiresAt?.let { Duration.between(now, it).seconds.toInt().coerceAtLeast(0) } ?: 0

    /** "850 m" or "2.4 km". */
    fun distanceLabel(m: Int): String = if (m < 1000) "$m m" else String.format(java.util.Locale.US, "%.1f km", m / 1000.0)

    fun kmLabel(km: Double): String = String.format(java.util.Locale.US, if (km < 10) "%.1f km" else "%.0f km", km)

    /** Pilots move at roughly city speed to the pickup: "about 4 min". */
    fun etaLabel(minutes: Int): String = if (minutes <= 1) "about 1 min" else "about $minutes min"

    fun distanceM(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val r = 6_371_000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
        return 2 * r * Math.asin(Math.sqrt(a))
    }
}
