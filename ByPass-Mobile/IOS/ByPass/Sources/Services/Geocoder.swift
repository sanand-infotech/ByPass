import CoreLocation

/// Turns a pickup or drop-off address into a map coordinate using Apple's geocoder, and back.
enum Geocoder {
    static func coordinate(for address: String) async -> CLLocationCoordinate2D? {
        await withCheckedContinuation { continuation in
            CLGeocoder().geocodeAddressString(address) { placemarks, _ in
                continuation.resume(returning: placemarks?.first?.location?.coordinate)
            }
        }
    }

    /// A short street address for a position, e.g. "1450 Market St, San Francisco". Nil when offline.
    static func address(for coordinate: CLLocationCoordinate2D) async -> String? {
        let location = CLLocation(latitude: coordinate.latitude, longitude: coordinate.longitude)
        return await withCheckedContinuation { continuation in
            CLGeocoder().reverseGeocodeLocation(location) { placemarks, _ in
                guard let place = placemarks?.first else { return continuation.resume(returning: nil) }
                let street = [place.subThoroughfare, place.thoroughfare].compactMap { $0 }.joined(separator: " ")
                let parts = [street.isEmpty ? place.name : street, place.locality, place.administrativeArea]
                    .compactMap { $0 }
                    .filter { !$0.isEmpty }
                continuation.resume(returning: parts.isEmpty ? nil : parts.joined(separator: ", "))
            }
        }
    }
}

/// Gets one accurate position, then stops. Used for pull-out and pull-in.
@MainActor
final class OneShotLocation: NSObject, CLLocationManagerDelegate {
    enum Failure: Error, Equatable { case denied, unavailable }

    private let manager = CLLocationManager()
    private var best: CLLocation?
    private var authContinuation: CheckedContinuation<Void, Never>?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    var isDenied: Bool {
        let status = manager.authorizationStatus
        return status == .denied || status == .restricted
    }

    /// Waits up to `timeout` for a fix within 50 m (or the best one seen). Asks for permission if needed.
    func fix(timeout: TimeInterval = 12) async -> Result<CLLocation, Failure> {
        if manager.authorizationStatus == .notDetermined {
            await withCheckedContinuation { continuation in
                authContinuation = continuation
                manager.requestWhenInUseAuthorization()
            }
        }
        if isDenied { return .failure(.denied) }

        best = nil
        manager.startUpdatingLocation()
        defer { manager.stopUpdatingLocation() }
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if let best, best.horizontalAccuracy <= 50, abs(best.timestamp.timeIntervalSinceNow) < 20 { return .success(best) }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        if let best, best.horizontalAccuracy <= 200 { return .success(best) }
        if let last = manager.location, abs(last.timestamp.timeIntervalSinceNow) < 120 { return .success(last) }
        return .failure(.unavailable)
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last, location.horizontalAccuracy >= 0 else { return }
        Task { @MainActor in
            if self.best == nil || location.horizontalAccuracy < (self.best?.horizontalAccuracy ?? .infinity) {
                self.best = location
            }
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            guard status != .notDetermined, let continuation = self.authContinuation else { return }
            self.authContinuation = nil
            continuation.resume()
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}
