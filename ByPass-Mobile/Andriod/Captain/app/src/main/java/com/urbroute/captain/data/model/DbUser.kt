package com.urbroute.captain.data.model

import com.urbroute.captain.data.array
import com.urbroute.captain.data.bool
import com.urbroute.captain.data.long
import com.urbroute.captain.data.str
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/** A row of `users` with `drivers(*, vehicles(*))`, as the Flutter and iOS apps select it. */
data class DbUser(
    val id: Long,
    val uuid: String?,
    val email: String?,
    val name: String?,
    val userType: String?,
    val isActive: Boolean?,
    val orgId: Long?,
    val signature: List<Long>,
    val drivers: List<DbDriver>,
    val mobile: String?,
    /** New account still on its emailed temporary password: must pick its own before using the app. */
    val mustChangePassword: Boolean = false,
) {
    val isDriver: Boolean get() = userType == "driver"
    val driverId: Long? get() = drivers.firstOrNull()?.id
    val needsSignature: Boolean get() = signature.isEmpty()

    companion object {
        fun from(json: JsonObject) = DbUser(
            id = json.long("id") ?: 0,
            uuid = json.str("uuid"),
            email = json.str("email"),
            name = json.str("name"),
            userType = json.str("user_type"),
            isActive = json.bool("is_active"),
            orgId = json.long("org_id"),
            signature = json.array("signature")?.mapNotNull { (it as? JsonPrimitive)?.longOrNull } ?: emptyList(),
            drivers = json.array("drivers")?.mapNotNull { (it as? JsonObject)?.let(DbDriver::from) } ?: emptyList(),
            mobile = json.str("mobile"),
        )
    }
}

/**
 * A `drivers` row. [alternatePhone] is `drivers.alternate_phone` (database_migration_driver_support.sql);
 * the licence fields are shown on the Driver profile.
 */
data class DbDriver(
    val id: Long,
    val bloodGroup: String?,
    val vehicles: List<DbVehicle>,
    val alternatePhone: String? = null,
    val licenseNo: String? = null,
    val licenseClass: String? = null,
    val licenseExpiryDate: String? = null,
) {
    companion object {
        fun from(json: JsonObject) = DbDriver(
            id = json.long("id") ?: 0,
            bloodGroup = json.str("blood_group"),
            vehicles = json.array("vehicles")?.mapNotNull { (it as? JsonObject)?.let(DbVehicle::from) } ?: emptyList(),
            alternatePhone = json.str("alternate_phone"),
            licenseNo = json.str("license_no"),
            licenseClass = json.str("license_class"),
            licenseExpiryDate = json.str("license_expiry_date"),
        )
    }
}

/** An assigned vehicle, from `drivers.vehicles`. [expiration] is the registration expiry date. */
data class DbVehicle(
    val id: Long,
    val licensePlate: String?,
    val make: String?,
    val model: String?,
    val vin: String?,
    val name: String? = null,
    val color: String? = null,
    val year: String? = null,
    val capacityType: String? = null,
    val vehicleGroup: String? = null,
    val masVehicleType: String? = null,
    val expiration: String? = null,
) {
    companion object {
        fun from(json: JsonObject) = DbVehicle(
            id = json.long("id") ?: 0,
            licensePlate = json.str("license_plate"),
            make = json.str("make"),
            model = json.str("model"),
            vin = json.str("vin"),
            name = json.str("name"),
            color = json.str("color"),
            year = json.str("year"),
            capacityType = json.str("capacity_type"),
            vehicleGroup = json.str("vehicle_group"),
            masVehicleType = json.str("mas_vehicle_type"),
            expiration = json.str("expiration"),
        )
    }
}
