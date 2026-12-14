import CoreLocation
import Foundation
import Observation

/// Shared trip state for the Home map, the Trips list and the trip sheet.
@MainActor
@Observable
final class TripsViewModel {
    enum State: Equatable {
        case loading
        case loaded([Trip])
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var lastUpdated: Date?
    private(set) var coordinates: [Int64: CLLocationCoordinate2D] = [:]

    private let loader: @Sendable () async throws -> [Trip]
    private let geocode: @Sendable (String) async -> CLLocationCoordinate2D?

    init(
        loader: @escaping @Sendable () async throws -> [Trip],
        geocode: @escaping @Sendable (String) async -> CLLocationCoordinate2D? = Geocoder.coordinate(for:)
    ) {
        self.loader = loader
        self.geocode = geocode
    }

    var trips: [Trip] {
        if case .loaded(let trips) = state { return trips }
        return []
    }

    /// Trips still to do, in driver order. A round trip waiting for its return leg stays here.
    var upcoming: [Trip] {
        let all = trips
        return all.filter { !($0.tripStatus?.isFinal ?? false) && !RoundTripLegs.waitsForOutbound($0, in: all) }
    }

    /// Trips finished today (completed or cancelled), most recent order first.
    var done: [Trip] {
        trips.filter { $0.tripStatus?.isFinal ?? false }
    }

    /// Trips by id, rebuilt when the list changes, so screens can look up a trip without scanning the list
    /// on every redraw.
    @ObservationIgnored private var index: [Int64: Trip] = [:]

    /// The freshest copy of a trip after a reload, falling back to the one passed in.
    func latest(_ trip: Trip) -> Trip {
        _ = state  // Read through observation, so the caller redraws when the list changes.
        return index[trip.id] ?? trip
    }

    var next: Trip? { upcoming.first }

    /// Applies a trip changed on this device (started, picked up, dropped off, completed) to the list at once,
    /// so it moves between Upcoming and Completed without waiting for the next reload. A reload then confirms it.
    func update(_ trip: Trip) {
        guard case .loaded(var list) = state, let i = list.firstIndex(where: { $0.id == trip.id }), list[i] != trip else { return }
        list[i] = trip
        index[trip.id] = trip
        state = .loaded(list)
    }

    /// The running load, so taps on several tabs share one request instead of starting several.
    private var inFlight: Task<Void, Never>?
    /// Coordinates already looked up, by address. Geocoding is slow and rate-limited, so each address is
    /// resolved once per app run.
    private var geocodeCache: [String: CLLocationCoordinate2D] = [:]

    /// Reloads only when the list is older than `maxAge` (tab switches call this). Pull-to-refresh calls `load()`.
    func refreshIfStale(maxAge: TimeInterval = 60) async {
        if case .loaded = state, let lastUpdated, Date().timeIntervalSince(lastUpdated) < maxAge { return }
        await load()
    }

    func load() async {
        if let inFlight { return await inFlight.value }
        let task = Task { await performLoad() }
        inFlight = task
        await task.value
        inFlight = nil
    }

    private func performLoad() async {
        if case .loaded = state {} else { state = .loading }
        do {
            let loaded = RoundTripLegs.withLinkedAddresses(try await loader())
            #if DEBUG
            print("[trips] loaded \(loaded.count) trips")
            #endif
            // Assign only on change: every screen observing the list redraws when it is set.
            if state != .loaded(loaded) {
                index = Dictionary(loaded.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
                state = .loaded(loaded)
            }
            lastUpdated = Date()
            await resolveCoordinates(for: loaded)
        } catch {
            #if DEBUG
            print("[trips] load failed:", error)
            #endif
            if case .loaded = state { return }  // Keep showing the last list; the next refresh tries again.
            state = .failed("We could not load today's trips. Pull down to try again.")
        }
    }

    private func resolveCoordinates(for trips: [Trip]) async {
        var resolved: [Int64: CLLocationCoordinate2D] = [:]
        for trip in trips {
            guard let address = trip.pickUpAddress?.singleLine, !address.isEmpty else { continue }
            if let cached = geocodeCache[address] {
                resolved[trip.id] = cached
            } else if let coordinate = await geocode(address) {
                geocodeCache[address] = coordinate
                resolved[trip.id] = coordinate
            }
        }
        let changed = resolved.count != coordinates.count || resolved.contains { id, c in
            guard let old = coordinates[id] else { return true }
            return old.latitude != c.latitude || old.longitude != c.longitude
        }
        if changed { coordinates = resolved }
    }
}
