import SwiftUI

/// Account > Documents: what the driver must or may submit, and where each item is in backend review.
/// Verified items are read-only. Changing one needs a change request that the backend approves.
struct DocumentsView: View {
    @Environment(AuthService.self) private var auth
    let user: DBUser

    @State private var activeSetup: DriverRequirement?
    @State private var activeKind: DriverDocumentKind?
    @State private var activeChange: ChangeTarget?
    @State private var showVehicle = false

    private var documents: DriverDocumentsSnapshot { auth.documents }

    var body: some View {
        List {
            Section {
                signatureRow
                photoRow(.profilePhoto, optional: false)
                photoRow(.drivingLicence, optional: false)
                photoRow(.vehicleRegistration, optional: false)
                vehicleRow
            } header: {
                Text("Required")
            } footer: {
                Text("Trips cannot be started until every required item is on file and verified.")
            }

            Section {
                photoRow(.nationalID, optional: true)
            } header: {
                Text("Optional")
            }
        }
        .scrollContentBackground(.hidden)
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Documents")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $activeSetup) { requirement in
            SetupStepView(requirement: requirement, user: user)
        }
        .sheet(item: $activeKind) { kind in
            DocumentCaptureView(kind: kind, skipRequirement: nil, user: user)
        }
        .sheet(item: $activeChange) { target in
            ChangeRequestView(target: target, user: user)
        }
        .sheet(isPresented: $showVehicle) {
            VehicleDocumentsView(user: user, canSkip: false)
        }
    }

    // MARK: Rows

    private var signatureRow: some View {
        // The signature is saved on the user record and is not part of the backend review yet.
        let onFile = !user.needsSignature
        return statusRow(
            "Digital signature",
            optional: false,
            badge: onFile ? ("On file", Brand.success) : ("Missing", Brand.danger),
            locked: false
        ) {
            activeSetup = .signature
        }
    }

    private func photoRow(_ kind: DriverDocumentKind, optional: Bool) -> some View {
        let review = documents.review(for: kind)
        return statusRow(kind.title, optional: optional, badge: badge(for: review, optional: optional), locked: review.isLocked) {
            if review.isLocked {
                activeChange = .document(kind)
            } else {
                activeKind = kind
            }
        }
    }

    private var vehicleRow: some View {
        let review = documents.vehicleReview
        return statusRow(
            "Vehicle & insurance details",
            optional: false,
            badge: badge(for: review, optional: false),
            locked: review.isLocked
        ) {
            if review.isLocked {
                activeChange = .vehicle
            } else {
                showVehicle = true
            }
        }
    }

    private func badge(for review: DocumentReview, optional: Bool) -> (String, Color) {
        switch review {
        case .missing: return optional ? ("Not added", Brand.muted) : ("Missing", Brand.danger)
        case .submitted: return ("Under review", Brand.info)
        case .verified: return ("Verified", Brand.success)
        case .changeRequested: return ("Change requested", Brand.warning)
        case .changeApproved: return ("Change approved", Brand.info)
        }
    }

    private func statusRow(
        _ title: String,
        optional: Bool,
        badge: (String, Color),
        locked: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: Spacing.m) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(AppFont.semibold(15))
                        .foregroundStyle(Brand.ink)
                    Text(optional ? "Optional" : (locked ? "Read-only. Tap to request a change." : "Required"))
                        .font(AppFont.regular(12))
                        .foregroundStyle(Brand.muted)
                }
                Spacer()
                if locked {
                    Image(systemName: "lock.fill")
                        .font(.footnote)
                        .foregroundStyle(Brand.muted)
                }
                StatusBadge(text: badge.0, color: badge.1)
                Image(systemName: "chevron.right")
                    .foregroundStyle(Brand.muted)
            }
        }
    }
}
