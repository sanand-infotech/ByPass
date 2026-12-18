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

    suspend fun estimate(pickup: Place, drop: Place): QuickEstimate = QuickEstimate.from(
        obj(PortalApiClient.post(ApiEndpoints.mobilityEstimate, buildJsonObject { put("pickup", place(pickup)); put("drop", place(drop)) })),
    )

    /** Creates the request; the pickup code is kept on this phone (the server keeps only a hash). */
    suspend fun request(quoteId: String, vehicleType: VehicleType, paymentMethod: String): QuickRequest {
        val o = obj(
            PortalApiClient.post(
                ApiEndpoints.mobilityRequests,
                buildJsonObject {
                    put("quoteId", quoteId)
                    put("vehicleType", vehicleType.key)
                    put("paymentMethod", paymentMethod)
                },
            ),
        )
        val r = QuickRequest.from(o.obj("request") ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again."))
        o.str("pickupOtp")?.let { RideCodeStore.saveRequest(r.id, it) }
        return r
    }

    /** The caller's open request (as passenger or pilot), or null. */
    suspend fun active(): QuickRequest? = obj(PortalApiClient.get(ApiEndpoints.mobilityActiveRequest)).obj("request")?.let(QuickRequest::from)

    suspend fun get(id: Long): QuickRequest = request(PortalApiClient.get(ApiEndpoints.mobilityRequest(id)))

    suspend fun cancel(id: Long, reason: String? = null): QuickRequest = request(
        PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "cancel"), buildJsonObject { reason?.trim()?.takeIf { it.isNotEmpty() }?.let { put("reason", it) } }),
    )

    /** A new pickup code (lost or locked). At most 3 a trip. */
    suspend fun newCode(id: Long): String {
        val code = obj(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "otp"))).str("otp")
            ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
        RideCodeStore.saveRequest(id, code)
        return code
    }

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

    /** Throws [WrongCode] for a wrong code, so the screen can say how many tries are left. */
    suspend fun start(id: Long, otp: String): QuickRequest = try {
        request(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "start"), buildJsonObject { put("otp", otp) }))
    } catch (e: PortalApiException) {
        if (e.code == "otp_incorrect") throw WrongCode(e.message, e.details?.int("attemptsLeft")) else throw e
    }

    /** Ends the trip at the drop. Returns the trip and the payment now due. */
    suspend fun complete(id: Long): Pair<QuickRequest, Long?> {
        val o = obj(PortalApiClient.post(ApiEndpoints.mobilityRequest(id, "complete")))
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
