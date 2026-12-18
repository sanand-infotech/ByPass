import Foundation

/// Reads and writes driver documents, vehicle details and change requests.
///
/// The live app uses `PortalDocumentsAPI` (the portal's `/api/v1/drivers/documents`). `UnconnectedDocumentsAPI` is
/// the fallback when the portal is not configured: reads report nothing submitted, and every write fails clearly.
///
/// Verification happens in the backend. A verified document can only be replaced after `requestChange` is
/// approved there; the app never unlocks a document on its own.
protocol DriverDocumentsAPI: Sendable {
    func fetch(driverId: Int64) async throws -> DriverDocumentsSnapshot
    func upload(_ kind: DriverDocumentKind, png: Data, driverId: Int64) async throws
    func saveVehicle(_ details: VehicleDetails, driverId: Int64) async throws
    func requestChange(_ kind: DriverDocumentKind, reason: String, driverId: Int64) async throws
    func requestVehicleChange(reason: String, driverId: Int64) async throws
    /// The stored image of a submitted document, for the read-only My Documents viewer. Nil when the backend
    /// keeps no copy the app can read.
    func image(_ kind: DriverDocumentKind, driverId: Int64) async throws -> Data?
}

extension DriverDocumentsAPI {
    /// Default until a storage endpoint exists: review status only, no file to show.
    func image(_ kind: DriverDocumentKind, driverId: Int64) async throws -> Data? { nil }
}

enum DocumentsAPIError: LocalizedError {
    case notConnected
    case locked

    var errorDescription: String? {
        switch self {
        case .notConnected:
            "Document upload is not connected yet. Please contact your administrator."
        case .locked:
            "This document is verified and locked. Request a change first, and wait for approval."
        }
    }
}

struct UnconnectedDocumentsAPI: DriverDocumentsAPI {
    func fetch(driverId: Int64) async throws -> DriverDocumentsSnapshot {
        DriverDocumentsSnapshot()
    }

    func upload(_ kind: DriverDocumentKind, png: Data, driverId: Int64) async throws {
        throw DocumentsAPIError.notConnected
    }

    func saveVehicle(_ details: VehicleDetails, driverId: Int64) async throws {
        throw DocumentsAPIError.notConnected
    }

    func requestChange(_ kind: DriverDocumentKind, reason: String, driverId: Int64) async throws {
        throw DocumentsAPIError.notConnected
    }

    func requestVehicleChange(reason: String, driverId: Int64) async throws {
        throw DocumentsAPIError.notConnected
    }
}

/// In-memory documents for design mode (`-mockData`). Profile photo is verified (locked), the licence is
/// awaiting review, and the RC and vehicle details are missing, so every review state can be seen.
actor MockDocumentsAPI: DriverDocumentsAPI {
    private var snapshot = DriverDocumentsSnapshot(
        reviews: [.profilePhoto: .verified, .drivingLicence: .submitted],
        vehicle: nil,
        vehicleReview: .missing
    )

    func fetch(driverId: Int64) async throws -> DriverDocumentsSnapshot {
        snapshot
    }

    private var images: [DriverDocumentKind: Data] = [:]

    func upload(_ kind: DriverDocumentKind, png: Data, driverId: Int64) async throws {
        if snapshot.review(for: kind).isLocked { throw DocumentsAPIError.locked }
        snapshot.reviews[kind] = .submitted
        images[kind] = png
    }

    /// Uploaded images, plus a sample for the seeded profile photo so the viewer has something to show.
    func image(_ kind: DriverDocumentKind, driverId: Int64) async throws -> Data? {
        if let png = images[kind] { return png }
        return kind == .profilePhoto ? await MockData.samplePhotoPNG() : nil
    }

    func saveVehicle(_ details: VehicleDetails, driverId: Int64) async throws {
        if snapshot.vehicleReview.isLocked { throw DocumentsAPIError.locked }
        snapshot.vehicle = details
        snapshot.vehicleReview = .submitted
    }

    func requestChange(_ kind: DriverDocumentKind, reason: String, driverId: Int64) async throws {
        snapshot.reviews[kind] = .changeRequested
    }

    func requestVehicleChange(reason: String, driverId: Int64) async throws {
        snapshot.vehicleReview = .changeRequested
    }
}
