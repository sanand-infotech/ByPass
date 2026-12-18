import Foundation
import SwiftUI

/// Trip status values as stored in `trips.trip_status` (same strings as the Flutter app).
enum TripStatus: String, Codable, CaseIterable, Sendable {
    case pending, started, pickedUp, dropping, droppedOff, completed, cancelled
    case inProgress, driverEnRoute, driverArrived

    var title: String {
        switch self {
        case .pending: "Scheduled"
        case .started: "Started"
        case .pickedUp: "Picked up"
        case .dropping: "Dropping off"
        case .droppedOff: "Dropped off"
        case .completed: "Completed"
        case .cancelled: "Cancelled"
        case .inProgress: "In progress"
        case .driverEnRoute: "En route"
        case .driverArrived: "Arrived"
        }
    }

    var color: Color {
        switch self {
        case .completed, .droppedOff: Brand.success
        case .cancelled: Brand.danger
        case .pickedUp, .dropping, .started, .inProgress, .driverEnRoute, .driverArrived: Brand.info
        case .pending: Brand.warning
        }
    }

    /// Statuses still in progress on today's list, matching `getAllTripsForToday` in the Flutter app.
    static let activeForToday: [TripStatus] = [.pending, .started, .pickedUp, .dropping, .droppedOff]

    /// Everything shown on today's Trips tab: active trips plus finished ones, like the Flutter Journeys tab.
    static let shownForToday: [TripStatus] = activeForToday + [.completed, .cancelled]

    /// Finished for good. `droppedOff` is not final: a round trip waits there for its return leg.
    var isFinal: Bool { self == .completed || self == .cancelled }
}

struct TripAddress: Codable, Sendable, Hashable {
    let street: String?
    let city: String?
    let state: String?
    let zipcode: String?

    var singleLine: String {
        [street, city, state, zipcode]
            .compactMap { $0?.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty && $0.lowercased() != "null" }
            .joined(separator: ", ")
    }
}

struct PassengerRef: Codable, Sendable, Hashable {
    let id: Int64?
    let clientCode: String?
    let users: PassengerUser?

    enum CodingKeys: String, CodingKey {
        case id, users
        case clientCode = "client_code"
    }
}

struct PassengerUser: Codable, Sendable, Hashable {
    /// `users.id` of the passenger; trip notifications are addressed to it.
    let id: Int64?
    let name: String?
    let mobile: String?
}

/// Pickup and drop-off timestamps of one leg (`actual_time.pickup` / `actual_time.return`).
/// Values are ISO-8601 strings, as the Flutter app writes them.
struct TripLegTimes: Codable, Sendable, Hashable {
    var pickup: String?
    var drop: String?

    init(pickup: String? = nil, drop: String? = nil) {
        self.pickup = pickup
        self.drop = drop
    }

    // Always write both keys (null included), like the Flutter `toJson`.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(pickup, forKey: .pickup)
        try c.encode(drop, forKey: .drop)
    }
}

/// `trips.actual_time`: when each leg was picked up and dropped off.
struct TripActualTime: Codable, Sendable, Hashable {
    var pickup = TripLegTimes()
    var returnLeg = TripLegTimes()

    enum CodingKeys: String, CodingKey {
        case pickup
        case returnLeg = "return"
    }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        pickup = (try? c.decodeIfPresent(TripLegTimes.self, forKey: .pickup)) ?? TripLegTimes()
        returnLeg = (try? c.decodeIfPresent(TripLegTimes.self, forKey: .returnLeg)) ?? TripLegTimes()
    }
}

/// Miles of one leg (`mileage.pickup` / `mileage.return`). Numbers may arrive as numbers or strings.
struct TripLegMileage: Codable, Sendable, Hashable {
    var miles: Double = 0
    var milesCovered: Double = 0
    var customerMiles: Double = 0

    enum CodingKeys: String, CodingKey {
        case miles
        case milesCovered = "miles_covered"
        case customerMiles = "customer_miles"
    }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        miles = Self.flexibleDouble(c, .miles)
        milesCovered = Self.flexibleDouble(c, .milesCovered)
        customerMiles = Self.flexibleDouble(c, .customerMiles)
    }

    private static func flexibleDouble(_ c: KeyedDecodingContainer<CodingKeys>, _ key: CodingKeys) -> Double {
        if let value = try? c.decodeIfPresent(Double.self, forKey: key) { return value }
        if let text = try? c.decodeIfPresent(String.self, forKey: key), let value = Double(text) { return value }
        return 0
    }
}

/// `trips.mileage`: planned and measured miles per leg.
struct TripMileage: Codable, Sendable, Hashable {
    var pickup = TripLegMileage()
    var returnLeg = TripLegMileage()

    enum CodingKeys: String, CodingKey {
        case pickup
        case returnLeg = "return"
    }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        pickup = (try? c.decodeIfPresent(TripLegMileage.self, forKey: .pickup)) ?? TripLegMileage()
        returnLeg = (try? c.decodeIfPresent(TripLegMileage.self, forKey: .returnLeg)) ?? TripLegMileage()
    }
}

/// `trips.signature_timestamp`: when the passenger signed for each leg.
struct TripSignatureTimestamp: Codable, Sendable, Hashable {
    var pickup: String?
    var returnLeg: String?

    enum CodingKeys: String, CodingKey {
        case pickup
        case returnLeg = "return"
    }

    init(pickup: String? = nil, returnLeg: String? = nil) {
        self.pickup = pickup
        self.returnLeg = returnLeg
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(pickup, forKey: .pickup)
        try c.encode(returnLeg, forKey: .returnLeg)
    }
}

struct Trip: Codable, Identifiable, Sendable, Hashable {
    let id: Int64
    var tripStatus: TripStatus?
    let tripType: String?
    let tripWay: String?
    let tripNumber: String?
    var pickUpAddress: TripAddress?
    let dropOffAddress: TripAddress?
    var pickupComment: String?
    var dropOffComment: String?
    var returnPickupComment: String?
    var returnDropOffComment: String?
    let destinationName: String?
    let wheelChair: Bool?
    let orderIndex: Int?
    let tripDate: String?
    let appointmentDate: String?
    let tripTimeOnly: String?
    let appointmentTimeOnly: String?
    let returnTripDate: String?
    let returnTripTimeOnly: String?
    let returnAppointmentTimeOnly: String?
    let uniqueTripNumber: String?
    let pickupLatLong: String?
    let dropLatLong: String?
    var apptCompleted: Bool
    var actualTime: TripActualTime
    var mileage: TripMileage
    var signatureTimestamp: TripSignatureTimestamp
    let passengers: PassengerRef?
    /// `trips.driver_id`. Read by the earnings engine; number or numeric string.
    let driverId: Int64?
    /// `trips.space_type`: `amb`, `wch`, `str` or `brk`.
    let spaceType: String?
    /// How many extra passengers ride along: the length of the `extra_passengers` jsonb array
    /// (a bare number or numeric string is accepted too, as in the Flutter payment mapper).
    let extraPassengerCount: Int?
    /// `trips.return_appointment_date`: the day of a round trip's return leg.
    let returnAppointmentDate: String?

    enum CodingKeys: String, CodingKey {
        case id
        case tripStatus = "trip_status"
        case tripType = "trip_type"
        case tripWay = "trip_way"
        case tripNumber = "trip_number"
        case pickUpAddress = "pick_up_address"
        case dropOffAddress = "drop_off_address"
        case pickupComment = "pickup_comment"
        case dropOffComment = "drop_off_comment"
        case returnPickupComment = "return_pickup_comment"
        case returnDropOffComment = "return_drop_off_comment"
        case destinationName = "destination_name"
        case wheelChair = "wheel_chair"
        case orderIndex = "order_index"
        case tripDate = "trip_date"
        case appointmentDate = "appointment_date"
        case tripTimeOnly = "trip_time_only"
        case appointmentTimeOnly = "appointment_time_only"
        case returnTripDate = "return_trip_date"
        case returnTripTimeOnly = "return_trip_time_only"
        case returnAppointmentTimeOnly = "return_appointment_time_only"
        case uniqueTripNumber = "unique_trip_number"
        case pickupLatLong = "pickup_latlong"
        case dropLatLong = "drop_latlong"
        case apptCompleted = "appt_completed"
        case actualTime = "actual_time"
        case mileage
        case signatureTimestamp = "signature_timestamp"
        case passengers
        case driverId = "driver_id"
        case spaceType = "space_type"
        case extraPassengerCount = "extra_passengers"
        case returnAppointmentDate = "return_appointment_date"
    }

    init(
        id: Int64, tripStatus: TripStatus?, tripType: String?, tripWay: String? = nil, tripNumber: String? = nil,
        pickUpAddress: TripAddress?, dropOffAddress: TripAddress?,
        pickupComment: String?, dropOffComment: String?,
        returnPickupComment: String? = nil, returnDropOffComment: String? = nil,
        destinationName: String?, wheelChair: Bool?, orderIndex: Int?,
        tripDate: String?, appointmentDate: String?, tripTimeOnly: String?, appointmentTimeOnly: String?,
        returnTripDate: String?, returnTripTimeOnly: String?, returnAppointmentTimeOnly: String?,
        uniqueTripNumber: String?, pickupLatLong: String? = nil, dropLatLong: String? = nil,
        apptCompleted: Bool = false, actualTime: TripActualTime = TripActualTime(),
        mileage: TripMileage = TripMileage(), signatureTimestamp: TripSignatureTimestamp = TripSignatureTimestamp(),
        passengers: PassengerRef?,
        driverId: Int64? = nil, spaceType: String? = nil, extraPassengerCount: Int? = nil,
        returnAppointmentDate: String? = nil
    ) {
        self.id = id
        self.tripStatus = tripStatus
        self.tripType = tripType
        self.tripWay = tripWay
        self.tripNumber = tripNumber
        self.pickUpAddress = pickUpAddress
        self.dropOffAddress = dropOffAddress
        self.pickupComment = pickupComment
        self.dropOffComment = dropOffComment
        self.returnPickupComment = returnPickupComment
        self.returnDropOffComment = returnDropOffComment
        self.destinationName = destinationName
        self.wheelChair = wheelChair
        self.orderIndex = orderIndex
        self.tripDate = tripDate
        self.appointmentDate = appointmentDate
        self.tripTimeOnly = tripTimeOnly
        self.appointmentTimeOnly = appointmentTimeOnly
        self.returnTripDate = returnTripDate
        self.returnTripTimeOnly = returnTripTimeOnly
        self.returnAppointmentTimeOnly = returnAppointmentTimeOnly
        self.uniqueTripNumber = uniqueTripNumber
        self.pickupLatLong = pickupLatLong
        self.dropLatLong = dropLatLong
        self.apptCompleted = apptCompleted
        self.actualTime = actualTime
        self.mileage = mileage
        self.signatureTimestamp = signatureTimestamp
        self.passengers = passengers
        self.driverId = driverId
        self.spaceType = spaceType
        self.extraPassengerCount = extraPassengerCount
        self.returnAppointmentDate = returnAppointmentDate
    }

    /// Tolerant decoding: one unexpected value (an unknown status, a malformed JSON column)
    /// must not drop the whole trip list.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ key: CodingKeys) -> String? {
            if let value = try? c.decodeIfPresent(String.self, forKey: key) { return value }
            if let number = try? c.decodeIfPresent(Int64.self, forKey: key) { return String(number) }
            return nil
        }
        id = try c.decode(Int64.self, forKey: .id)
        tripStatus = try? c.decodeIfPresent(TripStatus.self, forKey: .tripStatus)
        tripType = text(.tripType)
        tripWay = text(.tripWay)
        tripNumber = text(.tripNumber)
        pickUpAddress = try? c.decodeIfPresent(TripAddress.self, forKey: .pickUpAddress)
        dropOffAddress = try? c.decodeIfPresent(TripAddress.self, forKey: .dropOffAddress)
        pickupComment = text(.pickupComment)
        dropOffComment = text(.dropOffComment)
        returnPickupComment = text(.returnPickupComment)
        returnDropOffComment = text(.returnDropOffComment)
        destinationName = text(.destinationName)
        wheelChair = try? c.decodeIfPresent(Bool.self, forKey: .wheelChair)
        orderIndex = try? c.decodeIfPresent(Int.self, forKey: .orderIndex)
        tripDate = text(.tripDate)
        appointmentDate = text(.appointmentDate)
        tripTimeOnly = text(.tripTimeOnly)
        appointmentTimeOnly = text(.appointmentTimeOnly)
        returnTripDate = text(.returnTripDate)
        returnTripTimeOnly = text(.returnTripTimeOnly)
        returnAppointmentTimeOnly = text(.returnAppointmentTimeOnly)
        uniqueTripNumber = text(.uniqueTripNumber)
        pickupLatLong = text(.pickupLatLong)
        dropLatLong = text(.dropLatLong)
        apptCompleted = (try? c.decodeIfPresent(Bool.self, forKey: .apptCompleted)) ?? false
        actualTime = (try? c.decodeIfPresent(TripActualTime.self, forKey: .actualTime)) ?? TripActualTime()
        mileage = (try? c.decodeIfPresent(TripMileage.self, forKey: .mileage)) ?? TripMileage()
        signatureTimestamp = (try? c.decodeIfPresent(TripSignatureTimestamp.self, forKey: .signatureTimestamp))
            ?? TripSignatureTimestamp()
        passengers = try? c.decodeIfPresent(PassengerRef.self, forKey: .passengers)
        driverId = Self.flexibleInt64(c, .driverId)
        spaceType = text(.spaceType)
        extraPassengerCount = Self.extraPassengerCount(c)
        returnAppointmentDate = text(.returnAppointmentDate)
    }

    /// A whole number sent as a number or a numeric string; a fractional number is truncated (Dart `toInt`).
    private static func flexibleInt64(_ c: KeyedDecodingContainer<CodingKeys>, _ key: CodingKeys) -> Int64? {
        if let value = try? c.decodeIfPresent(Int64.self, forKey: key) { return value }
        if let value = try? c.decodeIfPresent(Double.self, forKey: key), value.isFinite,
           abs(value) < 9.2e18 { return Int64(value) }
        if let text = try? c.decodeIfPresent(String.self, forKey: key) {
            return Int64(text.trimmingCharacters(in: .whitespaces))
        }
        return nil
    }

    /// `extra_passengers`: a jsonb array (its length), a number, or a numeric string. Anything else is 0.
    private static func extraPassengerCount(_ c: KeyedDecodingContainer<CodingKeys>) -> Int? {
        guard c.contains(.extraPassengerCount), (try? c.decodeNil(forKey: .extraPassengerCount)) == false else { return nil }
        if let list = try? c.nestedUnkeyedContainer(forKey: .extraPassengerCount) { return list.count ?? 0 }
        if let value = flexibleInt64(c, .extraPassengerCount) { return Int(clamping: value) }
        return 0
    }

    var passengerName: String {
        let name = passengers?.users?.name?.trimmingCharacters(in: .whitespaces) ?? ""
        return name.isEmpty ? "Passenger" : name
    }

    /// Pickup time for display, as the portal shows it: `trip_time_only` is the pickup and
    /// `appointment_time_only` the appointment. No pickup time means a will-call leg.
    var pickupTimeText: String { Self.clockOrWillCall(tripTimeOnly) }

    /// Outbound appointment time, when the trip has one.
    var appointmentTimeText: String? { Self.optionalClock(appointmentTimeOnly) }

    var isRoundTrip: Bool { tripType?.lowercased() == "round" }

    /// Return pickup of a round trip ("Will call" when dispatch has no time yet); nil for a one-way trip.
    var returnPickupTimeText: String? { isRoundTrip ? Self.clockOrWillCall(returnTripTimeOnly) : nil }

    /// Return appointment time of a round trip, when it has one.
    var returnAppointmentTimeText: String? { isRoundTrip ? Self.optionalClock(returnAppointmentTimeOnly) : nil }

    /// "Tue, Dec 8" when the trip is not today, so later trips on the list are clearly dated.
    var laterDayText: String? {
        guard let raw = tripDate ?? appointmentDate, raw.count >= 10 else { return nil }
        guard let date = Self.dayParser.date(from: String(raw.prefix(10))), !Calendar.current.isDateInToday(date) else { return nil }
        return date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
    }

    /// Shared: creating a DateFormatter for every row on every redraw was a visible cost in lists.
    nonisolated(unsafe) private static let dayParser: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    /// True while a round trip waits for its return leg (outbound leg dropped off and signed).
    var awaitingReturnLeg: Bool { tripStatus == .droppedOff && apptCompleted }

    /// The trip can still be run by the driver (started, continued, or its return leg begun).
    var isRunnable: Bool {
        guard let status = tripStatus else { return false }
        return !status.isFinal
    }

    static func clock(_ raw: String?) -> String {
        guard let raw, raw.count >= 5 else { return "—" }
        let parts = raw.split(separator: ":")
        guard parts.count >= 2, let hour = Int(parts[0]), let minute = Int(parts[1]) else { return "—" }
        let date = Calendar.current.date(from: DateComponents(hour: hour, minute: minute)) ?? Date()
        return date.formatted(date: .omitted, time: .shortened)
    }

    static let willCall = "Will call"

    /// True when a leg has no usable pickup time yet: dispatch sets it when the passenger calls.
    static func isWillCall(_ raw: String?) -> Bool {
        guard let parts = raw?.trimmingCharacters(in: .whitespaces).split(separator: ":", omittingEmptySubsequences: false),
              parts.count >= 2, let hour = Int(parts[0]), let minute = Int(parts[1]) else { return true }
        return !(0...23).contains(hour) || !(0...59).contains(minute)
    }

    /// Like `clock`, but "Will call" for a leg without a pickup time.
    static func clockOrWillCall(_ raw: String?) -> String {
        isWillCall(raw) ? willCall : clock(raw)
    }

    /// `clock`, or nil when the value is missing or not a time.
    static func optionalClock(_ raw: String?) -> String? {
        let text = clock(raw)
        return text == "—" ? nil : text
    }

    /// Parses the "lat,lon" text the backend stores, as `locationFromString` does in Flutter.
    static func coordinate(from latLon: String?) -> (latitude: Double, longitude: Double)? {
        guard let parts = latLon?.split(separator: ","), parts.count == 2,
              let lat = Double(parts[0].trimmingCharacters(in: .whitespaces)),
              let lon = Double(parts[1].trimmingCharacters(in: .whitespaces)),
              !(lat == 0 && lon == 0) else { return nil }
        return (lat, lon)
    }
}
