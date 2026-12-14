import SwiftUI

/// Ask the office to settle unsettled trips before the weekly run: pick trips one by one, or take every
/// eligible trip of the current week. Writes `early_settlement_requests`.
struct EarlySettlementSheet: View {
    let trips: [Trip]
    var preselected: Set<Int64> = []

    @Environment(\.dismiss) private var dismiss
    @Environment(TripEarningsViewModel.self) private var earnings: TripEarningsViewModel?
    @Environment(SettlementViewModel.self) private var settlements: SettlementViewModel?

    @State private var scope: EarlySettlementScope = .selectedTrips
    @State private var selected: Set<Int64> = []
    @State private var note = ""
    @State private var isSending = false
    @State private var errorText: String?
    @State private var sent = false

    private var eligible: [Trip] { settlements?.eligible(trips, earnings: earnings) ?? [] }
    private var weekTrips: [Trip] { settlements?.weekToDate(trips, earnings: earnings) ?? [] }
    private var chosen: [Trip] { scope == .weekToDate ? weekTrips : eligible.filter { selected.contains($0.id) } }

    private var total: Double {
        chosen.reduce(0) { sum, trip in
            let status = settlements?.settlement(for: trip, earnings: earnings)
            if case .settledPending(let line) = status { return sum + line.outstanding }
            return sum + (status?.amount ?? 0)
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if sent { sentState } else { form }
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(sent ? "Request sent" : "Early settlement")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(sent ? "Done" : "Cancel") { dismiss() } }
            }
            .onAppear {
                selected = preselected.intersection(eligible.map(\.id))
            }
        }
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                explainer
                Picker("What to settle", selection: $scope) {
                    ForEach(EarlySettlementScope.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("early-scope")

                if scope == .weekToDate {
                    weekSummary
                } else {
                    tripList
                }

                VStack(alignment: .leading, spacing: Spacing.s) {
                    Text("Note for the office (optional)").font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
                    TextField("e.g. reason for the early request", text: $note, axis: .vertical)
                        .lineLimit(2...4)
                        .padding(Spacing.m)
                        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 12))
                }

                if let errorText {
                    Label(errorText, systemImage: "exclamationmark.triangle.fill")
                        .font(AppFont.regular(13)).foregroundStyle(Brand.danger)
                }
            }
            .padding(Spacing.l)
        }
        .safeAreaInset(edge: .bottom) { submitBar }
    }

    private var explainer: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Label("Settled ahead of the weekly run", systemImage: "bolt.fill")
                .font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            Text("Trips are normally settled automatically each week. An early request asks the office to settle the trips you choose now. They review it first; if they decline, the trips simply stay in the regular weekly settlement.")
                .font(AppFont.regular(13)).foregroundStyle(Brand.slate)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    @ViewBuilder
    private var tripList: some View {
        if eligible.isEmpty {
            Text("No unsettled trips to request. Trips that are already requested, paid or not payable can't be added.")
                .font(AppFont.regular(14)).foregroundStyle(Brand.muted)
        } else {
            HStack {
                Text("\(eligible.count) unsettled trip\(eligible.count == 1 ? "" : "s")").font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
                Spacer()
                Button(selected.count == eligible.count ? "Clear" : "Select all") {
                    selected = selected.count == eligible.count ? [] : Set(eligible.map(\.id))
                }
                .font(AppFont.semibold(14)).foregroundStyle(Brand.info)
                .accessibilityIdentifier("early-select-all")
            }
            VStack(spacing: Spacing.s) {
                ForEach(eligible) { trip in
                    let isOn = selected.contains(trip.id)
                    Button {
                        if isOn { selected.remove(trip.id) } else { selected.insert(trip.id) }
                    } label: {
                        HStack(spacing: Spacing.m) {
                            Image(systemName: isOn ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 22))
                                .foregroundStyle(isOn ? Brand.success : Brand.muted)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(tripTitle(trip)).font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
                                Text(trip.passengerName).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                            }
                            Spacer()
                            Text(amountText(trip)).font(AppFont.semibold(14)).foregroundStyle(Brand.ink).monospacedDigit()
                        }
                        .padding(Spacing.m)
                        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 14))
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(isOn ? Brand.success : Brand.border))
                    }
                    .accessibilityIdentifier("early-trip-\(trip.id)")
                    .accessibilityValue(isOn ? "Selected" : "Not selected")
                }
            }
        }
    }

    private var weekSummary: some View {
        let week = (settlements?.schedule ?? SettlementSchedule()).week(containing: Date())
        let last = Calendar.current.date(byAdding: .day, value: -1, to: week.end) ?? week.end
        return VStack(alignment: .leading, spacing: Spacing.s) {
            Text("\(week.start.formatted(.dateTime.month(.abbreviated).day())) – \(last.formatted(.dateTime.month(.abbreviated).day()))")
                .font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
            if weekTrips.isEmpty {
                Text("No unsettled trips this week yet.").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            } else {
                ForEach(weekTrips) { trip in
                    HStack {
                        Text(tripTitle(trip)).font(AppFont.medium(14)).foregroundStyle(Brand.ink)
                        Spacer()
                        Text(amountText(trip)).font(AppFont.semibold(14)).foregroundStyle(Brand.ink).monospacedDigit()
                    }
                }
                Text("Every unsettled trip you've completed this week so far is included.")
                    .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .accessibilityIdentifier("early-week-summary")
    }

    private var submitBar: some View {
        VStack(spacing: Spacing.xs) {
            HStack {
                Text("\(chosen.count) trip\(chosen.count == 1 ? "" : "s")").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                Spacer()
                Text(moneyText(total, currency: settlements?.schedule.currency ?? "USD"))
                    .font(AppFont.bold(18)).foregroundStyle(Brand.ink)
                    .accessibilityIdentifier("early-total")
            }
            Button {
                Task { await send() }
            } label: {
                if isSending { ProgressView() } else { Text("Request early settlement") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(chosen.isEmpty || isSending)
            .accessibilityIdentifier("early-submit")
            Text("Amounts are estimates until the office settles the trips.")
                .font(AppFont.regular(11)).foregroundStyle(Brand.muted)
        }
        .padding(Spacing.l)
        .background(.regularMaterial)
    }

    private var sentState: some View {
        VStack(spacing: Spacing.m) {
            Image(systemName: "paperplane.circle.fill").font(.system(size: 56)).foregroundStyle(Brand.success)
            Text("Early settlement requested").font(AppFont.bold(20)).foregroundStyle(Brand.ink)
            Text("The office will review it. You can follow it in Earnings: Requested → Approved → Paid. If it's declined, the trips stay in the regular weekly settlement.")
                .font(AppFont.regular(14)).foregroundStyle(Brand.muted).multilineTextAlignment(.center)
        }
        .padding(Spacing.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func amountText(_ trip: Trip) -> String {
        let status = settlements?.settlement(for: trip, earnings: earnings)
        if case .settledPending(let line) = status { return moneyText(line.outstanding, currency: line.currency) }
        return status?.amount.map { moneyText($0, currency: "USD") } ?? "—"
    }

    private func send() async {
        isSending = true
        errorText = nil
        defer { isSending = false }
        do {
            try await settlements?.requestEarly(trips: chosen, scope: scope, note: note, earnings: earnings)
            sent = true
        } catch {
            errorText = (error as? LocalizedError)?.errorDescription ?? "Could not send your request. Check your connection and try again."
        }
    }
}

/// Explains regular weekly settlements vs early requests, and what each status means.
struct SettlementInfoView: View {
    let schedule: SettlementSchedule

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                block(icon: "calendar", title: "Regular weekly settlement", lines: [
                    schedule.summary,
                    "Every completed, payable trip of the week is included automatically. You don't need to do anything.",
                    "The office checks the settlement and marks it paid. Paid trips show the transaction ID.",
                ])
                block(icon: "bolt.fill", title: "Early settlement request", lines: [
                    "Need money before the weekly run? Request early settlement for the trips you choose, or for every unsettled trip this week so far.",
                    "The office reviews each request. It isn't automatic and can be declined.",
                    "If it's declined, the trips stay in the next regular weekly settlement, so you never lose a payment.",
                ])
                VStack(alignment: .leading, spacing: Spacing.s) {
                    Text("WHAT THE STATUSES MEAN").font(AppFont.semibold(12)).foregroundStyle(Brand.muted).tracking(0.6)
                    legend("Unsettled", Brand.info, "Completed and waiting for the next weekly settlement. The amount is an estimate.")
                    legend("Early settlement requested", Brand.warning, "Waiting for the office to review your early request.")
                    legend("Settled · payment pending", Brand.warning, "The office has settled the trip; the payment hasn't been sent yet.")
                    legend("Paid", Brand.success, "Payment sent. Tap the trip to see the transaction ID.")
                    legend("Not payable", Brand.muted, "Cancelled or not billable under your pay rate.")
                }
                .card()
                block(icon: "questionmark.bubble.fill", title: "Payment not received?", lines: [
                    "Open the trip in Earnings and tap \"Payment not received?\". Your query goes to the office with the transaction ID so they can trace it.",
                ])
            }
            .padding(Spacing.l)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("How settlements work")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func block(icon: String, title: String, lines: [String]) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Label(title, systemImage: icon).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
            ForEach(lines, id: \.self) { line in
                HStack(alignment: .top, spacing: Spacing.s) {
                    Text("•").foregroundStyle(Brand.muted)
                    Text(line).font(AppFont.regular(14)).foregroundStyle(Brand.slate).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func legend(_ title: String, _ color: Color, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            StatusBadge(text: title, color: color)
            Text(text).font(AppFont.regular(13)).foregroundStyle(Brand.slate).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 2)
    }
}
