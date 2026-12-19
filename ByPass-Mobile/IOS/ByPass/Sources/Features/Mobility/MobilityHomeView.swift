import SwiftUI

/// Where the home screen has navigated to. Same stack as Android's `RideNav`.
enum MobilityRoute: Hashable {
    case pilotSetup
    case offer
    case pilotRide(Ride)
    case find
    case passengerRide(Ride)
    case quickBook(parcel: Bool)
    case quickTrip(QuickRequest)
    case pilotTrip(QuickRequest)
    case chat(ChatTarget, String)
    case collect(Int64)
    case payments(asPilot: Bool)
    case receipt(Int64, Payment?)
    case earnings
}

/// Passenger and Pilot home: quick rides and parcels (book, go online, incoming requests, the trip), shared rides
/// (offer, find, book, the trip), money, the account, the role status, pilot setup and the role switcher. Same content
/// as the Android MobilityHomeScreen.
struct MobilityHomeView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.openURL) private var openURL
    let me: MobilityMe
    let mode: AppMode

    @State private var cities: [City] = []
    @State private var showSwitcher = false
    @State private var editing = false
    @State private var confirmSignOut = false
    @State private var path: [MobilityRoute] = []
    @State private var search = RideSearchState()
    @State private var rides: [Ride]?
    @State private var ridesError: String?
    @State private var availability: Availability?
    @State private var availabilityBusy = false
    @State private var availabilityError: String?
    @State private var openQuick: QuickRequest?
    @State private var resumed = false
    @State private var incoming: QuickOffer?
    @State private var offerNudge = 0
    @State private var reload = 0

    private var account: MobilityAccount? { me.account }
    private var cityName: String? { cities.first { $0.id == account?.cityId }?.label }
    private var approvedPilot: Bool { mode == .pilot && me.role(.pilot)?.isActive == true && me.pilot?.verification == "approved" }
    private var passenger: Bool { mode == .passenger }
    private let pinger = MobilityPinger.shared

    var body: some View {
        NavigationStack(path: $path) {
            List {
                header
                if approvedPilot {
                    Section {
                        QuickRidePanel(availability: availability, busy: availabilityBusy, error: availabilityError,
                                       onOnline: setOnline, onParcels: setParcels)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
                if passenger { quickSection }
                ridesSection
                if approvedPilot || passenger { moneySection }
                profileSections
            }
            .listStyle(.insetGrouped)
            .refreshable {
                try? await auth.refreshMobility()
                await loadRides()
                await loadQuick()
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: MobilityRoute.self, destination: destination)
        }
        .task { cities = (try? await auth.mobilityAPI()?.cities()) ?? [] }
        .task(id: "\(mode.rawValue)-\(approvedPilot)-\(reload)") {
            await loadRides()
            await loadQuick()
        }
        .task(id: approvedPilot || passenger) {
            if approvedPilot || passenger, let api = auth.mobilityAPI() { await PushCenter.shared.registerMobility(api: api) }
        }
        .task(id: "\(watchOffers)-\(offerNudge)") { await watchForOffers() }
        .onChange(of: PushCenter.shared.mobilityEvent) { _, tick in
            guard let e = tick?.event else { return }
            if e.type == "offer" { offerNudge += 1 }
            if path.isEmpty { reload += 1 }
        }
        .onChange(of: path.count) { old, new in
            // Back on the home screen: show what changed.
            if new == 0 && old > 0 { reload += 1 }
        }
        .fullScreenCover(item: $incoming) { offer in
            IncomingRequestView(offer: offer, onAccepted: { r in
                incoming = nil
                path = [.pilotTrip(r)]
            }, onGone: { incoming = nil })
        }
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

    // MARK: Navigation

    @ViewBuilder private func destination(_ route: MobilityRoute) -> some View {
        switch route {
        case .pilotSetup:
            PilotSetupView()
        case .offer:
            OfferRideView { r in path = [.pilotRide(r)] }
        case .pilotRide(let ride):
            PilotRideView(initial: ride, onChanged: { reload += 1 }, onChat: openChat)
        case .find:
            FindRideView(state: search) { path.append(.passengerRide($0)) }
        case .passengerRide(let ride):
            PassengerRideView(initial: ride, seatsWanted: search.seats, onChanged: { reload += 1 }, onChat: openChat)
        case .quickBook(let parcel):
            QuickBookView(parcel: parcel) { r in
                openQuick = r
                path = [.quickTrip(r)]
            }
        case .quickTrip(let r):
            PassengerTripView(initial: r, onClose: { path = [] }, onBookAgain: { parcel in path = [.quickBook(parcel: parcel)] },
                              onChat: openChat, onReceipt: { path.append(.receipt($0, nil)) })
        case .pilotTrip(let r):
            PilotTripView(initial: r, onClose: { path = [] }, onFinished: { reload += 1 }, onChat: openChat,
                          onCollect: { path.append(.collect($0)) })
        case .chat(let target, let title):
            ChatView(target: target, fallbackTitle: title)
        case .collect(let id):
            CollectView(paymentId: id)
        case .payments(let asPilot):
            PaymentsView(asPilot: asPilot) { path.append(.receipt($0.id, $0)) }
        case .receipt(let id, let p):
            ReceiptView(paymentId: id, initial: p) { path.append(.collect($0)) }
        case .earnings:
            PilotEarningsView(onCollect: { path.append(.collect($0)) }, onHistory: { path.append(.payments(asPilot: true)) })
        }
    }

    private func openChat(_ target: ChatTarget, _ title: String) { path.append(.chat(target, title)) }

    // MARK: Sections

    private var header: some View {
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
    }

    @ViewBuilder private var quickSection: some View {
        Section {
            if let q = openQuick {
                Button { path.append(.quickTrip(q)) } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(q.isParcel ? ParcelRules.senderStatus(q) : QuickRules.passengerStatus(q))
                                .font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                            Text(q.isParcel ? "Parcel to \(q.parcel?.receiverName ?? q.drop.name)" : "To \(q.drop.name)")
                                .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(Brand.muted)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("quick-open-trip")
            } else {
                VStack(spacing: Spacing.m) {
                    Button { path.append(.quickBook(parcel: false)) } label: {
                        Label("Where to?", systemImage: "magnifyingglass")
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("quick-where-to")
                    Button { path.append(.quickBook(parcel: true)) } label: {
                        Label("Send a parcel", systemImage: "shippingbox")
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("quick-send-parcel")
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
        }
    }

    @ViewBuilder private var ridesSection: some View {
        if approvedPilot {
            ridesList(title: "Your rides", action: "Offer a ride", actionId: "offer-ride", route: .offer,
                      intro: "Going somewhere? Offer the empty seats. Passengers going your way book and pay you directly.",
                      empty: "You haven't offered a ride yet.", forPassenger: false)
            Section {
                Button("View pilot application") { path.append(.pilotSetup) }
                    .accessibilityIdentifier("pilot-open-setup")
            }
        } else if mode == .pilot {
            Section {
                statusCard
                let verification = me.pilot?.verification
                Button(verification == "submitted" || verification == "approved" ? "View application"
                       : verification == "rejected" ? "Fix and send again" : "Continue setup") { path.append(.pilotSetup) }
                    .font(AppFont.semibold(16))
                    .accessibilityIdentifier("pilot-open-setup")
            }
        } else {
            ridesList(title: "Your bookings", action: "Find a ride", actionId: "find-ride", route: .find,
                      intro: "Share a ride with a pilot going your way\(cityName.map { " in \($0)" } ?? ""). Pay in cash or by UPI.",
                      empty: "No bookings yet.", forPassenger: true)
        }
    }

    @ViewBuilder private func ridesList(title: String, action: String, actionId: String, route: MobilityRoute,
                                        intro: String, empty: String, forPassenger: Bool) -> some View {
        Section {
            VStack(alignment: .leading, spacing: Spacing.m) {
                Text(intro).font(AppFont.regular(15)).foregroundStyle(Brand.slate)
                Button(action) { path.append(route) }
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier(actionId)
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())
        }
        Section(title) {
            if let rides {
                if rides.isEmpty {
                    Text(empty).font(AppFont.regular(14)).foregroundStyle(Brand.muted).accessibilityIdentifier("rides-empty")
                }
                ForEach(Array(rides.enumerated()), id: \.element.id) { i, r in
                    Button { path.append(forPassenger ? .passengerRide(r) : .pilotRide(r)) } label: {
                        RideCard(ride: r, forPassenger: forPassenger)
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: Spacing.xs, leading: 0, bottom: Spacing.xs, trailing: 0))
                    .accessibilityIdentifier("my-ride-\(i)")
                }
            } else if let ridesError {
                Text(ridesError).foregroundStyle(Brand.danger)
            } else {
                Text("Loading…").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            }
        }
    }

    private var moneySection: some View {
        Section("Money") {
            if approvedPilot {
                Button { path.append(.earnings) } label: { Label("Earnings", systemImage: "wallet.pass") }
                    .accessibilityIdentifier("mobility-earnings")
            }
            if passenger {
                Button { path.append(.payments(asPilot: false)) } label: { Label("Payments and receipts", systemImage: "doc.plaintext") }
                    .accessibilityIdentifier("mobility-payments")
            }
        }
    }

    @ViewBuilder private var profileSections: some View {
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

    @ViewBuilder private var statusCard: some View {
        let pilot = me.pilot
        if pilot?.verification == "submitted" {
            InfoCard(systemImage: "hourglass", tint: Brand.info, title: "Documents under review",
                     message: "ByPass is checking your licence, vehicle and documents. We'll let you know when you're approved.")
        } else if pilot?.verification == "rejected" {
            InfoCard(systemImage: "exclamationmark.triangle.fill", tint: Brand.danger, title: "Changes needed",
                     message: pilot?.rejectionReason ?? "Some details or documents need to be fixed before you can drive.")
        } else if pilot?.verification == "approved" {
            // Approved but the role isn't active (an admin turned it off): say so instead of offering setup again.
            InfoCard(systemImage: "pause.circle.fill", tint: Brand.warning, title: "Pilot role paused",
                     message: "Your application is approved, but your pilot role isn't active right now. Contact ByPass support.")
        } else {
            InfoCard(systemImage: "hourglass", tint: Brand.warning, title: "Finish your pilot setup",
                     message: "Add your driving licence, vehicle, RC, insurance and a photo. Our team checks them, usually within a day.")
        }
    }

    // MARK: Loading

    private func loadRides() async {
        guard approvedPilot || passenger, let api = auth.mobilityAPI() else { return }
        do {
            let list = approvedPilot ? try await api.myRides() : try await api.myBookings()
            rides = list
            ridesError = nil
            if approvedPilot {
                // Keep sharing the position of a ride that's under way (e.g. after the app was closed); stop otherwise.
                if let started = list.first(where: { $0.status == "started" }) {
                    await pinger.start(.sharedRide(started.id), api: api)
                } else {
                    pinger.stopSharedRide()
                }
            }
        } catch {
            ridesError = auth.describe(error)
        }
    }

    private func loadQuick() async {
        guard let api = auth.mobilityAPI() else { return }
        do {
            if passenger {
                let active = try await api.activeRequest()
                openQuick = active.flatMap { $0.isRequester && $0.isOpen ? $0 : nil }
                // Back into the trip after the app was closed.
                if !resumed, let q = openQuick, path.isEmpty { path = [.quickTrip(q)] }
                resumed = true
            } else if approvedPilot {
                let a = try await api.availability()
                availability = a
                switch a.state {
                case "online":
                    await pinger.start(.online, api: api)
                case "on_trip":
                    if let t = try await api.activeRequest(), t.isPilot,
                       !path.contains(where: { if case .pilotTrip = $0 { true } else { false } }) {
                        path.append(.pilotTrip(t))
                    }
                default:
                    pinger.stopQuick()
                }
            }
        } catch {
            availabilityError = auth.describe(error)
        }
    }

    private func setOnline(_ online: Bool) {
        availabilityError = nil
        availabilityBusy = true
        Task {
            defer { availabilityBusy = false }
            do {
                let api = try auth.requireMobilityAPI()
                if online {
                    // Pilots are matched by where they are: no location, no requests.
                    guard await pinger.requestPermission() else {
                        availabilityError = "Allow location to go online: pilots are matched by where they are. Turn it on in Settings."
                        return
                    }
                    await PushCenter.shared.registerMobility(api: api)
                }
                availability = try await api.setAvailability(online: online, quickRide: online ? true : nil)
                if online { await pinger.start(.online, api: api) } else { pinger.stopQuick() }
            } catch {
                availabilityError = auth.describe(error)
            }
        }
    }

    private func setParcels(_ on: Bool) {
        availabilityBusy = true
        availabilityError = nil
        Task {
            defer { availabilityBusy = false }
            do {
                availability = try await auth.requireMobilityAPI().setAvailability(parcels: on)
            } catch {
                availabilityError = auth.describe(error)
            }
        }
    }

    /// Online and on the home screen (or a screen that isn't a trip): look for offers.
    private var watchOffers: Bool {
        guard approvedPilot, availability?.state == "online", incoming == nil else { return false }
        switch path.last {
        case .pilotTrip, .collect: return false
        default: return true
        }
    }

    /// Polls the pilot's offers every 4 s while online; a push only makes it sooner.
    private func watchForOffers() async {
        guard watchOffers, let api = auth.mobilityAPI() else { return }
        while !Task.isCancelled {
            if let offer = (try? await api.offers())?.first(where: { QuickRules.secondsLeft($0.expiresAt) > 2 }) {
                incoming = offer
                return
            }
            try? await Task.sleep(for: .seconds(4))
        }
    }

    // MARK: Text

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
