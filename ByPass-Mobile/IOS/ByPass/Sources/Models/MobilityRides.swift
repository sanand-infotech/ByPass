import Foundation

// Pilot applications and shared (scheduled) rides, as returned by `/api/v1/mobility/pilot` and `/rides`, `/bookings`.
// Free of UI types so the rules can be unit-tested. Same rules as the Android app (data/mobility/Pilot.kt, Rides.kt);
// the portal and the database check everything again.

// MARK: - Lenient decoding

extension KeyedDecodingContainer {
    /// The value, or nil when it is missing, null or of another type (a newer server never breaks the app).
    func opt<T: Decodable>(_ type: T.Type, _ key: Key) -> T? {
        (try? decodeIfPresent(type, forKey: key)) ?? nil
    }

    /// A number sent as an integer or a decimal.
    func number(_ key: Key) -> Double? {
        opt(Double.self, key) ?? opt(Int.self, key).map(Double.init)
    }

    func int(_ key: Key) -> Int? {
        opt(Int.self, key) ?? opt(Double.self, key).map { Int($0.rounded()) }
    }

    func int64(_ key: Key) -> Int64? {
        opt(Int64.self, key) ?? opt(String.self, key).flatMap { Int64($0) }
    }

    func date(_ key: Key) -> Date? { opt(String.self, key).flatMap(MobilityDate.parse) }
}

/// A coding key from any string, for the small nested objects (`pilot { id, name }`).
struct AnyKey: CodingKey {
    let stringValue: String
    var intValue: Int? { nil }
    init(_ s: String) { stringValue = s }
    init?(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}

enum MobilityDate {
    /// ISO 8601 from the portal (`2026-12-19T04:30:00.000Z`) or Postgres (`2026-12-19 04:30:00.123456+00:00`).
    static func parse(_ raw: String) -> Date? {
        var s = raw.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: " ", with: "T")
        // Fractions longer than milliseconds trip ISO8601DateFormatter: keep three digits.
        if let dot = s.firstIndex(of: "."), let end = s[dot...].dropFirst().firstIndex(where: { !$0.isNumber }) {
            let digits = s[s.index(after: dot)..<end]
            if digits.count > 3 { s.replaceSubrange(s.index(after: dot)..<end, with: digits.prefix(3)) }
        }
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = withFraction.date(from: s) { return d }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: s)
    }

    static func iso(_ date: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: date)
    }
}

// MARK: - Pilot application

enum VehicleType: String, CaseIterable, Identifiable, Sendable, Hashable {
    case bike, auto, car

    var id: String { rawValue }

    var label: String {
        switch self {
        case .bike: "Bike"
        case .auto: "Auto"
        case .car: "Car"
        }
    }

    var maxSeats: Int {
        switch self {
        case .bike: 1
        case .auto: 3
        case .car: 7
        }
    }

    var defaultSeats: Int {
        switch self {
        case .bike: 1
        case .auto: 3
        case .car: 4
        }
    }

    var systemImage: String {
        switch self {
        case .bike: "bicycle"
        case .auto: "car.side"
        case .car: "car.fill"
        }
    }
}

enum DocumentKind: String, CaseIterable, Identifiable, Sendable {
    case drivingLicence = "driving_licence"
    case photo
    case vehicleRc = "vehicle_rc"
    case insurance

    var id: String { rawValue }

    var label: String {
        switch self {
        case .drivingLicence: "Driving licence"
        case .photo: "Your photo"
        case .vehicleRc: "Vehicle RC"
        case .insurance: "Vehicle insurance"
        }
    }

    var hint: String {
        switch self {
        case .drivingLicence: "Front of your licence, with your photo and number."
        case .photo: "A clear photo of your face, like a passport photo."
        case .vehicleRc: "The registration certificate of this vehicle."
        case .insurance: "The page that shows the policy dates and your registration number."
        }
    }

    var systemImage: String {
        switch self {
        case .drivingLicence: "person.text.rectangle"
        case .photo: "person.crop.circle"
        case .vehicleRc: "doc.text"
        case .insurance: "shield"
        }
    }
}

struct PilotVehicle: Equatable, Sendable {
    let id: Int64
    let type: VehicleType
    let make: String
    let model: String
    let colour: String
    let registration: String
    let seats: Int
}

struct PilotDocument: Equatable, Sendable {
    let id: Int64
    let kind: DocumentKind
    /// pending, approved or rejected.
    let status: String
    let reviewNote: String?
}

struct PilotApplication: Equatable, Sendable, Decodable {
    /// draft, submitted, approved or rejected.
    let verification: String
    let rejectionReason: String?
    let canEdit: Bool
    let licenceNumber: String?
    let licenceExpiry: String?
    let vehicle: PilotVehicle?
    let documents: [PilotDocument]
    let missing: [DocumentKind]

    var hasDetails: Bool { licenceNumber != nil && vehicle != nil }

    /// The latest upload of each kind (the server lists newest first).
    func document(_ kind: DocumentKind) -> PilotDocument? { documents.first { $0.kind == kind } }

    var readyToSubmit: Bool { canEdit && hasDetails && missing.isEmpty }

    init(verification: String, rejectionReason: String?, canEdit: Bool, licenceNumber: String?, licenceExpiry: String?,
         vehicle: PilotVehicle?, documents: [PilotDocument], missing: [DocumentKind]) {
        self.verification = verification
        self.rejectionReason = rejectionReason
        self.canEdit = canEdit
        self.licenceNumber = licenceNumber
        self.licenceExpiry = licenceExpiry
        self.vehicle = vehicle
        self.documents = documents
        self.missing = missing
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        verification = c.opt(String.self, AnyKey("verification")) ?? "draft"
        rejectionReason = c.opt(String.self, AnyKey("rejectionReason"))
        canEdit = c.opt(Bool.self, AnyKey("canEdit")) ?? false
        licenceNumber = c.opt(String.self, AnyKey("licenceNumber"))
        licenceExpiry = c.opt(String.self, AnyKey("licenceExpiry"))
        if let v = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("vehicle")),
           let type = v.opt(String.self, AnyKey("type")).flatMap(VehicleType.init(rawValue:)),
           let id = v.int64(AnyKey("id")) {
            vehicle = PilotVehicle(
                id: id, type: type,
                make: v.opt(String.self, AnyKey("make")) ?? "",
                model: v.opt(String.self, AnyKey("model")) ?? "",
                colour: v.opt(String.self, AnyKey("colour")) ?? "",
                registration: v.opt(String.self, AnyKey("registration")) ?? "",
                seats: v.int(AnyKey("seats")) ?? type.defaultSeats
            )
        } else {
            vehicle = nil
        }
        struct RawDoc: Decodable { let id: Int64?; let kind: String?; let status: String?; let reviewNote: String? }
        documents = (c.opt([RawDoc].self, AnyKey("documents")) ?? []).compactMap { d in
            guard let id = d.id, let kind = d.kind.flatMap(DocumentKind.init(rawValue:)) else { return nil }
            return PilotDocument(id: id, kind: kind, status: d.status ?? "pending", reviewNote: d.reviewNote)
        }
        missing = (c.opt([String].self, AnyKey("missing")) ?? []).compactMap(DocumentKind.init(rawValue:))
    }
}

/// What the licence and vehicle form sends.
struct PilotDetailsDraft: Equatable, Sendable {
    var licenceNumber: String
    var licenceExpiry: String
    var type: VehicleType
    var make: String
    var model: String
    var colour: String
    var registration: String
    var seats: Int
}

/// Same rules as the portal (`pilotOnboardingSchema`). Each returns the first problem, or nil.
enum PilotRules {
    static func normalizeLicence(_ raw: String) -> String {
        String(raw.uppercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") })
    }

    static func normalizeRegistration(_ raw: String) -> String {
        String(raw.uppercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber) })
    }

    /// `dd/mm/yyyy`, `dd-mm-yyyy` or `yyyy-mm-dd` → `yyyy-mm-dd`, or nil.
    static func parseDate(_ raw: String) -> String? {
        let t = raw.trimmingCharacters(in: .whitespaces)
        var y = 0, m = 0, d = 0
        if let match = t.wholeMatch(of: /(\d{4})-(\d{2})-(\d{2})/) {
            y = Int(match.1)!; m = Int(match.2)!; d = Int(match.3)!
        } else if let match = t.wholeMatch(of: /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/) {
            d = Int(match.1)!; m = Int(match.2)!; y = Int(match.3)!
        } else {
            return nil
        }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let parts = DateComponents(year: y, month: m, day: d)
        guard parts.isValidDate(in: calendar) else { return nil }
        return String(format: "%04d-%02d-%02d", y, m, d)
    }

    /// 2030-12-31 → 31/12/2030.
    static func displayDate(_ iso: String) -> String {
        let p = iso.split(separator: "-")
        return p.count == 3 ? "\(p[2])/\(p[1])/\(p[0])" : iso
    }

    /// `today` is `yyyy-mm-dd` in India time.
    static func problem(_ d: PilotDetailsDraft, today: String) -> String? {
        let expiry = parseDate(d.licenceExpiry)
        if normalizeLicence(d.licenceNumber).wholeMatch(of: /[A-Z0-9-]{8,20}/) == nil {
            return "Enter the licence number as printed on your licence."
        }
        guard let expiry else { return "Enter the licence expiry date, like 31/12/2030." }
        if expiry <= today { return "Your driving licence has expired." }
        if d.make.trimmingCharacters(in: .whitespaces).isEmpty { return "Enter the vehicle make, like Bajaj." }
        if d.model.trimmingCharacters(in: .whitespaces).isEmpty { return "Enter the vehicle model." }
        if d.colour.trimmingCharacters(in: .whitespaces).isEmpty { return "Enter the vehicle colour." }
        if normalizeRegistration(d.registration).wholeMatch(of: /[A-Z0-9]{6,12}/) == nil {
            return "Enter the registration number, like GJ01AB1234."
        }
        if d.seats < 1 || d.seats > d.type.maxSeats {
            return "A \(d.type.label.lowercased()) can take up to \(d.type.maxSeats) \(d.type.maxSeats == 1 ? "passenger" : "passengers")."
        }
        return nil
    }
}

// MARK: - Shared rides

/// A place picked from search or the map.
struct Place: Equatable, Hashable, Sendable, Decodable {
    let name: String
    let address: String?
    let lat: Double
    let lng: Double

    init(name: String, address: String?, lat: Double, lng: Double) {
        self.name = name
        self.address = address
        self.lat = lat
        self.lng = lng
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        guard let lat = c.number(AnyKey("lat")), let lng = c.number(AnyKey("lng")),
              let name = c.opt(String.self, AnyKey("name")) ?? c.opt(String.self, AnyKey("address")) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Not a place"))
        }
        self.name = name
        self.address = c.opt(String.self, AnyKey("address"))
        self.lat = lat
        self.lng = lng
    }
}

struct RideVehicle: Equatable, Hashable, Sendable {
    let type: String
    let make: String
    let model: String
    let colour: String
    let registration: String

    var description: String { [colour, make, model].filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.joined(separator: " ") }

    static func from(_ c: KeyedDecodingContainer<AnyKey>, _ key: String) -> RideVehicle? {
        guard let v = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey(key)) else { return nil }
        return RideVehicle(
            type: v.opt(String.self, AnyKey("type")) ?? "",
            make: v.opt(String.self, AnyKey("make")) ?? "",
            model: v.opt(String.self, AnyKey("model")) ?? "",
            colour: v.opt(String.self, AnyKey("colour")) ?? "",
            registration: v.opt(String.self, AnyKey("registration")) ?? ""
        )
    }
}

/// `{ id, name }` of a pilot or passenger.
private func person(_ c: KeyedDecodingContainer<AnyKey>, _ key: String) -> (id: String?, name: String?) {
    guard let p = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey(key)) else { return (nil, nil) }
    return (p.opt(String.self, AnyKey("id")), p.opt(String.self, AnyKey("name")))
}

/// `{ name, lat, lng }` where the coordinates may be missing.
func loosePlace(_ c: KeyedDecodingContainer<AnyKey>, _ key: String) -> (name: String, lat: Double?, lng: Double?) {
    guard let p = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey(key)) else { return ("", nil, nil) }
    return (p.opt(String.self, AnyKey("name")) ?? "", p.number(AnyKey("lat")), p.number(AnyKey("lng")))
}

struct RideBooking: Equatable, Hashable, Sendable, Decodable, Identifiable {
    let id: Int64
    let rideId: Int64
    let seats: Int
    let farePaise: Int
    /// cash or upi_qr.
    let paymentMethod: String
    /// confirmed, picked_up, completed, cancelled or no_show.
    let status: String
    let cancelledBy: String?
    let cancelReason: String?
    let passengerName: String?

    var isActive: Bool { status == "confirmed" || status == "picked_up" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        id = c.int64(AnyKey("id")) ?? 0
        rideId = c.int64(AnyKey("rideId")) ?? 0
        seats = c.int(AnyKey("seats")) ?? 1
        farePaise = c.int(AnyKey("farePaise")) ?? 0
        paymentMethod = c.opt(String.self, AnyKey("paymentMethod")) ?? "cash"
        status = c.opt(String.self, AnyKey("status")) ?? "confirmed"
        cancelledBy = c.opt(String.self, AnyKey("cancelledBy"))
        cancelReason = c.opt(String.self, AnyKey("cancelReason"))
        passengerName = person(c, "passenger").name
    }
}

struct Ride: Equatable, Hashable, Sendable, Decodable, Identifiable {
    let id: Int64
    /// open, started, completed or cancelled.
    let status: String
    let from: Place
    let to: Place
    let departAt: Date
    let etaAt: Date
    let routeKm: Double
    let routeMin: Int
    let seatsTotal: Int
    let seatsBooked: Int
    let seatsLeft: Int
    let pricePerSeatPaise: Int
    let notes: String?
    let cancelReason: String?
    let startedAt: Date?
    let pilotId: String?
    let pilotName: String?
    let vehicle: RideVehicle?
    let isMine: Bool
    let myBooking: RideBooking?
    /// Every booking, for the pilot only.
    let bookings: [RideBooking]

    var isLive: Bool { status == "open" || status == "started" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        func place(_ key: String) -> Place {
            let p = loosePlace(c, key)
            return Place(name: p.name, address: nil, lat: p.lat ?? 0, lng: p.lng ?? 0)
        }
        id = c.int64(AnyKey("id")) ?? 0
        status = c.opt(String.self, AnyKey("status")) ?? "open"
        from = place("from")
        to = place("to")
        departAt = c.date(AnyKey("departAt")) ?? Date(timeIntervalSince1970: 0)
        etaAt = c.date(AnyKey("etaAt")) ?? Date(timeIntervalSince1970: 0)
        routeKm = c.number(AnyKey("routeKm")) ?? 0
        routeMin = c.int(AnyKey("routeMin")) ?? 0
        seatsTotal = c.int(AnyKey("seatsTotal")) ?? 0
        seatsBooked = c.int(AnyKey("seatsBooked")) ?? 0
        seatsLeft = c.int(AnyKey("seatsLeft")) ?? 0
        pricePerSeatPaise = c.int(AnyKey("pricePerSeatPaise")) ?? 0
        notes = c.opt(String.self, AnyKey("notes"))
        cancelReason = c.opt(String.self, AnyKey("cancelReason"))
        startedAt = c.date(AnyKey("startedAt"))
        let pilot = person(c, "pilot")
        pilotId = pilot.id
        pilotName = pilot.name
        vehicle = RideVehicle.from(c, "vehicle")
        isMine = c.opt(Bool.self, AnyKey("isMine")) ?? false
        myBooking = c.opt(RideBooking.self, AnyKey("myBooking"))
        bookings = c.opt([RideBooking].self, AnyKey("bookings")) ?? []
    }
}

/// Route and price limits for a ride the pilot is about to offer.
struct RideQuote: Equatable, Sendable, Decodable {
    let quoteId: String
    let routeKm: Double
    let routeMin: Int
    let etaAt: Date?
    let capPaise: Int
    let suggestedPaise: Int
    let maxSeats: Int

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        quoteId = c.opt(String.self, AnyKey("quoteId")) ?? ""
        routeKm = c.number(AnyKey("routeKm")) ?? 0
        routeMin = c.int(AnyKey("routeMin")) ?? 0
        etaAt = c.date(AnyKey("etaAt"))
        capPaise = c.int(AnyKey("capPaise")) ?? 0
        suggestedPaise = c.int(AnyKey("suggestedPaise")) ?? 0
        maxSeats = c.int(AnyKey("maxSeats")) ?? 1
    }
}

/// The pilot's live position, read by a passenger whose trip is under way.
struct PilotPosition: Equatable, Hashable, Sendable {
    let lat: Double
    let lng: Double
    let heading: Int?
    let updatedAt: Date?
}

enum RideRules {
    static let india = TimeZone(identifier: "Asia/Kolkata")!
    static let minLeadMinutes = 15
    static let maxAheadDays = 30
    static let minPricePaise = 1000
    /// The pilot can start from this long before departure.
    static let startEarlyMinutes = 30
    /// A booked passenger can be marked as a no-show this long after the start.
    static let noShowAfterMinutes = 10

    static var indiaCalendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = india
        return c
    }

    /// 4000 → "₹40", 4050 → "₹40.50", 123456700 → "₹12,34,567".
    static func money(_ paise: Int) -> String {
        let rupees = paise / 100
        let rest = abs(paise % 100)
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_IN")
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        let whole = f.string(from: NSNumber(value: rupees)) ?? "\(rupees)"
        return rest == 0 ? "₹\(whole)" : "₹\(whole).\(String(format: "%02d", rest))"
    }

    /// "40" or "40.5" → paise; nil when it isn't a price.
    static func parseRupees(_ text: String) -> Int? {
        var t = text.trimmingCharacters(in: .whitespaces)
        if t.hasPrefix("₹") { t = String(t.dropFirst()).trimmingCharacters(in: .whitespaces) }
        guard let m = t.wholeMatch(of: /(\d{1,5})(?:\.(\d{1,2}))?/) else { return nil }
        let paise = String((m.2.map(String.init) ?? "").padding(toLength: 2, withPad: "0", startingAt: 0))
        return Int(m.1)! * 100 + Int(paise)!
    }

    static func priceProblem(_ paise: Int?, capPaise: Int) -> String? {
        guard let paise else { return "Enter a price per seat." }
        if paise < minPricePaise { return "The lowest price is \(money(minPricePaise)) a seat." }
        if paise > capPaise { return "The highest price for this route is \(money(capPaise)) a seat." }
        return nil
    }

    /// Departure in India time from a day (any time on it) and a time of day.
    static func departAt(day: Date, hour: Int, minute: Int) -> Date {
        let cal = indiaCalendar
        var parts = cal.dateComponents([.year, .month, .day], from: day)
        parts.hour = hour
        parts.minute = minute
        return cal.date(from: parts) ?? day
    }

    static func departProblem(_ at: Date, now: Date = .now) -> String? {
        if at < now.addingTimeInterval(Double(minLeadMinutes) * 60) { return "Choose a time at least \(minLeadMinutes) minutes from now." }
        if at > now.addingTimeInterval(Double(maxAheadDays) * 86_400) { return "Rides can be offered up to \(maxAheadDays) days ahead." }
        return nil
    }

    static func canStart(_ ride: Ride, now: Date = .now) -> Bool {
        ride.status == "open" && now >= ride.departAt.addingTimeInterval(-Double(startEarlyMinutes) * 60)
            && ride.bookings.contains { $0.status == "confirmed" }
    }

    static func canNoShow(_ ride: Ride, now: Date = .now) -> Bool {
        guard ride.status == "started", let started = ride.startedAt else { return false }
        return now >= started.addingTimeInterval(Double(noShowAfterMinutes) * 60)
    }

    /// The passenger may cancel until departure, while the ride is still open.
    static func passengerCanCancel(_ ride: Ride, now: Date = .now) -> Bool {
        ride.status == "open" && ride.myBooking?.status == "confirmed" && now < ride.departAt
    }

    /// The passenger sees the pilot on the map once the ride has started and they're booked on it.
    static func canTrack(_ ride: Ride) -> Bool { ride.status == "started" && ride.myBooking?.isActive == true }

    static func rideStatusLabel(_ status: String) -> String {
        switch status {
        case "open": "Scheduled"
        case "started": "On the way"
        case "completed": "Completed"
        case "cancelled": "Cancelled"
        default: status
        }
    }

    static func bookingStatusLabel(_ status: String) -> String {
        switch status {
        case "confirmed": "Booked"
        case "picked_up": "On board"
        case "completed": "Dropped"
        case "cancelled": "Cancelled"
        case "no_show": "No-show"
        default: status
        }
    }

    static func paymentLabel(_ method: String) -> String { method == "upi_qr" ? "UPI" : "Cash" }

    private static func format(_ date: Date, _ pattern: String) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = india
        f.dateFormat = pattern
        f.amSymbol = "AM"
        f.pmSymbol = "PM"
        return f.string(from: date)
    }

    /// "Today", "Tomorrow" or "Fri 19 Dec", in India time.
    static func dayLabel(_ date: Date, now: Date = .now) -> String {
        let cal = indiaCalendar
        if cal.isDate(date, inSameDayAs: now) { return "Today" }
        if let tomorrow = cal.date(byAdding: .day, value: 1, to: now), cal.isDate(date, inSameDayAs: tomorrow) { return "Tomorrow" }
        return format(date, "EEE d MMM")
    }

    /// "Today, 9:30 AM", "Tomorrow, 6:00 PM" or "Fri 19 Dec, 9:30 AM", in India time.
    static func whenLabel(_ at: Date, now: Date = .now) -> String { "\(dayLabel(at, now: now)), \(timeLabel(at))" }

    static func timeLabel(_ at: Date) -> String { format(at, "h:mm a") }

    /// "19 Dec 2026, 9:30 AM" for receipts.
    static func fullLabel(_ at: Date?) -> String { at.map { format($0, "d MMM yyyy, h:mm a") } ?? "—" }

    static func seatsLabel(_ n: Int) -> String { n == 1 ? "1 seat" : "\(n) seats" }

    static func durationLabel(_ minutes: Int) -> String {
        if minutes < 60 { return "\(minutes) min" }
        return minutes % 60 == 0 ? "\(minutes / 60) h" : "\(minutes / 60) h \(minutes % 60) min"
    }

    /// `yyyy-mm-dd` of a day in India time (search and licence expiry).
    static func isoDay(_ date: Date) -> String {
        let p = indiaCalendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year ?? 0, p.month ?? 0, p.day ?? 0)
    }
}
