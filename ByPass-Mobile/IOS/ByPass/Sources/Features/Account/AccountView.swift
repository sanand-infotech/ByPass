import SwiftUI

struct AccountView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.openURL) private var openURL
    @AppStorage("appearance") private var appearance = AppearanceMode.system.rawValue
    let user: DBUser
    @State private var activeSetup: DriverRequirement?
    @Environment(ShiftViewModel.self) private var shift: ShiftViewModel?
    /// Design-mode shortcut: `-openShiftHistory` opens Shift history directly, for screenshots.
    @State private var openShiftHistory = AccountView.debugOpensShiftHistory
    /// Design-mode shortcut: `-openMyDocuments` opens My Documents directly, for screenshots.
    @State private var openMyDocuments = AccountView.debugFlag("-openMyDocuments")
    /// Design-mode shortcut: `-openEarnings` opens Earnings directly.
    @State private var openEarnings = AccountView.debugFlag("-openEarnings")
    /// Design-mode shortcut: `-openSupport` / `-openProfile` open those screens directly.
    @State private var openSupport = AccountView.debugFlag("-openSupport")
    @State private var openProfile = AccountView.debugFlag("-openProfile")
    @Environment(SupportViewModel.self) private var support: SupportViewModel?
    @State private var showReport = false
    @State private var showDeleteAccount = false
    @State private var reportedTicket: Int64?
    private let isDemo = DemoMode.isActive
    @State private var showSwitcher = false

    var body: some View {
        NavigationStack {
            List {
                if isDemo {
                    Section {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Demo with sample data").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                                Text("Nothing you do here is sent to an office. Exit the demo to sign in.")
                                    .font(AppFont.regular(12))
                                    .foregroundStyle(Brand.muted)
                            }
                        } icon: {
                            Image(systemName: "play.rectangle.fill").foregroundStyle(Brand.info)
                        }
                        .accessibilityIdentifier("demo-banner")
                    }
                }

                if !auth.missingRequirements(for: user).isEmpty {
                    Section {
                        ForEach(auth.missingRequirements(for: user)) { requirement in
                            Button {
                                activeSetup = requirement
                            } label: {
                                HStack(spacing: Spacing.m) {
                                    Image(systemName: "exclamationmark.circle.fill")
                                        .foregroundStyle(Brand.warning)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("Missing: \(requirement.title)")
                                            .font(AppFont.semibold(15))
                                            .foregroundStyle(Brand.ink)
                                        Text("Required before you can start an assigned trip")
                                            .font(AppFont.regular(12))
                                            .foregroundStyle(Brand.muted)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .foregroundStyle(Brand.muted)
                                }
                            }
                        }
                    } header: {
                        Text("Complete your profile")
                    }
                    .sheet(item: $activeSetup) { requirement in
                        SetupStepView(requirement: requirement, user: user)
                    }
                }

                Section {
                    NavigationLink {
                        ProfileView(user: user)
                    } label: {
                        profileHeader
                    }
                }

                Section("Shift") {
                    NavigationLink {
                        HistoryView(loader: auth.historyLoaderOrFailure(for: user))
                    } label: {
                        row(icon: "clock.arrow.circlepath", title: "Trip history")
                    }
                    if let shift {
                        NavigationLink {
                            ShiftHistoryView(shift: shift)
                        } label: {
                            row(icon: "steeringwheel", title: "Shift history")
                        }
                    }
                    NavigationLink {
                        DocumentsView(user: user)
                    } label: {
                        row(icon: "doc.text.fill", title: "Documents & vehicle")
                    }
                }

                Section("Account") {
                    NavigationLink {
                        ProfileView(user: user)
                    } label: {
                        row(icon: "person.text.rectangle", title: "Driver profile")
                    }
                    NavigationLink {
                        EarningsView(loader: auth.earningsSummaryLoader())
                    } label: {
                        row(icon: "dollarsign.circle", title: "Earnings")
                    }
                    NavigationLink {
                        ChangePasswordView()
                    } label: {
                        row(icon: "lock.rotation", title: "Change password")
                    }
                }

                if !isDemo, let me = auth.mobility {
                    Section {
                        Button {
                            if shift?.isOnShift != true, me.onboardingRequired {
                                auth.startOnboarding(name: user.name, email: user.email)
                            } else {
                                showSwitcher = true
                            }
                        } label: {
                            row(icon: "arrow.left.arrow.right", title: me.modes.count > 1 ? "Switch role" : "Become a passenger or pilot")
                        }
                        .accessibilityIdentifier("account-switch-role")
                        .sheet(isPresented: $showSwitcher) {
                            RoleSwitcherSheet(
                                me: me,
                                current: .organization,
                                leaveBlockedReason: shift?.isOnShift == true ? "Pull in to end your shift before switching role." : nil
                            )
                        }
                    } header: {
                        Text("Roles")
                    } footer: {
                        Text(me.modes.count > 1 ? "Use the same account as a passenger or pilot." : "Ride or drive with ByPass using this same account.")
                    }
                }

                Section("Settings") {
                    Picker(selection: $appearance) {
                        ForEach(AppearanceMode.allCases) { Text($0.title).tag($0.rawValue) }
                    } label: {
                        Label("Appearance", systemImage: "circle.lefthalf.filled")
                    }
                    .pickerStyle(.menu)
                }

                Section("Support") {
                    if let support {
                        Button {
                            showReport = true
                        } label: {
                            row(icon: "flag", title: "Report a problem")
                        }
                        .disabled(!support.isEnabled)
                        .accessibilityIdentifier("account-report")
                        NavigationLink {
                            SupportView(support: support, tripLoader: auth.historyLoaderOrFailure(for: user))
                        } label: {
                            HStack {
                                row(icon: "lifepreserver", title: "Support tickets")
                                Spacer()
                                if support.needsReplyCount > 0 {
                                    StatusBadge(text: "\(support.needsReplyCount) new repl\(support.needsReplyCount == 1 ? "y" : "ies")", color: Brand.warning)
                                } else if !support.activeTickets.isEmpty {
                                    Text("\(support.activeTickets.count) open")
                                        .font(AppFont.regular(13))
                                        .foregroundStyle(Brand.muted)
                                }
                            }
                        }
                        .accessibilityIdentifier("support-tickets")
                    }
                    if let mail = AppConfig.supportMailURL(subject: "ByPass support") {
                        Button {
                            openURL(mail)
                        } label: {
                            row(icon: "envelope", title: "Email support")
                        }
                    }
                    Button {
                        if let url = AppConfig.helpURL { openURL(url) }
                    } label: {
                        row(icon: "questionmark.circle", title: "Help website")
                    }
                    .foregroundStyle(Brand.ink)
                }

                Section("Privacy") {
                    Button {
                        if let url = AppConfig.privacyPolicyURL { openURL(url) }
                    } label: {
                        row(icon: "hand.raised", title: "Privacy policy")
                    }
                    Button {
                        if let url = AppConfig.termsURL { openURL(url) }
                    } label: {
                        row(icon: "doc.plaintext", title: "Terms of service")
                    }
                    Button {
                        showDeleteAccount = true
                    } label: {
                        Label {
                            Text("Delete account").font(AppFont.regular(16)).foregroundStyle(Brand.danger)
                        } icon: {
                            Image(systemName: "person.crop.circle.badge.minus").foregroundStyle(Brand.danger)
                        }
                    }
                    .accessibilityIdentifier("account-delete")
                }

                Section("About") {
                    LabeledContent("Version", value: appVersion)
                    LabeledContent("Build", value: appBuild)
                }

                Section {
                    Button(role: .destructive) {
                        Task { await auth.signOut() }
                    } label: {
                        HStack {
                            Spacer()
                            Text(isDemo ? "Exit demo" : "Sign out").font(AppFont.semibold(16))
                            Spacer()
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Account")
            // If the documents couldn't be read at launch, try again here so missing items show up.
            .task(id: user.id) { if !auth.documentsKnown { await auth.refreshDocuments(for: user) } }
            .refreshable { await auth.refreshDocuments(for: user) }
            .navigationDestination(isPresented: $openSupport) {
                if let support {
                    SupportView(support: support, tripLoader: auth.historyLoaderOrFailure(for: user))
                }
            }
            .sheet(isPresented: $showReport) {
                if let support {
                    NewTicketView(support: support, tripLoader: auth.historyLoaderOrFailure(for: user)) { ticket in
                        reportedTicket = ticket.id
                    }
                }
            }
            .sheet(isPresented: $showDeleteAccount) {
                DeleteAccountView(user: user, support: support)
            }
            .navigationDestination(item: $reportedTicket) { id in
                if let support { TicketDetailView(support: support, ticketId: id) }
            }
            .navigationDestination(isPresented: $openProfile) {
                ProfileView(user: user)
            }
            .navigationDestination(isPresented: $openEarnings) {
                EarningsView(loader: auth.earningsSummaryLoader())
            }
            .navigationDestination(isPresented: $openMyDocuments) {
                MyDocumentsView(user: user)
            }
            .navigationDestination(isPresented: $openShiftHistory) {
                if let shift { ShiftHistoryView(shift: shift) }
            }
        }
    }

    private static func debugFlag(_ name: String) -> Bool {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains(name)
        #else
        return false
        #endif
    }

    private static var debugOpensShiftHistory: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains("-openShiftHistory")
        #else
        return false
        #endif
    }

    private var profileHeader: some View {
        HStack(spacing: Spacing.l) {
            Text(initials)
                .font(AppFont.bold(20))
                .foregroundStyle(Brand.onYellow)
                .frame(width: 58, height: 58)
                .background(Brand.yellow, in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(user.name ?? "Driver").font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                Text(user.email ?? "").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            }
        }
        .padding(.vertical, Spacing.xs)
    }

    private func row(icon: String, title: String) -> some View {
        Label {
            Text(title).font(AppFont.regular(16)).foregroundStyle(Brand.ink)
        } icon: {
            Image(systemName: icon).foregroundStyle(Brand.muted)
        }
    }

    private var initials: String {
        let parts = (user.name ?? "D").split(separator: " ").prefix(2)
        return parts.compactMap { $0.first }.map(String.init).joined().uppercased()
    }

    private var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—"
    }

    private var appBuild: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—"
    }
}
