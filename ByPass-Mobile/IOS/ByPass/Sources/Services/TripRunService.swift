import Foundation
import MapKit
import Supabase

// MARK: - Completion plan

/// Which leg of a trip a completion signature closes, and the status that follows.
/// Port of `TripCompletionPlan` in the Flutter app (services/trips/trip_completion_plan.dart).
///
/// A round trip closes one leg per signature: the outbound leg ends in `droppedOff` with
/// `appt_completed = true`, the return leg ends in `completed`. Anything that is not a round trip
/// (including a null `trip_type`) is a single leg that ends in `completed`.
struct TripCompletionPlan: Equatable, Sendable {
    let isRoundTrip: Bool
    let isOneWayTrip: Bool
    /// Round trip, outbound leg: passenger delivered to the appointment, return still to come.
    let isAppointmentPhase: Bool
    /// Round trip, return leg.
    let isReturnPhase: Bool
    let completesPickupLeg: Bool
    let completesReturnLeg: Bool
    let nextStatus: TripStatus

    init(tripType: String?, apptCompleted: Bool, tripWay: String?, tripNumber: String?) {
        let way = (tripWay ?? "").trimmingCharacters(in: .whitespaces).lowercased()
        let number = (tripNumber ?? "").trimmingCharacters(in: .whitespaces).uppercased()

        // A discrete leg-B row (its own DB row for the return leg).
        if way == "return" || number.hasSuffix("B") {
            isRoundTrip = true
            isOneWayTrip = false
            isAppointmentPhase = false
            isReturnPhase = true
            completesPickupLeg = false
            completesReturnLeg = true
            nextStatus = .completed
            return
        }

        let isDiscreteLegA = number.hasSuffix("A")
        let round = (tripType ?? "").trimmingCharacters(in: .whitespaces).lowercased() == "round" && !isDiscreteLegA
        isRoundTrip = round
        isOneWayTrip = !round
        isAppointmentPhase = round && !apptCompleted
        isReturnPhase = round && apptCompleted
        completesPickupLeg = isOneWayTrip || isAppointmentPhase
        completesReturnLeg = isReturnPhase
        nextStatus = isAppointmentPhase ? .droppedOff : .completed
    }

    init(trip: Trip) {
        self.init(tripType: trip.tripType, apptCompleted: trip.apptCompleted, tripWay: trip.tripWay, tripNumber: trip.tripNumber)
    }
}

// MARK: - Writes

/// Fields written to `trips` when the trip moves forward. Nil fields are left out of the update,
/// so each step only touches what the Flutter app touches at that step.
struct TripPatch: Encodable, Sendable {
    var tripStatus: TripStatus
    var apptCompleted: Bool
    var actualTime: TripActualTime
    var mileage: TripMileage?
    var pickupComment: String?
    var returnPickupComment: String?
    var dropOffComment: String?
    var returnDropOffComment: String?
    /// PNG bytes stored as an integer array, the format the Flutter app and the admin portal read.
    var apptSign: [UInt8]?
    var returnSign: [UInt8]?
    var signatureTimestamp: TripSignatureTimestamp?

    enum CodingKeys: String, CodingKey {
        case tripStatus = "trip_status"
        case apptCompleted = "appt_completed"
        case actualTime = "actual_time"
        case mileage
        case pickupComment = "pickup_comment"
        case returnPickupComment = "return_pickup_comment"
        case dropOffComment = "drop_off_comment"
        case returnDropOffComment = "return_drop_off_comment"
        case apptSign = "appt_sign"
        case returnSign = "return_sign"
        case signatureTimestamp = "signature_timestamp"
    }
}

struct TripFeedback: Encodable, Sendable {
    let rating: Double
    let feedback: String
}

/// One GPS breadcrumb from `trip_routes`.
struct RoutePoint: Sendable, Equatable {
    let latitude: Double
    let longitude: Double
    /// `created_at` of the row; used to keep only the points of the leg being closed.
    var recordedAt: Date? = nil
}

/// Parses the timestamps found in this backend: Postgres `timestamptz` (up to 6 fraction digits, offset)
/// and the zone-less local ISO strings the Flutter app writes into `actual_time`.
enum BackendDate {
    static func parse(_ text: String?) -> Date? {
        guard var text = text?.trimmingCharacters(in: .whitespaces), !text.isEmpty else { return nil }
        text = text.replacingOccurrences(of: " ", with: "T")
        // Keep at most 3 fraction digits; the system parsers do not accept microseconds reliably.
        if let dot = text.firstIndex(of: ".") {
            let fractionStart = text.index(after: dot)
            let fractionEnd = text[fractionStart...].firstIndex { !$0.isNumber } ?? text.endIndex
            let digits = text[fractionStart..<fractionEnd]
            if digits.count > 3 {
                text.replaceSubrange(fractionStart..<fractionEnd, with: digits.prefix(3))
            }
        }
        let withZone = ISO8601DateFormatter()
        withZone.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = withZone.date(from: text) { return date }
        withZone.formatOptions = [.withInternetDateTime]
        if let date = withZone.date(from: text) { return date }
        // No zone: local time, as Dart's `DateTime.now().toIso8601String()` writes it.
        let local = DateFormatter()
        local.locale = Locale(identifier: "en_US_POSIX")
        local.timeZone = .current
        for format in ["yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss"] {
            local.dateFormat = format
            if let date = local.date(from: text) { return date }
        }
        return nil
    }
}

/// Backend calls made while running a trip. Same tables, columns and edge function as the Flutter app.
protocol TripRunBackend: Sendable {
    func update(tripId: Int64, with patch: TripPatch) async throws
    func addRoutePoint(tripId: Int64, latitude: Double, longitude: Double) async throws
    func routePoints(tripId: Int64) async throws -> [RoutePoint]
    func setDriverEvents(last: String?, next: String?) async throws
    func uploadSignature(path: String, png: Data) async throws
    func saveFeedback(tripId: Int64, rating: Double, text: String) async throws
    /// Push notification to the passenger (fire and forget, like the Flutter app).
    func notifyPassenger(userId: Int64, title: String, message: String, tripId: Int64) async
    /// Marks the passenger a no-show (`POST /api/v1/trips/{id}/no-show`). The portal cancels the trip, stamps
    /// `no_show_at`, writes the trip history and applies the org's rule for the return leg.
    /// Returns true when the return leg was cancelled as well.
    func markNoShow(tripId: Int64, note: String?) async throws -> Bool
}

struct LiveTripRunBackend: TripRunBackend {
    let client: SupabaseClient
    /// Portal REST API, for the calls that go through it (no-show). Nil when the portal is not configured.
    let portal: PortalAPIClient?
    let driverId: Int64
    let orgId: Int64?
    let notificationURL: URL
    let usesVercelBackend: Bool
    let anonKey: String

    func update(tripId: Int64, with patch: TripPatch) async throws {
        try await client.from("trips").update(patch).eq("id", value: String(tripId)).execute()
    }

    func markNoShow(tripId: Int64, note: String?) async throws -> Bool {
        guard let portal else {
            throw PortalAPIError(status: 503, code: "not_configured", message: "The portal is not configured.")
        }
        let response = try await portal.post(
            NoShowResult.endpoint(tripId: tripId),
            body: NoShowResult.Body(note: note),
            as: NoShowResult.Response.self
        )
        return NoShowResult.returnCancelled(response)
    }

    func addRoutePoint(tripId: Int64, latitude: Double, longitude: Double) async throws {
        struct Row: Encodable {
            let trip_id: Int64
            let lat_lon: String
        }
        try await client.from("trip_routes")
            .insert(Row(trip_id: tripId, lat_lon: "\(latitude),\(longitude)"))
            .execute()
    }

    func routePoints(tripId: Int64) async throws -> [RoutePoint] {
        struct Row: Decodable {
            let lat_lon: String?
            let created_at: String?
        }
        let rows: [Row] = try await client.from("trip_routes")
            .select("lat_lon, created_at")
            .eq("trip_id", value: String(tripId))
            .order("created_at", ascending: true)
            .execute()
            .value
        return rows.compactMap { row in
            Trip.coordinate(from: row.lat_lon).map {
                RoutePoint(latitude: $0.latitude, longitude: $0.longitude, recordedAt: BackendDate.parse(row.created_at))
            }
        }
    }

    func setDriverEvents(last: String?, next: String?) async throws {
        struct Events: Encodable {
            let last_event: String?
            let next_event: String?
        }
        try await client.from("drivers")
            .update(Events(last_event: last, next_event: next))
            .eq("id", value: String(driverId))
            .execute()
    }

    func uploadSignature(path: String, png: Data) async throws {
        _ = try await client.storage.from("signatures")
            .upload(path, data: png, options: FileOptions(contentType: "image/png"))
    }

    func saveFeedback(tripId: Int64, rating: Double, text: String) async throws {
        struct Patch: Encodable {
            let driver_feedback: TripFeedback
        }
        try await client.from("trips")
            .update(Patch(driver_feedback: TripFeedback(rating: rating, feedback: text)))
            .eq("id", value: String(tripId))
            .execute()
    }

    func notifyPassenger(userId: Int64, title: String, message: String, tripId: Int64) async {
        struct Body: Encodable {
            let userId: Int64
            let title: String
            let message: String
            let tripId: Int64
            let userType: String?
            let orgId: Int64?
        }
        var request = URLRequest(url: notificationURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let authorization: String
        if usesVercelBackend {
            guard let session = try? await client.auth.session else { return }
            authorization = "Bearer \(session.accessToken)"
        } else {
            authorization = "Bearer \(anonKey)"
        }
        request.setValue(authorization, forHTTPHeaderField: "Authorization")
        request.httpBody = try? JSONEncoder().encode(
            Body(userId: userId, title: title, message: message, tripId: tripId, userType: nil, orgId: orgId)
        )
        // Same as Flutter: a failed notification never blocks the trip.
        _ = try? await URLSession.shared.data(for: request)
    }
}

/// In-memory backend for `-mockData` design runs: the flow works end to end, nothing is sent.
actor MockTripRunBackend: TripRunBackend {
    private var points: [Int64: [RoutePoint]] = [:]

    func update(tripId: Int64, with patch: TripPatch) async throws {
        try await Task.sleep(nanoseconds: 300_000_000)
    }

    func addRoutePoint(tripId: Int64, latitude: Double, longitude: Double) async throws {
        points[tripId, default: []].append(RoutePoint(latitude: latitude, longitude: longitude, recordedAt: Date()))
    }

    func routePoints(tripId: Int64) async throws -> [RoutePoint] {
        if let recorded = points[tripId], recorded.count > 1 { return recorded }
        // A short sample drive so the summary shows a distance.
        let now = Date()
        return [
            RoutePoint(latitude: 37.7793, longitude: -122.4193, recordedAt: now.addingTimeInterval(-600)),
            RoutePoint(latitude: 37.7840, longitude: -122.4090, recordedAt: now.addingTimeInterval(-300)),
            RoutePoint(latitude: 37.7895, longitude: -122.4010, recordedAt: now),
        ]
    }

    func setDriverEvents(last: String?, next: String?) async throws {}
    func uploadSignature(path: String, png: Data) async throws {}
    func saveFeedback(tripId: Int64, rating: Double, text: String) async throws {}
    func notifyPassenger(userId: Int64, title: String, message: String, tripId: Int64) async {}

    /// Sample org rule: the return leg is cancelled with the outbound one.
    func markNoShow(tripId: Int64, note: String?) async throws -> Bool {
        try await Task.sleep(nanoseconds: 400_000_000)
        return true
    }
}

// MARK: - Passenger notifications

/// Notification text per status, copied from `TripEventTitles` / `TripEventMsg` in the Flutter app.
enum TripNotification {
    static func content(for status: TripStatus) -> (title: String, message: String)? {
        switch status {
        case .started:
            ("Driver En Route", "Your driver is on the way to pick you up. Please be prepared to meet the driver at the designated location.")
        case .pickedUp:
            ("Onboarded", "You have been picked up by the driver. Please ensure you have all your belongings and enjoy your ride.")
        case .dropping:
            ("On the Way to Destination", "You are now on the way to your destination. Sit back and relax while we take you there.")
        case .droppedOff:
            ("Arrived at Destination", "You have reached your destination. Please make sure to take all your belongings with you before leaving the vehicle.")
        case .completed:
            ("Trip Completed", "Your trip has been successfully completed. We hope you had a pleasant journey.")
        default:
            nil
        }
    }
}

// MARK: - Distance

enum RouteDistance {
    /// Kilometres to statute miles, the factor the Flutter route preview uses.
    static let milesPerKilometre = 0.621371192237334

    /// Sum of great-circle distances along the GPS breadcrumbs, in miles.
    static func miles(along points: [RoutePoint]) -> Double {
        guard points.count > 1 else { return 0 }
        var kilometres = 0.0
        for index in 1..<points.count {
            kilometres += haversineKilometres(points[index - 1], points[index])
        }
        return kilometres * milesPerKilometre
    }

    /// Road distance by car between two points from Apple Maps, in miles. Nil when no route is found.
    /// Used only when too few GPS points were recorded to measure the leg.
    static func drivingMiles(from start: RoutePoint, to end: RoutePoint) async -> Double? {
        let request = MKDirections.Request()
        request.source = MKMapItem(placemark: MKPlacemark(coordinate: CLLocationCoordinate2D(latitude: start.latitude, longitude: start.longitude)))
        request.destination = MKMapItem(placemark: MKPlacemark(coordinate: CLLocationCoordinate2D(latitude: end.latitude, longitude: end.longitude)))
        request.transportType = .automobile
        guard let response = try? await MKDirections(request: request).calculate(),
              let route = response.routes.first else { return nil }
        return route.distance / 1000 * milesPerKilometre
    }

    private static func haversineKilometres(_ a: RoutePoint, _ b: RoutePoint) -> Double {
        let earthRadius = 6371.0088
        let dLat = (b.latitude - a.latitude) * .pi / 180
        let dLon = (b.longitude - a.longitude) * .pi / 180
        let lat1 = a.latitude * .pi / 180
        let lat2 = b.latitude * .pi / 180
        let h = sin(dLat / 2) * sin(dLat / 2) + cos(lat1) * cos(lat2) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * earthRadius * asin(min(1, sqrt(h)))
    }
}

// MARK: - Factory

extension AuthService {
    /// Backend for running trips as this driver. `-mockData` gets an in-memory version.
    func tripRunBackend(for user: DBUser) throws -> any TripRunBackend {
        if DemoMode.isActive {
            return MockTripRunBackend()
        }
        guard let driverId = user.driverId else { throw TripLoadError.missingDriverProfile }
        let endpoint = try AppConfig.notificationEndpoint()
        let client = try requireClient()
        return LiveTripRunBackend(
            client: client,
            portal: PortalAPIClient.make(supabase: client),
            driverId: driverId,
            orgId: user.orgId,
            notificationURL: endpoint.url,
            usesVercelBackend: endpoint.usesVercelBackend,
            anonKey: try AppConfig.supabaseAnonKey()
        )
    }
}
