package com.urbroute.captain.data

import com.urbroute.captain.data.model.DbVehicle

/**
 * Which vehicle the paperwork screen is about. Vehicle paperwork belongs to the vehicle, not the
 * driver (as on the portal): a driver fills it in for the vehicle assigned to them, and papers on
 * file may have been provided by an earlier driver of that vehicle.
 */
data class VehiclePaperworkContext(
    /** "2021 Toyota Sienna · ABC123", or null when no vehicle is assigned. */
    val vehicleLabel: String?,
    /** The driver has no vehicle assigned yet. */
    val noVehicleAssigned: Boolean,
    /** The paperwork on file was provided by another driver of the same vehicle. */
    val fromEarlierDriver: Boolean,
) {
    companion object {
        fun of(assigned: List<DbVehicle>, snapshot: DriverDocumentsSnapshot, myDriverId: Long?): VehiclePaperworkContext {
            val vehicle = snapshot.vehicleId?.let { id -> assigned.firstOrNull { it.id == id } } ?: assigned.firstOrNull()
            val providedBy = snapshot.vehicleProvidedByDriverId
            val fromEarlier = snapshot.vehicle != null && providedBy != null && myDriverId != null && providedBy != myDriverId &&
                snapshot.vehicleReview.isOnFile
            return VehiclePaperworkContext(
                vehicleLabel = vehicle?.let { label(it) },
                noVehicleAssigned = vehicle == null,
                fromEarlierDriver = fromEarlier,
            )
        }

        /** The vehicle's name, else year, make and model; then the plate. */
        fun label(vehicle: DbVehicle): String {
            fun clean(value: String?) = value?.trim()?.takeIf { it.isNotEmpty() && it.lowercase() != "null" }
            val name = clean(vehicle.name)
                ?: listOfNotNull(clean(vehicle.year), clean(vehicle.make), clean(vehicle.model)).joinToString(" ").takeIf { it.isNotEmpty() }
            val plate = clean(vehicle.licensePlate)
            return listOfNotNull(name, plate).joinToString(" · ").ifEmpty { "Vehicle #${vehicle.id}" }
        }
    }
}
