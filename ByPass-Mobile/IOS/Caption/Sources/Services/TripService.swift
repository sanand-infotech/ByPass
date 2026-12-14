import Foundation
import Supabase

/// Trip API calls. Each method maps to a query in the Flutter app, so the data matches.
struct TripService: Sendable {
    let client: SupabaseClient

    /// Today's trips for one driver, ordered as the driver set them: active ones plus those finished today,
    /// so completed trips stay visible under "Done" (the Flutter Journeys tab shows them the same way).
    /// Based on `getAllTripsForToday` in controller/HomePage/home_controler.dart.
    func fetchToday(orgId: Int64, driverId: Int64, day: Date = Date()) async throws -> [Trip] {
        let calendar = Calendar.current
        let start = calendar.startOfDay(for: day)
        let end = calendar.date(byAdding: .day, value: 1, to: start) ?? start
        let from = Self.dateString(start)
        let to = Self.dateString(end)

        let dateFilter = [
            "trip_date", "appointment_date", "return_trip_date", "return_appointment_date"
        ]
        .map { "and(\($0).gte.\(from),\($0).lt.\(to))" }
        .joined(separator: ",")

        return try await client
            .from("trips")
            .select("*,passengers(*,users(*))")
            .eq("org_id", value: String(orgId))
            .eq("driver_id", value: String(driverId))
            .or(dateFilter)
            .in("trip_status", values: TripStatus.shownForToday.map(\.rawValue))
            .order("order_index", ascending: true)
            .execute()
            .value
    }

    /// Active trips on later days (for example an open trip accepted for tomorrow), soonest first.
    /// Flutter only lists today; these show under "Upcoming" with their date so nothing accepted goes missing.
    func fetchLater(orgId: Int64, driverId: Int64, after day: Date = Date(), limit: Int = 100) async throws -> [Trip] {
        let calendar = Calendar.current
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: day)) ?? day
        let from = Self.dateString(tomorrow)
        let dateFilter = ["trip_date", "appointment_date", "return_trip_date", "return_appointment_date"]
            .map { "\($0).gte.\(from)" }
            .joined(separator: ",")

        return try await client
            .from("trips")
            .select("*,passengers(*,users(*))")
            .eq("org_id", value: String(orgId))
            .eq("driver_id", value: String(driverId))
            .or(dateFilter)
            .in("trip_status", values: TripStatus.activeForToday.map(\.rawValue))
            .order("trip_date", ascending: true)
            .limit(limit)
            .execute()
            .value
    }

    /// Finished and cancelled trips, newest first (the latest 200). Pass `since` to limit the date range.
    /// Mirrors `getTripsForJourney` in the Flutter app, which has no age limit either.
    func fetchHistory(orgId: Int64, driverId: Int64, since: Date? = nil) async throws -> [Trip] {
        var query = client
            .from("trips")
            .select("*,passengers(*,users(*))")
            .eq("org_id", value: String(orgId))
            .eq("driver_id", value: String(driverId))
        if let since {
            query = query.gte("trip_date", value: Self.dateString(since))
        }
        return try await query
            .in("trip_status", values: [TripStatus.droppedOff.rawValue, TripStatus.completed.rawValue, TripStatus.cancelled.rawValue])
            .order("trip_date", ascending: false)
            .limit(200)
            .execute()
            .value
    }

    /// Full finished/cancelled trip history for earnings. Pages through the backend limit so all-time
    /// totals are not silently restricted to the latest history page.
    func fetchEarningsHistory(orgId: Int64, driverId: Int64) async throws -> [Trip] {
        let pageSize = 500
        var trips: [Trip] = []
        var offset = 0

        while true {
            let page: [Trip] = try await client
                .from("trips")
                .select("*,passengers(*,users(*))")
                .eq("org_id", value: String(orgId))
                .eq("driver_id", value: String(driverId))
                .in("trip_status", values: [
                    TripStatus.droppedOff.rawValue,
                    TripStatus.completed.rawValue,
                    TripStatus.cancelled.rawValue,
                ])
                .order("trip_date", ascending: false)
                .order("id", ascending: false)
                .range(from: offset, to: offset + pageSize - 1)
                .execute()
                .value

            trips.append(contentsOf: page)
            guard page.count == pageSize else { return trips }
            offset += pageSize
        }
    }

    static func dateString(_ date: Date) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }
}
