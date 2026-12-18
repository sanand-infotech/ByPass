import SwiftUI

/// Passenger and Pilot home. Booking, offering rides and pilot setup arrive in the next days of the plan; for now this
/// shows the account, the role status and the role switcher. Same content as the Android MobilityHomeScreen.
struct MobilityHomeView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.openURL) private var openURL
    let me: MobilityMe
    let mode: AppMode

    @State private var cities: [City] = []
    @State private var showSwitcher = false
    @State private var editing = false
    @State private var confirmSignOut = false

    private var account: MobilityAccount? { me.account }
    private var cityName: String? { cities.first { $0.id == account?.cityId }?.label }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: Spacing.m) {
                        RoleChip(mode: mode) { showSwitcher = true }
                        Text("\(greeting), \(firstName)")
                            .font(AppFont.bold(30))
                            .foregroundStyle(Brand.ink)
                            .accessibilityAddTraits(.isHeader)
                    }
                    .padding(.vertical, Spacing.s)
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: Spacing.xs, bottom: 0, trailing: Spacing.xs))

                Section { statusCard }

                if let account {
                    Section("Profile") {
                        Button { editing = true } label: {
                            HStack(spacing: Spacing.m) {
                                Text(initials(account.name))
                                    .font(AppFont.bold(18))
                                    .foregroundStyle(Brand.onYellow)
                                    .frame(width: 52, height: 52)
                                    .background(Brand.yellow, in: Circle())
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(account.name).font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                                    Text(account.email ?? "").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").foregroundStyle(Brand.muted)
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("mobility-profile")
                        LabeledContent("Mobile", value: IndianMobile.format(account.mobile) ?? "Not on file")
                        LabeledContent("City", value: cityName ?? "—")
                        LabeledContent("Emergency contact", value: account.emergencyName.map { name in
                            [name, IndianMobile.format(account.emergencyPhone)].compactMap { $0 }.joined(separator: " · ")
                        } ?? "Not on file")
                        Button { editing = true } label: { Label("Edit profile", systemImage: "pencil") }
                            .accessibilityIdentifier("mobility-edit-profile")
                    }
                }

                Section {
                    ForEach(me.modes) { m in
                        HStack {
                            Text(m.title)
                            Spacer()
                            if m == mode {
                                StatusBadge(text: "Current", color: Brand.success)
                            } else if let status = roleStatusText(me, m) {
                                StatusBadge(text: status, color: Brand.warning)
                            }
                        }
                    }
                    Button { showSwitcher = true } label: {
                        Label(me.addableRoles.isEmpty ? "Switch role" : "Switch or add a role", systemImage: "arrow.left.arrow.right")
                    }
                    .accessibilityIdentifier("mobility-switch-role")
                } header: {
                    Text("Roles")
                } footer: {
                    Text("One account for every role. Switch any time.")
                }

                Section {
                    if let url = AppConfig.privacyPolicyURL { Button("Privacy policy") { openURL(url) } }
                    if let url = AppConfig.termsURL { Button("Terms of service") { openURL(url) } }
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                }

                Section {
                    Button("Sign out", role: .destructive) { confirmSignOut = true }
                        .frame(maxWidth: .infinity)
                        .accessibilityIdentifier("mobility-sign-out")
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { try? await auth.refreshMobility() }
            .toolbar(.hidden, for: .navigationBar)
        }
        .task { cities = (try? await auth.mobilityAPI()?.cities()) ?? [] }
        .sheet(isPresented: $showSwitcher) { RoleSwitcherSheet(me: me, current: mode) }
        .sheet(isPresented: $editing) {
            if let account { EditMobilityProfileView(account: account, cities: cities) }
        }
        .confirmationDialog("Sign out?", isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { Task { await auth.signOut() } }
        } message: {
            Text("You can sign in again with the same Apple or Google account.")
        }
    }

    private var firstName: String {
        account?.name.split(separator: " ").first.map(String.init) ?? "there"
    }

    private var greeting: String {
        switch Calendar.current.component(.hour, from: .now) {
        case 5..<12: "Good morning"
        case 12..<17: "Good afternoon"
        default: "Good evening"
        }
    }

    private func initials(_ name: String) -> String {
        name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
    }

    @ViewBuilder private var statusCard: some View {
        if mode == .pilot {
            let pilot = me.pilot
            if me.role(.pilot)?.isActive == true && pilot?.verification == "approved" {
                InfoCard(systemImage: "checkmark.seal.fill", tint: Brand.success, title: "You're an approved pilot",
                         message: "Offering rides and taking requests opens in the next update.")
            } else if pilot?.verification == "submitted" {
                InfoCard(systemImage: "hourglass", tint: Brand.info, title: "Documents under review",
                         message: "ByPass is checking your licence, vehicle and documents. We'll let you know when you're approved.")
            } else if pilot?.verification == "rejected" {
                InfoCard(systemImage: "exclamationmark.triangle.fill", tint: Brand.danger, title: "Changes needed",
                         message: pilot?.rejectionReason ?? "Some details or documents need to be fixed before you can drive.")
            } else {
                InfoCard(systemImage: "hourglass", tint: Brand.warning, title: "Finish your pilot setup",
                         message: "Next you'll add your driving licence, vehicle, RC, insurance and a photo. Pilot setup opens in the next app update.")
            }
        } else {
            InfoCard(systemImage: "info.circle.fill", tint: Brand.info, title: "Booking opens soon",
                     message: "Shared rides, quick rides and parcels are being switched on\(cityName.map { " in \($0)" } ?? ""). Your account is ready for when they go live.")
        }
    }
}

/// Short status shown next to a role, e.g. "Setup not finished". Nil when there is nothing to say.
func roleStatusText(_ me: MobilityMe, _ mode: AppMode) -> String? {
    guard mode == .pilot, let role = me.role(.pilot), !role.isActive else { return nil }
    switch me.pilot?.verification {
    case "submitted": return "Documents under review"
    case "rejected": return "Changes needed"
    default: return "Setup not finished"
    }
}

/// "Passenger ⌄": shows the current role and opens the switcher.
struct RoleChip: View {
    let mode: AppMode
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Spacing.s) {
                Image(systemName: mode.systemImage).foregroundStyle(Brand.info)
                Text(mode.title).font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
                Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(Brand.muted)
            }
            .padding(.horizontal, Spacing.m)
            .padding(.vertical, Spacing.s)
            .background(Brand.surface, in: Capsule())
            .overlay(Capsule().stroke(Brand.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Role: \(mode.title). Switch role")
        .accessibilityIdentifier("role-chip")
    }
}

struct InfoCard: View {
    let systemImage: String
    let tint: Color
    let title: String
    let message: String

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            Image(systemName: systemImage)
                .foregroundStyle(tint)
                .frame(width: 40, height: 40)
                .background(tint.opacity(0.14), in: Circle())
            VStack(alignment: .leading, spacing: Spacing.xs) {
                Text(title).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                Text(message).font(AppFont.regular(14)).foregroundStyle(Brand.slate).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, Spacing.xs)
        .accessibilityElement(children: .combine)
    }
}

/// Role switcher: every mode this login has, plus "Become a pilot / passenger" for the ones it doesn't.
/// `leaveBlockedReason` stops switching away from the current mode (an office driver on shift).
struct RoleSwitcherSheet: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    let me: MobilityMe
    let current: AppMode
    var leaveBlockedReason: String? = nil

    @State private var busy = false
    @State private var error: String?
    @State private var confirmAdd: MobilityRole?

    var body: some View {
        NavigationStack {
            List {
                if let leaveBlockedReason {
                    Section { Text(leaveBlockedReason).foregroundStyle(Brand.warning) }
                }
                Section {
                    ForEach(me.modes) { mode in
                        ChoiceRow(title: mode.title, subtitle: roleStatusText(me, mode) ?? mode.subtitle,
                                  systemImage: mode.systemImage, selected: mode == current, enabled: !busy) {
                            switchTo(mode)
                        }
                        .accessibilityIdentifier("switch-\(mode.rawValue)")
                    }
                }
                if !me.addableRoles.isEmpty {
                    Section("Add a role") {
                        ForEach(me.addableRoles, id: \.self) { role in
                            ChoiceRow(title: "Become a \(role.mode.title.lowercased())", subtitle: role.mode.subtitle,
                                      systemImage: role.mode.systemImage, selected: false,
                                      enabled: !busy && leaveBlockedReason == nil) {
                                confirmAdd = role
                            }
                            .accessibilityIdentifier("add-\(role.rawValue)")
                        }
                    }
                }
                if let error {
                    Section { Text(error).foregroundStyle(Brand.danger) }
                }
            }
            .navigationTitle("Switch role")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .alert(
            "Become a \(confirmAdd?.mode.title.lowercased() ?? "")?",
            isPresented: Binding(get: { confirmAdd != nil }, set: { if !$0 { confirmAdd = nil } }),
            presenting: confirmAdd
        ) { role in
            Button("Add") { add(role) }
            Button("Cancel", role: .cancel) {}
        } message: { role in
            Text(role == .passenger
                 ? "You can book rides and send parcels with this same account."
                 : "You'll add your driving licence, vehicle and documents next. ByPass checks them before you can take trips.")
        }
    }

    private func switchTo(_ mode: AppMode) {
        guard mode != current, !busy, leaveBlockedReason == nil else { return }
        busy = true
        dismiss()
        Task { await auth.switchMode(mode) }
    }

    private func add(_ role: MobilityRole) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                try await auth.addRole(role)
                dismiss()
            } catch {
                self.error = (error as? PortalAPIError)?.message ?? "We couldn't add this role. Please try again."
            }
        }
    }
}

/// Edit name, mobile, city and emergency contact. Sends only what changed.
struct EditMobilityProfileView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    let account: MobilityAccount
    let cities: [City]

    @State private var name = ""
    @State private var mobile = ""
    @State private var cityId: Int?
    @State private var emergencyName = ""
    @State private var emergencyPhone = ""
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Full name") {
                    TextField("Your name", text: $name).textContentType(.name).accessibilityIdentifier("edit-name")
                }
                Section("Mobile number") { PhoneField(text: $mobile).accessibilityIdentifier("edit-mobile") }
                if cities.count > 1 {
                    Section("City") {
                        ForEach(cities) { c in
                            ChoiceRow(title: c.name, subtitle: c.state, systemImage: "building.2", selected: c.id == cityId) { cityId = c.id }
                        }
                    }
                }
                Section("Emergency contact") {
                    TextField("Name", text: $emergencyName).textContentType(.name).accessibilityIdentifier("edit-emergency-name")
                    PhoneField(text: $emergencyPhone).accessibilityIdentifier("edit-emergency-phone")
                }
                if let error {
                    Section { Text(error).foregroundStyle(Brand.danger).accessibilityIdentifier("edit-error") }
                }
            }
            .navigationTitle("Edit profile")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(saving) }
                ToolbarItem(placement: .confirmationAction) {
                    if saving { ProgressView() } else { Button("Save") { save() }.accessibilityIdentifier("edit-save") }
                }
            }
        }
        .onAppear {
            name = account.name
            mobile = IndianMobile.local(account.mobile)
            cityId = account.cityId
            emergencyName = account.emergencyName ?? ""
            emergencyPhone = IndianMobile.local(account.emergencyPhone)
        }
    }

    private func save() {
        // The server keeps a field when it is not sent, so an emergency contact can be changed but not removed.
        if let problem = OnboardingRules.about(name: name, mobile: mobile, cityId: cityId)
            ?? OnboardingRules.emergency(ownMobile: mobile, name: emergencyName, phone: emergencyPhone)
            ?? (account.emergencyPhone != nil && emergencyPhone.trimmingCharacters(in: .whitespaces).isEmpty
                ? "An emergency contact can be changed but not removed." : nil) {
            error = problem
            return
        }
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedEmergencyName = emergencyName.trimmingCharacters(in: .whitespacesAndNewlines)
        let newMobile = IndianMobile.normalize(mobile)
        let newEmergency = emergencyPhone.isEmpty ? nil : IndianMobile.normalize(emergencyPhone)
        let changes = MobilityAPI.ProfileChanges(
            name: trimmedName != account.name ? trimmedName : nil,
            mobile: newMobile != account.mobile ? newMobile : nil,
            cityId: cityId != account.cityId ? cityId : nil,
            emergencyName: !trimmedEmergencyName.isEmpty && trimmedEmergencyName != account.emergencyName ? trimmedEmergencyName : nil,
            emergencyPhone: newEmergency != account.emergencyPhone ? newEmergency : nil
        )
        if changes.isEmpty {
            dismiss()
            return
        }
        saving = true
        error = nil
        Task {
            defer { saving = false }
            do {
                try await auth.updateProfile(changes)
                dismiss()
            } catch {
                self.error = (error as? PortalAPIError)?.message ?? "We couldn't save your changes. Please try again."
            }
        }
    }
}
