package com.urbroute.captain.support

import com.urbroute.captain.data.support.MockSupportBackend
import com.urbroute.captain.data.support.PaymentIssue
import com.urbroute.captain.data.support.ProfileField
import com.urbroute.captain.data.support.ProfileRequestStatus
import com.urbroute.captain.data.support.SupportBackend
import com.urbroute.captain.data.support.SupportCategory
import com.urbroute.captain.data.support.SupportError
import com.urbroute.captain.data.support.SupportTicketDraft
import com.urbroute.captain.data.support.TicketDetailsFormat
import com.urbroute.captain.data.support.TicketStatus
import com.urbroute.captain.ui.state.SupportViewModel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.time.Instant

class ProfileFieldValidationTest {
    @Test fun phoneAcceptsCommonFormats() {
        assertNull(ProfileField.Mobile.problem("+1 415 555 0100", current = null))
        assertNull(ProfileField.AlternatePhone.problem("(415) 555-0100", current = null))
        assertNull(ProfileField.AlternatePhone.problem("4155550", current = null))
    }

    @Test fun phoneRejectsLettersAndBadLengths() {
        assertEquals("Enter a valid phone number.", ProfileField.Mobile.problem("415-CALL-NOW", null))
        assertEquals("Enter a valid phone number.", ProfileField.Mobile.problem("12345", null))
        assertEquals("Enter a valid phone number.", ProfileField.AlternatePhone.problem("1234567890123456", null))
    }

    @Test fun emailNeedsAtAndDot() {
        assertNull(ProfileField.Email.problem("alex@example.com", null))
        assertEquals("Enter a valid email address.", ProfileField.Email.problem("alex@example", null))
        assertEquals("Enter a valid email address.", ProfileField.Email.problem("alex example.com", null))
    }

    @Test fun bloodGroupMustBeOneOfEight() {
        ProfileField.BLOOD_GROUPS.forEach { assertNull(ProfileField.BloodGroup.problem(it, null)) }
        assertEquals(8, ProfileField.BLOOD_GROUPS.size)
        assertEquals("Choose a blood group.", ProfileField.BloodGroup.problem("C+", null))
    }

    @Test fun sameAsCurrentIsRejectedIgnoringCaseAndSpaces() {
        assertEquals("That's what is already on file.", ProfileField.Email.problem("  Driver@Example.com ", "driver@example.com"))
        assertEquals("That's what is already on file.", ProfileField.BloodGroup.problem("O+", "O+ "))
        assertNull(ProfileField.BloodGroup.problem("O-", "O+"))
    }

    @Test fun emptyAndNameRules() {
        assertEquals("Enter the new full name.", ProfileField.Name.problem("   ", null))
        assertEquals("Enter your full name.", ProfileField.Name.problem("A", null))
        assertEquals("That name is too long.", ProfileField.Name.problem("x".repeat(101), null))
        assertNull(ProfileField.Name.problem("Alex Driver", "Alex Drver"))
    }
}

class SupportJsonTest {
    private fun row(text: String) = Json.parseToJsonElement(text) as JsonObject

    @Test fun parsesTicketRow() {
        val ticket = SupportBackend.ticket(
            row(
                """
                {"id": 1201, "created_at": "2026-12-06T10:00:00+00:00", "last_message_at": "2026-12-07 09:30:00+00",
                 "category": "payment", "subject": "Not received", "description": "Money missing",
                 "trip_id": "31", "passenger_id": null,
                 "details": {"issue": "payment_not_received", "expected_amount": 25.0, "reported_from": "ios", "nested": {"a": 1}},
                 "status": "answered", "closed_by": null, "closed_at": null, "resolution_note": null}
                """,
            ),
        )!!
        assertEquals(1201L, ticket.id)
        assertEquals(SupportCategory.Payment, ticket.category)
        assertEquals(TicketStatus.Answered, ticket.status)
        assertEquals(31L, ticket.tripId)
        assertNull(ticket.passengerId)
        assertEquals(Instant.parse("2026-12-06T10:00:00Z"), ticket.createdAt)
        assertEquals(Instant.parse("2026-12-07T09:30:00Z"), ticket.lastMessageAt)
        assertEquals("payment_not_received", ticket.details["issue"])
        assertEquals("25.0", ticket.details["expected_amount"])
        assertFalse("nested objects are dropped", "nested" in ticket.details)
        assertEquals("#1201", ticket.reference)
        val rows = TicketDetailsFormat.rows(ticket)
        assertEquals("Issue" to PaymentIssue.NotReceived.title, rows.first())
        assertTrue(rows.contains("Trip" to "#31"))
    }

    @Test fun unknownValuesFallBack() {
        val ticket = SupportBackend.ticket(row("""{"id": 5, "category": "weird", "status": "nope", "details": "{\"incident\":\"no_show\"}"}"""))!!
        assertEquals(SupportCategory.Other, ticket.category)
        assertEquals(TicketStatus.Open, ticket.status)
        assertEquals(ticket.createdAt, ticket.lastMessageAt)
        assertEquals("no_show", ticket.details["incident"])
        assertNull(SupportBackend.ticket(row("""{"subject": "no id"}""")))
    }

    @Test fun parsesMessagesAndRequests() {
        val message = SupportBackend.message(row("""{"id": 9, "ticket_id": 1201, "author": "office", "body": "Hi", "created_at": "2026-12-07T09:30:00Z"}"""))
        assertTrue(message.fromOffice)
        assertEquals("Hi", message.body)
        assertFalse(SupportBackend.message(row("""{"id": 10, "ticket_id": 1201, "author": "driver", "body": "Thanks"}""")).fromOffice)

        val request = SupportBackend.request(
            row("""{"id": 41, "field": "blood_group", "current_value": "O+", "requested_value": "O-", "status": "approved", "reason": null}"""),
        )!!
        assertEquals(ProfileField.BloodGroup, request.field)
        assertEquals(ProfileRequestStatus.Approved, request.status)
        assertNull(request.reason)
        assertNull(SupportBackend.request(row("""{"id": 42, "field": "shoe_size", "requested_value": "9"}""")))
    }

    @Test fun detailsJsonMarksAndroid() {
        val json = SupportBackend.detailsJson(
            SupportTicketDraft(SupportCategory.Payment, "s", "d", details = mapOf("issue" to "wrong_amount")),
        )
        assertEquals("android", json["reported_from"]!!.jsonPrimitive.content)
        assertEquals("wrong_amount", json["issue"]!!.jsonPrimitive.content)
    }
}

class MockSupportFlowTest {
    private fun model() = SupportViewModel(MockSupportBackend(latency = false))

    @Test fun seedMatchesIos() = runBlocking {
        val support = model()
        support.load()
        assertEquals(listOf(1201L, 1188L), support.tickets.map { it.id })
        assertEquals(1, support.needsReplyCount)
        assertEquals(1, support.activeTickets.size)
        assertEquals(1, support.closedTickets.size)
        assertEquals("O-", support.pendingRequest(ProfileField.BloodGroup)?.requestedValue)
    }

    @Test fun createAddsOpenTicket() = runBlocking {
        val support = model()
        support.load()
        val ticket = support.create(SupportTicketDraft(SupportCategory.App, "Crash", "The app closes on start"))
        assertEquals(TicketStatus.Open, ticket.status)
        assertEquals(ticket.id, support.tickets.first().id)
        assertEquals(emptyList<Any>(), support.messages[ticket.id])
        assertEquals(2, support.activeTickets.size)
    }

    @Test fun replySetsReplied() = runBlocking {
        val support = model()
        support.load()
        support.reply(1201, "  Last four are 4821  ")
        assertEquals(TicketStatus.Replied, support.ticket(1201)?.status)
        assertEquals("Last four are 4821", support.messages[1201]?.last()?.body)
        assertEquals(0, support.needsReplyCount)
        // Blank replies are ignored.
        support.reply(1201, "   ")
        assertEquals(1, support.messages[1201]?.size)
    }

    @Test fun markRepliedAndClose() = runBlocking {
        val backend = MockSupportBackend(latency = false)
        val support = SupportViewModel(backend)
        support.load()
        support.markReplied(1201)
        assertEquals(TicketStatus.Replied, support.ticket(1201)?.status)
        support.close(1201)
        val closed = support.ticket(1201)!!
        assertEquals(TicketStatus.Closed, closed.status)
        assertEquals("driver", closed.closedBy)
        // The backend keeps it too.
        assertEquals(TicketStatus.Closed, backend.fetchTickets().first { it.id == 1201L }.status)
    }

    @Test fun closedTicketRejectsReply() = runBlocking {
        val support = model()
        support.load()
        try {
            support.reply(1188, "One more thing")
            fail("Expected SupportError.Closed")
        } catch (e: SupportError.Closed) {
            assertEquals("This ticket is closed.", e.message)
        }
        try {
            support.close(1188)
            fail("Expected SupportError.Closed")
        } catch (e: SupportError.Closed) {
            // Expected.
        }
    }

    @Test fun duplicatePendingRequestIsRejected() = runBlocking {
        val support = model()
        support.load()
        try {
            support.requestChange(ProfileField.BloodGroup, "O+", "AB+", null)
            fail("Expected SupportError.AlreadyPending")
        } catch (e: SupportError.AlreadyPending) {
            assertEquals("You already have a request waiting for approval for this detail.", e.message)
        }
        support.requestChange(ProfileField.AlternatePhone, null, " +1 415 555 0123 ", "  ")
        val saved = support.pendingRequest(ProfileField.AlternatePhone)!!
        assertEquals("+1 415 555 0123", saved.requestedValue)
        assertNull(saved.reason)
        assertEquals(2, support.pendingRequests.size)
        try {
            support.requestChange(ProfileField.AlternatePhone, null, "+1 415 555 0999", null)
            fail("Expected SupportError.AlreadyPending")
        } catch (e: SupportError.AlreadyPending) {
            // Expected.
        }
    }

    @Test fun emailRequestIsLowercased() = runBlocking {
        val support = model()
        support.requestChange(ProfileField.Email, "driver@example.com", "New@Example.COM", null)
        assertEquals("new@example.com", support.pendingRequest(ProfileField.Email)?.requestedValue)
    }
}
