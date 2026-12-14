import Foundation
import Supabase

/// A trip a driver declined, waiting for another driver. One row of `trips_cancelled_by_users`
/// with its trip (`trips` from Postgrest, `trip` from the portal). Same data as `OpenTripsModel` in the Flutter app.
struct OpenTrip: Decodable, Identifiable, Hashable, Sendable {
    let id: Int64
    let createdAt: Date?
    let cancelledBy: Int64?
    let reason: String?
    let tripId: Int64
    let trip: Trip?

    enum CodingKeys: String, CodingKey {
        case id, reason
        case createdAt = "created_at"
        case cancelledBy = "cancelled_by"
        case tripId = "trip_id"
        case trip = "trips"
        case portalTrip = "trip"
    }

    init(id: Int64, createdAt: Date?, cancelledBy: Int64?, reason: String?, tripId: Int64, trip: Trip?) {
        self.id = id
        self.createdAt = createdAt
        self.cancelledBy = cancelledBy
        self.reason = reason
        self.tripId = tripId
        self.trip = trip
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int64.self, forKey: .id)
        let created: String? = (try? c.decodeIfPresent(String.self, forKey: .createdAt)) ?? nil
        createdAt = created.flatMap { BackendDate.parse($0) }
        cancelledBy = try? c.decodeIfPresent(Int64.self, forKey: .cancelledBy)
        reason = try? c.decodeIfPresent(String.self, forKey: .reason)
        tripId = try c.decode(Int64.self, forKey: .tripId)
        trip = (try? c.decodeIfPresent(Trip.self, forKey: .trip)) ?? (try? c.decodeIfPresent(Trip.self, forKey: .portalTrip))
    }
}

/// Reasons offered when declining, same list as cancel_ride_page.dart.
enum DeclineReason: String, CaseIterable, Identifiable {
    case vehicleBreakdown = "Vehicle Breakdown"
    case driverHealth = "Driver Health Issue"
    case roadBlocked = "Road Blocked"
    case riderIssue = "Rider having an issue"
    case other = "Other"
    var id: String { rawValue }
}

enum OpenTripError: LocalizedError {
    case alreadyTaken
    /// The database did not let this driver take the trip (no rows changed).
    case notAllowed

    var errorDescription: String? {
        switch self {
        case .alreadyTaken: "Another driver already accepted this trip."
        case .notAllowed: "Your account is not allowed to take this trip yet. Ask dispatch to assign it to you."
        }
    }
}

protocol OpenTripsBackend: Sendable {
    /// The signed-in driver's id, to mark trips they declined themselves.
    var driverId: Int64 { get }
    func fetchOpen() async throws -> [OpenTrip]
    func decline(trip: Trip, reason: String) async throws
    func accept(_ openTrip: OpenTrip) async throws
}

/// Open trips through the portal REST API, like the Android app: `GET /api/v1/declined-trips`,
/// `POST /api/v1/trips/{id}/cancel` and `POST /api/v1/trips/{id}/claim`.
///
/// The portal writes the trip history and sends the notifications (passenger, dispatch, other drivers) itself, and
/// refuses those alerts from the app, so nothing is sent from here.
struct LiveOpenTripsBackend: OpenTripsBackend {
    let api: PortalAPIClient
    let driverId: Int64

    /// The portal answers `{ items: [...] }`, each row with its trip under `trip` (Postgrest used `trips`).
    struct DeclinedTripsPage: Decodable {
        let items: [OpenTrip]

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let rows = (try? c.decodeIfPresent([LossyRow].self, forKey: .items)) ?? []
            items = rows.compactMap(\.value)
        }

        enum CodingKeys: String, CodingKey { case items }

        /// One unreadable row must not hide the whole list.
        private struct LossyRow: Decodable {
            let value: OpenTrip?
            init(from decoder: Decoder) throws { value = try? OpenTrip(from: decoder) }
        }
    }

    struct DeclineBody: Encodable, Equatable {
        let reason: String
        let releaseToPool: Bool
    }

    static func cancelPath(tripId: Int64) -> String { "trips/\(tripId)/cancel" }
    static func claimPath(tripId: Int64) -> String { "trips/\(tripId)/claim" }

    func fetchOpen() async throws -> [OpenTrip] {
        try await api.get("declined-trips", query: ["unresolved": "true", "limit": "50"], as: DeclinedTripsPage.self)?.items ?? []
    }

    /// Releases the trip to the open pool. The portal cancels it for this driver and alerts everyone who needs it.
    func decline(trip: Trip, reason: String) async throws {
        try await api.post(Self.cancelPath(tripId: trip.id), body: DeclineBody(reason: reason, releaseToPool: true))
    }

    /// Claims the open trip. 409 means another driver took it first.
    func accept(_ openTrip: OpenTrip) async throws {
        struct Empty: Encodable {}
        do {
            try await api.post(Self.claimPath(tripId: openTrip.tripId), body: Empty())
        } catch let error as PortalAPIError {
            throw Self.acceptError(error)
        }
    }

    /// The driver-facing error for a refused claim.
    static func acceptError(_ error: PortalAPIError) -> Error {
        if error.status == 409 || error.code == "already_assigned" { return OpenTripError.alreadyTaken }
        if error.status == 403 { return OpenTripError.notAllowed }
        return error
    }
}

/// In-memory open trips for `-mockData`.
actor MockOpenTripsBackend: OpenTripsBackend {
    nonisolated let driverId: Int64 = 7
    static let shared = MockOpenTripsBackend()
    private var rows: [OpenTrip]?
    private var accepted: [Trip] = []

    func acceptedTrips() -> [Trip] { accepted }

    func fetchOpen() async throws -> [OpenTrip] {
        if rows == nil { rows = MockData.openTrips() }
        try await Task.sleep(nanoseconds: 400_000_000)
        return rows ?? []
    }

    func decline(trip: Trip, reason: String) async throws {
        if rows == nil { rows = MockData.openTrips() }
        try await Task.sleep(nanoseconds: 400_000_000)
        // Read the count before mutating: reading `rows` inside its own mutation is an exclusivity crash.
        var current = rows ?? []
        let row = OpenTrip(id: Int64(1000 + current.count), createdAt: Date(), cancelledBy: driverId,
                           reason: reason, tripId: trip.id, trip: trip)
        current.insert(row, at: 0)
        rows = current
    }

    func accept(_ openTrip: OpenTrip) async throws {
        try await Task.sleep(nanoseconds: 400_000_000)
        guard rows?.contains(where: { $0.id == openTrip.id }) == true else { throw OpenTripError.alreadyTaken }
        rows?.removeAll { $0.id == openTrip.id }
        if var trip = openTrip.trip {
            trip.tripStatus = .pending
            accepted.append(trip)
        }
    }
}

extension AuthService {
    func openTripsBackend(for user: DBUser) throws -> any OpenTripsBackend {
        if DemoMode.isActive {
            return MockOpenTripsBackend.shared
        }
        // Open trips belong to an organisation: without one there is nothing to show.
        guard let driverId = user.driverId, user.orgId != nil else { throw TripLoadError.missingDriverProfile }
        guard let api = PortalAPIClient.make(supabase: try requireClient()) else {
            throw PortalAPIError(status: 503, code: "not_configured", message: "The portal is not configured.")
        }
        return LiveOpenTripsBackend(api: api, driverId: driverId)
    }
}
