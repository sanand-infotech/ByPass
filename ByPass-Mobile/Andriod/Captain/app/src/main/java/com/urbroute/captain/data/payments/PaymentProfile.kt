package com.urbroute.captain.data.payments

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.LocalDate
import java.util.Locale

/**
 * A read-only view of a driver / vehicle / default payment formula: one row of `public.payment_profiles`.
 * Port of the Flutter app's `model/payments/payment_profile.dart`. The driver app never writes it.
 *
 * Every rate is expressed in [currency] per [distanceUnit]. Dates are calendar days.
 * `extra_params` is not kept: the formula never reads it.
 */
data class PaymentProfile(
    val id: Long = 0,
    val orgId: Long = 0,
    val name: String = "Untitled profile",
    val scope: PaymentProfileScope = PaymentProfileScope.Default,
    val driverId: Long? = null,
    val vehicleId: Long? = null,
    val priority: Long = 100,
    val isActive: Boolean = true,
    val effectiveFrom: LocalDate? = null,
    val effectiveTo: LocalDate? = null,
    val currency: String = "USD",
    val distanceUnit: PaymentDistanceUnit = PaymentDistanceUnit.Mile,
    val distanceSource: PaymentDistanceSource = PaymentDistanceSource.MilesCovered,

    /** Flat amount paid for the trip, covering the first [includedDistance] units. */
    val baseFare: Double = 0.0,
    /**
     * Distance already covered by [baseFare], in [distanceUnit]. With base $20 and 5 miles included,
     * a 15 mile trip bills `20 + (15 - 5) * perUnitRate`. Zero charges every mile.
     */
    val includedDistance: Double = 0.0,
    val perUnitRate: Double = 0.0,
    val perMinuteRate: Double = 0.0,
    val minimumFare: Double = 0.0,
    val maxBillableDistance: Double? = null,
    val maxBillableMinutes: Double? = null,

    val delayThresholdMinutes: Double = 0.0,
    val delayRate: Double = 0.0,
    val freeWaitMinutes: Double = 0.0,
    val waitTimeRate: Double = 0.0,
    val deadheadRate: Double = 0.0,

    val nightMultiplier: Double = 1.0,
    val nightStartMinutes: Int = 21 * 60,
    val nightEndMinutes: Int = 6 * 60,
    val weekendMultiplier: Double = 1.0,
    val holidayMultiplier: Double = 1.0,
    val roundTripMultiplier: Double = 1.0,

    val accessibleSurcharge: Double = 0.0,
    val stretcherSurcharge: Double = 0.0,
    /** When true a stretcher trip is charged only the stretcher surcharge (stretcher vans are also accessible). */
    val stretcherReplacesAccessible: Boolean = true,
    val extraPassengerSurcharge: Double = 0.0,

    val payCancelledTrips: Boolean = false,
    val cancellationFee: Double = 0.0,

    val autoGenerate: Boolean = false,
    val dailyGuarantee: Double = 0.0,
    val guaranteeBasis: PaymentGuaranteeBasis = PaymentGuaranteeBasis.PerCalendarDay,
    val guaranteeShiftGapMinutes: Int = 480,

    val roundMode: PaymentRoundMode = PaymentRoundMode.Nearest,
    val roundIncrement: Double = 0.01,
    val notes: String? = null,
    val updatedAt: Instant? = null,
) {
    val isDefault: Boolean get() = scope == PaymentProfileScope.Default

    /** Whether this profile is in force on [date] (inclusive on both ends, compared by day). */
    fun isEffective(date: LocalDate): Boolean {
        if (effectiveFrom != null && date < effectiveFrom) return false
        if (effectiveTo != null && date > effectiveTo) return false
        return true
    }

    /** Whether this profile is a candidate for the given driver / vehicle on [tripDate]. */
    fun matches(tripDriverId: Long, tripVehicleId: Long?, tripDate: LocalDate): Boolean {
        if (!isActive || !isEffective(tripDate)) return false
        return when (scope) {
            PaymentProfileScope.Default -> true
            PaymentProfileScope.Driver -> driverId == tripDriverId
            PaymentProfileScope.Vehicle -> vehicleId != null && vehicleId == tripVehicleId
        }
    }

    /**
     * Whether this profile may be shown to a driver (port of `payment_profile_visibility.dart`): same org,
     * active, and aimed at this driver, one of their vehicles, or the org default. The org check matters
     * because driver and vehicle ids are only unique within an org.
     *
     * Not applied by `TripEarningsViewModel`, matching the Flutter `TripEarningsService`, which relies on
     * RLS and filters only on [isActive].
     */
    fun isVisibleToDriver(driverId: Long, driverOrgId: Long, vehicleIds: Set<Long>): Boolean {
        if (!isActive) return false
        if (orgId <= 0 || orgId != driverOrgId) return false
        if (scope == PaymentProfileScope.Driver && this.driverId != driverId) return false
        if (scope == PaymentProfileScope.Vehicle && (vehicleId == null || vehicleId !in vehicleIds)) return false
        return true
    }

    companion object {
        /** `PaymentProfile.fromJson`, with the same fallbacks. Never throws. */
        fun from(json: JsonObject): PaymentProfile {
            fun double(key: String, fallback: Double = 0.0) = PaymentJson.double(json[key], fallback)
            fun optionalDouble(key: String) = if (PaymentJson.isNull(json[key])) null else PaymentJson.double(json[key])
            fun optionalLong(key: String) = if (PaymentJson.isNull(json[key])) null else PaymentJson.long(json[key])
            fun date(key: String) =
                if (PaymentJson.isNull(json[key])) null else PaymentDates.parseDate(PaymentJson.string(json[key]), trim = false)
            return PaymentProfile(
                id = PaymentJson.long(json["id"]),
                orgId = PaymentJson.long(json["org_id"]),
                name = PaymentJson.string(json["name"], "Untitled profile"),
                scope = PaymentProfileScope.parse(json["scope"]),
                driverId = optionalLong("driver_id"),
                vehicleId = optionalLong("vehicle_id"),
                priority = PaymentJson.long(json["priority"], 100),
                isActive = PaymentJson.bool(json["is_active"], fallback = true),
                effectiveFrom = date("effective_from"),
                effectiveTo = date("effective_to"),
                currency = PaymentJson.string(json["currency"], "USD"),
                distanceUnit = PaymentDistanceUnit.parse(json["distance_unit"]),
                distanceSource = PaymentDistanceSource.parse(json["distance_source"]),
                baseFare = double("base_fare"),
                includedDistance = double("included_distance"),
                perUnitRate = double("per_unit_rate"),
                perMinuteRate = double("per_minute_rate"),
                minimumFare = double("minimum_fare"),
                maxBillableDistance = optionalDouble("max_billable_distance"),
                maxBillableMinutes = optionalDouble("max_billable_minutes"),
                delayThresholdMinutes = double("delay_threshold_minutes"),
                delayRate = double("delay_rate"),
                freeWaitMinutes = double("free_wait_minutes"),
                waitTimeRate = double("wait_time_rate"),
                deadheadRate = double("deadhead_rate"),
                nightMultiplier = double("night_multiplier", 1.0),
                nightStartMinutes = minutesFromTime(json["night_start"], 21 * 60),
                nightEndMinutes = minutesFromTime(json["night_end"], 6 * 60),
                weekendMultiplier = double("weekend_multiplier", 1.0),
                holidayMultiplier = double("holiday_multiplier", 1.0),
                roundTripMultiplier = double("round_trip_multiplier", 1.0),
                accessibleSurcharge = double("accessible_surcharge"),
                stretcherSurcharge = double("stretcher_surcharge"),
                stretcherReplacesAccessible = PaymentJson.bool(json["stretcher_replaces_accessible"], fallback = true),
                extraPassengerSurcharge = double("extra_passenger_surcharge"),
                payCancelledTrips = PaymentJson.bool(json["pay_cancelled_trips"]),
                cancellationFee = double("cancellation_fee"),
                autoGenerate = PaymentJson.bool(json["auto_generate"]),
                dailyGuarantee = double("daily_guarantee"),
                guaranteeBasis = PaymentGuaranteeBasis.parse(json["guarantee_basis"]),
                guaranteeShiftGapMinutes = PaymentJson.long(json["guarantee_shift_gap_minutes"], 480)
                    .coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt(),
                roundMode = PaymentRoundMode.parse(json["round_mode"]),
                roundIncrement = double("round_increment", 0.01),
                notes = PaymentJson.stringOrNull(json["notes"]),
                updatedAt = if (PaymentJson.isNull(json["updated_at"])) null
                else PaymentDates.tryParse(PaymentJson.string(json["updated_at"]))?.instant,
            )
        }

        /** Parses a Postgres `time` ("21:00", "21:00:00") to minutes past midnight. */
        fun minutesFromTime(raw: JsonElement?, fallback: Int): Int {
            val text = PaymentJson.string(raw).trim()
            if (text.isEmpty()) return fallback
            val parts = text.split(":")
            if (parts.size < 2) return fallback
            val hours = parts[0].toIntOrNull() ?: return fallback
            val minutes = parts[1].toIntOrNull() ?: return fallback
            return hours * 60 + minutes
        }

        /** "HH:mm" for minutes past midnight. */
        fun timeString(minutes: Int): String {
            val day = 24 * 60
            val normalized = ((minutes % day) + day) % day
            return String.format(Locale.US, "%02d:%02d", normalized / 60, normalized % 60)
        }
    }
}
