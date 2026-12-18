package com.sanand.bypass.core

import com.sanand.bypass.data.payments.PaymentMath
import java.util.Locale

/**
 * Distances shown to drivers. Trip mileage is stored in statute miles (the shared org data model and pay
 * engine use miles), so it is converted here for display only. Odometer readings are not converted: they
 * are saved exactly as typed, and Indian odometers read in kilometres.
 */
object Distance {
    const val UNIT = "km"

    /** Stored miles to kilometres. */
    fun km(miles: Double): Double = miles * PaymentMath.KM_PER_MILE

    /** "12.3 km" for a distance stored in miles, or "—" when unknown. */
    fun text(miles: Double?, decimals: Int = 1): String =
        miles?.let { String.format(Locale.US, "%.${decimals}f $UNIT", km(it)) } ?: "—"
}
