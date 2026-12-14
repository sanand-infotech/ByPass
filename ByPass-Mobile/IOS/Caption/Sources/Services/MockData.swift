import CoreLocation
import Foundation
import UIKit

/// Sample data for design review, enabled with the launch argument `-mockData`.
/// Compiled out of release builds.
enum MockData {
    static let user = DBUser(
        id: 1, uuid: nil, email: "driver@example.com", name: "Alex Driver",
        userType: "driver", isActive: true, orgId: 1, signature: signaturePNG().map { Int64($0) },
        drivers: [DBDriver(id: 7, bloodGroup: "O+", vehicles: [
            DBVehicle(id: 3, licensePlate: "7ABC123", make: "Toyota", model: "Sienna", vin: "5TDKK3DC8ES123456",
                      name: "Van 12", color: "Silver", year: "2021", capacityType: "Wheelchair accessible",
                      vehicleGroup: "Paratransit", masVehicleType: "Wheelchair van", expiration: "2027-03-31")
        ])],
        mobile: "+1 415 555 0199"
    )

    /// A drawn signature on white, stored the same way as the real column (PNG bytes).
    static func signaturePNG() -> [UInt8] {
        let size = CGSize(width: 600, height: 220)
        let image = UIGraphicsImageRenderer(size: size).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let path = UIBezierPath()
            path.move(to: CGPoint(x: 60, y: 150))
            path.addCurve(to: CGPoint(x: 170, y: 60), controlPoint1: CGPoint(x: 90, y: 40), controlPoint2: CGPoint(x: 140, y: 40))
            path.addCurve(to: CGPoint(x: 220, y: 160), controlPoint1: CGPoint(x: 200, y: 80), controlPoint2: CGPoint(x: 160, y: 190))
            path.addCurve(to: CGPoint(x: 330, y: 90), controlPoint1: CGPoint(x: 260, y: 130), controlPoint2: CGPoint(x: 290, y: 60))
            path.addCurve(to: CGPoint(x: 420, y: 140), controlPoint1: CGPoint(x: 360, y: 120), controlPoint2: CGPoint(x: 380, y: 170))
            path.addCurve(to: CGPoint(x: 540, y: 80), controlPoint1: CGPoint(x: 460, y: 110), controlPoint2: CGPoint(x: 500, y: 70))
            path.move(to: CGPoint(x: 80, y: 180))
            path.addLine(to: CGPoint(x: 520, y: 175))
            path.lineWidth = 5
            path.lineCapStyle = .round
            path.lineJoinStyle = .round
            UIColor.black.setStroke()
            path.stroke()
        }
        return [UInt8](image.pngData() ?? Data())
    }

    /// A stand-in photo for the seeded profile photo in the documents mock.
    @MainActor
    static func samplePhotoPNG() -> Data? {
        let size = CGSize(width: 480, height: 600)
        let image = UIGraphicsImageRenderer(size: size).image { context in
            UIColor(red: 0.85, green: 0.88, blue: 0.93, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIColor(red: 0.55, green: 0.6, blue: 0.7, alpha: 1).setFill()
            UIBezierPath(ovalIn: CGRect(x: 150, y: 120, width: 180, height: 200)).fill()
            UIBezierPath(roundedRect: CGRect(x: 80, y: 360, width: 320, height: 300), cornerRadius: 150).fill()
        }
        return image.pngData()
    }

    /// Fake coordinates around San Francisco, so the map shows pins in design mode.
    static func geocode(_ address: String) async -> CLLocationCoordinate2D? {
        let base = CLLocationCoordinate2D(latitude: 37.7825, longitude: -122.4100)
        let seed = address.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
        let latOffset = Double(seed % 40 - 20) / 1000
        let lonOffset = Double((seed / 40) % 40 - 20) / 1000
        return CLLocationCoordinate2D(latitude: base.latitude + latOffset, longitude: base.longitude + lonOffset)
    }

    static func trips() async throws -> [Trip] {
        try await Task.sleep(nanoseconds: 600_000_000)
        return [
            trip(1, "Maria Gonzalez", .pickedUp, "08:30:00", "1450 Market St", "San Francisco", "CA", "94102", "St. Mary Clinic", "350 Parnassus Ave", "San Francisco", "CA", "94143", wheelchair: true),
            trip(2, "James Carter", .pending, "10:15:00", "77 Geary Blvd", "San Francisco", "CA", "94108", "Dialysis Center", "2200 Post St", "San Francisco", "CA", "94115", wheelchair: false, type: "one"),
            trip(3, "Priya Shah", .droppedOff, "12:45:00", "900 Howard St", "San Francisco", "CA", "94103", "Veterans Hospital", "4150 Clement St", "San Francisco", "CA", "94121", wheelchair: false, apptCompleted: true),
            trip(4, "Tom Nguyen", .started, "15:00:00", "15 Fell St", "San Francisco", "CA", "94102", "Physical Therapy", "1600 Divisadero St", "San Francisco", "CA", "94115", wheelchair: true),
            trip(5, "Lena Brooks", .completed, "07:00:00", "300 Castro St", "San Francisco", "CA", "94114", "Eye Clinic", "1 Daniel Burnham Ct", "San Francisco", "CA", "94109", wheelchair: false, type: "one",
                 mileage: mileage(out: (4.2, 4.6)),
                 actualTime: times(out: ("07:04:00", "07:23:00"))),
            // Round trip, both legs driven. Has a confirmed ledger line in MockTripEarningsBackend.
            trip(6, "Daniel Okafor", .completed, "06:15:00", "2100 Lombard St", "San Francisco", "CA", "94123", "Imaging Center", "1825 4th St", "San Francisco", "CA", "94158", wheelchair: false, apptCompleted: true,
                 returnTime: "07:40:00",
                 mileage: mileage(out: (6.8, 7.3), back: (6.8, 6.5)),
                 actualTime: times(out: ("06:18:00", "06:49:00"), back: ("07:44:00", "08:12:00"))),
            trip(8, "Grace Lee", .cancelled, "11:00:00", "455 Hyde St", "San Francisco", "CA", "94109", "Pharmacy Pickup", "3 Embarcadero Ctr", "San Francisco", "CA", "94111", wheelchair: false, type: "one"),
        ]
    }

    /// Finished trips for Trip history and Earnings: today's finished trips plus last week's, so every
    /// settlement state shows: paid with a transaction ID (31), unsettled (32), in an early request (33).
    static func historyTrips() async throws -> [Trip] {
        let todays = try await trips().filter { $0.tripStatus?.isFinal == true }
        return todays + [
            trip(31, "Marcus Lee", .completed, "09:10:00", "1 Ferry Building", "San Francisco", "CA", "94111", "UCSF Mission Bay", "1825 4th St", "San Francisco", "CA", "94158", wheelchair: false, type: "one",
                 mileage: mileage(out: (3.9, 4.1)), daysAgo: 9),
            trip(32, "Sofia Ramirez", .completed, "14:20:00", "2400 Mission St", "San Francisco", "CA", "94110", "Dialysis Center", "2200 Post St", "San Francisco", "CA", "94115", wheelchair: true, type: "one",
                 mileage: mileage(out: (5.6, 5.9)), daysAgo: 2),
            trip(33, "Henry Wu", .completed, "10:05:00", "600 Montgomery St", "San Francisco", "CA", "94111", "Kaiser Permanente", "2425 Geary Blvd", "San Francisco", "CA", "94115", wheelchair: false, type: "one",
                 mileage: mileage(out: (7.2, 7.5)), daysAgo: 3),
        ]
    }

    /// Trips other drivers declined, for the Open trips tab.
    static func openTrips() -> [OpenTrip] {
        [
            OpenTrip(id: 91, createdAt: Date().addingTimeInterval(-1_800), cancelledBy: 12, reason: "Vehicle Breakdown", tripId: 21,
                     trip: trip(21, "Robert Kim", .cancelled, "13:30:00", "500 Folsom St", "San Francisco", "CA", "94105",
                                "Kaiser Permanente", "2425 Geary Blvd", "San Francisco", "CA", "94115", wheelchair: true)),
            OpenTrip(id: 92, createdAt: Date().addingTimeInterval(-5_400), cancelledBy: 15, reason: "Other: Family emergency", tripId: 22,
                     trip: trip(22, "Aisha Bello", .cancelled, "16:00:00", "1200 Valencia St", "San Francisco", "CA", "94110",
                                "Dental Care", "450 Sutter St", "San Francisco", "CA", "94108", wheelchair: false, type: "one")),
        ]
    }

    private static func trip(
        _ id: Int64, _ name: String, _ status: TripStatus, _ time: String,
        _ pStreet: String, _ pCity: String, _ pState: String, _ pZip: String,
        _ dest: String, _ dStreet: String, _ dCity: String, _ dState: String, _ dZip: String,
        wheelchair: Bool, type: String = "round", apptCompleted: Bool = false,
        returnTime: String = "17:30:00", mileage: TripMileage = TripMileage(), actualTime: TripActualTime = TripActualTime(),
        daysAgo: Int = 0
    ) -> Trip {
        let day = daysAgo == 0 ? today
            : TripService.dateString(Calendar.current.date(byAdding: .day, value: -daysAgo, to: Date()) ?? Date())
        return Trip(
            id: id, tripStatus: status, tripType: type,
            pickUpAddress: TripAddress(street: pStreet, city: pCity, state: pState, zipcode: pZip),
            dropOffAddress: TripAddress(street: dStreet, city: dCity, state: dState, zipcode: dZip),
            pickupComment: nil, dropOffComment: nil, destinationName: dest,
            wheelChair: wheelchair, orderIndex: Int(id), tripDate: day, appointmentDate: nil,
            tripTimeOnly: time, appointmentTimeOnly: time, returnTripDate: nil,
            returnTripTimeOnly: type == "round" ? returnTime : nil, returnAppointmentTimeOnly: nil,
            uniqueTripNumber: "UR-\(1000 + id)",
            apptCompleted: apptCompleted, actualTime: actualTime, mileage: mileage,
            passengers: PassengerRef(id: id, clientCode: "C\(id)", users: PassengerUser(id: 500 + id, name: name, mobile: "+1 415 555 01\(id)")),
            driverId: 7, spaceType: wheelchair ? "wch" : "amb", extraPassengerCount: 0,
            returnAppointmentDate: type == "round" ? day : nil
        )
    }

    /// Today as the backend's `date` text ("yyyy-MM-dd").
    private static var today: String { TripService.dateString(Date()) }

    /// Planned and covered miles per leg: `(miles, milesCovered)`.
    private static func mileage(out: (Double, Double), back: (Double, Double)? = nil) -> TripMileage {
        var value = TripMileage()
        value.pickup.miles = out.0
        value.pickup.milesCovered = out.1
        if let back {
            value.returnLeg.miles = back.0
            value.returnLeg.milesCovered = back.1
        }
        return value
    }

    /// Actual pickup and drop clock times per leg, today, as the zone-less local ISO text Flutter writes.
    private static func times(out: (String, String), back: (String, String)? = nil) -> TripActualTime {
        func stamp(_ clock: String) -> String { "\(today)T\(clock).000" }
        var value = TripActualTime()
        value.pickup = TripLegTimes(pickup: stamp(out.0), drop: stamp(out.1))
        if let back { value.returnLeg = TripLegTimes(pickup: stamp(back.0), drop: stamp(back.1)) }
        return value
    }
}
