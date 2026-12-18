import Foundation
import SwiftUI
import Supabase

// Support tickets and profile update requests. Backend: database_migration_driver_support.sql
// (support_tickets, support_ticket_messages, profile_change_requests, drivers.alternate_phone).

// MARK: - Tickets

enum SupportCategory: String, CaseIterable, Identifiable, Sendable {
    case payment, passenger, trip, vehicle, documents, app, other

    var id: String { rawValue }

    var title: String {
        switch self {
        case .payment: "Payment"
        case .passenger: "Report a passenger"
        case .trip: "Trip issue"
        case .vehicle: "Vehicle"
        case .documents: "Documents & profile"
        case .app: "App problem"
        case .other: "Something else"
        }
    }

    var subtitle: String {
        switch self {
        case .payment: "Missing or wrong pay, settlement, money not received"
        case .passenger: "Behaviour, safety, no-show or damage on a trip"
        case .trip: "Address, timing or a trip that went wrong"
        case .vehicle: "Breakdown, damage or maintenance"
        case .documents: "Licence, documents or your details"
        case .app: "Something in the app isn't working"
        case .other: "Anything else for the office"
        }
    }

    var icon: String {
        switch self {
        case .payment: "dollarsign.circle.fill"
        case .passenger: "person.crop.circle.badge.exclamationmark"
        case .trip: "car.fill"
        case .vehicle: "wrench.and.screwdriver.fill"
        case .documents: "doc.text.fill"
        case .app: "iphone"
        case .other: "ellipsis.bubble.fill"
        }
    }

    /// Trip picker shown on the form.
    var asksForTrip: Bool { self == .payment || self == .passenger || self == .trip }
    /// Trip is required (a passenger report is always about a trip).
    var requiresTrip: Bool { self == .passenger }
}

/// What the payment form asks first; drives the follow-up the office does.
enum PaymentIssue: String, CaseIterable, Identifiable, Sendable {
    case missingPayment = "missing_payment"
    case wrongAmount = "wrong_amount"
    case notReceived = "payment_not_received"
    case settlementDelay = "settlement_delay"
    case earlySettlement = "early_settlement"
    case other

    var id: String { rawValue }

    var title: String {
        switch self {
        case .missingPayment: "A trip wasn't paid"
        case .wrongAmount: "Amount is wrong"
        case .notReceived: "Settled but not in my bank"
        case .settlementDelay: "Weekly settlement is late"
        case .earlySettlement: "Question about an early settlement"
        case .other: "Other payment question"
        }
    }

    /// The reference box matters when money was sent.
    var asksForReference: Bool { self == .notReceived || self == .earlySettlement }
    var asksForAmounts: Bool { self == .wrongAmount || self == .missingPayment || self == .notReceived }
}

enum PassengerIncident: String, CaseIterable, Identifiable, Sendable {
    case noShow = "no_show"
    case lateOrWaiting = "kept_waiting"
    case abusive = "abusive_behaviour"
    case safety = "safety_concern"
    case damage = "vehicle_damage"
    case other

    var id: String { rawValue }

    var title: String {
        switch self {
        case .noShow: "No-show"
        case .lateOrWaiting: "Kept me waiting"
        case .abusive: "Abusive or rude behaviour"
        case .safety: "Safety concern"
        case .damage: "Damaged the vehicle"
        case .other: "Other"
        }
    }
}

enum TicketStatus: String, Sendable, CaseIterable {
    case open, answered, replied, closed

    var title: String {
        switch self {
        case .open: "Open"
        case .answered: "Office replied"
        case .replied: "You replied"
        case .closed: "Closed"
        }
    }

    var explanation: String {
        switch self {
        case .open: "Sent. Waiting for the office to reply."
        case .answered: "The office replied. Read it and reply, mark it replied, or close the ticket."
        case .replied: "You replied. Waiting for the office."
        case .closed: "This ticket is closed."
        }
    }

    var color: Color {
        switch self {
        case .open: Brand.info
        case .answered: Brand.warning
        case .replied: Brand.info
        case .closed: Brand.muted
        }
    }

    var isActive: Bool { self != .closed }
}

struct SupportTicket: Identifiable, Hashable, Sendable {
    let id: Int64
    var createdAt: Date
    var lastMessageAt: Date
    var category: SupportCategory
    var subject: String
    var description: String
    var tripId: Int64?
    var passengerId: Int64?
    var details: [String: String]
    var status: TicketStatus
    var closedBy: String?
    var closedAt: Date?
    var resolutionNote: String?

    var reference: String { "#\(id)" }
}

struct SupportMessage: Identifiable, Hashable, Sendable {
    let id: Int64
    let ticketId: Int64
    let createdAt: Date
    let fromOffice: Bool
    let body: String
}

struct SupportTicketDraft: Sendable {
    var category: SupportCategory
    var subject: String
    var description: String
    var tripId: Int64?
    var passengerId: Int64?
    var details: [String: String]
}

// MARK: - Profile update requests

enum ProfileField: String, CaseIterable, Identifiable, Sendable {
    case name
    case mobile
    case alternatePhone = "alternate_phone"
    case email
    case bloodGroup = "blood_group"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .name: "Full name"
        case .mobile: "Mobile"
        case .alternatePhone: "Alternate phone"
        case .email: "Email"
        case .bloodGroup: "Blood group"
        }
    }

    static let bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]

    /// Nil when valid, otherwise what to fix. Same rules as the database checks.
    func problem(with raw: String, current: String?) -> String? {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.isEmpty { return "Enter the new \(title.lowercased())." }
        if let current, value.caseInsensitiveCompare(current.trimmingCharacters(in: .whitespaces)) == .orderedSame {
            return "That's what is already on file."
        }
        switch self {
        case .name:
            return value.count < 2 ? "Enter your full name." : (value.count > 100 ? "That name is too long." : nil)
        case .mobile, .alternatePhone:
            let digits = value.filter(\.isNumber)
            let allowed = value.allSatisfy { $0.isNumber || " +()-".contains($0) }
            return (allowed && (7...15).contains(digits.count)) ? nil : "Enter a valid phone number."
        case .email:
            let pattern = #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#
            return value.range(of: pattern, options: .regularExpression) == nil ? "Enter a valid email address." : nil
        case .bloodGroup:
            return Self.bloodGroups.contains(value) ? nil : "Choose a blood group."
        }
    }
}

enum ProfileRequestStatus: String, Sendable {
    case pending, approved, rejected, cancelled

    var title: String {
        switch self {
        case .pending: "Waiting for approval"
        case .approved: "Approved"
        case .rejected: "Not approved"
        case .cancelled: "Cancelled"
        }
    }

    var color: Color {
        switch self {
        case .pending: Brand.warning
        case .approved: Brand.success
        case .rejected: Brand.danger
        case .cancelled: Brand.muted
        }
    }
}

struct ProfileChangeRequest: Identifiable, Hashable, Sendable {
    let id: Int64
    let createdAt: Date
    let field: ProfileField
    let currentValue: String?
    let requestedValue: String
    let reason: String?
    var status: ProfileRequestStatus
    var resolutionNote: String?
}

// MARK: - Errors

enum SupportError: LocalizedError, Equatable {
    case notEnabled
    case alreadyPending
    case closed
    case noDriver

    var errorDescription: String? {
        switch self {
        case .notEnabled: "Support isn't set up for your company yet. Please call the office."
        case .alreadyPending: "You already have a request waiting for approval for this detail."
        case .closed: "This ticket is closed."
        case .noDriver: "Your driver profile could not be found."
        }
    }
}

// MARK: - Backend

protocol SupportBackend: Sendable {
    /// Throws `SupportError.notEnabled` when the tables do not exist yet.
    func fetchTickets() async throws -> [SupportTicket]
    func fetchMessages(ticketId: Int64) async throws -> [SupportMessage]
    func createTicket(_ draft: SupportTicketDraft) async throws -> SupportTicket
    func postMessage(ticketId: Int64, body: String) async throws -> SupportMessage
    /// Drivers may only set `.replied` or `.closed`.
    func setStatus(ticketId: Int64, status: TicketStatus) async throws
    func fetchProfileRequests() async throws -> [ProfileChangeRequest]
    func requestProfileChange(field: ProfileField, current: String?, value: String, reason: String?) async throws -> ProfileChangeRequest
}

struct LiveSupportBackend: SupportBackend {
    let client: SupabaseClient
    let orgId: Int64
    let driverId: Int64

    private static let ticketColumns = "id,created_at,last_message_at,category,subject,description,trip_id,passenger_id,details,status,closed_by,closed_at,resolution_note"

    func fetchTickets() async throws -> [SupportTicket] {
        try await guarded {
            let response = try await client.from("support_tickets").select(Self.ticketColumns)
                .eq("driver_id", value: String(driverId))
                .order("last_message_at", ascending: false).limit(200).execute()
            return try PaymentJSON.rows(from: response.data).compactMap(Self.ticket)
        }
    }

    func fetchMessages(ticketId: Int64) async throws -> [SupportMessage] {
        try await guarded {
            let response = try await client.from("support_ticket_messages").select("id,ticket_id,created_at,author,body")
                .eq("ticket_id", value: String(ticketId))
                .order("created_at", ascending: true).limit(500).execute()
            return try PaymentJSON.rows(from: response.data).map(Self.message)
        }
    }

    func createTicket(_ draft: SupportTicketDraft) async throws -> SupportTicket {
        var details = draft.details.mapValues(AnyJSON.string)
        details["reported_from"] = .string("ios")
        let row = TicketRow(
            org_id: orgId, driver_id: driverId, category: draft.category.rawValue,
            subject: draft.subject, description: draft.description,
            trip_id: draft.tripId, passenger_id: draft.passengerId, details: .object(details)
        )
        return try await guarded {
            let response = try await client.from("support_tickets").insert(row).select(Self.ticketColumns).execute()
            guard let saved = try PaymentJSON.rows(from: response.data).first.flatMap(Self.ticket) else {
                throw SupportError.notEnabled
            }
            return saved
        }
    }

    func postMessage(ticketId: Int64, body: String) async throws -> SupportMessage {
        struct Row: Encodable { let ticket_id: Int64; let author: String; let body: String }
        return try await guarded {
            let response = try await client.from("support_ticket_messages")
                .insert(Row(ticket_id: ticketId, author: "driver", body: body))
                .select("id,ticket_id,created_at,author,body").execute()
            guard let row = try PaymentJSON.rows(from: response.data).first else { throw SupportError.closed }
            return Self.message(row)
        }
    }

    func setStatus(ticketId: Int64, status: TicketStatus) async throws {
        struct Patch: Encodable { let status: String }
        try await guarded {
            try await client.from("support_tickets").update(Patch(status: status.rawValue))
                .eq("id", value: String(ticketId)).execute()
        }
    }

    func fetchProfileRequests() async throws -> [ProfileChangeRequest] {
        try await guarded {
            let response = try await client.from("profile_change_requests").select("*")
                .eq("driver_id", value: String(driverId))
                .order("created_at", ascending: false).limit(100).execute()
            return try PaymentJSON.rows(from: response.data).compactMap(Self.request)
        }
    }

    func requestProfileChange(field: ProfileField, current: String?, value: String, reason: String?) async throws -> ProfileChangeRequest {
        struct Row: Encodable {
            let org_id: Int64; let driver_id: Int64; let field: String
            let current_value: String?; let requested_value: String; let reason: String?
        }
        let row = Row(org_id: orgId, driver_id: driverId, field: field.rawValue,
                      current_value: current, requested_value: value, reason: reason)
        return try await guarded {
            do {
                let response = try await client.from("profile_change_requests").insert(row).select().execute()
                guard let saved = try PaymentJSON.rows(from: response.data).first.flatMap(Self.request) else {
                    throw SupportError.notEnabled
                }
                return saved
            } catch let error as PostgrestError where error.code == "23505" {
                throw SupportError.alreadyPending
            }
        }
    }

    // MARK: Helpers

    private func guarded<T>(_ work: () async throws -> T) async throws -> T {
        do {
            return try await work()
        } catch where Self.isMissingTable(error) {
            throw SupportError.notEnabled
        }
    }

    /// The support tables are not deployed yet (PostgREST "relation does not exist" / schema cache miss).
    static func isMissingTable(_ error: Error) -> Bool {
        if let error = error as? PostgrestError {
            if error.code == "42P01" || error.code == "PGRST205" { return true }
            return error.message.contains("does not exist") || error.message.contains("Could not find the table")
        }
        return false
    }

    private struct TicketRow: Encodable {
        let org_id: Int64
        let driver_id: Int64
        let category: String
        let subject: String
        let description: String
        let trip_id: Int64?
        let passenger_id: Int64?
        let details: AnyJSON
    }

    private static func date(_ value: Any?) -> Date? {
        BackendDate.parse(PaymentJSON.stringOrNil(value))
    }

    static func ticket(_ row: [String: Any]) -> SupportTicket? {
        guard let id = PaymentJSON.intOrNil(row["id"]) else { return nil }
        var details: [String: String] = [:]
        if let object = row["details"] as? [String: Any] {
            for (key, value) in object {
                if let text = PaymentJSON.stringOrNil(value) { details[key] = text }
            }
        }
        let created = date(row["created_at"]) ?? Date()
        return SupportTicket(
            id: Int64(id),
            createdAt: created,
            lastMessageAt: date(row["last_message_at"]) ?? created,
            category: SupportCategory(rawValue: PaymentJSON.string(row["category"], "other")) ?? .other,
            subject: PaymentJSON.string(row["subject"], ""),
            description: PaymentJSON.string(row["description"], ""),
            tripId: PaymentJSON.intOrNil(row["trip_id"]),
            passengerId: PaymentJSON.intOrNil(row["passenger_id"]),
            details: details,
            status: TicketStatus(rawValue: PaymentJSON.string(row["status"], "open")) ?? .open,
            closedBy: PaymentJSON.stringOrNil(row["closed_by"]),
            closedAt: date(row["closed_at"]),
            resolutionNote: PaymentJSON.stringOrNil(row["resolution_note"])
        )
    }

    static func message(_ row: [String: Any]) -> SupportMessage {
        SupportMessage(
            id: Int64(PaymentJSON.int(row["id"], 0)),
            ticketId: Int64(PaymentJSON.int(row["ticket_id"], 0)),
            createdAt: date(row["created_at"]) ?? Date(),
            fromOffice: PaymentJSON.string(row["author"], "driver") == "office",
            body: PaymentJSON.string(row["body"], "")
        )
    }

    static func request(_ row: [String: Any]) -> ProfileChangeRequest? {
        guard let id = PaymentJSON.intOrNil(row["id"]),
              let field = ProfileField(rawValue: PaymentJSON.string(row["field"], "")) else { return nil }
        return ProfileChangeRequest(
            id: Int64(id),
            createdAt: date(row["created_at"]) ?? Date(),
            field: field,
            currentValue: PaymentJSON.stringOrNil(row["current_value"]),
            requestedValue: PaymentJSON.string(row["requested_value"], ""),
            reason: PaymentJSON.stringOrNil(row["reason"]),
            status: ProfileRequestStatus(rawValue: PaymentJSON.string(row["status"], "pending")) ?? .pending,
            resolutionNote: PaymentJSON.stringOrNil(row["resolution_note"])
        )
    }
}

/// Design mode: a payment ticket the office answered, a closed app ticket, and a pending blood group request.
actor MockSupportBackend: SupportBackend {
    static let shared = MockSupportBackend()

    private var tickets: [SupportTicket]
    private var messages: [Int64: [SupportMessage]]
    private var requests: [ProfileChangeRequest]
    private var nextId: Int64 = 1300

    init() {
        let now = Date()
        func ago(_ seconds: TimeInterval) -> Date { now.addingTimeInterval(-seconds) }
        let day: TimeInterval = 86_400
        let paymentDetails: [String: String] = [
            "issue": PaymentIssue.notReceived.rawValue,
            "payment_reference": "ACH-20261206-48812",
            "expected_amount": "25.00",
            "trip_label": "Trip UR-1031 · Marcus Lee",
        ]
        let payment = SupportTicket(
            id: 1201, createdAt: ago(2 * day), lastMessageAt: ago(3 * 3600), category: .payment,
            subject: "Trip UR-1031 settled but not received",
            description: "The app shows trip UR-1031 as paid on 6 Dec, but the money isn't in my account yet.",
            tripId: 31, passengerId: nil, details: paymentDetails,
            status: .answered, closedBy: nil, closedAt: nil, resolutionNote: nil
        )
        let app = SupportTicket(
            id: 1188, createdAt: ago(9 * day), lastMessageAt: ago(8 * day), category: .app,
            subject: "Map didn't load", description: "The map stayed grey this morning.",
            tripId: nil, passengerId: nil, details: [:],
            status: .closed, closedBy: "driver", closedAt: ago(8 * day), resolutionNote: nil
        )
        tickets = [payment, app]
        let officeAnswer = "Thanks Alex. We've asked the bank to trace ACH-20261206-48812. "
            + "Can you confirm the last 4 digits of the account you expect it in?"
        messages = [
            1201: [SupportMessage(id: 1, ticketId: 1201, createdAt: ago(3 * 3600), fromOffice: true, body: officeAnswer)],
            1188: [
                SupportMessage(id: 2, ticketId: 1188, createdAt: ago(8 * day + 3600), fromOffice: true,
                               body: "Please update the app and try again."),
                SupportMessage(id: 3, ticketId: 1188, createdAt: ago(8 * day), fromOffice: false, body: "Works now, thanks."),
            ],
        ]
        requests = [
            ProfileChangeRequest(id: 41, createdAt: ago(day), field: .bloodGroup, currentValue: "O+", requestedValue: "O-",
                                 reason: "Wrong group on file", status: .pending, resolutionNote: nil),
        ]
    }

    func fetchTickets() async throws -> [SupportTicket] {
        try await Task.sleep(nanoseconds: 250_000_000)
        return tickets.sorted { $0.lastMessageAt > $1.lastMessageAt }
    }

    func fetchMessages(ticketId: Int64) async throws -> [SupportMessage] {
        messages[ticketId] ?? []
    }

    func createTicket(_ draft: SupportTicketDraft) async throws -> SupportTicket {
        try await Task.sleep(nanoseconds: 400_000_000)
        nextId += 1
        let ticket = SupportTicket(
            id: nextId, createdAt: Date(), lastMessageAt: Date(), category: draft.category,
            subject: draft.subject, description: draft.description, tripId: draft.tripId,
            passengerId: draft.passengerId, details: draft.details, status: .open,
            closedBy: nil, closedAt: nil, resolutionNote: nil
        )
        tickets.insert(ticket, at: 0)
        return ticket
    }

    func postMessage(ticketId: Int64, body: String) async throws -> SupportMessage {
        guard let index = tickets.firstIndex(where: { $0.id == ticketId }) else { throw SupportError.notEnabled }
        guard tickets[index].status != .closed else { throw SupportError.closed }
        nextId += 1
        let message = SupportMessage(id: nextId, ticketId: ticketId, createdAt: Date(), fromOffice: false, body: body)
        messages[ticketId, default: []].append(message)
        tickets[index].status = .replied
        tickets[index].lastMessageAt = message.createdAt
        return message
    }

    func setStatus(ticketId: Int64, status: TicketStatus) async throws {
        guard let index = tickets.firstIndex(where: { $0.id == ticketId }) else { return }
        guard tickets[index].status != .closed else { throw SupportError.closed }
        tickets[index].status = status
        if status == .closed {
            tickets[index].closedBy = "driver"
            tickets[index].closedAt = Date()
        }
    }

    func fetchProfileRequests() async throws -> [ProfileChangeRequest] {
        requests
    }

    func requestProfileChange(field: ProfileField, current: String?, value: String, reason: String?) async throws -> ProfileChangeRequest {
        try await Task.sleep(nanoseconds: 300_000_000)
        if requests.contains(where: { $0.field == field && $0.status == .pending }) { throw SupportError.alreadyPending }
        nextId += 1
        let request = ProfileChangeRequest(id: nextId, createdAt: Date(), field: field, currentValue: current,
                                           requestedValue: value, reason: reason, status: .pending, resolutionNote: nil)
        requests.insert(request, at: 0)
        return request
    }
}

extension AuthService {
    func supportBackend(for user: DBUser) throws -> any SupportBackend {
        if DemoMode.isActive { return MockSupportBackend.shared }
        guard let orgId = user.orgId, let driverId = user.driverId else { throw SupportError.noDriver }
        return LiveSupportBackend(client: try requireClient(), orgId: orgId, driverId: driverId)
    }
}
