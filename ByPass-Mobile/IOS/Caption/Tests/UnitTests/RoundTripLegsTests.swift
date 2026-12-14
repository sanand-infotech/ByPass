import Foundation
import Testing
@testable import UrbanCaptain

/// Two-row round trips: leg B waits for leg A and takes its pickup from leg A's drop-off.
struct RoundTripLegsTests {
    private let home = TripAddress(street: "1 Home St", city: "Town", state: "CA", zipcode: "90001")
    private let clinic = TripAddress(street: "9 Clinic Rd", city: "Town", state: "CA", zipcode: "90002")

    private func leg(_ id: Int64, _ number: String, _ status: TripStatus, pick: TripAddress?, drop: TripAddress?) -> Trip {
        Trip(
            id: id, tripStatus: status, tripType: "round", tripNumber: number,
            pickUpAddress: pick, dropOffAddress: drop, pickupComment: nil, dropOffComment: nil,
            destinationName: nil, wheelChair: nil, orderIndex: nil,
            tripDate: nil, appointmentDate: nil, tripTimeOnly: nil, appointmentTimeOnly: nil,
            returnTripDate: nil, returnTripTimeOnly: nil, returnAppointmentTimeOnly: nil,
            uniqueTripNumber: nil, passengers: PassengerRef(id: 5, clientCode: nil, users: nil)
        )
    }

    @Test func legBWaitsForLegAThenGetsItsPickup() {
        let a = leg(1, "T100A", .pending, pick: home, drop: clinic)
        let b = leg(2, "T100B", .pending, pick: nil, drop: home)
        #expect(RoundTripLegs.waitsForOutbound(b, in: [a, b]))
        #expect(!RoundTripLegs.waitsForOutbound(a, in: [a, b]))
        #expect(RoundTripLegs.withLinkedAddresses([a, b])[1].pickUpAddress == clinic)
        var done = a
        done.tripStatus = .completed
        #expect(!RoundTripLegs.waitsForOutbound(b, in: [done, b]))
    }
}
