import Foundation
import Testing
@testable import ByPass

private func summary(_ json: String) -> EarningsSummary {
    EarningsSummary(data: Data(json.utf8))
}

private func day(_ year: Int, _ month: Int, _ day: Int) -> Date {
    PaymentDates.localDay(year: year, month: month, day: day)!
}

@Suite("Approved earnings summary")
struct EarningsSummaryTests {
    @Test func mapsRPCRowsWithNumbersOrStrings() {
        let result = summary("""
        [
          {"period_id": 12, "label": "Week 49", "period_start": "2026-12-07", "period_end": "2026-12-13",
           "status": "approved", "currency": "inr", "trip_count": 14,
           "total_earned": "486.2", "total_paid": 0, "total_unpaid": "486.20"},
          {"period_id": "11", "label": null, "period_start": "2026-11-30", "period_end": "2026-12-06",
           "status": "PAID", "currency": "INR", "trip_count": "3",
           "total_earned": 75.005, "total_paid": 75.005, "total_unpaid": 0}
        ]
        """)
        #expect(result.periods.count == 2)
        let first = result.periods[0]
        #expect(first.periodId == 12)
        #expect(first.label == "Week 49")
        #expect(first.periodStart == day(2026, 12, 7))
        #expect(first.periodEnd == day(2026, 12, 13))
        #expect(first.status == .approved)
        #expect(first.currency == "INR")
        #expect(first.tripCount == 14)
        #expect(first.totalEarned == 486.20)
        #expect(first.totalUnpaid == 486.20)

        let second = result.periods[1]
        #expect(second.periodId == 11)
        #expect(second.label.isEmpty)
        #expect(second.status == .paid)
        #expect(second.tripCount == 3)
        #expect(second.totalEarned == 75.01)  // Rounded to cents, half away from zero.
    }

    @Test func totalsAddUpEveryPeriod() {
        let result = summary("""
        [
          {"period_id": 3, "period_end": "2026-12-13", "status": "approved", "currency": "INR", "trip_count": 2,
           "total_earned": 100.10, "total_paid": 0, "total_unpaid": 100.10},
          {"period_id": 2, "period_end": "2026-12-06", "status": "paid", "currency": "INR", "trip_count": 5,
           "total_earned": 200.20, "total_paid": 150.00, "total_unpaid": 50.20},
          {"period_id": 1, "period_end": "2026-11-29", "status": "closed", "currency": "INR", "trip_count": 1,
           "total_earned": 0.1, "total_paid": 0.1, "total_unpaid": 0}
        ]
        """)
        #expect(result.totalEarned == 300.40)
        #expect(result.totalPaid == 150.10)
        #expect(result.totalUnpaid == 150.30)
        #expect(result.tripCount == 8)
        #expect(result.currency == "INR")
        #expect(!result.hasOtherCurrencies)
        #expect(!result.isEmpty)
    }

    @Test func newestPeriodFirstWhateverTheRowOrder() {
        let result = summary("""
        [
          {"period_id": 1, "period_end": "2026-11-29", "status": "paid"},
          {"period_id": 3, "period_end": "2026-12-13", "status": "approved"},
          {"period_id": 2, "period_end": "2026-12-06", "status": "closed"}
        ]
        """)
        #expect(result.periods.map(\.periodId) == [3, 2, 1])
    }

    @Test func unreadableOrUnapprovedRowsAreDropped() {
        let result = summary("""
        [
          {"period_id": 1, "status": "draft", "total_earned": 999},
          {"period_id": null, "status": "approved", "total_earned": 999},
          {"status": "approved"},
          "not a row",
          {"period_id": 4, "status": "approved", "total_earned": 10, "total_unpaid": 10}
        ]
        """)
        #expect(result.periods.map(\.periodId) == [4])
        #expect(result.totalEarned == 10)
        #expect(result.periods[0].currency == "INR")  // Missing currency defaults to INR.
    }

    @Test func emptyOrNonArrayResultIsEmpty() {
        #expect(summary("[]").isEmpty)
        #expect(summary("null").isEmpty)
        #expect(summary(#"{"error": "x"}"#).isEmpty)
        let empty = EarningsSummary(periods: [])
        #expect(empty.totalEarned == 0)
        #expect(empty.tripCount == 0)
        #expect(empty.currency == "INR")
    }

    @Test func otherCurrenciesAreListedButLeftOutOfTheHeadline() {
        let result = summary("""
        [
          {"period_id": 2, "period_end": "2026-12-13", "status": "approved", "currency": "CAD", "trip_count": 2,
           "total_earned": 50, "total_paid": 0, "total_unpaid": 50},
          {"period_id": 1, "period_end": "2026-12-06", "status": "paid", "currency": "INR", "trip_count": 4,
           "total_earned": 80, "total_paid": 80, "total_unpaid": 0}
        ]
        """)
        #expect(result.currency == "CAD")
        #expect(result.totalEarned == 50)
        #expect(result.tripCount == 2)
        #expect(result.hasOtherCurrencies)
        #expect(result.periods.count == 2)
    }

    @Test func statusParsing() {
        #expect(EarningsPeriodStatus(raw: " Closed ") == .closed)
        #expect(EarningsPeriodStatus(raw: "pending") == nil)
        #expect(EarningsPeriodStatus(raw: nil) == nil)
        #expect(EarningsPeriodStatus.allCases.map(\.title) == ["Approved", "Paid", "Closed"])
    }

    @Test func periodTitlesFallBackToTheDateRange() {
        let labelled = EarningsPeriodSummary(
            periodId: 5, label: "Week 49", periodStart: day(2026, 12, 7), periodEnd: day(2026, 12, 13),
            status: .approved, currency: "INR", tripCount: 1, totalEarned: 1, totalPaid: 0, totalUnpaid: 1
        )
        #expect(EarningsView.title(for: labelled) == "Week 49")
        #expect(EarningsView.subtitle(for: labelled) != nil)

        let unlabelled = EarningsPeriodSummary(
            periodId: 6, label: "", periodStart: day(2026, 12, 7), periodEnd: day(2026, 12, 13),
            status: .paid, currency: "INR", tripCount: 1, totalEarned: 1, totalPaid: 1, totalUnpaid: 0
        )
        #expect(EarningsView.title(for: unlabelled) == EarningsView.rangeText(unlabelled))
        #expect(EarningsView.subtitle(for: unlabelled) == nil)

        let undated = EarningsPeriodSummary(
            periodId: 7, label: "", periodStart: nil, periodEnd: nil,
            status: .closed, currency: "INR", tripCount: 0, totalEarned: 0, totalPaid: 0, totalUnpaid: 0
        )
        #expect(EarningsView.title(for: undated) == "Pay period 7")
    }

    @Test func mockBackendReturnsApprovedPeriodsOnly() async throws {
        let result = try await MockEarningsSummaryBackend(latency: false).fetchSummary()
        #expect(result.periods.count == 3)
        #expect(abs(result.totalEarned - (result.totalPaid + result.totalUnpaid)) < 0.001)
        #expect(result.periods.map(\.periodId) == [12, 11, 10])
    }

    @Test func emptyStateCopy() {
        #expect(EarningsView.emptyMessage == "No approved earnings yet. Your earnings appear here once the office approves them.")
    }
}
