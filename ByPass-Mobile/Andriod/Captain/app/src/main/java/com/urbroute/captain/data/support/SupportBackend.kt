package com.urbroute.captain.data.support

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.BackendDate
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.payments.PaymentJson
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Duration
import java.time.Instant

/** Support tickets and profile update requests. Port of iOS `SupportBackend`. */
interface SupportBackend {
    /** Throws [SupportError.NotEnabled] when the tables do not exist yet. */
    suspend fun fetchTickets(): List<SupportTicket>
    suspend fun fetchMessages(ticketId: Long): List<SupportMessage>
    suspend fun createTicket(draft: SupportTicketDraft): SupportTicket
    suspend fun postMessage(ticketId: Long, body: String): SupportMessage

    /** Drivers may only set [TicketStatus.Replied] or [TicketStatus.Closed]. */
    suspend fun setStatus(ticketId: Long, status: TicketStatus)
    suspend fun fetchProfileRequests(): List<ProfileChangeRequest>
    suspend fun requestProfileChange(field: ProfileField, current: String?, value: String, reason: String?): ProfileChangeRequest

    companion object {
        /** Null when the signed-in user has no driver or org (the support UI then shows nothing). */
        fun forUser(user: DbUser): SupportBackend? {
            if (DebugFlags.mockData) return MockSupportBackend.shared
            val orgId = user.orgId ?: return null
            val driverId = user.driverId ?: return null
            return LiveSupportBackend(orgId, driverId)
        }

        // region Row parsing (shared with tests)

        private val lenient = Json { ignoreUnknownKeys = true; isLenient = true }

        private fun date(value: JsonElement?): Instant? = BackendDate.parse(PaymentJson.stringOrNull(value))

        private fun detailsObject(value: JsonElement?): JsonObject? = when (value) {
            is JsonObject -> value
            // A jsonb column can arrive as a JSON string.
            is JsonPrimitive -> if (value.isString) runCatching { lenient.parseToJsonElement(value.content) as? JsonObject }.getOrNull() else null
            else -> null
        }

        fun ticket(row: JsonObject): SupportTicket? {
            val id = PaymentJson.longOrNull(row["id"]) ?: return null
            val details = detailsObject(row["details"])?.mapNotNull { (key, value) ->
                if (value is JsonObject || value is kotlinx.serialization.json.JsonArray) return@mapNotNull null
                PaymentJson.stringOrNull(value)?.let { key to it }
            }?.toMap().orEmpty()
            val created = date(row["created_at"]) ?: Instant.now()
            return SupportTicket(
                id = id,
                createdAt = created,
                lastMessageAt = date(row["last_message_at"]) ?: created,
                category = SupportCategory.from(PaymentJson.string(row["category"], "other")) ?: SupportCategory.Other,
                subject = PaymentJson.string(row["subject"], ""),
                description = PaymentJson.string(row["description"], ""),
                tripId = PaymentJson.longOrNull(row["trip_id"]),
                passengerId = PaymentJson.longOrNull(row["passenger_id"]),
                details = details,
                status = TicketStatus.from(PaymentJson.string(row["status"], "open")) ?: TicketStatus.Open,
                closedBy = PaymentJson.stringOrNull(row["closed_by"]),
                closedAt = date(row["closed_at"]),
                resolutionNote = PaymentJson.stringOrNull(row["resolution_note"]),
            )
        }

        fun message(row: JsonObject): SupportMessage = SupportMessage(
            id = PaymentJson.long(row["id"], 0),
            ticketId = PaymentJson.long(row["ticket_id"], 0),
            createdAt = date(row["created_at"]) ?: Instant.now(),
            fromOffice = PaymentJson.string(row["author"], "driver") == "office",
            body = PaymentJson.string(row["body"], ""),
        )

        fun request(row: JsonObject): ProfileChangeRequest? {
            val id = PaymentJson.longOrNull(row["id"]) ?: return null
            val field = ProfileField.from(PaymentJson.string(row["field"], "")) ?: return null
            return ProfileChangeRequest(
                id = id,
                createdAt = date(row["created_at"]) ?: Instant.now(),
                field = field,
                currentValue = PaymentJson.stringOrNull(row["current_value"]),
                requestedValue = PaymentJson.string(row["requested_value"], ""),
                reason = PaymentJson.stringOrNull(row["reason"]),
                status = ProfileRequestStatus.from(PaymentJson.string(row["status"], "pending")) ?: ProfileRequestStatus.Pending,
                resolutionNote = PaymentJson.stringOrNull(row["resolution_note"]),
            )
        }

        /** The `support_tickets.details` jsonb: the form fields plus where the ticket came from. */
        fun detailsJson(draft: SupportTicketDraft): JsonObject = buildJsonObject {
            draft.details.forEach { (key, value) -> put(key, value) }
            put("reported_from", "android")
        }

        // endregion
    }
}

class LiveSupportBackend(@Suppress("unused") private val orgId: Long, @Suppress("unused") private val driverId: Long) : SupportBackend {
    private inline fun <T> guarded(work: () -> T): T = try {
        work()
    } catch (e: PortalApiException) {
        if (e.isNotEnabled) throw SupportError.NotEnabled
        throw e
    }

    override suspend fun fetchTickets(): List<SupportTicket> = guarded {
        PortalApiFunctions.getSupportTickets()
    }

    override suspend fun fetchMessages(ticketId: Long): List<SupportMessage> = guarded {
        PortalApiFunctions.getSupportMessages(ticketId)
    }

    override suspend fun createTicket(draft: SupportTicketDraft): SupportTicket = guarded {
        PortalApiFunctions.createSupportTicket(draft)
    }

    override suspend fun postMessage(ticketId: Long, body: String): SupportMessage = try {
        PortalApiFunctions.postSupportMessage(ticketId, body)
    } catch (e: PortalApiException) {
        when {
            e.isNotEnabled -> throw SupportError.NotEnabled
            e.code == "ticket_closed" -> throw SupportError.Closed
            else -> throw e
        }
    }

    override suspend fun setStatus(ticketId: Long, status: TicketStatus) {
        guarded {
            PortalApiFunctions.setSupportTicketStatus(ticketId, status)
        }
    }

    override suspend fun fetchProfileRequests(): List<ProfileChangeRequest> = guarded {
        PortalApiFunctions.getProfileChangeRequests()
    }

    override suspend fun requestProfileChange(
        field: ProfileField,
        current: String?,
        value: String,
        reason: String?,
    ): ProfileChangeRequest = try {
        PortalApiFunctions.submitProfileChangeRequest(field, current, value, reason)
    } catch (e: PortalApiException) {
        when {
            e.isNotEnabled -> throw SupportError.NotEnabled
            e.statusCode == 409 || e.code == "already_pending" -> throw SupportError.AlreadyPending
            else -> throw e
        }
    }
}

/** Design mode: a payment ticket the office answered, a closed app ticket, and a pending blood group request. Same as iOS. */
class MockSupportBackend(private val latency: Boolean = true) : SupportBackend {
    private val lock = Mutex()
    private var tickets: List<SupportTicket>
    private val messages = mutableMapOf<Long, List<SupportMessage>>()
    private var requests: List<ProfileChangeRequest>
    private var nextId = 1300L

    init {
        val now = Instant.now()
        fun ago(seconds: Long): Instant = now.minusSeconds(seconds)
        val day = Duration.ofDays(1).seconds
        val payment = SupportTicket(
            id = 1201, createdAt = ago(2 * day), lastMessageAt = ago(3 * 3600), category = SupportCategory.Payment,
            subject = "Trip UR-1031 settled but not received",
            description = "The app shows trip UR-1031 as paid on 6 Dec, but the money isn't in my account yet.",
            tripId = 31,
            details = mapOf(
                "issue" to PaymentIssue.NotReceived.raw,
                "payment_reference" to "ACH-20261206-48812",
                "expected_amount" to "25.00",
                "trip_label" to "Trip UR-1031 · Marcus Lee",
            ),
            status = TicketStatus.Answered,
        )
        val app = SupportTicket(
            id = 1188, createdAt = ago(9 * day), lastMessageAt = ago(8 * day), category = SupportCategory.App,
            subject = "Map didn't load", description = "The map stayed grey this morning.",
            status = TicketStatus.Closed, closedBy = "driver", closedAt = ago(8 * day),
        )
        tickets = listOf(payment, app)
        val officeAnswer = "Thanks Alex. We've asked the bank to trace ACH-20261206-48812. " +
            "Can you confirm the last 4 digits of the account you expect it in?"
        messages[1201] = listOf(SupportMessage(1, 1201, ago(3 * 3600), fromOffice = true, body = officeAnswer))
        messages[1188] = listOf(
            SupportMessage(2, 1188, ago(8 * day + 3600), fromOffice = true, body = "Please update the app and try again."),
            SupportMessage(3, 1188, ago(8 * day), fromOffice = false, body = "Works now, thanks."),
        )
        requests = listOf(
            ProfileChangeRequest(
                id = 41, createdAt = ago(day), field = ProfileField.BloodGroup, currentValue = "O+", requestedValue = "O-",
                reason = "Wrong group on file",
            ),
        )
    }

    private suspend fun pause(ms: Long) { if (latency) delay(ms) }

    override suspend fun fetchTickets(): List<SupportTicket> {
        pause(250)
        return lock.withLock { tickets.sortedByDescending { it.lastMessageAt } }
    }

    override suspend fun fetchMessages(ticketId: Long): List<SupportMessage> = lock.withLock { messages[ticketId].orEmpty() }

    override suspend fun createTicket(draft: SupportTicketDraft): SupportTicket {
        pause(400)
        return lock.withLock {
            nextId += 1
            val now = Instant.now()
            val ticket = SupportTicket(
                id = nextId, createdAt = now, lastMessageAt = now, category = draft.category,
                subject = draft.subject, description = draft.description, tripId = draft.tripId,
                passengerId = draft.passengerId, details = draft.details,
            )
            tickets = listOf(ticket) + tickets
            ticket
        }
    }

    override suspend fun postMessage(ticketId: Long, body: String): SupportMessage = lock.withLock {
        val ticket = tickets.firstOrNull { it.id == ticketId } ?: throw SupportError.NotEnabled
        if (ticket.status == TicketStatus.Closed) throw SupportError.Closed
        nextId += 1
        val message = SupportMessage(nextId, ticketId, Instant.now(), fromOffice = false, body = body)
        messages[ticketId] = messages[ticketId].orEmpty() + message
        tickets = tickets.map { if (it.id == ticketId) it.copy(status = TicketStatus.Replied, lastMessageAt = message.createdAt) else it }
        message
    }

    override suspend fun setStatus(ticketId: Long, status: TicketStatus) = lock.withLock {
        val ticket = tickets.firstOrNull { it.id == ticketId } ?: return@withLock
        if (ticket.status == TicketStatus.Closed) throw SupportError.Closed
        val updated = if (status == TicketStatus.Closed) {
            ticket.copy(status = status, closedBy = "driver", closedAt = Instant.now())
        } else {
            ticket.copy(status = status)
        }
        tickets = tickets.map { if (it.id == ticketId) updated else it }
    }

    override suspend fun fetchProfileRequests(): List<ProfileChangeRequest> = lock.withLock { requests }

    override suspend fun requestProfileChange(field: ProfileField, current: String?, value: String, reason: String?): ProfileChangeRequest {
        pause(300)
        return lock.withLock {
            if (requests.any { it.field == field && it.status == ProfileRequestStatus.Pending }) throw SupportError.AlreadyPending
            nextId += 1
            val request = ProfileChangeRequest(
                id = nextId, createdAt = Instant.now(), field = field, currentValue = current,
                requestedValue = value, reason = reason,
            )
            requests = listOf(request) + requests
            request
        }
    }

    companion object {
        /** One store per app run, so design mode keeps what the driver did across screens. */
        val shared: MockSupportBackend by lazy { MockSupportBackend() }
    }
}
