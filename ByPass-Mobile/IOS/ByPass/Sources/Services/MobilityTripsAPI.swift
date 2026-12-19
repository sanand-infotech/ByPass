import Foundation
import Supabase

/// A wrong trip code, so the screen can say how many tries are left (the message already says it).
struct WrongCode: LocalizedError, Equatable {
    let message: String
    let attemptsLeft: Int?

    var errorDescription: String? { message }
}

/// Pilot setup, shared rides, quick rides and parcels, payments and chat through the portal. The pilot's position
/// goes straight to Supabase (`mobility.ping`) with the user's own session, like Android.
extension MobilityAPI {
    private struct Empty: Encodable {}

    private static func invalid() -> PortalAPIError {
        PortalAPIError(status: 500, code: "invalid_response", message: "Something went wrong. Try again.")
    }

    private func need<T>(_ value: T?) throws -> T {
        guard let value else { throw Self.invalid() }
        return value
    }

    private struct PlaceBody: Encodable {
        let lat: Double
        let lng: Double
        let name: String
        init(_ p: Place) { lat = p.lat; lng = p.lng; name = String(p.name.prefix(200)) }
    }

    // MARK: Pilot application

    func pilotApplication() async throws -> PilotApplication {
        try need(await portal.get("mobility/pilot", as: PilotApplication.self))
    }

    func savePilotDetails(_ d: PilotDetailsDraft) async throws -> PilotApplication {
        struct Vehicle: Encodable { let type, make, model, colour, registration: String; let seats: Int }
        struct Body: Encodable { let licenceNumber: String; let licenceExpiry: String; let vehicle: Vehicle }
        let body = Body(
            licenceNumber: PilotRules.normalizeLicence(d.licenceNumber),
            licenceExpiry: PilotRules.parseDate(d.licenceExpiry) ?? d.licenceExpiry,
            vehicle: Vehicle(type: d.type.rawValue, make: d.make.trimmingCharacters(in: .whitespaces),
                             model: d.model.trimmingCharacters(in: .whitespaces), colour: d.colour.trimmingCharacters(in: .whitespaces),
                             registration: PilotRules.normalizeRegistration(d.registration), seats: d.seats)
        )
        return try need(await portal.post("mobility/pilot/onboarding", body: body, as: PilotApplication.self))
    }

    /// Asks for a one-time upload link, uploads the PNG there, then records it on the application.
    func uploadPilotDocument(_ kind: DocumentKind, png: Data) async throws -> PilotApplication {
        struct SlotBody: Encodable { let kind: String; let contentType: String }
        struct Slot: Decodable { let uploadUrl: String?; let path: String? }
        let slot = try await portal.post("mobility/pilot/documents/upload", body: SlotBody(kind: kind.rawValue, contentType: "image/png"), as: Slot.self)
        guard let url = slot?.uploadUrl, let path = slot?.path else {
            throw PortalAPIError(status: 500, code: "invalid_response", message: "Could not prepare the upload.")
        }
        try await portal.uploadToSignedURL(url, data: png, contentType: "image/png")
        struct Record: Encodable { let kind: String; let path: String }
        return try need(await portal.post("mobility/pilot/documents", body: Record(kind: kind.rawValue, path: path), as: PilotApplication.self))
    }

    func submitPilotApplication() async throws -> PilotApplication {
        try need(await portal.post("mobility/pilot/submit", body: Empty(), as: PilotApplication.self))
    }

    // MARK: Places

    func searchPlaces(_ query: String, near: Place? = nil) async throws -> [Place] {
        struct Result: Decodable { let places: [Lossy<Place>]? }
        let r = try await portal.get("mobility/places/search", optionalQuery: [
            "q": query.trimmingCharacters(in: .whitespaces),
            "lat": near.map { String($0.lat) },
            "lng": near.map { String($0.lng) },
        ], as: Result.self)
        return r?.places?.compactMap(\.value) ?? []
    }

    func placeAt(lat: Double, lng: Double) async throws -> Place? {
        struct Result: Decodable { let place: Lossy<Place>? }
        return try await portal.get("mobility/places/reverse", query: ["lat": String(lat), "lng": String(lng)], as: Result.self)?.place?.value
    }

    // MARK: Shared rides: pilot

    func rideQuote(from: Place, to: Place, departAt: Date) async throws -> RideQuote {
        struct Body: Encodable { let from: PlaceBody; let to: PlaceBody; let departAt: String }
        return try need(await portal.post("mobility/rides/quote", body: Body(from: PlaceBody(from), to: PlaceBody(to), departAt: MobilityDate.iso(departAt)), as: RideQuote.self))
    }

    func publishRide(quote: RideQuote, departAt: Date, seats: Int, pricePerSeatPaise: Int, notes: String?) async throws -> Ride {
        struct Body: Encodable { let quoteId: String; let departAt: String; let seats: Int; let pricePerSeatPaise: Int; let notes: String? }
        let n = notes?.trimmingCharacters(in: .whitespacesAndNewlines)
        let body = Body(quoteId: quote.quoteId, departAt: MobilityDate.iso(departAt), seats: seats, pricePerSeatPaise: pricePerSeatPaise,
                        notes: n?.isEmpty == false ? n : nil)
        return try need(await portal.post("mobility/rides", body: body, as: Ride.self))
    }

    private struct RideList: Decodable { let rides: [Lossy<Ride>]? }

    func myRides() async throws -> [Ride] {
        try await portal.get("mobility/rides/mine", as: RideList.self)?.rides?.compactMap(\.value) ?? []
    }

    func startRide(_ id: Int64) async throws -> Ride {
        try need(await portal.post("mobility/rides/\(id)/start", body: Empty(), as: Ride.self))
    }

    func cancelRide(_ id: Int64, reason: String) async throws -> Ride {
        struct Body: Encodable { let reason: String }
        return try need(await portal.post("mobility/rides/\(id)/cancel", body: Body(reason: reason.trimmingCharacters(in: .whitespacesAndNewlines)), as: Ride.self))
    }

    func pickup(booking id: Int64, otp: String) async throws -> Ride {
        struct Body: Encodable { let otp: String }
        return try need(await portal.post("mobility/bookings/\(id)/pickup", body: Body(otp: otp), as: Ride.self))
    }

    func drop(booking id: Int64) async throws -> Ride {
        try need(await portal.post("mobility/bookings/\(id)/drop", body: Empty(), as: Ride.self))
    }

    func noShow(booking id: Int64) async throws -> Ride {
        try need(await portal.post("mobility/bookings/\(id)/no-show", body: Empty(), as: Ride.self))
    }

    // MARK: Shared rides: passenger

    func searchRides(from: Place, to: Place, day: Date, seats: Int) async throws -> [Ride] {
        try await portal.get("mobility/rides/search", query: [
            "fromLat": String(from.lat), "fromLng": String(from.lng),
            "toLat": String(to.lat), "toLng": String(to.lng),
            "date": RideRules.isoDay(day), "seats": String(seats),
        ], as: RideList.self)?.rides?.compactMap(\.value) ?? []
    }

    /// Books seats. The pickup code is kept on this phone only (the server keeps a hash).
    func book(ride id: Int64, seats: Int, paymentMethod: String) async throws -> Ride {
        struct Body: Encodable { let seats: Int; let paymentMethod: String }
        struct Result: Decodable { let ride: Ride?; let bookingId: Int64?; let otp: String? }
        let r = try need(await portal.post("mobility/rides/\(id)/book", body: Body(seats: seats, paymentMethod: paymentMethod), as: Result.self))
        if let bookingId = r.bookingId, let otp = r.otp { RideCodeStore.save(booking: bookingId, code: otp) }
        return try need(r.ride)
    }

    func myBookings() async throws -> [Ride] {
        try await portal.get("mobility/bookings/mine", as: RideList.self)?.rides?.compactMap(\.value) ?? []
    }

    func ride(_ id: Int64) async throws -> Ride {
        try need(await portal.get("mobility/rides/\(id)", as: Ride.self))
    }

    func cancelBooking(_ id: Int64, reason: String? = nil) async throws -> Ride {
        struct Body: Encodable { let reason: String? }
        let r = reason?.trimmingCharacters(in: .whitespacesAndNewlines)
        return try need(await portal.post("mobility/bookings/\(id)/cancel", body: Body(reason: r?.isEmpty == false ? r : nil), as: Ride.self))
    }

    /// A new pickup code (lost or locked). Stored on this phone like the first one.
    func newBookingCode(_ id: Int64) async throws -> String {
        struct Result: Decodable { let otp: String? }
        let code = try need(await portal.post("mobility/bookings/\(id)/otp", body: Empty(), as: Result.self)?.otp)
        RideCodeStore.save(booking: id, code: code)
        return code
    }

    /// Where the pilot is now, while the caller's ride is under way (RLS hides it otherwise).
    func pilotPosition(_ pilotId: String) async throws -> PilotPosition? {
        struct Row: Decodable { let lat: Double?; let lng: Double?; let heading: Int?; let updated_at: String? }
        let rows: [Row] = try await portal.supabase.schema("mobility").from("pilot_position")
            .select("lat,lng,heading,updated_at")
            .eq("account_id", value: pilotId)
            .limit(1)
            .execute()
            .value
        guard let row = rows.first, let lat = row.lat, let lng = row.lng else { return nil }
        return PilotPosition(lat: lat, lng: lng, heading: row.heading, updatedAt: row.updated_at.flatMap(MobilityDate.parse))
    }

    /// Sends the pilot's position (`mobility.ping`), every few seconds while online or on a trip.
    func ping(lat: Double, lng: Double, heading: Int?, speedKmh: Double?, accuracyM: Double?) async throws {
        struct Params: Encodable {
            let p_lat: Double
            let p_lng: Double
            let p_heading: Int?
            let p_speed_kmh: Double?
            let p_accuracy_m: Double?
        }
        try await portal.supabase.schema("mobility")
            .rpc("ping", params: Params(p_lat: lat, p_lng: lng, p_heading: heading, p_speed_kmh: speedKmh, p_accuracy_m: accuracyM))
            .execute()
    }

    // MARK: Quick rides: passenger

    /// Prices for a ride, or for a parcel of `size` and `weightKg` (only pilots who take parcels count).
    func estimate(pickup: Place, drop: Place, parcel: (size: ParcelSize, weightKg: Double)? = nil) async throws -> QuickEstimate {
        struct Parcel: Encodable { let size: String; let weightKg: Double }
        struct Body: Encodable { let pickup: PlaceBody; let drop: PlaceBody; let kind: String?; let parcel: Parcel? }
        let body = Body(pickup: PlaceBody(pickup), drop: PlaceBody(drop), kind: parcel == nil ? nil : "parcel",
                        parcel: parcel.map { Parcel(size: $0.size.rawValue, weightKg: $0.weightKg) })
        return try need(await portal.post("mobility/estimate", body: body, as: QuickEstimate.self))
    }

    /// Creates the request. The codes are kept on this phone only (the server keeps hashes): the pickup code, and for
    /// a parcel the receiver's delivery code and the tracking link to send them.
    func requestQuick(quoteId: String, vehicle: VehicleType, paymentMethod: String, receiver: ParcelReceiver? = nil) async throws -> QuickRequest {
        struct Parcel: Encodable { let receiverName: String; let receiverPhone: String; let contents: String; let notes: String? }
        struct Body: Encodable { let quoteId: String; let vehicleType: String; let paymentMethod: String; let parcel: Parcel? }
        struct Result: Decodable { let request: QuickRequest?; let pickupOtp: String?; let dropOtp: String?; let trackUrl: String? }
        let parcel = receiver.map { r -> Parcel in
            let notes = r.notes?.trimmingCharacters(in: .whitespacesAndNewlines)
            return Parcel(receiverName: String(r.name.trimmingCharacters(in: .whitespaces).prefix(80)),
                          receiverPhone: IndianMobile.normalize(r.phone) ?? r.phone,
                          contents: String(r.contents.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200)),
                          notes: notes?.isEmpty == false ? String(notes!.prefix(300)) : nil)
        }
        let r = try need(await portal.post("mobility/requests", body: Body(quoteId: quoteId, vehicleType: vehicle.rawValue, paymentMethod: paymentMethod, parcel: parcel), as: Result.self))
        let request = try need(r.request)
        if let otp = r.pickupOtp { RideCodeStore.save(request: request.id, code: otp) }
        if let otp = r.dropOtp { RideCodeStore.saveDrop(request.id, code: otp) }
        if let url = r.trackUrl { RideCodeStore.saveTrack(request.id, url: url) }
        return request
    }

    /// The caller's open request (as passenger or pilot), or nil.
    func activeRequest() async throws -> QuickRequest? {
        struct Result: Decodable { let request: QuickRequest? }
        return try await portal.get("mobility/requests/active", as: Result.self)?.request
    }

    func request(_ id: Int64) async throws -> QuickRequest {
        try need(await portal.get("mobility/requests/\(id)", as: QuickRequest.self))
    }

    func cancelRequest(_ id: Int64, reason: String? = nil) async throws -> QuickRequest {
        struct Body: Encodable { let reason: String? }
        let r = reason?.trimmingCharacters(in: .whitespacesAndNewlines)
        return try need(await portal.post("mobility/requests/\(id)/cancel", body: Body(reason: r?.isEmpty == false ? r : nil), as: QuickRequest.self))
    }

    /// A new code (lost or locked), at most 3 a trip. Before pickup it's the pickup code; once a parcel is on its way
    /// it's the receiver's delivery code (the server decides, `delivery` only says where to keep it).
    func newRequestCode(_ id: Int64, delivery: Bool = false) async throws -> String {
        struct Result: Decodable { let otp: String? }
        let code = try need(await portal.post("mobility/requests/\(id)/otp", body: Empty(), as: Result.self)?.otp)
        if delivery {
            RideCodeStore.saveDrop(id, code: code)
            // The old link carries the old code after #: keep the link, swap the code.
            if let link = RideCodeStore.loadTrack(id) {
                let base = link.split(separator: "#", maxSplits: 1).first.map(String.init) ?? link
                RideCodeStore.saveTrack(id, url: base + "#code=" + code)
            }
        } else {
            RideCodeStore.save(request: id, code: code)
        }
        return code
    }

    /// A 10-minute link to a parcel photo ("pickup_photo" or "delivery_photo"), for the sender or the pilot.
    func photoURL(request id: Int64, kind: String) async throws -> URL {
        struct Result: Decodable { let url: String? }
        let raw = try need(await portal.get("mobility/requests/\(id)/media", query: ["kind": kind], as: Result.self)?.url)
        return try need(URL(string: raw))
    }

    // MARK: Quick rides: pilot

    func availability() async throws -> Availability {
        try need(await portal.get("mobility/pilot/availability", as: Availability.self))
    }

    func setAvailability(online: Bool? = nil, quickRide: Bool? = nil, parcels: Bool? = nil) async throws -> Availability {
        struct Body: Encodable { let online: Bool?; let quickRide: Bool?; let parcels: Bool? }
        return try need(await portal.patch("mobility/pilot/availability", body: Body(online: online, quickRide: quickRide, parcels: parcels), as: Availability.self))
    }

    func offers() async throws -> [QuickOffer] {
        struct Result: Decodable { let offers: [Lossy<QuickOffer>]? }
        return try await portal.get("mobility/pilot/offers", as: Result.self)?.offers?.compactMap(\.value) ?? []
    }

    func accept(_ id: Int64) async throws -> QuickRequest {
        try need(await portal.post("mobility/requests/\(id)/accept", body: Empty(), as: QuickRequest.self))
    }

    func reject(_ id: Int64) async throws {
        try await portal.post("mobility/requests/\(id)/reject", body: Empty())
    }

    func arrived(_ id: Int64) async throws -> QuickRequest {
        try need(await portal.post("mobility/requests/\(id)/arrived", body: Empty(), as: QuickRequest.self))
    }

    /// Parcels: the pilot reached the drop (checked against their last position).
    func arrivedDrop(_ id: Int64) async throws -> QuickRequest {
        try need(await portal.post("mobility/requests/\(id)/arrived-drop", body: Empty(), as: QuickRequest.self))
    }

    /// Uploads a parcel photo through a one-time link and returns its path for `start` or `complete`.
    func uploadParcelPhoto(request id: Int64, kind: String, png: Data) async throws -> String {
        struct Body: Encodable { let kind: String; let contentType: String }
        struct Slot: Decodable { let path: String?; let uploadUrl: String? }
        let slot = try await portal.post("mobility/requests/\(id)/media", body: Body(kind: kind, contentType: "image/png"), as: Slot.self)
        let path = try need(slot?.path)
        try await portal.uploadToSignedURL(try need(slot?.uploadUrl), data: png, contentType: "image/png")
        return path
    }

    private func codeCall<T>(_ call: () async throws -> T) async throws -> T {
        do {
            return try await call()
        } catch let e as PortalAPIError where e.code == "otp_incorrect" {
            throw WrongCode(message: e.message, attemptsLeft: e.attemptsLeft)
        }
    }

    /// Throws `WrongCode` for a wrong code. Parcels need `photoPath`.
    func start(request id: Int64, otp: String, photoPath: String? = nil) async throws -> QuickRequest {
        struct Body: Encodable { let otp: String; let photoPath: String? }
        return try await codeCall { try need(await portal.post("mobility/requests/\(id)/start", body: Body(otp: otp, photoPath: photoPath), as: QuickRequest.self)) }
    }

    /// Ends the trip at the drop; a parcel needs the receiver's code and the delivery photo. Throws `WrongCode`.
    func complete(request id: Int64, otp: String? = nil, photoPath: String? = nil) async throws -> QuickRequest {
        struct Body: Encodable { let otp: String?; let photoPath: String? }
        struct Result: Decodable { let request: QuickRequest?; let paymentId: Int64? }
        return try await codeCall {
            try need(await portal.post("mobility/requests/\(id)/complete", body: Body(otp: otp, photoPath: photoPath), as: Result.self)?.request)
        }
    }

    // MARK: Push

    func savePushToken(_ token: String) async throws {
        struct Body: Encodable { let token: String; let platform: String }
        try await portal.post("mobility/push-token", body: Body(token: token, platform: "ios"))
    }

    func removePushToken(_ token: String) async throws {
        struct Body: Encodable { let token: String; let platform: String }
        try await portal.delete("mobility/push-token", body: Body(token: token, platform: "ios"))
    }

    // MARK: Payments

    /// History: what I paid (`asPilot` false) or what I collected. Returns the page and the id for the next one.
    func payments(asPilot: Bool, before: Int64? = nil) async throws -> (items: [Payment], next: Int64?) {
        struct Result: Decodable { let payments: [Lossy<Payment>]?; let nextBefore: Int64? }
        let r = try await portal.get("mobility/payments", optionalQuery: ["as": asPilot ? "pilot" : "payer", "before": before.map(String.init)], as: Result.self)
        return (r?.payments?.compactMap(\.value) ?? [], r?.nextBefore)
    }

    func payment(_ id: Int64) async throws -> Payment {
        try need(await portal.get("mobility/payments/\(id)", as: Payment.self))
    }

    func upiQr(_ id: Int64) async throws -> UpiQr {
        try need(await portal.get("mobility/payments/\(id)/qr", as: UpiQr.self))
    }

    /// The pilot got the money (cash in hand, or the UPI payment showed on their phone).
    func collect(_ id: Int64, method: String) async throws -> Payment {
        struct Body: Encodable { let method: String }
        return try need(await portal.post("mobility/payments/\(id)/collect", body: Body(method: method), as: Payment.self))
    }

    func earnings() async throws -> Earnings {
        try need(await portal.get("mobility/pilot/earnings", as: Earnings.self))
    }

    // MARK: Chat

    /// Messages after `after` (0 for all). Nil if the chat doesn't exist yet or the caller isn't in it.
    func chat(_ target: ChatTarget, after: Int64 = 0) async throws -> Chat? {
        do {
            return try await portal.get(target.path, optionalQuery: ["after": after > 0 ? String(after) : nil], as: Chat.self)
        } catch let e as PortalAPIError where e.status == 404 {
            return nil
        }
    }

    func sendChat(_ target: ChatTarget, text: String) async throws {
        struct Body: Encodable { let body: String }
        try await portal.post(target.path, body: Body(body: String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(ChatRules.maxLength))))
    }

    func sendQuickReply(_ target: ChatTarget, _ reply: String) async throws {
        struct Body: Encodable { let kind: String; let body: String }
        try await portal.post(target.path, body: Body(kind: "quick_reply", body: reply))
    }

    func sendLocation(_ target: ChatTarget, lat: Double, lng: Double) async throws {
        struct Body: Encodable { let kind: String; let lat: Double; let lng: Double }
        try await portal.post(target.path, body: Body(kind: "location", lat: lat, lng: lng))
    }
}

/// Decodes a list item, or nil when that one item is malformed, so one bad row never hides the whole list.
struct Lossy<T: Decodable & Sendable>: Decodable, Sendable {
    let value: T?

    init(from decoder: Decoder) throws {
        value = try? T(from: decoder)
    }
}
