package com.sanand.bypass.data.mobility

import com.sanand.bypass.data.api.ApiEndpoints
import com.sanand.bypass.data.api.PortalApiClient
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.array
import com.sanand.bypass.data.int
import com.sanand.bypass.data.long
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Quick rides through the portal API. The pilot's position still goes straight to Supabase ([RideApi.ping]). */
object QuickApi {
    private fun obj(data: JsonElement?): JsonObject = data as? JsonObject ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
    private fun request(data: JsonElement?): QuickRequest = QuickRequest.from(obj(data))

    private fun place(p: Place) = buildJsonObject {
        put("lat", p.lat)
        put("lng", p.lng)
        put("name", p.name.take(200))
    }

    // Passenger -----------------------------------------------------------------------------------------

    /** Prices for a ride, or for a parcel of [size] and [weightKg] (only pilots who take parcels count). */
    suspend fun estimate(pickup: Place, drop: Place, size: ParcelSize? = null, weightKg: Double? = null): QuickEstimate = QuickEstimate.from(
        obj(
            PortalApiClient.post(
                ApiEndpoints.mobilityEstimate,
                buildJsonObject {
                    put("pickup", place(pickup))
                    put("drop", place(drop))
                    if (size != null && weightKg != null) {
                        put("kind", "parcel")
                        put("parcel", buildJsonObject { put("size", size.key); put("weightKg", weightKg) })
                    }
                },
            ),
        ),
    )

    /**
     * Creates the request. The codes are kept on this phone only (the server keeps hashes): the pickup code, and for
     * a parcel the receiver's delivery code and the tracking link to send them.
     */
    suspend fun request(quoteId: String, vehicleType: VehicleType, paymentMethod: String, receiver: ParcelReceiver? = null): QuickRequest {
        val o = obj(
            PortalApiClient.post(
                ApiEndpoints.mobilityRequests,
                buildJsonObject {
                    put("quoteId", quoteId)
                    put("vehicleType", vehicleType.key)
                    put("paymentMethod", paymentMethod)
                    if (receiver != null) {
                        put(
                            "parcel",
                            buildJsonObject {
                                put("receiverName", receiver.name.trim().take(80))
                                put("receiverPhone", ParcelRules.normalizePhone(receiver.phone) ?: receiver.phone)
                                put("contents", receiver.contents.trim().take(200))
                                receiver.notes?.trim()?.takeIf { it.isNotEmpty() }?.let { put("notes", it.take(300)) }
                            },
                        )
                    }
                },
            ),
        )
        val r = QuickRequest.from(o.obj("request") ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again."))
        o.str("pickupOtp")?.let { RideCodeStore.saveRequest(r.id, it) }
        o.str("dropOtp")?.let { RideCodeStore.saveDrop(r.id, it) }
        o.str("trackUrl")?.let { RideCodeStore.saveTrack(r.id, it) }
        return r
    }

    /** The caller's open request (as passenger or pilot), or null. */
    suspend fun active(): QuickRequest? = obj(PortalApiClient.get(ApiEndpoints.mobilityActiveRequest)).obj("request")?.let(QuickRequest::from)

    suspend fun get(id: Long): QuickRequest = request(PortalApiClient.get(ApiEndpoints.mobilityRequest(id)))

    suspend fun cancel(id: Long, reason: String? = null): QuickRequest = request(
        PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "cancel"), buildJsonObject { reason?.trim()?.takeIf { it.isNotEmpty() }?.let { put("reason", it) } }),
    )

    /**
     * A new code (lost or locked), at most 3 a trip. Before pickup it's the pickup code; once a parcel is on its way
     * it's the receiver's delivery code (the server decides, [delivery] only says where to keep it).
     */
    suspend fun newCode(id: Long, delivery: Boolean = false): String {
        val code = obj(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "otp"))).str("otp")
            ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
        if (delivery) {
            RideCodeStore.saveDrop(id, code)
            // The old link carries the old code after #: keep the link, swap the code.
            RideCodeStore.loadTrack(id)?.let { RideCodeStore.saveTrack(id, it.substringBefore('#') + "#code=" + code) }
        } else {
            RideCodeStore.saveRequest(id, code)
        }
        return code
    }

    /** A 10-minute link to a parcel photo ("pickup_photo" or "delivery_photo"), for the sender or the pilot. */
    suspend fun photoUrl(id: Long, kind: String): String =
        obj(PortalApiClient.get(ApiEndpoints.mobilityRequest(id, "media"), mapOf("kind" to kind))).str("url")
            ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")

    // Pilot ---------------------------------------------------------------------------------------------

    suspend fun currentAvailability(): Availability = Availability.from(obj(PortalApiClient.get(ApiEndpoints.mobilityAvailability)))

    suspend fun availability(online: Boolean? = null, quickRide: Boolean? = null, parcels: Boolean? = null): Availability = Availability.from(
        obj(
            PortalApiClient.patch(
                ApiEndpoints.mobilityAvailability,
                buildJsonObject {
                    online?.let { put("online", it) }
                    quickRide?.let { put("quickRide", it) }
                    parcels?.let { put("parcels", it) }
                },
            ),
        ),
    )

    suspend fun offers(): List<QuickOffer> =
        obj(PortalApiClient.get(ApiEndpoints.mobilityOffers)).array("offers").orEmpty().mapNotNull { (it as? JsonObject)?.let(QuickOffer::from) }

    suspend fun accept(id: Long): QuickRequest = request(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "accept")))

    suspend fun reject(id: Long) {
        PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "reject"), buildJsonObject {})
    }

    suspend fun arrived(id: Long): QuickRequest = request(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "arrived")))

    /** Parcels: the pilot reached the drop (checked against their last position). */
    suspend fun arrivedDrop(id: Long): QuickRequest = request(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "arrived-drop")))

    /**
     * Uploads a parcel photo ("pickup_photo" at the pickup, "delivery_photo" at the drop) through a one-time link and
     * returns its path for [start] or [complete].
     */
    suspend fun uploadPhoto(id: Long, kind: String, png: ByteArray): String {
        val o = obj(
            PortalApiClient.post(
                ApiEndpoints.mobilityRequest(id, "media"),
                buildJsonObject { put("kind", kind); put("contentType", "image/png") },
            ),
        )
        val path = o.str("path") ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
        val url = o.str("uploadUrl") ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
        PortalApiClient.uploadToSignedUrl(url, png, "image/png")
        return path
    }

    /** Throws [WrongCode] for a wrong code, so the screen can say how many tries are left. Parcels need [photoPath]. */
    suspend fun start(id: Long, otp: String, photoPath: String? = null): QuickRequest = try {
        request(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "start"), buildJsonObject { put("otp", otp); photoPath?.let { put("photoPath", it) } }))
    } catch (e: PortalApiException) {
        if (e.code == "otp_incorrect") throw WrongCode(e.message, e.details?.int("attemptsLeft")) else throw e
    }

    /**
     * Ends the trip at the drop; a parcel needs the receiver's code and the delivery photo. Returns the trip and the
     * payment now due. Throws [WrongCode] for a wrong delivery code.
     */
    suspend fun complete(id: Long, otp: String? = null, photoPath: String? = null): Pair<QuickRequest, Long?> {
        val o = try {
            obj(
                PortalApiClient.post(
                    ApiEndpoints.mobilityRequest(id, "complete"),
                    buildJsonObject { otp?.let { put("otp", it) }; photoPath?.let { put("photoPath", it) } },
                ),
            )
        } catch (e: PortalApiException) {
            if (e.code == "otp_incorrect") throw WrongCode(e.message, e.details?.int("attemptsLeft")) else throw e
        }
        val r = QuickRequest.from(o.obj("request") ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again."))
        return r to o.long("paymentId")
    }

    // Push ----------------------------------------------------------------------------------------------

    suspend fun savePushToken(token: String) {
        PortalApiClient.post(ApiEndpoints.mobilityPushToken, buildJsonObject { put("token", token); put("platform", "android") })
    }

    suspend fun removePushToken(token: String) {
        PortalApiClient.delete(ApiEndpoints.mobilityPushToken, buildJsonObject { put("token", token); put("platform", "android") })
    }
}

class WrongCode(message: String, val attemptsLeft: Int?) : Exception(message)
