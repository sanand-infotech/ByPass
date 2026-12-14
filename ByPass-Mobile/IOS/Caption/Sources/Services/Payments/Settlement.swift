import Foundation
import Supabase

/// "$25.00" style money text for the settlement screens, matching the rest of the app.
func moneyText(_ amount: Double, currency: String = "INR") -> String {
    amount.formatted(.currency(code: currency.isEmpty ? "INR" : currency))
}

// MARK: - Schedule

/// The org's settlement schedule from `payment_settings`. Drivers can read it once
/// `database_migration_payment_driver_settlement.sql` is applied; until then the column defaults are used
/// (weeks start Monday, weekly), and `fromOrg` is false so the screen does not promise a weekday.
struct SettlementSchedule: Equatable, Sendable {
    /// ISO weekday the settlement week starts on: 1 = Monday ... 7 = Sunday.
    var weekStart = 1
    var autoGenerate = false
    /// `payment_period_frequency`: daily, weekly, biweekly, monthly, custom.
    var frequency = "weekly"
    /// ISO weekday automatic settlements run on, when the office set one.
    var runWeekday: Int?
    var currency = "INR"
    var timeZone: TimeZone = .current
    /// True when read from the org's settings row.
    var fromOrg = false

    var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.firstWeekday = Self.calendarWeekday(iso: weekStart)
        calendar.timeZone = timeZone
        return calendar
    }

    /// The settlement week that contains `date`: `start <= date < end`.
    func week(containing date: Date) -> DateInterval {
        let calendar = calendar
        let start = calendar.dateInterval(of: .weekOfYear, for: date)?.start ?? calendar.startOfDay(for: date)
        let end = calendar.date(byAdding: .day, value: 7, to: start) ?? start
        return DateInterval(start: start, end: end)
    }

    /// When the regular settlement covering `date`'s week is prepared: the first run weekday on or after the
    /// week closes. Without a configured run day, the day the week closes.
    func runDate(forWeekOf date: Date) -> Date {
        let calendar = calendar
        let weekEnd = week(containing: date).end
        guard let iso = runWeekday else { return weekEnd }
        let target = Self.calendarWeekday(iso: iso)
        var day = weekEnd
        for _ in 0..<7 {
            if calendar.component(.weekday, from: day) == target { return day }
            day = calendar.date(byAdding: .day, value: 1, to: day) ?? day
        }
        return weekEnd
    }

    var cadenceTitle: String {
        switch frequency {
        case "daily": "Daily"
        case "biweekly": "Every two weeks"
        case "monthly": "Monthly"
        case "custom": "Custom schedule"
        default: "Weekly"
        }
    }

    var weekStartName: String { Self.weekdayName(iso: weekStart) }
    var weekEndName: String { Self.weekdayName(iso: (weekStart + 5) % 7 + 1) }
    var runWeekdayName: String? { runWeekday.map(Self.weekdayName(iso:)) }

    /// One line for the Earnings header, e.g. "Every Monday, for trips from the previous Monday to Sunday."
    var summary: String {
        let span = "\(weekStartName) to \(weekEndName)"
        if frequency == "weekly" || !fromOrg {
            if let day = runWeekdayName, autoGenerate {
                return "Settled automatically every \(day) for trips completed the week before (\(span))."
            }
            return "Settled every week for trips completed \(span), after the week closes."
        }
        return "\(cadenceTitle) settlements. Trips are settled after their period closes."
    }

    static func calendarWeekday(iso: Int) -> Int { iso % 7 + 1 }

    static func weekdayName(iso: Int) -> String {
        let names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
        return names[max(1, min(7, iso)) - 1]
    }
}

// MARK: - Early settlement

enum EarlySettlementScope: String, Sendable, CaseIterable {
    case selectedTrips = "selected_trips"
    case weekToDate = "week_to_date"

    var title: String { self == .selectedTrips ? "Selected trips" : "This week so far" }
}

enum EarlySettlementStatus: String, Sendable {
    case requested, approved, rejected, paid, cancelled

    var title: String {
        switch self {
        case .requested: "Requested"
        case .approved: "Approved"
        case .rejected: "Declined"
        case .paid: "Paid"
        case .cancelled: "Cancelled"
        }
    }

    /// Still waiting on the office: its trips cannot be requested again.
    var isOpen: Bool { self == .requested || self == .approved }
}

struct EarlySettlementRequest: Identifiable, Hashable, Sendable {
    var id: Int64
    var createdAt: Date
    var scope: EarlySettlementScope
    var tripIds: [Int64]
    var requestedAmount: Double
    var currency: String
    var status: EarlySettlementStatus
    var note: String?
    var resolutionNote: String?
    var paymentReference: String?
    var paidAt: Date?

    init(id: Int64, createdAt: Date, scope: EarlySettlementScope, tripIds: [Int64], requestedAmount: Double,
         currency: String = "INR", status: EarlySettlementStatus, note: String? = nil, resolutionNote: String? = nil,
         paymentReference: String? = nil, paidAt: Date? = nil) {
        self.id = id
        self.createdAt = createdAt
        self.scope = scope
        self.tripIds = tripIds
        self.requestedAmount = requestedAmount
        self.currency = currency
        self.status = status
        self.note = note
        self.resolutionNote = resolutionNote
        self.paymentReference = paymentReference
        self.paidAt = paidAt
    }

    init(json: [String: Any]) {
        let ids = (json["trip_ids"] as? [Any] ?? []).map { PaymentJSON.int($0) }
        self.init(
            id: PaymentJSON.int(json["id"]),
            createdAt: PaymentDates.parseTimestamp(PaymentJSON.stringOrNil(json["created_at"]))?.date ?? Date(),
            scope: EarlySettlementScope(rawValue: PaymentJSON.string(json["scope"])) ?? .selectedTrips,
            tripIds: ids,
            requestedAmount: PaymentJSON.double(json["requested_amount"]),
            currency: PaymentJSON.string(json["currency"], "INR"),
            status: EarlySettlementStatus(rawValue: PaymentJSON.string(json["status"])) ?? .requested,
            note: PaymentJSON.stringOrNil(json["note"]),
            resolutionNote: PaymentJSON.stringOrNil(json["resolution_note"]),
            paymentReference: PaymentJSON.stringOrNil(json["payment_reference"]),
            paidAt: PaymentDates.parseTimestamp(PaymentJSON.stringOrNil(json["paid_at"]))?.date
        )
    }
}

/// One trip in a new early settlement request, with the figure the driver was shown.
struct EarlySettlementLine: Sendable {
    let tripId: Int64
    let amount: Double
    let isConfirmed: Bool
}

// MARK: - Payment queries

/// Reason keys stored in `trip_payout_disputes.reason`, shared with the Flutter app and the admin console.
enum PayoutQueryReason: String, CaseIterable, Identifiable, Sendable {
    case paymentNotReceived = "payment_not_received"
    case amountTooLow = "amount_too_low"
    case distanceWrong = "distance_wrong"
    case timeNotCounted = "time_not_counted"
    case surchargeMissing = "surcharge_missing"
    case tripNotPaid = "trip_not_paid"
    case tripWasCancelled = "trip_was_cancelled"
    case other

    var id: String { rawValue }

    var title: String {
        switch self {
        case .paymentNotReceived: "Settled, but not in my bank account"
        case .amountTooLow: "Amount looks too low"
        case .distanceWrong: "Distance recorded is wrong"
        case .timeNotCounted: "My time was not counted"
        case .surchargeMissing: "Missing surcharge"
        case .tripNotPaid: "Trip was never paid"
        case .tripWasCancelled: "I completed it but it shows cancelled"
        case .other: "Something else"
        }
    }
}

struct PayoutQuery: Identifiable, Hashable, Sendable {
    var id: Int64
    var tripId: Int64
    var reason: String
    var details: String?
    var status: String
    var resolutionNote: String?
    var createdAt: Date

    var isOpen: Bool { status == "open" || status == "under_review" }

    var statusTitle: String {
        switch status {
        case "open": "Open"
        case "under_review": "Under review"
        case "resolved": "Resolved"
        case "rejected": "Closed"
        default: status.capitalized
        }
    }

    var reasonTitle: String { PayoutQueryReason(rawValue: reason)?.title ?? reason }

    init(id: Int64, tripId: Int64, reason: String, details: String? = nil, status: String = "open",
         resolutionNote: String? = nil, createdAt: Date = Date()) {
        self.id = id
        self.tripId = tripId
        self.reason = reason
        self.details = details
        self.status = status
        self.resolutionNote = resolutionNote
        self.createdAt = createdAt
    }

    init(json: [String: Any]) {
        self.init(
            id: PaymentJSON.int(json["id"]),
            tripId: PaymentJSON.int(json["trip_id"]),
            reason: PaymentJSON.string(json["reason"], "other"),
            details: PaymentJSON.stringOrNil(json["details"]),
            status: PaymentJSON.string(json["status"], "open"),
            resolutionNote: PaymentJSON.stringOrNil(json["resolution_note"]),
            createdAt: PaymentDates.parseTimestamp(PaymentJSON.stringOrNil(json["created_at"]))?.date ?? Date()
        )
    }
}

/// What the driver sends with a query: the reason, their note, and a frozen copy of what they were shown.
struct PayoutQueryDraft: Sendable {
    var tripId: Int64
    var reason: PayoutQueryReason
    var details: String?
    var reportedAmount: Double
    var currency: String
    var profileId: Int64?
    var profileName: String?
    var confirmed: ConfirmedRunItem?
}

// MARK: - Errors

enum SettlementError: LocalizedError, Equatable {
    /// The backend tables for this feature are not installed yet.
    case notEnabled
    case alreadyRequested
    case alreadyQueried
    case noDriver

    var errorDescription: String? {
        switch self {
        case .notEnabled:
            "Early settlement isn't enabled for your organisation yet. Your trips will be settled in the regular weekly settlement."
        case .alreadyRequested:
            "One or more of these trips already has an open early settlement request."
        case .alreadyQueried:
            "You already have an open query for this trip. The office will reply to it."
        case .noDriver:
            "Your driver profile is not set up. Contact dispatch."
        }
    }
}

// MARK: - Backend

protocol SettlementBackend: Sendable {
    func fetchSchedule() async throws -> SettlementSchedule?
    /// Throws `SettlementError.notEnabled` when the requests table does not exist yet.
    func fetchEarlyRequests() async throws -> [EarlySettlementRequest]
    func requestEarlySettlement(scope: EarlySettlementScope, lines: [EarlySettlementLine], currency: String,
                                note: String?) async throws -> EarlySettlementRequest
    func fetchQueries() async throws -> [PayoutQuery]
    func raiseQuery(_ draft: PayoutQueryDraft) async throws -> PayoutQuery
}

struct LiveSettlementBackend: SettlementBackend {
    let client: SupabaseClient
    let orgId: Int64
    let driverId: Int64

    func fetchSchedule() async throws -> SettlementSchedule? {
        let response = try await client.from("payment_settings").select("*").eq("org_id", value: String(orgId)).limit(1).execute()
        guard let row = try PaymentJSON.rows(from: response.data).first else { return nil }
        var schedule = SettlementSchedule()
        schedule.weekStart = Int(PaymentJSON.int(row["week_start"], 1))
        schedule.autoGenerate = PaymentJSON.bool(row["auto_generate"])
        schedule.frequency = PaymentJSON.string(row["auto_generate"] as? Bool == true ? row["auto_generate_frequency"] : row["default_frequency"], "weekly")
        schedule.runWeekday = PaymentJSON.intOrNil(row["auto_generate_weekday"]).map(Int.init)
        schedule.currency = PaymentJSON.string(row["currency"], "INR")
        if let zone = PaymentJSON.stringOrNil(row["timezone"]).flatMap(TimeZone.init(identifier:)) { schedule.timeZone = zone }
        schedule.fromOrg = true
        return schedule
    }

    func fetchEarlyRequests() async throws -> [EarlySettlementRequest] {
        do {
            let response = try await client.from("early_settlement_requests").select("*")
                .eq("driver_id", value: String(driverId)).order("created_at", ascending: false).limit(100).execute()
            return try PaymentJSON.rows(from: response.data).map(EarlySettlementRequest.init(json:))
        } catch where Self.isMissingTable(error) {
            throw SettlementError.notEnabled
        }
    }

    func requestEarlySettlement(scope: EarlySettlementScope, lines: [EarlySettlementLine], currency: String,
                                note: String?) async throws -> EarlySettlementRequest {
        let total = lines.reduce(0) { $0 + $1.amount }
        let snapshot: AnyJSON = .object([
            "trips": .array(lines.map { line in
                .object([
                    "trip_id": .integer(Int(line.tripId)),
                    "amount": .double(PaymentMath.toMoney(line.amount)),
                    "confirmed": .bool(line.isConfirmed),
                ])
            }),
            "requested_from": .string("ios"),
        ])
        let row = EarlyRequestRow(
            org_id: orgId, driver_id: driverId, scope: scope.rawValue, trip_ids: lines.map(\.tripId),
            requested_amount: PaymentMath.toMoney(total), currency: currency, note: note, snapshot: snapshot
        )
        do {
            let response = try await client.from("early_settlement_requests").insert(row).select().execute()
            guard let saved = try PaymentJSON.rows(from: response.data).first else { throw SettlementError.notEnabled }
            return EarlySettlementRequest(json: saved)
        } catch where Self.isMissingTable(error) {
            throw SettlementError.notEnabled
        } catch let error as PostgrestError where error.code == "23505" {
            throw SettlementError.alreadyRequested
        }
    }

    func fetchQueries() async throws -> [PayoutQuery] {
        do {
            let response = try await client.from("trip_payout_disputes").select("id,trip_id,reason,details,status,resolution_note,created_at")
                .eq("driver_id", value: String(driverId)).order("created_at", ascending: false).limit(200).execute()
            return try PaymentJSON.rows(from: response.data).map(PayoutQuery.init(json:))
        } catch where Self.isMissingTable(error) {
            return []
        }
    }

    func raiseQuery(_ draft: PayoutQueryDraft) async throws -> PayoutQuery {
        var snapshot: [String: AnyJSON] = [
            "reported_from": .string("ios"),
            "reported_at_display": .object(["net_amount": .double(PaymentMath.toMoney(draft.reportedAmount))]),
        ]
        if let line = draft.confirmed {
            snapshot["settlement"] = .object([
                "run_item_id": .integer(Int(line.id)),
                "net_amount": .double(line.netAmount),
                "paid_amount": .double(line.paidAmount),
                "is_paid": .bool(line.isPaid),
                "paid_at": line.paidAt.map { .string(ISO8601DateFormatter().string(from: $0)) } ?? .null,
                "payment_reference": line.paymentReference.map(AnyJSON.string) ?? .null,
            ])
        }
        let row = DisputeRow(
            org_id: orgId, trip_id: draft.tripId, driver_id: driverId, reason: draft.reason.rawValue,
            details: draft.details, reported_amount: PaymentMath.toMoney(draft.reportedAmount),
            reported_currency: draft.currency, reported_profile_id: draft.profileId,
            reported_profile_name: draft.profileName, snapshot: .object(snapshot),
            confirmed_amount: draft.confirmed?.netAmount, confirmed_run_item_id: draft.confirmed?.id
        )
        do {
            let response = try await client.from("trip_payout_disputes").insert(row)
                .select("id,trip_id,reason,details,status,resolution_note,created_at").execute()
            guard let saved = try PaymentJSON.rows(from: response.data).first else {
                return PayoutQuery(id: 0, tripId: draft.tripId, reason: draft.reason.rawValue, details: draft.details)
            }
            return PayoutQuery(json: saved)
        } catch let error as PostgrestError where error.code == "23505" {
            throw SettlementError.alreadyQueried
        }
    }

    /// PostgREST "relation does not exist" / "table not in schema cache".
    static func isMissingTable(_ error: Error) -> Bool {
        if let error = error as? PostgrestError {
            if error.code == "42P01" || error.code == "PGRST205" { return true }
            return error.message.contains("does not exist") || error.message.contains("Could not find the table")
        }
        return false
    }

    private struct EarlyRequestRow: Encodable {
        let org_id: Int64
        let driver_id: Int64
        let scope: String
        let trip_ids: [Int64]
        let requested_amount: Double
        let currency: String
        let note: String?
        let snapshot: AnyJSON
    }

    private struct DisputeRow: Encodable {
        let org_id: Int64
        let trip_id: Int64
        let driver_id: Int64
        let reason: String
        let details: String?
        let reported_amount: Double
        let reported_currency: String
        let reported_profile_id: Int64?
        let reported_profile_name: String?
        let snapshot: AnyJSON
        let confirmed_amount: Double?
        let confirmed_run_item_id: Int64?
    }
}

/// Design-mode settlements: weekly on Mondays, one open early request (trip 33), nothing queried yet.
actor MockSettlementBackend: SettlementBackend {
    private var requests: [EarlySettlementRequest] = [
        EarlySettlementRequest(
            id: 71, createdAt: Date().addingTimeInterval(-26 * 3600), scope: .selectedTrips, tripIds: [33],
            requestedAmount: 31.30, status: .requested, note: "Car repair this week"
        )
    ]
    private var queries: [PayoutQuery] = []

    func fetchSchedule() async throws -> SettlementSchedule? {
        var schedule = SettlementSchedule()
        schedule.autoGenerate = true
        schedule.runWeekday = 1
        schedule.fromOrg = true
        return schedule
    }

    func fetchEarlyRequests() async throws -> [EarlySettlementRequest] {
        try await Task.sleep(nanoseconds: 300_000_000)
        return requests
    }

    func requestEarlySettlement(scope: EarlySettlementScope, lines: [EarlySettlementLine], currency: String,
                                note: String?) async throws -> EarlySettlementRequest {
        try await Task.sleep(nanoseconds: 500_000_000)
        let ids = Set(lines.map(\.tripId))
        if requests.contains(where: { $0.status.isOpen && !ids.isDisjoint(with: $0.tripIds) }) {
            throw SettlementError.alreadyRequested
        }
        let request = EarlySettlementRequest(
            id: Int64(100 + requests.count), createdAt: Date(), scope: scope, tripIds: lines.map(\.tripId),
            requestedAmount: lines.reduce(0) { $0 + $1.amount }, currency: currency, status: .requested, note: note
        )
        requests.insert(request, at: 0)
        return request
    }

    func fetchQueries() async throws -> [PayoutQuery] { queries }

    func raiseQuery(_ draft: PayoutQueryDraft) async throws -> PayoutQuery {
        try await Task.sleep(nanoseconds: 400_000_000)
        if queries.contains(where: { $0.tripId == draft.tripId && $0.isOpen }) { throw SettlementError.alreadyQueried }
        let query = PayoutQuery(id: Int64(300 + queries.count), tripId: draft.tripId, reason: draft.reason.rawValue,
                                details: draft.details)
        queries.insert(query, at: 0)
        return query
    }
}

extension AuthService {
    func settlementBackend(for user: DBUser) throws -> any SettlementBackend {
        if DemoMode.isActive { return MockSettlementBackend() }
        guard let orgId = user.orgId, let driverId = user.driverId else { throw SettlementError.noDriver }
        return LiveSettlementBackend(client: try requireClient(), orgId: orgId, driverId: driverId)
    }
}
