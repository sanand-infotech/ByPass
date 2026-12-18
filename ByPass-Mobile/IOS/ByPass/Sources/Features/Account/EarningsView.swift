import SwiftUI

/// The driver's approved earnings as totals: total earned, paid and unpaid, then each approved pay period.
/// Only periods the office approved are shown, and never a per-trip amount (`driver_earnings_summary()`).
struct EarningsView: View {
    let loader: @Sendable () async throws -> EarningsSummary

    @State private var state: LoadState = .loading

    private enum LoadState {
        case loading
        case loaded(EarningsSummary)
        case failed(String)
    }

    static let emptyMessage = "No approved earnings yet. Your earnings appear here once the office approves them."

    var body: some View {
        Group {
            switch state {
            case .loading:
                ProgressView("Loading earnings…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let message):
                ScrollView {
                    EmptyStateView(title: "Earnings unavailable", message: message, actionTitle: "Try again") {
                        state = .loading
                        Task { await load() }
                    }
                    .padding(.top, 60)
                }
                .refreshable { await load() }
            case .loaded(let summary) where summary.isEmpty:
                ScrollView {
                    EmptyStateView(
                        title: "No approved earnings yet",
                        message: Self.emptyMessage,
                        illustration: .quiet
                    )
                    .padding(.top, 60)
                    .accessibilityIdentifier("earnings-empty")
                }
                .refreshable { await load() }
            case .loaded(let summary):
                List {
                    Section {
                        totalsCard(summary)
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))

                    Section {
                        ForEach(summary.periods) { periodRow($0) }
                    } header: {
                        Text("Pay periods")
                    } footer: {
                        Text("Only pay periods the office has approved are shown. Amounts are totals for each period.")
                            .font(AppFont.regular(12))
                            .foregroundStyle(Brand.muted)
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
                .refreshable { await load() }
            }
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Earnings")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    // MARK: Totals

    private func totalsCard(_ summary: EarningsSummary) -> some View {
        let currency = summary.currency
        return VStack(alignment: .leading, spacing: Spacing.s) {
            Text("TOTAL EARNED")
                .font(AppFont.semibold(12))
                .foregroundStyle(Brand.muted)
                .tracking(0.6)
            Text(moneyText(summary.totalEarned, currency: currency))
                .font(AppFont.bold(30))
                .foregroundStyle(Brand.ink)
                .monospacedDigit()
                .contentTransition(.numericText())
            Text("\(summary.tripCount) trip\(summary.tripCount == 1 ? "" : "s") in approved pay periods")
                .font(AppFont.regular(12))
                .foregroundStyle(Brand.muted)
            Divider()
            HStack(alignment: .top, spacing: Spacing.m) {
                amount("Paid", moneyText(summary.totalPaid, currency: currency), color: Brand.success)
                    .accessibilityIdentifier("earnings-paid")
                amount("Unpaid", moneyText(summary.totalUnpaid, currency: currency), color: Brand.warning)
                    .accessibilityIdentifier("earnings-unpaid")
            }
            if summary.hasOtherCurrencies {
                Text("Totals are in \(currency). Periods in other currencies are listed below.")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Brand.border))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("earnings-total")
    }

    private func amount(_ title: String, _ value: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
            Text(value).font(AppFont.semibold(17)).foregroundStyle(color).monospacedDigit()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    // MARK: Periods

    private func periodRow(_ period: EarningsPeriodSummary) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            HStack(alignment: .center, spacing: Spacing.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(Self.title(for: period)).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                    if let range = Self.subtitle(for: period) {
                        Text(range).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                    }
                }
                Spacer(minLength: Spacing.s)
                StatusBadge(text: period.status.title, color: Self.color(for: period.status))
            }
            Text("\(period.tripCount) trip\(period.tripCount == 1 ? "" : "s")")
                .font(AppFont.regular(12))
                .foregroundStyle(Brand.slate)
            HStack(alignment: .top, spacing: Spacing.m) {
                amount("Earned", moneyText(period.totalEarned, currency: period.currency), color: Brand.ink)
                amount("Paid", moneyText(period.totalPaid, currency: period.currency), color: Brand.success)
                amount("Unpaid", moneyText(period.totalUnpaid, currency: period.currency), color: Brand.warning)
            }
        }
        .padding(.vertical, Spacing.xs)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("earnings-period-\(period.periodId)")
    }

    private static func color(for status: EarningsPeriodStatus) -> Color {
        switch status {
        case .approved: Brand.info
        case .paid: Brand.success
        case .closed: Brand.muted
        }
    }

    /// The period's label, or its date range when it has none.
    static func title(for period: EarningsPeriodSummary) -> String {
        if !period.label.isEmpty { return period.label }
        return rangeText(period) ?? "Pay period \(period.periodId)"
    }

    /// The date range under a labelled period; nil when the title already is the range.
    static func subtitle(for period: EarningsPeriodSummary) -> String? {
        period.label.isEmpty ? nil : rangeText(period)
    }

    /// "Dec 7 – Dec 13, 2026". Nil without dates.
    static func rangeText(_ period: EarningsPeriodSummary) -> String? {
        switch (period.periodStart, period.periodEnd) {
        case let (start?, end?):
            "\(start.formatted(.dateTime.month(.abbreviated).day())) – \(end.formatted(date: .abbreviated, time: .omitted))"
        case let (start?, nil):
            "From \(start.formatted(date: .abbreviated, time: .omitted))"
        case let (nil, end?):
            "Until \(end.formatted(date: .abbreviated, time: .omitted))"
        case (nil, nil):
            nil
        }
    }

    // MARK: Loading

    private func load() async {
        do {
            state = .loaded(try await loader())
        } catch is CancellationError {
            return
        } catch {
            #if DEBUG
            print("[earnings] failed: \(error)")
            #endif
            // Keep what is already on screen when a refresh fails.
            if case .loaded = state { return }
            state = .failed("We could not load your earnings. Check your connection and try again.")
        }
    }
}
