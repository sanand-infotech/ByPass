import SwiftUI

/// First sign-in with Apple or Google: who you are (name, mobile, city), an emergency contact, then Passenger and/or
/// Pilot. Nothing is saved until the last step, which creates the account in one call. Same steps as Android.
struct OnboardingView: View {
    @Environment(AuthService.self) private var auth
    let suggestedName: String?
    let email: String?
    var fromOrganization = false

    private enum Step: Int, CaseIterable { case about, emergency, roles }

    @State private var step: Step = .about
    @State private var draft = OnboardingDraft(name: "", mobile: "", cityId: nil, emergencyName: "", emergencyPhone: "", roles: [.passenger])
    @State private var cities: [City]?
    @State private var citiesError: String?
    @State private var error: String?
    @State private var saving = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    header
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: Spacing.xs, bottom: 0, trailing: Spacing.xs))

                switch step {
                case .about: aboutStep
                case .emergency: emergencyStep
                case .roles: rolesStep
                }
            }
            .listStyle(.insetGrouped)
            .scrollDismissesKeyboard(.interactively)
            .animation(Motion.snappy, value: step)
            .safeAreaInset(edge: .bottom) { footer }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if step == .about {
                        Button(fromOrganization ? "Cancel" : "Use another account") {
                            Task { if fromOrganization { await auth.switchMode(.organization) } else { await auth.signOut() } }
                        }
                        .disabled(saving)
                        .accessibilityIdentifier("onboarding-leave")
                    } else {
                        Button { back() } label: { Image(systemName: "chevron.left") }
                            .disabled(saving)
                            .accessibilityLabel("Back")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Text("Step \(step.rawValue + 1) of \(Step.allCases.count)")
                        .font(AppFont.medium(13))
                        .foregroundStyle(Brand.muted)
                }
            }
        }
        .task {
            if draft.name.isEmpty { draft.name = suggestedName ?? "" }
            await loadCities()
        }
    }

    // MARK: Steps

    private var header: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            ProgressView(value: Double(step.rawValue + 1), total: Double(Step.allCases.count))
                .tint(Brand.info)
                .padding(.bottom, Spacing.s)
            Text(title).font(AppFont.bold(28)).foregroundStyle(Brand.ink).accessibilityAddTraits(.isHeader)
            Text(subtitle).font(AppFont.regular(15)).foregroundStyle(Brand.muted).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, Spacing.s)
    }

    private var title: String {
        switch step {
        case .about: "Welcome to ByPass"
        case .emergency: "Emergency contact"
        case .roles: "How will you use ByPass?"
        }
    }

    private var subtitle: String {
        switch step {
        case .about: email.map { "You're signed in as \($0). Tell us a little about yourself." } ?? "Tell us a little about yourself."
        case .emergency: "Someone we can call if something goes wrong on a trip. We only use it in an emergency."
        case .roles: "Choose one or both. You can add the other later from your account."
        }
    }

    @ViewBuilder private var aboutStep: some View {
        Section("Full name") {
            TextField("As on your ID", text: $draft.name)
                .textContentType(.name)
                .accessibilityIdentifier("onboarding-name")
        }
        Section {
            PhoneField(text: $draft.mobile).accessibilityIdentifier("onboarding-mobile")
        } header: {
            Text("Mobile number")
        } footer: {
            Text("Used for your trips and your account.")
        }
        Section("City") {
            if let cities {
                if cities.isEmpty {
                    Text("ByPass isn't open for sign-ups in any city yet. Please check back soon.")
                        .font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                }
                ForEach(cities) { city in
                    ChoiceRow(title: city.name, subtitle: city.state, systemImage: "building.2", selected: draft.cityId == city.id) {
                        draft.cityId = city.id
                        error = nil
                    }
                    .accessibilityIdentifier("onboarding-city-\(city.id)")
                }
            } else if let citiesError {
                Text(citiesError).font(AppFont.regular(14)).foregroundStyle(Brand.danger)
                Button("Try again") { Task { await loadCities() } }
            } else {
                HStack { Spacer(); ProgressView(); Spacer() }
            }
        }
    }

    @ViewBuilder private var emergencyStep: some View {
        Section("Name") {
            TextField("e.g. Priya Shah", text: $draft.emergencyName)
                .textContentType(.name)
                .accessibilityIdentifier("onboarding-emergency-name")
        }
        Section("Mobile number") {
            PhoneField(text: $draft.emergencyPhone).accessibilityIdentifier("onboarding-emergency-phone")
        }
    }

    @ViewBuilder private var rolesStep: some View {
        Section {
            ChoiceRow(title: "Passenger", subtitle: "Book shared rides and quick rides, and send parcels.",
                      systemImage: AppMode.passenger.systemImage, selected: draft.roles.contains(.passenger), multiSelect: true) {
                toggle(.passenger)
            }
            .accessibilityIdentifier("onboarding-role-passenger")
            ChoiceRow(title: "Pilot", subtitle: "Drive your own vehicle: offer seats on your route, take quick rides and deliver parcels.",
                      systemImage: AppMode.pilot.systemImage, selected: draft.roles.contains(.pilot), multiSelect: true) {
                toggle(.pilot)
            }
            .accessibilityIdentifier("onboarding-role-pilot")
        } footer: {
            if draft.roles.contains(.pilot) {
                Text("Pilots add their driving licence, vehicle and documents next. ByPass checks them before you can take trips.")
            }
        }
    }

    // MARK: Footer and actions

    private var footer: some View {
        VStack(spacing: Spacing.s) {
            if let error {
                Text(error)
                    .font(AppFont.medium(13))
                    .foregroundStyle(Brand.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("onboarding-error")
            }
            Button {
                next()
            } label: {
                if saving { ProgressView().tint(Brand.onYellow) } else { Text(step == .roles ? "Create account" : "Continue") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(saving || (step == .about && cities == nil))
            .accessibilityIdentifier("onboarding-next")
            if step == .emergency && draft.emergencyName.isEmpty && draft.emergencyPhone.isEmpty {
                Button("Add later") { error = nil; step = .roles }
                    .font(AppFont.semibold(15))
                    .foregroundStyle(Brand.muted)
                    .accessibilityIdentifier("onboarding-skip-emergency")
            }
        }
        .padding(.horizontal, Spacing.xl)
        .padding(.vertical, Spacing.m)
        .background(.bar)
    }

    private func toggle(_ role: MobilityRole) {
        if draft.roles.contains(role) { draft.roles.remove(role) } else { draft.roles.insert(role) }
        error = nil
    }

    private func problem(for step: Step) -> String? {
        switch step {
        case .about: OnboardingRules.about(name: draft.name, mobile: draft.mobile, cityId: draft.cityId)
        case .emergency: OnboardingRules.emergency(ownMobile: draft.mobile, name: draft.emergencyName, phone: draft.emergencyPhone)
        case .roles: OnboardingRules.problem(draft)
        }
    }

    private func back() {
        error = nil
        if let previous = Step(rawValue: step.rawValue - 1) { step = previous }
    }

    private func next() {
        if let problem = problem(for: step) {
            error = problem
            return
        }
        error = nil
        if let following = Step(rawValue: step.rawValue + 1) {
            step = following
            return
        }
        saving = true
        Task {
            defer { saving = false }
            do {
                try await auth.completeOnboarding(draft)
            } catch {
                self.error = (error as? PortalAPIError)?.message ?? "We couldn't create your account. Please try again."
            }
        }
    }

    private func loadCities() async {
        citiesError = nil
        guard let api = auth.mobilityAPI() else {
            citiesError = "Could not reach the app service."
            return
        }
        do {
            let list = try await api.cities()
            cities = list
            if draft.cityId == nil, list.count == 1 { draft.cityId = list[0].id }
        } catch {
            citiesError = (error as? PortalAPIError)?.message ?? "We couldn't load the cities. Check your connection."
        }
    }
}

/// "+91" and a phone-pad field for a 10-digit Indian mobile number.
struct PhoneField: View {
    @Binding var text: String

    var body: some View {
        HStack(spacing: Spacing.s) {
            Text("+91").foregroundStyle(Brand.ink)
            TextField("98765 43210", text: $text)
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
                .onChange(of: text) { _, value in
                    let cleaned = String(value.filter { $0.isNumber || $0 == " " }.prefix(12))
                    if cleaned != value { text = cleaned }
                }
        }
    }
}

/// A selectable row with an icon and a check (role choice, city choice).
struct ChoiceRow: View {
    let title: String
    let subtitle: String?
    let systemImage: String
    let selected: Bool
    var multiSelect = false
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Spacing.m) {
                Image(systemName: systemImage)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Brand.info)
                    .frame(width: 40, height: 40)
                    .background(Brand.info.opacity(selected ? 0.18 : 0.10), in: Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                    if let subtitle {
                        Text(subtitle).font(AppFont.regular(13)).foregroundStyle(Brand.muted).fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 22))
                    .foregroundStyle(selected ? Brand.info : Brand.muted.opacity(0.5))
            }
            .contentShape(Rectangle())
            .padding(.vertical, Spacing.xs)
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    }
}
