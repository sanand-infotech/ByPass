import SwiftUI

struct TripsView: View {
    let trips: TripsViewModel
    /// Earnings figure for a trip; nil until the earnings engine is available.
    var earnings: (Trip) -> TripEarningsDisplay? = { _ in nil }
    /// Refreshes the earnings cache with the trips (pull to refresh).
    var refreshEarnings: () async -> Void = {}
    /// Trip to open, set when the driver taps a push about it. Cleared once the trip is shown.
    var openTripId: Binding<Int64?> = .constant(nil)
    /// Loads trips for the Earnings page; nil hides the earnings links.
    var earningsLoader: (@Sendable () async throws -> [Trip])? = nil

    @State private var filter: Filter = TripsView.startFilter
    @State private var path: [Route] = []

    enum Route: Hashable {
        case trip(Trip)
        case tripEarnings(Trip)
        case earnings
    }
    @State private var toast = CopyToast()

    enum Filter: String, CaseIterable, Identifiable {
        case all = "All"
        case upcoming = "Upcoming"
        case completed = "Completed"
        var id: String { rawValue }
    }

    /// Design-mode shortcut: `-tripsFilter completed` opens a filter directly, for screenshots.
    private static var startFilter: Filter {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let index = args.firstIndex(of: "-tripsFilter"), args.indices.contains(index + 1),
           let filter = Filter.allCases.first(where: { $0.rawValue.lowercased() == args[index + 1] }) {
            return filter
        }
        #endif
        return .all
    }

    private func count(_ filter: Filter) -> Int {
        switch filter {
        case .all: trips.trips.count
        case .upcoming: trips.upcoming.count
        case .completed: trips.done.count
        }
    }

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                switch trips.state {
                case .loading:
                    loadingList
                case .failed(let message):
                    ScrollView {
                        EmptyStateView(
                            title: "Trips unavailable",
                            message: message,
                            actionTitle: "Try again",
                            action: { Task { await trips.load() } }
                        )
                        .padding(.top, 60)
                    }
                case .loaded where trips.trips.isEmpty:
                    ScrollView {
                        EmptyStateView(
                            title: "No trips today",
                            message: "Trips dispatch assigns to you will appear here.",
                            illustration: .waiting
                        )
                        .padding(.top, 60)
                    }
                case .loaded:
                    content
                }
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Trips")
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .trip(let trip): TripDetailView(trip: trip)
                case .tripEarnings(let trip): TripEarningsDetailView(trip: trip, allTrips: trips.trips)
                case .earnings:
                    if let earningsLoader { EarningsView(loader: earningsLoader) }
                }
            }
            // Push tapped: show that trip on top of the list.
            .onChange(of: openTripId.wrappedValue, initial: true) { _, id in
                guard let id, let trip = trips.trips.first(where: { $0.id == id }) else { return }
                path = [.trip(trip)]
                openTripId.wrappedValue = nil
            }
            .refreshable {
                await trips.load()
                await refreshEarnings()
            }
            // Load here too, so the list fills even when Home was never opened.
            .task {
                if case .loading = trips.state { await trips.load() }
            }
            .overlay(alignment: .bottom) {
                CopyToastView(toast: toast)
                    .animation(Motion.snappy, value: toast.tick)
            }
            .sensoryFeedback(.success, trigger: toast.tick)
        }
    }

    // MARK: Content

    private var content: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Spacing.m) {
                TripsSummaryHeader(
                    upcoming: trips.upcoming.count,
                    completed: trips.done.filter { $0.tripStatus == .completed }.count,
                    milesDriven: milesDriven,
                    earnedText: earnedText,
                    onEarned: earningsLoader == nil ? nil : { path.append(.earnings) }
                )
                TripsFilterBar(
                    filters: Filter.allCases,
                    selection: $filter,
                    title: \.rawValue,
                    count: count
                )
                .padding(.bottom, Spacing.xs)

                switch filter {
                case .all:
                    upcomingSection(showHeader: true)
                    completedSection(showHeader: true)
                case .upcoming:
                    upcomingSection(showHeader: false)
                case .completed:
                    completedSection(showHeader: false)
                }
            }
            .padding(.horizontal, Spacing.l)
            .padding(.top, Spacing.s)
            .padding(.bottom, Spacing.xl)
            .animation(Motion.snappy, value: filter)
        }
        .scrollIndicators(.hidden)
    }

    @ViewBuilder
    private func upcomingSection(showHeader: Bool) -> some View {
        let list = trips.upcoming
        if list.isEmpty {
            if !showHeader {
                EmptyStateView(
                    title: "Nothing left to do",
                    message: "You're all caught up for today.",
                    illustration: .allDone
                )
            }
        } else {
            if showHeader { TripsSectionHeader(title: "Upcoming", count: list.count) }
            ForEach(Array(list.enumerated()), id: \.element.id) { index, trip in
                UpcomingTripCard(trip: trip, isNext: index == 0)
                    .padding(.top, index == 0 ? 8 : 0)
                    .contentShape(Rectangle())
                    .onTapGesture { path.append(.trip(trip)) }
                    .accessibilityAddTraits(.isButton)
                    .accessibilityIdentifier("trip-\(trip.id)")
            }
        }
    }

    @ViewBuilder
    private func completedSection(showHeader: Bool) -> some View {
        let list = trips.done
        if list.isEmpty {
            if !showHeader {
                EmptyStateView(
                    title: "Nothing completed yet",
                    message: "Trips you complete today show here with their distance and earnings.",
                    illustration: .quiet
                )
            }
        } else {
            if showHeader { TripsSectionHeader(title: "Completed", count: list.count) }
            ForEach(list) { trip in
                // Tapping the card opens the trip; the copy buttons inside take their own taps first.
                CompletedTripCard(
                    trip: trip,
                    earnings: earnings(trip),
                    onCopy: { address in
                        let label = address == trip.pickupLine ? "Pickup address" : "Drop-off address"
                        toast.copy(address, label: label)
                    },
                    onEarnings: trip.tripStatus == .completed && earningsLoader != nil ? { path.append(.tripEarnings(trip)) } : nil
                )
                .contentShape(Rectangle())
                .onTapGesture { path.append(.trip(trip)) }
                // A container, so the copy buttons stay separate controls for VoiceOver and tests.
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("trip-\(trip.id)")
            }
        }
    }

    // MARK: Totals

    private var completedTrips: [Trip] { trips.done.filter { $0.tripStatus == .completed } }

    private var milesDriven: Double? {
        let total = completedTrips.compactMap { TripDistance($0).actualMiles }.reduce(0, +)
        return total > 0 ? total : nil
    }

    /// Sum of today's earnings, shown once at least one completed trip has a figure.
    private var earnedText: String? {
        let figures = completedTrips.compactMap { earnings($0) }.filter { $0.amount != nil }
        guard let first = figures.first else { return nil }
        let total = figures.reduce(0) { $0 + ($1.amount ?? 0) }
        return TripEarningsDisplay(amount: total, currency: first.currency, caption: "", isConfirmed: false).amountText
    }

    // MARK: Loading

    private var loadingList: some View {
        ScrollView {
            VStack(spacing: Spacing.m) {
                ForEach(0..<4, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .fill(Brand.surface)
                        .frame(height: 104)
                }
            }
            .padding(Spacing.l)
            .redacted(reason: .placeholder)
            .accessibilityLabel("Loading trips")
        }
        .scrollDisabled(true)
    }
}
