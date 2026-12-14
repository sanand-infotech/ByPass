import SwiftUI

/// "Open trips": trips declined by drivers that any driver, including the one who declined, can take.
/// Same list as open_trips_page.dart in the Flutter app.
struct OpenTripsView: View {
    let model: OpenTripsViewModel
    let trips: TripsViewModel
    var showTrips: () -> Void = {}

    @State private var confirming: OpenTrip?
    @State private var message: Notice?

    private struct Notice: Identifiable {
        let id = UUID()
        let title: String
        let text: String
        var offersTrips = false
    }

    var body: some View {
        NavigationStack {
            Group {
                switch model.state {
                case .loading:
                    ProgressView("Loading open trips…").frame(maxWidth: .infinity, maxHeight: .infinity)
                case .failed(let text):
                    ScrollView {
                        EmptyStateView(title: "Open trips unavailable", message: text, actionTitle: "Try again") {
                            Task { await model.load() }
                        }
                        .padding(.top, 60)
                    }
                case .loaded where model.items.isEmpty:
                    ScrollView {
                        EmptyStateView(
                            title: "No open trips",
                            message: "When a driver declines a trip it shows up here, and you can take it.",
                            illustration: .quiet
                        )
                        .padding(.top, 60)
                    }
                case .loaded:
                    ScrollView {
                        LazyVStack(spacing: Spacing.m) {
                            Text("Trips declined by drivers. Accept one to add it to your trips.")
                                .font(AppFont.regular(13))
                                .foregroundStyle(Brand.muted)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            ForEach(model.items) { item in
                                OpenTripCard(
                                    item: item,
                                    declinedByMe: item.cancelledBy == model.driverId,
                                    isAccepting: model.acceptingId == item.id,
                                    isDisabled: model.acceptingId != nil
                                ) { confirming = item }
                                .transition(.asymmetric(insertion: .opacity,
                                                        removal: .scale(scale: 0.9).combined(with: .opacity)))
                            }
                        }
                        .padding(Spacing.l)
                        .animation(Motion.snappy, value: model.items.map(\.id))
                    }
                }
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Open trips")
            .refreshable { await model.load() }
            .task { await model.refreshIfStale() }
            .confirmationDialog(
                "Accept this trip?",
                isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
                titleVisibility: .visible,
                presenting: confirming
            ) { item in
                Button("Accept trip") { accept(item) }
                Button("Not now", role: .cancel) {}
            } message: { item in
                Text("\(item.trip?.passengerName ?? "This trip") will be added to your trips and the passenger will be told a driver is on the way.")
            }
            .sensoryFeedback(trigger: message?.id) { _, _ in
                guard let message else { return nil }
                return message.offersTrips ? .success : .error
            }
            .alert(item: $message) { notice in
                if notice.offersTrips {
                    Alert(title: Text(notice.title), message: Text(notice.text),
                          primaryButton: .default(Text("View in Trips"), action: showTrips),
                          secondaryButton: .cancel(Text("OK")))
                } else {
                    Alert(title: Text(notice.title), message: Text(notice.text), dismissButton: .default(Text("OK")))
                }
            }
        }
    }

    private func accept(_ item: OpenTrip) {
        Task {
            if let error = await model.accept(item) {
                message = Notice(title: "Could not accept", text: error)
                await model.load()
            } else {
                await trips.load()
                let day = item.trip?.laterDayText.map { " for \($0)" } ?? ""
                message = Notice(title: "Trip accepted", text: "\(item.trip?.passengerName ?? "The trip")\(day) is now in your Trips list, ready to start.", offersTrips: true)
            }
        }
    }
}

private struct OpenTripCard: View {
    let item: OpenTrip
    let declinedByMe: Bool
    let isAccepting: Bool
    let isDisabled: Bool
    let onAccept: () -> Void

    private var trip: Trip? { item.trip }

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(trip?.passengerName ?? "Trip \(item.tripId)")
                        .font(AppFont.semibold(17))
                        .foregroundStyle(Brand.ink)
                    Text(subtitle)
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.muted)
                }
                Spacer()
                if declinedByMe {
                    StatusBadge(text: "You declined", color: Brand.info)
                }
            }

            if let reason = item.reason, !reason.isEmpty {
                Label(reason, systemImage: "exclamationmark.bubble")
                    .font(AppFont.medium(13))
                    .foregroundStyle(Brand.slate)
                    .padding(.horizontal, Spacing.m)
                    .padding(.vertical, Spacing.s)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }

            RouteSummary(
                pickup: trip?.pickUpAddress?.singleLine,
                dropoff: trip?.dropOffAddress?.singleLine ?? trip?.destinationName
            )

            HStack(spacing: Spacing.s) {
                chip("clock", trip?.pickupTimeText ?? "--")
                if let date = trip?.tripDate ?? trip?.appointmentDate, !date.isEmpty {
                    chip("calendar", Self.day(date))
                }
                if trip?.isRoundTrip == true { chip("arrow.triangle.2.circlepath", "Round trip") }
                if trip?.wheelChair == true { chip("figure.roll", "Wheelchair") }
            }

            Button(action: onAccept) {
                HStack {
                    if isAccepting { ProgressView().tint(Brand.onYellow) }
                    Text(isAccepting ? "Accepting…" : "Accept trip")
                }
                .font(AppFont.semibold(16))
                .foregroundStyle(Brand.onYellow)
                .frame(maxWidth: .infinity, minHeight: 48)
                .background(Brand.yellow, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            }
            .buttonStyle(.pressable)
            .disabled(isDisabled)
            .opacity(isDisabled && !isAccepting ? 0.5 : 1)
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .shadow(color: .black.opacity(0.05), radius: 10, y: 3)
    }

    private var subtitle: String {
        var parts: [String] = []
        if let number = trip?.uniqueTripNumber, !number.isEmpty { parts.append("Trip \(number)") }
        if let created = item.createdAt {
            parts.append("Declined \(created.formatted(.relative(presentation: .named)))")
        }
        return parts.isEmpty ? "Declined trip" : parts.joined(separator: " · ")
    }

    private func chip(_ icon: String, _ text: String) -> some View {
        Label(text, systemImage: icon)
            .font(AppFont.medium(12))
            .foregroundStyle(Brand.slate)
            .padding(.horizontal, Spacing.s + 2)
            .padding(.vertical, Spacing.xs + 1)
            .background(Brand.canvas, in: Capsule())
            .lineLimit(1)
    }

    /// "2026-12-07" → "Dec 7".
    private static let dayParser: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static func day(_ raw: String) -> String {
        guard let date = dayParser.date(from: String(raw.prefix(10))) else { return raw }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }
}
