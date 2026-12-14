import Foundation
import Supabase

/// Writes the driver's live status to `drivers`, using the same columns the Flutter app uses
/// (`last_location`, `on_break`, `speed`), so the admin Track Record keeps working.
struct DriverStatusService: Sendable {
    let client: SupabaseClient
    let driverId: Int64

    func report(latitude: Double, longitude: Double, speed: Double, onBreak: Bool) async throws {
        try await client
            .from("drivers")
            .update(LocationPatch(lastLocation: "\(latitude),\(longitude)", onBreak: onBreak, speed: speed))
            .eq("id", value: String(driverId))
            .execute()
    }

    func setOnBreak(_ onBreak: Bool) async throws {
        try await client
            .from("drivers")
            .update(BreakPatch(onBreak: onBreak))
            .eq("id", value: String(driverId))
            .execute()
    }
}

private struct LocationPatch: Encodable, Sendable {
    let lastLocation: String
    let onBreak: Bool
    let speed: Double

    enum CodingKeys: String, CodingKey {
        case lastLocation = "last_location"
        case onBreak = "on_break"
        case speed
    }
}

private struct BreakPatch: Encodable, Sendable {
    let onBreak: Bool

    enum CodingKeys: String, CodingKey {
        case onBreak = "on_break"
    }
}
