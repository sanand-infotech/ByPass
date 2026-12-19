import MapKit
import SwiftUI

/// "Quick rides" on the pilot home: go online or offline, and whether to take parcels.
struct QuickRidePanel: View {
    let availability: Availability?
    let busy: Bool
    let error: String?
    let onOnline: (Bool) -> Void
    let onParcels: (Bool) -> Void

    var body: some View {
        let online = availability?.online == true
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack(spacing: Spacing.m) {
                Circle().fill(online ? Brand.success : Brand.border).frame(width: 12, height: 12)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                        .accessibilityIdentifier("quick-online-state")
                    Text(online ? "Ride requests near you appear here. Keep ByPass open or allow notifications." : "Go online to get ride requests near you.")
                        .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                }
                Spacer(minLength: 0)
                if busy {
                    ProgressView()
                } else {
                    Toggle(online ? "Go offline" : "Go online", isOn: Binding(get: { online }, set: { onOnline($0) }))
                        .labelsHidden()
                        .tint(Brand.success)
                        .disabled(availability == nil || availability?.state == "on_trip")
                        .accessibilityIdentifier("quick-online")
                }
            }
            if let a = availability {
                Toggle(isOn: Binding(get: { a.parcels }, set: { onParcels($0) })) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Parcels too").font(AppFont.medium(15)).foregroundStyle(Brand.ink)
                        Text("Also get parcel deliveries.").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                    }
                }
                .disabled(busy)
                .accessibilityIdentifier("quick-parcels")
            }
            ErrorText(error)
        }
        .card()
    }

    private var title: String {
        guard let a = availability else { return "Quick rides" }
        if a.state == "on_trip" { return "On a trip" }
        return a.online ? "You're online" : "You're offline"
    }
}

/// A new request: the fare, how far the pickup is, a countdown, Accept or Decline.
struct IncomingRequestView: View {
    @Environment(AuthService.self) private var auth
    let offer: QuickOffer
    let onAccepted: (QuickRequest) -> Void
    let onGone: () -> Void

    @State private var busy: String?
    @State private var error: String?
    @State private var left: Int

    init(offer: QuickOffer, onAccepted: @escaping (QuickRequest) -> Void, onGone: @escaping () -> Void) {
        self.offer = offer
        self.onAccepted = onAccepted
        self.onGone = onGone
        // Start from the real time left, so Accept is enabled from the first frame.
        _left = State(initialValue: QuickRules.secondsLeft(offer.expiresAt))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.l) {
            HStack {
                Text(offer.kind == "parcel" ? "New parcel request" : "New ride request")
                    .font(AppFont.bold(26)).foregroundStyle(Brand.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
                ZStack {
                    Circle().stroke(Brand.border, lineWidth: 4)
                    Circle().trim(from: 0, to: min(1, max(0, Double(left) / 20)))
                        .stroke(left <= 5 ? Brand.danger : Brand.yellow, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                        .animation(.linear(duration: 1), value: left)
                    Text("\(left)").font(AppFont.bold(18)).foregroundStyle(Brand.ink)
                        .accessibilityLabel("\(left) seconds left")
                        .accessibilityIdentifier("offer-seconds")
                }
                .frame(width: 52, height: 52)
            }
            Text(RideRules.money(offer.farePaise)).font(AppFont.bold(44)).foregroundStyle(Brand.ink)
                .accessibilityIdentifier("offer-fare")
            Text("\(RideRules.paymentLabel(offer.paymentMethod)) · \(QuickRules.kmLabel(offer.estKm)) trip · about \(offer.estMin) min")
                .font(AppFont.medium(15)).foregroundStyle(Brand.slate)
            DetailCard {
                Text("Pickup \(QuickRules.distanceLabel(offer.distanceM)) away").font(AppFont.semibold(15)).foregroundStyle(Brand.info)
                    .accessibilityIdentifier("offer-distance")
                TripRoute(from: offer.pickup.name, to: offer.dropName)
            }
            ErrorText(error)
            Spacer()
            BusyButton(title: "Accept", busy: busy == "accept", enabled: left > 0 && busy == nil) { accept() }
                .accessibilityIdentifier("offer-accept")
            Button("Decline") { decline() }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(busy != nil)
                .accessibilityIdentifier("offer-decline")
        }
        .padding(Spacing.l)
        .background(Brand.canvas.ignoresSafeArea())
        .sensoryFeedback(.warning, trigger: offer.requestId)
        .task(id: offer.requestId) {
            left = QuickRules.secondsLeft(offer.expiresAt)
            while left > 0 && !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                left = QuickRules.secondsLeft(offer.expiresAt)
            }
            if busy == nil && !Task.isCancelled { onGone() }
        }
    }

    private func accept() {
        busy = "accept"
        error = nil
        Task {
            do {
                onAccepted(try await auth.requireMobilityAPI().accept(offer.requestId))
            } catch {
                let code = (error as? PortalAPIError)?.code
                switch code {
                case "already_taken": self.error = "Another pilot took this ride."
                case "offer_expired": self.error = "This request has expired."
                default: self.error = auth.describe(error)
                }
                busy = nil
                if code == "already_taken" || code == "offer_expired" {
                    try? await Task.sleep(for: .milliseconds(1_500))
                    onGone()
                }
            }
        }
    }

    private func decline() {
        busy = "reject"
        Task {
            try? await auth.requireMobilityAPI().reject(offer.requestId)
            onGone()
        }
    }
}

/// The pilot's quick trip: to the pickup, the passenger's code, to the drop, end. Shares the position throughout.
struct PilotTripView: View {
    @Environment(AuthService.self) private var auth
    let initial: QuickRequest
    let onClose: () -> Void
    let onFinished: () -> Void
    let onChat: (ChatTarget, String) -> Void
    let onCollect: (Int64) -> Void

    @State private var r: QuickRequest?
    @State private var busy: String?
    @State private var error: String?
    @State private var otp = ""
    @State private var cancelling = false
    @State private var cancelError: String?
    // Parcels: the photo for this step, and its upload (kept so a wrong code doesn't upload it again).
    @State private var photo: Data?
    @State private var uploaded: (png: Data, path: String)?

    private var trip: QuickRequest { r ?? initial }
    private let pinger = MobilityPinger.shared

    var body: some View {
        let r = trip
        let toPickup = r.status == "accepted" || r.status == "arrived_pickup"
        let target = toPickup ? r.pickup : r.drop
        let status = r.isParcel ? ParcelRules.pilotStatus(r) : QuickRules.pilotStatus(r)
        MobilityScroll {
            if r.isOnTrip, let lat = target.lat, let lng = target.lng {
                let coord = CLLocationCoordinate2D(latitude: lat, longitude: lng)
                TripMapView(pins: [TripPin(id: 2, title: target.name, coordinate: coord, tint: toPickup ? Brand.ink : Brand.success)],
                            focus: coord, height: 240)
                    .accessibilityIdentifier("pilot-trip-map")
                Button { openDirections(lat: lat, lng: lng) } label: {
                    Label(toPickup ? "Navigate to pickup" : "Navigate to drop", systemImage: "location.north.line.fill")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("pilot-navigate")
            }

            DetailCard {
                HStack {
                    Text(r.isParcel ? "Parcel from \(r.passengerName ?? "the sender")" : r.passengerName ?? "Passenger")
                        .font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
                    Spacer()
                    StatusBadge(text: status, color: rideStatusColor(r.isOpen ? "started" : r.status))
                        .accessibilityIdentifier("pilot-trip-status")
                }
                TripRoute(from: r.pickup.name, to: r.drop.name)
                if let p = r.parcel {
                    DetailLine("Parcel", "\(p.size.label)\(p.weightKg.map { " · \(ParcelRules.kgLabel($0))" } ?? "")\n\(p.contents)")
                    if let note = p.notes { DetailLine("Note", note) }
                    DetailLine("Receiver", p.receiverName)
                    if r.isOnTrip, let phone = p.receiverPhone, let url = URL(string: "tel:\(phone)") {
                        Link(destination: url) { Label("Call \(firstName(p.receiverName, "the receiver"))", systemImage: "phone.fill") }
                            .buttonStyle(SecondaryButtonStyle())
                            .accessibilityIdentifier("parcel-call-receiver")
                    }
                }
                DetailLine("Fare", "\(RideRules.money(r.totalPaise)) · \(RideRules.paymentLabel(r.paymentMethod))")
                DetailLine("Trip", "\(QuickRules.kmLabel(r.estKm)) · about \(r.estMin) min")
                if r.status == "cancelled" { DetailLine("Cancelled", r.cancelReason ?? "The passenger cancelled.") }
            }

            if r.isOnTrip || r.status == "completed" {
                Button {
                    onChat(ChatTarget(quick: true, id: r.id), firstName(r.passengerName, "Chat"))
                } label: {
                    Label("Message \(firstName(r.passengerName, r.isParcel ? "the sender" : "the passenger"))", systemImage: "bubble.left")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("pilot-chat")
            }

            ErrorText(error)

            actions(r)

            if QuickRules.pilotCanCancel(r) {
                Button("Cancel trip") { cancelError = nil; cancelling = true }
                    .buttonStyle(SecondaryButtonStyle(tint: Brand.danger))
                    .padding(.top, Spacing.s)
                    .accessibilityIdentifier("pilot-cancel")
            }
            if !r.isOpen {
                Button("Done", action: onClose).buttonStyle(SecondaryButtonStyle()).accessibilityIdentifier("pilot-trip-done")
            }
        }
        .navigationTitle(status)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await refresh() }
        .task(id: "\(r.id)-\(r.isOnTrip)") {
            // Share the position while the trip is on (also after the app restarts).
            guard trip.isOnTrip else { return }
            if !(await pinger.start(.quickTrip(trip.id), api: auth.mobilityAPI())) {
                error = "Allow location so your passenger can see where you are."
            }
        }
        .task(id: "\(r.id)-\(r.isOpen)") {
            // Back from Collect: show the payment as it is now.
            if !trip.isOpen { await refresh() }
            while trip.isOpen && !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                await refresh()
            }
        }
        .onChange(of: PushCenter.shared.mobilityEvent) { _, tick in
            if tick?.event.requestId == trip.id { Task { await refresh() } }
        }
        .onChange(of: r.status) { _, _ in
            // Each step has its own photo and code.
            photo = nil
            uploaded = nil
            otp = ""
            if !trip.isOpen {
                // Over: the server put the pilot back online; keep dispatch's position fresh.
                Task { await pinger.start(.online, api: auth.mobilityAPI()) }
                onFinished()
            }
        }
        .sheet(isPresented: $cancelling) {
            ReasonSheet(title: "Cancel this trip?",
                        message: "Tell the passenger why. Cancelling often lowers your priority for new requests.",
                        confirm: "Cancel trip", busy: busy == "cancel", error: cancelError) { reason in cancel(reason) }
        }
    }

    @ViewBuilder private func actions(_ r: QuickRequest) -> some View {
        switch (r.isParcel, r.status) {
        case (_, "accepted"):
            BusyButton(title: "I've arrived at the pickup", busy: busy == "arrived") { act("arrived") { try await $0.arrived(r.id) } }
                .accessibilityIdentifier("pilot-arrived")
        case (true, "arrived_pickup"):
            FieldTitle("Take a photo of the parcel")
            PhotoInputSection(png: $photo).accessibilityIdentifier("parcel-pickup-photo-input")
            FieldTitle("Ask the sender for their 4-digit code")
            CodeField(code: $otp).accessibilityIdentifier("pilot-otp")
            BusyButton(title: "Collect parcel", busy: busy == "start", enabled: otp.count == 4 && photo != nil) {
                act("start") { api in try await api.start(request: r.id, otp: otp, photoPath: try await photoPath(api, "pickup_photo")) }
            }
            .accessibilityIdentifier("pilot-start")
        case (false, "arrived_pickup"):
            FieldTitle("Ask the passenger for their 4-digit code")
            CodeField(code: $otp).accessibilityIdentifier("pilot-otp")
            BusyButton(title: "Start trip", busy: busy == "start", enabled: otp.count == 4) {
                act("start") { try await $0.start(request: r.id, otp: otp) }
            }
            .accessibilityIdentifier("pilot-start")
        case (true, "in_progress"):
            BusyButton(title: "I've arrived at the drop", busy: busy == "arrived-drop") { act("arrived-drop") { try await $0.arrivedDrop(r.id) } }
                .accessibilityIdentifier("pilot-arrived-drop")
        case (true, "arrived_drop"):
            FieldTitle("Take a photo of the delivered parcel")
            PhotoInputSection(png: $photo).accessibilityIdentifier("parcel-delivery-photo-input")
            FieldTitle("Ask the receiver for the delivery code")
            CodeField(code: $otp).accessibilityIdentifier("pilot-drop-otp")
            BusyButton(title: "Deliver parcel", busy: busy == "complete", enabled: otp.count == 4 && photo != nil) {
                act("complete") { api in try await api.complete(request: r.id, otp: otp, photoPath: try await photoPath(api, "delivery_photo")) }
            }
            .accessibilityIdentifier("pilot-deliver")
        case (false, "in_progress"), (false, "arrived_drop"):
            BusyButton(title: "End trip", busy: busy == "complete") { act("complete") { try await $0.complete(request: r.id) } }
                .accessibilityIdentifier("pilot-complete")
        case (_, "completed"):
            CollectPanel(r: r, onCollect: onCollect)
        default:
            EmptyView()
        }
    }

    private func photoPath(_ api: MobilityAPI, _ kind: String) async throws -> String {
        guard let png = photo else {
            throw PortalAPIError(status: 422, code: "photo_required", message: "Take a photo of the parcel first.")
        }
        if let up = uploaded, up.png == png { return up.path }
        let sized = DocumentImage.uploadPNG(from: png) ?? png
        let path = try await api.uploadParcelPhoto(request: trip.id, kind: kind, png: sized)
        uploaded = (png, path)
        return path
    }

    private func act(_ key: String, _ call: @escaping (MobilityAPI) async throws -> QuickRequest) {
        busy = key
        error = nil
        Task {
            defer { busy = nil }
            do {
                r = try await call(try auth.requireMobilityAPI())
            } catch let e as WrongCode {
                error = e.message // already says how many tries are left
                otp = ""
            } catch {
                self.error = auth.describe(error)
            }
        }
    }

    private func refresh() async {
        if let updated = try? await auth.requireMobilityAPI().request(trip.id) { r = updated }
    }

    private func cancel(_ reason: String) {
        busy = "cancel"
        cancelError = nil
        Task {
            defer { busy = nil }
            do {
                r = try await auth.requireMobilityAPI().cancelRequest(trip.id, reason: reason)
                cancelling = false
            } catch {
                cancelError = auth.describe(error)
            }
        }
    }
}

/// After the trip: collect the fare, or show that it's paid.
struct CollectPanel: View {
    let r: QuickRequest
    let onCollect: (Int64) -> Void

    var body: some View {
        if let pay = r.payment, pay.paid {
            Text("Paid \(RideRules.money(pay.amountPaise)) · \(PaymentRules.methodLabel(pay.method))")
                .font(AppFont.semibold(16)).foregroundStyle(Brand.success)
                .accessibilityIdentifier("pilot-paid")
        } else if let pay = r.payment, pay.status == "due" {
            Text("\(r.isParcel ? "Delivered. " : "")Collect \(RideRules.money(pay.amountPaise)) \(pay.method == "upi_qr" ? "by UPI" : "in cash").")
                .font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                .accessibilityIdentifier("pilot-collect-note")
            Button("Collect \(RideRules.money(pay.amountPaise))") { onCollect(pay.id) }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("pilot-collect")
        } else if let pay = r.payment {
            Text(PaymentRules.statusLabel(pay.status)).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                .accessibilityIdentifier("pilot-collect-note")
        } else {
            Text("Collect \(RideRules.money(r.totalPaise)) \(r.paymentMethod == "upi_qr" ? "by UPI" : "in cash").")
                .font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                .accessibilityIdentifier("pilot-collect-note")
        }
    }
}
