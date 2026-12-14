import Foundation

/// What a driver should be shown for one trip. Port of the Flutter app's `model/payments/trip_earnings.dart`.
///
/// Wraps the on-device `PaymentCalculation` with the office's settled ledger line when one exists, so
/// the UI can show an estimate at once and upgrade to the confirmed figure when it arrives.
///
/// Suggested UI states:
/// - `!hasProfiles`: show nothing (profiles not loaded yet, or none set up: "No pay rate set up").
/// - `isConfirmed`: headline `headlineAmount` with `paymentStatus` ("Paid" / "Pending").
/// - `isSkipped` / `!isBillable`: "Not payable: \(skipReason)".
/// - otherwise: `headlineAmount` as an estimate ("Not finalised yet").
struct TripEarnings: Sendable, Hashable {
    /// The live, on-device result.
    let calculation: PaymentCalculation
    /// The settled ledger line, when an admin has generated a period covering this trip. Nil for most recent trips.
    let confirmed: ConfirmedRunItem?
    /// False before the profile cache has loaded (or when the org has no active profile), so the UI can
    /// render nothing rather than a wrong number.
    let hasProfiles: Bool
    let vehicleId: Int64?

    var isConfirmed: Bool { confirmed != nil }

    /// The ledger figure when it exists, otherwise the live estimate.
    var headlineAmount: Double { confirmed?.netAmount ?? calculation.netAmount }

    var currency: String { confirmed?.currency ?? calculation.profile?.currency ?? "USD" }

    /// Pass-throughs for the "Not payable" state.
    var isSkipped: Bool { calculation.skipped }
    var skipReason: String? { calculation.skipReason }
    var isBillable: Bool { calculation.isBillable }

    /// Live and confirmed disagree by more than a cent (e.g. the office added an adjustment).
    var diverges: Bool {
        guard let confirmed else { return false }
        return abs(confirmed.netAmount - calculation.netAmount) > 0.005
    }

    var divergenceAmount: Double {
        guard let confirmed else { return 0 }
        return confirmed.netAmount - calculation.netAmount
    }

    /// Settlement state as the office recorded it: "Paid", "Pending" or "Not finalised yet".
    var paymentStatus: String {
        guard let line = confirmed else { return "Not finalised yet" }
        if line.isPaid { return "Paid" }
        if line.outstanding <= 0 { return "Paid" }
        return "Pending"
    }

    var isPaid: Bool { confirmed?.isPaid ?? false }

    /// True when there is something worth disputing: a skipped / non-payable trip or a mismatch.
    var looksWrong: Bool {
        if !hasProfiles { return false }
        if calculation.skipped { return true }
        if diverges { return true }
        if calculation.isBillable { return false }
        return true
    }

    /// "USD 1,234.50" style text of `headlineAmount` (Dart `formatMoney`).
    var formattedHeadline: String { PaymentMath.formatMoney(headlineAmount, currency: currency) }
}
