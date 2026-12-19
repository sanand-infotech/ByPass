import MapKit
import SwiftUI

/// Search kept while the passenger opens a ride and comes back.
@MainActor
@Observable
final class RideSearchState {
    var from: Place?
    var to: Place?
    var day = RideRules.indiaCalendar.startOfDay(for: .now)
    var seats = 1
    var results: [Ride]?
}

/// Shared rides that start near the passenger's start and end near their destination, on one day.
struct FindRideView: View {
    @Environment(AuthService.self) private var auth
    @Bindable var state: RideSearchState
    let onOpen: (Ride) -> Void

    @State private var busy = false
    @State private var error: String?

    var body: some View {
        MobilityScroll(spacing: Spacing.s) {
            PlaceField(label: "From", place: state.from, placeholder: "Where you're starting", identifier: "find-from") {
                state.from = $0
                state.results = nil
            }
            PlaceField(label: "To", place: state.to, placeholder: "Where you're going", near: state.from, identifier: "find-to") {
                state.to = $0
                state.results = nil
            }
            FieldTitle("Day")
            DayChips(selected: $state.day)
            SeatStepper(value: $state.seats, range: 1...4).padding(.top, Spacing.s)
            ErrorText(error)
            BusyButton(title: "Search", busy: busy) { search() }
                .padding(.top, Spacing.s)
                .accessibilityIdentifier("find-search")

            if let rides = state.results {
                Text(rides.isEmpty ? "No rides yet" : "\(rides.count) \(rides.count == 1 ? "ride" : "rides") \(onDay)")
                    .font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                    .padding(.top, Spacing.m)
                if rides.isEmpty {
                    Text("No pilot is going from near your start to near your destination that day. Try another day.")
                        .font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                }
                ForEach(Array(rides.enumerated()), id: \.element.id) { i, ride in
                    Button { onOpen(ride) } label: { RideCard(ride: ride, forPassenger: true) }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("find-result-\(i)")
                }
            }
        }
        .navigationTitle("Find a ride")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: state.day) { _, _ in state.results = nil }
        .onChange(of: state.seats) { _, _ in state.results = nil }
    }

    /// "today", "tomorrow" or "on Sun 20 Dec".
    private var onDay: String {
        let label = RideRules.dayLabel(state.day)
        return label == "Today" || label == "Tomorrow" ? label.lowercased() : "on \(label)"
    }

    private func search() {
        guard let from = state.from else { error = "Choose where you're starting from."; return }
        guard let to = state.to else { error = "Choose where you're going."; return }
        error = nil
        busy = true
        Task {
            defer { busy = false }
            do {
                state.results = try await auth.requireMobilityAPI().searchRides(from: from, to: to, day: state.day, seats: state.seats)
            } catch {
                self.error = auth.describe(error)
            }
        }
    }
}

/// Offer a shared ride in two steps: where and when (the portal works out the route and the price limit), then seats
/// and the price per seat. Changing the route or time asks for a new price.
struct OfferRideView: View {
    @Environment(AuthService.self) private var auth
    let onPublished: (Ride) -> Void

    @State private var from: Place?
    @State private var to: Place?
    @State private var day = RideRules.indiaCalendar.startOfDay(for: .now)
    @State private var time: Date?
    @State private var pickingTime = false
    @State private var quote: RideQuote?
    @State private var seats = 1
    @State private var price = ""
    @State private var notes = ""
    @State private var busy = false
    @State private var error: String?

    private var departAt: Date? {
        guard let time else { return nil }
        let p = RideRules.indiaCalendar.dateComponents([.hour, .minute], from: time)
        return RideRules.departAt(day: day, hour: p.hour ?? 0, minute: p.minute ?? 0)
    }

    var body: some View {
        MobilityScroll(spacing: Spacing.s) {
            FieldTitle("Route")
            PlaceField(label: "From", place: from, placeholder: "Where you start", identifier: "offer-from") { from = $0; quote = nil }
            PlaceField(label: "To", place: to, placeholder: "Where you're going", near: from, identifier: "offer-to") { to = $0; quote = nil }
            FieldTitle("Day").padding(.top, Spacing.s)
            DayChips(selected: $day)
            PickerRow(systemImage: "clock", label: "Departure time", value: departAt.map(RideRules.timeLabel), placeholder: "Choose a time") {
                if time == nil { time = defaultTime() }
                pickingTime = true
            }
            .accessibilityIdentifier("time-field")
            .padding(.top, Spacing.xs)

            if let q = quote {
                DetailCard {
                    Text(String(format: "%.1f km · about %@", q.routeKm, RideRules.durationLabel(q.routeMin)))
                        .font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                        .accessibilityIdentifier("offer-route")
                    if let departAt {
                        Text("Leaves \(RideRules.whenLabel(departAt)), arrives about \(RideRules.timeLabel(q.etaAt ?? departAt))")
                            .font(AppFont.regular(14)).foregroundStyle(Brand.slate)
                    }
                    Text("You can ask up to \(RideRules.money(q.capPaise)) a seat on this route.").font(AppFont.regular(14)).foregroundStyle(Brand.slate)
                }
                .padding(.top, Spacing.m)
                FieldTitle("Seats you're offering").padding(.top, Spacing.s)
                SeatStepper(value: $seats, range: 1...max(1, q.maxSeats))
                FieldTitle("Price per seat").padding(.top, Spacing.s)
                MobilityField(placeholder: String(q.suggestedPaise / 100), text: $price, keyboard: .decimalPad, prefix: "₹")
                    .accessibilityIdentifier("offer-price")
                Text("Suggested \(RideRules.money(q.suggestedPaise)). Passengers pay you in cash or by UPI.")
                    .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                FieldTitle("Note for passengers (optional)").padding(.top, Spacing.s)
                MobilityField(placeholder: "e.g. Small bags only", text: $notes).accessibilityIdentifier("offer-notes")
                ErrorText(error).padding(.top, Spacing.s)
                BusyButton(title: "Publish ride", busy: busy) { publish(q) }.accessibilityIdentifier("offer-publish")
            } else {
                ErrorText(error).padding(.top, Spacing.s)
                BusyButton(title: "Check route and price", busy: busy) { checkPrice() }
                    .accessibilityIdentifier("offer-check")
            }
        }
        .navigationTitle("Offer a ride")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: day) { _, _ in quote = nil }
        .onChange(of: time) { _, _ in quote = nil }
        .sheet(isPresented: $pickingTime) {
            NavigationStack {
                DatePicker("Departure time", selection: Binding(get: { time ?? defaultTime() }, set: { time = $0 }), displayedComponents: .hourAndMinute)
                    .datePickerStyle(.wheel)
                    .labelsHidden()
                    .environment(\.timeZone, RideRules.india)
                    .padding()
                    .navigationTitle("Departure time")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { pickingTime = false }.accessibilityIdentifier("time-ok") } }
            }
            .presentationDetents([.height(320)])
        }
    }

    private func defaultTime() -> Date {
        let cal = RideRules.indiaCalendar
        let soon = Date.now.addingTimeInterval(90 * 60)
        return cal.date(bySettingHour: cal.component(.hour, from: soon), minute: 0, second: 0, of: soon) ?? soon
    }

    private func checkPrice() {
        let problem: String? = from == nil ? "Choose where you start."
            : to == nil ? "Choose where you're going."
            : departAt == nil ? "Choose a departure time."
            : RideRules.departProblem(departAt!)
        if let problem { error = problem; return }
        guard let from, let to, let departAt else { return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                let q = try await auth.requireMobilityAPI().rideQuote(from: from, to: to, departAt: departAt)
                quote = q
                seats = max(1, q.maxSeats)
                price = String(q.suggestedPaise / 100)
            } catch {
                self.error = auth.describe(error)
            }
        }
    }

    private func publish(_ q: RideQuote) {
        let paise = RideRules.parseRupees(price)
        if let problem = RideRules.priceProblem(paise, capPaise: q.capPaise) ?? departAt.flatMap({ RideRules.departProblem($0) }) {
            error = problem
            return
        }
        guard let departAt, let paise else { error = "Choose a departure time."; return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                onPublished(try await auth.requireMobilityAPI().publishRide(quote: q, departAt: departAt, seats: seats, pricePerSeatPaise: paise, notes: notes))
            } catch {
                // An expired quote needs a fresh price check.
                if (error as? PortalAPIError)?.code == "quote_expired" { quote = nil }
                self.error = auth.describe(error)
            }
        }
    }
}

/// A ride for the passenger: details and booking before; afterwards the pickup code, cancel, and the pilot on the map
/// once the ride has started.
struct PassengerRideView: View {
    @Environment(AuthService.self) private var auth
    let initial: Ride
    let seatsWanted: Int
    let onChanged: () -> Void
    let onChat: (ChatTarget, String) -> Void

    @State private var current: Ride?
    @State private var seats = 1
    @State private var payment = "cash"
    @State private var busy: String?
    @State private var error: String?
    @State private var confirmCancel = false
    @State private var code: String?
    @State private var position: PilotPosition?

    private var ride: Ride { current ?? initial }
    private var booking: RideBooking? {
        ride.myBooking.flatMap { $0.status != "cancelled" || ride.status == "cancelled" ? $0 : nil }
    }

    var body: some View {
        let ride = ride
        MobilityScroll {
            if let booking, RideRules.canTrack(ride) { trackMap(ride, booking) }

            if let booking, booking.status == "confirmed", ride.isLive {
                CodeCard(code: code, busy: busy == "code") { newCode(booking.id) }
            }

            DetailCard {
                HStack {
                    Text(RideRules.whenLabel(ride.departAt)).font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                    Spacer()
                    StatusBadge(text: booking.map { RideRules.bookingStatusLabel($0.status) } ?? RideRules.rideStatusLabel(ride.status),
                                color: rideStatusColor(booking?.status ?? ride.status))
                        .accessibilityIdentifier("passenger-status")
                }
                TripRoute(from: ride.from.name, to: ride.to.name)
                Text("The pilot starts and ends at these points. Be at the start point a few minutes early.")
                    .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                DetailLine("Arrives about", RideRules.timeLabel(ride.etaAt))
                DetailLine("Pilot", ride.pilotName ?? "—")
                if let v = ride.vehicle { DetailLine("Vehicle", "\(v.description)\n\(v.registration)") }
                DetailLine("Price", "\(RideRules.money(ride.pricePerSeatPaise)) a seat")
                if let booking {
                    DetailLine("Your booking", "\(RideRules.seatsLabel(booking.seats)) · \(RideRules.money(booking.farePaise)) · \(RideRules.paymentLabel(booking.paymentMethod))")
                } else {
                    DetailLine("Seats left", "\(ride.seatsLeft)")
                }
                if let n = ride.notes { DetailLine("Note", n) }
                if booking?.status == "cancelled" || ride.status == "cancelled", let reason = booking?.cancelReason ?? ride.cancelReason {
                    DetailLine("Cancelled", reason)
                }
            }

            if let booking, booking.status != "cancelled", ride.status != "cancelled" {
                Button { onChat(ChatTarget(quick: false, id: ride.id), "Ride chat") } label: {
                    Label("Message the pilot", systemImage: "bubble.left")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("booking-chat")
            }

            ErrorText(error)

            if booking == nil && ride.status == "open" {
                SeatStepper(value: $seats, range: 1...max(1, min(4, ride.seatsLeft)))
                FieldTitle("Pay the pilot by")
                ChoiceRow(title: "Cash", subtitle: "Pay at the end of the ride", systemImage: "indianrupeesign", selected: payment == "cash") { payment = "cash" }
                    .padding(Spacing.s).background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
                    .accessibilityIdentifier("pay-cash")
                ChoiceRow(title: "UPI", subtitle: "Scan the pilot's QR at the end of the ride", systemImage: "qrcode", selected: payment == "upi_qr") { payment = "upi_qr" }
                    .padding(Spacing.s).background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
                    .accessibilityIdentifier("pay-upi")
                BusyButton(title: "Book \(RideRules.seatsLabel(seats)) · \(RideRules.money(seats * ride.pricePerSeatPaise))",
                           busy: busy == "book", enabled: ride.seatsLeft > 0) { book() }
                    .padding(.top, Spacing.s)
                    .accessibilityIdentifier("book")
            }

            if booking != nil && RideRules.passengerCanCancel(ride) {
                Button("Cancel booking") { confirmCancel = true }
                    .buttonStyle(SecondaryButtonStyle(tint: Brand.danger))
                    .padding(.top, Spacing.m)
                    .accessibilityIdentifier("booking-cancel")
            }
        }
        .navigationTitle(booking == nil ? "Ride details" : "Your booking")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { if let r = try? await auth.requireMobilityAPI().ride(ride.id) { current = r } }
        .onAppear {
            seats = max(1, min(seatsWanted, max(1, min(4, initial.seatsLeft))))
            code = booking.flatMap { RideCodeStore.load(booking: $0.id) }
        }
        .task(id: "\(ride.id)-\(ride.status)-\(booking?.status ?? "")") {
            // Refresh while something can change (the pilot starts, picks up, drops); the pilot's position every 5 s.
            guard booking != nil, self.ride.isLive else { return }
            while !Task.isCancelled {
                let r = self.ride
                if RideRules.canTrack(r), let pilotId = r.pilotId {
                    position = (try? await auth.requireMobilityAPI().pilotPosition(pilotId)) ?? position
                }
                try? await Task.sleep(for: .seconds(5))
                if let updated = try? await auth.requireMobilityAPI().ride(r.id), updated != r {
                    current = updated
                    onChanged()
                }
            }
        }
        .onChange(of: booking?.status) { _, status in
            // The code isn't needed after pickup.
            if let b = booking, status != "confirmed" { RideCodeStore.forget(booking: b.id) }
        }
        .confirmationDialog("Cancel your booking?", isPresented: $confirmCancel, titleVisibility: .visible) {
            Button("Cancel booking", role: .destructive) { cancel() }
            Button("Keep", role: .cancel) {}
        } message: {
            Text("The pilot is told and your seats are offered to others.")
        }
    }

    @ViewBuilder private func trackMap(_ ride: Ride, _ booking: RideBooking) -> some View {
        let pilot = position.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lng) }
        TripMapView(pins: Self.pins(ride, pilot: pilot), focus: pilot ?? CLLocationCoordinate2D(latitude: ride.from.lat, longitude: ride.from.lng), height: 260)
            .accessibilityIdentifier("track-map")
        Text(position?.updatedAt.map { "Pilot's position, updated \(agoLabel($0))" } ?? "Waiting for the pilot's position…")
            .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            .accessibilityIdentifier("track-status")
    }

    private static func pins(_ ride: Ride, pilot: CLLocationCoordinate2D?) -> [TripPin] {
        var pins = [
            TripPin(id: 2, title: ride.from.name, coordinate: CLLocationCoordinate2D(latitude: ride.from.lat, longitude: ride.from.lng), tint: Brand.ink),
            TripPin(id: 3, title: ride.to.name, coordinate: CLLocationCoordinate2D(latitude: ride.to.lat, longitude: ride.to.lng), tint: Brand.success),
        ]
        if let pilot { pins.append(TripPin(id: 1, title: ride.pilotName ?? "Pilot", coordinate: pilot, tint: Brand.yellow, systemImage: "car.fill")) }
        return pins
    }

    private func newCode(_ bookingId: Int64) {
        busy = "code"
        error = nil
        Task {
            defer { busy = nil }
            do { code = try await auth.requireMobilityAPI().newBookingCode(bookingId) } catch { self.error = auth.describe(error) }
        }
    }

    private func book() {
        busy = "book"
        error = nil
        Task {
            defer { busy = nil }
            do {
                let r = try await auth.requireMobilityAPI().book(ride: ride.id, seats: seats, paymentMethod: payment)
                current = r
                code = r.myBooking.flatMap { RideCodeStore.load(booking: $0.id) }
                onChanged()
            } catch {
                self.error = auth.describe(error)
            }
        }
    }

    private func cancel() {
        guard let booking else { return }
        busy = "cancel"
        Task {
            defer { busy = nil }
            do {
                current = try await auth.requireMobilityAPI().cancelBooking(booking.id)
                RideCodeStore.forget(booking: booking.id)
                onChanged()
            } catch {
                self.error = auth.describe(error)
            }
        }
    }
}

/// One of the pilot's rides: who's booked, start, each passenger's pickup code, drop and no-show. Starting shares the
/// pilot's position with booked passengers until the ride ends.
struct PilotRideView: View {
    @Environment(AuthService.self) private var auth
    let initial: Ride
    let onChanged: () -> Void
    let onChat: (ChatTarget, String) -> Void

    @State private var current: Ride?
    @State private var busy: String?
    @State private var error: String?
    @State private var cancelling = false
    @State private var cancelError: String?
    @State private var codes: [Int64: String] = [:]
    @State private var codeErrors: [Int64: String] = [:]
    @State private var tick = 0

    private var ride: Ride { current ?? initial }
    private let pinger = MobilityPinger.shared

    var body: some View {
        let ride = ride
        MobilityScroll {
            DetailCard {
                HStack {
                    Text(RideRules.whenLabel(ride.departAt)).font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                    Spacer()
                    StatusBadge(text: RideRules.rideStatusLabel(ride.status), color: rideStatusColor(ride.status))
                        .accessibilityIdentifier("ride-status")
                }
                TripRoute(from: ride.from.name, to: ride.to.name)
                DetailLine("Seats", "\(ride.seatsBooked) of \(ride.seatsTotal) booked")
                DetailLine("Price", "\(RideRules.money(ride.pricePerSeatPaise)) a seat")
                DetailLine("Route", String(format: "%.1f km, about %@", ride.routeKm, RideRules.durationLabel(ride.routeMin)))
                if let n = ride.notes { DetailLine("Note", n) }
                if let c = ride.cancelReason { DetailLine("Cancelled", c) }
            }

            if ride.status == "started" && pinger.sharedRideId == ride.id {
                InfoCard(systemImage: "location.north.line.fill", tint: Brand.success, title: "Sharing your location",
                         message: "Booked passengers can see you on the map until the last drop.")
                    .card()
            }

            ErrorText(error)

            if ride.status == "open" {
                let canStart = tick >= 0 && RideRules.canStart(ride)
                BusyButton(title: "Start ride", busy: busy == "start", enabled: canStart) {
                    act("start", { try await $0.startRide(ride.id) }) { r in Task { await share(r) } }
                }
                .accessibilityIdentifier("ride-start")
                if !canStart {
                    Text(ride.bookings.contains { $0.status == "confirmed" }
                         ? "You can start from \(RideRules.timeLabel(ride.departAt.addingTimeInterval(-Double(RideRules.startEarlyMinutes) * 60)))."
                         : "You can start once someone has booked.")
                        .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                }
            }

            if ride.status != "cancelled" && ride.bookings.contains(where: { $0.status != "cancelled" }) {
                Button { onChat(ChatTarget(quick: false, id: ride.id), "Ride chat") } label: {
                    Label("Message passengers", systemImage: "bubble.left")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("ride-chat")
            }

            Text("Passengers").font(AppFont.semibold(17)).foregroundStyle(Brand.ink).padding(.top, Spacing.s)
            if ride.bookings.isEmpty {
                Text("No bookings yet.").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            }
            ForEach(ride.bookings) { b in bookingCard(ride, b) }

            if ride.status == "open" {
                Button("Cancel ride") { cancelError = nil; cancelling = true }
                    .buttonStyle(SecondaryButtonStyle(tint: Brand.danger))
                    .padding(.top, Spacing.l)
                    .accessibilityIdentifier("ride-cancel")
            }
        }
        .navigationTitle("Your ride")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable {
            do { current = try await auth.requireMobilityAPI().ride(ride.id) } catch { self.error = auth.describe(error) }
        }
        .task(id: ride.status) {
            // Keep sharing while the ride is under way (also after the app restarts); stop when it ends.
            if self.ride.status == "started" {
                if pinger.sharedRideId != self.ride.id { await share(self.ride) }
            } else if pinger.sharedRideId == self.ride.id {
                pinger.stop()
            }
        }
        .task {
            // The time-based buttons (start, no-show) appear without a manual refresh.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(30))
                tick += 1
            }
        }
        .sheet(isPresented: $cancelling) {
            ReasonSheet(title: "Cancel this ride?",
                        message: ride.bookings.contains { $0.status == "confirmed" } ? "Everyone booked is told by email and their booking is cancelled." : "The ride is removed from search.",
                        confirm: "Cancel ride", busy: busy == "cancel", error: cancelError) { reason in cancelRide(reason) }
        }
    }

    @ViewBuilder private func bookingCard(_ ride: Ride, _ b: RideBooking) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(b.passengerName ?? "Passenger").font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                    Text("\(RideRules.seatsLabel(b.seats)) · \(RideRules.money(b.farePaise)) · \(RideRules.paymentLabel(b.paymentMethod))")
                        .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                }
                Spacer()
                StatusBadge(text: RideRules.bookingStatusLabel(b.status), color: rideStatusColor(b.status))
            }
            if b.status == "cancelled", let reason = b.cancelReason {
                Text(reason).font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            }
            if ride.status == "started" && b.status == "confirmed" {
                Text("Ask for their 4-digit code when they get in.").font(AppFont.regular(14)).foregroundStyle(Brand.slate)
                CodeField(code: Binding(get: { codes[b.id] ?? "" }, set: { codes[b.id] = $0; codeErrors[b.id] = nil }), placeholder: "Pickup code")
                    .accessibilityIdentifier("pickup-code-\(b.id)")
                ErrorText(codeErrors[b.id])
                BusyButton(title: "Confirm pickup", busy: busy == "pickup-\(b.id)", enabled: (codes[b.id] ?? "").count == 4 && busy == nil) { pickup(b.id) }
                    .accessibilityIdentifier("pickup-\(b.id)")
                if tick >= 0 && RideRules.canNoShow(ride) {
                    Button("Passenger didn't come") { act("noshow-\(b.id)", { try await $0.noShow(booking: b.id) }) }
                        .font(AppFont.semibold(15)).foregroundStyle(Brand.danger)
                        .disabled(busy != nil)
                        .accessibilityIdentifier("noshow-\(b.id)")
                }
            }
            if b.status == "picked_up" {
                BusyButton(title: "Drop off · collect \(RideRules.money(b.farePaise)) \(b.paymentMethod == "upi_qr" ? "by UPI" : "in cash")",
                           busy: busy == "drop-\(b.id)", enabled: busy == nil) {
                    act("drop-\(b.id)", { try await $0.drop(booking: b.id) })
                }
                .accessibilityIdentifier("drop-\(b.id)")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("booking-\(b.id)")
    }

    private func share(_ r: Ride) async {
        if !(await pinger.start(.sharedRide(r.id), api: auth.mobilityAPI())) {
            error = "Allow location so your passengers can see where you are."
        }
    }

    private func act(_ key: String, _ call: @escaping (MobilityAPI) async throws -> Ride, after: @escaping (Ride) -> Void = { _ in }) {
        busy = key
        error = nil
        Task {
            defer { busy = nil }
            do {
                let updated = try await call(try auth.requireMobilityAPI())
                current = updated
                after(updated)
                onChanged()
            } catch {
                self.error = auth.describe(error)
            }
        }
    }

    private func pickup(_ bookingId: Int64) {
        busy = "pickup-\(bookingId)"
        codeErrors[bookingId] = nil
        Task {
            defer { busy = nil }
            do {
                current = try await auth.requireMobilityAPI().pickup(booking: bookingId, otp: codes[bookingId] ?? "")
                codes[bookingId] = nil
                onChanged()
            } catch {
                codeErrors[bookingId] = auth.describe(error)
            }
        }
    }

    private func cancelRide(_ reason: String) {
        busy = "cancel"
        Task {
            defer { busy = nil }
            do {
                current = try await auth.requireMobilityAPI().cancelRide(ride.id, reason: reason)
                cancelling = false
                onChanged()
            } catch {
                cancelError = auth.describe(error)
            }
        }
    }
}
