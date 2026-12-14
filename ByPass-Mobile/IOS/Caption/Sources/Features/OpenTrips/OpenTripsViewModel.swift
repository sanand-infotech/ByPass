import Foundation
import Observation

/// Trips declined by drivers in this organization, which any driver can accept.
/// Also used by the trip screen to decline a trip.
@MainActor
@Observable
final class OpenTripsViewModel {
    enum State: Equatable {
        case loading
        case loaded
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var items: [OpenTrip] = []
    private(set) var acceptingId: Int64?

    private let backend: any OpenTripsBackend

    init(backend: any OpenTripsBackend) {
        self.backend = backend
    }

    var driverId: Int64 { backend.driverId }

    private var lastLoaded: Date?

    /// Reloads only when the list is older than `maxAge` (tab switches call this). Pull-to-refresh calls `load()`.
    func refreshIfStale(maxAge: TimeInterval = 30) async {
        if state == .loaded, let lastLoaded, Date().timeIntervalSince(lastLoaded) < maxAge { return }
        await load()
    }

    func load() async {
        if state != .loaded { state = .loading }
        do {
            let fetched = try await backend.fetchOpen()
            // Assign only on change, so the list and the tab badge do not redraw for nothing.
            if fetched != items { items = fetched }
            if state != .loaded { state = .loaded }
            lastLoaded = Date()
        } catch {
            #if DEBUG
            print("[open-trips] load failed:", error)
            #endif
            if items.isEmpty {
                state = .failed("We could not load open trips. Pull down to try again.")
            }
        }
    }

    /// Takes the trip. Returns an error message to show, or nil when it worked.
    func accept(_ item: OpenTrip) async -> String? {
        acceptingId = item.id
        defer { acceptingId = nil }
        do {
            try await backend.accept(item)
            items.removeAll { $0.id == item.id }
            return nil
        } catch let error as OpenTripError {
            items.removeAll { $0.id == item.id }
            return error.localizedDescription
        } catch {
            #if DEBUG
            print("[open-trips] accept failed:", error)
            #endif
            return "We could not accept this trip. Check your connection and try again."
        }
    }

    func decline(_ trip: Trip, reason: String) async throws {
        try await backend.decline(trip: trip, reason: reason)
        await load()
    }
}
