import SwiftUI

/// A verified item the driver wants to change. Locked items can only be changed after a backend approval.
enum ChangeTarget: Identifiable, Hashable {
    case document(DriverDocumentKind)
    case vehicle

    var id: String {
        switch self {
        case .document(let kind): kind.rawValue
        case .vehicle: "vehicle"
        }
    }

    var title: String {
        switch self {
        case .document(let kind): kind.title
        case .vehicle: "Vehicle & insurance details"
        }
    }
}

/// Sends a change request for a locked document or vehicle record. Nothing is unlocked on the device;
/// the backend team reviews the request and approves or rejects it.
struct ChangeRequestView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss

    let target: ChangeTarget
    let user: DBUser

    @State private var reason = ""
    @State private var isSending = false
    @State private var errorMessage: String?

    private var review: DocumentReview {
        switch target {
        case .document(let kind): auth.documents.review(for: kind)
        case .vehicle: auth.documents.vehicleReview
        }
    }

    private var isRequested: Bool { review == .changeRequested }
    private var canSend: Bool {
        !reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isSending
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        Label(
                            isRequested ? "Change requested" : "Verified and locked",
                            systemImage: isRequested ? "clock.fill" : "lock.fill"
                        )
                        .font(AppFont.semibold(16))
                        .foregroundStyle(isRequested ? Brand.warning : Brand.success)
                        Text(explanation)
                            .font(AppFont.regular(14))
                            .foregroundStyle(Brand.muted)
                    }
                    .padding(.vertical, Spacing.xs)
                } header: {
                    Text(target.title)
                }

                if !isRequested {
                    Section {
                        TextField("Why does this need to change?", text: $reason, axis: .vertical)
                            .lineLimit(3...6)
                    } header: {
                        Text("Reason")
                    } footer: {
                        Text("Be specific, for example: the licence was renewed and has a new number.")
                    }

                    if let errorMessage {
                        Section {
                            Text(errorMessage).foregroundStyle(Brand.danger)
                        }
                    }

                    Section {
                        Button {
                            Task { await send() }
                        } label: {
                            HStack {
                                Spacer()
                                if isSending {
                                    ProgressView()
                                } else {
                                    Text("Send change request").font(AppFont.semibold(16))
                                }
                                Spacer()
                            }
                        }
                        .disabled(!canSend)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Change request")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
        }
    }

    private var explanation: String {
        if isRequested {
            return "Your request is with the backend team. You will be able to upload a new version once it is approved."
        }
        return "This item was verified by the backend team, so it is read-only. Send a request with the reason. Once approved, you can upload a replacement."
    }

    private func send() async {
        isSending = true
        errorMessage = nil
        defer { isSending = false }
        let trimmed = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            switch target {
            case .document(let kind):
                try await auth.requestChange(kind, reason: trimmed, for: user)
            case .vehicle:
                try await auth.requestVehicleChange(reason: trimmed, for: user)
            }
            dismiss()
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not send the request. Please try again."
        }
    }
}
