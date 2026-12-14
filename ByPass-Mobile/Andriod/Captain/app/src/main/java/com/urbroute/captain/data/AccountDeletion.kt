package com.urbroute.captain.data

import com.urbroute.captain.data.support.SupportCategory
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.SupportTicketDraft

/**
 * "Delete account" in the app. Driver accounts are created and managed by the driver's office, so the app
 * sends a deletion request to that office as a support ticket (the portal's Support tickets page), marked
 * with `details.request = account_deletion`. The office deletes the account and personal details, and keeps
 * the trip and pay records it must keep by law.
 */
object AccountDeletion {
    const val DETAIL_KEY = "request"
    const val DETAIL_VALUE = "account_deletion"
    const val SUBJECT = "Delete my account"
    const val MAX_REASON = 1000

    /** What the screen explains before the driver confirms. */
    val whatHappens: List<String> = listOf(
        "Your office receives the request and deletes your driver account and the personal details linked to it: " +
            "name, contact details, documents, photos and signature.",
        "Records the company has to keep by law, such as completed trips and payments, are kept for as long as " +
            "required and are no longer linked to an account you can sign in to.",
        "You can keep using the app until the office closes the account. The office replies in Support if it " +
            "needs anything from you.",
    )

    /** The support ticket that carries the request. */
    fun draft(reason: String, name: String?, email: String?): SupportTicketDraft {
        val cleanReason = reason.trim().take(MAX_REASON)
        val description = buildString {
            append("Please delete my driver account and the personal data linked to it.")
            if (!name.isNullOrBlank()) append("\nName: ").append(name.trim())
            if (!email.isNullOrBlank()) append("\nEmail: ").append(email.trim())
            if (cleanReason.isNotEmpty()) append("\nReason: ").append(cleanReason)
        }
        return SupportTicketDraft(
            category = SupportCategory.Other,
            subject = SUBJECT,
            description = description,
            details = mapOf(DETAIL_KEY to DETAIL_VALUE),
        )
    }

    fun isDeletionRequest(ticket: SupportTicket): Boolean = ticket.details[DETAIL_KEY] == DETAIL_VALUE

    /** An open deletion request already sent, so the screen shows its status instead of a second form. */
    fun pending(tickets: List<SupportTicket>): SupportTicket? =
        tickets.filter { isDeletionRequest(it) && it.status.isActive }.maxByOrNull { it.createdAt }
}
