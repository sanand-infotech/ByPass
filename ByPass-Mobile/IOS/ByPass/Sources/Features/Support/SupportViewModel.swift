import Foundation
import Observation

/// Support tickets and profile update requests for the signed-in driver.
@MainActor
@Observable
final class SupportViewModel {
    private(set) var tickets: [SupportTicket] = []
    private(set) var messages: [Int64: [SupportMessage]] = [:]
    private(set) var requests: [ProfileChangeRequest] = []
    /// False until the backend has the support tables.
    private(set) var isEnabled = true
    private(set) var isLoaded = false
    private(set) var loadError: String?

    private let backend: any SupportBackend

    init(backend: any SupportBackend) {
        self.backend = backend
    }

    var activeTickets: [SupportTicket] { tickets.filter { $0.status.isActive } }
    var closedTickets: [SupportTicket] { tickets.filter { !$0.status.isActive } }
    /// Tickets waiting on the driver (the office replied).
    var needsReplyCount: Int { tickets.filter { $0.status == .answered }.count }
    var pendingRequests: [ProfileChangeRequest] { requests.filter { $0.status == .pending } }

    func pendingRequest(for field: ProfileField) -> ProfileChangeRequest? {
        requests.first { $0.field == field && $0.status == .pending }
    }

    func ticket(_ id: Int64) -> SupportTicket? { tickets.first { $0.id == id } }

    func load() async {
        let backend = self.backend
        async let loadedRequests = try? backend.fetchProfileRequests()
        do {
            tickets = try await backend.fetchTickets()
            isEnabled = true
            loadError = nil
        } catch SupportError.notEnabled {
            isEnabled = false
        } catch {
            loadError = "Could not load your tickets. Pull to refresh."
        }
        if let loaded = await loadedRequests { requests = loaded }
        isLoaded = true
    }

    func loadMessages(for ticketId: Int64) async {
        if let loaded = try? await backend.fetchMessages(ticketId: ticketId) {
            messages[ticketId] = loaded
        }
    }

    // MARK: Actions

    @discardableResult
    func create(_ draft: SupportTicketDraft) async throws -> SupportTicket {
        let saved = try await backend.createTicket(draft)
        tickets.insert(saved, at: 0)
        messages[saved.id] = []
        return saved
    }

    func reply(to ticketId: Int64, body: String) async throws {
        let text = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let message = try await backend.postMessage(ticketId: ticketId, body: text)
        messages[ticketId, default: []].append(message)
        update(ticketId) {
            $0.status = .replied
            $0.lastMessageAt = message.createdAt
        }
    }

    /// The driver answered outside the app (e.g. by phone).
    func markReplied(_ ticketId: Int64) async throws {
        try await backend.setStatus(ticketId: ticketId, status: .replied)
        update(ticketId) { $0.status = .replied }
    }

    func close(_ ticketId: Int64) async throws {
        try await backend.setStatus(ticketId: ticketId, status: .closed)
        update(ticketId) {
            $0.status = .closed
            $0.closedBy = "driver"
            $0.closedAt = Date()
        }
    }

    func requestChange(field: ProfileField, current: String?, value: String, reason: String?) async throws {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let note = reason?.trimmingCharacters(in: .whitespacesAndNewlines)
        let saved = try await backend.requestProfileChange(
            field: field, current: current, value: field == .email ? trimmed.lowercased() : trimmed,
            reason: note?.isEmpty == false ? note : nil
        )
        requests.insert(saved, at: 0)
    }

    private func update(_ id: Int64, _ change: (inout SupportTicket) -> Void) {
        guard let index = tickets.firstIndex(where: { $0.id == id }) else { return }
        change(&tickets[index])
        tickets.sort { $0.lastMessageAt > $1.lastMessageAt }
    }
}
