import SwiftUI

/// Ask the office to update or correct a profile detail. Nothing changes until they approve it.
struct ProfileUpdateRequestView: View {
    let support: SupportViewModel
    let user: DBUser
    var initialField: ProfileField = .name

    @Environment(\.dismiss) private var dismiss
    @State private var field: ProfileField = .name
    @State private var value = ""
    @State private var reason = ""
    @State private var isSending = false
    @State private var errorText: String?
    @State private var sent = false
    @FocusState private var valueFocused: Bool

    static func current(_ field: ProfileField, of user: DBUser) -> String? {
        let raw: String? = switch field {
        case .name: user.name
        case .mobile: user.mobile
        case .alternatePhone: user.driverProfile?.alternatePhone
        case .email: user.email
        case .bloodGroup: user.driverProfile?.bloodGroup
        }
        return raw?.isEmpty == false ? raw : nil
    }

    private var current: String? { Self.current(field, of: user) }
    private var pending: ProfileChangeRequest? { support.pendingRequest(for: field) }
    private var problem: String? { value.isEmpty ? nil : field.problem(with: value, current: current) }
    private var canSend: Bool {
        !value.isEmpty && field.problem(with: value, current: current) == nil && pending == nil && !isSending
    }

    var body: some View {
        NavigationStack {
            Group {
                if sent { sentState } else { form }
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(sent ? "Request sent" : "Update my details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(sent ? "Done" : "Cancel") { dismiss() }
                }
            }
            .onAppear { field = initialField }
        }
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                Label("The office checks every change before it appears on your profile. Your current details stay in use until then.",
                      systemImage: "checkmark.shield.fill")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.slate)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .card()

                VStack(alignment: .leading, spacing: Spacing.s) {
                    label("What to update")
                    Picker("Detail", selection: $field) {
                        ForEach(ProfileField.allCases) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.menu)
                    .tint(Brand.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(Spacing.s)
                    .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                    .accessibilityIdentifier("profile-field-picker")
                    .onChange(of: field) { value = ""; errorText = nil }
                }

                VStack(alignment: .leading, spacing: Spacing.xs) {
                    label("On file now")
                    Text(current ?? "Not on file")
                        .font(AppFont.semibold(16))
                        .foregroundStyle(current == nil ? Brand.muted : Brand.ink)
                }

                if let pending {
                    VStack(alignment: .leading, spacing: 4) {
                        StatusBadge(text: pending.status.title, color: pending.status.color)
                        Text("You asked to change this to \"\(pending.requestedValue)\" on \(pending.createdAt.formatted(date: .abbreviated, time: .omitted)). Wait for the office to review it before asking again.")
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.slate)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .card()
                    .accessibilityIdentifier("profile-request-pending")
                } else {
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        label("New \(field.title.lowercased())")
                        input
                        if let problem {
                            Text(problem).font(AppFont.regular(12)).foregroundStyle(Brand.danger)
                        } else if field == .email {
                            Text("This is the email on your profile. The office updates your sign-in email separately if needed.")
                                .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                        }
                    }
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        label("Reason (optional)")
                        TextField("e.g. spelling mistake, new number", text: $reason, axis: .vertical)
                            .lineLimit(2...4)
                            .padding(Spacing.m)
                            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                            .accessibilityIdentifier("profile-reason")
                    }
                }

                if let errorText {
                    Label(errorText, systemImage: "exclamationmark.triangle.fill")
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.danger)
                }
            }
            .padding(Spacing.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            Button {
                Task { await send() }
            } label: {
                if isSending { ProgressView().tint(Brand.onYellow) } else { Text("Send for approval") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!canSend)
            .opacity(canSend ? 1 : 0.5)
            .accessibilityIdentifier("profile-request-send")
            .padding(.horizontal, Spacing.l)
            .padding(.vertical, Spacing.m)
            .background(.regularMaterial)
        }
    }

    @ViewBuilder
    private var input: some View {
        if field == .bloodGroup {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.s), count: 4), spacing: Spacing.s) {
                ForEach(ProfileField.bloodGroups, id: \.self) { group in
                    let isOn = value == group
                    Button(group) { value = group }
                        .font(AppFont.semibold(15))
                        .foregroundStyle(isOn ? Brand.onYellow : Brand.ink)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(isOn ? Brand.yellow : Brand.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(isOn ? .clear : Brand.border))
                        .accessibilityIdentifier("blood-\(group)")
                }
            }
        } else {
            TextField(placeholder, text: $value)
                .keyboardType(keyboard)
                .textContentType(contentType)
                .textInputAutocapitalization(field == .name ? .words : .never)
                .autocorrectionDisabled(field != .name)
                .focused($valueFocused)
                .font(AppFont.semibold(16))
                .padding(Spacing.m)
                .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                    .stroke(problem != nil ? Brand.danger : (valueFocused ? Brand.yellow : Brand.border), lineWidth: 1.5))
                .accessibilityIdentifier("profile-new-value")
        }
    }

    private var placeholder: String {
        switch field {
        case .name: "First and last name"
        case .mobile, .alternatePhone: "+1 415 555 0100"
        case .email: "name@example.com"
        case .bloodGroup: ""
        }
    }

    private var keyboard: UIKeyboardType {
        switch field {
        case .mobile, .alternatePhone: .phonePad
        case .email: .emailAddress
        default: .default
        }
    }

    private var contentType: UITextContentType? {
        switch field {
        case .name: .name
        case .mobile, .alternatePhone: .telephoneNumber
        case .email: .emailAddress
        case .bloodGroup: nil
        }
    }

    private var sentState: some View {
        VStack(spacing: Spacing.m) {
            Image(systemName: "checkmark.seal.fill").font(.system(size: 56)).foregroundStyle(Brand.success)
            Text("Sent for approval").font(AppFont.bold(20)).foregroundStyle(Brand.ink)
            Text("The office will review your new \(field.title.lowercased()). Your profile shows the change once it's approved.")
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
                .multilineTextAlignment(.center)
        }
        .padding(Spacing.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func label(_ text: String) -> some View {
        Text(text).font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
    }

    private func send() async {
        isSending = true
        errorText = nil
        defer { isSending = false }
        do {
            try await support.requestChange(field: field, current: current, value: value, reason: reason)
            withAnimation(Motion.snappy) { sent = true }
        } catch {
            errorText = (error as? LocalizedError)?.errorDescription ?? "Could not send your request. Check your connection and try again."
        }
    }
}
