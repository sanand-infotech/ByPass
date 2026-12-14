import Foundation
import Supabase

/// Writes the signed-in driver's own `users.signature`, the same column and format the Flutter app uses
/// (PNG bytes stored as an integer array), filtered by the auth uuid.
private struct SignaturePatch: Encodable {
    let signature: [Int64]
}

/// Mandatory items a driver completes at first login, in the order they are shown.
/// Starting an assigned trip stays blocked until all of them are on file.
enum DriverRequirement: String, CaseIterable, Identifiable {
    case signature
    case profilePhoto
    case drivingLicence
    case vehicleRegistration
    case vehicleDetails

    var id: String { rawValue }

    var title: String {
        switch self {
        case .signature: "Digital signature"
        case .profilePhoto: "Profile photo"
        case .drivingLicence: "Driving licence"
        case .vehicleRegistration: "Vehicle registration (RC)"
        case .vehicleDetails: "Vehicle & insurance details"
        }
    }
}

extension DBUser {
    /// The driver's profile row (blood group, assigned vehicles) from the nested `drivers` select.
    var driverProfile: DBDriver? { drivers?.first }
}

extension AuthService {
    /// Mandatory items still missing for this driver.
    func missingRequirements(for user: DBUser) -> [DriverRequirement] {
        var missing: [DriverRequirement] = []
        if user.needsSignature { missing.append(.signature) }
        // Until the documents have been read, don't claim any are missing.
        guard documentsKnown else { return missing }
        if !documents.uploaded.contains(.profilePhoto) { missing.append(.profilePhoto) }
        if !documents.uploaded.contains(.drivingLicence) { missing.append(.drivingLicence) }
        if !documents.uploaded.contains(.vehicleRegistration) { missing.append(.vehicleRegistration) }
        // Same rule as Android: a vehicle dispatch already attached with a plate and a make or model covers
        // this step; otherwise the driver types the paperwork in.
        let attached = user.driverProfile?.vehicles?.first
        let dispatchVehicleComplete = attached.map { vehicle in
            !(vehicle.licensePlate ?? "").trimmingCharacters(in: .whitespaces).isEmpty
                && (!(vehicle.make ?? "").trimmingCharacters(in: .whitespaces).isEmpty
                    || !(vehicle.model ?? "").trimmingCharacters(in: .whitespaces).isEmpty)
        } ?? false
        if !dispatchVehicleComplete && !(documents.vehicle?.isComplete ?? false) { missing.append(.vehicleDetails) }
        return missing
    }

    /// The next step of the guided setup, or nil. The guided setup only runs on a driver's first sign-in on this
    /// device; afterwards missing items are listed under Account and never block the app on launch.
    func nextSetupStep(for user: DBUser) -> DriverRequirement? {
        #if DEBUG
        // `-skipSetup`: go straight to the tabs, for screenshots.
        if ProcessInfo.processInfo.arguments.contains("-skipSetup") { return nil }
        #endif
        guard setupThisSession else { return nil }
        return missingRequirements(for: user).first { !skippedSteps.contains($0) }
    }

    /// Records that the driver chose to finish this step later. It stays listed under Account until it is on file.
    func skip(_ requirement: DriverRequirement) {
        skippedSteps.insert(requirement)
    }

    /// Loads what the driver has already submitted. A failed read keeps what was known before (and, on launch,
    /// leaves the documents "unknown") instead of treating everything as missing. The first load of a session
    /// decides whether the guided setup runs (first sign-in only, see SetupGate).
    func refreshDocuments(for user: DBUser) async {
        let firstLoad = !documentsLoaded
        if let driverId = user.driverId {
            do {
                documents = try await documentsAPI.fetch(driverId: driverId)
                documentsKnown = true
            } catch let error as PortalAPIError where error.isNotEnabled {
                // 501 not_enabled: the documents feature isn't on for this org, so nothing can be on file.
                documents = DriverDocumentsSnapshot()
                documentsKnown = true
            } catch {
                // Offline, timeout, not connected yet: keep what we had; don't claim documents are missing.
                #if DEBUG
                print("[documents] load failed: \(error)")
                #endif
            }
            #if DEBUG
            print("[documents] driver \(driverId): known \(documentsKnown), on file \(documents.uploaded.map(\.rawValue).sorted()), vehicle \(documents.vehicleReview.rawValue)")
            #endif
        } else {
            documentsKnown = true
        }
        if firstLoad {
            let key = DemoMode.sessionKey(userId: user.id)
            let run = SetupGate.shouldRun(
                alreadyShown: SetupGate.wasShown(sessionKey: key),
                documentsKnown: documentsKnown,
                hasMissing: !missingRequirements(for: user).isEmpty
            )
            if run { SetupGate.markShown(sessionKey: key) }
            setupThisSession = run
        }
        documentsLoaded = true
    }

    /// Uploads or replaces a document. Verified and change-requested documents are refused here as well as in the UI.
    func uploadDocument(_ kind: DriverDocumentKind, png: Data, for user: DBUser) async throws {
        guard let driverId = user.driverId else { throw DocumentsAPIError.notConnected }
        if documents.review(for: kind).isLocked { throw DocumentsAPIError.locked }
        try await documentsAPI.upload(kind, png: png, driverId: driverId)
        await refreshDocuments(for: user)
    }

    func saveVehicle(_ details: VehicleDetails, for user: DBUser) async throws {
        guard let driverId = user.driverId else { throw DocumentsAPIError.notConnected }
        if documents.vehicleReview.isLocked { throw DocumentsAPIError.locked }
        try await documentsAPI.saveVehicle(details, driverId: driverId)
        await refreshDocuments(for: user)
    }

    /// Asks the backend team to unlock a verified document. Nothing changes in the app until it is approved.
    func requestChange(_ kind: DriverDocumentKind, reason: String, for user: DBUser) async throws {
        guard let driverId = user.driverId else { throw DocumentsAPIError.notConnected }
        try await documentsAPI.requestChange(kind, reason: reason, driverId: driverId)
        await refreshDocuments(for: user)
    }

    func requestVehicleChange(reason: String, for user: DBUser) async throws {
        guard let driverId = user.driverId else { throw DocumentsAPIError.notConnected }
        try await documentsAPI.requestVehicleChange(reason: reason, driverId: driverId)
        await refreshDocuments(for: user)
    }

    /// Saves the signature and reloads the driver so every screen sees the new value.
    func saveSignature(png: Data) async throws {
        if DemoMode.isActive { return }
        let client = try requireClient()
        let session = try await client.auth.session
        try await client
            .from("users")
            .update(SignaturePatch(signature: png.map { Int64($0) }))
            .eq("uuid", value: session.user.id.uuidString)
            .execute()
        await loadDriver(userId: session.user.id)
    }
}
