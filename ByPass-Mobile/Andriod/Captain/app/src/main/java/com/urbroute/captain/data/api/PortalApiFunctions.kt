package com.urbroute.captain.data.api

import android.util.Base64
import com.urbroute.captain.data.BackendDate
import com.urbroute.captain.data.OpenTrip
import com.urbroute.captain.data.PullDraft
import com.urbroute.captain.data.PullEvent
import com.urbroute.captain.data.array
import com.urbroute.captain.data.bool
import com.urbroute.captain.data.model.DbDriver
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.LatLon
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.obj
import com.urbroute.captain.data.payments.ConfirmedRunItem
import com.urbroute.captain.data.payments.EarlySettlementLine
import com.urbroute.captain.data.payments.EarlySettlementRequest
import com.urbroute.captain.data.payments.EarlySettlementScope
import com.urbroute.captain.data.payments.PaymentMath
import com.urbroute.captain.data.payments.PaymentProfile
import com.urbroute.captain.data.payments.PayoutQuery
import com.urbroute.captain.data.payments.PayoutQueryDraft
import com.urbroute.captain.data.payments.SettlementBackend
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.data.pullUniqueIdentifier
import com.urbroute.captain.data.str
import com.urbroute.captain.data.support.ProfileChangeRequest
import com.urbroute.captain.data.support.ProfileField
import com.urbroute.captain.data.support.SupportBackend
import com.urbroute.captain.data.support.SupportMessage
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.SupportTicketDraft
import com.urbroute.captain.data.support.TicketStatus
import com.urbroute.captain.ui.run.RoutePoint
import com.urbroute.captain.ui.run.TripPatch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.time.Instant

/**
 * Centralized API functions connecting Android Captain to `urbanroutes-portal`.
 *
 * Every network action goes through these functions and [ApiEndpoints] so endpoints,
 * query params, or payloads can be changed in one place.
 */
object PortalApiFunctions {

    // ---------------------------------------------------------------------
    // Health & Auth Profile (/api/v1/health, /api/v1/me)
    // ---------------------------------------------------------------------

    suspend fun health(): JsonObject? =
        PortalApiClient.get(ApiEndpoints.health, requireAuth = false)?.jsonObject

    suspend fun getMe(): DbUser {
        val data = PortalApiClient.get(ApiEndpoints.me)?.jsonObject
            ?: throw PortalApiException(500, "invalid_response", "Empty /me response")
        val u = data.obj("user") ?: JsonObject(emptyMap())
        val driverObj = data.obj("driver")
        val driversList = if (driverObj != null) listOf(DbDriver.from(driverObj)) else emptyList()
        val sigList = u.array("signature")?.mapNotNull { (it as? JsonPrimitive)?.content?.toLongOrNull() }
            ?: emptyList()
        return DbUser(
            id = u["id"]?.jsonPrimitive?.content?.toLongOrNull() ?: 0L,
            uuid = u.str("authUserId"),
            email = u.str("email"),
            name = u.str("name"),
            userType = u.str("userType"),
            isActive = u.bool("isActive"),
            orgId = u["orgId"]?.jsonPrimitive?.content?.toLongOrNull()
                ?: data.obj("org")?.get("id")?.jsonPrimitive?.content?.toLongOrNull(),
            signature = sigList,
            drivers = driversList,
            mobile = u.str("mobile"),
            mustChangePassword = u.bool("mustChangePassword") == true,
        )
    }

    suspend fun updateFcmToken(token: String) {
        PortalApiClient.patch(
            ApiEndpoints.me,
            buildJsonObject { put("fcmToken", token) },
        )
    }

    suspend fun saveUserSignature(png: ByteArray) {
        PortalApiClient.patch(
            ApiEndpoints.me,
            buildJsonObject {
                put("signature", JsonArray(png.map { JsonPrimitive(it.toInt() and 0xFF) }))
            },
        )
    }

    // ---------------------------------------------------------------------
    // Trips (/api/v1/trips/*, /api/v1/declined-trips)
    // ---------------------------------------------------------------------

    suspend fun getTrips(
        scope: String? = null,
        from: String? = null,
        to: String? = null,
        statuses: List<String> = emptyList(),
        driverId: Long? = null,
        limit: Int = 100,
        offset: Int = 0,
    ): List<Trip> {
        val data = PortalApiClient.get(
            ApiEndpoints.trips,
            query = buildMap {
                scope?.let { put("scope", it) }
                from?.let { put("from", it) }
                to?.let { put("to", it) }
                if (statuses.isNotEmpty()) put("status", statuses.joinToString(","))
                driverId?.let { put("driverId", it.toString()) }
                put("limit", limit.toString())
                put("offset", offset.toString())
            },
        )?.jsonObject ?: return emptyList()
        return data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(Trip::from) }
            ?: emptyList()
    }

    suspend fun getTrip(tripId: Long): Trip? {
        val data = PortalApiClient.get(ApiEndpoints.trip(tripId))?.jsonObject ?: return null
        return Trip.from(data)
    }

    suspend fun updateTripRun(tripId: Long, patch: TripPatch) {
        val body = buildJsonObject {
            put("tripStatus", patch.tripStatus.raw)
            put("apptCompleted", patch.apptCompleted)
            put("actualTime", patch.actualTime.toJson())
            patch.mileage?.let { put("mileage", it.toJson()) }
            patch.pickupComment?.let { put("pickupComment", it) }
            patch.returnPickupComment?.let { put("returnPickupComment", it) }
            patch.dropOffComment?.let { put("dropoffComment", it) }
            patch.returnDropOffComment?.let { put("returnDropoffComment", it) }
            patch.apptSign?.let { bytes ->
                put("apptSign", JsonArray(bytes.map { JsonPrimitive(it.toInt() and 0xFF) }))
            }
            patch.returnSign?.let { bytes ->
                put("returnSign", JsonArray(bytes.map { JsonPrimitive(it.toInt() and 0xFF) }))
            }
            patch.signatureTimestamp?.let { put("signatureTimestamp", it.toJson()) }
        }
        PortalApiClient.patch(ApiEndpoints.trip(tripId), body)
    }

    suspend fun saveTripFeedback(tripId: Long, rating: Double, text: String) {
        PortalApiClient.patch(
            ApiEndpoints.trip(tripId),
            buildJsonObject {
                put(
                    "driverFeedback",
                    buildJsonObject {
                        put("rating", rating)
                        put("feedback", text)
                    },
                )
            },
        )
    }

    suspend fun getOpenTrips(limit: Int = 50): List<OpenTrip> {
        val data = PortalApiClient.get(
            ApiEndpoints.declinedTrips,
            query = mapOf("unresolved" to "true", "limit" to limit.toString()),
        )?.jsonObject ?: return emptyList()
        return data.array("items")?.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            // Portal returns `trip` (singular) whereas Postgrest returned `trips`; normalize both.
            val normalized = if (obj.containsKey("trips") || !obj.containsKey("trip")) {
                obj
            } else {
                buildJsonObject {
                    obj.forEach { (k, v) -> put(if (k == "trip") "trips" else k, v) }
                }
            }
            OpenTrip.from(normalized)
        } ?: emptyList()
    }

    suspend fun declineTrip(tripId: Long, reason: String, releaseToPool: Boolean = true) {
        PortalApiClient.post(
            ApiEndpoints.tripCancel(tripId),
            buildJsonObject {
                put("reason", reason)
                put("releaseToPool", releaseToPool)
            },
        )
    }

    /**
     * Forgot password, step 1 (POST /api/v1/drivers/password-reset). The portal checks the email belongs to an
     * active driver before Supabase sends the code; throws [PortalApiException] with code `no_account` (404)
     * or `rate_limited` (429) otherwise. No sign-in needed.
     */
    /** Sets the driver's own password and clears the first-login flag (portal POST /me/password). */
    suspend fun setOwnPassword(newPassword: String, currentPassword: String?) {
        PortalApiClient.post(
            ApiEndpoints.mePassword,
            buildJsonObject {
                put("newPassword", newPassword)
                if (currentPassword != null) put("currentPassword", currentPassword)
            },
        )
    }

    suspend fun requestPasswordReset(email: String) {
        PortalApiClient.post(
            ApiEndpoints.driverPasswordReset,
            buildJsonObject { put("email", email) },
            requireAuth = false,
        )
    }

    suspend fun claimTrip(tripId: Long) {
        PortalApiClient.post(ApiEndpoints.tripClaim(tripId), buildJsonObject {})
    }

    /**
     * Marks the passenger a no-show (POST /api/v1/trips/:id/no-show). The portal cancels the trip,
     * stamps `no_show_at`, records it in the trip history and applies the org's dispatch rule for
     * the return leg. Returns true when the return leg was cancelled as well.
     */
    suspend fun markNoShow(tripId: Long, note: String?): Boolean {
        val response = PortalApiClient.post(
            ApiEndpoints.tripNoShow(tripId),
            buildJsonObject { note?.trim()?.takeIf { it.isNotEmpty() }?.let { put("note", it.take(500)) } },
        )
        return NoShowResult.returnCancelled(response)
    }

    // ---------------------------------------------------------------------
    // GPS Breadcrumbs (/api/v1/track-record/:tripId)
    // ---------------------------------------------------------------------

    suspend fun addTrackPoint(tripId: Long, latitude: Double, longitude: Double) {
        PortalApiClient.post(
            ApiEndpoints.trackRecord(tripId),
            buildJsonObject {
                put("lat", latitude)
                put("lon", longitude)
            },
        )
    }

    suspend fun getTrackPoints(tripId: Long): List<RoutePoint> {
        val data = PortalApiClient.get(ApiEndpoints.trackRecord(tripId))?.jsonObject ?: return emptyList()
        return data.array("breadcrumbs")?.mapNotNull { el ->
            val row = el as? JsonObject ?: return@mapNotNull null
            Trip.coordinate(row.str("lat_lon"))?.let {
                RoutePoint(it.latitude, it.longitude, BackendDate.parse(row.str("created_at")))
            }
        } ?: emptyList()
    }

    // ---------------------------------------------------------------------
    // Drivers & Shifts (/api/v1/drivers/:id, /api/v1/drivers/runs)
    // ---------------------------------------------------------------------

    suspend fun updateDriverTelemetry(
        driverId: Long,
        latitude: Double,
        longitude: Double,
        speed: Double,
        onBreak: Boolean,
    ) {
        PortalApiClient.patch(
            ApiEndpoints.driver(driverId),
            buildJsonObject {
                put(
                    "lastLocation",
                    buildJsonObject {
                        put("lat", latitude)
                        put("lon", longitude)
                    },
                )
                put("speed", speed)
                put("onBreak", onBreak)
            },
        )
    }

    suspend fun setDriverOnBreak(driverId: Long, onBreak: Boolean) {
        PortalApiClient.patch(
            ApiEndpoints.driver(driverId),
            buildJsonObject { put("onBreak", onBreak) },
        )
    }

    suspend fun setDriverEvents(driverId: Long, last: String?, next: String?) {
        PortalApiClient.patch(
            ApiEndpoints.driver(driverId),
            buildJsonObject {
                put("lastEvent", last?.let(::JsonPrimitive) ?: JsonNull)
                put("nextEvent", next?.let(::JsonPrimitive) ?: JsonNull)
            },
        )
    }

    suspend fun getDriverRuns(
        limit: Int,
        start: Instant? = null,
        end: Instant? = null,
    ): List<PullEvent> {
        val data = PortalApiClient.get(
            ApiEndpoints.driverRuns,
            query = buildMap {
                put("limit", limit.toString())
                start?.let { put("from", it.toString()) }
                end?.let { put("to", it.toString()) }
            },
        )?.jsonObject ?: return emptyList()
        return data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(PullEvent::from) }
            ?: emptyList()
    }

    suspend fun recordDriverRun(driverId: Long, draft: PullDraft): PullEvent {
        val unique = pullUniqueIdentifier(driverId, draft)
        val latLon = draft.coordinate?.asText()
        val body = buildJsonObject {
            put("pullType", draft.type.raw)
            put("odometerReading", draft.odometer)
            put("time", BackendDate.timestamp(draft.time))
            put("uniqueIdentifier", unique)
            if (draft.coordinate != null) {
                put(
                    "latLon",
                    buildJsonObject {
                        put("lat", draft.coordinate.latitude)
                        put("lon", draft.coordinate.longitude)
                    },
                )
            } else {
                put("latLon", JsonNull)
            }
            put("address", draft.address?.let(::JsonPrimitive) ?: JsonNull)
        }
        val saved = PortalApiClient.post(ApiEndpoints.driverRuns, body)?.jsonObject
        return saved?.let(PullEvent::from)
            ?: PullEvent(0, draft.type, draft.time, draft.odometer, latLon, draft.address)
    }

    // ---------------------------------------------------------------------
    // Earnings, Rate Profiles, Settlements & Disputes
    // ---------------------------------------------------------------------

    suspend fun getPaymentProfiles(): List<PaymentProfile> {
        val data = PortalApiClient.get(ApiEndpoints.paymentProfiles)?.jsonObject ?: return emptyList()
        return data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(PaymentProfile::from) }
            ?: emptyList()
    }

    suspend fun getDriverRunItems(limit: Int = 500, offset: Int = 0): List<ConfirmedRunItem> =
        getDriverEarnings(limit, offset).items

    /**
     * Returns the settled [ConfirmedRunItem] and disputes for a single trip without downloading the
     * driver's full earnings history. Used by [TripEarningsDetailScreen] and post-completion refresh.
     * Returns null if the trip has not yet been settled in a pay period.
     */
    data class TripRunItemResult(
        val runItem: ConfirmedRunItem?,
        val disputes: List<com.urbroute.captain.data.payments.PayoutQuery>,
    )

    suspend fun getTripRunItem(tripId: Long): TripRunItemResult {
        val data = PortalApiClient.get(ApiEndpoints.tripRunItem(tripId))?.jsonObject
            ?: return TripRunItemResult(null, emptyList())
        val runItem = data.obj("runItem")?.let(ConfirmedRunItem::from)
        val disputes = data.array("disputes")
            ?.mapNotNull { (it as? JsonObject)?.let(com.urbroute.captain.data.payments.PayoutQuery::from) }
            ?: emptyList()
        return TripRunItemResult(runItem, disputes)
    }

    data class SettlementsBundle(
        val schedule: SettlementSchedule?,
        val earlySettlementEnabled: Boolean,
        val earlyRequests: List<EarlySettlementRequest>,
    )

    suspend fun getSettlements(): SettlementsBundle {
        val data = PortalApiClient.get(ApiEndpoints.driverSettlements)?.jsonObject
            ?: return SettlementsBundle(null, false, emptyList())
        val schedule = data.obj("schedule")?.let(SettlementSchedule::from)
        val enabled = data.bool("earlySettlementEnabled") ?: true
        val requests = data.array("earlyRequests")
            ?.mapNotNull { (it as? JsonObject)?.let(EarlySettlementRequest::from) }
            ?: emptyList()
        return SettlementsBundle(schedule, enabled, requests)
    }

    suspend fun requestEarlySettlement(
        scope: EarlySettlementScope,
        lines: List<EarlySettlementLine>,
        currency: String,
        note: String?,
    ): EarlySettlementRequest {
        val total = lines.sumOf { it.amount }
        val body = buildJsonObject {
            put("scope", scope.raw)
            put("tripIds", buildJsonArray { lines.forEach { add(JsonPrimitive(it.tripId)) } })
            put("requestedAmount", PaymentMath.toMoney(total))
            put("currency", currency)
            put("note", note?.let(::JsonPrimitive) ?: JsonNull)
            put("snapshot", SettlementBackend.earlySnapshot(lines))
        }
        val data = PortalApiClient.post(ApiEndpoints.driverSettlements, body)?.jsonObject
            ?: throw PortalApiException(500, "invalid_response", "Empty settlement response")
        return EarlySettlementRequest.from(data)
    }

    /**
     * Combined earnings fetch: run items + disputes in one API call.
     * Replaces the separate [getDriverRunItems] + [getPayoutDisputes] pair that made two calls.
     */
    data class EarningsBundle(
        val items: List<ConfirmedRunItem>,
        val disputes: List<PayoutQuery>,
    )

    suspend fun getDriverEarnings(limit: Int = 500, offset: Int = 0): EarningsBundle {
        val data = PortalApiClient.get(
            ApiEndpoints.driverEarnings,
            query = mapOf("limit" to limit.toString(), "offset" to offset.toString()),
        )?.jsonObject ?: return EarningsBundle(emptyList(), emptyList())
        val items = data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(ConfirmedRunItem::from) }
            ?: emptyList()
        val disputes = data.array("disputes")
            ?.mapNotNull { (it as? JsonObject)?.let(PayoutQuery::from) }
            ?: emptyList()
        return EarningsBundle(items, disputes)
    }

    suspend fun getPayoutDisputes(): List<PayoutQuery> {
        // Now reads from the same combined call rather than a second round-trip.
        val data = PortalApiClient.get(ApiEndpoints.driverEarnings)?.jsonObject ?: return emptyList()
        return data.array("disputes")
            ?.mapNotNull { (it as? JsonObject)?.let(PayoutQuery::from) }
            ?: emptyList()
    }

    suspend fun createPayoutDispute(draft: PayoutQueryDraft): PayoutQuery {
        val body = buildJsonObject {
            put("tripId", draft.tripId)
            put("reason", draft.reason.raw)
            put("details", draft.details?.let(::JsonPrimitive) ?: JsonNull)
            put("reportedAmount", PaymentMath.toMoney(draft.reportedAmount))
            put("reportedCurrency", draft.currency)
            put("reportedProfileId", draft.profileId?.let(::JsonPrimitive) ?: JsonNull)
            put("reportedProfileName", draft.profileName?.let(::JsonPrimitive) ?: JsonNull)
            put("confirmedAmount", draft.confirmed?.netAmount?.let(::JsonPrimitive) ?: JsonNull)
            put("confirmedRunItemId", draft.confirmed?.id?.takeIf { it > 0 }?.let(::JsonPrimitive) ?: JsonNull)
            put("snapshot", SettlementBackend.querySnapshot(draft))
        }
        val saved = PortalApiClient.post(ApiEndpoints.driverEarningsDisputes, body)?.jsonObject
        return saved?.let(PayoutQuery::from)
            ?: PayoutQuery(id = 0, tripId = draft.tripId, reason = draft.reason.raw, details = draft.details)
    }

    // ---------------------------------------------------------------------
    // Support Tickets & Profile Change Requests
    // ---------------------------------------------------------------------

    suspend fun getSupportTickets(): List<SupportTicket> {
        val data = PortalApiClient.get(ApiEndpoints.supportTickets)?.jsonObject ?: return emptyList()
        return data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(SupportBackend::ticket) }
            ?: emptyList()
    }

    suspend fun createSupportTicket(draft: SupportTicketDraft): SupportTicket {
        val body = buildJsonObject {
            put("category", draft.category.raw)
            put("subject", draft.subject)
            put("description", draft.description)
            put("tripId", draft.tripId?.let(::JsonPrimitive) ?: JsonNull)
            put("passengerId", draft.passengerId?.let(::JsonPrimitive) ?: JsonNull)
            put("details", SupportBackend.detailsJson(draft))
        }
        val data = PortalApiClient.post(ApiEndpoints.supportTickets, body)?.jsonObject
            ?: throw PortalApiException(500, "invalid_response", "Empty ticket response")
        return SupportBackend.ticket(data)
            ?: throw PortalApiException(500, "invalid_response", "Malformed ticket response")
    }

    suspend fun getSupportMessages(ticketId: Long): List<SupportMessage> {
        val data = PortalApiClient.get(ApiEndpoints.supportTicketMessages(ticketId))?.jsonObject
            ?: return emptyList()
        return data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(SupportBackend::message) }
            ?: emptyList()
    }

    suspend fun postSupportMessage(ticketId: Long, bodyText: String): SupportMessage {
        val data = PortalApiClient.post(
            ApiEndpoints.supportTicketMessages(ticketId),
            buildJsonObject { put("body", bodyText) },
        )?.jsonObject
            ?: throw PortalApiException(500, "invalid_response", "Empty message response")
        return SupportBackend.message(data)
    }

    suspend fun setSupportTicketStatus(ticketId: Long, status: TicketStatus) {
        PortalApiClient.patch(
            ApiEndpoints.supportTicket(ticketId),
            buildJsonObject { put("status", status.raw) },
        )
    }

    suspend fun getProfileChangeRequests(): List<ProfileChangeRequest> {
        val data = PortalApiClient.get(ApiEndpoints.driverProfileRequests)?.jsonObject ?: return emptyList()
        return data.array("items")
            ?.mapNotNull { (it as? JsonObject)?.let(SupportBackend::request) }
            ?: emptyList()
    }

    suspend fun submitProfileChangeRequest(
        field: ProfileField,
        current: String?,
        value: String,
        reason: String?,
    ): ProfileChangeRequest {
        val body = buildJsonObject {
            put("field", field.raw)
            put("currentValue", current?.let(::JsonPrimitive) ?: JsonNull)
            put("requestedValue", value)
            put("reason", reason?.let(::JsonPrimitive) ?: JsonNull)
        }
        val data = PortalApiClient.post(ApiEndpoints.driverProfileRequests, body)?.jsonObject
            ?: throw PortalApiException(500, "invalid_response", "Empty profile request response")
        return SupportBackend.request(data)
            ?: throw PortalApiException(500, "invalid_response", "Malformed profile request response")
    }

    // ---------------------------------------------------------------------
    // Notifications & Storage
    // ---------------------------------------------------------------------

    suspend fun sendTripNotification(
        userId: Long,
        title: String,
        message: String,
        tripId: Long?,
        userType: String? = "passenger",
    ) {
        PortalApiClient.post(
            ApiEndpoints.tripNotifications,
            buildJsonObject {
                put("userId", userId)
                put("title", title)
                put("message", message)
                if (tripId != null) put("tripId", tripId)
                put("userType", userType ?: "passenger")
            },
        )
    }

    suspend fun uploadSignature(path: String, png: ByteArray) {
        val b64 = Base64.encodeToString(png, Base64.NO_WRAP)
        PortalApiClient.post(
            ApiEndpoints.storageSignatures,
            buildJsonObject {
                put("path", path)
                put("pngBase64", b64)
            },
        )
    }

    // ---------------------------------------------------------------------
    // Driver Documents (/api/v1/drivers/documents, /api/v1/drivers/vehicle-details)
    // ---------------------------------------------------------------------

    /**
     * Fetches the authenticated driver's document review statuses and vehicle details.
     * Returns the raw `data` JSON object from the portal envelope.
     */
    suspend fun getDriverDocuments(): JsonObject? =
        PortalApiClient.get(ApiEndpoints.driverDocuments)?.jsonObject

    /**
     * Uploads a document image for the authenticated driver.
     *
     * @param kind  snake_case document kind matching the portal enum
     *              (profile_photo | driving_licence | national_id | vehicle_registration).
     * @param png   Raw PNG bytes — base64-encoded before sending.
     */
    suspend fun uploadDriverDocument(kind: String, png: ByteArray) {
        val b64 = Base64.encodeToString(png, Base64.NO_WRAP)
        PortalApiClient.post(
            ApiEndpoints.driverDocuments,
            buildJsonObject {
                put("kind", kind)
                put("pngBase64", b64)
            },
        )
    }

    /**
     * Requests a change on a verified (locked) document.
     *
     * @param kind   Document kind (snake_case).
     * @param reason Driver's reason for requesting the change.
     */
    suspend fun requestDocumentChange(kind: String, reason: String) {
        PortalApiClient.post(
            ApiEndpoints.driverDocumentChangeRequest,
            buildJsonObject {
                put("kind", kind)
                put("reason", reason)
            },
        )
    }

    /**
     * Saves vehicle paperwork for the authenticated driver.
     */
    suspend fun saveVehicleDetails(
        registrationNumber: String,
        engineNumber: String,
        model: String,
        insurancePolicyNumber: String,
        insurer: String?,
        insuranceExpiry: String?,
    ) {
        PortalApiClient.post(
            ApiEndpoints.driverVehicleDetails,
            buildJsonObject {
                put("registrationNumber", registrationNumber)
                put("engineNumber", engineNumber)
                put("model", model)
                put("insurancePolicyNumber", insurancePolicyNumber)
                put("insurer", insurer?.let(::JsonPrimitive) ?: JsonNull)
                put("insuranceExpiry", insuranceExpiry?.let(::JsonPrimitive) ?: JsonNull)
            },
        )
    }

    /**
     * Requests a change on verified vehicle details.
     */
    suspend fun requestVehicleDetailsChange(reason: String) {
        PortalApiClient.post(
            ApiEndpoints.driverVehicleChangeRequest,
            buildJsonObject { put("reason", reason) },
        )
    }

    /**
     * Returns a short-lived signed URL for a file stored in Supabase Storage,
     * proxied through the portal so the bucket stays private.
     * Returns null if the path is blank or the request fails.
     */
    suspend fun getDocumentSignedUrl(storagePath: String): String? {
        if (storagePath.isBlank()) return null
        val data = PortalApiClient.post(
            ApiEndpoints.storageDocumentUrl,
            buildJsonObject { put("path", storagePath) },
        )?.jsonObject ?: return null
        return (data["signedUrl"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }
    }

    // ---------------------------------------------------------------------
    // Maps (/api/v1/maps/*)
    // ---------------------------------------------------------------------

    suspend fun geocode(address: String): LatLon? {
        val data = PortalApiClient.get(
            ApiEndpoints.mapsGeocode,
            query = mapOf("address" to address),
        )?.jsonObject ?: return null
        val first = data.array("results")?.firstOrNull() as? JsonObject ?: return null
        val lat = first["lat"]?.jsonPrimitive?.doubleOrNull ?: return null
        val lon = first["lon"]?.jsonPrimitive?.doubleOrNull ?: return null
        return LatLon(lat, lon)
    }

    suspend fun reverseGeocode(lat: Double, lon: Double): String? {
        val data = PortalApiClient.get(
            ApiEndpoints.mapsReverseGeocode,
            query = mapOf("lat" to lat.toString(), "lon" to lon.toString()),
        )?.jsonObject ?: return null
        val first = data.array("results")?.firstOrNull() as? JsonObject ?: return null
        return first.str("formattedAddress")
    }
}
