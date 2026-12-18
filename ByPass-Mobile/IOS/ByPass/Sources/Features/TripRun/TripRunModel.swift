import CoreLocation
import Foundation
import Observation

/// Runs one trip step by step, the way the Flutter `TripPage` does:
/// 1. Head to pickup (status `started`, opens navigation, starts GPS breadcrumbs)
/// 2. Passenger picked up (status `pickedUp`, optional note)
/// 3. Head to drop-off (status `dropping`, opens navigation)
/// 4. Drop-off: passenger signs, the measured route is confirmed, and the leg is closed
///    (`completed`, or `droppedOff` after the outbound leg of a round trip).
/// After a completed trip the driver can leave feedback.
@MainActor
@Observable
final class TripRunModel {
    enum Step: Int, CaseIterable, Identifiable {
        case toPickup = 1, pickup, toDropOff, dropOff
        var id: Int { rawValue }
    }

    enum Outcome: Equatable {
        /// Trip fully completed: show the feedback screen.
        case completed
        /// Outbound leg of a round trip closed: the return leg is next.
        case returnLegReady
        /// The passenger didn't show up: the portal cancelled the trip.
        case noShow
    }

    private(set) var trip: Trip
    private(set) var step: Step
    private(set) var isBusy = false
    var errorMessage: String?
    private(set) var outcome: Outcome?
    /// Measured miles for the leg being closed, shown before the driver confirms.
    private(set) var measuredMiles: Double?
    private(set) var measuredPoints = 0
    /// After a no-show: the org's rule cancelled the return leg too.
    private(set) var noShowReturnCancelled = false

    let plan: TripCompletionPlan
    private let backend: any TripRunBackend
    private let recorder: TripRouteRecorder

    init(trip: Trip, backend: any TripRunBackend) {
        self.trip = trip
        self.backend = backend
        self.plan = TripCompletionPlan(trip: trip)
        self.step = Self.step(for: trip)
        self.recorder = TripRouteRecorder(tripId: trip.id, backend: backend)
    }

    /// Resuming a trip that is already under way: keep recording the route. Called once the run screen is on
    /// screen, not in `init`: starting location services (and reading the authorization status) on the tap
    /// itself blocked the main thread while the screen was opening.
    func resumeRecordingIfUnderWay() {
        if trip.tripStatus == .started || trip.tripStatus == .pickedUp || trip.tripStatus == .dropping {
            recorder.start()
        }
    }

    /// How the distance of the closing leg was measured.
    enum DistanceSource: Equatable {
        /// Recorded GPS path from pickup to the final drop-off position.
        case gps
        /// Too few GPS points: Apple Maps driving distance from the pickup to the final position.
        case roadEstimate
        /// Nothing to measure from.
        case unavailable
    }

    private(set) var distanceSource: DistanceSource = .unavailable
    /// True when the driver's position at drop-off was captured and saved to the route.
    private(set) var finalPositionCaptured = false

    /// Where to resume, from the stored status (Flutter keeps the same order of steps).
    static func step(for trip: Trip) -> Step {
        switch trip.tripStatus {
        case .started: .pickup
        case .pickedUp: .toDropOff
        case .dropping: .dropOff
        default: .toPickup
        }
    }

    // MARK: Addresses

    /// The return leg of a single-row round trip runs in reverse: from the appointment back home.
    private var reversesAddresses: Bool {
        plan.isReturnPhase && trip.apptCompleted && !(trip.tripNumber ?? "").uppercased().hasSuffix("B")
            && (trip.tripWay ?? "").lowercased() != "return"
    }

    var pickupAddress: String {
        let address = reversesAddresses ? trip.dropOffAddress?.singleLine : trip.pickUpAddress?.singleLine
        return address.flatMap { $0.isEmpty ? nil : $0 } ?? (reversesAddresses ? trip.destinationName : nil) ?? "Pickup address not set"
    }

    var dropOffAddress: String {
        let address = reversesAddresses ? trip.pickUpAddress?.singleLine : trip.dropOffAddress?.singleLine
        return address.flatMap { $0.isEmpty ? nil : $0 } ?? (reversesAddresses ? nil : trip.destinationName) ?? "Drop-off address not set"
    }

    var legTitle: String {
        if plan.isReturnPhase { return "Return trip" }
        if plan.isAppointmentPhase { return "To appointment" }
        return "One-way trip"
    }

    /// Stored coordinate of this leg's pickup or drop-off, if the trip has one.
    private func legCoordinate(pickup: Bool) -> (latitude: Double, longitude: Double)? {
        let latLon = reversesAddresses
            ? (pickup ? trip.dropLatLong : trip.pickupLatLong)
            : (pickup ? trip.pickupLatLong : trip.dropLatLong)
        return Trip.coordinate(from: latLon)
    }

    /// What "Get directions" navigates to for this leg's pickup or drop-off: the address text when it has a
    /// street, else the stored coordinate, else the destination name (see `Directions.destination`).
    func navigationDestination(toPickup: Bool) -> String? {
        // Same leg swap as `pickupAddress` / `dropOffAddress`.
        let fromPickupSide = toPickup != reversesAddresses
        return Directions.destination(
            address: fromPickupSide ? trip.pickUpAddress : trip.dropOffAddress,
            latLon: fromPickupSide ? trip.pickupLatLong : trip.dropLatLong,
            fallbackName: fromPickupSide ? nil : trip.destinationName
        )
    }

    /// Apple Maps driving directions for this leg, or nil when the stop has no address or coordinate.
    func navigationURL(toPickup: Bool) -> URL? {
        navigationDestination(toPickup: toPickup).map(Directions.appleMapsURL(destination:))
    }

    // MARK: Steps

    /// Step 1: mark the trip started and begin recording the route.
    func headToPickup() async -> Bool {
        let ok = await save(status: .started, events: ("Started- \(trip.passengerName)", "Pick up- \(trip.passengerName)"))
        if ok {
            recorder.start()
            step = .pickup
        }
        return ok
    }

    /// Step 2: passenger is on board. Stamps the pickup time of the current leg.
    func confirmPickup(note: String) async {
        // Mark where the passenger got in: the measured leg starts at this point.
        isBusy = true
        if let fix = await recorder.currentFix(timeout: 6) {
            await recorder.save(fix)
        }
        isBusy = false

        var times = trip.actualTime
        let now = Self.timestamp()
        if trip.apptCompleted {
            times.returnLeg.pickup = now
        } else {
            times.pickup.pickup = now
        }
        var patch = TripPatch(tripStatus: .pickedUp, apptCompleted: trip.apptCompleted, actualTime: times)
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            if trip.apptCompleted { patch.returnPickupComment = trimmed } else { patch.pickupComment = trimmed }
        }
        let ok = await save(patch, events: ("Picked Up- \(trip.passengerName)", "Reach at Destination- \(trip.passengerName)"))
        if ok {
            trip.actualTime = times
            if !trimmed.isEmpty {
                if trip.apptCompleted { trip.returnPickupComment = trimmed } else { trip.pickupComment = trimmed }
            }
            step = .toDropOff
        }
    }

    /// A no-show is marked at the pickup, once the driver has arrived and before the passenger is on board.
    var canMarkNoShow: Bool {
        outcome == nil && step == .pickup && trip.tripStatus?.isFinal == false
    }

    /// The passenger didn't show up. The portal cancels the trip, records the no-show and applies the org's rule
    /// for the return leg; the run then ends.
    @discardableResult
    func markNoShow(note: String) async -> Bool {
        guard canMarkNoShow else { return false }
        isBusy = true
        errorMessage = nil
        let returnCancelled: Bool
        do {
            returnCancelled = try await backend.markNoShow(tripId: trip.id, note: note)
        } catch {
            #if DEBUG
            print("[trip-run] no-show failed: \(error)")
            #endif
            isBusy = false
            errorMessage = NoShowResult.errorMessage(error)
            return false
        }
        isBusy = false
        recorder.stop()
        noShowReturnCancelled = returnCancelled
        trip.tripStatus = .cancelled
        outcome = .noShow
        let backend = backend
        let name = trip.passengerName
        Task.detached {
            try? await backend.setDriverEvents(last: "No Show- \(name)", next: "No upcoming trips")
        }
        return true
    }

    /// Step 3: heading to the drop-off.
    func headToDropOff() async -> Bool {
        let ok = await save(status: .dropping, events: ("Heading to Drop Off- \(trip.passengerName)", "Reach at Destination- \(trip.passengerName)"))
        if ok {
            recorder.start()
            step = .dropOff
        }
        return ok
    }

    /// When the passenger got in on the leg being closed, from `actual_time`.
    private var legStart: Date? {
        let stamp = plan.completesReturnLeg ? trip.actualTime.returnLeg.pickup : trip.actualTime.pickup.pickup
        return BackendDate.parse(stamp)
    }

    /// Step 4a: capture where the driver is now (the drop-off) and measure the distance driven with the
    /// passenger, from pickup to this final position.
    ///
    /// Unlike the Flutter preview, which sums every breadcrumb of the trip (including the drive to the
    /// pickup and, on a return leg, the outbound leg), only the points recorded since this leg's pickup count.
    func measureRoute() async {
        isBusy = true
        defer { isBusy = false }

        // 1. Final position: the driver's location at drop-off, saved as the last point of the route.
        let finalFix = await recorder.currentFix(timeout: 10)
        if let finalFix {
            await recorder.save(finalFix)
        }
        finalPositionCaptured = finalFix != nil
        await recorder.flush()

        // 2. The points of this leg only.
        let allPoints = (try? await backend.routePoints(tripId: trip.id)) ?? []
        var legPoints = allPoints
        if let legStart {
            // Small margin for the difference between the phone clock and the server clock.
            let from = legStart.addingTimeInterval(-20)
            let filtered = allPoints.filter { ($0.recordedAt ?? .distantFuture) >= from }
            if !filtered.isEmpty { legPoints = filtered }
        }
        if let finalFix, legPoints.last.map({ $0.latitude != finalFix.coordinate.latitude || $0.longitude != finalFix.coordinate.longitude }) ?? true {
            legPoints.append(RoutePoint(latitude: finalFix.coordinate.latitude, longitude: finalFix.coordinate.longitude, recordedAt: finalFix.timestamp))
        }
        measuredPoints = legPoints.count

        // 3. Distance along the recorded path; with too few points, the road distance from pickup to here.
        if legPoints.count >= 3 {
            measuredMiles = RouteDistance.miles(along: legPoints)
            distanceSource = .gps
            return
        }
        let start = legPoints.first.flatMap { legPoints.count > 1 ? $0 : nil }
            ?? legCoordinate(pickup: true).map { RoutePoint(latitude: $0.latitude, longitude: $0.longitude) }
        let end = finalFix.map { RoutePoint(latitude: $0.coordinate.latitude, longitude: $0.coordinate.longitude) }
            ?? legCoordinate(pickup: false).map { RoutePoint(latitude: $0.latitude, longitude: $0.longitude) }
        // A stored pin in the wrong place (another country) must never turn into hundreds of paid miles.
        if let start, let end, let road = await RouteDistance.drivingMiles(from: start, to: end), road <= maxRoadEstimateMiles {
            measuredMiles = road
            distanceSource = .roadEstimate
        } else {
            measuredMiles = RouteDistance.miles(along: legPoints)
            distanceSource = legPoints.count >= 2 ? .gps : .unavailable
        }
    }

    /// Step 4b: close the leg with the passenger's signature and the measured miles.
    func finish(signature png: Data, note: String) async {
        let miles = measuredMiles ?? 0
        let now = Self.timestamp()

        var times = trip.actualTime
        if plan.completesPickupLeg {
            times.pickup.drop = now
        }
        if plan.completesReturnLeg {
            times.returnLeg.pickup = times.returnLeg.pickup ?? now
            times.returnLeg.drop = now
        }

        var mileage = trip.mileage
        if plan.completesPickupLeg { mileage.pickup.milesCovered = miles }
        if plan.completesReturnLeg { mileage.returnLeg.milesCovered = miles }

        var stamps = trip.signatureTimestamp
        let bytes = [UInt8](png)
        var patch = TripPatch(
            tripStatus: plan.nextStatus,
            apptCompleted: plan.isAppointmentPhase,
            actualTime: times,
            mileage: mileage
        )
        // Signature and note go to the same columns the Flutter app uses for each leg.
        if plan.isAppointmentPhase {
            patch.apptSign = bytes
            stamps.pickup = now
        } else {
            patch.returnSign = bytes
            stamps.returnLeg = now
        }
        patch.signatureTimestamp = stamps
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            if plan.isAppointmentPhase { patch.dropOffComment = trimmed } else { patch.returnDropOffComment = trimmed }
        }

        let events: (String, String) = plan.isAppointmentPhase
            ? ("Appointment Completed- \(trip.passengerName)", "Return Trip- \(trip.passengerName)")
            : (plan.isOneWayTrip
                ? ("Trip Completed- \(trip.passengerName)", "No upcoming trips")
                : ("Return Trip Completed- \(trip.passengerName)", "No upcoming trips"))

        // A copy in Storage as well, like Flutter. The database column is the record, so a failed upload does not stop the trip.
        let leg = plan.isAppointmentPhase ? "appt" : "return"
        let path = "trip_\(trip.id)_\(leg)_signature_\(Int(Date().timeIntervalSince1970 * 1000)).png"
        try? await backend.uploadSignature(path: path, png: png)

        guard await save(patch, events: events) else { return }
        recorder.stop()
        trip.tripStatus = plan.nextStatus
        trip.apptCompleted = plan.isAppointmentPhase
        trip.actualTime = times
        trip.mileage = mileage
        trip.signatureTimestamp = stamps
        outcome = plan.nextStatus == .completed ? .completed : .returnLegReady
    }

    func sendFeedback(rating: Int, text: String) async -> Bool {
        isBusy = true
        defer { isBusy = false }
        do {
            try await backend.saveFeedback(tripId: trip.id, rating: Double(rating), text: text.trimmingCharacters(in: .whitespacesAndNewlines))
            return true
        } catch {
            errorMessage = "Could not send your feedback. Check your connection and try again."
            return false
        }
    }

    /// Stops GPS recording when the screen closes before the trip is finished.
    func pause() {
        recorder.stop()
    }

    // MARK: Saving

    private func save(status: TripStatus, events: (String, String)) async -> Bool {
        await save(TripPatch(tripStatus: status, apptCompleted: trip.apptCompleted, actualTime: trip.actualTime), events: events)
    }

    private func save(_ patch: TripPatch, events: (String, String)) async -> Bool {
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }
        do {
            try await backend.update(tripId: trip.id, with: patch)
        } catch {
            #if DEBUG
            print("[trip-run] update failed: \(error)")
            #endif
            errorMessage = "Could not update the trip. Check your connection and try again."
            return false
        }
        trip.tripStatus = patch.tripStatus
        let backend = backend
        let tripId = trip.id
        let passengerId = trip.passengers?.users?.id
        // Driver events and the passenger notification are side effects; they never block the trip.
        Task.detached {
            try? await backend.setDriverEvents(last: events.0, next: events.1)
            if let passengerId, let content = TripNotification.content(for: patch.tripStatus) {
                await backend.notifyPassenger(userId: passengerId, title: content.title, message: content.message, tripId: tripId)
            }
        }
        return true
    }

    static func timestamp(_ date: Date = Date()) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }
}

/// Records GPS breadcrumbs to `trip_routes` while a trip is under way, including when the driver
/// switches to Maps for navigation (background location is enabled for the app).
@MainActor
final class TripRouteRecorder: NSObject, CLLocationManagerDelegate {
    private let tripId: Int64
    private let backend: any TripRunBackend
    private let manager = CLLocationManager()
    private var lastSent: CLLocation?
    /// Newest usable fix, whether or not it was sent.
    private var latest: CLLocation?
    private var pending: [Task<Void, Never>] = []
    private(set) var isRecording = false

    /// A point is stored every 5 seconds or 20 metres, whichever comes later: enough for an accurate
    /// distance without flooding the table (Flutter stores every location change).
    private let minimumInterval: TimeInterval = 5
    private let minimumDistance: CLLocationDistance = 20

    init(tripId: Int64, backend: any TripRunBackend) {
        self.tripId = tripId
        self.backend = backend
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 10
        manager.activityType = .automotiveNavigation
    }

    func start() {
        guard !isRecording else { return }
        isRecording = true
        switch manager.authorizationStatus {
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        case .denied, .restricted:
            return
        default:
            break
        }
        if manager.authorizationStatus == .authorizedAlways {
            manager.allowsBackgroundLocationUpdates = true
            manager.pausesLocationUpdatesAutomatically = false
            manager.showsBackgroundLocationIndicator = true
        }
        manager.startUpdatingLocation()
    }

    func stop() {
        guard isRecording else { return }
        isRecording = false
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    /// Waits for breadcrumbs that are still being sent.
    func flush() async {
        let tasks = pending
        pending.removeAll()
        for task in tasks { await task.value }
    }

    /// A fresh fix of where the driver is now. Uses the newest fix if it is recent and accurate,
    /// otherwise turns on GPS and waits up to `timeout` seconds. Nil when no fix arrives in time.
    func currentFix(timeout: TimeInterval = 10) async -> CLLocation? {
        if let fix = latest, Self.isFresh(fix) { return fix }
        let status = manager.authorizationStatus
        guard status == .authorizedWhenInUse || status == .authorizedAlways else { return latest }
        let wasRecording = isRecording
        if !wasRecording { manager.startUpdatingLocation() }
        defer { if !wasRecording { manager.stopUpdatingLocation() } }
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if let fix = latest, Self.isFresh(fix) { return fix }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return latest
    }

    /// Saves this exact point now (pickup and final drop-off positions), bypassing the time and distance throttle.
    func save(_ location: CLLocation) async {
        lastSent = location
        try? await backend.addRoutePoint(tripId: tripId, latitude: location.coordinate.latitude, longitude: location.coordinate.longitude)
    }

    private static func isFresh(_ location: CLLocation) -> Bool {
        abs(location.timestamp.timeIntervalSinceNow) <= 15 && location.horizontalAccuracy >= 0 && location.horizontalAccuracy <= 65
    }

    private func record(_ location: CLLocation) {
        if location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 100 {
            latest = location
        }
        guard isRecording, location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 100 else { return }
        if let last = lastSent {
            guard location.timestamp.timeIntervalSince(last.timestamp) >= minimumInterval,
                  location.distance(from: last) >= minimumDistance else { return }
        }
        lastSent = location
        let backend = backend
        let tripId = tripId
        let lat = location.coordinate.latitude
        let lon = location.coordinate.longitude
        // Only recent uploads can still be in flight; keep the list short on long trips.
        if pending.count >= 20 { pending.removeFirst(pending.count - 19) }
        pending.append(Task {
            try? await backend.addRoutePoint(tripId: tripId, latitude: lat, longitude: lon)
        })
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        Task { @MainActor [weak self] in
            for location in locations { self?.record(location) }
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor [weak self] in
            guard let self, self.isRecording else { return }
            let status = self.manager.authorizationStatus
            if status == .authorizedWhenInUse || status == .authorizedAlways {
                self.manager.startUpdatingLocation()
            }
        }
    }
}

/// Longest believable single leg for a road estimate; beyond it the stored pins are wrong.
private let maxRoadEstimateMiles = 300.0
