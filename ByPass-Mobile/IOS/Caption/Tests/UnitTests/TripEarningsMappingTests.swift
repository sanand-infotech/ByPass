import Foundation
import Testing
@testable import UrbanCaptain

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

@Suite("Earnings period filters")
struct EarningsPeriodTests {
    @Test func datePeriodsIncludeTheirCalendarBoundaries() {
        let calendar = Calendar(identifier: .gregorian)
        let now = local(2026, 3, 11)
        let inMonth = sampleTrip(id: 1, miles: 1)
        let earlierMonth = sampleTrip(id: 2, miles: 1, tripDate: "2026-02-28")
        let inWeek = sampleTrip(id: 3, miles: 1, tripDate: "2026-03-10")
        let earlierWeek = sampleTrip(id: 4, miles: 1, tripDate: "2026-03-01")

        #expect(EarningsPeriod.monthly.includes(inMonth, selectedTripId: nil, relativeTo: now, calendar: calendar))
        #expect(!EarningsPeriod.monthly.includes(earlierMonth, selectedTripId: nil, relativeTo: now, calendar: calendar))
        #expect(EarningsPeriod.weekly.includes(inWeek, selectedTripId: nil, relativeTo: now, calendar: calendar))
        #expect(!EarningsPeriod.weekly.includes(earlierWeek, selectedTripId: nil, relativeTo: now, calendar: calendar))
    }

    @Test func individualTripFilterOnlyIncludesSelectedTrip() {
        let first = sampleTrip(id: 1, miles: 1)
        let second = sampleTrip(id: 2, miles: 1)
        #expect(EarningsPeriod.individualTrip.includes(first, selectedTripId: 1))
        #expect(!EarningsPeriod.individualTrip.includes(second, selectedTripId: 1))
        #expect(!EarningsPeriod.individualTrip.includes(first, selectedTripId: nil))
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
        #expect(profile.currency == "USD" && profile.priority == 100)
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

// MARK: - View model

private actor Counter {
    var profiles = 0
    var runs = 0
    func hitProfiles() { profiles += 1 }
    func hitRuns() { runs += 1 }
}

private struct ScriptedBackend: TripEarningsBackend {
    var driverId: Int64 = 7
    var vehicleId: Int64? = 3
    var profiles: @Sendable () async throws -> [PaymentProfile]
    var runs: @Sendable () async throws -> [ConfirmedRunItem]
    func fetchProfiles() async throws -> [PaymentProfile] { try await profiles() }
    func fetchRunItems() async throws -> [ConfirmedRunItem] { try await runs() }
}

private struct Boom: Error {}

private func sampleTrip(
    id: Int64,
    miles: Double,
    status: TripStatus = .completed,
    tripDate: String = "2026-03-11"
) -> Trip {
    var mileage = TripMileage()
    mileage.pickup.milesCovered = miles
    return Trip(
        id: id, tripStatus: status, tripType: "one", pickUpAddress: nil, dropOffAddress: nil,
        pickupComment: nil, dropOffComment: nil, destinationName: nil, wheelChair: false, orderIndex: nil,
        tripDate: tripDate, appointmentDate: nil, tripTimeOnly: nil, appointmentTimeOnly: "10:00:00",
        returnTripDate: nil, returnTripTimeOnly: nil, returnAppointmentTimeOnly: nil, uniqueTripNumber: nil,
        mileage: mileage, passengers: nil, driverId: 7
    )
}

@MainActor
@Suite("TripEarningsViewModel")
struct TripEarningsViewModelTests {
    let rate = PaymentProfile(id: 1, orgId: 1, name: "Standard", baseFare: 25, includedDistance: 5, perUnitRate: 2.10)

    @Test func beforeSyncThereAreNoProfiles() {
        let model = TripEarningsViewModel(backend: ScriptedBackend(profiles: { [] }, runs: { [] }))
        let earnings = model.earnings(for: sampleTrip(id: 1, miles: 10))
        #expect(!earnings.hasProfiles)
        #expect(earnings.isSkipped)
    }

    @Test func estimateThenConfirmed() async {
        let rate = self.rate
        let model = TripEarningsViewModel(backend: ScriptedBackend(
            profiles: { [rate] },
            runs: { [ConfirmedRunItem(tripId: 2, netAmount: 50, isPaid: true)] }
        ))
        await model.sync()
        let estimate = model.earnings(for: sampleTrip(id: 1, miles: 15))
        #expect(estimate.hasProfiles && !estimate.isConfirmed)
        #expect(estimate.headlineAmount == 46)  // 25 + 10 x 2.10
        let confirmed = model.earnings(for: sampleTrip(id: 2, miles: 15))
        #expect(confirmed.headlineAmount == 50 && confirmed.paymentStatus == "Paid")
        let cancelled = model.earnings(for: sampleTrip(id: 3, miles: 15, status: .cancelled))
        #expect(cancelled.isSkipped && cancelled.skipReason == "Cancelled trip is not payable under this profile")
    }

    @Test func emptyOrFailedSyncKeepsTheCache() async {
        let rate = self.rate
        let state = Counter()
        let model = TripEarningsViewModel(backend: ScriptedBackend(
            profiles: {
                await state.hitProfiles()
                switch await state.profiles {
                case 1: return [rate]
                case 2: return []
                default: throw Boom()
                }
            },
            runs: { [ConfirmedRunItem(tripId: 2, netAmount: 50)] }
        ))
        await model.sync()
        #expect(model.hasProfiles)
        await model.sync()  // Empty profiles: cache kept.
        #expect(model.hasProfiles)
        #expect(model.earnings(for: sampleTrip(id: 1, miles: 15)).headlineAmount == 46)
        await model.sync()  // Failure: cache kept, error reported.
        #expect(model.hasProfiles)
        #expect(model.lastError == "Could not refresh your earnings.")
        #expect(model.confirmed(forTripId: 2)?.netAmount == 50)
    }

    @Test func overlappingSyncsShareOneRequest() async {
        let rate = self.rate
        let state = Counter()
        let model = TripEarningsViewModel(backend: ScriptedBackend(
            profiles: {
                await state.hitProfiles()
                try await Task.sleep(nanoseconds: 200_000_000)
                return [rate]
            },
            runs: { await state.hitRuns(); return [] }
        ))
        async let first: Void = model.sync()
        async let second: Void = model.sync()
        _ = await (first, second)
        #expect(await state.profiles == 1)
        #expect(await state.runs == 1)
        #expect(model.hasProfiles && !model.isSyncing)
    }

    @Test func mockDataShowsEstimateConfirmedAndNotPayable() async throws {
        let model = TripEarningsViewModel(backend: MockTripEarningsBackend())
        await model.sync()
        let trips = try await MockData.trips()
        func earnings(_ id: Int64) throws -> TripEarnings {
            model.earnings(for: try #require(trips.first { $0.id == id }))
        }
        let five = try earnings(5)
        #expect(!five.isConfirmed && five.headlineAmount == 25 && five.paymentStatus == "Not finalised yet")
        let six = try earnings(6)
        #expect(six.calculation.netAmount == 43.48)
        #expect(six.isConfirmed && six.headlineAmount == 45.48 && six.paymentStatus == "Pending")
        let eight = try earnings(8)
        #expect(eight.isSkipped && !eight.isBillable)
        #expect(try earnings(1).headlineAmount == 30)  // Wheelchair: $25 base + $5 surcharge.
    }
}
