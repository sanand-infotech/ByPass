import Foundation
import Testing
@testable import UrbanCaptain

/// Profile update validation (same rules as the database checks), ticket parsing and the ticket workflow.
@MainActor
struct SupportTests {
    @Test func phoneValidation() {
        #expect(ProfileField.mobile.problem(with: "+1 415 555 0123", current: nil) == nil)
        #expect(ProfileField.alternatePhone.problem(with: "(415) 555-0123", current: nil) == nil)
        #expect(ProfileField.mobile.problem(with: "12", current: nil) != nil)
        #expect(ProfileField.mobile.problem(with: "415abc5550", current: nil) != nil)
    }

    @Test func emailAndBloodGroupValidation() {
        #expect(ProfileField.email.problem(with: "a.driver@example.com", current: nil) == nil)
        #expect(ProfileField.email.problem(with: "not-an-email", current: nil) != nil)
        #expect(ProfileField.bloodGroup.problem(with: "AB-", current: "O+") == nil)
        #expect(ProfileField.bloodGroup.problem(with: "C+", current: nil) != nil)
    }

    @Test func sameAsCurrentIsRefused() {
        #expect(ProfileField.name.problem(with: "alex driver", current: "Alex Driver") == "That's what is already on file.")
        #expect(ProfileField.name.problem(with: "   ", current: nil) != nil)
    }

    @Test func parsesTicketRow() throws {
        let row: [String: Any] = [
            "id": 7, "created_at": "2026-12-07T10:00:00+00:00", "last_message_at": "2026-12-07T11:00:00+00:00",
            "category": "passenger", "subject": "No-show", "description": "Waited 10 min",
            "trip_id": 33, "passenger_id": 12, "details": ["incident": "no_show", "passenger_name": "Henry Wu"],
            "status": "answered", "closed_by": NSNull(), "closed_at": NSNull(), "resolution_note": NSNull(),
        ]
        let ticket = try #require(LiveSupportBackend.ticket(row))
        #expect(ticket.id == 7)
        #expect(ticket.category == .passenger)
        #expect(ticket.status == .answered)
        #expect(ticket.tripId == 33)
        #expect(ticket.passengerId == 12)
        #expect(ticket.details["passenger_name"] == "Henry Wu")
        #expect(TicketDetailsFormat.rows(for: ticket).contains { $0.0 == "Incident" && $0.1 == "No-show" })
    }

    @Test func ticketWorkflow() async throws {
        let model = SupportViewModel(backend: MockSupportBackend())
        await model.load()
        #expect(model.needsReplyCount == 1)

        try await model.markReplied(1201)
        #expect(model.ticket(1201)?.status == .replied)
        #expect(model.needsReplyCount == 0)

        let created = try await model.create(SupportTicketDraft(
            category: .payment, subject: "Missing pay", description: "Trip 32 not paid",
            tripId: 32, passengerId: nil, details: ["issue": "missing_payment"]
        ))
        #expect(model.ticket(created.id)?.status == .open)

        try await model.reply(to: created.id, body: "More details")
        #expect(model.ticket(created.id)?.status == .replied)
        #expect(model.messages[created.id]?.last?.body == "More details")

        try await model.close(created.id)
        #expect(model.ticket(created.id)?.status == .closed)
        await #expect(throws: SupportError.closed) { try await model.reply(to: created.id, body: "Again") }
    }

    @Test func onePendingRequestPerField() async throws {
        let model = SupportViewModel(backend: MockSupportBackend())
        await model.load()
        #expect(model.pendingRequest(for: .bloodGroup) != nil)
        await #expect(throws: SupportError.alreadyPending) {
            try await model.requestChange(field: .bloodGroup, current: "O+", value: "A+", reason: nil)
        }
        try await model.requestChange(field: .email, current: "driver@example.com", value: " New@Example.com ", reason: nil)
        #expect(model.pendingRequest(for: .email)?.requestedValue == "new@example.com")
    }
}
