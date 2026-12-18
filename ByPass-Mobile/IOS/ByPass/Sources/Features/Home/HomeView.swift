import CoreLocation
import Foundation
import MapKit
import SwiftUI

/// Map-first home: live map with pickup pins, the online control on top,
/// and today's trips in a panel above the tab bar. The panel can be dragged open.
struct HomeView: View {
    let trips: TripsViewModel
    let driving: DrivingController
    var shift: ShiftViewModel?

    @State private var camera: MapCameraPosition = HomeView.initialCamera
    @State private var selectedTripID: Int64?
    @State private var pullSheet: PullType?
    /// Online state matched to the shift once after the first shift load.
    @State private var reconciled = false
    /// Opened by tapping the shift strip: today's pull-outs and pull-ins, with the date filters.
    @State private var showShiftHistory = false

    var body: some View {
        NavigationStack {
            ZStack(alignment: .top) {
                Map(position: $camera, selection: $selectedTripID) {
                    UserAnnotation()
                    ForEach(trips.upcoming) { trip in
                        if let coordinate = trips.coordinates[trip.id] {
                            Marker(trip.passengerName, systemImage: "figure.wheelchair", coordinate: coordinate)
                                .tint(trip.tripStatus?.color ?? Brand.info)
                                .tag(trip.id)
                        }
                    }
                }
                .mapControls {
                    MapCompass()
                    MapUserLocationButton()
                }
                // Stop the map at the trips panel: the area behind the glass tab bar stays solid.
                // Padding + clipping instead of a mask, which forced an offscreen render pass on every frame.
                .padding(.bottom, 120)
                .clipped()
                .ignoresSafeArea(edges: .top)

                // Pull out / pull in (in the trips panel) take the driver online and offline. Only without
                // shift tracking is a separate online control still needed.
                Group {
                    if shift == nil {
                        OnlineBar(controller: driving, onToggle: toggleOnline)
                    } else {
                        LocationIssueBanner(controller: driving)
                    }
                }
                .padding(.horizontal, Spacing.l)
                .padding(.top, Spacing.s)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .overlay(alignment: .bottom) {
                TripsPanel(trips: trips, shift: shift,
                           reserveTop: shift == nil,
                           onPull: { pullSheet = $0 },
                           onOpenShiftHistory: { showShiftHistory = true })
            }
            .navigationDestination(for: Trip.self) { TripDetailView(trip: $0) }
            .navigationDestination(isPresented: $showShiftHistory) {
                if let shift { ShiftHistoryView(shift: shift, initialRange: .lastDays(1)) }
            }
            .toolbar(.hidden, for: .navigationBar)
            // Tab switches fire these again: reload only when the data is stale, so switching tabs stays instant.
            .task { await trips.refreshIfStale() }
            .task {
                await shift?.refreshIfStale()
                reconcileOnline()
                #if DEBUG
                // `-openPull out|in`: open the pull sheet at launch, for screenshots.
                let args = ProcessInfo.processInfo.arguments
                if let index = args.firstIndex(of: "-openPull"), args.indices.contains(index + 1) {
                    pullSheet = args[index + 1] == "in" ? .pullIn : .pullOut
                }
                #endif
            }
            .sheet(item: $pullSheet) { type in
                if let shift {
                    PullSheet(type: type, shift: shift) { goOnline in
                        // A pull-out takes the driver online; a pull-in is a break (offline).
                        if type == .pullOut, goOnline, driving.mode != .driving { driving.startDriving() }
                        if type == .pullIn { driving.goOnBreak() }
                    }
                    .presentationDetents([.large])
                    .presentationCornerRadius(28)
                }
            }
        }
    }
}

extension HomeView {
    /// Go online / Go offline, kept in step with the shift:
    /// - offline and not on shift (first shift of the day, or back from a break): the pull-out sheet, which
    ///   takes the driver online when saved;
    /// - online and on shift: the pull-in sheet, which starts a break (offline) when saved;
    /// - on shift but offline (e.g. location was off): just go online again, no second pull-out.
    /// Without shift tracking it falls back to the plain toggle.
    func toggleOnline() {
        guard let shift else {
            driving.mode == .driving ? driving.goOnBreak() : driving.startDriving()
            return
        }
        if driving.mode == .driving {
            if shift.isOnShift { pullSheet = .pullIn } else { driving.goOnBreak() }
        } else {
            if shift.isOnShift { driving.startDriving() } else { pullSheet = .pullOut }
        }
    }

    /// After the shift loads (launch, relaunch after a crash), match the online state to it: an open shift
    /// resumes going online, and a driver who is not on shift is offline. Runs once per app session.
    func reconcileOnline() {
        guard let shift, shift.loadState == .loaded, !reconciled else { return }
        reconciled = true
        if shift.isOnShift, driving.mode != .driving {
            driving.startDriving()
        } else if !shift.isOnShift {
            driving.syncOffline()
        }
    }

    /// Live location in the app. In design mode, centre on the sample trips (San Francisco).
    static var initialCamera: MapCameraPosition {
        if DemoMode.isActive {
            return .region(MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: 37.7825, longitude: -122.4100),
                span: MKCoordinateSpan(latitudeDelta: 0.06, longitudeDelta: 0.06)
            ))
        }
        return .userLocation(fallback: .automatic)
    }
}

struct NextTripCard: View {
    let trip: Trip

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack {
                Text("NEXT TRIP")
                    .font(AppFont.semibold(11))
                    .foregroundStyle(Brand.muted)
                Spacer()
                if let status = trip.tripStatus {
                    StatusBadge(text: status.title, color: status.color)
                }
            }
            HStack(alignment: .firstTextBaseline) {
                Text(trip.pickupTimeText)
                    .font(AppFont.bold(28))
                    .foregroundStyle(Brand.ink)
                Text(trip.passengerName)
                    .font(AppFont.medium(15))
                    .foregroundStyle(Brand.slate)
            }
            RouteSummary(pickup: trip.pickUpAddress?.singleLine, dropoff: trip.dropOffAddress?.singleLine ?? trip.destinationName)
            NavigationLink(value: trip) {
                HStack(spacing: Spacing.s) {
                    Text("View trip")
                    Image(systemName: "arrow.right")
                        .font(.system(size: 14, weight: .bold))
                }
                .font(AppFont.semibold(16))
                .foregroundStyle(Brand.onYellow)
                .frame(maxWidth: .infinity, minHeight: 50)
                .background(Brand.yellow, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            }
            .buttonStyle(.pressable)
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .shadow(color: .black.opacity(0.06), radius: 12, y: 4)
    }
}

struct TripRow: View {
    let trip: Trip

    var body: some View {
        HStack(spacing: Spacing.m) {
            VStack(spacing: 0) {
                Text(trip.pickupTimeText)
                    .font(AppFont.semibold(14))
                    .foregroundStyle(Brand.ink)
                if let day = trip.laterDayText {
                    Text(day)
                        .font(AppFont.medium(11))
                        .foregroundStyle(Brand.info)
                }
            }
            .frame(width: 84, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(trip.passengerName)
                    .font(AppFont.semibold(15))
                    .foregroundStyle(Brand.ink)
                Text(trip.pickUpAddress?.street ?? "Pickup address missing")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
            }
            Spacer()
            if let status = trip.tripStatus {
                Text(status.title)
                    .font(AppFont.medium(12))
                    .foregroundStyle(status.color)
            }
        }
        .padding(Spacing.m)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

/// Home panel when nothing is left: a waiting scene, or a small celebration when the day is done.
struct PanelEmptyState: View {
    /// Trips completed today.
    let finished: Int
    /// The driver had trips today (all finished or cancelled).
    let hadTrips: Bool

    private var title: String { hadTrips ? "All done for today" : "No trips today" }

    private var message: String {
        if hadTrips {
            return finished > 0
                ? "You completed \(finished) trip\(finished == 1 ? "" : "s"). Great driving!"
                : "Nothing left on your list. New trips from dispatch will show here."
        }
        return "Stay pulled out. New trips from dispatch show up here automatically."
    }

    var body: some View {
        VStack(spacing: Spacing.s) {
            RouteIllustration(kind: hadTrips ? .allDone : .waiting, height: 118)
            Text(title)
                .font(AppFont.semibold(17))
                .foregroundStyle(Brand.ink)
            Text(message)
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, Spacing.s)
        .appear()
        .sensoryFeedback(.success, trigger: hadTrips && finished > 0)
    }
}

/// Pickup and drop-off shown as a two-stop line, the way ride apps show a route.
struct RouteSummary: View {
    let pickup: String?
    let dropoff: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            stop(color: Brand.success, text: pickup ?? "Pickup address missing")
            Rectangle()
                .fill(Brand.border)
                .frame(width: 2, height: 14)
                .padding(.leading, 4)
            stop(color: Brand.danger, text: dropoff ?? "Drop-off address missing")
        }
    }

    private func stop(color: Color, text: String) -> some View {
        HStack(alignment: .top, spacing: Spacing.s) {
            Circle().fill(color).frame(width: 10, height: 10).padding(.top, 5)
            Text(text)
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.slate)
                .lineLimit(2)
        }
    }
}
