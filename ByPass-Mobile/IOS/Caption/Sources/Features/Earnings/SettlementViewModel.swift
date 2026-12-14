import Foundation
import Observation
import SwiftUI

/// Where a trip's money is. Worked out from what the app already holds: the trip, its earnings (estimate or
/// the office's ledger line in `payment_run_items`), the org's schedule and the driver's early requests.
enum TripSettlement: Equatable {
    /// Earnings are still loading.
    case loading
    /// Nothing is owed: cancelled, not billable, or no pay rate.
    case notPayable(String)
    /// Completed, not settled yet: goes into the regular weekly settlement prepared on `runDate`.
    /// `declined` is an earlier early request the office turned down.
    case awaitingWeekly(amount: Double, runDate: Date, declined: EarlySettlementRequest?)
    /// In an open early settlement request.
    case earlyRequested(amount: Double, request: EarlySettlementRequest)
    /// The office has settled it (ledger line), payment not sent yet.
    case settledPending(ConfirmedRunItem)
    /// Paid through the regular settlement.
    case paid(ConfirmedRunItem)
    /// Paid through an early settlement request (no ledger line read yet).
    case paidEarly(EarlySettlementRequest, amount: Double)

    var title: String {
        switch self {
        case .loading: "Loading"
        case .notPayable(let reason): reason
        case .awaitingWeekly: "Unsettled"
        case .earlyRequested(_, let request): request.status == .approved ? "Early settlement approved" : "Early settlement requested"
        case .settledPending: "Settled · payment pending"
        case .paid, .paidEarly: "Paid"
        }
    }

    var color: Color {
        switch self {
        case .loading, .notPayable: Brand.muted
        case .awaitingWeekly: Brand.info
        case .earlyRequested, .settledPending: Brand.warning
        case .paid, .paidEarly: Brand.success
        }
    }

    /// Unsettled trips can be put in an early settlement request.
    var isEligibleForEarly: Bool {
        switch self {
        case .awaitingWeekly(let amount, _, _): amount > 0
        case .settledPending(let line): line.outstanding > 0
        default: false
        }
    }

    var isPaid: Bool {
        switch self {
        case .paid, .paidEarly: true
        default: false
        }
    }

    /// The amount shown for the trip, when there is one.
    var amount: Double? {
        switch self {
        case .awaitingWeekly(let amount, _, _), .earlyRequested(let amount, _), .paidEarly(_, let amount): amount
        case .settledPending(let line), .paid(let line): line.netAmount
        case .loading, .notPayable: nil
        }
    }

    /// Transaction / reference number for paid trips.
    var reference: String? {
        switch self {
        case .paid(let line): line.paymentReference
        case .paidEarly(let request, _): request.paymentReference
        default: nil
        }
    }

    var paidAt: Date? {
        switch self {
        case .paid(let line): line.paidAt
        case .paidEarly(let request, _): request.paidAt
        default: nil
        }
    }
}

@MainActor
@Observable
final class SettlementViewModel {
    private(set) var schedule = SettlementSchedule()
    private(set) var requests: [EarlySettlementRequest] = []
    private(set) var queries: [PayoutQuery] = []
    /// False until the backend has the early settlement table.
    private(set) var earlyEnabled = true
    private(set) var isLoaded = false

    private let backend: any SettlementBackend

    init(backend: any SettlementBackend) {
        self.backend = backend
    }

    func load() async {
        let backend = self.backend
        async let schedule = try? backend.fetchSchedule()
        async let queries = try? backend.fetchQueries()
        do {
            requests = try await backend.fetchEarlyRequests()
            earlyEnabled = true
        } catch SettlementError.notEnabled {
            earlyEnabled = false
        } catch {
            // Keep what we had; the screen still works without request history.
        }
        if let loaded = await schedule { self.schedule = loaded }
        if let loaded = await queries { self.queries = loaded }
        isLoaded = true
    }

    // MARK: Status

    func settlement(for trip: Trip, earnings model: TripEarningsViewModel?) -> TripSettlement {
        guard let model else { return .notPayable("No pay rate") }
        let result = model.earnings(for: trip)
        if let line = result.confirmed {
            if line.isPaid || line.outstanding <= 0 { return .paid(line) }
            if let request = openRequest(containing: trip.id) { return .earlyRequested(amount: line.netAmount, request: request) }
            return .settledPending(line)
        }
        if let paidEarly = requests.first(where: { $0.status == .paid && $0.tripIds.contains(trip.id) }) {
            return .paidEarly(paidEarly, amount: result.headlineAmount)
        }
        if model.lastSynced == nil && model.lastError == nil { return .loading }
        guard trip.tripStatus == .completed else { return .notPayable(trip.tripStatus == .cancelled ? "Cancelled · not payable" : "Not finished") }
        guard result.hasProfiles else { return .notPayable("No pay rate") }
        guard !result.isSkipped, result.isBillable else { return .notPayable("Not payable") }
        if let request = openRequest(containing: trip.id) {
            return .earlyRequested(amount: result.headlineAmount, request: request)
        }
        let declined = requests.first { $0.status == .rejected && $0.tripIds.contains(trip.id) }
        return .awaitingWeekly(amount: result.headlineAmount, runDate: schedule.runDate(forWeekOf: tripDay(trip)), declined: declined)
    }

    func openRequest(containing tripId: Int64) -> EarlySettlementRequest? {
        requests.first { $0.status.isOpen && $0.tripIds.contains(tripId) }
    }

    func openQuery(forTrip tripId: Int64) -> PayoutQuery? {
        queries.first { $0.tripId == tripId && $0.isOpen }
    }

    func latestQuery(forTrip tripId: Int64) -> PayoutQuery? {
        queries.first { $0.tripId == tripId }
    }

    /// Trips that can go in an early settlement request.
    func eligible(_ trips: [Trip], earnings: TripEarningsViewModel?) -> [Trip] {
        trips.filter { settlement(for: $0, earnings: earnings).isEligibleForEarly }
    }

    /// Eligible trips completed in the current settlement week.
    func weekToDate(_ trips: [Trip], earnings: TripEarningsViewModel?, now: Date = Date()) -> [Trip] {
        let week = schedule.week(containing: now)
        return eligible(trips, earnings: earnings).filter { week.contains(tripDay($0)) }
    }

    func tripDay(_ trip: Trip) -> Date {
        PaymentDates.parseDate(trip.tripDate ?? trip.appointmentDate) ?? Date()
    }

    // MARK: Actions

    func requestEarly(trips: [Trip], scope: EarlySettlementScope, note: String?, earnings: TripEarningsViewModel?) async throws {
        let lines: [EarlySettlementLine] = trips.compactMap { trip in
            let status = settlement(for: trip, earnings: earnings)
            guard status.isEligibleForEarly, let amount = status.amount else { return nil }
            if case .settledPending(let line) = status { return EarlySettlementLine(tripId: trip.id, amount: line.outstanding, isConfirmed: true) }
            return EarlySettlementLine(tripId: trip.id, amount: amount, isConfirmed: false)
        }
        guard !lines.isEmpty else { return }
        let trimmed = note?.trimmingCharacters(in: .whitespacesAndNewlines)
        let saved = try await backend.requestEarlySettlement(
            scope: scope, lines: lines, currency: schedule.currency, note: trimmed?.isEmpty == false ? trimmed : nil
        )
        requests.insert(saved, at: 0)
    }

    func raiseQuery(for trip: Trip, reason: PayoutQueryReason, details: String?, earnings: TripEarningsViewModel?) async throws {
        let result = earnings?.earnings(for: trip)
        let trimmed = details?.trimmingCharacters(in: .whitespacesAndNewlines)
        let draft = PayoutQueryDraft(
            tripId: trip.id, reason: reason, details: trimmed?.isEmpty == false ? trimmed : nil,
            reportedAmount: result?.headlineAmount ?? 0, currency: result?.currency ?? "INR",
            profileId: result?.calculation.profile?.id, profileName: result?.calculation.profile?.name,
            confirmed: result?.confirmed
        )
        let saved = try await backend.raiseQuery(draft)
        queries.insert(saved, at: 0)
    }
}
