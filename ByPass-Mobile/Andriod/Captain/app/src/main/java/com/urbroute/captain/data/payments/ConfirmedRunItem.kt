package com.urbroute.captain.data.payments

import kotlinx.serialization.json.JsonObject
import java.time.Instant

/**
 * A frozen ledger line from `public.payment_run_items`: what the office actually settled for a trip.
 * Port of the Flutter app's `model/payments/payment_run_item.dart`.
 *
 * The authoritative figure. It only exists once an org admin has generated a pay period covering the
 * trip, so the app treats it as "confirmed when present", not as the primary source.
 * The `snapshot` jsonb is not kept (nothing here reads it).
 */
data class ConfirmedRunItem(
    val id: Long = 0,
    val tripId: Long? = null,
    val driverId: Long = 0,
    val paymentPeriodId: Long = 0,
    val profileId: Long? = null,
    val profileName: String? = null,
    val profileScope: PaymentProfileScope? = null,
    val currency: String = "USD",
    val distanceBilled: Double = 0.0,
    val distanceUnit: PaymentDistanceUnit? = null,
    val billableMinutes: Double = 0.0,
    val baseAmount: Double = 0.0,
    val distanceAmount: Double = 0.0,
    val timeAmount: Double = 0.0,
    val waitAmount: Double = 0.0,
    val delayAmount: Double = 0.0,
    val deadheadAmount: Double = 0.0,
    val surchargeAmount: Double = 0.0,
    val adjustmentAmount: Double = 0.0,
    val multiplier: Double = 1.0,
    val grossAmount: Double = 0.0,
    val deductionAmount: Double = 0.0,
    val netAmount: Double = 0.0,
    val isPaid: Boolean = false,
    val paidAt: Instant? = null,
    val paidAmount: Double = 0.0,
    val paymentReference: String? = null,
) {
    /** Still owed to the driver on this line. */
    val outstanding: Double get() = netAmount - paidAmount

    companion object {
        /** `ConfirmedRunItem.fromJson`, with the same fallbacks. Never throws. */
        fun from(json: JsonObject): ConfirmedRunItem {
            fun double(key: String, fallback: Double = 0.0) = PaymentJson.double(json[key], fallback)
            fun optionalLong(key: String) = if (PaymentJson.isNull(json[key])) null else PaymentJson.long(json[key])
            return ConfirmedRunItem(
                id = PaymentJson.long(json["id"]),
                tripId = optionalLong("trip_id"),
                driverId = PaymentJson.long(json["driver_id"]),
                paymentPeriodId = PaymentJson.long(json["payment_period_id"]),
                profileId = optionalLong("profile_id"),
                profileName = PaymentJson.stringOrNull(json["profile_name"]),
                profileScope = if (PaymentJson.isNull(json["profile_scope"])) null else PaymentProfileScope.parse(json["profile_scope"]),
                currency = PaymentJson.string(json["currency"], "USD"),
                distanceBilled = double("distance_billed"),
                distanceUnit = if (PaymentJson.isNull(json["distance_unit"])) null else PaymentDistanceUnit.parse(json["distance_unit"]),
                billableMinutes = double("billable_minutes"),
                baseAmount = double("base_amount"),
                distanceAmount = double("distance_amount"),
                timeAmount = double("time_amount"),
                waitAmount = double("wait_amount"),
                delayAmount = double("delay_amount"),
                // Added by database_migration_payment_driver_earnings.sql; older rows read 0.
                deadheadAmount = double("deadhead_amount"),
                surchargeAmount = double("surcharge_amount"),
                adjustmentAmount = double("adjustment_amount"),
                multiplier = double("multiplier", 1.0),
                grossAmount = double("gross_amount"),
                deductionAmount = double("deduction_amount"),
                netAmount = double("net_amount"),
                isPaid = PaymentJson.bool(json["is_paid"]),
                paidAt = if (PaymentJson.isNull(json["paid_at"])) null
                else PaymentDates.tryParse(PaymentJson.string(json["paid_at"]))?.instant,
                paidAmount = double("paid_amount"),
                paymentReference = PaymentJson.stringOrNull(json["payment_reference"]),
            )
        }
    }
}
