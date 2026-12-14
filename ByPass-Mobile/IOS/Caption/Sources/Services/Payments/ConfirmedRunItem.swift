import Foundation

/// A frozen ledger line from `public.payment_run_items`: what the office actually settled for a trip.
/// Port of the Flutter app's `model/payments/payment_run_item.dart`.
///
/// The authoritative figure. It only exists once an org admin has generated a pay period covering the
/// trip, so the app treats it as "confirmed when present", not as the primary source.
/// The `snapshot` jsonb is not kept (`[String: Any]` is not `Sendable`, and nothing here reads it).
struct ConfirmedRunItem: Sendable, Hashable, Identifiable {
    var id: Int64 = 0
    var tripId: Int64? = nil
    var driverId: Int64 = 0
    var paymentPeriodId: Int64 = 0
    var profileId: Int64? = nil
    var profileName: String? = nil
    var profileScope: PaymentProfileScope? = nil
    var currency = "INR"
    var distanceBilled: Double = 0
    var distanceUnit: PaymentDistanceUnit? = nil
    var billableMinutes: Double = 0
    var baseAmount: Double = 0
    var distanceAmount: Double = 0
    var timeAmount: Double = 0
    var waitAmount: Double = 0
    var delayAmount: Double = 0
    var deadheadAmount: Double = 0
    var surchargeAmount: Double = 0
    var adjustmentAmount: Double = 0
    var multiplier: Double = 1
    var grossAmount: Double = 0
    var deductionAmount: Double = 0
    var netAmount: Double = 0
    var isPaid = false
    var paidAt: Date? = nil
    var paidAmount: Double = 0
    var paymentReference: String? = nil

    /// Still owed to the driver on this line.
    var outstanding: Double { netAmount - paidAmount }
}

extension ConfirmedRunItem {
    /// `ConfirmedRunItem.fromJson`, with the same fallbacks.
    init(json: [String: Any]) {
        func double(_ key: String, _ fallback: Double = 0) -> Double { PaymentJSON.double(json[key], fallback) }
        func optionalInt(_ key: String) -> Int64? { PaymentJSON.isNull(json[key]) ? nil : PaymentJSON.int(json[key]) }
        self.init(
            id: PaymentJSON.int(json["id"]),
            tripId: optionalInt("trip_id"),
            driverId: PaymentJSON.int(json["driver_id"]),
            paymentPeriodId: PaymentJSON.int(json["payment_period_id"]),
            profileId: optionalInt("profile_id"),
            profileName: PaymentJSON.stringOrNil(json["profile_name"]),
            profileScope: PaymentJSON.isNull(json["profile_scope"]) ? nil : PaymentProfileScope.parse(json["profile_scope"]),
            currency: PaymentJSON.string(json["currency"], "INR"),
            distanceBilled: double("distance_billed"),
            distanceUnit: PaymentJSON.isNull(json["distance_unit"]) ? nil : PaymentDistanceUnit.parse(json["distance_unit"]),
            billableMinutes: double("billable_minutes"),
            baseAmount: double("base_amount"),
            distanceAmount: double("distance_amount"),
            timeAmount: double("time_amount"),
            waitAmount: double("wait_amount"),
            delayAmount: double("delay_amount"),
            // Added by database_migration_payment_driver_earnings.sql; older rows read 0.
            deadheadAmount: double("deadhead_amount"),
            surchargeAmount: double("surcharge_amount"),
            adjustmentAmount: double("adjustment_amount"),
            multiplier: double("multiplier", 1),
            grossAmount: double("gross_amount"),
            deductionAmount: double("deduction_amount"),
            netAmount: double("net_amount"),
            isPaid: PaymentJSON.bool(json["is_paid"]),
            paidAt: PaymentJSON.isNull(json["paid_at"]) ? nil : PaymentDates.tryParse(PaymentJSON.string(json["paid_at"]))?.date,
            paidAmount: double("paid_amount"),
            paymentReference: PaymentJSON.stringOrNil(json["payment_reference"])
        )
    }
}
