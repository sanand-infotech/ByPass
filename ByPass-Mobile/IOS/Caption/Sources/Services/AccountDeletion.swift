import Foundation

/// "Delete account" in the app. Driver accounts are created and managed by the driver's office, so the app sends a
/// deletion request to that office as a support ticket (the portal's Support tickets page), marked with
/// `details.request = account_deletion`. The office deletes the account and personal details, and keeps the trip
/// and pay records it must keep by law.
enum AccountDeletion {
    static let detailKey = "request"
    static let detailValue = "account_deletion"
    static let subject = "Delete my account"
    static let maxReason = 1000

    /// What the screen explains before the driver confirms.
    static let whatHappens: [String] = [
        "Your office receives the request and deletes your driver account and the personal details linked to it: "
            + "name, contact details, documents, photos and signature.",
        "Records the company has to keep by law, such as completed trips and payments, are kept for as long as "
            + "required and are no longer linked to an account you can sign in to.",
        "You can keep using the app until the office closes the account. The office replies in Support if it "
            + "needs anything from you.",
    ]

    /// The support ticket that carries the request.
    static func draft(reason: String, name: String?, email: String?) -> SupportTicketDraft {
        let cleanReason = String(reason.trimmingCharacters(in: .whitespacesAndNewlines).prefix(maxReason))
        var description = "Please delete my driver account and the personal data linked to it."
        if let name = name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty { description += "\nName: \(name)" }
        if let email = email?.trimmingCharacters(in: .whitespacesAndNewlines), !email.isEmpty { description += "\nEmail: \(email)" }
        if !cleanReason.isEmpty { description += "\nReason: \(cleanReason)" }
        return SupportTicketDraft(
            category: .other,
            subject: subject,
            description: description,
            tripId: nil,
            passengerId: nil,
            details: [detailKey: detailValue]
        )
    }

    static func isDeletionRequest(_ ticket: SupportTicket) -> Bool {
        ticket.details[detailKey] == detailValue
    }

    /// An open deletion request already sent, so the screen shows its status instead of a second form.
    static func pending(in tickets: [SupportTicket]) -> SupportTicket? {
        tickets.filter { isDeletionRequest($0) && $0.status.isActive }.max { $0.createdAt < $1.createdAt }
    }
}
