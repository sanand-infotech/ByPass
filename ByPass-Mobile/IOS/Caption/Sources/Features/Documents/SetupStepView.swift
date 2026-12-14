import SwiftUI

/// The screen for one first-login setup step. Used by the launch gate and by the Account reminders.
struct SetupStepView: View {
    let requirement: DriverRequirement
    let user: DBUser

    var body: some View {
        switch requirement {
        case .signature:
            SignatureSetupView()
        case .profilePhoto:
            DocumentCaptureView(kind: .profilePhoto, skipRequirement: .profilePhoto, user: user)
        case .drivingLicence:
            DocumentCaptureView(kind: .drivingLicence, skipRequirement: .drivingLicence, user: user)
        case .vehicleRegistration, .vehicleDetails:
            VehicleDocumentsView(user: user, canSkip: true)
        }
    }
}
