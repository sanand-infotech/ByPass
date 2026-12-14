import CoreLocation
import Foundation
import Observation

/// Owns the Driving / On Break state and location reporting.
/// Behaviour matches the Flutter app: location is reported every 10 s or 5 m while driving,
/// and going on break stops reporting and sets `on_break`.
@MainActor
@Observable
final class DrivingController: NSObject, CLLocationManagerDelegate {
    enum Mode: Equatable {
        case onBreak
        case driving
    }

    private(set) var mode: Mode = .onBreak
    private(set) var message: String?

    private let service: DriverStatusService?
    private let manager = CLLocationManager()
    private var pendingStart = false
    private var lastReport: Date = .distantPast
    private let reportInterval: TimeInterval = 10

    init(service: DriverStatusService?) {
        self.service = service
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 5
        manager.activityType = .automotiveNavigation
    }

    func startDriving() {
        // Without a live backend (design mode), only flip the state.
        guard service != nil else {
            mode = .driving
            return
        }
        switch manager.authorizationStatus {
        case .notDetermined:
            pendingStart = true
            manager.requestWhenInUseAuthorization()
        case .denied, .restricted:
            message = "Location is off for Urban Captain. Turn it on in Settings so your office can see your route."
        default:
            beginUpdates()
        }
    }

    func goOnBreak() {
        guard mode == .driving else { return }
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        mode = .onBreak
        message = nil
        guard let service else { return }
        Task { [weak self] in
            do {
                try await service.setOnBreak(true)
            } catch {
                self?.message = "Could not update your break status. Check your connection."
            }
        }
    }

    /// Makes sure the backend says on break when the app starts offline (e.g. the app was closed while online).
    func syncOffline() {
        guard mode == .onBreak, let service else { return }
        Task { try? await service.setOnBreak(true) }
    }

    private func beginUpdates() {
        if manager.authorizationStatus == .authorizedWhenInUse {
            // Background tracking during a shift needs "Always" permission.
            manager.requestAlwaysAuthorization()
        }
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
        mode = .driving
        message = nil
        guard let service else { return }
        Task { [weak self] in
            do {
                try await service.setOnBreak(false)
            } catch {
                self?.message = "Could not update your status. Check your connection."
            }
        }
    }

    private func report(latitude: Double, longitude: Double, speed: Double) {
        guard mode == .driving, let service else { return }
        guard Date().timeIntervalSince(lastReport) >= reportInterval else { return }
        lastReport = Date()
        Task { [weak self] in
            do {
                try await service.report(latitude: latitude, longitude: longitude, speed: speed, onBreak: false)
                // A good report clears an earlier transient error.
                if self?.message != nil { self?.message = nil }
            } catch {
                self?.message = "Location update failed. Retrying with the next fix."
            }
        }
    }

    // MARK: CLLocationManagerDelegate (called on the main thread)

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor [weak self] in
            guard let self, self.pendingStart else { return }
            switch status {
            case .authorizedWhenInUse, .authorizedAlways:
                self.pendingStart = false
                self.beginUpdates()
            case .denied, .restricted:
                self.pendingStart = false
                self.message = "Location is off for Urban Captain. Turn it on in Settings so your office can see your route."
            default:
                break
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let last = locations.last else { return }
        let latitude = last.coordinate.latitude
        let longitude = last.coordinate.longitude
        let speed = max(last.speed, 0)
        Task { @MainActor [weak self] in
            self?.report(latitude: latitude, longitude: longitude, speed: speed)
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor [weak self] in
            self?.message = "GPS signal lost. Move to an open area if this continues."
        }
    }
}
