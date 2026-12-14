import Foundation
import Supabase

/// Reads the rate cards and settled ledger lines behind `TripEarningsViewModel`.
/// Same two queries as the Flutter `TripEarningsService.sync`.
protocol TripEarningsBackend: Sendable {
    /// The signed-in driver's `drivers.id`.
    var driverId: Int64 { get }
    /// The driver's first assigned vehicle. `trips` has no vehicle column, and the admin engine resolves
    /// vehicle profiles from the driver's first vehicle the same way.
    var vehicleId: Int64? { get }
    /// `payment_profiles` (RLS scopes them to the driver's org).
    func fetchProfiles() async throws -> [PaymentProfile]
    /// `payment_run_items` for this driver.
    func fetchRunItems() async throws -> [ConfirmedRunItem]
}

struct LiveTripEarningsBackend: TripEarningsBackend {
    let client: SupabaseClient
    let driverId: Int64
    let vehicleId: Int64?

    func fetchProfiles() async throws -> [PaymentProfile] {
        let response = try await client.from("payment_profiles").select("*").execute()
        return try PaymentJSON.rows(from: response.data).map(PaymentProfile.init(json:))
    }

    func fetchRunItems() async throws -> [ConfirmedRunItem] {
        let response = try await client
            .from("payment_run_items")
            .select("*")
            .eq("driver_id", value: String(driverId))
            .execute()
        return try PaymentJSON.rows(from: response.data).map(ConfirmedRunItem.init(json:))
    }
}

/// Sample rate card and ledger for `-mockData`:
/// a USD default profile ($25 base covering 5 mi, then $2.10/mi, $5 wheelchair surcharge, $25 minimum,
/// cancellations unpaid) and a confirmed, still-pending ledger line for mock trip 6.
struct MockTripEarningsBackend: TripEarningsBackend {
    var driverId: Int64 = 7
    var vehicleId: Int64? = 3

    static let profile = PaymentProfile(
        id: 1, orgId: 1, name: "Standard rate", scope: .defaultScope,
        currency: "INR", distanceUnit: .mile, distanceSource: .milesCovered,
        baseFare: 25, includedDistance: 5, perUnitRate: 2.10, minimumFare: 25,
        accessibleSurcharge: 5,
        payCancelledTrips: false,
        roundMode: .nearest, roundIncrement: 0.01
    )

    /// Trip 6 (round trip, 7.3 + 6.5 mi covered): the estimate is 25 + 8.8 x 2.10 = $43.48; the office
    /// added a $2.00 adjustment, so the confirmed figure is $45.48, not paid yet.
    static let runItems = [
        ConfirmedRunItem(
            id: 501, tripId: 6, driverId: 7, paymentPeriodId: 12, profileId: 1, profileName: "Standard rate",
            profileScope: .defaultScope, currency: "INR", distanceBilled: 13.8, distanceUnit: .mile,
            baseAmount: 25, distanceAmount: 18.48, adjustmentAmount: 2, multiplier: 1,
            grossAmount: 43.48, netAmount: 45.48, isPaid: false, paidAmount: 0
        ),
        // Trip 31, last week: settled and paid by bank transfer.
        ConfirmedRunItem(
            id: 488, tripId: 31, driverId: 7, paymentPeriodId: 11, profileId: 1, profileName: "Standard rate",
            profileScope: .defaultScope, currency: "INR", distanceBilled: 4.1, distanceUnit: .mile,
            baseAmount: 25, distanceAmount: 0, multiplier: 1,
            grossAmount: 25, netAmount: 25, isPaid: true,
            paidAt: Calendar.current.date(byAdding: .day, value: -1, to: Date()), paidAmount: 25,
            paymentReference: "ACH-20261206-48812"
        ),
    ]

    func fetchProfiles() async throws -> [PaymentProfile] {
        try await Task.sleep(nanoseconds: 300_000_000)
        return [Self.profile]
    }

    func fetchRunItems() async throws -> [ConfirmedRunItem] {
        try await Task.sleep(nanoseconds: 500_000_000)
        return Self.runItems
    }
}

extension AuthService {
    func tripEarningsBackend(for user: DBUser) throws -> any TripEarningsBackend {
        let driver = user.drivers?.first
        if DemoMode.isActive {
            return MockTripEarningsBackend(driverId: driver?.id ?? 7, vehicleId: driver?.vehicles?.first?.id ?? 3)
        }
        guard let driver else { throw TripLoadError.missingDriverProfile }
        return LiveTripEarningsBackend(client: try requireClient(), driverId: driver.id, vehicleId: driver.vehicles?.first?.id)
    }
}
