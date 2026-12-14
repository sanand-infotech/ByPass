package com.urbroute.captain.data.support

import java.time.Instant

/*
 * Support tickets and profile update requests. Backend: database_migration_driver_support.sql
 * (support_tickets, support_ticket_messages, profile_change_requests, drivers.alternate_phone).
 * Port of iOS SupportService.swift.
 */

// region Tickets

enum class SupportCategory(val raw: String, val title: String, val subtitle: String) {
    Payment("payment", "Payment", "Missing or wrong pay, settlement, money not received"),
    Passenger("passenger", "Report a passenger", "Behaviour, safety, no-show or damage on a trip"),
    Trip("trip", "Trip issue", "Address, timing or a trip that went wrong"),
    Vehicle("vehicle", "Vehicle", "Breakdown, damage or maintenance"),
    Documents("documents", "Documents & profile", "Licence, documents or your details"),
    App("app", "App problem", "Something in the app isn't working"),
    Other("other", "Something else", "Anything else for the office");

    /** Trip picker shown on the form. */
    val asksForTrip: Boolean get() = this == Payment || this == Passenger || this == Trip

    /** Trip is required (a passenger report is always about a trip). */
    val requiresTrip: Boolean get() = this == Passenger

    companion object {
        fun from(raw: String?): SupportCategory? = entries.firstOrNull { it.raw == raw }
    }
}

/** What the payment form asks first; drives the follow-up the office does. */
enum class PaymentIssue(val raw: String, val title: String) {
    MissingPayment("missing_payment", "A trip wasn't paid"),
    WrongAmount("wrong_amount", "Amount is wrong"),
    NotReceived("payment_not_received", "Settled but not in my bank"),
    SettlementDelay("settlement_delay", "Weekly settlement is late"),
    EarlySettlement("early_settlement", "Question about an early settlement"),
    Other("other", "Other payment question");

    /** The reference box matters when money was sent. */
    val asksForReference: Boolean get() = this == NotReceived || this == EarlySettlement
    val asksForAmounts: Boolean get() = this == WrongAmount || this == MissingPayment || this == NotReceived

    companion object {
        fun from(raw: String?): PaymentIssue? = entries.firstOrNull { it.raw == raw }
    }
}

enum class PassengerIncident(val raw: String, val title: String) {
    NoShow("no_show", "No-show"),
    KeptWaiting("kept_waiting", "Kept me waiting"),
    Abusive("abusive_behaviour", "Abusive or rude behaviour"),
    Safety("safety_concern", "Safety concern"),
    Damage("vehicle_damage", "Damaged the vehicle"),
    Other("other", "Other");

    companion object {
        fun from(raw: String?): PassengerIncident? = entries.firstOrNull { it.raw == raw }
    }
}

enum class TicketStatus(val raw: String, val title: String, val explanation: String) {
    Open("open", "Open", "Sent. Waiting for the office to reply."),
    Answered("answered", "Office replied", "The office replied. Read it and reply, mark it replied, or close the ticket."),
    Replied("replied", "You replied", "You replied. Waiting for the office."),
    Closed("closed", "Closed", "This ticket is closed.");

    val isActive: Boolean get() = this != Closed

    companion object {
        fun from(raw: String?): TicketStatus? = entries.firstOrNull { it.raw == raw }
    }
}

data class SupportTicket(
    val id: Long,
    val createdAt: Instant,
    val lastMessageAt: Instant,
    val category: SupportCategory,
    val subject: String,
    val description: String,
    val tripId: Long? = null,
    val passengerId: Long? = null,
    val details: Map<String, String> = emptyMap(),
    val status: TicketStatus = TicketStatus.Open,
    val closedBy: String? = null,
    val closedAt: Instant? = null,
    val resolutionNote: String? = null,
) {
    val reference: String get() = "#$id"
}

data class SupportMessage(
    val id: Long,
    val ticketId: Long,
    val createdAt: Instant,
    val fromOffice: Boolean,
    val body: String,
)

data class SupportTicketDraft(
    val category: SupportCategory,
    val subject: String,
    val description: String,
    val tripId: Long? = null,
    val passengerId: Long? = null,
    val details: Map<String, String> = emptyMap(),
)

/** Labels for the category form fields stored in `details`. Port of iOS `TicketDetailsFormat`. */
object TicketDetailsFormat {
    fun rows(ticket: SupportTicket): List<Pair<String, String>> = buildList {
        val d = ticket.details
        when (d["request"]) {
            "account_deletion" -> add("Request" to "Delete my account")
            UrgentTickets.VEHICLE_CHANGE -> add("Request" to "A different vehicle")
            UrgentTickets.TRIP_EMERGENCY -> add("Request" to "Urgent help on a trip")
        }
        TripEmergency.from(d["emergency"])?.let { add("What happened" to it.title) }
        VehicleChangeReason.from(d["reason"])?.let { add("Reason" to it.title) }
        d["current_vehicle"]?.let { add("Current vehicle" to it) }
        d["passenger_on_board"]?.let { add("Passenger on board" to if (it == "true") "Yes" else "No") }
        d["needs_replacement_vehicle"]?.let { add("Replacement vehicle" to if (it == "true") "Needed" else "Not needed") }
        d["location"]?.let { add("Location" to it) }
        PaymentIssue.from(d["issue"])?.let { add("Issue" to it.title) }
        PassengerIncident.from(d["incident"])?.let { add("Incident" to it.title) }
        val trip = d["trip_label"]
        if (trip != null) add("Trip" to trip) else ticket.tripId?.let { add("Trip" to "#$it") }
        d["passenger_name"]?.let { add("Passenger" to it) }
        d["expected_amount"]?.let { add("Expected" to "$$it") }
        d["received_amount"]?.let { add("Received" to "$$it") }
        d["payment_reference"]?.let { add("Transaction ID" to it) }
        d["period"]?.let { add("Period" to it) }
    }
}

// endregion

// region Vehicle change and trip emergencies (sent as support tickets; the office sees them in the portal)

/** Why the driver wants a different vehicle. */
enum class VehicleChangeReason(val raw: String, val title: String) {
    Breakdown("breakdown", "It keeps breaking down or feels unsafe"),
    Repair("needs_repair", "It needs a repair or service"),
    Damage("damage", "It's damaged"),
    Capacity("capacity", "Wrong size or no wheelchair access"),
    Other("other", "Something else");

    companion object {
        fun from(raw: String?): VehicleChangeReason? = entries.firstOrNull { it.raw == raw }
    }
}

/** What went wrong in the middle of a trip. Vehicle problems go to the Vehicle queue, the rest to Trip. */
enum class TripEmergency(val raw: String, val title: String, val category: SupportCategory) {
    Breakdown("breakdown", "Vehicle broke down", SupportCategory.Vehicle),
    FlatTyre("flat_tyre", "Flat tyre", SupportCategory.Vehicle),
    Accident("accident", "Accident", SupportCategory.Vehicle),
    Medical("medical", "Passenger medical emergency", SupportCategory.Trip),
    Safety("safety", "I don't feel safe", SupportCategory.Trip),
    Other("other", "Other emergency", SupportCategory.Trip);

    companion object {
        fun from(raw: String?): TripEmergency? = entries.firstOrNull { it.raw == raw }
    }
}

/** Builds the support tickets for a vehicle change request and a trip emergency. Pure, so it is unit-tested. */
object UrgentTickets {
    const val VEHICLE_CHANGE = "vehicle_change"
    const val TRIP_EMERGENCY = "trip_emergency"

    fun vehicleLabel(plate: String?, make: String?, model: String?): String? =
        listOfNotNull(
            plate?.trim()?.takeIf { it.isNotEmpty() },
            listOfNotNull(make?.trim(), model?.trim()).filter { it.isNotEmpty() }.joinToString(" ").takeIf { it.isNotEmpty() },
        ).joinToString(" · ").takeIf { it.isNotEmpty() }

    fun vehicleChange(reason: VehicleChangeReason, note: String, currentVehicle: String?): SupportTicketDraft {
        val text = note.trim()
        return SupportTicketDraft(
            category = SupportCategory.Vehicle,
            subject = "Vehicle change request: ${reason.title}".take(200),
            description = text.ifEmpty { "Please assign me a different vehicle. Reason: ${reason.title}." },
            details = buildMap {
                put("request", VEHICLE_CHANGE)
                put("reason", reason.raw)
                currentVehicle?.let { put("current_vehicle", it) }
            },
        )
    }

    /** "lat,lon" with 5 decimals (about 1 m), or null. */
    fun location(lat: Double?, lon: Double?): String? =
        if (lat == null || lon == null || lat.isNaN() || lon.isNaN()) null
        else String.format(java.util.Locale.US, "%.5f,%.5f", lat, lon)

    fun tripEmergency(
        kind: TripEmergency,
        note: String,
        tripId: Long,
        tripLabel: String,
        passengerOnBoard: Boolean,
        needsReplacement: Boolean,
        lat: Double?,
        lon: Double?,
    ): SupportTicketDraft {
        val where = location(lat, lon)
        val text = note.trim()
        val description = buildString {
            append(text.ifEmpty { "${kind.title} during $tripLabel." })
            append(if (passengerOnBoard) "\nThe passenger is on board." else "\nNo passenger on board.")
            if (needsReplacement) append("\nI need a replacement vehicle.")
            if (where != null) append("\nMy location: https://maps.google.com/?q=$where")
        }
        return SupportTicketDraft(
            category = kind.category,
            subject = "URGENT: ${kind.title} - $tripLabel".take(200),
            description = description,
            tripId = tripId,
            details = buildMap {
                put("request", TRIP_EMERGENCY)
                put("emergency", kind.raw)
                put("urgent", "true")
                put("trip_label", tripLabel)
                put("passenger_on_board", passengerOnBoard.toString())
                put("needs_replacement_vehicle", needsReplacement.toString())
                where?.let { put("location", it) }
            },
        )
    }
}

// endregion

// region Profile update requests

enum class ProfileField(val raw: String, val title: String) {
    Name("name", "Full name"),
    Mobile("mobile", "Mobile"),
    AlternatePhone("alternate_phone", "Alternate phone"),
    Email("email", "Email"),
    BloodGroup("blood_group", "Blood group");

    /** Null when valid, otherwise what to fix. Same rules as the database checks (and iOS). */
    fun problem(raw: String, current: String?): String? {
        val value = raw.trim()
        if (value.isEmpty()) return "Enter the new ${title.lowercase()}."
        if (current != null && value.equals(current.trim(), ignoreCase = true)) return "That's what is already on file."
        return when (this) {
            Name -> when {
                value.length < 2 -> "Enter your full name."
                value.length > 100 -> "That name is too long."
                else -> null
            }
            Mobile, AlternatePhone -> {
                val digits = value.count { it.isDigit() }
                val allowed = value.all { it.isDigit() || it in " +()-" }
                if (allowed && digits in 7..15) null else "Enter a valid phone number."
            }
            Email -> if (EMAIL.matches(value)) null else "Enter a valid email address."
            BloodGroup -> if (value in BLOOD_GROUPS) null else "Choose a blood group."
        }
    }

    companion object {
        val BLOOD_GROUPS = listOf("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-")
        private val EMAIL = Regex("""^[^@\s]+@[^@\s]+\.[^@\s]+$""")

        fun from(raw: String?): ProfileField? = entries.firstOrNull { it.raw == raw }
    }
}

enum class ProfileRequestStatus(val raw: String, val title: String) {
    Pending("pending", "Waiting for approval"),
    Approved("approved", "Approved"),
    Rejected("rejected", "Not approved"),
    Cancelled("cancelled", "Cancelled");

    companion object {
        fun from(raw: String?): ProfileRequestStatus? = entries.firstOrNull { it.raw == raw }
    }
}

data class ProfileChangeRequest(
    val id: Long,
    val createdAt: Instant,
    val field: ProfileField,
    val currentValue: String?,
    val requestedValue: String,
    val reason: String?,
    val status: ProfileRequestStatus = ProfileRequestStatus.Pending,
    val resolutionNote: String? = null,
)

// endregion

/** Same messages as iOS `SupportError`. */
sealed class SupportError(message: String) : Exception(message) {
    data object NotEnabled : SupportError("Support isn't set up for your company yet. Please call the office.") {
        private fun readResolve(): Any = NotEnabled
    }

    data object AlreadyPending : SupportError("You already have a request waiting for approval for this detail.") {
        private fun readResolve(): Any = AlreadyPending
    }

    data object Closed : SupportError("This ticket is closed.") {
        private fun readResolve(): Any = Closed
    }

    data object NoDriver : SupportError("Your driver profile could not be found.") {
        private fun readResolve(): Any = NoDriver
    }
}
