import SwiftUI
import UIKit

/// Everything about one trip's pay: amount, settlement progress, transaction reference, the breakdown,
/// and the actions (early settlement, payment query). Opened from Earnings and from a trip's details.
struct TripEarningsDetailView: View {
    let trip: Trip
    /// Every trip the driver could add to an early request alongside this one.
    var allTrips: [Trip] = []

    @Environment(TripEarningsViewModel.self) private var earnings: TripEarningsViewModel?
    @Environment(SettlementViewModel.self) private var settlements: SettlementViewModel?

    @State private var querySheet: PayoutQueryReason?
    @State private var showEarly = false
    @State private var toast = CopyToast()

    private var result: TripEarnings? { earnings?.earnings(for: trip) }
    private var status: TripSettlement { settlements?.settlement(for: trip, earnings: earnings) ?? .notPayable("No pay rate") }
    private var currency: String { result?.currency ?? "INR" }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                header
                progressCard
                settlementCard
                if let query = settlements?.latestQuery(forTrip: trip.id) { queryCard(query) }
                breakdownCard
                actions
                NavigationLink {
                    TripDetailView(trip: trip)
                } label: {
                    Label("View trip details", systemImage: "car.fill")
                        .font(AppFont.semibold(15))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, Spacing.m)
                        .foregroundStyle(Brand.ink)
                        .background(Brand.surface, in: Capsule())
                        .overlay(Capsule().stroke(Brand.border))
                }
                .accessibilityIdentifier("earnings-open-trip")
            }
            .padding(Spacing.l)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Trip earnings")
        .navigationBarTitleDisplayMode(.inline)
        .overlay(alignment: .bottom) {
            CopyToastView(toast: toast).padding(.bottom, Spacing.l).animation(Motion.snappy, value: toast.tick)
        }
        .sheet(item: $querySheet) { reason in
            PayoutQuerySheet(trip: trip, initialReason: reason, status: status)
        }
        .sheet(isPresented: $showEarly) {
            EarlySettlementSheet(trips: allTrips.isEmpty ? [trip] : allTrips, preselected: [trip.id])
        }
        .task {
            if settlements?.isLoaded == false { await settlements?.load() }
        }
    }

    // MARK: Header

    private var header: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text(tripTitle(trip)).font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
            Text(trip.passengerName).font(AppFont.bold(20)).foregroundStyle(Brand.ink)
            HStack(alignment: .firstTextBaseline) {
                Text(status.amount.map { moneyText($0, currency: currency) } ?? "—")
                    .font(AppFont.bold(34))
                    .foregroundStyle(Brand.ink)
                    .accessibilityIdentifier("earnings-detail-amount")
                Spacer()
                StatusBadge(text: status.title, color: status.color)
            }
            Text(headerNote).font(AppFont.regular(13)).foregroundStyle(Brand.muted)
        }
        .card()
    }

    private var headerNote: String {
        switch status {
        case .awaitingWeekly: "Estimate from your pay rate. The final figure is set when the trip is settled."
        case .earlyRequested: "Estimate. The final figure is set when the office settles the trip."
        case .settledPending, .paid: "Settled by your office" + (result?.diverges == true ? " (includes an adjustment)." : ".")
        case .paidEarly: "Paid through an early settlement."
        case .loading: "Loading your pay rate and settlements…"
        case .notPayable: "This trip has no payout."
        }
    }

    // MARK: Progress

    private var progressCard: some View {
        VStack(alignment: .leading, spacing: 0) {
            sectionTitle("SETTLEMENT PROGRESS")
            step("Trip completed", detail: tripDateText, state: trip.tripStatus == .completed ? .done : .pending, isLast: false)
            step(middleTitle, detail: middleDetail, state: middleState, isLast: false)
            step("Payment sent", detail: paidDetail, state: status.isPaid ? .done : .pending, isLast: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("settlement-progress")
    }

    private enum StepState { case done, current, pending }

    private var middleTitle: String {
        switch status {
        case .earlyRequested(_, let request): request.status == .approved ? "Early settlement approved" : "Early settlement requested"
        case .paidEarly: "Settled early"
        default: "Weekly settlement"
        }
    }

    private var middleDetail: String {
        let schedule = settlements?.schedule ?? SettlementSchedule()
        switch status {
        case .awaitingWeekly(_, let runDate, let declined):
            let base = "Expected in the settlement prepared on \(runDate.formatted(.dateTime.weekday(.wide).month(.abbreviated).day()))."
            if let declined { return base + " Early request declined" + (declined.resolutionNote.map { ": \($0)" } ?? ".") }
            return base
        case .earlyRequested(_, let request):
            return "Requested \(request.createdAt.formatted(.dateTime.month(.abbreviated).day().hour().minute())). Waiting for the office."
        case .settledPending:
            return "Settled by the office. Payment is on its way."
        case .paid, .paidEarly:
            return "Settled."
        case .notPayable, .loading:
            return schedule.summary
        }
    }

    private var middleState: StepState {
        switch status {
        case .settledPending, .paid, .paidEarly: .done
        case .earlyRequested, .awaitingWeekly: .current
        default: .pending
        }
    }

    private var paidDetail: String {
        if let paidAt = status.paidAt { return "Paid \(paidAt.formatted(date: .abbreviated, time: .omitted))" }
        if status.isPaid { return "Paid" }
        return "After the office marks the settlement paid."
    }

    private var tripDateText: String {
        settlements?.tripDay(trip).formatted(date: .abbreviated, time: .omitted) ?? (trip.tripDate ?? "")
    }

    private func step(_ title: String, detail: String, state: StepState, isLast: Bool) -> some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            VStack(spacing: 0) {
                ZStack {
                    Circle()
                        .fill(state == .done ? Brand.success : (state == .current ? Brand.yellow : Brand.border))
                        .frame(width: 22, height: 22)
                    if state == .done {
                        Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white)
                    }
                }
                if !isLast {
                    Rectangle().fill(state == .done ? Brand.success : Brand.border).frame(width: 2).frame(minHeight: 26)
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(AppFont.semibold(15)).foregroundStyle(state == .pending ? Brand.muted : Brand.ink)
                Text(detail).font(AppFont.regular(12)).foregroundStyle(Brand.muted).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.bottom, isLast ? 0 : Spacing.m)
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(state == .done ? "Done" : (state == .current ? "Current step" : "Not yet"))
    }

    // MARK: Settlement details

    private var settlementCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            sectionTitle("SETTLEMENT DETAILS")
            row("Settlement type", settlementType)
            switch status {
            case .awaitingWeekly(_, let runDate, _):
                row("Expected settlement", runDate.formatted(date: .complete, time: .omitted))
            case .earlyRequested(_, let request):
                row("Early request", "#\(request.id) · \(request.status.title)")
                row("Requested on", request.createdAt.formatted(date: .abbreviated, time: .shortened))
            case .settledPending(let line):
                row("Settled amount", moneyText(line.netAmount, currency: line.currency))
                row("Still to be paid", moneyText(line.outstanding, currency: line.currency))
            case .paid(let line):
                row("Amount paid", moneyText(line.paidAmount > 0 ? line.paidAmount : line.netAmount, currency: line.currency))
                row("Paid on", line.paidAt?.formatted(date: .abbreviated, time: .shortened) ?? "Not recorded")
                referenceRow(line.paymentReference)
            case .paidEarly(let request, _):
                row("Early request", "#\(request.id)")
                row("Paid on", request.paidAt?.formatted(date: .abbreviated, time: .shortened) ?? "Not recorded")
                referenceRow(request.paymentReference)
            case .notPayable(let reason):
                row("Status", reason)
            case .loading:
                row("Status", "Loading…")
            }
        }
        .card()
    }

    private var settlementType: String {
        switch status {
        case .earlyRequested, .paidEarly: "Early settlement"
        case .notPayable, .loading: "—"
        default: settlements?.schedule.cadenceTitle.appending(" settlement") ?? "Weekly settlement"
        }
    }

    private func referenceRow(_ reference: String?) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text("Transaction ID").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            Spacer()
            if let reference, !reference.isEmpty {
                Text(reference)
                    .font(AppFont.semibold(14)).foregroundStyle(Brand.ink).textSelection(.enabled)
                    .accessibilityIdentifier("payment-reference")
                Button {
                    toast.copy(reference, label: "Transaction ID")
                } label: {
                    Image(systemName: "doc.on.doc").font(.system(size: 13, weight: .semibold)).foregroundStyle(Brand.ink)
                }
                .accessibilityLabel("Copy transaction ID")
            } else {
                Text("Not provided by the office").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            }
        }
    }

    // MARK: Query

    private func queryCard(_ query: PayoutQuery) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            HStack {
                sectionTitle("YOUR QUERY")
                Spacer()
                StatusBadge(text: query.statusTitle, color: query.isOpen ? Brand.warning : Brand.success)
            }
            Text(query.reasonTitle).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            if let details = query.details { Text(details).font(AppFont.regular(13)).foregroundStyle(Brand.slate) }
            Text("Raised \(query.createdAt.formatted(date: .abbreviated, time: .shortened))")
                .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
            if let note = query.resolutionNote {
                Text("Office reply: \(note)").font(AppFont.regular(13)).foregroundStyle(Brand.ink)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .accessibilityIdentifier("payout-query-card")
    }

    // MARK: Breakdown

    private var breakdownCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            sectionTitle(result?.confirmed != nil ? "BREAKDOWN (AS SETTLED)" : "BREAKDOWN (ESTIMATE)")
            if let line = result?.confirmed {
                if let name = line.profileName { row("Pay rate", name) }
                money("Base fare", line.baseAmount)
                money("Distance (\(String(format: "%.1f", line.distanceBilled)) \(line.distanceUnit?.rawValue ?? "mi"))", line.distanceAmount)
                money("Time", line.timeAmount)
                money("Waiting", line.waitAmount)
                money("Delay", line.delayAmount)
                money("Deadhead", line.deadheadAmount)
                money("Surcharges", line.surchargeAmount)
                if line.multiplier != 1 { row("Multiplier", String(format: "× %.2f", line.multiplier)) }
                money("Adjustments", line.adjustmentAmount)
                money("Deductions", -line.deductionAmount)
                Divider()
                total(line.netAmount, currency: line.currency)
            } else if let calc = result?.calculation, !calc.skipped, result?.hasProfiles == true {
                if let name = calc.profile?.name { row("Pay rate", name) }
                money("Base fare", calc.baseAmount)
                money("Distance (\(String(format: "%.1f", calc.distanceBilled)) \(calc.distanceUnit.rawValue))", calc.distanceAmount)
                money("Time", calc.timeAmount)
                money("Waiting", calc.waitAmount)
                money("Delay", calc.delayAmount)
                money("Deadhead", calc.deadheadAmount)
                money("Surcharges", calc.surchargeAmount)
                if calc.multiplier != 1 { row("Multiplier", String(format: "× %.2f", calc.multiplier)) }
                if calc.minimumFareApplied { row("Minimum fare", "Applied") }
                Divider()
                total(calc.netAmount, currency: currency)
            } else {
                Text(result?.skipReason ?? "No breakdown: this trip has no payout.")
                    .font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            }
        }
        .card()
    }

    // MARK: Actions

    @ViewBuilder
    private var actions: some View {
        VStack(spacing: Spacing.s) {
            if status.isEligibleForEarly, settlements?.earlyEnabled == true {
                Button {
                    showEarly = true
                } label: {
                    Label("Request early settlement", systemImage: "bolt.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("request-early-settlement")
            }
            if status.isPaid, settlements?.openQuery(forTrip: trip.id) == nil {
                Button {
                    querySheet = .paymentNotReceived
                } label: {
                    Label("Payment not received?", systemImage: "questionmark.bubble.fill")
                        .font(AppFont.semibold(15))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, Spacing.m)
                        .foregroundStyle(Brand.ink)
                        .background(Brand.surface, in: Capsule())
                        .overlay(Capsule().stroke(Brand.border))
                }
                .accessibilityIdentifier("payment-not-received")
            }
            if case .notPayable = status, trip.tripStatus != .completed {
                EmptyView()
            } else if settlements?.openQuery(forTrip: trip.id) == nil {
                Button("Report a problem with this payout") { querySheet = status.isPaid ? .other : .amountTooLow }
                    .font(AppFont.semibold(14))
                    .foregroundStyle(Brand.info)
                    .padding(.vertical, Spacing.xs)
                    .accessibilityIdentifier("report-payout-problem")
            }
        }
    }

    // MARK: Helpers

    private func sectionTitle(_ text: String) -> some View {
        Text(text).font(AppFont.semibold(12)).foregroundStyle(Brand.muted).tracking(0.6)
            .padding(.bottom, Spacing.xs)
    }

    private func row(_ title: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            Spacer()
            Text(value).font(AppFont.medium(14)).foregroundStyle(Brand.ink).multilineTextAlignment(.trailing)
        }
    }

    @ViewBuilder
    private func money(_ title: String, _ value: Double) -> some View {
        if abs(value) >= 0.005 { row(title, moneyText(value, currency: currency)) }
    }

    private func total(_ value: Double, currency: String) -> some View {
        HStack {
            Text("Net pay").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            Spacer()
            Text(moneyText(value, currency: currency)).font(AppFont.bold(17)).foregroundStyle(Brand.ink)
        }
    }
}

func tripTitle(_ trip: Trip) -> String {
    let number = trip.uniqueTripNumber ?? trip.tripNumber
    let label = number.flatMap { $0.isEmpty ? nil : "Trip \($0)" } ?? "Trip \(trip.id)"
    let day = PaymentDates.parseDate(trip.tripDate).map { $0.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) }
    return [label, day].compactMap { $0 }.joined(separator: " · ")
}

/// Raise a payment query for one trip: pick a reason, add a note, send. Writes `trip_payout_disputes`.
struct PayoutQuerySheet: View {
    let trip: Trip
    let initialReason: PayoutQueryReason
    let status: TripSettlement

    @Environment(\.dismiss) private var dismiss
    @Environment(TripEarningsViewModel.self) private var earnings: TripEarningsViewModel?
    @Environment(SettlementViewModel.self) private var settlements: SettlementViewModel?

    @State private var reason: PayoutQueryReason = .other
    @State private var details = ""
    @State private var isSending = false
    @State private var errorText: String?
    @State private var sent = false

    private var reasons: [PayoutQueryReason] {
        status.isPaid ? PayoutQueryReason.allCases : PayoutQueryReason.allCases.filter { $0 != .paymentNotReceived }
    }

    private var needsDetails: Bool { reason == .other || reason == .paymentNotReceived }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    if sent {
                        sentState
                    } else {
                        form
                    }
                }
                .padding(Spacing.l)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(sent ? "Query sent" : "Raise a query")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(sent ? "Done" : "Cancel") { dismiss() } }
            }
            .onAppear { reason = initialReason }
        }
        .presentationDetents([.large])
    }

    @ViewBuilder
    private var form: some View {
        Text(tripTitle(trip)).font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
        if status.isPaid {
            VStack(alignment: .leading, spacing: Spacing.xs) {
                Text("PAYMENT ON RECORD").font(AppFont.semibold(12)).foregroundStyle(Brand.muted)
                Text(status.amount.map { moneyText($0, currency: "INR") } ?? "—").font(AppFont.bold(22)).foregroundStyle(Brand.ink)
                Text("Paid \(status.paidAt?.formatted(date: .abbreviated, time: .omitted) ?? "—") · Transaction ID \(status.reference ?? "not provided")")
                    .font(AppFont.regular(13)).foregroundStyle(Brand.slate)
                Text("If this payment hasn't reached your bank account, send a query. The office traces it using the transaction ID.")
                    .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
            }
            .card()
        }
        Text("What's wrong?").font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
        VStack(spacing: Spacing.s) {
            ForEach(reasons) { option in
                Button {
                    reason = option
                } label: {
                    HStack {
                        Text(option.title).font(AppFont.medium(14)).foregroundStyle(Brand.ink)
                        Spacer()
                        Image(systemName: reason == option ? "largecircle.fill.circle" : "circle")
                            .foregroundStyle(reason == option ? Brand.yellow : Brand.muted)
                    }
                    .padding(Spacing.m)
                    .background(Brand.surface, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(reason == option ? Brand.yellow : Brand.border))
                }
                .accessibilityIdentifier("query-reason-\(option.rawValue)")
            }
        }
        Text(needsDetails ? "Details (required)" : "Details (optional)").font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
        TextField(reason == .paymentNotReceived ? "e.g. bank account ending, date you checked" : "Anything the office should know",
                  text: $details, axis: .vertical)
            .lineLimit(3...6)
            .padding(Spacing.m)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: 12))
            .accessibilityIdentifier("query-details")
        if let errorText {
            Label(errorText, systemImage: "exclamationmark.triangle.fill").font(AppFont.regular(13)).foregroundStyle(Brand.danger)
        }
        Button {
            Task { await send() }
        } label: {
            if isSending { ProgressView() } else { Text("Send query") }
        }
        .buttonStyle(PrimaryButtonStyle())
        .disabled(isSending || (needsDetails && details.trimmingCharacters(in: .whitespaces).isEmpty))
        .accessibilityIdentifier("query-send")
        Text("Your trip and payout are not changed. The office sees what you were shown and replies here.")
            .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
    }

    private var sentState: some View {
        VStack(spacing: Spacing.m) {
            Image(systemName: "checkmark.circle.fill").font(.system(size: 54)).foregroundStyle(Brand.success)
            Text("Your query was sent").font(AppFont.bold(20)).foregroundStyle(Brand.ink)
            Text("The office will look into it. You'll see its status on this trip's earnings.")
                .font(AppFont.regular(14)).foregroundStyle(Brand.muted).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, Spacing.xl)
    }

    private func send() async {
        isSending = true
        errorText = nil
        defer { isSending = false }
        do {
            try await settlements?.raiseQuery(for: trip, reason: reason, details: details, earnings: earnings)
            sent = true
        } catch {
            errorText = (error as? LocalizedError)?.errorDescription ?? "Could not send your query. Check your connection and try again."
        }
    }
}
