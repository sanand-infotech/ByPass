import Foundation

/// Which vehicle the paperwork screen is about. Vehicle paperwork belongs to the vehicle, not the driver (as on the
/// portal): a driver fills it in for the vehicle assigned to them, and papers on file may have been provided by an
/// earlier driver of that vehicle.
struct VehiclePaperworkContext: Equatable {
    /// "2021 Toyota Sienna · ABC123", or nil when no vehicle is assigned.
    let vehicleLabel: String?
    /// The driver has no vehicle assigned yet.
    let noVehicleAssigned: Bool
    /// The paperwork on file was provided by another driver of the same vehicle.
    let fromEarlierDriver: Bool

    init(assigned: [DBVehicle], snapshot: DriverDocumentsSnapshot, myDriverId: Int64?) {
        let vehicle = snapshot.vehicleId.flatMap { id in assigned.first { $0.id == id } } ?? assigned.first
        let providedBy = snapshot.vehicleProvidedByDriverId
        vehicleLabel = vehicle.map(Self.label)
        noVehicleAssigned = vehicle == nil
        fromEarlierDriver = snapshot.vehicle != nil && providedBy != nil && myDriverId != nil
            && providedBy != myDriverId && snapshot.vehicleReview.isOnFile
    }

    /// The explanation under the vehicle label.
    var note: String {
        if noVehicleAssigned {
            return "Dispatch hasn't assigned you a vehicle yet. Vehicle papers belong to the vehicle, so check with dispatch before filling these in."
        }
        if fromEarlierDriver {
            return "These papers are on file for this vehicle from an earlier driver. Check they are still correct, and request a change if anything is out of date."
        }
        return "These papers are kept with the vehicle, so they stay on file when another driver takes it over."
    }

    /// The vehicle's name, else year, make and model; then the plate. "Vehicle #id" when there is nothing else.
    static func label(_ vehicle: DBVehicle) -> String {
        func clean(_ value: String?) -> String? {
            guard let text = value?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !text.isEmpty, text.lowercased() != "null" else { return nil }
            return text
        }
        let yearMakeModel = [clean(vehicle.year), clean(vehicle.make), clean(vehicle.model)].compactMap { $0 }.joined(separator: " ")
        let name = clean(vehicle.name) ?? (yearMakeModel.isEmpty ? nil : yearMakeModel)
        let text = [name, clean(vehicle.licensePlate)].compactMap { $0 }.joined(separator: " · ")
        return text.isEmpty ? "Vehicle #\(vehicle.id)" : text
    }
}
