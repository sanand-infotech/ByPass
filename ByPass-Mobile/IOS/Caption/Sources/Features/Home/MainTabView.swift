import Foundation
import CoreLocation
import SwiftUI

struct MainTabView: View {
    let user: DBUser
    @Environment(AuthService.self) private var auth
    /// Trip the Trips tab opens, from a tapped push.
    @State private var pushTripId: Int64?
    private let push = PushCenter.shared
    @State private var trips: TripsViewModel
    @State private var driving: DrivingController
    @State private var openTrips: OpenTripsViewModel?
    @State private var shift: ShiftViewModel?
    @State private var earnings: TripEarningsViewModel?
    @State private var settlements: SettlementViewModel?
    @State private var support: SupportViewModel?

    init(
        user: DBUser,
        loader: @escaping @Sendable () async throws -> [Trip],
        geocode: @escaping @Sendable (String) async -> CLLocationCoordinate2D?,
        statusService: DriverStatusService?,
        openTripsBackend: (any OpenTripsBackend)? = nil,
        shiftBackend: (any ShiftBackend)? = nil,
        earningsBackend: (any TripEarningsBackend)? = nil,
        settlementBackend: (any SettlementBackend)? = nil,
        supportBackend: (any SupportBackend)? = nil
    ) {
        self.user = user
        _trips = State(initialValue: TripsViewModel(loader: loader, geocode: geocode))
        _driving = State(initialValue: DrivingController(service: statusService))
        _openTrips = State(initialValue: openTripsBackend.map { OpenTripsViewModel(backend: $0) })
        _shift = State(initialValue: shiftBackend.map { ShiftViewModel(backend: $0) })
        _earnings = State(initialValue: earningsBackend.map { TripEarningsViewModel(backend: $0) })
        _settlements = State(initialValue: settlementBackend.map { SettlementViewModel(backend: $0) })
        _support = State(initialValue: supportBackend.map { SupportViewModel(backend: $0) })
        _ = MainTabView.opaqueTabBar
    }

    /// Solid tab bar so the map never shows through it, in light and dark. Set once per launch:
    /// changing UIAppearance on every init made UIKit restyle the bar again.
    private static let opaqueTabBar: Void = {
        let appearance = UITabBarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = UIColor(Brand.canvas)
        UITabBar.appearance().standardAppearance = appearance
        UITabBar.appearance().scrollEdgeAppearance = appearance
    }()

    @State private var selection: Int = MainTabView.startTab

    /// Design-mode shortcut: `-startTab account` opens a tab directly, for screenshots.
    static var startTab: Int {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let index = args.firstIndex(of: "-startTab"), args.indices.contains(index + 1) {
            switch args[index + 1] {
            case "trips": return 1
            case "open": return 3
            case "account": return 2
            default: return 0
            }
        }
        #endif
        return 0
    }

    private func registerForPush() async {
        // The demo has no account: no token to save, and no permission alert over screenshots or UI tests
        // unless `-askPush` is passed (debug builds).
        let isMock = DemoMode.isActive
        var askPermission = !isMock
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-askPush") { askPermission = true }
        #endif
        await push.register(
            userId: user.id,
            client: isMock ? nil : try? auth.requireClient(),
            askPermission: askPermission
        )
    }

    /// "Trip Available" opens Open trips; any other trip push opens that trip when it is one of the driver's trips,
    /// otherwise Open trips (if it is listed there) or the Trips tab.
    private func openPendingPush() async {
        guard let target = push.consume() else { return }
        await trips.load()
        await openTrips?.load()
        if target.openTrip, openTrips != nil {
            selection = 3
        } else if let id = target.tripId, trips.trips.contains(where: { $0.id == id }) {
            selection = 1
            pushTripId = id
        } else if let id = target.tripId, openTrips?.items.contains(where: { $0.tripId == id }) == true {
            selection = 3
        } else {
            selection = 1
        }
    }

    var body: some View {
        TabView(selection: $selection) {
            HomeView(trips: trips, driving: driving, shift: shift)
                .tabItem { Label("Home", systemImage: "map.fill") }
                .tag(0)
            TripsView(
                trips: trips,
                earnings: { [earnings] trip in earnings?.display(for: trip) },
                refreshEarnings: { [earnings] in await earnings?.sync() },
                openTripId: $pushTripId,
                earningsLoader: auth.earningsHistoryLoaderOrFailure(for: user)
            )
                .tabItem { Label("Trips", systemImage: "list.bullet.rectangle") }
                .tag(1)
            if let openTrips {
                OpenTripsView(model: openTrips, trips: trips, showTrips: { selection = 1 })
                    .tabItem { Label("Open trips", systemImage: "hand.raised.fill") }
                    .badge(openTrips.items.count)
                    .tag(3)
            }
            AccountView(user: user)
                .tabItem { Label("Account", systemImage: "person.crop.circle") }
                // Office replied to a ticket: the driver sees it on the Account tab.
                .badge(support?.needsReplyCount ?? 0)
                .tag(2)
        }
        .tint(Brand.ink)
        // Trip screens read the shared list to show fresh status and reload after a trip step.
        .environment(trips)
        .environment(openTrips)
        .environment(shift)
        .environment(earnings)
        .environment(settlements)
        .environment(support)
        // Ticket and request status for the Account badge.
        .task { await support?.load() }
        // Count for the Open trips badge, without opening the tab.
        .task { await openTrips?.load() }
        // Pay rates and settled lines, in the background: completed trips show their earnings at once.
        .task { await earnings?.sync() }
        // Push: ask for permission once signed in (Flutter asked at launch and after sign-in) and save the FCM token.
        .task(id: user.id) { await registerForPush() }
        #if DEBUG
        // Debug: `-openTrip <id>` opens that trip's detail on the Trips tab, for screenshots.
        .task {
            let args = ProcessInfo.processInfo.arguments
            guard let i = args.firstIndex(of: "-openTrip"), i + 1 < args.count, let id = Int64(args[i + 1]) else { return }
            await trips.load()
            selection = 1
            pushTripId = id
        }
        #endif
        // Push tapped: open the trip it is about (or Open trips), with fresh lists.
        .onChange(of: push.pending, initial: true) { _, target in
            if target != nil { Task { await openPendingPush() } }
        }
        // Push received while the app is open: the trip lists reload.
        .onChange(of: push.receivedTick) {
            Task {
                await trips.load()
                await openTrips?.load()
            }
        }
        #if DEBUG
        .modifier(DebugTripRunLauncher(trips: trips))
        #endif
        // Solid tab bar: the map and the trips panel must not show through it.
        .toolbarBackground(.visible, for: .tabBar)
        .toolbarBackground(Brand.canvas, for: .tabBar)
    }
}
