import SwiftUI

struct TripDetailView: View {
    /// The trip as it was opened. The view shows the freshest copy from the trips list when there is one.
    let initialTrip: Trip
    @Environment(\.openURL) private var openURL
    @Environment(AuthService.self) private var auth
    @Environment(TripsViewModel.self) private var tripsModel: TripsViewModel?
    @Environment(OpenTripsViewModel.self) private var openTrips: OpenTripsViewModel?
    @Environment(\.dismiss) private var dismiss
    @State private var session: RunSession?
    @State private var showDecline = false
    @State private var startError: String?
    @State private var toast = CopyToast()

    init(trip: Trip) {
        initialTrip = trip
    }

    private var trip: Trip { tripsModel?.latest(initialTrip) ?? initialTrip }

    @Environment(TripEarningsViewModel.self) private var earningsModel: TripEarningsViewModel?

    private var earningsDisplay: TripEarningsDisplay? { earningsModel?.display(for: trip) }

    /// A running trip shown full screen.
    private struct RunSession: Identifiable {
        let id: Int64
        let model: TripRunModel
    }

    @Environment(SettlementViewModel.self) private var settlements: SettlementViewModel?

    /// Opens the trip's pay and settlement: status, transaction ID, early settlement and queries.
    private var earningsLink: some View {
        let status = settlements?.settlement(for: trip, earnings: earningsModel)
        return NavigationLink {
            TripEarningsDetailView(trip: trip)
        } label: {
            HStack(spacing: Spacing.m) {
                Image(systemName: "dollarsign.circle.fill").font(.system(size: 24)).foregroundStyle(Brand.success)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Earnings & settlement").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                    Text(status?.title ?? "Pay, settlement status and transaction ID")
                        .font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                }
                Spacer()
                Image(systemName: "chevron.right").foregroundStyle(Brand.muted)
            }
            .card()
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("trip-earnings-link")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                // No per-card entrance animation: the navigation push already animates the screen in, and
                // staggered springs on top of it made the push stutter.
                hero
                if trip.tripStatus?.isFinal == true {
                    summaryCard
                    if trip.tripStatus == .completed { earningsLink }
                }
                routeCard
                timesCard
                if let note = notes {
                    notesCard(note)
                }
                if canDecline {
                    declineButton
                }
            }
            .padding(Spacing.l)
            .padding(.bottom, 96)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle(trip.uniqueTripNumber.map { "Trip \($0)" } ?? "Trip \(trip.id)")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) { actionBar }
        .overlay(alignment: .bottom) {
            CopyToastView(toast: toast)
                .padding(.bottom, 84)
                .animation(Motion.snappy, value: toast.tick)
        }
        .sensoryFeedback(.success, trigger: toast.tick)
        .toolbar {
            if canDecline {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Decline trip", systemImage: "xmark.circle", role: .destructive) { showDecline = true }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .accessibilityLabel("More trip actions")
                }
            }
        }
        .fullScreenCover(item: $session) { session in
            TripRunView(model: session.model, onClose: {
                Task { await tripsModel?.load() }
            }, onTripChange: { tripsModel?.update($0) })
        }
        .sheet(isPresented: $showDecline) {
            DeclineTripSheet(trip: trip) { reason in
                try await openTrips?.decline(trip, reason: reason)
                await tripsModel?.load()
                dismiss()
            }
            .presentationDetents([.large])
        }
        .alert("Cannot start this trip", isPresented: Binding(get: { startError != nil }, set: { if !$0 { startError = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(startError ?? "")
        }
    }

    private var runButtonTitle: String {
        switch trip.tripStatus {
        case .pending: "Start trip"
        case .droppedOff where trip.apptCompleted: "Start return trip"
        default: "Continue trip"
        }
    }

    private func startRun() {
        guard case .driver(let user) = auth.phase else { return }
        do {
            let backend = try auth.tripRunBackend(for: user)
            session = RunSession(id: trip.id, model: TripRunModel(trip: trip, backend: backend))
        } catch {
            startError = error.localizedDescription
        }
    }

    /// Like Flutter (rides_page.dart), any trip that is not finished can be declined.
    private var canDecline: Bool { openTrips != nil && trip.isRunnable }

    private var declineButton: some View {
        Button {
            showDecline = true
        } label: {
            VStack(spacing: 2) {
                Label("Decline trip", systemImage: "xmark.circle")
                    .font(AppFont.semibold(15))
                    .foregroundStyle(Brand.danger)
                Text("Can't make it? Another driver can take it.")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Brand.danger.opacity(0.25)))
        }
        .buttonStyle(.pressable)
    }

    private var notes: String? {
        [trip.pickupComment, trip.dropOffComment].compactMap { $0 }.first { !$0.isEmpty }
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(trip.passengerName)
                        .font(AppFont.bold(24))
                        .foregroundStyle(Brand.ink)
                    if let client = trip.passengers?.clientCode, !client.isEmpty {
                        Text("Client \(client)")
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.muted)
                    }
                }
                Spacer()
                if let status = trip.tripStatus {
                    StatusBadge(text: status.title, color: status.color)
                }
            }
            HStack(spacing: Spacing.s) {
                chip(icon: "clock", text: trip.pickupTimeText)
                if trip.wheelChair == true {
                    chip(icon: "figure.roll", text: "Wheelchair")
                }
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        // Hairline instead of a large soft shadow: a blurred shadow is re-rendered every frame of the push.
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Brand.border))
    }

    private var routeCard: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            Text("Route").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            VStack(alignment: .leading, spacing: 0) {
                CopyableStop(kind: .pickup, address: trip.pickupLine) { toast.copy($0, label: "Pickup address") }
                Rectangle()
                    .fill(Brand.border)
                    .frame(width: 2, height: 12)
                    .padding(.leading, 11)
                CopyableStop(kind: .dropOff, title: trip.destinationName, address: trip.dropOffLine) {
                    toast.copy($0, label: "Drop-off address")
                }
                if let back = RoundTripLegs.returnDrop(of: trip, in: tripsModel?.trips ?? []) {
                    Rectangle().fill(Brand.border).frame(width: 2, height: 12).padding(.leading, 11)
                    CopyableStop(kind: .returnDrop, title: "Back to pickup", address: back.singleLine.isEmpty ? nil : back.singleLine) {
                        toast.copy($0, label: "Return address")
                    }
                }
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    /// Finished trips: driven vs planned distance and what the trip earned, with a per-leg breakdown.
    private var summaryCard: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack {
                Text("Trip summary").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                Spacer()
                if let dropped = trip.droppedOffAt, trip.tripStatus == .completed {
                    Text("Dropped off \(dropped.formatted(date: .omitted, time: .shortened))")
                        .font(AppFont.regular(12))
                        .foregroundStyle(Brand.muted)
                }
            }
            TripFiguresStrip(distance: TripDistance(trip), earnings: earningsDisplay, cancelled: trip.tripStatus == .cancelled)
            if trip.isRoundTrip {
                VStack(spacing: Spacing.s) {
                    legRow("Outbound", trip.mileage.pickup)
                    legRow("Return", trip.mileage.returnLeg)
                }
            }
            Text("Actual distance is measured from the GPS route recorded between pickup and drop-off. Planned distance comes from dispatch.")
                .font(AppFont.regular(11))
                .foregroundStyle(Brand.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private func legRow(_ title: String, _ leg: TripLegMileage) -> some View {
        HStack {
            Text(title).font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            Spacer()
            Text("\(TripDistance.text(leg.milesCovered > 0 ? leg.milesCovered : nil)) driven · \(TripDistance.text(leg.miles > 0 ? leg.miles : nil)) planned")
                .font(AppFont.medium(13))
                .foregroundStyle(Brand.ink)
                .monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }

    private var timesCard: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            Text("Schedule").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            detailRow(title: "Pickup", value: trip.pickupTimeText)
            if let appointment = trip.appointmentTimeText {
                detailRow(title: "Appointment", value: appointment)
            }
            if let returnPickup = trip.returnPickupTimeText {
                detailRow(title: "Return pickup", value: returnPickup)
            }
            if let returnAppointment = trip.returnAppointmentTimeText {
                detailRow(title: "Return appointment", value: returnAppointment)
            }
            if let mobile = trip.passengers?.users?.mobile, !mobile.isEmpty {
                detailRow(title: "Passenger phone", value: mobile)
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private func notesCard(_ note: String) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text("Notes").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            Text(note).font(AppFont.regular(14)).foregroundStyle(Brand.slate)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    /// Bottom action bar: start or continue the trip, open the pickup in Maps, call the passenger.
    private var actionBar: some View {
        HStack(spacing: Spacing.m) {
            if trip.isRunnable {
                Button(action: startRun) {
                    Label(runButtonTitle, systemImage: trip.tripStatus == .pending ? "play.fill" : "arrow.forward.circle.fill")
                        .font(AppFont.semibold(16))
                        .foregroundStyle(Brand.onYellow)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .background(Brand.yellow, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                }
                .buttonStyle(.pressable)
                .sensoryFeedback(.impact(weight: .medium), trigger: session?.id)
                if let address = trip.pickUpAddress?.singleLine, !address.isEmpty {
                    iconButton("map.fill", label: "Open pickup in Maps") { openURL(Self.mapsURL(for: address)) }
                }
            } else if let status = trip.tripStatus {
                Label(status == .cancelled ? "Trip cancelled" : "Trip completed",
                      systemImage: status == .cancelled ? "xmark.circle.fill" : "checkmark.seal.fill")
                    .font(AppFont.semibold(16))
                    .foregroundStyle(status == .cancelled ? Brand.danger : Brand.success)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            }
            if let digits = trip.passengers?.users?.mobile?.filter(\.isNumber), !digits.isEmpty,
               let call = URL(string: "tel:\(digits)") {
                Button {
                    openURL(call)
                } label: {
                    Image(systemName: "phone.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(Brand.ink)
                        .frame(width: 52, height: 52)
                        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).stroke(Brand.border))
                }
                .accessibilityLabel("Call passenger")
            }
        }
        .padding(.horizontal, Spacing.l)
        .padding(.vertical, Spacing.m)
        // Solid bar: a live blur behind the buttons is costly while the screen slides in over the map.
        .background(Brand.canvas.overlay(alignment: .top) { Rectangle().fill(Brand.border).frame(height: 1) })
    }

    private func iconButton(_ systemImage: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(Brand.ink)
                .frame(width: 52, height: 52)
                .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).stroke(Brand.border))
        }
        .buttonStyle(.pressable)
        .accessibilityLabel(label)
    }

    private func chip(icon: String, text: String) -> some View {
        Label(text, systemImage: icon)
            .font(AppFont.medium(13))
            .foregroundStyle(Brand.slate)
            .padding(.horizontal, Spacing.m)
            .padding(.vertical, Spacing.xs + 2)
            .background(Brand.canvas, in: Capsule())
    }

    private func detailRow(title: String, value: String) -> some View {
        HStack {
            Text(title).font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            Spacer()
            Text(value).font(AppFont.medium(15)).foregroundStyle(Brand.ink)
        }
    }

    static func mapsURL(for address: String) -> URL {
        var components = URLComponents(string: "https://maps.apple.com/")!
        components.queryItems = [
            URLQueryItem(name: "daddr", value: address),
            URLQueryItem(name: "dirflg", value: "d"),
        ]
        return components.url!
    }
}
