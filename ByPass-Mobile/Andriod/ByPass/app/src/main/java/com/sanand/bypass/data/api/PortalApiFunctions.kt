package com.sanand.bypass.data.api

import android.util.Base64
import com.sanand.bypass.data.BackendDate
import com.sanand.bypass.data.OpenTrip
import com.sanand.bypass.data.PullDraft
import com.sanand.bypass.data.PullEvent
import com.sanand.bypass.data.array
import com.sanand.bypass.data.bool
import com.sanand.bypass.data.long
import com.sanand.bypass.data.mobility.City
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.data.mobility.OnboardingDraft
import com.sanand.bypass.data.mobility.DocumentKind
import com.sanand.bypass.data.mobility.PilotApplication
import com.sanand.bypass.data.mobility.PilotDetailsDraft
import com.sanand.bypass.data.mobility.PilotRules
import com.sanand.bypass.data.model.DbDriver
import com.sanand.bypass.data.model.DbUser
import com.sanand.bypass.data.model.LatLon
import com.sanand.bypass.data.model.Trip
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.pullUniqueIdentifier
import com.sanand.bypass.data.str
import com.sanand.bypass.data.support.ProfileChangeRequest
import com.sanand.bypass.data.support.ProfileField
import com.sanand.bypass.data.support.SupportBackend
import com.sanand.bypass.data.support.SupportMessage
import com.sanand.bypass.data.support.SupportTicket
import com.sanand.bypass.data.support.SupportTicketDraft
import com.sanand.bypass.data.support.TicketStatus
import com.sanand.bypass.ui.run.RoutePoint
import com.sanand.bypass.ui.run.TripPatch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.time.Instant

/**
 * Centralized API functions connecting the Android ByPass app to `ByPass-Portal`.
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

    // ---------------------------------------------------------------------
    // Pilot and passenger accounts (/api/v1/mobility/*)
    // ---------------------------------------------------------------------

    suspend fun getMobilityMe(): MobilityMe = mobilityMe(PortalApiClient.get(ApiEndpoints.mobilityMe))

    suspend fun getMobilityCities(): List<City> =
        (PortalApiClient.get(ApiEndpoints.mobilityCities) as? JsonArray).orEmpty().mapNotNull { el ->
            val c = el as? JsonObject ?: return@mapNotNull null
            val id = c.long("id") ?: return@mapNotNull null
            City(id, c.str("name") ?: return@mapNotNull null, c.str("state"))
        }

    /** First sign-up: creates the account and its roles. Returns the new `me`. */
    suspend fun mobilityOnboard(draft: OnboardingDraft): MobilityMe = mobilityMe(
        PortalApiClient.post(
            ApiEndpoints.mobilityOnboarding,
            buildJsonObject {
                put("name", draft.name.trim())
                put("mobile", draft.mobile.trim())
                draft.cityId?.let { put("cityId", it) }
                draft.emergencyName?.trim()?.takeIf { it.isNotEmpty() }?.let { put("emergencyName", it) }
                draft.emergencyPhone?.trim()?.takeIf { it.isNotEmpty() }?.let { put("emergencyPhone", it) }
                put("roles", JsonArray(draft.roles.sortedBy { it.ordinal }.map { JsonPrimitive(it.key) }))
            },
        ),
    )

    suspend fun mobilityAddRole(role: MobilityRole): MobilityMe = mobilityMe(
        PortalApiClient.post(ApiEndpoints.mobilityRoles, buildJsonObject { put("role", role.key) }),
    )

    /** Sends only the fields that are not null. */
    suspend fun mobilityUpdateProfile(
        name: String? = null,
        mobile: String? = null,
        cityId: Long? = null,
        emergencyName: String? = null,
        emergencyPhone: String? = null,
    ): MobilityMe = mobilityMe(
        PortalApiClient.patch(
            ApiEndpoints.mobilityProfile,
            buildJsonObject {
                name?.let { put("name", it.trim()) }
                mobile?.let { put("mobile", it.trim()) }
                cityId?.let { put("cityId", it) }
                emergencyName?.let { put("emergencyName", it.trim()) }
                emergencyPhone?.let { put("emergencyPhone", it.trim()) }
            },
        ),
    )

    // Pilot application (/api/v1/mobility/pilot/*)

    suspend fun getPilotApplication(): PilotApplication = pilotApplication(PortalApiClient.get(ApiEndpoints.mobilityPilot))

    suspend fun savePilotDetails(d: PilotDetailsDraft): PilotApplication = pilotApplication(
        PortalApiClient.post(
            ApiEndpoints.mobilityPilotOnboarding,
            buildJsonObject {
                put("licenceNumber", PilotRules.normalizeLicence(d.licenceNumber))
                put("licenceExpiry", PilotRules.parseDate(d.licenceExpiry) ?: d.licenceExpiry)
                put("vehicle", buildJsonObject {
                    put("type", d.type.key)
                    put("make", d.make.trim())
                    put("model", d.model.trim())
                    put("colour", d.colour.trim())
                    put("registration", PilotRules.normalizeRegistration(d.registration))
                    put("seats", d.seats)
                })
            },
        )
    )

    /** Asks for a signed upload URL, uploads the PNG there, then records it on the application. */
    suspend fun uploadPilotDocument(kind: DocumentKind, png: ByteArray): PilotApplication {
        val slot = PortalApiClient.post(
            ApiEndpoints.mobilityPilotUpload,
            buildJsonObject {
                put("kind", kind.key)
                put("contentType", "image/png")
            },
        ) as? JsonObject ?: throw PortalApiException(500, "invalid_response", "Could not prepare the upload.")
        val url = slot.str("uploadUrl") ?: throw PortalApiException(500, "invalid_response", "Could not prepare the upload.")
        val path = slot.str("path") ?: throw PortalApiException(500, "invalid_response", "Could not prepare the upload.")
        PortalApiClient.uploadToSignedUrl(url, png, "image/png")
        return pilotApplication(
            PortalApiClient.post(
                ApiEndpoints.mobilityPilotDocuments,
                buildJsonObject {
                    put("kind", kind.key)
                    put("path", path)
                },
            )
        )
    }

    suspend fun submitPilotApplication(): PilotApplication = pilotApplication(PortalApiClient.post(ApiEndpoints.mobilityPilotSubmit))

    private fun pilotApplication(data: kotlinx.serialization.json.JsonElement?): PilotApplication =
        PilotApplication.from(data as? JsonObject ?: throw PortalApiException(500, "invalid_response", "Empty pilot response"))

    private fun mobilityMe(data: kotlinx.serialization.json.JsonElement?): MobilityMe =
        MobilityMe.from(data as? JsonObject ?: throw PortalApiException(500, "invalid_response", "Empty account response"))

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
