import CoreLocation
import Foundation
import Supabase

extension AuthService {
    /// Builds the loader the trips screen calls. Uses the signed-in driver's org and driver id.
    func tripLoader(for user: DBUser) throws -> @Sendable () async throws -> [Trip] {
        if DemoMode.isActive {
            let args = ProcessInfo.processInfo.arguments
            // `-mockEmpty`: no trips today. `-mockAllDone`: only finished trips. For empty-state screenshots.
            if args.contains("-mockEmpty") { return { try await Task.sleep(nanoseconds: 600_000_000); return [] } }
            if args.contains("-mockAllDone") {
                return { try await MockData.trips().filter { $0.tripStatus?.isFinal ?? false } }
            }
            return {
                let today = try await MockData.trips()
                let accepted = await MockOpenTripsBackend.shared.acceptedTrips()
                return today + accepted.filter { trip in !today.contains { $0.id == trip.id } }
            }
        }
        let client = try requireClient()
        let service = TripService(client: client)
        guard let orgId = user.orgId, let driverId = user.driverId else {
            return { throw TripLoadError.missingDriverProfile }
        }
        return {
            // Today's trips first, in driver order, then active trips on later days.
            async let today = service.fetchToday(orgId: orgId, driverId: driverId)
            let later = (try? await service.fetchLater(orgId: orgId, driverId: driverId)) ?? []
            let todays = try await today
            let seen = Set(todays.map(\.id))
            return todays + later.filter { !seen.contains($0.id) }
        }
    }
}

extension AuthService {
    /// Trip history: all finished and cancelled trips, newest first.
    func historyLoader(for user: DBUser) throws -> @Sendable () async throws -> [Trip] {
        if DemoMode.isActive {
            return { try await MockData.historyTrips() }
        }
        let service = TripService(client: try requireClient())
        guard let orgId = user.orgId, let driverId = user.driverId else {
            return { throw TripLoadError.missingDriverProfile }
        }
        return { try await service.fetchHistory(orgId: orgId, driverId: driverId) }
    }

    /// Loads every finished or cancelled trip for the driver's earnings history.
    func earningsHistoryLoader(for user: DBUser) throws -> @Sendable () async throws -> [Trip] {
        if DemoMode.isActive {
            return { try await MockData.historyTrips() }
        }
        let service = TripService(client: try requireClient())
        guard let orgId = user.orgId, let driverId = user.driverId else {
            return { throw TripLoadError.missingDriverProfile }
        }
        return { try await service.fetchEarningsHistory(orgId: orgId, driverId: driverId) }
    }

    /// Like `earningsHistoryLoader`, but provides a user-facing error when profile data is missing.
    func earningsHistoryLoaderOrFailure(for user: DBUser) -> @Sendable () async throws -> [Trip] {
        do {
            return try earningsHistoryLoader(for: user)
        } catch {
            let failure: Error = error
            return { throw failure }
        }
    }

    /// Like historyLoader, but reports a readable error instead of throwing when the profile is missing.
    func historyLoaderOrFailure(for user: DBUser) -> @Sendable () async throws -> [Trip] {
        do {
            return try historyLoader(for: user)
        } catch {
            let failure: Error = error
            return { throw failure }
        }
    }

    /// Changes the signed-in driver's password. The current password is re-checked
    /// with Supabase Auth first, so someone with a left-open session cannot change it.
    func changePassword(current: String, to newPassword: String) async throws {
        if DemoMode.isActive { return }
        let client = try requireClient()
        let session = try await client.auth.session
        guard let email = session.user.email else { throw PasswordChangeError.noEmail }
        do {
            _ = try await client.auth.signIn(email: email, password: current)
        } catch {
            throw PasswordChangeError.wrongCurrentPassword
        }
        _ = try await client.auth.update(user: UserAttributes(password: newPassword))
    }

    /// Address-to-map lookup. Design mode uses fixed coordinates so no network call is made.
    nonisolated func geocoder() -> @Sendable (String) async -> CLLocationCoordinate2D? {
        if DemoMode.isActive {
            return { await MockData.geocode($0) }
        }
        return { await Geocoder.coordinate(for: $0) }
    }

    /// Writes driver status and location. Nil in mock mode, where nothing is sent.
    func driverStatusService(for user: DBUser) throws -> DriverStatusService? {
        if DemoMode.isActive { return nil }
        guard let driverId = user.driverId else { return nil }
        return DriverStatusService(client: try requireClient(), driverId: driverId)
    }
}

enum TripLoadError: LocalizedError {
    case missingDriverProfile

    var errorDescription: String? {
        "Your driver profile is incomplete. Contact your administrator."
    }
}

/// Errors raised by the change-password flow.
enum PasswordChangeError: Error {
    case wrongCurrentPassword
    case noEmail
}
