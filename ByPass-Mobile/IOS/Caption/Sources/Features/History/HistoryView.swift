import SwiftUI

/// Finished and cancelled trips (the latest 200), grouped by day.
struct HistoryView: View {
    let loader: @Sendable () async throws -> [Trip]

    @State private var state: LoadState = .loading

    enum LoadState {
        case loading
        case loaded([Trip])
        case failed(String)
    }

    var body: some View {
        Group {
            switch state {
            case .loading:
                ProgressView("Loading history…").frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let message):
                EmptyStateView(title: "History unavailable", message: message, actionTitle: "Try again") {
                    Task { await load() }
                }
            case .loaded(let trips) where trips.isEmpty:
                EmptyStateView(title: "No trips yet", message: "Your completed and cancelled trips will show here.", illustration: .quiet)
            case .loaded(let trips):
                List {
                    ForEach(grouped(trips), id: \.day) { group in
                        Section(group.day) {
                            ForEach(group.trips) { trip in
                                // Tap for the full trip: route, times, distance, earnings and settlement.
                                NavigationLink {
                                    TripDetailView(trip: trip)
                                } label: {
                                    TripRow(trip: trip)
                                }
                                .accessibilityIdentifier("history-trip-\(trip.id)")
                                    .listRowBackground(Color.clear)
                                    .listRowSeparator(.hidden)
                                    .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                            }
                        }
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Trip history")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            state = .loaded(try await loader())
        } catch {
            #if DEBUG
            print("[history] failed: \(error)")
            #endif
            state = .failed("We could not load your trip history. Check your connection and try again.")
        }
    }

    private struct DayGroup {
        let day: String
        let trips: [Trip]
    }

    private func grouped(_ trips: [Trip]) -> [DayGroup] {
        let buckets = Dictionary(grouping: trips) { $0.tripDate ?? "Unknown date" }
        return buckets.keys.sorted(by: >).map { DayGroup(day: $0, trips: buckets[$0] ?? []) }
    }
}
