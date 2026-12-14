package com.urbroute.captain.data.payments

import kotlin.math.abs

/**
 * What a driver should be shown for one trip. Port of the Flutter app's `model/payments/trip_earnings.dart`.
 *
 * Wraps the on-device [PaymentCalculation] with the office's settled ledger line when one exists, so
 * the UI can show an estimate at once and upgrade to the confirmed figure when it arrives.
 *
 * Suggested UI states:
 * - `!hasProfiles`: show nothing (profiles not loaded yet, or none set up: "No pay rate set up").
 * - `isConfirmed`: headline [headlineAmount] with [paymentStatus] ("Paid" / "Pending").
 * - `isSkipped` / `!isBillable`: "Not payable: $skipReason".
 * - otherwise: [headlineAmount] as an estimate ("Not finalised yet").
 */
data class TripEarnings(
    /** The live, on-device result. */
    val calculation: PaymentCalculation,
    /** The settled ledger line, when an admin has generated a period covering this trip. Null for most recent trips. */
    val confirmed: ConfirmedRunItem?,
    /**
     * False before the profile cache has loaded (or when the org has no active profile), so the UI can
     * render nothing rather than a wrong number.
     */
    val hasProfiles: Boolean,
    val vehicleId: Long?,
) {
    val isConfirmed: Boolean get() = confirmed != null

    /** The ledger figure when it exists, otherwise the live estimate. */
    val headlineAmount: Double get() = confirmed?.netAmount ?: calculation.netAmount

    val currency: String get() = confirmed?.currency ?: calculation.profile?.currency ?: "USD"

    /** Pass-throughs for the "Not payable" state. */
    val isSkipped: Boolean get() = calculation.skipped
    val skipReason: String? get() = calculation.skipReason
    val isBillable: Boolean get() = calculation.isBillable

    /** Live and confirmed disagree by more than a cent (e.g. the office added an adjustment). */
    val diverges: Boolean
        get() = confirmed != null && abs(confirmed.netAmount - calculation.netAmount) > 0.005

    val divergenceAmount: Double
        get() = if (confirmed == null) 0.0 else confirmed.netAmount - calculation.netAmount

    /** Settlement state as the office recorded it: "Paid", "Pending" or "Not finalised yet". */
    val paymentStatus: String
        get() {
            val line = confirmed ?: return "Not finalised yet"
            if (line.isPaid) return "Paid"
            if (line.outstanding <= 0) return "Paid"
            return "Pending"
        }

    val isPaid: Boolean get() = confirmed?.isPaid ?: false

    /** True when there is something worth disputing: a skipped / non-payable trip or a mismatch. */
    val looksWrong: Boolean
        get() {
            if (!hasProfiles) return false
            if (calculation.skipped) return true
            if (diverges) return true
            if (calculation.isBillable) return false
            return true
        }

    /** "USD 1,234.50" style text of [headlineAmount] (Dart `formatMoney`). */
    val formattedHeadline: String get() = PaymentMath.formatMoney(headlineAmount, currency)
}
