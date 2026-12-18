package com.sanand.bypass.data.mobility

import android.content.Context
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.data.SupabaseProvider
import com.sanand.bypass.data.api.ApiEndpoints
import com.sanand.bypass.data.api.PortalApiClient
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.array
import com.sanand.bypass.data.double
import com.sanand.bypass.data.int
import com.sanand.bypass.data.long
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.LocalDate

/**
 * Shared rides: the portal API for everything except the pilot's location ping and the passenger's live view of
 * it, which go straight to Supabase (`mobility.ping`, view `mobility.pilot_position`) with the user's own session.
 */
object RideApi {
    private fun obj(data: JsonElement?): JsonObject = data as? JsonObject ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
    private fun rides(data: JsonElement?): List<Ride> = obj(data).array("rides")?.mapNotNull { (it as? JsonObject)?.let(Ride::from) }.orEmpty()
    private fun ride(data: JsonElement?): Ride = Ride.from(obj(data))

    private fun place(p: Place) = buildJsonObject {
        put("lat", p.lat)
        put("lng", p.lng)
        put("name", p.name.take(200))
    }

    // Pilot ---------------------------------------------------------------------------------------------

    suspend fun quote(from: Place, to: Place, departAt: Instant): RideQuote = RideQuote.from(
        obj(
            PortalApiClient.post(
                ApiEndpoints.mobilityRideQuote,
                buildJsonObject {
                    put("from", place(from))
                    put("to", place(to))
                    put("departAt", departAt.toString())
                },
            ),
        ),
    )

    suspend fun publish(quote: RideQuote, departAt: Instant, seats: Int, pricePerSeatPaise: Int, notes: String?): Ride = ride(
        PortalApiClient.post(
            ApiEndpoints.mobilityRides,
            buildJsonObject {
                put("quoteId", quote.quoteId)
                put("departAt", departAt.toString())
                put("seats", seats)
                put("pricePerSeatPaise", pricePerSeatPaise)
                notes?.trim()?.takeIf { it.isNotEmpty() }?.let { put("notes", it) }
            },
        ),
    )

    suspend fun myRides(): List<Ride> = rides(PortalApiClient.get(ApiEndpoints.mobilityMyRides))

    suspend fun start(rideId: Long): Ride = ride(PortalApiClient.post(ApiEndpoints.mobilityRide(rideId, "start")))

    suspend fun cancelRide(rideId: Long, reason: String): Ride =
        ride(PortalApiClient.post(ApiEndpoints.mobilityRide(rideId, "cancel"), buildJsonObject { put("reason", reason.trim()) }))

    suspend fun pickup(bookingId: Long, otp: String): Ride =
        ride(PortalApiClient.post(ApiEndpoints.mobilityBooking(bookingId, "pickup"), buildJsonObject { put("otp", otp) }))

    suspend fun drop(bookingId: Long): Ride = ride(PortalApiClient.post(ApiEndpoints.mobilityBooking(bookingId, "drop")))

    suspend fun noShow(bookingId: Long): Ride = ride(PortalApiClient.post(ApiEndpoints.mobilityBooking(bookingId, "no-show")))

    /** Sends the pilot's position. Called every few seconds while a ride is under way. */
    suspend fun ping(lat: Double, lng: Double, heading: Int?, speedKmh: Double?, accuracyM: Double?) {
        SupabaseProvider.client.postgrest.rpc(
            "ping",
            buildJsonObject {
                put("p_lat", lat)
                put("p_lng", lng)
                heading?.let { put("p_heading", it) }
                speedKmh?.let { put("p_speed_kmh", it) }
                accuracyM?.let { put("p_accuracy_m", it) }
            },
        ) { schema = "mobility" }
    }

    // Passenger -----------------------------------------------------------------------------------------

    suspend fun search(from: Place, to: Place, date: LocalDate, seats: Int): List<Ride> = rides(
        PortalApiClient.get(
            ApiEndpoints.mobilityRideSearch,
            mapOf(
                "fromLat" to from.lat.toString(),
                "fromLng" to from.lng.toString(),
                "toLat" to to.lat.toString(),
                "toLng" to to.lng.toString(),
                "date" to date.toString(),
                "seats" to seats.toString(),
            ),
        ),
    )

    suspend fun book(rideId: Long, seats: Int, paymentMethod: String): Ride {
        val o = obj(
            PortalApiClient.post(
                ApiEndpoints.mobilityRide(rideId, "book"),
                buildJsonObject {
                    put("seats", seats)
                    put("paymentMethod", paymentMethod)
                },
            ),
        )
        val bookingId = o.long("bookingId")
        val otp = o.str("otp")
        if (bookingId != null && otp != null) RideCodeStore.save(bookingId, otp)
        return Ride.from(o.obj("ride") ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again."))
    }

    suspend fun myBookings(): List<Ride> = rides(PortalApiClient.get(ApiEndpoints.mobilityMyBookings))

    suspend fun get(rideId: Long): Ride = ride(PortalApiClient.get(ApiEndpoints.mobilityRide(rideId)))

    suspend fun cancelBooking(bookingId: Long, reason: String? = null): Ride = ride(
        PortalApiClient.post(
            ApiEndpoints.mobilityBooking(bookingId, "cancel"),
            buildJsonObject { reason?.trim()?.takeIf { it.isNotEmpty() }?.let { put("reason", it) } },
        ),
    )

    /** A new pickup code (lost or locked). Stored on this phone like the first one. */
    suspend fun newCode(bookingId: Long): String {
        val code = obj(PortalApiClient.post(ApiEndpoints.mobilityBooking(bookingId, "otp"))).str("otp")
            ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
        RideCodeStore.save(bookingId, code)
        return code
    }

    /** Where the pilot is now, while the caller's ride is under way (RLS hides it otherwise). */
    suspend fun pilotPosition(pilotId: String): PilotPosition? {
        val rows = SupabaseProvider.client.postgrest.from("mobility", "pilot_position")
            .select { filter { eq("account_id", pilotId) } }
            .decodeAs<JsonArray>()
        val row = rows.firstOrNull() as? JsonObject ?: return null
        return PilotPosition(
            lat = row.double("lat") ?: return null,
            lng = row.double("lng") ?: return null,
            heading = row.int("heading"),
            updatedAt = RideRules.instant(row.str("updated_at")),
        )
    }

    // Places --------------------------------------------------------------------------------------------

    suspend fun searchPlaces(query: String, near: Place? = null): List<Place> = obj(
        PortalApiClient.get(
            ApiEndpoints.mobilityPlaceSearch,
            mapOf("q" to query.trim(), "lat" to near?.lat?.toString(), "lng" to near?.lng?.toString()),
        ),
    ).array("places")?.mapNotNull { (it as? JsonObject)?.let(Place::from) }.orEmpty()

    suspend fun placeAt(lat: Double, lng: Double): Place? = obj(
        PortalApiClient.get(ApiEndpoints.mobilityPlaceReverse, mapOf("lat" to lat.toString(), "lng" to lng.toString())),
    ).obj("place")?.let(Place::from)
}

/**
 * The 4-digit pickup code of each booking on this phone. The server keeps only a hash, so the code shown at
 * booking (or from "Get a new code") is kept here until the trip ends. Cleared on sign-out.
 */
object RideCodeStore {
    private const val PREFS = "ride_codes"
    private val prefs get() = ByPassApp.instance.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(bookingId: Long): String? = prefs.getString(bookingId.toString(), null)

    fun save(bookingId: Long, code: String) = prefs.edit().putString(bookingId.toString(), code).apply()

    fun forget(bookingId: Long) = prefs.edit().remove(bookingId.toString()).apply()

    /** Quick-ride pickup codes, kept apart from booking codes. */
    fun loadRequest(requestId: Long): String? = prefs.getString("request-$requestId", null)

    fun saveRequest(requestId: Long, code: String) = prefs.edit().putString("request-$requestId", code).apply()

    fun forgetRequest(requestId: Long) = prefs.edit().remove("request-$requestId").apply()

    /** Parcels: the receiver's delivery code and the tracking link, kept on the sender's phone until delivered. */
    fun loadDrop(requestId: Long): String? = prefs.getString("drop-$requestId", null)

    fun saveDrop(requestId: Long, code: String) = prefs.edit().putString("drop-$requestId", code).apply()

    fun loadTrack(requestId: Long): String? = prefs.getString("track-$requestId", null)

    fun saveTrack(requestId: Long, url: String) = prefs.edit().putString("track-$requestId", url).apply()

    fun forgetParcel(requestId: Long) = prefs.edit().remove("drop-$requestId").remove("track-$requestId").apply()

    fun clear() = prefs.edit().clear().apply()
}
