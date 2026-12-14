package com.urbroute.captain.data.payments

import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripLegMileage
import com.urbroute.captain.data.model.TripLegTimes
import com.urbroute.captain.data.model.TripStatus
import java.time.LocalDate
import kotlin.math.max

/**
 * Converts a [Trip] into the engine's [PaymentTripInput]. Port of the Flutter app's
 * `services/payments/payment_trip_mapper.dart`, reading the typed `Trip` instead of the raw row.
 *
 * The mapping is where money goes wrong: `trips` splits a leg across a `date` and a `time` column,
 * keeps the actual timestamps in a jsonb blob, and stores a second schedule for round trips.
 */
class PaymentTripMapper {
    /** Null when the trip cannot be paid at all (no driver, or no trip date). */
    fun input(trip: Trip, vehicleId: Long?, isHoliday: Boolean = false): PaymentTripInput? {
        val driverId = trip.driverId ?: return null
        val tripDate = PaymentDates.parseDate(trip.tripDate) ?: return null

        val outbound = leg(trip.mileage.pickup, trip.actualTime.pickup, tripDate, trip.appointmentTimeOnly)

        // A round trip carries a second schedule; a one-way trip's return leg was never driven.
        val inbound = if (trip.tripType?.lowercase() == "round") {
            leg(
                trip.mileage.returnLeg, trip.actualTime.returnLeg,
                PaymentDates.parseDate(trip.returnAppointmentDate), trip.returnAppointmentTimeOnly,
            )
        } else {
            null
        }

        // Wait time: for a single-row round trip the driver drops the passenger at the appointment
        // and then picks them up for the return leg. The gap between outbound drop and return pickup
        // is the billable waiting time at the destination. For two-row (A/B) trips and one-way trips
        // there is no such gap in this row, so wait defaults to null (no waiting charged).
        val waitMinutesOutbound: Double? = if (inbound != null) {
            val dropInstant = PaymentDates.parseTimestamp(trip.actualTime.pickup.drop)?.instant
            val returnPickup = PaymentDates.parseTimestamp(trip.actualTime.returnLeg.pickup)?.instant
            if (dropInstant != null && returnPickup != null) {
                val minutes = PaymentDates.wholeMinutes(dropInstant, returnPickup).toDouble()
                if (minutes > 0) minutes else null
            } else null
        } else null

        // Outbound leg gets the wait; inbound leg has none (wait is charged once at the appointment).
        val outboundWithWait = if (waitMinutesOutbound != null)
            outbound.copy(waitMinutes = waitMinutesOutbound)
        else outbound

        return PaymentTripInput(
            tripId = trip.id,
            driverId = driverId,
            vehicleId = vehicleId,
            tripDate = tripDate,
            tripType = trip.tripType ?: "one",
            spaceType = trip.spaceType ?: "amb",
            wheelChair = trip.wheelChair ?: false,
            extraPassengers = trip.extraPassengerCount ?: 0,
            cancelled = trip.tripStatus == TripStatus.Cancelled,
            isHoliday = isHoliday,
            outbound = outboundWithWait,
            inbound = inbound,
        )
    }

    private fun leg(mileage: TripLegMileage, times: TripLegTimes, date: LocalDate?, time: String?): PaymentLegInput {
        val actualPickup = PaymentDates.parseTimestamp(times.pickup)
        return PaymentLegInput(
            distanceCoveredMiles = mileage.milesCovered,
            plannedMiles = mileage.miles,
            customerMiles = mileage.customerMiles,
            scheduledPickup = PaymentDates.combine(date, time),
            actualPickup = actualPickup?.instant,
            actualDrop = PaymentDates.parseTimestamp(times.drop)?.instant,
            actualPickupIsUtc = actualPickup?.isUtc ?: false,
        )
    }
}
