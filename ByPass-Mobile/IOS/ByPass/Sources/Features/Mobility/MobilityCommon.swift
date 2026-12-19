import CoreImage.CIFilterBuiltins
import MapKit
import SwiftUI

// Building blocks shared by the pilot and passenger screens. Same content as Android's RideCommon.kt and
// MobilityCommon.kt, in the iOS app's own style.

extension AuthService {
    /// The portal client for pilot and passenger calls, or an error to show when the portal isn't configured.
    func requireMobilityAPI() throws -> MobilityAPI {
        guard let api = mobilityAPI() else {
            throw PortalAPIError(status: 0, code: "not_configured", message: "ByPass can't reach the server. Please update the app.")
        }
        return api
    }

    /// What to show for a failed call. A session that is gone signs out instead (and returns nil).
    func describe(_ error: Error) -> String? {
        if let e = error as? PortalAPIError, e.isAuthFailure {
            Task { await signOut() }
            return nil
        }
        if error is CancellationError { return nil }
        if let e = error as? WrongCode { return e.message }
        if let e = error as? PortalAPIError { return e.message }
        if (error as? URLError)?.code == .notConnectedToInternet { return "No internet connection. Please try again." }
        return "Something went wrong. Check your connection and try again."
    }
}

func rideStatusColor(_ status: String) -> Color {
    switch status {
    case "open", "confirmed": Brand.info
    case "started", "picked_up": Brand.success
    case "cancelled", "no_show": Brand.danger
    default: Brand.muted
    }
}

/// First word of a name, or the fallback.
func firstName(_ name: String?, _ fallback: String) -> String {
    name?.split(separator: " ").first.map(String.init) ?? fallback
}

struct FieldTitle: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, Spacing.xs)
    }
}

struct ErrorText: View {
    let text: String?
    init(_ text: String?) { self.text = text }

    var body: some View {
        if let text {
            Text(text).font(AppFont.medium(14)).foregroundStyle(Brand.danger)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("mobility-error")
        }
    }
}

/// Outline button for second actions; red tint for cancel.
struct SecondaryButtonStyle: ButtonStyle {
    var tint: Color = Brand.ink

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(AppFont.semibold(16))
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).stroke(Brand.border, lineWidth: 1))
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}

/// A primary button that shows a spinner while busy.
struct BusyButton: View {
    let title: String
    var systemImage: String?
    var busy = false
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Spacing.s) {
                if busy { ProgressView().tint(Brand.onYellow) }
                else if let systemImage { Image(systemName: systemImage) }
                Text(title)
            }
        }
        .buttonStyle(PrimaryButtonStyle())
        .disabled(busy || !enabled)
        .opacity(enabled ? 1 : 0.5)
    }
}

/// Pickup dot, line, drop dot.
struct TripRoute: View {
    let from: String
    let to: String
    var destinationName = "Drop"

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            VStack(spacing: 2) {
                Circle().fill(Brand.ink).frame(width: 10, height: 10)
                Rectangle().fill(Brand.border).frame(width: 2).frame(minHeight: 22)
                Circle().fill(Brand.success).frame(width: 10, height: 10)
            }
            .padding(.top, 5)
            VStack(alignment: .leading, spacing: Spacing.m) {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Pickup").font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                    Text(from.isEmpty ? "—" : from).font(AppFont.medium(15)).foregroundStyle(Brand.ink).lineLimit(2)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Text(destinationName).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                    Text(to.isEmpty ? "—" : to).font(AppFont.medium(15)).foregroundStyle(Brand.ink).lineLimit(2)
                }
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Small label and value inside a detail card.
struct DetailLine: View {
    let label: String
    let value: String
    init(_ label: String, _ value: String) {
        self.label = label
        self.value = value
    }

    var body: some View {
        HStack(alignment: .top) {
            Text(label).font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(value).font(AppFont.medium(14)).foregroundStyle(Brand.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

/// A white rounded card for a group of details.
struct DetailCard<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
            .card()
    }
}

/// The 4-digit code the passenger shows the pilot.
struct CodeCard: View {
    let code: String?
    let busy: Bool
    var title = "Pickup code"
    var hint = "Tell the pilot this code when you get in. Don't share it before."
    var identifier = "pickup-code"
    let onNewCode: () -> Void

    var body: some View {
        VStack(spacing: Spacing.s) {
            Text(title).font(AppFont.medium(14)).foregroundStyle(Brand.muted)
            if let code {
                Text(code.map(String.init).joined(separator: "  "))
                    .font(AppFont.bold(40)).foregroundStyle(Brand.ink)
                    .accessibilityLabel("\(title) \(code.map(String.init).joined(separator: " "))")
                    .accessibilityIdentifier(identifier)
                Text(hint).font(AppFont.regular(13)).foregroundStyle(Brand.muted).multilineTextAlignment(.center)
            } else {
                Text("Your code isn't on this phone. Get a new one to show the pilot.")
                    .font(AppFont.regular(14)).foregroundStyle(Brand.slate).multilineTextAlignment(.center)
            }
            Button(busy ? "Getting a new code…" : "Get a new code", action: onNewCode)
                .font(AppFont.semibold(15)).foregroundStyle(Brand.info)
                .disabled(busy)
                .accessibilityIdentifier("\(identifier)-new")
        }
        .frame(maxWidth: .infinity)
        .card()
    }
}

/// A 4-digit code field for the pilot.
struct CodeField: View {
    @Binding var code: String
    var placeholder = "1234"
    @FocusState private var focused: Bool

    var body: some View {
        TextField(placeholder, text: $code)
            .keyboardType(.numberPad)
            .textContentType(.oneTimeCode)
            .focused($focused)
            .font(AppFont.semibold(22))
            .padding(Spacing.m)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
            .overlay(RoundedRectangle(cornerRadius: Radius.control).stroke(Brand.border))
            .onChange(of: code) { _, v in
                let digits = String(v.filter(\.isNumber).prefix(4))
                if digits != v { code = digits }
                // The number pad has no Return key and covers the button below: close it once the code is complete.
                if digits.count == 4 { focused = false }
            }
    }
}

/// A plain text field in the mobility style.
struct MobilityField: View {
    let placeholder: String
    @Binding var text: String
    var keyboard: UIKeyboardType = .default
    var prefix: String?

    var body: some View {
        HStack(spacing: Spacing.s) {
            if let prefix { Text(prefix).foregroundStyle(Brand.ink) }
            TextField(placeholder, text: $text).keyboardType(keyboard)
        }
        .font(AppFont.regular(16))
        .padding(Spacing.m)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
        .overlay(RoundedRectangle(cornerRadius: Radius.control).stroke(Brand.border))
    }
}

// MARK: - Places

/// A tappable "From" / "To" row that opens place search.
struct PlaceField: View {
    let label: String
    let place: Place?
    let placeholder: String
    var near: Place?
    var identifier: String
    let onPick: (Place) -> Void

    @State private var open = false

    var body: some View {
        PickerRow(systemImage: "mappin.and.ellipse", label: label, value: place?.name, placeholder: placeholder) { open = true }
            .accessibilityIdentifier(identifier)
            .sheet(isPresented: $open) {
                PlacePickerSheet(title: label, near: near ?? place) { p in
                    onPick(p)
                    open = false
                }
            }
    }
}

struct PickerRow: View {
    let systemImage: String
    let label: String
    let value: String?
    let placeholder: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Spacing.m) {
                Image(systemName: systemImage).foregroundStyle(Brand.muted).frame(width: 22)
                VStack(alignment: .leading, spacing: 0) {
                    Text(label).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                    Text(value ?? placeholder).font(AppFont.medium(16))
                        .foregroundStyle(value != nil ? Brand.ink : Brand.muted.opacity(0.7))
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Brand.muted)
            }
            .padding(.horizontal, Spacing.l)
            .padding(.vertical, Spacing.m)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Search for a place (Ola, through the portal), or use the phone's current position.
struct PlacePickerSheet: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    let title: String
    let near: Place?
    let onPick: (Place) -> Void

    @State private var query = ""
    @State private var results: [Place] = []
    @State private var searching = false
    @State private var locating = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        useCurrentLocation()
                    } label: {
                        HStack(spacing: Spacing.m) {
                            if locating { ProgressView() } else { Image(systemName: "location.fill") }
                            Text("Use my current location").font(AppFont.semibold(15))
                        }
                        .foregroundStyle(Brand.info)
                    }
                    .disabled(locating)
                    .accessibilityIdentifier("place-current")
                }
                if searching {
                    Section { ProgressView() }
                }
                if let error {
                    Section { Text(error).foregroundStyle(Brand.danger) }
                }
                Section {
                    ForEach(Array(results.enumerated()), id: \.offset) { i, p in
                        Button { onPick(p) } label: {
                            HStack(spacing: Spacing.m) {
                                Image(systemName: "mappin").foregroundStyle(Brand.muted)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(p.name).font(AppFont.semibold(15)).foregroundStyle(Brand.ink).lineLimit(1)
                                    if let address = p.address, address != p.name {
                                        Text(address).font(AppFont.regular(13)).foregroundStyle(Brand.muted).lineLimit(2)
                                    }
                                }
                            }
                        }
                        .accessibilityIdentifier("place-result-\(i)")
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search for an area, street or landmark")
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .task(id: query) { await search() }
        }
    }

    private func search() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else {
            results = []
            return
        }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }
        searching = true
        error = nil
        defer { searching = false }
        do {
            results = try await auth.requireMobilityAPI().searchPlaces(q, near: near)
            if results.isEmpty { error = "No places found. Try another name." }
        } catch {
            if !(error is CancellationError) { self.error = auth.describe(error) }
        }
    }

    private func useCurrentLocation() {
        locating = true
        error = nil
        Task {
            defer { locating = false }
            guard let fix = await MobilityPinger.shared.currentLocation() else {
                error = MobilityPinger.shared.hasPermission
                    ? "We couldn't find your location. Search for the place instead."
                    : "Allow location to use where you are."
                return
            }
            let lat = fix.coordinate.latitude, lng = fix.coordinate.longitude
            let named = try? await auth.requireMobilityAPI().placeAt(lat: lat, lng: lng)
            onPick(named ?? Place(name: "Current location", address: nil, lat: lat, lng: lng))
        }
    }
}

/// Today, Tomorrow and the following days as chips (India time).
struct DayChips: View {
    @Binding var selected: Date
    var days = 14

    var body: some View {
        let cal = RideRules.indiaCalendar
        let today = cal.startOfDay(for: .now)
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Spacing.s) {
                ForEach(0..<days, id: \.self) { i in
                    let d = cal.date(byAdding: .day, value: i, to: today) ?? today
                    let on = cal.isDate(d, inSameDayAs: selected)
                    Button { selected = d } label: {
                        Text(RideRules.dayLabel(d))
                            .font(AppFont.semibold(14))
                            .foregroundStyle(on ? Brand.onYellow : Brand.ink)
                            .padding(.horizontal, Spacing.l)
                            .padding(.vertical, Spacing.s)
                            .background(on ? Brand.yellow : Brand.surface, in: Capsule())
                            .overlay(Capsule().stroke(on ? Brand.yellow : Brand.border))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("day-\(i)")
                }
            }
        }
    }
}

/// − n + for seats.
struct SeatStepper: View {
    @Binding var value: Int
    let range: ClosedRange<Int>

    var body: some View {
        Stepper(value: $value, in: range) {
            HStack {
                Text("Seats").font(AppFont.regular(16)).foregroundStyle(Brand.ink)
                Spacer()
                Text("\(value)").font(AppFont.bold(18)).foregroundStyle(Brand.ink).accessibilityIdentifier("seats-value")
            }
        }
        .padding(.horizontal, Spacing.l)
        .padding(.vertical, Spacing.s)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
        .accessibilityIdentifier("seats")
    }
}

/// Asks for a short reason (cancelling a ride, a trip or a passenger's booking).
struct ReasonSheet: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let message: String
    let confirm: String
    var busy = false
    var error: String?
    let onConfirm: (String) -> Void

    @State private var reason = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(message).font(AppFont.regular(14)).foregroundStyle(Brand.slate)
                    TextField("Reason", text: $reason, axis: .vertical)
                        .lineLimit(2...4)
                        .accessibilityIdentifier("reason-field")
                        .onChange(of: reason) { _, v in if v.count > 300 { reason = String(v.prefix(300)) } }
                }
                if let error {
                    Section { Text(error).foregroundStyle(Brand.danger) }
                }
                Section {
                    Button(role: .destructive) { onConfirm(reason) } label: {
                        HStack {
                            if busy { ProgressView() }
                            Text(confirm).frame(maxWidth: .infinity)
                        }
                    }
                    .disabled(busy || reason.trimmingCharacters(in: .whitespacesAndNewlines).count < 3)
                    .accessibilityIdentifier("reason-confirm")
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Keep") { dismiss() }.disabled(busy) } }
        }
        .presentationDetents([.medium])
        .interactiveDismissDisabled(busy)
    }
}

// MARK: - Map

struct TripPin: Identifiable {
    let id: Int
    let title: String
    let coordinate: CLLocationCoordinate2D
    let tint: Color
    var systemImage = "mappin"
}

/// MapKit map with the pilot, the pickup and the drop. Follows the focus point when it changes.
struct TripMapView: View {
    let pins: [TripPin]
    let focus: CLLocationCoordinate2D?
    var height: CGFloat = 250

    @State private var camera: MapCameraPosition = .automatic

    var body: some View {
        Map(position: $camera) {
            ForEach(pins) { pin in
                Annotation(pin.title, coordinate: pin.coordinate) {
                    Image(systemName: pin.systemImage)
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 30, height: 30)
                        .background(pin.tint, in: Circle())
                        .overlay(Circle().stroke(.white, lineWidth: 2))
                        .shadow(radius: 2)
                }
            }
            UserAnnotation()
        }
        .mapControls { MapUserLocationButton() }
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .onAppear { recentre() }
        .onChange(of: focus?.latitude) { _, _ in recentre() }
        .onChange(of: focus?.longitude) { _, _ in recentre() }
    }

    private func recentre() {
        guard let focus else { return }
        withAnimation {
            camera = .region(MKCoordinateRegion(center: focus, latitudinalMeters: 2_500, longitudinalMeters: 2_500))
        }
    }
}

/// Opens Apple Maps with driving directions.
@MainActor
func openDirections(lat: Double, lng: Double) {
    if let url = URL(string: "http://maps.apple.com/?daddr=\(lat),\(lng)&dirflg=d") {
        UIApplication.shared.open(url)
    }
}

/// "just now", "40 seconds ago", "3 min ago".
func agoLabel(_ at: Date, now: Date = .now) -> String {
    let s = max(0, Int(now.timeIntervalSince(at)))
    if s < 10 { return "just now" }
    if s < 60 { return "\(s) seconds ago" }
    return "\(s / 60) min ago"
}

/// QR codes drawn on the phone: black on white, medium error correction.
enum QrCode {
    static func image(_ text: String, scale: CGFloat = 10) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: scale, y: scale)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}

// MARK: - Ride card

/// A shared ride in a list: when, route, seats and price, with a status badge.
struct RideCard: View {
    let ride: Ride
    var forPassenger = false

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack {
                Text(RideRules.whenLabel(ride.departAt)).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                Spacer()
                if forPassenger, let booking = ride.myBooking, ride.status != "cancelled" {
                    StatusBadge(text: RideRules.bookingStatusLabel(booking.status), color: rideStatusColor(booking.status))
                } else {
                    StatusBadge(text: RideRules.rideStatusLabel(ride.status), color: rideStatusColor(ride.status))
                }
            }
            TripRoute(from: ride.from.name, to: ride.to.name)
            HStack {
                Text(seats).font(AppFont.regular(14)).foregroundStyle(Brand.slate)
                Spacer()
                Text("\(RideRules.money(ride.pricePerSeatPaise)) / seat").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            }
            if forPassenger, let pilot = ride.pilotName {
                Text([pilot, ride.vehicle?.description].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(AppFont.regular(13)).foregroundStyle(Brand.muted).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private var seats: String {
        if forPassenger {
            return ride.myBooking.map { RideRules.seatsLabel($0.seats) + " booked" } ?? "\(RideRules.seatsLabel(ride.seatsLeft)) left"
        }
        return "\(ride.seatsBooked) of \(ride.seatsTotal) seats booked"
    }
}

/// A scrolling screen body on the app's canvas.
struct MobilityScroll<Content: View>: View {
    var spacing: CGFloat = Spacing.m
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: spacing) { content }
                .padding(.horizontal, Spacing.l)
                .padding(.vertical, Spacing.m)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .scrollDismissesKeyboard(.interactively)
    }
}
