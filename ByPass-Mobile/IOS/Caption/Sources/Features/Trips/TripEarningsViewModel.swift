import Foundation
import Observation
import Supabase

/// Per-trip earnings with no waiting. Port of the Flutter `TripEarningsService`.
///
/// `PaymentCalculator` is pure, so once the profile list is cached the payout for any trip is a few
/// microseconds of arithmetic on data the app already holds: `earnings(for:)` is synchronous and safe
/// to call from list rows. `sync()` refreshes the two caches in the background:
///   * `payment_profiles`: the rate card
///   * `payment_run_items`: the office's settled ledger lines (only after an admin generates a pay period)
/// The UI shows an estimate at once and upgrades to the confirmed figure when the ledger arrives.
/// A trip with no ledger line is the normal state for a recent trip, not an error.
@MainActor
@Observable
final class TripEarningsViewModel {
    /// False until a sync returned at least one active profile. Screens use it to choose between
    /// "nothing yet" and a number.
    private(set) var hasProfiles = false
    /// True while a refresh runs. Refreshes are silent; cached values stay on screen.
    private(set) var isSyncing = false
    /// The last refresh's failure, for an optional quiet notice. Nil when the last refresh worked.
    private(set) var lastError: String?
    private(set) var lastSynced: Date?

    private var profiles: [PaymentProfile] = []
    private var confirmedByTripId: [Int64: ConfirmedRunItem] = [:]

    private let backend: any TripEarningsBackend
    @ObservationIgnored private let mapper = PaymentTripMapper()
    @ObservationIgnored private let calculator = PaymentCalculator()
    @ObservationIgnored private var inFlight: Task<Void, Never>?

    init(backend: any TripEarningsBackend) {
        self.backend = backend
    }

    /// The driver's first vehicle, used to resolve vehicle-scoped profiles.
    var vehicleId: Int64? { backend.vehicleId }

    /// The office's settled line for a trip, or nil when no period covers it yet.
    func confirmed(forTripId tripId: Int64) -> ConfirmedRunItem? {
        confirmedByTripId[tripId]
    }

    /// Drops every cached figure (call on sign-out if the view model outlives the session).
    func clear() {
        profiles = []
        confirmedByTripId = [:]
        hasProfiles = false
        lastError = nil
        lastSynced = nil
    }

    /// Refreshes both caches. Safe to call on every appearance and pull-to-refresh: overlapping calls
    /// share the running request. An empty result never wipes a cache filled by an earlier sync, and a
    /// failure leaves both caches as they were.
    func sync() async {
        if let inFlight { return await inFlight.value }
        let task = Task { await performSync() }
        inFlight = task
        await task.value
        inFlight = nil
    }

    /// Only for a quick "refresh if old" on tab switches.
    func syncIfStale(maxAge: TimeInterval = 300) async {
        if let lastSynced, Date().timeIntervalSince(lastSynced) < maxAge { return }
        await sync()
    }

    private func performSync() async {
        isSyncing = true
        lastError = nil
        defer { isSyncing = false }
        let backend = self.backend
        do {
            async let profileRows = backend.fetchProfiles()
            async let runRows = backend.fetchRunItems()
            let (fetchedProfiles, fetchedRuns) = try await (profileRows, runRows)

            // RLS scopes both queries, but an empty result must not wipe a populated cache.
            if !fetchedProfiles.isEmpty {
                let active = fetchedProfiles.filter(\.isActive)
                if active != profiles { profiles = active }
                if hasProfiles != !active.isEmpty { hasProfiles = !active.isEmpty }
            }
            if !fetchedRuns.isEmpty {
                var next: [Int64: ConfirmedRunItem] = [:]
                for item in fetchedRuns {
                    guard let tripId = item.tripId else { continue }
                    next[tripId] = item  // Later rows win, as in Dart.
                }
                if next != confirmedByTripId { confirmedByTripId = next }
            }
            lastSynced = Date()
        } catch let error as PostgrestError {
            lastError = error.message
        } catch let error as URLError where error.code == .timedOut {
            lastError = "Took too long to refresh your earnings."
        } catch is CancellationError {
            // The screen went away; keep what we have.
        } catch {
            lastError = "Could not refresh your earnings."
        }
    }

    /// The earnings for `trip`. Synchronous and cheap: safe to call from a view body or list row.
    /// Before the first sync it reports `hasProfiles == false` and a skipped calculation.
    func earnings(for trip: Trip) -> TripEarnings {
        let vehicleId = backend.vehicleId
        let confirmed = confirmedByTripId[trip.id]
        guard let input = mapper.input(from: trip, vehicleId: vehicleId) else {
            // No driver or no trip date: show a "cannot be calculated" state instead of failing.
            let placeholder = PaymentTripInput(tripId: trip.id, driverId: trip.driverId ?? 0, vehicleId: nil, tripDate: Date())
            return TripEarnings(
                calculation: calculator.calculate(trip: placeholder, profile: nil),
                confirmed: confirmed, hasProfiles: hasProfiles, vehicleId: vehicleId
            )
        }
        let profile = profiles.isEmpty ? nil : PaymentProfileResolver(profiles).resolve(for: input)
        return TripEarnings(
            calculation: calculator.calculate(trip: input, profile: profile),
            confirmed: confirmed, hasProfiles: hasProfiles, vehicleId: vehicleId
        )
    }
}
