import CoreLocation
import Foundation
import Observation

/// Shares the pilot's position with `mobility.ping`. Same rules as Android's `RidePinger`, one reason at a time:
/// - `.sharedRide`: a shared ride is under way; booked passengers see it (every 5 s).
/// - `.online`: waiting for quick-ride requests; dispatch needs a fresh position (every 10 s, the server's
///   `ping_online_s`; a position older than 30 s gets no offers).
/// - `.quickTrip`: on a quick trip; the passenger sees it (every 5 s).
///
/// App-wide, so it keeps going when the pilot leaves the screen, and in the background (location background mode,
/// blue indicator). Stopped on sign-out.
@MainActor
@Observable
final class MobilityPinger: NSObject, CLLocationManagerDelegate {
    static let shared = MobilityPinger()

    enum Reason: Equatable {
        case sharedRide(Int64)
        case online
        case quickTrip(Int64)

        var interval: TimeInterval { self == .online ? 10 : 5 }
    }

    private(set) var reason: Reason?
    /// The latest fix, for the pilot's own dot on the trip map.
    private(set) var latest: CLLocation?

    /// The shared ride whose position is being shared, or nil.
    var sharedRideId: Int64? {
        if case .sharedRide(let id) = reason { return id }
        return nil
    }

    @ObservationIgnored private let manager = CLLocationManager()
    @ObservationIgnored private var api: MobilityAPI?
    @ObservationIgnored private var heartbeat: Task<Void, Never>?
    @ObservationIgnored private var lastSent: Date = .distantPast
    @ObservationIgnored private var permissionWaiters: [CheckedContinuation<Bool, Never>] = []

    override private init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 10
        manager.activityType = .automotiveNavigation
        manager.pausesLocationUpdatesAutomatically = false
    }

    var hasPermission: Bool {
        [.authorizedWhenInUse, .authorizedAlways].contains(manager.authorizationStatus)
    }

    /// Asks for location if it hasn't been asked yet. True when the app may use it.
    func requestPermission() async -> Bool {
        switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: return true
        case .denied, .restricted: return false
        default:
            return await withCheckedContinuation { continuation in
                permissionWaiters.append(continuation)
                manager.requestWhenInUseAuthorization()
            }
        }
    }

    /// One fix for "Use my current location" and "Share location": the last one if fresh, else waits up to 10 s.
    func currentLocation() async -> CLLocation? {
        guard await requestPermission() else { return nil }
        if let l = manager.location, l.timestamp.timeIntervalSinceNow > -30 { return l }
        manager.requestLocation()
        for _ in 0..<20 {
            try? await Task.sleep(for: .milliseconds(500))
            if let l = manager.location, l.timestamp.timeIntervalSinceNow > -30 { return l }
        }
        return manager.location
    }

    /// Starts sharing for `reason`. False without location permission (the caller shows why).
    @discardableResult
    func start(_ reason: Reason, api: MobilityAPI?) async -> Bool {
        guard let api else { return false }
        if self.reason == reason, heartbeat != nil { return true }
        guard await requestPermission() else { return false }
        self.api = api
        self.reason = reason
        lastSent = .now
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
        heartbeat?.cancel()
        heartbeat = Task { [weak self] in
            // `ping` ignores fixes closer than 2 s apart, and going online has just touched the row.
            try? await Task.sleep(for: .milliseconds(2_500))
            await self?.sendLatest(force: true)
            // The location service only reports after 10 m of movement, so a pilot waiting at a stand gets no new
            // fixes. Re-send the last one on time, or dispatch treats them as gone after 30 s.
            while !Task.isCancelled {
                let interval = self?.reason?.interval ?? 10
                try? await Task.sleep(for: .seconds(interval))
                await self?.sendLatest(force: false)
            }
        }
        return true
    }

    /// Stops everything (sign-out).
    func stop() {
        heartbeat?.cancel()
        heartbeat = nil
        reason = nil
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }

    /// Stops only shared-ride sharing; quick-ride sharing keeps going.
    func stopSharedRide() {
        if case .sharedRide = reason { stop() }
    }

    /// Stops only quick-ride sharing (the pilot went offline).
    func stopQuick() {
        switch reason {
        case .online, .quickTrip: stop()
        default: break
        }
    }

    private func sendLatest(force: Bool) async {
        guard let reason, let fix = latest ?? manager.location else { return }
        if !force, Date.now.timeIntervalSince(lastSent) < reason.interval - 0.5 { return }
        lastSent = .now
        do {
            try await api?.ping(
                lat: fix.coordinate.latitude,
                lng: fix.coordinate.longitude,
                heading: fix.course >= 0 ? Int(fix.course) % 360 : nil,
                speedKmh: fix.speed >= 0 ? fix.speed * 3.6 : nil,
                accuracyM: fix.horizontalAccuracy >= 0 ? fix.horizontalAccuracy : nil
            )
        } catch {
            #if DEBUG
            print("[pinger] ping failed: \(error)")
            #endif
        }
    }

    // MARK: CLLocationManagerDelegate

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let fix = locations.last else { return }
        Task { @MainActor in
            self.latest = fix
            await self.sendLatest(force: false)
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            guard status != .notDetermined else { return }
            let granted = status == .authorizedWhenInUse || status == .authorizedAlways
            let waiters = self.permissionWaiters
            self.permissionWaiters.removeAll()
            waiters.forEach { $0.resume(returning: granted) }
        }
    }
}
