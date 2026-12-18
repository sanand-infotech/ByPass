import Foundation

/// Converts a `Trip` into the engine's `PaymentTripInput`. Port of the Flutter app's
/// `services/payments/payment_trip_mapper.dart`, reading the typed `Trip` instead of the raw row.
///
/// The mapping is where money goes wrong: `trips` splits a leg across a `date` and a `time` column,
/// keeps the actual timestamps in a jsonb blob, and stores a second schedule for round trips.
struct PaymentTripMapper: Sendable {
    init() {}

    /// Nil when the trip cannot be paid at all (no driver, or no trip date).
    func input(from trip: Trip, vehicleId: Int64?, isHoliday: Bool = false) -> PaymentTripInput? {
        guard let driverId = trip.driverId else { return nil }
        guard let tripDate = PaymentDates.parseDate(trip.tripDate) else { return nil }

        let outbound = leg(
            mileage: trip.mileage.pickup,
            times: trip.actualTime.pickup,
            date: tripDate,
            time: trip.appointmentTimeOnly
        )

        // A round trip carries a second schedule; a one-way trip's return leg was never driven.
        let inbound = trip.tripType?.lowercased() == "round"
            ? leg(
                mileage: trip.mileage.returnLeg,
                times: trip.actualTime.returnLeg,
                date: PaymentDates.parseDate(trip.returnAppointmentDate),
                time: trip.returnAppointmentTimeOnly
            )
            : nil

        return PaymentTripInput(
            tripId: trip.id,
            driverId: driverId,
            vehicleId: vehicleId,
            tripDate: tripDate,
            tripType: trip.tripType ?? "one",
            spaceType: trip.spaceType ?? "amb",
            wheelChair: trip.wheelChair ?? false,
            extraPassengers: trip.extraPassengerCount ?? 0,
            cancelled: trip.tripStatus == .cancelled,
            isHoliday: isHoliday,
            outbound: outbound,
            inbound: inbound
        )
    }

    private func leg(mileage: TripLegMileage, times: TripLegTimes, date: Date?, time: String?) -> PaymentLegInput {
        let actualPickup = PaymentDates.parseTimestamp(times.pickup)
        return PaymentLegInput(
            distanceCoveredMiles: mileage.milesCovered,
            plannedMiles: mileage.miles,
            customerMiles: mileage.customerMiles,
            scheduledPickup: PaymentDates.combine(date: date, time: time),
            actualPickup: actualPickup?.date,
            actualDrop: PaymentDates.parseTimestamp(times.drop)?.date,
            actualPickupIsUTC: actualPickup?.isUTC ?? false
        )
    }
}
