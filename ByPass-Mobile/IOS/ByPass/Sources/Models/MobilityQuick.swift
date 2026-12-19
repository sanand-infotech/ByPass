import Foundation

// Quick rides and parcels (`/estimate`, `/requests`, `/pilot/offers`), payments and trip chat. Free of UI types so
// the rules can be unit-tested. Same rules as the Android app (data/mobility/Quick.kt, Payments.kt, Chat.kt); the
// database checks every step again under row locks.

// MARK: - Quick rides

/// One vehicle choice on the price screen.
struct QuickOption: Equatable, Sendable {
    let vehicleType: VehicleType
    let farePaise: Int
    let pilotsNearby: Int
    let etaPickupMin: Int

    var available: Bool { pilotsNearby > 0 }
}

struct QuickEstimate: Equatable, Sendable, Decodable {
    let quoteId: String
    let expiresAt: Date?
    let routeKm: Double
    let routeMin: Int
    let options: [QuickOption]

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        quoteId = c.opt(String.self, AnyKey("quoteId")) ?? ""
        expiresAt = c.date(AnyKey("expiresAt"))
        routeKm = c.number(AnyKey("routeKm")) ?? 0
        routeMin = c.int(AnyKey("routeMin")) ?? 0
        struct Raw: Decodable { let vehicleType: String?; let farePaise: Int?; let pilotsNearby: Int?; let etaPickupMin: Int? }
        options = (c.opt([Raw].self, AnyKey("options")) ?? []).compactMap { o in
            guard let type = o.vehicleType.flatMap(VehicleType.init(rawValue:)), let fare = o.farePaise else { return nil }
            return QuickOption(vehicleType: type, farePaise: fare, pilotsNearby: o.pilotsNearby ?? 0, etaPickupMin: o.etaPickupMin ?? 0)
        }
    }
}

struct QuickPoint: Equatable, Hashable, Sendable {
    let name: String
    let lat: Double?
    let lng: Double?
}

enum ParcelSize: String, CaseIterable, Identifiable, Sendable, Hashable {
    case small, medium, large

    var id: String { rawValue }

    var label: String {
        switch self {
        case .small: "Small"
        case .medium: "Medium"
        case .large: "Large"
        }
    }

    var hint: String {
        switch self {
        case .small: "Documents, keys, a phone"
        case .medium: "A shoebox or a small bag"
        case .large: "A big box or a suitcase"
        }
    }
}

struct ParcelInfo: Equatable, Hashable, Sendable {
    let receiverName: String
    /// The sender and the pilot see it; the tracking page doesn't.
    let receiverPhone: String?
    let size: ParcelSize
    let weightKg: Double?
    let contents: String
    let notes: String?
    let pickupPhoto: Bool
    let deliveryPhoto: Bool
}

/// Who gets the parcel, as the sender types it.
struct ParcelReceiver: Equatable, Sendable {
    let name: String
    let phone: String
    let contents: String
    let notes: String?
}

struct QuickPayment: Equatable, Hashable, Sendable {
    let id: Int64
    let amountPaise: Int
    let method: String
    let status: String
    let collectedAt: Date?

    var paid: Bool { status == "collected" }
}

struct QuickRequest: Equatable, Hashable, Sendable, Decodable, Identifiable {
    let id: Int64
    /// ride or parcel.
    let kind: String
    /// searching, accepted, arrived_pickup, in_progress, arrived_drop, completed, cancelled or expired.
    let status: String
    let pickup: QuickPoint
    let drop: QuickPoint
    let vehicleType: VehicleType?
    let estKm: Double
    let estMin: Int
    let farePaise: Int
    let waitPaise: Int
    let totalPaise: Int
    /// cash or upi_qr.
    let paymentMethod: String
    let createdAt: Date?
    let acceptedAt: Date?
    let completedAt: Date?
    let cancelledBy: String?
    let cancelReason: String?
    let isRequester: Bool
    let isPilot: Bool
    let pilotId: String?
    let pilotName: String?
    let passengerName: String?
    let vehicle: RideVehicle?
    let pilotPosition: PilotPosition?
    /// Parcels only: what is sent and to whom.
    let parcel: ParcelInfo?
    /// Once completed: what is due or paid.
    let payment: QuickPayment?

    var isParcel: Bool { kind == "parcel" }
    var isOpen: Bool { QuickRules.open.contains(status) }
    var isOnTrip: Bool { QuickRules.active.contains(status) }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        func point(_ key: String) -> QuickPoint {
            let p = loosePlace(c, key)
            return QuickPoint(name: p.name, lat: p.lat, lng: p.lng)
        }
        func name(_ key: String) -> (String?, String?) {
            guard let p = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey(key)) else { return (nil, nil) }
            return (p.opt(String.self, AnyKey("id")), p.opt(String.self, AnyKey("name")))
        }
        id = c.int64(AnyKey("id")) ?? 0
        kind = c.opt(String.self, AnyKey("kind")) ?? "ride"
        status = c.opt(String.self, AnyKey("status")) ?? "searching"
        pickup = point("pickup")
        drop = point("drop")
        vehicleType = c.opt(String.self, AnyKey("vehicleType")).flatMap(VehicleType.init(rawValue:))
        estKm = c.number(AnyKey("estKm")) ?? 0
        estMin = c.int(AnyKey("estMin")) ?? 0
        farePaise = c.int(AnyKey("farePaise")) ?? 0
        waitPaise = c.int(AnyKey("waitPaise")) ?? 0
        totalPaise = c.int(AnyKey("totalPaise")) ?? c.int(AnyKey("farePaise")) ?? 0
        paymentMethod = c.opt(String.self, AnyKey("paymentMethod")) ?? "cash"
        createdAt = c.date(AnyKey("createdAt"))
        acceptedAt = c.date(AnyKey("acceptedAt"))
        completedAt = c.date(AnyKey("completedAt"))
        cancelledBy = c.opt(String.self, AnyKey("cancelledBy"))
        cancelReason = c.opt(String.self, AnyKey("cancelReason"))
        isRequester = c.opt(Bool.self, AnyKey("isRequester")) ?? false
        isPilot = c.opt(Bool.self, AnyKey("isPilot")) ?? false
        (pilotId, pilotName) = name("pilot")
        passengerName = name("passenger").1
        vehicle = RideVehicle.from(c, "vehicle")
        if let p = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("pilotPosition")),
           let lat = p.number(AnyKey("lat")), let lng = p.number(AnyKey("lng")) {
            pilotPosition = PilotPosition(lat: lat, lng: lng, heading: p.int(AnyKey("heading")), updatedAt: p.date(AnyKey("updatedAt")))
        } else {
            pilotPosition = nil
        }
        if let p = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("parcel")) {
            parcel = ParcelInfo(
                receiverName: p.opt(String.self, AnyKey("receiverName")) ?? "",
                receiverPhone: p.opt(String.self, AnyKey("receiverPhone")),
                size: p.opt(String.self, AnyKey("size")).flatMap(ParcelSize.init(rawValue:)) ?? .small,
                weightKg: p.number(AnyKey("weightKg")),
                contents: p.opt(String.self, AnyKey("contents")) ?? "",
                notes: p.opt(String.self, AnyKey("notes")),
                pickupPhoto: p.opt(Bool.self, AnyKey("pickupPhoto")) ?? false,
                deliveryPhoto: p.opt(Bool.self, AnyKey("deliveryPhoto")) ?? false
            )
        } else {
            parcel = nil
        }
        if let p = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("payment")), let pid = p.int64(AnyKey("id")) {
            payment = QuickPayment(
                id: pid,
                amountPaise: p.int(AnyKey("amountPaise")) ?? 0,
                method: p.opt(String.self, AnyKey("method")) ?? "cash",
                status: p.opt(String.self, AnyKey("status")) ?? "due",
                collectedAt: p.date(AnyKey("collectedAt"))
            )
        } else {
            payment = nil
        }
    }
}

/// A request offered to this pilot: what they need to decide, no passenger name until they accept.
struct QuickOffer: Equatable, Hashable, Sendable, Decodable, Identifiable {
    let requestId: Int64
    let kind: String
    let vehicleType: VehicleType?
    let pickup: QuickPoint
    let dropName: String
    let distanceM: Int
    let estKm: Double
    let estMin: Int
    let farePaise: Int
    let paymentMethod: String
    let expiresAt: Date?

    var id: Int64 { requestId }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        guard let id = c.int64(AnyKey("requestId")) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No requestId"))
        }
        requestId = id
        kind = c.opt(String.self, AnyKey("kind")) ?? "ride"
        vehicleType = c.opt(String.self, AnyKey("vehicleType")).flatMap(VehicleType.init(rawValue:))
        let p = loosePlace(c, "pickup")
        pickup = QuickPoint(name: p.name, lat: p.lat, lng: p.lng)
        dropName = c.opt(String.self, AnyKey("dropName")) ?? ""
        distanceM = c.int(AnyKey("distanceM")) ?? 0
        estKm = c.number(AnyKey("estKm")) ?? 0
        estMin = c.int(AnyKey("estMin")) ?? 0
        farePaise = c.int(AnyKey("farePaise")) ?? 0
        paymentMethod = c.opt(String.self, AnyKey("paymentMethod")) ?? "cash"
        expiresAt = c.date(AnyKey("expiresAt"))
    }
}

/// The pilot's availability as the server sees it.
struct Availability: Equatable, Sendable, Decodable {
    let state: String
    let quickRide: Bool
    let parcels: Bool

    var online: Bool { state != "offline" }

    init(state: String, quickRide: Bool, parcels: Bool) {
        self.state = state
        self.quickRide = quickRide
        self.parcels = parcels
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        state = c.opt(String.self, AnyKey("state")) ?? "offline"
        quickRide = c.opt(Bool.self, AnyKey("quickRide")) ?? false
        parcels = c.opt(Bool.self, AnyKey("parcels")) ?? false
    }
}

enum QuickRules {
    /// Still waiting for a pilot, or on the way.
    static let open: Set<String> = ["searching", "accepted", "arrived_pickup", "in_progress", "arrived_drop"]
    /// A pilot is assigned and the trip isn't over.
    static let active: Set<String> = ["accepted", "arrived_pickup", "in_progress", "arrived_drop"]

    /// The pickup and the drop must be at least this far apart (same rule as the portal).
    static let minTripM = 300.0

    static func tripProblem(pickup: Place?, drop: Place?) -> String? {
        guard let pickup else { return "Choose where to be picked up." }
        guard let drop else { return "Choose where you're going." }
        if distanceM(pickup.lat, pickup.lng, drop.lat, drop.lng) < minTripM { return "The pickup and the drop are too close." }
        return nil
    }

    static func passengerStatus(_ r: QuickRequest) -> String {
        switch r.status {
        case "searching": "Finding a pilot"
        case "accepted": "Pilot on the way"
        case "arrived_pickup": "Pilot has arrived"
        case "in_progress", "arrived_drop": "On the way"
        case "completed": "Trip complete"
        case "cancelled": r.cancelledBy == "passenger" ? "You cancelled" : "Cancelled"
        case "expired": "No pilot found"
        default: r.status
        }
    }

    static func pilotStatus(_ r: QuickRequest) -> String {
        switch r.status {
        case "accepted": "Go to pickup"
        case "arrived_pickup": "At pickup"
        case "in_progress", "arrived_drop": "On trip"
        case "completed": "Completed"
        case "cancelled": "Cancelled"
        default: r.status
        }
    }

    /// The passenger can cancel until they are on board.
    static func passengerCanCancel(_ r: QuickRequest) -> Bool { ["searching", "accepted", "arrived_pickup"].contains(r.status) }

    /// The pilot can cancel (with a reason) until the trip starts.
    static func pilotCanCancel(_ r: QuickRequest) -> Bool { ["accepted", "arrived_pickup"].contains(r.status) }

    /// Whole seconds left on an offer, never below 0.
    static func secondsLeft(_ expiresAt: Date?, now: Date = .now) -> Int {
        guard let expiresAt else { return 0 }
        return max(0, Int(expiresAt.timeIntervalSince(now).rounded(.down)))
    }

    /// "850 m" or "2.4 km".
    static func distanceLabel(_ m: Int) -> String { m < 1000 ? "\(m) m" : String(format: "%.1f km", Double(m) / 1000) }

    static func kmLabel(_ km: Double) -> String { String(format: km < 10 ? "%.1f km" : "%.0f km", km) }

    /// Pilots move at roughly city speed to the pickup: "about 4 min".
    static func etaLabel(_ minutes: Int) -> String { minutes <= 1 ? "about 1 min" : "about \(minutes) min" }

    static func distanceM(_ lat1: Double, _ lng1: Double, _ lat2: Double, _ lng2: Double) -> Double {
        let r = 6_371_000.0
        let dLat = (lat2 - lat1) * .pi / 180
        let dLng = (lng2 - lng1) * .pi / 180
        let a = sin(dLat / 2) * sin(dLat / 2) + cos(lat1 * .pi / 180) * cos(lat2 * .pi / 180) * sin(dLng / 2) * sin(dLng / 2)
        return 2 * r * asin(sqrt(a))
    }
}

/// Parcel rules shared with the portal (`quick.ts`): checked here so the sender sees the problem at once.
enum ParcelRules {
    static let maxWeightKg = 50.0

    /// Weight in kg from what was typed ("2", "1.5", "1,5"), or nil if it isn't a sensible weight.
    static func weight(_ text: String) -> Double? {
        guard let kg = Double(text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")),
              kg > 0, kg <= maxWeightKg else { return nil }
        return kg
    }

    /// "3 kg", "1.5 kg".
    static func kgLabel(_ kg: Double) -> String {
        kg.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(kg)) kg" : String(format: "%.1f kg", kg)
    }

    static func receiverProblem(name: String, phone: String, contents: String) -> String? {
        let c = contents.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.trimmingCharacters(in: .whitespaces).isEmpty { return "Add the receiver's name." }
        if IndianMobile.normalize(phone) == nil { return "Add the receiver's 10-digit mobile number." }
        if c.isEmpty { return "Say what's in the parcel." }
        if c.count > 200 { return "Keep the contents under 200 characters." }
        return nil
    }

    static func senderStatus(_ r: QuickRequest) -> String {
        switch r.status {
        case "searching": "Finding a pilot"
        case "accepted": "Pilot on the way to pickup"
        case "arrived_pickup": "Pilot is at the pickup"
        case "in_progress": "Parcel on the way"
        case "arrived_drop": "Pilot is at the drop"
        case "completed": "Delivered"
        case "cancelled": r.cancelledBy == "passenger" ? "You cancelled" : "Cancelled"
        case "expired": "No pilot found"
        default: r.status
        }
    }

    static func pilotStatus(_ r: QuickRequest) -> String {
        switch r.status {
        case "accepted": "Go to pickup"
        case "arrived_pickup": "Collect the parcel"
        case "in_progress": "Deliver the parcel"
        case "arrived_drop": "Hand over the parcel"
        case "completed": "Delivered"
        case "cancelled": "Cancelled"
        default: r.status
        }
    }

    /// What the sender sends the receiver. The code is after # so it never reaches a server log.
    static func shareText(receiverName: String?, trackURL: String?, code: String?) -> String {
        let first = receiverName?.split(separator: " ").first.map { " \($0)" } ?? ""
        var text = "Hi\(first), a parcel is on its way to you with ByPass."
        if let code { text += " Give the pilot this delivery code when it arrives: \(code)." }
        if let trackURL { text += " Track it here: \(trackURL)" }
        return text
    }
}

/// The 4-digit codes on this phone. The server keeps only hashes, so the code shown at booking (or from "Get a new
/// code") is kept here until the trip ends; parcels also keep the receiver's code and tracking link. Cleared on
/// sign-out.
enum RideCodeStore {
    private static let suite = "ride_codes"
    private static var defaults: UserDefaults { UserDefaults(suiteName: suite) ?? .standard }

    static func load(booking id: Int64) -> String? { defaults.string(forKey: "\(id)") }
    static func save(booking id: Int64, code: String) { defaults.set(code, forKey: "\(id)") }
    static func forget(booking id: Int64) { defaults.removeObject(forKey: "\(id)") }

    static func load(request id: Int64) -> String? { defaults.string(forKey: "request-\(id)") }
    static func save(request id: Int64, code: String) { defaults.set(code, forKey: "request-\(id)") }
    static func forget(request id: Int64) { defaults.removeObject(forKey: "request-\(id)") }

    static func loadDrop(_ id: Int64) -> String? { defaults.string(forKey: "drop-\(id)") }
    static func saveDrop(_ id: Int64, code: String) { defaults.set(code, forKey: "drop-\(id)") }
    static func loadTrack(_ id: Int64) -> String? { defaults.string(forKey: "track-\(id)") }
    static func saveTrack(_ id: Int64, url: String) { defaults.set(url, forKey: "track-\(id)") }

    static func forgetParcel(_ id: Int64) {
        defaults.removeObject(forKey: "drop-\(id)")
        defaults.removeObject(forKey: "track-\(id)")
    }

    static func clear() { defaults.removePersistentDomain(forName: suite) }
}

// MARK: - Payments

/// A payment as a receipt (`/payments`, `/payments/{id}`). Commission and net only for the pilot.
struct Payment: Equatable, Hashable, Sendable, Decodable, Identifiable {
    let id: Int64
    let receiptNo: String
    /// payer or pilot.
    let role: String
    /// ride, parcel or shared.
    let kind: String
    let requestId: Int64?
    let bookingId: Int64?
    let amountPaise: Int
    let commissionPaise: Int?
    let netPaise: Int?
    /// cash or upi_qr.
    let method: String
    /// due, collected, disputed, refunded or waived.
    let status: String
    let note: String?
    let createdAt: Date?
    let collectedAt: Date?
    let from: String?
    let to: String?
    let tripAt: Date?
    let pilotName: String?
    let payerName: String?
    /// "Green Bajaj RE" and the plate.
    let vehicleDescription: String?
    let vehicleRegistration: String?

    var isDue: Bool { status == "due" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        guard let id = c.int64(AnyKey("id")) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No id"))
        }
        self.id = id
        receiptNo = c.opt(String.self, AnyKey("receiptNo")) ?? ""
        role = c.opt(String.self, AnyKey("role")) ?? "payer"
        kind = c.opt(String.self, AnyKey("kind")) ?? "ride"
        requestId = c.int64(AnyKey("requestId"))
        bookingId = c.int64(AnyKey("bookingId"))
        amountPaise = c.int(AnyKey("amountPaise")) ?? 0
        commissionPaise = c.int(AnyKey("commissionPaise"))
        netPaise = c.int(AnyKey("netPaise"))
        method = c.opt(String.self, AnyKey("method")) ?? "cash"
        status = c.opt(String.self, AnyKey("status")) ?? "due"
        note = c.opt(String.self, AnyKey("note"))
        createdAt = c.date(AnyKey("createdAt"))
        collectedAt = c.date(AnyKey("collectedAt"))
        from = c.opt(String.self, AnyKey("from"))
        to = c.opt(String.self, AnyKey("to"))
        tripAt = c.date(AnyKey("tripAt"))
        pilotName = c.opt(String.self, AnyKey("pilotName"))
        payerName = c.opt(String.self, AnyKey("payerName"))
        let v = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("vehicle"))
        vehicleDescription = v?.opt(String.self, AnyKey("description"))
        vehicleRegistration = v?.opt(String.self, AnyKey("registration"))
    }
}

/// What the pilot's Collect screen shows for UPI. `sample` = true: not a real account yet.
struct UpiQr: Equatable, Sendable, Decodable {
    let uri: String
    let upiId: String
    let payeeName: String
    let amountPaise: Int
    let sample: Bool

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        uri = c.opt(String.self, AnyKey("uri")) ?? ""
        upiId = c.opt(String.self, AnyKey("upiId")) ?? ""
        payeeName = c.opt(String.self, AnyKey("payeeName")) ?? ""
        amountPaise = c.int(AnyKey("amountPaise")) ?? 0
        // Anything but an explicit false is treated as a sample, so a fake QR is never shown as real.
        sample = c.opt(Bool.self, AnyKey("sample")) != false
    }
}

/// Earnings for one period (fares collected in it).
struct EarningsTotals: Equatable, Sendable, Decodable {
    var trips = 0
    var grossPaise = 0
    var commissionPaise = 0
    var netPaise = 0
    var cashPaise = 0
    var upiPaise = 0
    var dueCount = 0
    var duePaise = 0
    var refundedPaise = 0

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        trips = c.int(AnyKey("trips")) ?? 0
        grossPaise = c.int(AnyKey("grossPaise")) ?? 0
        commissionPaise = c.int(AnyKey("commissionPaise")) ?? 0
        netPaise = c.int(AnyKey("netPaise")) ?? 0
        cashPaise = c.int(AnyKey("cashPaise")) ?? 0
        upiPaise = c.int(AnyKey("upiPaise")) ?? 0
        dueCount = c.int(AnyKey("dueCount")) ?? 0
        duePaise = c.int(AnyKey("duePaise")) ?? 0
        refundedPaise = c.int(AnyKey("refundedPaise")) ?? 0
    }
}

struct Earnings: Equatable, Sendable, Decodable {
    let today: EarningsTotals
    let week: EarningsTotals
    let month: EarningsTotals

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        today = c.opt(EarningsTotals.self, AnyKey("today")) ?? EarningsTotals()
        week = c.opt(EarningsTotals.self, AnyKey("week")) ?? EarningsTotals()
        month = c.opt(EarningsTotals.self, AnyKey("month")) ?? EarningsTotals()
    }
}

enum PaymentRules {
    static func statusLabel(_ status: String) -> String {
        switch status {
        case "due": "To pay"
        case "collected": "Paid"
        case "disputed": "Being checked"
        case "refunded": "Refunded"
        case "waived": "Waived"
        default: status
        }
    }

    static func pilotStatusLabel(_ status: String) -> String { status == "due" ? "To collect" : statusLabel(status) }

    static func kindLabel(_ kind: String) -> String {
        switch kind {
        case "parcel": "Parcel"
        case "shared": "Shared ride"
        default: "Quick ride"
        }
    }

    static func methodLabel(_ method: String) -> String { method == "upi_qr" ? "UPI" : "Cash" }
}

// MARK: - Chat

struct ChatMessage: Equatable, Sendable, Identifiable {
    let id: Int64
    let mine: Bool
    let senderName: String
    /// text, quick_reply or location.
    let kind: String
    let body: String?
    let lat: Double?
    let lng: Double?
    let createdAt: Date?
}

struct ChatPerson: Equatable, Sendable {
    let name: String
    let role: String
    let me: Bool
}

struct Chat: Equatable, Sendable, Decodable {
    let threadId: Int64
    let open: Bool
    let participants: [ChatPerson]
    let messages: [ChatMessage]

    /// The others in the chat, for the title: "Ravi" or "Ravi, Asha".
    var title: String {
        let names = participants.filter { !$0.me }.map(\.name).joined(separator: ", ")
        return names.trimmingCharacters(in: .whitespaces).isEmpty ? "Chat" : names
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        threadId = c.int64(AnyKey("threadId")) ?? 0
        open = c.opt(Bool.self, AnyKey("open")) != false
        struct RawPerson: Decodable { let name: String?; let role: String?; let me: Bool? }
        participants = (c.opt([RawPerson].self, AnyKey("participants")) ?? []).map {
            ChatPerson(name: $0.name ?? "", role: $0.role ?? "", me: $0.me ?? false)
        }
        struct RawMessage: Decodable {
            let id: Int64?; let mine: Bool?; let senderName: String?; let kind: String?
            let body: String?; let lat: Double?; let lng: Double?; let createdAt: String?
        }
        messages = (c.opt([RawMessage].self, AnyKey("messages")) ?? []).compactMap { m in
            guard let id = m.id else { return nil }
            return ChatMessage(id: id, mine: m.mine ?? false, senderName: m.senderName ?? "", kind: m.kind ?? "text",
                               body: m.body, lat: m.lat, lng: m.lng, createdAt: m.createdAt.flatMap(MobilityDate.parse))
        }
    }
}

/// Which chat: a quick trip or parcel (`quick` = true) or a shared ride.
struct ChatTarget: Equatable, Hashable, Sendable {
    let quick: Bool
    let id: Int64

    var path: String { quick ? "mobility/requests/\(id)/chat" : "mobility/rides/\(id)/chat" }
}

enum ChatRules {
    /// Same list as the portal: anything else is refused.
    static let quickReplies = ["I'm here", "On my way", "Coming in 2 minutes", "Where are you?", "Please wait", "OK"]

    static let maxLength = 500

    /// Adds newly fetched messages to what's on screen, in order, without duplicates.
    static func merge(_ old: [ChatMessage], _ new: [ChatMessage]) -> [ChatMessage] {
        guard !new.isEmpty else { return old }
        var byId: [Int64: ChatMessage] = [:]
        for m in old + new { byId[m.id] = m }
        return byId.values.sorted { $0.id < $1.id }
    }
}
