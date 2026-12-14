package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.urbroute.captain.data.support.ProfileChangeRequest
import com.urbroute.captain.data.support.ProfileField
import com.urbroute.captain.data.support.ProfileRequestStatus
import com.urbroute.captain.data.support.SupportBackend
import com.urbroute.captain.data.support.SupportError
import com.urbroute.captain.data.support.SupportMessage
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.SupportTicketDraft
import com.urbroute.captain.data.support.TicketStatus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import java.time.Instant

/**
 * Support tickets and profile update requests for the signed-in driver. Port of iOS `SupportViewModel`.
 * Its fields are Compose state, so screens recompose when a load or an action changes them.
 */
class SupportViewModel(private val backend: SupportBackend) {
    var tickets by mutableStateOf<List<SupportTicket>>(emptyList())
        private set
    var messages by mutableStateOf<Map<Long, List<SupportMessage>>>(emptyMap())
        private set
    var requests by mutableStateOf<List<ProfileChangeRequest>>(emptyList())
        private set
    /** False until the backend has the support tables. */
    var isEnabled by mutableStateOf(true)
        private set
    var isLoaded by mutableStateOf(false)
        private set
    var loadError by mutableStateOf<String?>(null)
        private set

    val activeTickets: List<SupportTicket> get() = tickets.filter { it.status.isActive }
    val closedTickets: List<SupportTicket> get() = tickets.filter { !it.status.isActive }
    /** Tickets waiting on the driver (the office replied). */
    val needsReplyCount: Int get() = tickets.count { it.status == TicketStatus.Answered }
    val pendingRequests: List<ProfileChangeRequest> get() = requests.filter { it.status == ProfileRequestStatus.Pending }

    fun pendingRequest(field: ProfileField): ProfileChangeRequest? =
        requests.firstOrNull { it.field == field && it.status == ProfileRequestStatus.Pending }

    fun ticket(id: Long): SupportTicket? = tickets.firstOrNull { it.id == id }

    suspend fun load() = coroutineScope {
        val loadedRequests = async {
            try {
                backend.fetchProfileRequests()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
        }
        try {
            tickets = backend.fetchTickets()
            isEnabled = true
            loadError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: SupportError.NotEnabled) {
            isEnabled = false
        } catch (e: Exception) {
            loadError = "Could not load your tickets. Pull to refresh."
        }
        loadedRequests.await()?.let { requests = it }
        isLoaded = true
    }

    suspend fun loadMessages(ticketId: Long) {
        try {
            val loaded = backend.fetchMessages(ticketId)
            messages = messages + (ticketId to loaded)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Keep what we had.
        }
    }

    /**
     * Re-reads just the ticket list (status, last activity) for a screen that polls while it is open.
     * Silent on failure: the last good list stays on screen and the next tick tries again.
     */
    suspend fun refreshTickets() {
        try {
            tickets = backend.fetchTickets()
            isEnabled = true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Keep what we had.
        }
    }

    // region Actions

    suspend fun create(draft: SupportTicketDraft): SupportTicket {
        val saved = backend.createTicket(draft)
        tickets = listOf(saved) + tickets
        messages = messages + (saved.id to emptyList())
        return saved
    }

    suspend fun reply(ticketId: Long, body: String) {
        val text = body.trim()
        if (text.isEmpty()) return
        val message = backend.postMessage(ticketId, text)
        messages = messages + (ticketId to messages[ticketId].orEmpty() + message)
        update(ticketId) { it.copy(status = TicketStatus.Replied, lastMessageAt = message.createdAt) }
    }

    /** The driver answered outside the app (e.g. by phone). */
    suspend fun markReplied(ticketId: Long) {
        backend.setStatus(ticketId, TicketStatus.Replied)
        update(ticketId) { it.copy(status = TicketStatus.Replied) }
    }

    suspend fun close(ticketId: Long) {
        backend.setStatus(ticketId, TicketStatus.Closed)
        update(ticketId) { it.copy(status = TicketStatus.Closed, closedBy = "driver", closedAt = Instant.now()) }
    }

    suspend fun requestChange(field: ProfileField, current: String?, value: String, reason: String?) {
        val trimmed = value.trim()
        val note = reason?.trim()?.takeIf { it.isNotEmpty() }
        val saved = backend.requestProfileChange(
            field, current, if (field == ProfileField.Email) trimmed.lowercase() else trimmed, note,
        )
        requests = listOf(saved) + requests
    }

    private fun update(id: Long, change: (SupportTicket) -> SupportTicket) {
        if (tickets.none { it.id == id }) return
        tickets = tickets.map { if (it.id == id) change(it) else it }.sortedByDescending { it.lastMessageAt }
    }

    // endregion
}
