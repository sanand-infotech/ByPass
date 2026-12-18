import Foundation

/// Photo documents a driver submits. Everything except the National ID is mandatory.
enum DriverDocumentKind: String, CaseIterable, Identifiable, Hashable {
    case profilePhoto
    case drivingLicence
    case nationalID
    case vehicleRegistration

    var id: String { rawValue }

    var title: String {
        switch self {
        case .profilePhoto: "Profile photo"
        case .drivingLicence: "Driving licence"
        case .nationalID: "National ID"
        case .vehicleRegistration: "Vehicle registration (RC)"
        }
    }

    var isMandatory: Bool { self != .nationalID }
}

/// Where a document is in the backend review. Verified documents are locked for the driver.
enum DocumentReview: String, Equatable {
    /// Nothing submitted.
    case missing
    /// Submitted and waiting for review. The driver may replace it.
    case submitted
    /// Approved by the backend. Locked: the driver must request a change.
    case verified
    /// The driver asked to change a verified document. Still locked until the backend approves.
    case changeRequested
    /// The backend approved the change. The driver may upload a replacement once.
    case changeApproved

    /// Locked documents are read-only in the app.
    var isLocked: Bool { self == .verified || self == .changeRequested }

    /// Something has been submitted (any state except missing).
    var isOnFile: Bool { self != .missing }
}

/// Vehicle paperwork typed by the driver. Registration number, engine number, model and the insurance policy
/// number are required before a trip can start.
struct VehicleDetails: Equatable {
    var registrationNumber = ""
    var engineNumber = ""
    var model = ""
    var insurancePolicyNumber = ""
    var insurer = ""
    var insuranceExpiry: Date?

    var isComplete: Bool {
        [registrationNumber, engineNumber, model, insurancePolicyNumber]
            .allSatisfy { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
    }
}

/// What the driver has submitted and where each item is in review, as returned by the documents API.
struct DriverDocumentsSnapshot: Equatable {
    var reviews: [DriverDocumentKind: DocumentReview] = [:]
    var vehicle: VehicleDetails?
    var vehicleReview: DocumentReview = .missing
    /// The vehicle the paperwork on file belongs to (`driver_vehicle_details.vehicle_id`).
    var vehicleId: Int64?
    /// The driver who provided the paperwork on file (`driver_vehicle_details.driver_id`), who may be an earlier
    /// driver of the same vehicle.
    var vehicleProvidedByDriverId: Int64?
    /// Storage object path of each submitted document, for the signed-URL preview.
    var storagePaths: [DriverDocumentKind: String] = [:]

    func review(for kind: DriverDocumentKind) -> DocumentReview {
        reviews[kind] ?? .missing
    }

    /// Items with something on file, used for the mandatory-item checks.
    var uploaded: Set<DriverDocumentKind> {
        Set(reviews.filter { $0.value.isOnFile }.keys)
    }
}
