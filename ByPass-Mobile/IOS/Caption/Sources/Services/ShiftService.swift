import CoreLocation
import Foundation
import Supabase

/// Pull-out starts a shift (vehicle leaves the base), pull-in ends it (vehicle is back).
/// Stored in `pull_in_out_history`, same table and values as `performPullInOut` in the Flutter app.
enum PullType: String, Codable, Sendable, CaseIterable, Identifiable {
    case pullOut
    case pullIn

    var title: String { self == .pullOut ? "Pull out" : "Pull in" }
    var actionTitle: String { self == .pullOut ? "Start shift" : "End shift" }
    var symbol: String { self == .pullOut ? "arrow.up.right.circle.fill" : "arrow.down.left.circle.fill" }
    var id: String { rawValue }
    /// Suffix in `unique_identifier`, as Flutter writes it.
    var key: String { self == .pullOut ? "out" : "in" }
}

/// One pull-out or pull-in.
struct PullEvent: Decodable, Identifiable, Hashable, Sendable {
    let id: Int64
    let pullType: PullType
    let time: Date
    let odometer: String?
    let latLon: String?
    let address: String?

    enum CodingKeys: String, CodingKey {
        case id, time, address
        case pullType = "pull_type"
        case odometer = "odometer_reading"
        case latLon = "lat_lon"
    }

    init(id: Int64, pullType: PullType, time: Date, odometer: String?, latLon: String?, address: String?) {
        self.id = id
        self.pullType = pullType
        self.time = time
        self.odometer = odometer
        self.latLon = latLon
        self.address = address
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(Int64.self, forKey: .id)
        pullType = try c.decode(PullType.self, forKey: .pullType)
        let raw = try c.decode(String.self, forKey: .time)
        guard let parsed = BackendDate.parse(raw) else {
            throw DecodingError.dataCorruptedError(forKey: .time, in: c, debugDescription: "Bad time \(raw)")
        }
        time = parsed
        odometer = try? c.decodeIfPresent(String.self, forKey: .odometer)
        latLon = try? c.decodeIfPresent(String.self, forKey: .latLon)
        address = try? c.decodeIfPresent(String.self, forKey: .address)
    }

    var coordinate: CLLocationCoordinate2D? {
        Trip.coordinate(from: latLon).map { CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude) }
    }

    var odometerValue: Double? { odometer.flatMap { Double($0.trimmingCharacters(in: .whitespaces)) } }
}

/// What the driver confirms in the pull sheet.
struct PullDraft: Sendable {
    var type: PullType
    var time: Date
    var odometer: String
    var coordinate: CLLocationCoordinate2D?
    var address: String?
    /// Nil for the day's first pull of this type, which keeps the Flutter key (`<driver>_<y>_<m>_<d>_out`).
    /// Later pulls the same day (going online/offline again) add a suffix so they never overwrite it.
    var uniqueSuffix: String? = nil
}

protocol ShiftBackend: Sendable {
    /// Most recent events first.
    func history(limit: Int) async throws -> [PullEvent]
    /// Events with `start <= time < end`, most recent first.
    func history(from start: Date, to end: Date, limit: Int) async throws -> [PullEvent]
    func record(_ draft: PullDraft) async throws -> PullEvent
}

struct LiveShiftBackend: ShiftBackend {
    let client: SupabaseClient
    let driverId: Int64
    let orgId: Int64

    func history(limit: Int) async throws -> [PullEvent] {
        do {
            return try await select(columns: "id,pull_type,time,odometer_reading,lat_lon,address", limit: limit)
        } catch where Self.isMissingColumn(error) {
            // Database without the location migrations: read what Flutter writes.
            return try await select(columns: "id,pull_type,time,odometer_reading", limit: limit)
        }
    }

    func history(from start: Date, to end: Date, limit: Int) async throws -> [PullEvent] {
        let range = (start, end)
        do {
            return try await select(columns: "id,pull_type,time,odometer_reading,lat_lon,address", limit: limit, range: range)
        } catch where Self.isMissingColumn(error) {
            return try await select(columns: "id,pull_type,time,odometer_reading", limit: limit, range: range)
        }
    }

    private func select(columns: String, limit: Int, range: (Date, Date)? = nil) async throws -> [PullEvent] {
        var query = client.from("pull_in_out_history")
            .select(columns)
            .eq("driver_id", value: String(driverId))
            .not("time", operator: .is, value: "null")
        if let (start, end) = range {
            let iso = ISO8601DateFormatter()
            query = query.gte("time", value: iso.string(from: start)).lt("time", value: iso.string(from: end))
        }
        return try await query
            .order("time", ascending: false)
            .limit(limit)
            .execute()
            .value
    }

    /// Upserts on `unique_identifier`, so a driver has one pull-out and one pull-in per day
    /// and recording again corrects it (same rule as the Flutter app).
    func record(_ draft: PullDraft) async throws -> PullEvent {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: draft.time)
        let base = "\(driverId)_\(parts.year ?? 0)_\(parts.month ?? 0)_\(parts.day ?? 0)_\(draft.type.key)"
        let unique = draft.uniqueSuffix.map { "\(base)_\($0)" } ?? base
        let latLon = draft.coordinate.map { String(format: "%.6f,%.6f", $0.latitude, $0.longitude) }
        var row = PullRow(
            org_id: orgId, driver_id: driverId, pull_type: draft.type.rawValue,
            time: Self.isoFormatter.string(from: draft.time),
            odometer_reading: draft.odometer, unique_identifier: unique,
            lat_lon: latLon, address: draft.address
        )

        // Newer columns may not exist yet: drop address, then lat_lon, rather than lose the pull.
        for attempt in 0..<3 {
            do {
                let saved: [PullEvent] = try await client.from("pull_in_out_history")
                    .upsert(row, onConflict: "unique_identifier")
                    .select(PullRow.selectColumns(row))
                    .execute()
                    .value
                if let event = saved.first { return event }
                break
            } catch where Self.isMissingColumn(error) && attempt < 2 {
                #if DEBUG
                print("[shift] column missing, retrying without it:", error)
                #endif
                if row.includeAddress {
                    row.includeAddress = false
                } else {
                    row.includeLatLon = false
                }
            }
        }
        return PullEvent(id: 0, pullType: draft.type, time: draft.time, odometer: draft.odometer,
                         latLon: latLon, address: draft.address)
    }

    nonisolated(unsafe) private static let isoFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static func isMissingColumn(_ error: Error) -> Bool {
        let text = String(describing: error).lowercased()
        return text.contains("pgrst204") || text.contains("42703") || (text.contains("column") && text.contains("does not exist"))
            || text.contains("schema cache")
    }

    private struct PullRow: Encodable {
        let org_id: Int64
        let driver_id: Int64
        let pull_type: String
        let time: String
        let odometer_reading: String
        let unique_identifier: String
        let lat_lon: String?
        let address: String?
        var includeLatLon = true
        var includeAddress = true

        enum CodingKeys: String, CodingKey {
            case org_id, driver_id, pull_type, time, odometer_reading, unique_identifier, lat_lon, address
        }

        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(org_id, forKey: .org_id)
            try c.encode(driver_id, forKey: .driver_id)
            try c.encode(pull_type, forKey: .pull_type)
            try c.encode(time, forKey: .time)
            try c.encode(odometer_reading, forKey: .odometer_reading)
            try c.encode(unique_identifier, forKey: .unique_identifier)
            // Explicit null on a re-record clears an old location instead of keeping a wrong one.
            if includeLatLon { try c.encode(lat_lon, forKey: .lat_lon) }
            if includeAddress { try c.encode(address, forKey: .address) }
        }

        static func selectColumns(_ row: PullRow) -> String {
            var columns = ["id", "pull_type", "time", "odometer_reading"]
            if row.includeLatLon { columns.append("lat_lon") }
            if row.includeAddress { columns.append("address") }
            return columns.joined(separator: ",")
        }
    }
}

actor MockShiftBackend: ShiftBackend {
    static let shared = MockShiftBackend()
    private var events: [PullEvent] = MockShiftBackend.seed()

    func history(limit: Int) async throws -> [PullEvent] {
        try await Task.sleep(nanoseconds: 300_000_000)
        return Array(events.sorted { $0.time > $1.time }.prefix(limit))
    }

    func history(from start: Date, to end: Date, limit: Int) async throws -> [PullEvent] {
        try await Task.sleep(nanoseconds: 300_000_000)
        return Array(events.filter { $0.time >= start && $0.time < end }.sorted { $0.time > $1.time }.prefix(limit))
    }

    func record(_ draft: PullDraft) async throws -> PullEvent {
        try await Task.sleep(nanoseconds: 500_000_000)
        if draft.uniqueSuffix == nil {
            events.removeAll { $0.pullType == draft.type && Calendar.current.isDate($0.time, inSameDayAs: draft.time) }
        }
        let event = PullEvent(
            id: Int64(Date().timeIntervalSince1970 * 1000), pullType: draft.type, time: draft.time, odometer: draft.odometer,
            latLon: draft.coordinate.map { "\($0.latitude),\($0.longitude)" }, address: draft.address
        )
        events.append(event)
        return event
    }

    /// About six weeks of past shifts (no Sundays), so history and its date filter have something to show.
    private static func seed() -> [PullEvent] {
        let calendar = Calendar.current
        var result: [PullEvent] = []
        var odometer = 48_210.0
        for daysAgo in (1...45).reversed() {
            guard let day = calendar.date(byAdding: .day, value: -daysAgo, to: calendar.startOfDay(for: Date())),
                  calendar.component(.weekday, from: day) != 1 else { continue }
            let out = day.addingTimeInterval(7 * 3600 + Double(daysAgo % 5 * 7) * 60)
            let back = day.addingTimeInterval(16 * 3600 + Double(daysAgo % 4 * 11) * 60)
            result.append(PullEvent(id: Int64(daysAgo * 2), pullType: .pullOut, time: out, odometer: String(Int(odometer)),
                                    latLon: "37.7749,-122.4194", address: "1 Dr Carlton B Goodlett Pl, San Francisco"))
            odometer += Double(60 + daysAgo % 6 * 9)
            result.append(PullEvent(id: Int64(daysAgo * 2 + 1), pullType: .pullIn, time: back, odometer: String(Int(odometer)),
                                    latLon: "37.7765,-122.4172", address: "100 Van Ness Ave, San Francisco"))
            odometer += 4
        }
        return result
    }
}

extension AuthService {
    func shiftBackend(for user: DBUser) throws -> any ShiftBackend {
        if DemoMode.isActive { return MockShiftBackend.shared }
        guard let driverId = user.driverId, let orgId = user.orgId else { throw TripLoadError.missingDriverProfile }
        return LiveShiftBackend(client: try requireClient(), driverId: driverId, orgId: orgId)
    }
}
