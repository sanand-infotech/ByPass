import SwiftUI

/// Vehicle paperwork: registration number, engine number, model, insurance policy and the RC photo.
/// Shows anything already submitted. `canSkip` is true during first-login setup.
struct VehicleDocumentsView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss

    let user: DBUser
    let canSkip: Bool

    @State private var details = VehicleDetails()
    @State private var hasInsuranceExpiry = false
    @State private var rcPNG: Data?
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var showSkipWarning = false

    private var rcOnFile: Bool { auth.documents.uploaded.contains(.vehicleRegistration) }

    private var vehicleContext: VehiclePaperworkContext {
        VehiclePaperworkContext(assigned: user.driverProfile?.vehicles ?? [], snapshot: auth.documents, myDriverId: user.driverId)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(alignment: .top, spacing: Spacing.m) {
                        Image(systemName: vehicleContext.noVehicleAssigned ? "car.side.and.exclamationmark" : "car.side.fill")
                            .font(.system(size: 20))
                            .foregroundStyle(vehicleContext.noVehicleAssigned ? Brand.warning : Brand.info)
                            .frame(width: 28)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(vehicleContext.vehicleLabel ?? "No vehicle assigned")
                                .font(AppFont.semibold(15))
                                .foregroundStyle(Brand.ink)
                            Text(vehicleContext.note)
                                .font(AppFont.regular(13))
                                .foregroundStyle(Brand.muted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("vehicle-paperwork-header")
                } header: {
                    Text("Paperwork for")
                }

                Section {
                    TextField("Registration number", text: $details.registrationNumber)
                        .textInputAutocapitalization(.characters)
                    TextField("Vehicle model", text: $details.model)
                    TextField("Engine number", text: $details.engineNumber)
                        .textInputAutocapitalization(.characters)
                } header: {
                    Text("Vehicle")
                } footer: {
                    Text("Required before you can start an assigned trip.")
                }

                Section {
                    TextField("Insurance policy number", text: $details.insurancePolicyNumber)
                    TextField("Insurer", text: $details.insurer)
                    Toggle("Has an expiry date", isOn: $hasInsuranceExpiry)
                    if hasInsuranceExpiry {
                        DatePicker(
                            "Policy expiry",
                            selection: Binding(
                                get: { details.insuranceExpiry ?? Date() },
                                set: { details.insuranceExpiry = $0 }
                            ),
                            displayedComponents: .date
                        )
                    }
                } header: {
                    Text("Insurance policy")
                }

                Section {
                    if rcOnFile {
                        StatusBadge(text: "RC on file. Upload again to replace it.", color: Brand.success)
                    }
                    PhotoInputSection(png: $rcPNG)
                        .listRowInsets(EdgeInsets(top: Spacing.s, leading: 0, bottom: Spacing.s, trailing: 0))
                } header: {
                    Text("Registration certificate (RC)")
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage).foregroundStyle(Brand.danger)
                    }
                }

                Section {
                    Button {
                        Task { await save() }
                    } label: {
                        HStack {
                            Spacer()
                            if isSaving {
                                ProgressView()
                            } else {
                                Text("Save vehicle details").font(AppFont.semibold(16))
                            }
                            Spacer()
                        }
                    }
                    .disabled(!details.isComplete || isSaving)

                    if canSkip {
                        Button("Skip for now") { showSkipWarning = true }
                            .frame(maxWidth: .infinity)
                            .foregroundStyle(Brand.muted)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Vehicle documents")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
            .onAppear(perform: prefill)
            .alert("Skip for now?", isPresented: $showSkipWarning) {
                Button("Go back", role: .cancel) {}
                Button("Skip for now") {
                    auth.skip(.vehicleRegistration)
                    auth.skip(.vehicleDetails)
                    dismiss()
                }
            } message: {
                Text("You will not be able to start an assigned trip until all mandatory information is uploaded. You can add this later from Account.")
            }
        }
    }

    /// Shows what is already on file. Falls back to the plate and model from dispatch's vehicle record.
    private func prefill() {
        if let saved = auth.documents.vehicle {
            details = saved
        } else if let vehicle = user.driverProfile?.vehicles?.first {
            details.registrationNumber = vehicle.licensePlate ?? ""
            details.model = [vehicle.make, vehicle.model].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        }
        hasInsuranceExpiry = details.insuranceExpiry != nil
    }

    private func save() async {
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            if let rcPNG {
                try await auth.uploadDocument(.vehicleRegistration, png: rcPNG, for: user)
            }
            var toSave = details
            toSave.insuranceExpiry = hasInsuranceExpiry ? (details.insuranceExpiry ?? Date()) : nil
            try await auth.saveVehicle(toSave, for: user)
            dismiss()
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not save. Please try again."
        }
    }
}
