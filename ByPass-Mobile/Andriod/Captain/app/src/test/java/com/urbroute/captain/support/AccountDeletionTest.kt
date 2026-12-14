package com.urbroute.captain.support

import com.urbroute.captain.data.AccountDeletion
import com.urbroute.captain.data.support.SupportCategory
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.TicketDetailsFormat
import com.urbroute.captain.data.support.TicketStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class AccountDeletionTest {
    @Test
    fun draftCarriesTheRequest() {
        val draft = AccountDeletion.draft("  Leaving the company  ", "Alex Driver", "alex@example.com")
        assertEquals(SupportCategory.Other, draft.category)
        assertEquals("Delete my account", draft.subject)
        assertEquals(mapOf("request" to "account_deletion"), draft.details)
        assertTrue(draft.description.startsWith("Please delete my driver account"))
        assertTrue("Name: Alex Driver" in draft.description)
        assertTrue("Email: alex@example.com" in draft.description)
        assertTrue(draft.description.endsWith("Reason: Leaving the company"))
        assertNull(draft.tripId)
    }

    @Test
    fun emptyReasonIsLeftOut() {
        val draft = AccountDeletion.draft("   ", null, null)
        assertFalse("Reason" in draft.description)
        assertFalse("Name" in draft.description)
    }

    @Test
    fun longReasonIsCut() {
        val draft = AccountDeletion.draft("x".repeat(5000), null, null)
        assertTrue(draft.description.length < 1100)
    }

    private fun ticket(id: Long, status: TicketStatus, deletion: Boolean, at: Long) = SupportTicket(
        id = id,
        createdAt = Instant.ofEpochSecond(at),
        lastMessageAt = Instant.ofEpochSecond(at),
        category = SupportCategory.Other,
        subject = "s",
        description = "d",
        details = if (deletion) mapOf("request" to "account_deletion") else emptyMap(),
        status = status,
    )

    @Test
    fun pendingPicksTheNewestOpenRequest() {
        val tickets = listOf(
            ticket(1, TicketStatus.Closed, deletion = true, at = 300),
            ticket(2, TicketStatus.Open, deletion = false, at = 400),
            ticket(3, TicketStatus.Answered, deletion = true, at = 200),
            ticket(4, TicketStatus.Open, deletion = true, at = 100),
        )
        assertEquals(3L, AccountDeletion.pending(tickets)?.id)
        assertNull(AccountDeletion.pending(tickets.filter { it.id != 3L && it.id != 4L }))
    }

    @Test
    fun ticketDetailsNameTheRequest() {
        val rows = TicketDetailsFormat.rows(ticket(9, TicketStatus.Open, deletion = true, at = 1))
        assertEquals("Request" to "Delete my account", rows.first())
    }
}
