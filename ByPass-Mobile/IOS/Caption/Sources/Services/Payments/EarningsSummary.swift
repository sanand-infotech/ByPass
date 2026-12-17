import Foundation
import Supabase

/// "₹25.00" style money text for the earnings screen, matching the rest of the app.
func moneyText(_ amount: Double, currency: String = "INR") -> String {
    amount.formatted(.currency(code: currency.isEmpty ? "INR" : currency))
}

/// Where a pay period is after the office approved it. Drivers never see draft or unapproved periods.
enum EarningsPeriodStatus: String, CaseIterable, Sendable {
    case approved
    case paid
    case closed

    init?(raw: String?) {
        guard let raw else { return nil }
        self.init(rawValue: raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
    }

    var title: String {
        switch self {
        case .approved: "Approved"
        case .paid: "Paid"
        case .closed: "Closed"
        }
    }
}

/// One approved pay period for the signed-in driver: totals only, never per-trip amounts.
struct EarningsPeriodSummary: Identifiable, Hashable, Sendable {
    let periodId: Int64
    let label: String
    let periodStart: Date?
    let periodEnd: Date?
    let status: EarningsPeriodStatus
    let currency: String
    let tripCount: Int
    let totalEarned: Double
    let totalPaid: Double
    let totalUnpaid: Double

    var id: Int64 { periodId }

    init(
        periodId: Int64, label: String, periodStart: Date?, periodEnd: Date?, status: EarningsPeriodStatus,
        currency: String, tripCount: Int, totalEarned: Double, totalPaid: Double, totalUnpaid: Double
    ) {
        self.periodId = periodId
        self.label = label
        self.periodStart = periodStart
        self.periodEnd = periodEnd
        self.status = status
        self.currency = currency
        self.tripCount = tripCount
        self.totalEarned = totalEarned
        self.totalPaid = totalPaid
        self.totalUnpaid = totalUnpaid
    }

    /// One row of `driver_earnings_summary()`. PostgREST sends `numeric` as a number or a string, so every
    /// amount goes through `PaymentJSON`. Nil when the row has no id or an unknown status.
    init?(json row: [String: Any]) {
        guard let id = PaymentJSON.intOrNil(row["period_id"]),
              let status = EarningsPeriodStatus(raw: PaymentJSON.stringOrNil(row["status"])) else { return nil }
        let currency = PaymentJSON.string(row["currency"]).trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        self.init(
            periodId: id,
            label: PaymentJSON.string(row["label"]).trimmingCharacters(in: .whitespacesAndNewlines),
            periodStart: PaymentDates.parseDate(PaymentJSON.stringOrNil(row["period_start"])),
            periodEnd: PaymentDates.parseDate(PaymentJSON.stringOrNil(row["period_end"])),
            status: status,
            currency: currency.isEmpty ? "INR" : currency,
            tripCount: max(0, Int(PaymentJSON.int(row["trip_count"]))),
            totalEarned: PaymentMath.toMoney(PaymentJSON.double(row["total_earned"])),
            totalPaid: PaymentMath.toMoney(PaymentJSON.double(row["total_paid"])),
            totalUnpaid: PaymentMath.toMoney(PaymentJSON.double(row["total_unpaid"]))
        )
    }
}

/// The driver's approved earnings: headline totals plus each approved pay period, newest first.
struct EarningsSummary: Equatable, Sendable {
    let periods: [EarningsPeriodSummary]

    /// Currency of the headline totals: the newest period's.
    var currency: String { periods.first?.currency ?? "INR" }

    /// Periods counted in the headline. A period in another currency is listed but not added in.
    private var counted: [EarningsPeriodSummary] { periods.filter { $0.currency == currency } }

    var totalEarned: Double { PaymentMath.toMoney(counted.reduce(0) { $0 + $1.totalEarned }) }
    var totalPaid: Double { PaymentMath.toMoney(counted.reduce(0) { $0 + $1.totalPaid }) }
    var totalUnpaid: Double { PaymentMath.toMoney(counted.reduce(0) { $0 + $1.totalUnpaid }) }
    var tripCount: Int { counted.reduce(0) { $0 + $1.tripCount } }

    /// True when some periods are in another currency and so are left out of the headline totals.
    var hasOtherCurrencies: Bool { periods.contains { $0.currency != currency } }

    var isEmpty: Bool { periods.isEmpty }

    init(periods: [EarningsPeriodSummary]) {
        self.periods = periods
    }

    /// Builds the summary from RPC rows, dropping rows it cannot read, newest period first.
    init(rows: [[String: Any]]) {
        let parsed = rows.compactMap(EarningsPeriodSummary.init(json:))
        self.periods = parsed.sorted { a, b in
            let dayA = a.periodEnd ?? a.periodStart ?? .distantPast
            let dayB = b.periodEnd ?? b.periodStart ?? .distantPast
            return dayA != dayB ? dayA > dayB : a.periodId > b.periodId
        }
    }

    /// Parses a PostgREST response body. Anything but a JSON array reads as no periods.
    init(data: Data) {
        self.init(rows: (try? PaymentJSON.rows(from: data)) ?? [])
    }
}

/// Reads the driver's approved earnings totals.
protocol EarningsSummaryBackend: Sendable {
    func fetchSummary() async throws -> EarningsSummary
}

/// `driver_earnings_summary()` through PostgREST with the signed-in driver's session. The function returns only
/// that driver's approved, paid or closed periods, so nothing per trip ever reaches the phone.
struct LiveEarningsSummaryBackend: EarningsSummaryBackend {
    let client: SupabaseClient

    func fetchSummary() async throws -> EarningsSummary {
        let response = try await client.rpc("driver_earnings_summary").execute()
        return EarningsSummary(rows: try PaymentJSON.rows(from: response.data))
    }
}

/// Sample periods for demo mode (`-mockData`): one approved and unpaid, one partly paid, one paid.
struct MockEarningsSummaryBackend: EarningsSummaryBackend {
    var latency = true

    static var periods: [EarningsPeriodSummary] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        let weekday = (calendar.component(.weekday, from: today) + 5) % 7  // Days since Monday.
        let monday = calendar.date(byAdding: .day, value: -weekday, to: today) ?? today
        func week(_ weeksAgo: Int) -> (Date, Date) {
            let start = calendar.date(byAdding: .day, value: -7 * weeksAgo, to: monday) ?? monday
            return (start, calendar.date(byAdding: .day, value: 6, to: start) ?? start)
        }
        func label(_ date: Date) -> String {
            "Week \(calendar.component(.month, from: date))/\(calendar.component(.day, from: date))"
        }
        let (s1, e1) = week(1), (s2, e2) = week(2), (s3, e3) = week(3)
        return [
            EarningsPeriodSummary(periodId: 12, label: label(s1), periodStart: s1, periodEnd: e1, status: .approved,
                                  currency: "INR", tripCount: 14, totalEarned: 486.20, totalPaid: 0, totalUnpaid: 486.20),
            EarningsPeriodSummary(periodId: 11, label: label(s2), periodStart: s2, periodEnd: e2, status: .approved,
                                  currency: "INR", tripCount: 11, totalEarned: 392.75, totalPaid: 200, totalUnpaid: 192.75),
            EarningsPeriodSummary(periodId: 10, label: label(s3), periodStart: s3, periodEnd: e3, status: .paid,
                                  currency: "INR", tripCount: 16, totalEarned: 571.40, totalPaid: 571.40, totalUnpaid: 0),
        ]
    }

    func fetchSummary() async throws -> EarningsSummary {
        if latency { try await Task.sleep(nanoseconds: 400_000_000) }
        return EarningsSummary(periods: Self.periods)
    }
}

extension AuthService {
    /// Loads the driver's approved earnings totals; demo mode uses sample periods.
    func earningsSummaryLoader() -> @Sendable () async throws -> EarningsSummary {
        if DemoMode.isActive {
            let backend = MockEarningsSummaryBackend()
            return { try await backend.fetchSummary() }
        }
        do {
            let backend = LiveEarningsSummaryBackend(client: try requireClient())
            return { try await backend.fetchSummary() }
        } catch {
            let failure: Error = error
            return { throw failure }
        }
    }
}
