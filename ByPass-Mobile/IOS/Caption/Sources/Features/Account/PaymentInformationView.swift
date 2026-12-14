import SwiftUI

enum DriverPaymentMethodType: String, CaseIterable, Identifiable, Sendable {
    case bankAccount
    case zelle
    case paypal
    case venmo
    case cashApp
    case other

    var id: String { rawValue }

    var title: String {
        switch self {
        case .bankAccount: "Bank account (ACH)"
        case .zelle: "Zelle"
        case .paypal: "PayPal"
        case .venmo: "Venmo"
        case .cashApp: "Cash App"
        case .other: "Other"
        }
    }

    var detailPrompt: String {
        switch self {
        case .bankAccount: "Account details"
        case .zelle: "Zelle email or phone"
        case .paypal: "PayPal email"
        case .venmo: "Venmo username"
        case .cashApp: "Cash App $cashtag"
        case .other: "Payment handle or email"
        }
    }
}

struct DriverPaymentMethod: Identifiable, Sendable, Hashable {
    let id: String
    let type: DriverPaymentMethodType
    /// A safe label returned by the payment API, such as "•••• 1234".
    let maskedDetail: String
    let isDefault: Bool
}

struct DriverPaymentMethodDraft: Sendable {
    let type: DriverPaymentMethodType
    let accountHolder: String
    let routingNumber: String
    let accountNumber: String
    let accountType: String
    let paymentHandle: String
}

protocol DriverPaymentInformationAPI: Sendable {
    func fetch(driverId: Int64) async throws -> [DriverPaymentMethod]
    func save(_ draft: DriverPaymentMethodDraft, driverId: Int64) async throws -> DriverPaymentMethod
    func setDefault(methodId: String, driverId: Int64) async throws
    func delete(methodId: String, driverId: Int64) async throws
}

struct PaymentInformationAPIUnavailable: LocalizedError {
    var errorDescription: String? {
        "Secure payout enrollment is not connected yet. Your payment details have not been saved."
    }
}

/// Temporary API boundary. Replace with the secure payout-provider client when it is available.
struct UnconnectedDriverPaymentInformationAPI: DriverPaymentInformationAPI {
    func fetch(driverId: Int64) async throws -> [DriverPaymentMethod] {
        throw PaymentInformationAPIUnavailable()
    }

    func save(_ draft: DriverPaymentMethodDraft, driverId: Int64) async throws -> DriverPaymentMethod {
        throw PaymentInformationAPIUnavailable()
    }

    func setDefault(methodId: String, driverId: Int64) async throws {
        throw PaymentInformationAPIUnavailable()
    }

    func delete(methodId: String, driverId: Int64) async throws {
        throw PaymentInformationAPIUnavailable()
    }
}

struct PaymentInformationView: View {
    let user: DBUser
    var api: any DriverPaymentInformationAPI = UnconnectedDriverPaymentInformationAPI()

    @State private var methods: [DriverPaymentMethod] = []
    @State private var isLoading = true
    @State private var loadError: String?
    @State private var operationError: String?
    @State private var showingEditor = false
    @State private var methodToDelete: DriverPaymentMethod?

    var body: some View {
        List {
            Section {
                Label {
                    Text("Add a bank account, Zelle, PayPal, Venmo, Cash App, or another supported payout method.")
                        .font(AppFont.regular(14))
                        .foregroundStyle(Brand.ink)
                } icon: {
                    Image(systemName: "lock.shield")
                        .foregroundStyle(Brand.info)
                }
                Text("Payout details are not stored on this device. Secure enrollment will be enabled when the payout service is connected.")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            } header: {
                Text("Secure payment details")
            }

            Section("Your payment methods") {
                if let operationError {
                    Text(operationError)
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.danger)
                }
                if isLoading {
                    ProgressView("Loading payment methods…")
                } else if let loadError {
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        Text("Payment methods are unavailable")
                            .font(AppFont.semibold(15))
                            .foregroundStyle(Brand.ink)
                        Text(loadError)
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.muted)
                        Button("Try again") { Task { await load() } }
                    }
                } else if methods.isEmpty {
                    Text("No payment methods added.")
                        .font(AppFont.regular(14))
                        .foregroundStyle(Brand.muted)
                } else {
                    ForEach(methods) { method in
                        HStack(spacing: Spacing.m) {
                            Image(systemName: method.type == .bankAccount ? "building.columns" : "creditcard")
                                .foregroundStyle(Brand.info)
                            VStack(alignment: .leading, spacing: 3) {
                                HStack(spacing: Spacing.s) {
                                    Text(method.type.title)
                                        .font(AppFont.semibold(15))
                                        .foregroundStyle(Brand.ink)
                                    if method.isDefault {
                                        StatusBadge(text: "Default", color: Brand.success)
                                    }
                                }
                                Text(method.maskedDetail)
                                    .font(AppFont.regular(13))
                                    .foregroundStyle(Brand.muted)
                            }
                            Spacer()
                            Menu {
                                if !method.isDefault {
                                    Button("Set as default", systemImage: "checkmark.circle") {
                                        Task { await setDefault(method) }
                                    }
                                }
                                Button("Remove", systemImage: "trash", role: .destructive) {
                                    methodToDelete = method
                                }
                            } label: {
                                Image(systemName: "ellipsis")
                            }
                            .accessibilityLabel("Manage \(method.type.title)")
                        }
                        .padding(.vertical, Spacing.xs)
                    }
                }
            }

            Section {
                Button {
                    showingEditor = true
                } label: {
                    Label("Add payment method", systemImage: "plus.circle.fill")
                        .font(AppFont.semibold(15))
                        .foregroundStyle(Brand.ink)
                }
                .accessibilityIdentifier("add-payment-method")
            }
        }
        .scrollContentBackground(.hidden)
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Payment information")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $showingEditor) {
            AddPaymentMethodView(driverId: user.driverId, api: api) {
                await load()
            }
        }
        .confirmationDialog(
            "Remove payment method?",
            isPresented: Binding(
                get: { methodToDelete != nil },
                set: { if !$0 { methodToDelete = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) {
                guard let methodToDelete else { return }
                Task { await remove(methodToDelete) }
            }
            Button("Cancel", role: .cancel) { methodToDelete = nil }
        } message: {
            Text("This method will be removed from your payout profile.")
        }
    }

    private func load() async {
        guard let driverId = user.driverId else {
            isLoading = false
            loadError = "No driver record is linked to this account."
            return
        }
        isLoading = true
        defer { isLoading = false }
        do {
            methods = try await api.fetch(driverId: driverId)
            loadError = nil
            operationError = nil
        } catch {
            methods = []
            loadError = error.localizedDescription
        }
    }

    private func remove(_ method: DriverPaymentMethod) async {
        guard let driverId = user.driverId else {
            operationError = "No driver record is linked to this account."
            return
        }
        do {
            try await api.delete(methodId: method.id, driverId: driverId)
            methods.removeAll { $0.id == method.id }
            operationError = nil
        } catch {
            operationError = error.localizedDescription
        }
        methodToDelete = nil
    }

    private func setDefault(_ method: DriverPaymentMethod) async {
        guard let driverId = user.driverId else {
            operationError = "No driver record is linked to this account."
            return
        }
        do {
            try await api.setDefault(methodId: method.id, driverId: driverId)
            methods = try await api.fetch(driverId: driverId)
            operationError = nil
        } catch {
            operationError = error.localizedDescription
        }
    }
}

private struct AddPaymentMethodView: View {
    @Environment(\.dismiss) private var dismiss

    let driverId: Int64?
    let api: any DriverPaymentInformationAPI
    let onSaved: () async -> Void

    @State private var type: DriverPaymentMethodType = .bankAccount
    @State private var accountHolder = ""
    @State private var routingNumber = ""
    @State private var accountNumber = ""
    @State private var accountType = "Checking"
    @State private var paymentHandle = ""
    @State private var isSaving = false
    @State private var errorMessage: String?

    private var canSave: Bool {
        switch type {
        case .bankAccount:
            return !accountHolder.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && routingNumber.filter(\.isNumber).count == 9
                && (4...17).contains(accountNumber.filter(\.isNumber).count)
        case .zelle, .paypal, .venmo, .cashApp, .other:
            return !paymentHandle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Payment method", selection: $type) {
                        ForEach(DriverPaymentMethodType.allCases) { method in
                            Text(method.title).tag(method)
                        }
                    }

                    if type == .bankAccount {
                        TextField("Name on account", text: $accountHolder)
                            .textContentType(.name)
                            .textInputAutocapitalization(.words)
                        SecureField("9-digit routing number", text: $routingNumber)
                            .keyboardType(.numberPad)
                        SecureField("Account number", text: $accountNumber)
                            .keyboardType(.numberPad)
                        Picker("Account type", selection: $accountType) {
                            Text("Checking").tag("Checking")
                            Text("Savings").tag("Savings")
                        }
                    } else {
                        TextField(type.detailPrompt, text: $paymentHandle)
                            .textContentType(type == .paypal || type == .zelle ? .emailAddress : .username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(type == .zelle || type == .paypal ? .emailAddress : .default)
                    }
                } header: {
                    Text("Payment method")
                } footer: {
                    Text("Your details will not be stored on this device. They can only be saved after secure payout enrollment is connected.")
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage)
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.danger)
                    }
                }
            }
            .navigationTitle("Add payment method")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isSaving ? "Saving…" : "Save") {
                        Task { await save() }
                    }
                    .disabled(!canSave || isSaving)
                }
            }
            .interactiveDismissDisabled(isSaving)
            .onDisappear {
                accountHolder = ""
                routingNumber = ""
                accountNumber = ""
                paymentHandle = ""
            }
        }
    }

    private func save() async {
        guard let driverId else {
            errorMessage = "No driver record is linked to this account."
            return
        }
        isSaving = true
        defer { isSaving = false }
        let draft = DriverPaymentMethodDraft(
            type: type,
            accountHolder: accountHolder,
            routingNumber: routingNumber.filter(\.isNumber),
            accountNumber: accountNumber.filter(\.isNumber),
            accountType: accountType,
            paymentHandle: paymentHandle.trimmingCharacters(in: .whitespacesAndNewlines)
        )
        do {
            _ = try await api.save(draft, driverId: driverId)
            await onSaved()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
