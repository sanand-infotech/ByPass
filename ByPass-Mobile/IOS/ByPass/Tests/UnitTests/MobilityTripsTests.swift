import XCTest
@testable import ByPass

/// Same cases as the Android PilotTest, RidesTest, QuickTest, PaymentsTest and ParcelChatTest, so both apps follow one
/// set of rules and read the portal's responses the same way.
final class MobilityTripsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func date(_ iso: String) -> Date { MobilityDate.parse(iso)! }

    // MARK: Pilot

    private let ok = PilotDetailsDraft(licenceNumber: "gj01 2020 0012345", licenceExpiry: "01/05/2030", type: .auto, make: "Bajaj",
                                       model: "RE", colour: "Green", registration: "gj 01 ab-1234", seats: 3)

    func testLicenceAndRegistrationAreNormalisedLikeThePortal() {
        XCTAssertEqual(PilotRules.normalizeLicence(ok.licenceNumber), "GJ0120200012345")
        XCTAssertEqual(PilotRules.normalizeRegistration(ok.registration), "GJ01AB1234")
    }

    func testDatesAreReadAsIndianDayMonthYearOrISO() {
        XCTAssertEqual(PilotRules.parseDate("01/05/2030"), "2030-05-01")
        XCTAssertEqual(PilotRules.parseDate("1-5-2030"), "2030-05-01")
        XCTAssertEqual(PilotRules.parseDate("2030-05-01"), "2030-05-01")
        XCTAssertNil(PilotRules.parseDate("31/02/2030"))
        XCTAssertNil(PilotRules.parseDate("May 2030"))
        XCTAssertEqual(PilotRules.displayDate("2030-12-31"), "31/12/2030")
    }

    func testTheFormCatchesTheCommonMistakesBeforeSending() {
        let today = "2026-12-18"
        XCTAssertNil(PilotRules.problem(ok, today: today))
        var d = ok; d.licenceExpiry = "18/12/2026"
        XCTAssertEqual(PilotRules.problem(d, today: today), "Your driving licence has expired.")
        d = ok; d.licenceNumber = "GJ01"
        XCTAssertEqual(PilotRules.problem(d, today: today), "Enter the licence number as printed on your licence.")
        d = ok; d.registration = "GJ1"
        XCTAssertEqual(PilotRules.problem(d, today: today), "Enter the registration number, like GJ01AB1234.")
        d = ok; d.type = .bike; d.seats = 2
        XCTAssertEqual(PilotRules.problem(d, today: today), "A bike can take up to 1 passenger.")
        d = ok; d.colour = " "
        XCTAssertEqual(PilotRules.problem(d, today: today), "Enter the vehicle colour.")
    }

    func testASentBackApplicationShowsEachDocumentsState() throws {
        let app = try decode(PilotApplication.self, #"""
        {"verification":"rejected","rejectionReason":"Upload a clear RC.","canEdit":true,
         "licenceNumber":"GJ0120200012345","licenceExpiry":"2030-05-01",
         "vehicle":{"id":7,"type":"auto","make":"Bajaj","model":"RE","colour":"Green","registration":"GJ01AB1234","seats":3},
         "documents":[
           {"id":5,"kind":"vehicle_rc","status":"rejected","reviewNote":"Cut off"},
           {"id":4,"kind":"insurance","status":"pending"},
           {"id":3,"kind":"vehicle_rc","status":"pending"},
           {"id":2,"kind":"photo","status":"pending"},
           {"id":1,"kind":"driving_licence","status":"approved"},
           {"id":9,"kind":"selfie","status":"pending"}],
         "missing":["vehicle_rc"]}
        """#)
        XCTAssertTrue(app.hasDetails)
        XCTAssertEqual(app.vehicle?.type, .auto)
        XCTAssertEqual(app.document(.vehicleRc)?.status, "rejected") // newest first
        XCTAssertEqual(app.document(.vehicleRc)?.reviewNote, "Cut off")
        XCTAssertEqual(app.documents.count, 5) // unknown kinds are skipped
        XCTAssertEqual(app.missing, [.vehicleRc])
        XCTAssertFalse(app.readyToSubmit)
        let fixed = PilotApplication(verification: app.verification, rejectionReason: nil, canEdit: true, licenceNumber: app.licenceNumber,
                                     licenceExpiry: app.licenceExpiry, vehicle: app.vehicle, documents: app.documents, missing: [])
        XCTAssertTrue(fixed.readyToSubmit)
        let locked = PilotApplication(verification: "submitted", rejectionReason: nil, canEdit: false, licenceNumber: app.licenceNumber,
                                      licenceExpiry: app.licenceExpiry, vehicle: app.vehicle, documents: app.documents, missing: [])
        XCTAssertFalse(locked.readyToSubmit)
    }

    // MARK: Shared rides

    private let now = MobilityDate.parse("2026-12-18T10:00:00Z")!

    private let bookings = #"""
    [{"id":1,"rideId":7,"passengerId":"a","seats":1,"farePaise":4000,"paymentMethod":"upi_qr","status":"confirmed",
      "cancelledBy":null,"cancelReason":null,"pickedUpAt":null,"droppedAt":null,"createdAt":"2026-12-18T09:00:00Z","passenger":{"id":"a","name":"Asha"}}]
    """#

    private func ride(status: String = "open", depart: String = "2026-12-18T10:20:00Z", startedAt: String? = nil,
                      bookings: String? = nil, myBooking: String = "null") throws -> Ride {
        try decode(Ride.self, """
        {"id":7,"status":"\(status)","from":{"name":"Sanand Circle","lat":22.9917,"lng":72.3817},
         "to":{"name":"Iscon Cross Roads","lat":23.0258,"lng":72.5074},"departAt":"\(depart)","etaAt":"2026-12-18T10:46:00+00:00",
         "routeKm":17.44,"routeMin":26,"seatsTotal":2,"seatsBooked":1,"seatsLeft":1,"pricePerSeatPaise":4000,"notes":null,
         "cancelReason":null,"startedAt":\(startedAt.map { "\"\($0)\"" } ?? "null"),"completedAt":null,
         "pilot":{"id":"p1","name":"Vikram"},"vehicle":{"type":"auto","make":"Bajaj","model":"RE","colour":"Green","registration":"GJ01XY7788"},
         "isMine":true,"myBooking":\(myBooking),"bookings":\(bookings ?? self.bookings)}
        """)
    }

    func testARideFromTheAPIIsReadInFull() throws {
        let r = try ride()
        XCTAssertEqual(r.id, 7)
        XCTAssertEqual(r.from.name, "Sanand Circle")
        XCTAssertEqual(r.to.lng, 72.5074)
        XCTAssertEqual(r.etaAt, date("2026-12-18T10:46:00Z"))
        XCTAssertEqual(r.vehicle?.description, "Green Bajaj RE")
        XCTAssertEqual(r.bookings.count, 1)
        XCTAssertEqual(r.bookings[0].passengerName, "Asha")
        XCTAssertEqual(r.bookings[0].paymentMethod, "upi_qr")
        XCTAssertNil(r.myBooking)
    }

    func testAQuoteIsRead() throws {
        let q = try decode(RideQuote.self, #"{"quoteId":"q","routeKm":17.44,"routeMin":26,"etaAt":"2026-12-18T10:46:00.000Z","capPaise":5232,"suggestedPaise":4000,"maxSeats":3}"#)
        XCTAssertEqual(q.capPaise, 5232)
        XCTAssertEqual(q.maxSeats, 3)
        XCTAssertNotNil(q.etaAt)
    }

    func testPostgresTimestampsWithMicrosecondsAreRead() {
        XCTAssertEqual(MobilityDate.parse("2026-12-18T17:19:06.452434+00:00")?.timeIntervalSince1970.rounded(.down),
                       date("2026-12-18T17:19:06Z").timeIntervalSince1970)
        XCTAssertNotNil(MobilityDate.parse("2026-12-18 17:19:06+00"))
        XCTAssertNil(MobilityDate.parse("yesterday"))
    }

    func testMoneyIsShownInRupees() {
        XCTAssertEqual(RideRules.money(4000), "₹40")
        XCTAssertEqual(RideRules.money(4050), "₹40.50")
        XCTAssertEqual(RideRules.money(125000), "₹1,250")
        XCTAssertEqual(RideRules.money(123456700), "₹12,34,567") // Indian grouping
    }

    func testPricesAreTypedInRupees() {
        XCTAssertEqual(RideRules.parseRupees("40"), 4000)
        XCTAssertEqual(RideRules.parseRupees("40.5"), 4050)
        XCTAssertEqual(RideRules.parseRupees("₹ 40.05"), 4005)
        XCTAssertNil(RideRules.parseRupees("40.555"))
        XCTAssertNil(RideRules.parseRupees("abc"))
        XCTAssertNil(RideRules.parseRupees(""))
    }

    func testPriceMustBeBetweenTenRupeesAndTheCap() {
        XCTAssertEqual(RideRules.priceProblem(nil, capPaise: 5232), "Enter a price per seat.")
        XCTAssertEqual(RideRules.priceProblem(900, capPaise: 5232), "The lowest price is ₹10 a seat.")
        XCTAssertEqual(RideRules.priceProblem(6000, capPaise: 5232), "The highest price for this route is ₹52.32 a seat.")
        XCTAssertNil(RideRules.priceProblem(5232, capPaise: 5232))
    }

    func testDepartureIsIndiaTimeFifteenMinutesToThirtyDaysAhead() {
        XCTAssertEqual(RideRules.departAt(day: date("2026-12-18T00:00:00+05:30"), hour: 9, minute: 30), date("2026-12-18T04:00:00Z"))
        XCTAssertNotNil(RideRules.departProblem(now.addingTimeInterval(10 * 60), now: now))
        XCTAssertNil(RideRules.departProblem(now.addingTimeInterval(15 * 60), now: now))
        XCTAssertNotNil(RideRules.departProblem(now.addingTimeInterval(31 * 86_400), now: now))
        XCTAssertEqual(RideRules.isoDay(date("2026-12-18T20:00:00Z")), "2026-12-19") // already the 19th in India
    }

    func testStartOpensThirtyMinutesBeforeDepartureOnceSomeoneBooked() throws {
        XCTAssertTrue(RideRules.canStart(try ride(depart: "2026-12-18T10:30:00Z"), now: now))
        XCTAssertFalse(RideRules.canStart(try ride(depart: "2026-12-18T10:31:00Z"), now: now))
        XCTAssertFalse(RideRules.canStart(try ride(bookings: "[]"), now: now))
        XCTAssertFalse(RideRules.canStart(try ride(status: "started"), now: now))
    }

    func testNoShowIsAllowedTenMinutesAfterTheStart() throws {
        XCTAssertFalse(RideRules.canNoShow(try ride(status: "started", startedAt: "2026-12-18T09:51:00Z"), now: now))
        XCTAssertTrue(RideRules.canNoShow(try ride(status: "started", startedAt: "2026-12-18T09:50:00Z"), now: now))
        XCTAssertFalse(RideRules.canNoShow(try ride(status: "open"), now: now))
    }

    func testPassengerCanCancelUntilDepartureAndTrackOnceStarted() throws {
        let mine = #"{"id":9,"rideId":7,"seats":1,"farePaise":4000,"paymentMethod":"cash","status":"confirmed"}"#
        XCTAssertTrue(RideRules.passengerCanCancel(try ride(myBooking: mine), now: now))
        XCTAssertFalse(RideRules.passengerCanCancel(try ride(depart: "2026-12-18T09:59:00Z", myBooking: mine), now: now))
        XCTAssertFalse(RideRules.passengerCanCancel(try ride(status: "started", myBooking: mine), now: now))
        XCTAssertTrue(RideRules.canTrack(try ride(status: "started", myBooking: mine)))
        XCTAssertFalse(RideRules.canTrack(try ride(status: "started", myBooking: mine.replacingOccurrences(of: "confirmed", with: "cancelled"))))
        XCTAssertFalse(RideRules.canTrack(try ride(status: "started")))
    }

    func testDaysAndTimesReadNaturally() {
        XCTAssertEqual(RideRules.whenLabel(date("2026-12-18T10:00:00Z"), now: now), "Today, 3:30 PM")
        XCTAssertEqual(RideRules.whenLabel(date("2026-12-19T03:30:00Z"), now: now), "Tomorrow, 9:00 AM")
        XCTAssertEqual(RideRules.whenLabel(date("2026-12-20T03:30:00Z"), now: now), "Sun 20 Dec, 9:00 AM")
        XCTAssertEqual(RideRules.durationLabel(26), "26 min")
        XCTAssertEqual(RideRules.durationLabel(60), "1 h")
        XCTAssertEqual(RideRules.durationLabel(65), "1 h 5 min")
    }

    // MARK: Quick rides

    func testParsesEstimate() throws {
        let e = try decode(QuickEstimate.self, #"""
        {"quoteId":"3f1c","expiresAt":"2026-12-18T10:05:00Z","routeKm":6.79,"routeMin":10,"polyline":null,
         "options":[{"vehicleType":"bike","farePaise":6900,"pilotsNearby":0,"etaPickupMin":0},
                    {"vehicleType":"auto","farePaise":14700,"pilotsNearby":4,"etaPickupMin":3},{"vehicleType":"boat","farePaise":1}]}
        """#)
        XCTAssertEqual(e.quoteId, "3f1c")
        XCTAssertEqual(e.options.count, 2) // the unknown vehicle is skipped
        XCTAssertFalse(e.options[0].available)
        XCTAssertEqual(e.options[1].vehicleType, .auto)
        XCTAssertTrue(e.options[1].available)
    }

    private func request(_ status: String, by: String? = nil) throws -> QuickRequest {
        try decode(QuickRequest.self, """
        {"id":4,"kind":"ride","status":"\(status)","pickup":{"name":"Lal Darwaja","lat":23.0225,"lng":72.5714},
         "drop":{"name":"Usmanpura","lat":23.05,"lng":72.53},"vehicleType":"auto","estKm":6.79,"estMin":10,
         "farePaise":14700,"waitPaise":0,"totalPaise":14700,"paymentMethod":"cash","createdAt":"2026-12-18T17:19:06.452434+00:00",
         "acceptedAt":null,"arrivedAt":null,"startedAt":null,"completedAt":null,"cancelledAt":null,
         "cancelledBy":\(by.map { "\"\($0)\"" } ?? "null"),"cancelReason":null,"isRequester":true,"isPilot":false,
         "pilot":{"id":"p1","name":"Sim Pilot 2"},"passenger":null,
         "vehicle":{"type":"auto","make":"Bajaj","model":"RE","colour":"Green","registration":"GJ01570002"},
         "pilotPosition":{"lat":23.03,"lng":72.57,"heading":90,"updatedAt":"2026-12-18T17:19:10Z"}}
        """)
    }

    func testParsesRequest() throws {
        let r = try request("accepted")
        XCTAssertEqual(r.id, 4)
        XCTAssertEqual(r.pickup.name, "Lal Darwaja")
        XCTAssertEqual(r.drop.lat ?? 0, 23.05, accuracy: 1e-9)
        XCTAssertEqual(r.vehicleType, .auto)
        XCTAssertEqual(r.totalPaise, 14700)
        XCTAssertEqual(r.pilotName, "Sim Pilot 2")
        XCTAssertEqual(r.vehicle?.registration, "GJ01570002")
        XCTAssertNotNil(r.pilotPosition)
        XCTAssertNotNil(r.createdAt)
        XCTAssertTrue(r.isOpen)
        XCTAssertTrue(r.isOnTrip)
    }

    func testStatusesAndWhoCanCancel() throws {
        XCTAssertEqual(QuickRules.passengerStatus(try request("searching")), "Finding a pilot")
        XCTAssertEqual(QuickRules.passengerStatus(try request("arrived_pickup")), "Pilot has arrived")
        XCTAssertEqual(QuickRules.passengerStatus(try request("cancelled", by: "passenger")), "You cancelled")
        XCTAssertEqual(QuickRules.passengerStatus(try request("cancelled", by: "pilot")), "Cancelled")
        XCTAssertEqual(QuickRules.passengerStatus(try request("expired")), "No pilot found")
        XCTAssertTrue(QuickRules.passengerCanCancel(try request("searching")))
        XCTAssertTrue(QuickRules.passengerCanCancel(try request("arrived_pickup")))
        XCTAssertFalse(QuickRules.passengerCanCancel(try request("in_progress")))
        XCTAssertTrue(QuickRules.pilotCanCancel(try request("accepted")))
        XCTAssertFalse(QuickRules.pilotCanCancel(try request("in_progress")))
        XCTAssertFalse(try request("completed").isOpen)
        XCTAssertFalse(try request("searching").isOnTrip)
    }

    func testParsesOffer() throws {
        let o = try decode(QuickOffer.self, #"""
        {"requestId":9,"kind":"ride","vehicleType":"auto","pickup":{"name":"Lal Darwaja","lat":23.0225,"lng":72.5714},
         "dropName":"Usmanpura","distanceM":1240,"estKm":6.79,"estMin":10,"farePaise":14700,"paymentMethod":"upi_qr",
         "expiresAt":"2026-12-18T10:00:20Z"}
        """#)
        XCTAssertEqual(o.requestId, 9)
        XCTAssertEqual(QuickRules.distanceLabel(o.distanceM), "1.2 km")
        XCTAssertEqual(QuickRules.secondsLeft(o.expiresAt, now: date("2026-12-18T10:00:05Z")), 15)
        XCTAssertEqual(QuickRules.secondsLeft(o.expiresAt, now: date("2026-12-18T10:01:00Z")), 0)
        XCTAssertThrowsError(try decode(QuickOffer.self, #"{"kind":"ride"}"#))
    }

    func testOneBadOfferDoesNotHideTheOthers() throws {
        struct List: Decodable { let offers: [Lossy<QuickOffer>] }
        let list = try decode(List.self, #"{"offers":[{"kind":"ride"},{"requestId":3,"dropName":"X"}]}"#)
        XCTAssertEqual(list.offers.compactMap(\.value).map(\.requestId), [3])
    }

    func testTripNeedsTwoPlacesApart() {
        let a = Place(name: "A", address: nil, lat: 23.0225, lng: 72.5714)
        let near = Place(name: "B", address: nil, lat: 23.0235, lng: 72.5714) // about 110 m
        let far = Place(name: "C", address: nil, lat: 23.05, lng: 72.53)
        XCTAssertEqual(QuickRules.tripProblem(pickup: nil, drop: far), "Choose where to be picked up.")
        XCTAssertEqual(QuickRules.tripProblem(pickup: a, drop: nil), "Choose where you're going.")
        XCTAssertEqual(QuickRules.tripProblem(pickup: a, drop: near), "The pickup and the drop are too close.")
        XCTAssertNil(QuickRules.tripProblem(pickup: a, drop: far))
    }

    func testLabels() {
        XCTAssertEqual(QuickRules.distanceLabel(850), "850 m")
        XCTAssertEqual(QuickRules.kmLabel(6.79), "6.8 km")
        XCTAssertEqual(QuickRules.kmLabel(12.4), "12 km")
        XCTAssertEqual(QuickRules.etaLabel(1), "about 1 min")
        XCTAssertEqual(QuickRules.etaLabel(4), "about 4 min")
    }

    func testAvailabilityAndPushData() throws {
        XCTAssertTrue(try decode(Availability.self, #"{"state":"on_trip","quickRide":true,"parcels":false}"#).online)
        XCTAssertFalse(try decode(Availability.self, #"{"state":"offline"}"#).online)
        XCTAssertEqual(MobilityPushEvent(userInfo: ["type": "offer", "request_id": "26"]), MobilityPushEvent(type: "offer", requestId: 26))
        XCTAssertEqual(MobilityPushEvent(userInfo: ["type": "Request"]), MobilityPushEvent(type: "request"))
        XCTAssertNil(MobilityPushEvent(userInfo: ["tripId": "5"])) // office-driver pushes stay with PushTarget
    }

    // MARK: Payments

    func testParsesPilotReceipt() throws {
        let p = try decode(Payment.self, #"""
        {"id":42,"receiptNo":"BP-000042","role":"pilot","kind":"parcel","requestId":7,"bookingId":null,"rideId":null,
         "amountPaise":14200,"commissionPaise":1420,"netPaise":12780,"method":"upi_qr","status":"due","note":null,
         "createdAt":"2026-12-19T10:00:00Z","collectedAt":null,"from":"Sanand bus stand","to":"GIDC gate 2",
         "tripAt":"2026-12-19T09:40:00Z","pilotName":"Vikram Patel","payerName":"Asha Shah",
         "vehicle":{"description":"Green Bajaj RE","registration":"GJ01AB1234"}}
        """#)
        XCTAssertEqual(p.id, 42)
        XCTAssertEqual(p.receiptNo, "BP-000042")
        XCTAssertEqual(p.role, "pilot")
        XCTAssertEqual(p.requestId, 7)
        XCTAssertNil(p.bookingId)
        XCTAssertEqual(p.amountPaise, 14200)
        XCTAssertEqual(p.commissionPaise, 1420)
        XCTAssertEqual(p.netPaise, 12780)
        XCTAssertTrue(p.isDue)
        XCTAssertNil(p.collectedAt)
        XCTAssertEqual(p.vehicleDescription, "Green Bajaj RE")
        XCTAssertEqual(p.vehicleRegistration, "GJ01AB1234")
    }

    func testParsesPassengerRefund() throws {
        let p = try decode(Payment.self, #"""
        {"id":5,"receiptNo":"BP-000005","role":"payer","kind":"ride","requestId":3,"amountPaise":9000,
         "method":"cash","status":"refunded","note":"Pilot took a longer route","createdAt":"2026-12-18T08:00:00Z",
         "collectedAt":"2026-12-18T08:30:00Z","vehicle":null}
        """#)
        XCTAssertNil(p.commissionPaise)
        XCTAssertNil(p.netPaise)
        XCTAssertFalse(p.isDue)
        XCTAssertEqual(p.note, "Pilot took a longer route")
        XCTAssertEqual(p.collectedAt, date("2026-12-18T08:30:00Z"))
        XCTAssertNil(p.vehicleDescription)
        XCTAssertThrowsError(try decode(Payment.self, #"{"receiptNo":"BP-000001"}"#)) // no id: dropped
    }

    func testEarningsDefaultToZero() throws {
        let e = try decode(Earnings.self, #"""
        {"today":{"trips":3,"grossPaise":30000,"commissionPaise":3000,"netPaise":27000,"cashPaise":20000,"upiPaise":10000,"dueCount":1,"duePaise":9000,"refundedPaise":0}}
        """#)
        XCTAssertEqual(e.today.trips, 3)
        XCTAssertEqual(e.today.netPaise, 27000)
        XCTAssertEqual(e.today.duePaise, 9000)
        XCTAssertEqual(e.week.trips, 0)
        XCTAssertEqual(e.month.netPaise, 0)
    }

    func testUpiQrIsASampleUnlessTheServerSaysOtherwise() throws {
        XCTAssertTrue(try decode(UpiQr.self, #"{"uri":"upi://pay?pa=x","upiId":"x","payeeName":"P","amountPaise":100}"#).sample)
        XCTAssertFalse(try decode(UpiQr.self, #"{"uri":"upi://pay?pa=x","sample":false}"#).sample)
        XCTAssertNotNil(QrCode.image("upi://pay?pa=sample@upi&am=142.00"))
    }

    func testPaymentLabels() {
        XCTAssertEqual(PaymentRules.statusLabel("due"), "To pay")
        XCTAssertEqual(PaymentRules.pilotStatusLabel("due"), "To collect")
        XCTAssertEqual(PaymentRules.pilotStatusLabel("collected"), "Paid")
        XCTAssertEqual(PaymentRules.statusLabel("refunded"), "Refunded")
        XCTAssertEqual(PaymentRules.statusLabel("disputed"), "Being checked")
        XCTAssertEqual(PaymentRules.methodLabel("upi_qr"), "UPI")
        XCTAssertEqual(PaymentRules.methodLabel("cash"), "Cash")
        XCTAssertEqual(PaymentRules.kindLabel("parcel"), "Parcel")
        XCTAssertEqual(PaymentRules.kindLabel("shared"), "Shared ride")
    }

    func testPaymentPushIsKept() {
        let e = MobilityPushEvent(userInfo: ["type": "payment", "payment_id": "42", "request_id": "7"])
        XCTAssertEqual(e?.type, "payment")
        XCTAssertEqual(e?.requestId, 7)
    }

    // MARK: Parcels and chat

    func testWeightAndReceiverChecks() {
        XCTAssertEqual(ParcelRules.weight("1,5"), 1.5)
        XCTAssertNil(ParcelRules.weight("0"))
        XCTAssertNil(ParcelRules.weight("51"))
        XCTAssertNil(ParcelRules.weight("abc"))
        XCTAssertEqual(ParcelRules.kgLabel(3), "3 kg")
        XCTAssertEqual(ParcelRules.kgLabel(1.5), "1.5 kg")
        XCTAssertEqual(ParcelRules.receiverProblem(name: " ", phone: "9876543210", contents: "Docs"), "Add the receiver's name.")
        XCTAssertEqual(ParcelRules.receiverProblem(name: "Ravi", phone: "123", contents: "Docs"), "Add the receiver's 10-digit mobile number.")
        XCTAssertEqual(ParcelRules.receiverProblem(name: "Ravi", phone: "9876543210", contents: ""), "Say what's in the parcel.")
        XCTAssertNil(ParcelRules.receiverProblem(name: "Ravi", phone: "9876543210", contents: "Docs"))
    }

    func testParsesParcelAndPayment() throws {
        let r = try decode(QuickRequest.self, #"""
        {"id":34,"kind":"parcel","status":"completed","pickup":{"name":"A","lat":23.0,"lng":72.5},"drop":{"name":"B"},
         "vehicleType":"auto","farePaise":14200,"totalPaise":14200,"paymentMethod":"cash","isRequester":true,
         "parcel":{"receiverName":"Ravi Desai","receiverPhone":"+919876543210","receiverEmail":null,"size":"medium","weightKg":3,
           "contents":"Documents","notes":null,"pickupPhoto":true,"deliveryPhoto":true},
         "payment":{"id":9,"amountPaise":14200,"method":"cash","status":"collected","collectedAt":"2026-12-18T10:00:00Z"}}
        """#)
        XCTAssertTrue(r.isParcel)
        XCTAssertEqual(r.parcel?.size, .medium)
        XCTAssertEqual(r.parcel?.weightKg, 3)
        XCTAssertEqual(r.parcel?.deliveryPhoto, true)
        XCTAssertEqual(r.payment?.paid, true)
        XCTAssertEqual(ParcelRules.senderStatus(r), "Delivered")
        XCTAssertEqual(ParcelRules.pilotStatus(r), "Delivered")
        let ride = try decode(QuickRequest.self, #"{"id":1,"status":"in_progress","pickup":{},"drop":{}}"#)
        XCTAssertFalse(ride.isParcel)
        XCTAssertNil(ride.parcel)
        XCTAssertNil(ride.payment)
    }

    func testShareTextHasTheCodeAndTheLink() {
        let t = ParcelRules.shareText(receiverName: "Ravi Desai", trackURL: "https://x.test/track/parcel/abc#code=1234", code: "1234")
        XCTAssertTrue(t.hasPrefix("Hi Ravi,"))
        XCTAssertTrue(t.contains("delivery code when it arrives: 1234"))
        XCTAssertTrue(t.hasSuffix("https://x.test/track/parcel/abc#code=1234"))
    }

    func testParsesChat() throws {
        let c = try decode(Chat.self, #"""
        {"threadId":5,"closedAt":null,"open":true,
         "participants":[{"name":"Meera","role":"sender","me":true},{"name":"Vikram","role":"pilot","me":false}],
         "messages":[{"id":11,"mine":true,"senderName":"Meera","kind":"text","body":"Gate 2","lat":null,"lng":null,"createdAt":"2026-12-18T10:00:00Z"},
           {"id":12,"mine":false,"senderName":"Vikram","kind":"location","body":null,"lat":23.02,"lng":72.57,"createdAt":"2026-12-18T10:01:00Z"}]}
        """#)
        XCTAssertEqual(c.title, "Vikram")
        XCTAssertTrue(c.open)
        XCTAssertEqual(c.messages.count, 2)
        XCTAssertEqual(c.messages[1].lat, 23.02)
        XCTAssertFalse(c.messages[1].mine)
        XCTAssertEqual(ChatTarget(quick: true, id: 4).path, "mobility/requests/4/chat")
        XCTAssertEqual(ChatTarget(quick: false, id: 7).path, "mobility/rides/7/chat")
    }

    func testMergeKeepsOrderWithoutDuplicates() {
        func m(_ id: Int64) -> ChatMessage {
            ChatMessage(id: id, mine: false, senderName: "A", kind: "text", body: "\(id)", lat: nil, lng: nil, createdAt: nil)
        }
        XCTAssertEqual(ChatRules.merge([m(1), m(2)], [m(2), m(4), m(3)]).map(\.id), [1, 2, 3, 4])
        XCTAssertEqual(ChatRules.quickReplies.count, 6)
    }

    func testChatPushCarriesRideOrThread() {
        let e = MobilityPushEvent(userInfo: ["type": "message", "thread_id": "5", "ride_id": "77"])
        XCTAssertEqual(e?.rideId, 77)
        XCTAssertEqual(e?.threadId, 5)
        XCTAssertNil(e?.requestId)
    }

    func testCodesAreKeptPerTripAndClearedTogether() {
        RideCodeStore.clear()
        RideCodeStore.save(request: 901, code: "1234")
        RideCodeStore.saveDrop(901, code: "5678")
        RideCodeStore.saveTrack(901, url: "https://x.test/t#code=5678")
        RideCodeStore.save(booking: 902, code: "4321")
        XCTAssertEqual(RideCodeStore.load(request: 901), "1234")
        XCTAssertEqual(RideCodeStore.load(booking: 902), "4321")
        XCTAssertNil(RideCodeStore.load(booking: 901)) // booking and request codes are kept apart
        RideCodeStore.forgetParcel(901)
        XCTAssertNil(RideCodeStore.loadDrop(901))
        XCTAssertNil(RideCodeStore.loadTrack(901))
        RideCodeStore.clear()
        XCTAssertNil(RideCodeStore.load(request: 901))
        XCTAssertNil(RideCodeStore.load(booking: 902))
    }
}
