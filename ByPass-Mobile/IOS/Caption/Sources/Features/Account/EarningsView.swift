import SwiftUI

struct EarningsView: View {
    @Environment(TripEarningsViewModel.self) private var earnings: TripEarningsViewModel?
    @Environment(SettlementViewModel.self) private var settlements: SettlementViewModel?
    @State private var showEarly = false
    @State private var showInfo = false
    let loader: @Sendable () async throws -> [Trip]

    @State private var state: LoadState = .loading
    @State private var period: EarningsPeriod = .allTime
    @State private var selectedTripId: Int64?

    private enum LoadState {
        case loading
        case loaded([Trip])
        case failed(String)
    }

    private var trips: [Trip] {
        guard case .loaded(let trips) = state else { return [] }
        return trips
    }

    private var filteredTrips: [Trip] {
        trips.filter { period.includes($0, selectedTripId: selectedTripId) }
    }

    private var payableTrips: [Trip] {
        filteredTrips.filter { trip in
            guard let earnings else { return false }
            let result = earnings.earnings(for: trip)
            return result.confirmed != nil || (result.hasProfiles && !result.isSkipped && result.isBillable)
        }
    }

    private var total: Double {
        payableTrips.reduce(0) { total, trip in
            total + (earnings?.earnings(for: trip).headlineAmount ?? 0)
        }
    }

    private var hasEstimates: Bool {
        payableTrips.contains { earnings?.confirmed(forTripId: $0.id) == nil }
    }

    var body: some View {
        Group {
            switch state {
            case .loading:
                ProgressView("Loading earnings…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let message):
                EmptyStateView(title: "Earnings unavailable", message: message, actionTitle: "Try again") {
                    Task { await load() }
                }
            case .loaded(let trips) where trips.isEmpty:
                EmptyStateView(
                    title: "No earnings yet",
                    message: "Completed trips and their settlement status will appear here.",
                    illustration: .quiet
                )
            case .loaded:
                List {
                    Section {
                        totalCard
                        scheduleCard
                        periodPicker
                        if period == .individualTrip {
                            tripPicker
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))

                    if let requests = settlements?.requests, !requests.isEmpty {
                        Section("Early settlement requests") {
                            ForEach(requests.prefix(5)) { requestRow($0) }
                        }
                    }

                    Section("Trips") {
                        if filteredTrips.isEmpty {
                            Text(period == .individualTrip ? "Select a trip to view its earnings." : "No trips in this period.")
                                .font(AppFont.regular(14))
                                .foregroundStyle(Brand.muted)
                        } else {
                            ForEach(filteredTrips) { trip in
                                NavigationLink {
                                    TripEarningsDetailView(trip: trip, allTrips: trips)
                                } label: {
                                    tripRow(trip)
                                }
                            }
                        }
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
        .task {
            await load()
            await earnings?.syncIfStale()
            await settlements?.load()
        }
        .sheet(isPresented: $showEarly) {
            EarlySettlementSheet(trips: trips)
        }
        .navigationDestination(isPresented: $showInfo) {
            SettlementInfoView(schedule: settlements?.schedule ?? SettlementSchedule())
        }
    }

    // MARK: Settlement

    private var eligibleCount: Int { settlements?.eligible(trips, earnings: earnings).count ?? 0 }

    private var unsettledTotal: Double {
        guard let settlements else { return 0 }
        return trips.reduce(0) { sum, trip in
            let status = settlements.settlement(for: trip, earnings: earnings)
            return status.isEligibleForEarly ? sum + (status.amount ?? 0) : sum
        }
    }

    private var scheduleCard: some View {
        let schedule = settlements?.schedule ?? SettlementSchedule()
        let next = schedule.runDate(forWeekOf: Date())
        return VStack(alignment: .leading, spacing: Spacing.s) {
            HStack(spacing: Spacing.s) {
                Image(systemName: "calendar.badge.clock").foregroundStyle(Brand.info)
                Text("\(schedule.cadenceTitle) settlement").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                Spacer()
                Button("How it works") { showInfo = true }
                    .font(AppFont.semibold(13))
                    .foregroundStyle(Brand.info)
                    .buttonStyle(.borderless)
                    .accessibilityIdentifier("settlement-info")
            }
            Text(schedule.summary).font(AppFont.regular(13)).foregroundStyle(Brand.slate)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("settlement-schedule")
            Text("This week's trips: settlement prepared \(next.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())).")
                .font(AppFont.medium(13)).foregroundStyle(Brand.ink)
            if eligibleCount > 0 {
                Divider()
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Unsettled").font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                        Text("\(formatted(unsettledTotal)) · \(eligibleCount) trip\(eligibleCount == 1 ? "" : "s")")
                            .font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                    }
                    Spacer()
                    if settlements?.earlyEnabled == true {
                        Button {
                            showEarly = true
                        } label: {
                            Label("Settle early", systemImage: "bolt.fill")
                                .font(AppFont.semibold(14))
                                .padding(.horizontal, Spacing.m)
                                .padding(.vertical, Spacing.s)
                                .foregroundStyle(Brand.onYellow)
                                .background(Brand.yellow, in: Capsule())
                        }
                        .buttonStyle(.borderless)
                        .accessibilityIdentifier("settle-early")
                    }
                }
                if settlements?.earlyEnabled == false {
                    Text("Early settlement isn't enabled for your organisation yet.")
                        .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                }
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Brand.border))
    }

    private func requestRow(_ request: EarlySettlementRequest) -> some View {
        let color: Color = switch request.status {
        case .paid: Brand.success
        case .rejected, .cancelled: Brand.muted
        default: Brand.warning
        }
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Request #\(request.id) · \(request.scope.title)").font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
                Spacer()
                Text(moneyText(request.requestedAmount, currency: request.currency))
                    .font(AppFont.semibold(14)).foregroundStyle(Brand.ink).monospacedDigit()
            }
            Text("\(request.tripIds.count) trip\(request.tripIds.count == 1 ? "" : "s") · \(request.createdAt.formatted(date: .abbreviated, time: .shortened))")
                .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
            HStack(spacing: Spacing.s) {
                StatusBadge(text: request.status.title, color: color)
                if let reference = request.paymentReference {
                    Text("Ref \(reference)").font(AppFont.regular(12)).foregroundStyle(Brand.slate).textSelection(.enabled)
                }
            }
            if let note = request.resolutionNote {
                Text("Office: \(note)").font(AppFont.regular(12)).foregroundStyle(Brand.slate)
            }
        }
        .padding(.vertical, Spacing.xs)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("early-request-\(request.id)")
    }

    private var totalCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text(period == .individualTrip ? "TRIP EARNINGS" : "TOTAL EARNINGS")
                .font(AppFont.semibold(12))
                .foregroundStyle(Brand.muted)
                .tracking(0.6)
            Text(formatted(total))
                .font(AppFont.bold(30))
                .foregroundStyle(Brand.ink)
                .contentTransition(.numericText())
            Text(hasEstimates ? "Includes estimated trips; final amount may change." : "Based on confirmed settlement records.")
                .font(AppFont.regular(12))
                .foregroundStyle(Brand.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Brand.border))
        .accessibilityIdentifier("earnings-total")
    }

    private var periodPicker: some View {
        Picker("Earnings period", selection: $period) {
            ForEach(EarningsPeriod.allCases) { option in
                Text(option.title).tag(option)
            }
        }
        .pickerStyle(.menu)
        .tint(Brand.ink)
        .accessibilityIdentifier("earnings-period")
    }

    private var tripPicker: some View {
        Picker("Select trip", selection: $selectedTripId) {
            Text("Choose a trip").tag(Int64?.none)
            ForEach(trips) { trip in
                Text(tripLabel(trip)).tag(Optional(trip.id))
            }
        }
        .pickerStyle(.menu)
        .tint(Brand.ink)
        .accessibilityIdentifier("earnings-trip-picker")
    }

    private func tripRow(_ trip: Trip) -> some View {
        let result = earnings?.earnings(for: trip)
        let status: String
        let amount: String
        let color: Color
        if let settlements {
            let settlement = settlements.settlement(for: trip, earnings: earnings)
            status = settlement.title
            color = settlement.color
            amount = settlement.amount.map { moneyText($0, currency: result?.currency ?? "INR") } ?? "—"
        } else if let result, result.confirmed != nil {
            status = result.paymentStatus
            amount = result.formattedHeadline
            color = result.isPaid ? Brand.success : Brand.warning
        } else if let result, result.hasProfiles, !result.isSkipped, result.isBillable {
            status = "Not finalised yet"
            amount = result.formattedHeadline
            color = Brand.info
        } else if earnings?.lastSynced == nil {
            status = "Loading settlement"
            amount = "—"
            color = Brand.muted
        } else if result?.isSkipped == true || result?.isBillable == false {
            status = "Not payable"
            amount = "—"
            color = Brand.muted
        } else {
            status = "No pay rate"
            amount = "—"
            color = Brand.muted
        }

        return HStack(spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: 4) {
                Text(tripLabel(trip))
                    .font(AppFont.semibold(15))
                    .foregroundStyle(Brand.ink)
                Text([trip.tripDate, trip.pickupTimeText].compactMap { $0 }.joined(separator: " · "))
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
                StatusBadge(text: status, color: color)
            }
            Spacer(minLength: Spacing.s)
            Text(amount)
                .font(AppFont.semibold(15))
                .foregroundStyle(Brand.ink)
                .monospacedDigit()
        }
        .padding(.vertical, Spacing.xs)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("earnings-trip-\(trip.id)")
    }

    private func tripLabel(_ trip: Trip) -> String {
        let number = trip.uniqueTripNumber ?? trip.tripNumber
        return number.flatMap { $0.isEmpty ? nil : "Trip \($0)" } ?? "Trip \(trip.id)"
    }

    private func formatted(_ amount: Double) -> String {
        amount.formatted(.currency(code: "INR"))
    }

    private func load() async {
        do {
            let loadedTrips = try await loader()
            state = .loaded(loadedTrips)
            if selectedTripId == nil || !loadedTrips.contains(where: { $0.id == selectedTripId }) {
                selectedTripId = loadedTrips.first?.id
            }
        } catch {
            #if DEBUG
            print("[earnings] failed: \(error)")
            #endif
            state = .failed("We could not load your earnings. Check your connection and try again.")
        }
    }
}
