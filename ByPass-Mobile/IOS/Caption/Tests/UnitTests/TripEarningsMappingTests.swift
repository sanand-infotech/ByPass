import Foundation
import Testing
@testable import ByPass

private func decodeTrip(_ json: String) throws -> Trip {
    try JSONDecoder().decode(Trip.self, from: Data(json.utf8))
}

@Suite("Trip decoding for the earnings engine")
struct TripDecodingTests {
    @Test func decodesPaymentFields() throws {
        let trip = try decodeTrip("""
        {"id": 6, "driver_id": "7", "space_type": "wch", "extra_passengers": [{"name": "A"}, {"name": "B"}],
         "return_appointment_date": "2026-03-11", "trip_date": "2026-03-11", "trip_type": "round"}
        """)
        #expect(trip.driverId == 7)
        #expect(trip.spaceType == "wch")
        #expect(trip.extraPassengerCount == 2)
        #expect(trip.returnAppointmentDate == "2026-03-11")
    }

    @Test func extraPassengersAsNumberOrString() throws {
        #expect(try decodeTrip(#"{"id": 1, "extra_passengers": 3}"#).extraPassengerCount == 3)
        #expect(try decodeTrip(#"{"id": 1, "extra_passengers": " 2 "}"#).extraPassengerCount == 2)
        #expect(try decodeTrip(#"{"id": 1, "extra_passengers": null}"#).extraPassengerCount == nil)
        #expect(try decodeTrip(#"{"id": 1, "extra_passengers": {"x": 1}}"#).extraPassengerCount == 0)
    }

    @Test func badValuesNeverDropTheTrip() throws {
        let trip = try decodeTrip("""
        {"id": 9, "driver_id": {"oops": true}, "space_type": 5, "extra_passengers": "many",
         "return_appointment_date": false, "trip_status": "cancelled"}
        """)
        #expect(trip.id == 9)
        #expect(trip.driverId == nil)
        #expect(trip.extraPassengerCount == 0)
        #expect(trip.tripStatus == .cancelled)
    }
}

@Suite("Trip mapper")
struct TripMapperTests {
    let mapper = PaymentTripMapper()

    @Test func needsDriverAndDate() throws {
        #expect(mapper.input(from: try decodeTrip(#"{"id": 1, "trip_date": "2026-03-11"}"#), vehicleId: 3) == nil)
        #expect(mapper.input(from: try decodeTrip(#"{"id": 1, "driver_id": 7}"#), vehicleId: 3) == nil)
    }

    @Test func mapsBothLegsOfARoundTrip() throws {
        let trip = try decodeTrip("""
        {"id": 6, "driver_id": 7, "trip_date": "2026-03-11", "trip_type": "round", "trip_status": "completed",
         "appointment_time_only": "09:00:00", "return_appointment_time_only": "11:00",
         "return_appointment_date": "2026-03-11", "wheel_chair": true, "extra_passengers": [1],
         "mileage": {"pickup": {"miles": 6.8, "miles_covered": "7.3"}, "return": {"miles": 6.8, "miles_covered": 6.5}},
         "actual_time": {"pickup": {"pickup": "2026-03-11T09:10:00.000", "drop": "2026-03-11T09:40:00.000"},
                         "return": {"pickup": "2026-03-11T11:05:00", "drop": "2026-03-11T11:30:00"}}}
        """)
        let input = try #require(mapper.input(from: trip, vehicleId: 3))
        #expect(input.tripId == 6 && input.driverId == 7 && input.vehicleId == 3)
        #expect(input.isRoundTrip && input.legs.count == 2)
        #expect(input.distance(for: .milesCovered) == 13.8)
        #expect(input.distance(for: .plannedMiles) == 6.8)
        #expect(input.loadedMinutes == 55)
        #expect(input.lateMinutes == 15)
        #expect(input.isAccessible && input.hasExtraPassengers)
        #expect(!input.cancelled)
        #expect(input.outbound.scheduledPickup == local(2026, 3, 11, 9, 0))
        #expect(input.pickupMinutesOfDay == 9 * 60 + 10)
    }

    @Test func oneWayTripHasNoReturnLeg() throws {
        let trip = try decodeTrip("""
        {"id": 5, "driver_id": 7, "trip_date": "2026-03-11T00:00:00+00:00", "trip_type": "one", "trip_status": "cancelled",
         "mileage": {"pickup": {"miles_covered": 4}, "return": {"miles_covered": 9}}}
        """)
        let input = try #require(mapper.input(from: trip, vehicleId: nil))
        #expect(input.inbound == nil)
        #expect(input.distance(for: .milesCovered) == 4)
        #expect(input.cancelled)
        #expect(input.tripDate == local(2026, 3, 11))
    }

    @Test func zonedTimestampsReadTheirClockInUTCLikeDart() {
        let zoned = PaymentDates.tryParse("2026-03-11T23:30:00Z")
        #expect(zoned?.isUTC == true)
        #expect(zoned?.date == Date(timeIntervalSince1970: 1_773_271_800))
        let offset = PaymentDates.tryParse("2026-03-11T23:30:00+02:00")
        #expect(offset?.date == Date(timeIntervalSince1970: 1_773_271_800 - 7200))
        #expect(PaymentDates.tryParse("2026-03-11T23:30:00")?.isUTC == false)
        #expect(PaymentDates.tryParse("not a date") == nil)
    }
}

@Suite("Payment rows from JSON")
struct PaymentJSONTests {
    @Test func profileFromJSONToleratesStringsAndNulls() throws {
        let rows = try PaymentJSON.rows(from: Data("""
        [{"id": 4, "org_id": 1, "name": "Night shift", "scope": "Vehicle", "vehicle_id": "3", "driver_id": null,
          "base_fare": "25.00", "included_distance": 5, "per_unit_rate": "2.1", "minimum_fare": null,
          "is_active": "t", "night_start": "22:00:00", "round_mode": "UP", "round_increment": "0.5",
          "effective_from": "2026-01-01", "distance_unit": "km", "distance_source": "miles"}]
        """.utf8))
        let profile = PaymentProfile(json: rows[0])
        #expect(profile.id == 4 && profile.orgId == 1)
        #expect(profile.scope == .vehicle && profile.vehicleId == 3 && profile.driverId == nil)
        #expect(profile.baseFare == 25 && profile.includedDistance == 5 && profile.perUnitRate == 2.1)
        #expect(profile.minimumFare == 0)
        #expect(profile.isActive)
        #expect(profile.nightStartMinutes == 22 * 60 && profile.nightEndMinutes == 6 * 60)
        #expect(profile.roundMode == .up && profile.roundIncrement == 0.5)
        #expect(profile.effectiveFrom == local(2026, 1, 1))
        #expect(profile.distanceUnit == .km && profile.distanceSource == .plannedMiles)
        #expect(profile.currency == "INR" && profile.priority == 100)
    }

    @Test func runItemFromJSON() throws {
        let rows = try PaymentJSON.rows(from: Data("""
        [{"id": 1, "trip_id": 6, "driver_id": 7, "net_amount": "45.48", "paid_amount": 0, "is_paid": false, "currency": "USD"}]
        """.utf8))
        let item = ConfirmedRunItem(json: rows[0])
        #expect(item.tripId == 6 && item.netAmount == 45.48 && !item.isPaid && item.outstanding == 45.48)
        #expect(item.multiplier == 1)
    }
}
