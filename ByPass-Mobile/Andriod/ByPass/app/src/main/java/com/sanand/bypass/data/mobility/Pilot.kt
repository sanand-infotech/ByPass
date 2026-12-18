package com.sanand.bypass.data.mobility

import com.sanand.bypass.data.array
import com.sanand.bypass.data.bool
import com.sanand.bypass.data.long
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate

/**
 * A pilot's application (`/api/v1/mobility/pilot`): licence, vehicle and the four documents Super Admin checks.
 * Kept free of Android types so the rules can be unit-tested. The portal and database check everything again.
 */

enum class VehicleType(val key: String, val label: String, val maxSeats: Int, val defaultSeats: Int) {
    Bike("bike", "Bike", 1, 1),
    Auto("auto", "Auto", 3, 3),
    Car("car", "Car", 7, 4);

    companion object {
        fun fromKey(key: String?): VehicleType? = entries.firstOrNull { it.key == key }
    }
}

enum class DocumentKind(val key: String, val label: String, val hint: String, val forVehicle: Boolean) {
    DrivingLicence("driving_licence", "Driving licence", "Front of your licence, with your photo and number.", false),
    Photo("photo", "Your photo", "A clear photo of your face, like a passport photo.", false),
    VehicleRc("vehicle_rc", "Vehicle RC", "The registration certificate of this vehicle.", true),
    Insurance("insurance", "Vehicle insurance", "The page that shows the policy dates and your registration number.", true);

    companion object {
        fun fromKey(key: String?): DocumentKind? = entries.firstOrNull { it.key == key }
    }
}

data class PilotVehicle(
    val id: Long,
    val type: VehicleType,
    val make: String,
    val model: String,
    val colour: String,
    val registration: String,
    val seats: Int,
)

data class PilotDocument(
    val id: Long,
    val kind: DocumentKind,
    /** pending, approved or rejected. */
    val status: String,
    val reviewNote: String?,
)

data class PilotApplication(
    /** draft, submitted, approved or rejected. */
    val verification: String,
    val rejectionReason: String?,
    val canEdit: Boolean,
    val licenceNumber: String?,
    val licenceExpiry: String?,
    val vehicle: PilotVehicle?,
    val documents: List<PilotDocument>,
    val missing: List<DocumentKind>,
) {
    val hasDetails: Boolean get() = licenceNumber != null && vehicle != null

    /** The latest upload of each kind (the server lists newest first). */
    fun document(kind: DocumentKind): PilotDocument? = documents.firstOrNull { it.kind == kind }

    val readyToSubmit: Boolean get() = canEdit && hasDetails && missing.isEmpty()

    companion object {
        fun from(o: JsonObject): PilotApplication = PilotApplication(
            verification = o.str("verification") ?: "draft",
            rejectionReason = o.str("rejectionReason"),
            canEdit = o.bool("canEdit") == true,
            licenceNumber = o.str("licenceNumber"),
            licenceExpiry = o.str("licenceExpiry"),
            vehicle = o.obj("vehicle")?.let { v ->
                val type = VehicleType.fromKey(v.str("type")) ?: return@let null
                PilotVehicle(
                    id = v.long("id") ?: return@let null,
                    type = type,
                    make = v.str("make").orEmpty(),
                    model = v.str("model").orEmpty(),
                    colour = v.str("colour").orEmpty(),
                    registration = v.str("registration").orEmpty(),
                    seats = (v.long("seats") ?: type.defaultSeats.toLong()).toInt(),
                )
            },
            documents = o.array("documents").orEmpty().mapNotNull { el ->
                val d = el as? JsonObject ?: return@mapNotNull null
                PilotDocument(
                    id = d.long("id") ?: return@mapNotNull null,
                    kind = DocumentKind.fromKey(d.str("kind")) ?: return@mapNotNull null,
                    status = d.str("status") ?: "pending",
                    reviewNote = d.str("reviewNote"),
                )
            },
            missing = o.array("missing").orEmpty().mapNotNull { DocumentKind.fromKey((it as? kotlinx.serialization.json.JsonPrimitive)?.content) },
        )
    }
}

/** What the licence and vehicle form sends. */
data class PilotDetailsDraft(
    val licenceNumber: String,
    val licenceExpiry: String,
    val type: VehicleType,
    val make: String,
    val model: String,
    val colour: String,
    val registration: String,
    val seats: Int,
)

/** Same rules as the portal (`pilotOnboardingSchema`). Each returns the first problem, or null. */
object PilotRules {
    fun normalizeLicence(raw: String): String = raw.uppercase().replace(Regex("[^A-Z0-9-]"), "")
    fun normalizeRegistration(raw: String): String = raw.uppercase().replace(Regex("[^A-Z0-9]"), "")

    /** `dd/mm/yyyy`, `dd-mm-yyyy` or `yyyy-mm-dd` → `yyyy-mm-dd`, or null. */
    fun parseDate(raw: String): String? {
        val t = raw.trim()
        Regex("^(\\d{4})-(\\d{2})-(\\d{2})$").matchEntire(t)?.let { m ->
            return runCatching { LocalDate.of(m.groupValues[1].toInt(), m.groupValues[2].toInt(), m.groupValues[3].toInt()).toString() }.getOrNull()
        }
        Regex("^(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})$").matchEntire(t)?.let { m ->
            return runCatching { LocalDate.of(m.groupValues[3].toInt(), m.groupValues[2].toInt(), m.groupValues[1].toInt()).toString() }.getOrNull()
        }
        return null
    }

    fun problem(d: PilotDetailsDraft, today: LocalDate): String? {
        val expiry = parseDate(d.licenceExpiry)
        return when {
            !Regex("^[A-Z0-9-]{8,20}$").matches(normalizeLicence(d.licenceNumber)) -> "Enter the licence number as printed on your licence."
            expiry == null -> "Enter the licence expiry date, like 31/12/2030."
            !LocalDate.parse(expiry).isAfter(today) -> "Your driving licence has expired."
            d.make.isBlank() -> "Enter the vehicle make, like Bajaj."
            d.model.isBlank() -> "Enter the vehicle model."
            d.colour.isBlank() -> "Enter the vehicle colour."
            !Regex("^[A-Z0-9]{6,12}$").matches(normalizeRegistration(d.registration)) -> "Enter the registration number, like GJ01AB1234."
            d.seats < 1 || d.seats > d.type.maxSeats -> "A ${d.type.label.lowercase()} can take up to ${d.type.maxSeats} ${if (d.type.maxSeats == 1) "passenger" else "passengers"}."
            else -> null
        }
    }
}
