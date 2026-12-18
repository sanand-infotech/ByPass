package com.sanand.bypass.data.mobility

import com.sanand.bypass.data.array
import com.sanand.bypass.data.bool
import com.sanand.bypass.data.long
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import kotlinx.serialization.json.JsonObject

/**
 * Pilot and passenger accounts (the `mobility` schema), as returned by the portal's `/api/v1/mobility/me`.
 * Kept free of Android types so the rules can be unit-tested.
 */

/** What the app is showing: the office driver app, or one of the public roles. */
enum class AppMode(val key: String, val title: String, val subtitle: String) {
    Organization("organization", "Office driver", "Trips from your office"),
    Passenger("passenger", "Passenger", "Book rides and send parcels"),
    Pilot("pilot", "Pilot", "Offer rides and deliver parcels");

    companion object {
        fun fromKey(key: String?): AppMode? = entries.firstOrNull { it.key == key }
    }
}

/** A public role a person can sign up for. */
enum class MobilityRole(val key: String, val mode: AppMode) {
    Passenger("passenger", AppMode.Passenger),
    Pilot("pilot", AppMode.Pilot);

    companion object {
        fun fromKey(key: String?): MobilityRole? = entries.firstOrNull { it.key == key }
    }
}

data class RoleState(val role: MobilityRole, val status: String, val suspendedReason: String?) {
    val isActive: Boolean get() = status == "active"
    val isPending: Boolean get() = status == "pending"
    val isSuspended: Boolean get() = status == "suspended"
}

data class MobilityAccount(
    val id: String,
    val name: String,
    val email: String?,
    val mobile: String?,
    val cityId: Long?,
    val emergencyName: String?,
    val emergencyPhone: String?,
    val photoPath: String?,
    val status: String?,
    /** Set by Super Admin when the whole account is suspended. */
    val suspendedReason: String? = null,
)

data class PilotSummary(
    /** draft, submitted, approved or rejected. */
    val verification: String,
    val rejectionReason: String?,
    val quickRide: Boolean,
    val parcels: Boolean,
)

data class OrgLink(val orgId: Long, val userType: String?)

data class MobilityMe(
    val onboardingRequired: Boolean,
    val account: MobilityAccount?,
    val roles: List<RoleState>,
    val pilot: PilotSummary?,
    val organization: OrgLink?,
) {
    fun role(role: MobilityRole): RoleState? = roles.firstOrNull { it.role == role }

    /** Org drivers keep the office app. Other office users (dispatchers, admins) only get the public roles. */
    val isOrgDriver: Boolean get() = organization?.userType == "driver"

    val isSuspended: Boolean get() = account?.status == "suspended"

    /**
     * Modes shown in the role switcher. A pending pilot still gets Pilot mode (to finish setup); a suspended
     * role, or every public role of a suspended account, is hidden. Order: office, passenger, pilot.
     */
    val modes: List<AppMode>
        get() = buildList {
            if (isOrgDriver) add(AppMode.Organization)
            if (!isSuspended) MobilityRole.entries.forEach { r -> if (role(r)?.isSuspended == false) add(r.mode) }
        }

    /** Why the public roles can't be used, for the blocked screen. */
    val suspendedReason: String? get() = account?.suspendedReason ?: roles.firstNotNullOfOrNull { it.suspendedReason }

    /** Roles this login can still add. Only after onboarding, since a role needs an account. */
    val addableRoles: List<MobilityRole>
        get() = if (account == null || isSuspended) emptyList() else MobilityRole.entries.filter { role(it) == null }

    /** The mode to open: the last one used on this phone if still allowed, else the first. */
    fun startMode(saved: AppMode?): AppMode? = saved?.takeIf { it in modes } ?: modes.firstOrNull()

    companion object {
        fun from(o: JsonObject): MobilityMe = MobilityMe(
            onboardingRequired = o.bool("onboardingRequired") == true,
            account = o.obj("account")?.let { a ->
                MobilityAccount(
                    id = a.str("id").orEmpty(),
                    name = a.str("name").orEmpty(),
                    email = a.str("email"),
                    mobile = a.str("mobile"),
                    cityId = a.long("cityId"),
                    emergencyName = a.str("emergencyName"),
                    emergencyPhone = a.str("emergencyPhone"),
                    photoPath = a.str("photoPath"),
                    status = a.str("status"),
                    suspendedReason = a.str("suspendedReason"),
                )
            },
            roles = o.array("roles").orEmpty().mapNotNull { el ->
                val r = el as? JsonObject ?: return@mapNotNull null
                val role = MobilityRole.fromKey(r.str("role")) ?: return@mapNotNull null
                RoleState(role, r.str("status") ?: "pending", r.str("suspendedReason"))
            },
            pilot = o.obj("pilot")?.let { p ->
                PilotSummary(
                    verification = p.str("verification") ?: "draft",
                    rejectionReason = p.str("rejectionReason"),
                    quickRide = p.bool("quickRide") == true,
                    parcels = p.bool("parcels") == true,
                )
            },
            organization = o.obj("organization")?.let { org ->
                org.long("orgId")?.let { OrgLink(it, org.str("userType")) }
            },
        )
    }
}

data class City(val id: Long, val name: String, val state: String?) {
    val label: String get() = listOfNotNull(name, state?.takeIf { it.isNotBlank() }).joinToString(", ")
}

/** What the onboarding form sends. */
data class OnboardingDraft(
    val name: String,
    val mobile: String,
    val cityId: Long?,
    val emergencyName: String?,
    val emergencyPhone: String?,
    val roles: Set<MobilityRole>,
)

/** Same rules as the portal (`normalizeIndianMobile`), so most mistakes are caught before sending. */
object IndianMobile {
    private val pattern = Regex("^(?:\\+?91|0)?([6-9]\\d{9})$")

    /** `+91` plus 10 digits, or null when it is not an Indian mobile number. Spaces and dashes are ignored. */
    fun normalize(input: String): String? {
        val compact = input.replace(Regex("[\\s\\-()]"), "")
        return pattern.matchEntire(compact)?.groupValues?.get(1)?.let { "+91$it" }
    }

    /** `+91 98765 43210` for display; anything else is shown as stored. */
    fun format(stored: String?): String? {
        if (stored == null) return null
        val digits = normalize(stored)?.removePrefix("+91") ?: return stored
        return "+91 ${digits.take(5)} ${digits.drop(5)}"
    }
}

/** Checks the onboarding form one step at a time. Each returns the first problem, or null when it is fine. */
object OnboardingRules {
    const val NAME_MAX = 80

    fun about(name: String, mobile: String, cityId: Long?): String? {
        val n = name.trim()
        return when {
            n.length < 2 -> "Enter your full name."
            n.length > NAME_MAX -> "Name is too long."
            IndianMobile.normalize(mobile) == null -> "Enter a 10-digit Indian mobile number."
            cityId == null -> "Choose your city."
            else -> null
        }
    }

    /** Optional, but if started it must be complete and differ from the person's own number. */
    fun emergency(ownMobile: String, name: String?, phone: String?): String? {
        val n = name?.trim().orEmpty()
        val p = phone?.trim().orEmpty()
        return when {
            n.isEmpty() && p.isEmpty() -> null
            p.isEmpty() -> "Enter your emergency contact's number."
            IndianMobile.normalize(p) == null -> "Enter a 10-digit mobile number for your emergency contact."
            IndianMobile.normalize(p) == IndianMobile.normalize(ownMobile) -> "Your emergency contact needs a different number from yours."
            n.length < 2 -> "Enter your emergency contact's name."
            else -> null
        }
    }

    fun roles(roles: Set<MobilityRole>): String? = if (roles.isEmpty()) "Choose Passenger, Pilot or both." else null

    fun problem(d: OnboardingDraft): String? =
        about(d.name, d.mobile, d.cityId) ?: emergency(d.mobile, d.emergencyName, d.emergencyPhone) ?: roles(d.roles)
}
