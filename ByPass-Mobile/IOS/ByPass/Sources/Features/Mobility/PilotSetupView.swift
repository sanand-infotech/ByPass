import SwiftUI

/// Pilot application: licence and vehicle, the four documents, then Submit. Super Admin reviews it in the root
/// console; a sent-back application shows the reason and each rejected document's note, and can be fixed and sent
/// again. Same as Android's PilotSetupScreen.
struct PilotSetupView: View {
    @Environment(AuthService.self) private var auth

    @State private var app: PilotApplication?
    @State private var loadError: String?
    @State private var editingDetails = false
    @State private var uploading: DocumentKind?
    @State private var submitting = false
    @State private var submitError: String?

    var body: some View {
        Group {
            if let a = app {
                content(a)
            } else if let loadError {
                VStack(spacing: Spacing.m) {
                    ErrorText(loadError)
                    Button("Try again") { Task { await load() } }.buttonStyle(PrimaryButtonStyle())
                }
                .padding(Spacing.xl)
            } else {
                ProgressView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Pilot setup")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .sheet(item: $uploading) { kind in
            if let a = app {
                PilotDocumentSheet(kind: kind, app: a) { app = $0 }
            }
        }
    }

    private func load() async {
        loadError = nil
        do {
            app = try await auth.requireMobilityAPI().pilotApplication()
        } catch {
            loadError = auth.describe(error) ?? "We couldn't load your application."
        }
    }

    @ViewBuilder private func content(_ a: PilotApplication) -> some View {
        MobilityScroll(spacing: Spacing.l) {
            statusBanner(a)
            if !a.hasDetails || editingDetails {
                PilotDetailsForm(app: a, onSaved: { app = $0; editingDetails = false },
                                 onCancel: a.hasDetails ? { editingDetails = false } : nil)
            } else if let v = a.vehicle {
                VStack(alignment: .leading, spacing: Spacing.s) {
                    Text("Licence and vehicle").font(AppFont.semibold(15)).foregroundStyle(Brand.muted)
                    VStack(alignment: .leading, spacing: Spacing.m) {
                        HStack(spacing: Spacing.m) {
                            rowIcon(v.type.systemImage, Brand.info)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(v.registration).font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                                Text("\(v.type.label) · \(v.make) \(v.model) · \(v.colour) · \(v.seats) \(v.seats == 1 ? "seat" : "seats")")
                                    .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                                Text("Licence \(a.licenceNumber ?? "")\(a.licenceExpiry.map { ", valid to \(PilotRules.displayDate($0))" } ?? "")")
                                    .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                            }
                        }
                        if a.canEdit {
                            Divider()
                            Button { editingDetails = true } label: { Label("Edit licence and vehicle", systemImage: "pencil") }
                                .font(AppFont.semibold(15))
                                .accessibilityIdentifier("pilot-edit-details")
                        }
                    }
                    .card()
                }
                documents(a)
                if a.canEdit { submit(a) }
            }
        }
    }

    private func documents(_ a: PilotApplication) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text("Documents").font(AppFont.semibold(15)).foregroundStyle(Brand.muted)
            VStack(spacing: 0) {
                ForEach(Array(DocumentKind.allCases.enumerated()), id: \.element) { i, kind in
                    if i > 0 { Divider() }
                    let doc = a.document(kind)
                    let rejected = doc?.status == "rejected"
                    Button { uploading = kind } label: {
                        HStack(spacing: Spacing.m) {
                            rowIcon(kind.systemImage, rejected ? Brand.danger : doc != nil ? Brand.success : Brand.muted)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(kind.label).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                                Text(doc == nil ? "Not added yet"
                                     : rejected ? "Upload again: \(doc?.reviewNote ?? "not accepted")"
                                     : doc?.status == "approved" ? "Approved" : "Added")
                                    .font(AppFont.regular(13))
                                    .foregroundStyle(rejected ? Brand.danger : Brand.muted)
                            }
                            Spacer(minLength: 0)
                            if doc != nil && !rejected {
                                Image(systemName: "checkmark.circle.fill").foregroundStyle(Brand.success)
                            } else if a.canEdit {
                                Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Brand.muted)
                            }
                        }
                        .padding(.vertical, Spacing.s)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!a.canEdit || doc?.status == "approved")
                    .accessibilityIdentifier("pilot-doc-\(kind.rawValue)")
                }
            }
            .card()
            if a.canEdit {
                Text("Take clear photos in good light. Every detail must be readable.").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            }
        }
    }

    @ViewBuilder private func submit(_ a: PilotApplication) -> some View {
        if !a.missing.isEmpty {
            Text("Still needed: \(a.missing.map(\.label).joined(separator: ", ")).").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
        }
        ErrorText(submitError)
        BusyButton(title: a.verification == "rejected" ? "Send again for review" : "Send for review", busy: submitting, enabled: a.readyToSubmit) {
            submitting = true
            submitError = nil
            Task {
                defer { submitting = false }
                do {
                    app = try await auth.requireMobilityAPI().submitPilotApplication()
                    try? await auth.refreshMobility()
                } catch {
                    submitError = auth.describe(error) ?? "We couldn't send your application. Please try again."
                }
            }
        }
        .accessibilityIdentifier("pilot-submit")
    }

    private func statusBanner(_ a: PilotApplication) -> some View {
        let (icon, tint, title, body): (String, Color, String, String) = switch a.verification {
        case "submitted": ("hourglass", Brand.info, "Under review", "ByPass is checking your licence, vehicle and documents. We'll let you know when you're approved.")
        case "rejected": ("exclamationmark.triangle.fill", Brand.danger, "Changes needed", a.rejectionReason ?? "Some details or documents need fixing.")
        case "approved": ("checkmark.seal.fill", Brand.success, "You're approved", "Your licence, vehicle and documents are verified.")
        default: ("shield.lefthalf.filled", Brand.info, "Become a ByPass pilot", "Add your licence, vehicle and four documents. Our team checks them, usually within a day.")
        }
        return InfoCard(systemImage: icon, tint: tint, title: title, message: body)
            .card()
            .accessibilityIdentifier("pilot-status-\(a.verification)")
    }

    private func rowIcon(_ systemImage: String, _ tint: Color) -> some View {
        Image(systemName: systemImage)
            .foregroundStyle(tint)
            .frame(width: 40, height: 40)
            .background(tint.opacity(0.14), in: Circle())
    }
}

/// Licence number and expiry, vehicle type, registration, make, model, colour and seats.
private struct PilotDetailsForm: View {
    @Environment(AuthService.self) private var auth
    let app: PilotApplication
    let onSaved: (PilotApplication) -> Void
    let onCancel: (() -> Void)?

    @State private var licence = ""
    @State private var expiry = ""
    @State private var type: VehicleType = .auto
    @State private var make = ""
    @State private var model = ""
    @State private var colour = ""
    @State private var registration = ""
    @State private var seats = VehicleType.auto.defaultSeats
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text("Driving licence").font(AppFont.bold(20)).foregroundStyle(Brand.ink).accessibilityAddTraits(.isHeader)
            FieldTitle("Licence number")
            MobilityField(placeholder: "GJ0120201234567", text: $licence)
                .textInputAutocapitalization(.characters).autocorrectionDisabled()
                .accessibilityIdentifier("pilot-licence")
            FieldTitle("Valid until")
            MobilityField(placeholder: "31/12/2030", text: $expiry, keyboard: .numbersAndPunctuation)
                .accessibilityIdentifier("pilot-expiry")

            Text("Vehicle").font(AppFont.bold(20)).foregroundStyle(Brand.ink).padding(.top, Spacing.l).accessibilityAddTraits(.isHeader)
            ForEach(VehicleType.allCases) { t in
                ChoiceRow(title: t.label, subtitle: t.maxSeats == 1 ? "1 passenger" : "Up to \(t.maxSeats) passengers",
                          systemImage: t.systemImage, selected: type == t) {
                    type = t
                    seats = t.defaultSeats
                    error = nil
                }
                .padding(Spacing.s)
                .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
                .accessibilityIdentifier("pilot-vehicle-\(t.rawValue)")
            }
            FieldTitle("Registration number")
            MobilityField(placeholder: "GJ01AB1234", text: $registration)
                .textInputAutocapitalization(.characters).autocorrectionDisabled()
                .accessibilityIdentifier("pilot-registration")
            FieldTitle("Make")
            MobilityField(placeholder: "Bajaj", text: $make).accessibilityIdentifier("pilot-make")
            FieldTitle("Model")
            MobilityField(placeholder: "RE", text: $model).accessibilityIdentifier("pilot-model")
            FieldTitle("Colour")
            MobilityField(placeholder: "Green", text: $colour).accessibilityIdentifier("pilot-colour")
            if type.maxSeats > 1 {
                FieldTitle("Passenger seats")
                SeatStepper(value: $seats, range: 1...type.maxSeats)
            }
            ErrorText(error).padding(.top, Spacing.s)
            BusyButton(title: "Save and continue", busy: saving) { save() }
                .padding(.top, Spacing.s)
                .accessibilityIdentifier("pilot-save-details")
            if let onCancel {
                Button("Cancel", action: onCancel).font(AppFont.semibold(15)).foregroundStyle(Brand.muted)
                    .frame(maxWidth: .infinity).disabled(saving)
            }
        }
        .onAppear {
            licence = app.licenceNumber ?? ""
            expiry = app.licenceExpiry.map(PilotRules.displayDate) ?? ""
            if let v = app.vehicle {
                type = v.type
                make = v.make
                model = v.model
                colour = v.colour
                registration = v.registration
                seats = v.seats
            }
        }
    }

    private func save() {
        let draft = PilotDetailsDraft(licenceNumber: licence, licenceExpiry: expiry, type: type, make: make, model: model,
                                      colour: colour, registration: registration, seats: seats)
        if let problem = PilotRules.problem(draft, today: RideRules.isoDay(.now)) {
            error = problem
            return
        }
        saving = true
        error = nil
        Task {
            defer { saving = false }
            do {
                onSaved(try await auth.requireMobilityAPI().savePilotDetails(draft))
            } catch {
                self.error = auth.describe(error) ?? "We couldn't save your details. Please try again."
            }
        }
    }
}

/// Take or choose a photo of one document, then upload it.
private struct PilotDocumentSheet: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    let kind: DocumentKind
    let app: PilotApplication
    let onUploaded: (PilotApplication) -> Void

    @State private var png: Data?
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            MobilityScroll {
                Text(kind.hint).font(AppFont.regular(14)).foregroundStyle(Brand.slate)
                if let note = app.document(kind).flatMap({ $0.status == "rejected" ? $0.reviewNote : nil }) {
                    Label("Last time: \(note)", systemImage: "exclamationmark.circle")
                        .font(AppFont.medium(14)).foregroundStyle(Brand.danger)
                }
                PhotoInputSection(png: $png, preferFrontCamera: kind == .photo)
                ErrorText(error)
                if png != nil {
                    BusyButton(title: "Use this photo", busy: saving) { upload() }
                        .accessibilityIdentifier("pilot-doc-upload")
                }
            }
            .navigationTitle(kind.label)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(saving) } }
        }
        .interactiveDismissDisabled(saving)
    }

    private func upload() {
        guard let png else { return }
        guard let sized = DocumentImage.uploadPNG(from: png) else {
            error = "That photo couldn't be read. Try another one."
            return
        }
        saving = true
        error = nil
        Task {
            defer { saving = false }
            do {
                onUploaded(try await auth.requireMobilityAPI().uploadPilotDocument(kind, png: sized))
                dismiss()
            } catch {
                self.error = auth.describe(error) ?? "The upload didn't go through. Please try again."
            }
        }
    }
}
