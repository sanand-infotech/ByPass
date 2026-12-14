package com.urbroute.captain.data

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiFunctions
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate

/** Photo documents a driver submits. Everything except the National ID is mandatory. */
enum class DriverDocumentKind(val title: String) {
    ProfilePhoto("Profile photo"),
    DrivingLicence("Driving licence"),
    NationalId("National ID"),
    VehicleRegistration("Vehicle registration (RC)");

    val isMandatory: Boolean get() = this != NationalId
}

/**
 * Where a document is in the backend review. Verified documents are locked for the driver.
 * [Rejected] means the office refused the upload: it is not usable, so it counts as not on file and the
 * driver uploads again (the office's reason is in [DriverDocumentsSnapshot.note]).
 */
enum class DocumentReview {
    Missing, Submitted, Verified, Rejected, ChangeRequested, ChangeApproved;

    val isLocked: Boolean get() = this == Verified || this == ChangeRequested
    val isOnFile: Boolean get() = this != Missing && this != Rejected
}

/** Vehicle paperwork typed by the driver. */
data class VehicleDetails(
    val registrationNumber: String = "",
    val engineNumber: String = "",
    val model: String = "",
    val insurancePolicyNumber: String = "",
    val insurer: String = "",
    val insuranceExpiry: LocalDate? = null,
) {
    val isComplete: Boolean
        get() = listOf(registrationNumber, engineNumber, model, insurancePolicyNumber).all { it.isNotBlank() }
}

data class DriverDocumentsSnapshot(
    val reviews: Map<DriverDocumentKind, DocumentReview> = emptyMap(),
    /** Storage path for each uploaded document, keyed by kind. Used to show previews. */
    val storagePaths: Map<DriverDocumentKind, String> = emptyMap(),
    /** The reviewer's note per document (why it was rejected). Only meaningful while rejected. */
    val notes: Map<DriverDocumentKind, String> = emptyMap(),
    val vehicle: VehicleDetails? = null,
    val vehicleReview: DocumentReview = DocumentReview.Missing,
    val vehicleNote: String? = null,
    /** The vehicle the paperwork on file belongs to (`driver_vehicle_details.vehicle_id`). */
    val vehicleId: Long? = null,
    /** The driver who provided the paperwork on file (`driver_vehicle_details.driver_id`). */
    val vehicleProvidedByDriverId: Long? = null,
) {
    fun review(kind: DriverDocumentKind): DocumentReview = reviews[kind] ?: DocumentReview.Missing
    fun storagePath(kind: DriverDocumentKind): String? = storagePaths[kind]?.takeIf { it.isNotBlank() }
    fun note(kind: DriverDocumentKind): String? = notes[kind]?.takeIf { it.isNotBlank() }
    val uploaded: Set<DriverDocumentKind> get() = reviews.filterValues { it.isOnFile }.keys
}

/** Mandatory items a driver completes at first login, in order. */
enum class DriverRequirement(val title: String) {
    Signature("Digital signature"),
    ProfilePhoto("Profile photo"),
    DrivingLicence("Driving licence"),
    VehicleRegistration("Vehicle registration (RC)"),
    VehicleDetails("Vehicle & insurance details"),
}

class DocumentsApiError(message: String) : Exception(message) {
    companion object {
        fun notConnected() = DocumentsApiError("Document upload is not connected yet. Please contact your administrator.")
        fun locked() = DocumentsApiError("This document is verified and locked. Request a change first, and wait for approval.")
    }
}

/**
 * Reads and writes driver documents. Live app uses [PortalDocumentsApi]; mock/design mode
 * uses [MockDocumentsApi].
 */
interface DriverDocumentsApi {
    suspend fun fetch(driverId: Long): DriverDocumentsSnapshot
    suspend fun upload(kind: DriverDocumentKind, png: ByteArray, driverId: Long)
    suspend fun saveVehicle(details: VehicleDetails, driverId: Long)
    suspend fun requestChange(kind: DriverDocumentKind, reason: String, driverId: Long)
    suspend fun requestVehicleChange(reason: String, driverId: Long)

    companion object {
        fun create(): DriverDocumentsApi = if (DebugFlags.mockData) MockDocumentsApi() else PortalDocumentsApi()
    }
}

/**
 * Maps [DriverDocumentKind] to the portal's snake_case string.
 */
private fun DriverDocumentKind.toApiKind(): String = when (this) {
    DriverDocumentKind.ProfilePhoto -> "profile_photo"
    DriverDocumentKind.DrivingLicence -> "driving_licence"
    DriverDocumentKind.NationalId -> "national_id"
    DriverDocumentKind.VehicleRegistration -> "vehicle_registration"
}

/**
 * Maps the portal's review_status string to [DocumentReview].
 * Null / unknown → [DocumentReview.Missing].
 */
private fun String?.toDocumentReview(): DocumentReview = when (this) {
    "submitted" -> DocumentReview.Submitted
    "verified" -> DocumentReview.Verified
    "rejected" -> DocumentReview.Rejected
    "change_requested" -> DocumentReview.ChangeRequested
    "change_approved" -> DocumentReview.ChangeApproved
    else -> DocumentReview.Missing
}

/**
 * Live implementation — talks to `/api/v1/drivers/documents` and
 * `/api/v1/drivers/vehicle-details` on the portal.
 */
class PortalDocumentsApi : DriverDocumentsApi {

    override suspend fun fetch(driverId: Long): DriverDocumentsSnapshot {
        val data = PortalApiFunctions.getDriverDocuments() ?: return DriverDocumentsSnapshot()

        // Build reviews map from { reviews: { profile_photo: { review_status, ... } | null, ... } }
        val reviewsObj = data.obj("reviews") ?: JsonObject(emptyMap())
        val reviews = DriverDocumentKind.entries.associateWith { kind ->
            reviewsObj.obj(kind.toApiKind())?.str("review_status").toDocumentReview()
        }.filterValues { it != DocumentReview.Missing }

        val storagePaths = DriverDocumentKind.entries.mapNotNull { kind ->
            reviewsObj.obj(kind.toApiKind())?.str("storage_path")
                ?.takeIf { it.isNotBlank() }
                ?.let { kind to it }
        }.toMap()

        val notes = DriverDocumentKind.entries.mapNotNull { kind ->
            reviewsObj.obj(kind.toApiKind())?.str("review_note")
                ?.takeIf { it.isNotBlank() }
                ?.let { kind to it }
        }.toMap()

        // Build vehicle details from { vehicle: { ... } } if present.
        val vehicleObj = data.obj("vehicle")
        val vehicle = vehicleObj?.let {
            VehicleDetails(
                registrationNumber = it.str("registration_number") ?: "",
                engineNumber = it.str("engine_number") ?: "",
                model = it.str("model") ?: "",
                insurancePolicyNumber = it.str("insurance_policy_number") ?: "",
                insurer = it.str("insurer") ?: "",
                insuranceExpiry = runCatching {
                    it.str("insurance_expiry")?.let(LocalDate::parse)
                }.getOrNull(),
            )
        }
        val vehicleReview = vehicleObj?.str("review_status").toDocumentReview()

        return DriverDocumentsSnapshot(
            reviews = reviews,
            storagePaths = storagePaths,
            notes = notes,
            vehicle = vehicle,
            vehicleReview = vehicleReview,
            vehicleNote = vehicleObj?.str("review_note")?.takeIf { it.isNotBlank() },
            vehicleId = vehicleObj?.long("vehicle_id"),
            vehicleProvidedByDriverId = vehicleObj?.long("driver_id"),
        )
    }

    override suspend fun upload(kind: DriverDocumentKind, png: ByteArray, driverId: Long) {
        PortalApiFunctions.uploadDriverDocument(kind.toApiKind(), png)
    }

    override suspend fun saveVehicle(details: VehicleDetails, driverId: Long) {
        PortalApiFunctions.saveVehicleDetails(
            registrationNumber = details.registrationNumber,
            engineNumber = details.engineNumber,
            model = details.model,
            insurancePolicyNumber = details.insurancePolicyNumber,
            insurer = details.insurer.takeIf { it.isNotBlank() },
            insuranceExpiry = details.insuranceExpiry?.toString(),
        )
    }

    override suspend fun requestChange(kind: DriverDocumentKind, reason: String, driverId: Long) {
        PortalApiFunctions.requestDocumentChange(kind.toApiKind(), reason)
    }

    override suspend fun requestVehicleChange(reason: String, driverId: Long) {
        PortalApiFunctions.requestVehicleDetailsChange(reason)
    }
}

/** Design mode: profile photo verified, licence submitted, RC and vehicle missing, so every state shows. */
class MockDocumentsApi : DriverDocumentsApi {
    private var snapshot = DriverDocumentsSnapshot(
        reviews = mapOf(
            DriverDocumentKind.ProfilePhoto to DocumentReview.Verified,
            DriverDocumentKind.DrivingLicence to DocumentReview.Submitted,
            DriverDocumentKind.NationalId to DocumentReview.Rejected,
        ),
        notes = mapOf(DriverDocumentKind.NationalId to "The photo is blurry. Upload a clear photo of the whole card."),
    )

    override suspend fun fetch(driverId: Long) = snapshot

    override suspend fun upload(kind: DriverDocumentKind, png: ByteArray, driverId: Long) {
        if (snapshot.review(kind).isLocked) throw DocumentsApiError.locked()
        // A new upload starts a fresh review, so the previous rejection reason no longer applies.
        snapshot = snapshot.copy(reviews = snapshot.reviews + (kind to DocumentReview.Submitted), notes = snapshot.notes - kind)
    }

    override suspend fun saveVehicle(details: VehicleDetails, driverId: Long) {
        if (snapshot.vehicleReview.isLocked) throw DocumentsApiError.locked()
        snapshot = snapshot.copy(vehicle = details, vehicleReview = DocumentReview.Submitted)
    }

    override suspend fun requestChange(kind: DriverDocumentKind, reason: String, driverId: Long) {
        snapshot = snapshot.copy(reviews = snapshot.reviews + (kind to DocumentReview.ChangeRequested))
    }

    override suspend fun requestVehicleChange(reason: String, driverId: Long) {
        snapshot = snapshot.copy(vehicleReview = DocumentReview.ChangeRequested)
    }
}
