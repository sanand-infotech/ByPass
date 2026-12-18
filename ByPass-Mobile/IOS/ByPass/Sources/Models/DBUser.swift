import Foundation

/// A row from `users`, selected with the same nested query the Flutter app uses:
/// `*, drivers(*, vehicles(*)), org(*, funding_sources(*))`.
/// Only the fields Phase 1 needs are decoded; unknown columns are ignored.
struct DBUser: Codable, Identifiable, Hashable {
    let id: Int64
    let uuid: UUID?
    let email: String?
    let name: String?
    let userType: String?
    let isActive: Bool?
    let orgId: Int64?
    let signature: [Int64]?
    let drivers: [DBDriver]?
    let mobile: String?

    enum CodingKeys: String, CodingKey {
        case id, uuid, email, name, signature, drivers, mobile
        case userType = "user_type"
        case isActive = "is_active"
        case orgId = "org_id"
    }

    var isDriver: Bool { userType == "driver" }
    var driverId: Int64? { drivers?.first?.id }
    var needsSignature: Bool { (signature ?? []).isEmpty }
}

struct DBDriver: Codable, Hashable {
    let id: Int64
    let bloodGroup: String?
    let vehicles: [DBVehicle]?
    /// Second number dispatch can call (`drivers.alternate_phone`, from database_migration_driver_support.sql).
    var alternatePhone: String? = nil
    var licenseNo: String? = nil
    var licenseClass: String? = nil
    var licenseExpiryDate: String? = nil

    enum CodingKeys: String, CodingKey {
        case id
        case bloodGroup = "blood_group"
        case vehicles
        case alternatePhone = "alternate_phone"
        case licenseNo = "license_no"
        case licenseClass = "license_class"
        case licenseExpiryDate = "license_expiry_date"
    }
}

/// An assigned vehicle, from `drivers.vehicles`. Only the columns the app shows are decoded.
struct DBVehicle: Codable, Hashable, Identifiable {
    let id: Int64
    let licensePlate: String?
    let make: String?
    let model: String?
    let vin: String?
    var name: String? = nil
    var color: String? = nil
    var year: String? = nil
    var capacityType: String? = nil
    var vehicleGroup: String? = nil
    var masVehicleType: String? = nil
    /// Registration expiry (`vehicles.expiration`, a date).
    var expiration: String? = nil

    enum CodingKeys: String, CodingKey {
        case id, make, model, vin, name, color, year, expiration
        case licensePlate = "license_plate"
        case capacityType = "capacity_type"
        case vehicleGroup = "vehicle_group"
        case masVehicleType = "mas_vehicle_type"
    }
}
