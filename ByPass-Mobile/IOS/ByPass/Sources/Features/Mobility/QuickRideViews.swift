import MapKit
import SwiftUI

/// Where to → the price of each vehicle → request. With `parcel`, also the parcel and who receives it.
/// Same as Android's QuickBookScreen.
struct QuickBookView: View {
    @Environment(AuthService.self) private var auth
    var parcel = false
    let onRequested: (QuickRequest) -> Void

    @State private var pickup: Place?
    @State private var drop: Place?
    @State private var estimate: QuickEstimate?
    @State private var vehicle: VehicleType?
    @State private var payment = "cash"
    @State private var loading = false
    @State private var requesting = false
    @State private var error: String?
    @State private var size: ParcelSize = .small
    @State private var weight = "1"
    @State private var receiverName = ""
    @State private var receiverPhone = ""
    @State private var contents = ""
    @State private var notes = ""

    private struct PriceKey: Equatable { let pickup: Place?; let drop: Place?; let size: ParcelSize; let weight: String }

    var body: some View {
        MobilityScroll {
            PlaceField(label: "Pickup", place: pickup,
                       placeholder: parcel ? "Where should the pilot collect it?" : "Where should the pilot pick you up?",
                       identifier: "quick-pickup") { pickup = $0 }
            PlaceField(label: "Drop", place: drop, placeholder: parcel ? "Where should it go?" : "Where are you going?",
                       near: pickup, identifier: "quick-drop") { drop = $0 }

            if parcel { parcelForm }

            if loading {
                HStack(spacing: Spacing.s) {
                    ProgressView()
                    Text("Checking prices…").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                }
            } else if let e = estimate {
                Text("\(QuickRules.kmLabel(e.routeKm)) · about \(e.routeMin) min")
                    .font(AppFont.medium(14)).foregroundStyle(Brand.slate)
                    .accessibilityIdentifier("quick-route")
                FieldTitle(parcel ? "Choose a vehicle" : "Choose a ride")
                ForEach(e.options, id: \.vehicleType) { o in
                    ChoiceRow(
                        title: "\(o.vehicleType.label) · \(RideRules.money(o.farePaise))",
                        subtitle: o.available ? "\(o.pilotsNearby) nearby · pickup in \(QuickRules.etaLabel(o.etaPickupMin))" : "No pilots nearby right now",
                        systemImage: o.vehicleType.systemImage,
                        selected: vehicle == o.vehicleType,
                        enabled: o.available
                    ) { vehicle = o.vehicleType }
                    .padding(Spacing.s)
                    .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
                    .opacity(o.available ? 1 : 0.55)
                    .accessibilityIdentifier("quick-option-\(o.vehicleType.rawValue)")
                }
                if !e.options.contains(where: \.available) {
                    Text("No pilots are online near you. Try again in a few minutes.").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                }
                FieldTitle("Pay the pilot by")
                paymentChoice("cash", "Cash", parcel ? "Pay the pilot in cash" : "Pay at the end of the ride", "indianrupeesign")
                paymentChoice("upi_qr", "UPI", parcel ? "Scan the pilot's UPI QR" : "Scan the pilot's QR at the end of the ride", "qrcode")
            }

            ErrorText(error)

            if estimate != nil {
                BusyButton(title: requestTitle, busy: requesting, enabled: chosen?.available == true) { request() }
                    .padding(.top, Spacing.s)
                    .accessibilityIdentifier("quick-request")
            }
        }
        .navigationTitle(parcel ? "Send a parcel" : "Book a ride")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: PriceKey(pickup: pickup, drop: drop, size: size, weight: weight)) {
            if parcel { try? await Task.sleep(for: .milliseconds(400)) } // let the weight be typed
            guard !Task.isCancelled else { return }
            await price()
        }
    }

    @ViewBuilder private var parcelForm: some View {
        FieldTitle("Parcel size")
        ForEach(ParcelSize.allCases) { s in
            ChoiceRow(title: s.label, subtitle: s.hint, systemImage: "shippingbox", selected: size == s) { size = s }
                .padding(Spacing.s)
                .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
                .accessibilityIdentifier("parcel-size-\(s.rawValue)")
        }
        FieldTitle("Weight (kg)")
        MobilityField(placeholder: "1", text: $weight, keyboard: .decimalPad)
            .accessibilityIdentifier("parcel-weight")
            .onChange(of: weight) { _, v in
                let cleaned = String(v.filter { $0.isNumber || $0 == "." || $0 == "," }.prefix(5))
                if cleaned != v { weight = cleaned }
            }
        FieldTitle("Receiver")
        MobilityField(placeholder: "Name", text: $receiverName).textContentType(.name).accessibilityIdentifier("parcel-receiver-name")
        MobilityField(placeholder: "Mobile number", text: $receiverPhone, keyboard: .phonePad, prefix: "+91")
            .accessibilityIdentifier("parcel-receiver-phone")
        Text("They get a link to track it and a code to give the pilot.").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
        FieldTitle("What's inside")
        MobilityField(placeholder: "Documents, a phone charger…", text: $contents).accessibilityIdentifier("parcel-contents")
        MobilityField(placeholder: "Note for the pilot (optional)", text: $notes).accessibilityIdentifier("parcel-notes")
        Text("No cash, valuables, liquids, or anything illegal or dangerous.").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
    }

    private func paymentChoice(_ key: String, _ title: String, _ subtitle: String, _ icon: String) -> some View {
        ChoiceRow(title: title, subtitle: subtitle, systemImage: icon, selected: payment == key) { payment = key }
            .padding(Spacing.s)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
            .accessibilityIdentifier(key == "cash" ? "quick-pay-cash" : "quick-pay-upi")
    }

    private var chosen: QuickOption? { estimate?.options.first { $0.vehicleType == vehicle } }

    private var requestTitle: String {
        guard let c = chosen else { return parcel ? "Choose a vehicle" : "Choose a ride" }
        return parcel ? "Send parcel · \(RideRules.money(c.farePaise))" : "Request \(c.vehicleType.label.lowercased()) · \(RideRules.money(c.farePaise))"
    }

    private func price() async {
        if let problem = QuickRules.tripProblem(pickup: pickup, drop: drop) {
            estimate = nil
            if pickup != nil && drop != nil { error = problem }
            return
        }
        guard let pickup, let drop else { return }
        let kg = parcel ? ParcelRules.weight(weight) : nil
        if parcel && kg == nil {
            estimate = nil
            error = "Enter the weight in kg, up to \(Int(ParcelRules.maxWeightKg))."
            return
        }
        loading = true
        error = nil
        defer { loading = false }
        do {
            let e = try await auth.requireMobilityAPI().estimate(pickup: pickup, drop: drop, parcel: kg.map { (size, $0) })
            estimate = e
            // Keep the choice if it's still offered; else the cheapest vehicle with pilots nearby.
            if let v = vehicle, e.options.contains(where: { $0.vehicleType == v && $0.available }) {
                // keep
            } else {
                vehicle = e.options.filter(\.available).min { $0.farePaise < $1.farePaise }?.vehicleType
            }
        } catch {
            guard !(error is CancellationError) else { return }
            estimate = nil
            self.error = auth.describe(error)
        }
    }

    private func request() {
        guard let q = estimate, let v = chosen?.vehicleType else { return }
        var receiver: ParcelReceiver?
        if parcel {
            if let problem = ParcelRules.receiverProblem(name: receiverName, phone: receiverPhone, contents: contents) {
                error = problem
                return
            }
            receiver = ParcelReceiver(name: receiverName, phone: receiverPhone, contents: contents, notes: notes)
        }
        requesting = true
        error = nil
        Task {
            defer { requesting = false }
            do {
                onRequested(try await auth.requireMobilityAPI().requestQuick(quoteId: q.quoteId, vehicle: v, paymentMethod: payment, receiver: receiver))
            } catch let e as PortalAPIError where e.code == "quote_expired" || e.code == "quote_used" {
                // An old price: get a fresh one and let the passenger confirm it.
                await price()
                error = "Prices were updated. Check and request again."
            } catch {
                self.error = auth.describe(error)
            }
        }
    }
}

/// The passenger's quick ride or parcel, from "Finding a pilot" to "Trip complete". Refreshes every 3 s and on push.
struct PassengerTripView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.openURL) private var openURL
    let initial: QuickRequest
    let onClose: () -> Void
    let onBookAgain: (Bool) -> Void
    let onChat: (ChatTarget, String) -> Void
    let onReceipt: (Int64) -> Void

    @State private var r: QuickRequest?
    @State private var code: String?
    @State private var dropCode: String?
    @State private var busy: String?
    @State private var error: String?
    @State private var confirmCancel = false

    private var trip: QuickRequest { r ?? initial }

    var body: some View {
        let r = trip
        MobilityScroll {
            HStack {
                Text(r.isParcel ? ParcelRules.senderStatus(r) : QuickRules.passengerStatus(r))
                    .font(AppFont.bold(24)).foregroundStyle(Brand.ink)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("quick-status")
                Spacer()
                if let v = r.vehicleType { StatusBadge(text: v.label, color: Brand.info) }
            }

            statusNote(r)

            if r.isOnTrip { tripMap(r) }

            if r.status == "accepted" || r.status == "arrived_pickup" {
                CodeCard(code: code, busy: busy == "code", title: "Pickup code",
                         hint: r.isParcel ? "Give the pilot this code when they collect the parcel." : "Tell the pilot this code when you get in. Don't share it before.") {
                    newCode(delivery: false)
                }
            }

            if r.isParcel && r.isOpen { parcelCodes(r) }

            if r.pilotId != nil && (r.isOnTrip || r.status == "completed") {
                Button { onChat(ChatTarget(quick: true, id: r.id), firstName(r.pilotName, "Your pilot")) } label: {
                    Label("Message \(firstName(r.pilotName, "the pilot"))", systemImage: "bubble.left")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("quick-chat")
            }

            DetailCard {
                TripRoute(from: r.pickup.name, to: r.drop.name)
                if let p = r.parcel {
                    DetailLine("Receiver", [p.receiverName, IndianMobile.format(p.receiverPhone)].compactMap { $0 }.joined(separator: "\n"))
                    DetailLine("Parcel", "\(p.size.label)\(p.weightKg.map { " · \(ParcelRules.kgLabel($0))" } ?? "")\n\(p.contents)")
                }
                if let name = r.pilotName { DetailLine("Pilot", name) }
                if let v = r.vehicle { DetailLine("Vehicle", "\(v.description)\n\(v.registration)") }
                DetailLine("Fare", "\(RideRules.money(r.totalPaise)) · \(RideRules.paymentLabel(r.paymentMethod))")
                DetailLine("Trip", "\(QuickRules.kmLabel(r.estKm)) · about \(r.estMin) min")
            }

            if let p = r.parcel {
                if p.pickupPhoto {
                    Button("See the pickup photo") { openPhoto("pickup_photo") }.buttonStyle(SecondaryButtonStyle()).disabled(busy != nil)
                        .accessibilityIdentifier("parcel-pickup-photo")
                }
                if p.deliveryPhoto {
                    Button("See the delivery photo") { openPhoto("delivery_photo") }.buttonStyle(SecondaryButtonStyle()).disabled(busy != nil)
                        .accessibilityIdentifier("parcel-delivery-photo")
                }
            }

            if r.status == "completed" {
                let paid = r.payment?.paid == true
                Text(paid ? "Paid \(RideRules.money(r.payment!.amountPaise)) · thank you."
                     : "Please pay \(RideRules.money(r.totalPaise)) \(r.paymentMethod == "upi_qr" ? "by scanning the pilot's UPI QR" : "in cash").")
                    .font(AppFont.semibold(16)).foregroundStyle(paid ? Brand.success : Brand.ink)
                    .accessibilityIdentifier("quick-pay-note")
                if let pay = r.payment {
                    Button("See receipt") { onReceipt(pay.id) }.buttonStyle(SecondaryButtonStyle()).accessibilityIdentifier("quick-receipt")
                }
            }

            ErrorText(error)

            if QuickRules.passengerCanCancel(r) {
                Button(r.isParcel ? "Cancel delivery" : "Cancel ride") { confirmCancel = true }
                    .buttonStyle(SecondaryButtonStyle(tint: Brand.danger))
                    .padding(.top, Spacing.s)
                    .accessibilityIdentifier("quick-cancel")
            }
            if r.status == "expired" || r.status == "cancelled" {
                Button(r.isParcel ? "Send again" : "Book again") { onBookAgain(r.isParcel) }
                    .buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("quick-book-again")
            }
            if !r.isOpen {
                Button("Done", action: onClose).buttonStyle(SecondaryButtonStyle()).accessibilityIdentifier("quick-done")
            }
        }
        .navigationTitle(r.isParcel ? "Your parcel" : "Your ride")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await refresh() }
        .onAppear {
            code = RideCodeStore.load(request: initial.id)
            dropCode = RideCodeStore.loadDrop(initial.id)
        }
        .task(id: "\(r.id)-\(r.isOpen)-\(awaitingPayment)") {
            // Over but not paid yet: keep checking so "Paid" shows as soon as the pilot collects.
            guard r.isOpen || awaitingPayment else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(trip.isOpen ? 3 : 5))
                await refresh()
            }
        }
        .onChange(of: PushCenter.shared.mobilityEvent) { _, tick in
            if tick?.event.requestId == r.id { Task { await refresh() } }
        }
        .onChange(of: r.status) { _, status in
            // The code isn't needed once on board, nor after the trip.
            if !["searching", "accepted", "arrived_pickup"].contains(status) { RideCodeStore.forget(request: r.id) }
            if !QuickRules.open.contains(status) { RideCodeStore.forgetParcel(r.id) }
        }
        .confirmationDialog(r.isParcel ? "Cancel this delivery?" : "Cancel this ride?", isPresented: $confirmCancel, titleVisibility: .visible) {
            Button(r.isParcel ? "Cancel delivery" : "Cancel ride", role: .destructive) { cancel() }
            Button("Keep", role: .cancel) {}
        } message: {
            Text(r.status == "searching" ? "We'll stop looking for a pilot." : "Your pilot is told at once.")
        }
    }

    private var awaitingPayment: Bool { trip.status == "completed" && trip.payment?.paid != true }

    @ViewBuilder private func statusNote(_ r: QuickRequest) -> some View {
        switch r.status {
        case "searching":
            HStack(spacing: Spacing.m) {
                ProgressView()
                Text(r.isParcel ? "We're asking pilots near you who take parcels." : "We're asking pilots near you. This usually takes under a minute.")
                    .font(AppFont.regular(14)).foregroundStyle(Brand.slate)
            }
        case "expired":
            Text("No pilot took this \(r.isParcel ? "parcel" : "ride"). Pilots may be busy; try again in a few minutes.")
                .font(AppFont.regular(14)).foregroundStyle(Brand.slate)
        case "cancelled":
            Text(cancelText(r)).font(AppFont.regular(14)).foregroundStyle(Brand.slate)
        default:
            EmptyView()
        }
    }

    private func cancelText(_ r: QuickRequest) -> String {
        switch r.cancelledBy {
        case "pilot": "The pilot cancelled\(r.cancelReason.map { ": \($0)" } ?? ".") You weren't charged."
        case "admin": "ByPass cancelled this \(r.isParcel ? "delivery" : "ride")\(r.cancelReason.map { ": \($0)" } ?? ".")"
        default: r.isParcel ? "You cancelled this delivery." : "You cancelled this ride."
        }
    }

    @ViewBuilder private func tripMap(_ r: QuickRequest) -> some View {
        let toPickup = r.status == "accepted" || r.status == "arrived_pickup"
        let target = toPickup ? r.pickup : r.drop
        let targetCoord = target.lat.flatMap { lat in target.lng.map { CLLocationCoordinate2D(latitude: lat, longitude: $0) } }
        let pilot = r.pilotPosition.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lng) }
        TripMapView(pins: Self.pins(r, pilot: pilot, target: target, targetCoord: targetCoord, toPickup: toPickup),
                    focus: pilot ?? targetCoord, height: 260)
            .accessibilityIdentifier("quick-map")
        if pilot == nil {
            Text("Waiting for the pilot's position…").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
        }
    }

    private static func pins(_ r: QuickRequest, pilot: CLLocationCoordinate2D?, target: QuickPoint,
                             targetCoord: CLLocationCoordinate2D?, toPickup: Bool) -> [TripPin] {
        var pins: [TripPin] = []
        if let pilot { pins.append(TripPin(id: 1, title: r.pilotName ?? "Pilot", coordinate: pilot, tint: Brand.yellow, systemImage: "car.fill")) }
        if let targetCoord { pins.append(TripPin(id: 2, title: target.name, coordinate: targetCoord, tint: toPickup ? Brand.ink : Brand.success)) }
        return pins
    }

    @ViewBuilder private func parcelCodes(_ r: QuickRequest) -> some View {
        let onTheWay = r.status == "in_progress" || r.status == "arrived_drop"
        CodeCard(code: dropCode, busy: busy == "drop-code", title: "Delivery code",
                 hint: "The receiver gives this code to the pilot. Send it to them with the tracking link.",
                 identifier: "drop-code") {
            // Before pickup a new code would replace the pickup code; the delivery code can change once on the way.
            guard onTheWay else {
                error = "You can get a new delivery code once the parcel is on its way."
                return
            }
            newCode(delivery: true)
        }
        ShareLink(item: ParcelRules.shareText(receiverName: r.parcel?.receiverName, trackURL: RideCodeStore.loadTrack(r.id), code: dropCode)) {
            Label("Send the receiver the link", systemImage: "square.and.arrow.up")
        }
        .buttonStyle(PrimaryButtonStyle())
        .accessibilityIdentifier("parcel-share")
    }

    private func refresh() async {
        if let updated = try? await auth.requireMobilityAPI().request(trip.id) { r = updated }
    }

    private func newCode(delivery: Bool) {
        busy = delivery ? "drop-code" : "code"
        error = nil
        Task {
            defer { busy = nil }
            do {
                let c = try await auth.requireMobilityAPI().newRequestCode(trip.id, delivery: delivery)
                if delivery { dropCode = c } else { code = c }
            } catch {
                self.error = auth.describe(error)
            }
        }
    }

    private func openPhoto(_ kind: String) {
        busy = kind
        error = nil
        Task {
            defer { busy = nil }
            do {
                openURL(try await auth.requireMobilityAPI().photoURL(request: trip.id, kind: kind))
            } catch {
                self.error = auth.describe(error)
            }
        }
    }

    private func cancel() {
        busy = "cancel"
        Task {
            defer { busy = nil }
            do {
                r = try await auth.requireMobilityAPI().cancelRequest(trip.id)
            } catch {
                self.error = auth.describe(error)
            }
        }
    }
}
