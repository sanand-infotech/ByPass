import Foundation
import Testing
@testable import ByPass

/// "Get directions" sends the address text, and the stored coordinate only when there is no street.
struct DirectionsTests {
    private let clinic = TripAddress(street: "1450 Market St Apt #4B", city: "San Francisco", state: "CA", zipcode: "94103")

    @Test func addressWithStreetWinsOverStoredCoordinate() {
        // A US address that an old geocoder put in India: the address must win.
        #expect(Directions.destination(address: clinic, latLon: "28.6139,77.2090") == "1450 Market St Apt #4B, San Francisco, CA, 94103")
    }

    @Test func suiteAndSpecialCharactersAreEncoded() throws {
        let address = TripAddress(street: "12 Oak & Pine Ave, Suite #200", city: "St. Louis", state: "MO", zipcode: "63101")
        let destination = try #require(Directions.destination(address: address, latLon: nil))
        let url = Directions.appleMapsURL(destination: destination)
        #expect(url.absoluteString == "https://maps.apple.com/?daddr=12%20Oak%20%26%20Pine%20Ave%2C%20Suite%20%23200%2C%20St.%20Louis%2C%20MO%2C%2063101&dirflg=d")
        // The query still parses back to the full address and the driving flag.
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        #expect(items?.first { $0.name == "daddr" }?.value == "12 Oak & Pine Ave, Suite #200, St. Louis, MO, 63101")
        #expect(items?.first { $0.name == "dirflg" }?.value == "d")
    }

    @Test func missingStreetUsesCoordinate() {
        let noStreet = TripAddress(street: nil, city: "Oakland", state: "CA", zipcode: "94607")
        #expect(Directions.destination(address: noStreet, latLon: " 37.8044 , -122.2712 ") == "37.8044,-122.2712")
        #expect(Directions.destination(address: nil, latLon: "37.8044,-122.2712") == "37.8044,-122.2712")
        #expect(Directions.destination(address: TripAddress(street: "null", city: " ", state: nil, zipcode: nil), latLon: "37.8044,-122.2712") == "37.8044,-122.2712")
        #expect(Directions.appleMapsURL(destination: "37.8044,-122.2712").absoluteString == "https://maps.apple.com/?daddr=37.8044%2C-122.2712&dirflg=d")
    }

    @Test(arguments: ["0,0", "0.0,0.0", "", "0.0", "abc,def", "-122.2712,37.8044", "95,10", nil] as [String?])
    func zeroEmptyOrInvalidCoordinatesFallBackToAddressText(latLon: String?) {
        let noStreet = TripAddress(street: "", city: "Oakland", state: "CA", zipcode: "94607")
        #expect(Directions.destination(address: noStreet, latLon: latLon) == "Oakland, CA, 94607")
        #expect(Directions.destination(address: clinic, latLon: latLon) == clinic.singleLine)
    }

    @Test func nameIsTheLastResort() {
        #expect(Directions.destination(address: nil, latLon: "0,0", fallbackName: "Kaiser Clinic") == "Kaiser Clinic")
        #expect(Directions.destination(address: nil, latLon: nil, fallbackName: " ") == nil)
        #expect(Directions.destination(address: TripAddress(street: nil, city: nil, state: nil, zipcode: nil), latLon: "0,0") == nil)
    }

    @Test func encodesUnicodeAndPlus() {
        #expect(Directions.encode("Café Ave") == "Caf%C3%A9%20Ave")
        #expect(Directions.encode("a+b") == "a%2Bb")
    }
}
