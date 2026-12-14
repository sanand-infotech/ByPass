import CoreLocation
import MapKit
import SwiftUI

/// Confirm a pull-out (start shift) or pull-in (end shift).
/// Time and location are captured automatically; the driver adds the odometer reading.
struct PullSheet: View {
    let type: PullType
    let shift: ShiftViewModel
    /// Called after saving. A pull-out always takes the driver online; a pull-in puts them on a break.
    var onSaved: (_ goOnline: Bool) -> Void = { _ in }

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    /// Follows the clock until the driver changes it, so the time shown is the time saved.
    @State private var time = Date()
    @State private var timeEdited = false
    @State private var editingTime = false
    @State private var odometer = ""
    @State private var location: LocationState = .locating
    @State private var address: String?
    @State private var isSaving = false
    @State private var errorText: String?
    @State private var saved = false
    @State private var locator: OneShotLocation?
    @FocusState private var odometerFocused: Bool

    enum LocationState: Equatable {
        case locating
        case found(CLLocationCoordinate2D, accuracy: Double)
        case denied
        case unavailable

        static func == (a: LocationState, b: LocationState) -> Bool {
            switch (a, b) {
            case (.locating, .locating), (.denied, .denied), (.unavailable, .unavailable): true
            case let (.found(x, ax), .found(y, ay)): x.latitude == y.latitude && x.longitude == y.longitude && ax == ay
            default: false
            }
        }

        var coordinate: CLLocationCoordinate2D? {
            if case .found(let coordinate, _) = self { return coordinate }
            return nil
        }
    }

    private var accent: Color { type == .pullOut ? Brand.success : Brand.info }

    /// The reading to check against: the open shift's pull-out for a pull-in, the last pull-in for a pull-out.
    private var startOdometer: Double? {
        // A pull-out is only checked after a break today: on a new day the vehicle may be a different one.
        type == .pullIn ? shift.openPullOut?.odometerValue : (isResuming ? shift.lastPullIn?.odometerValue : nil)
    }

    /// Back from a break today (not the first pull-out of the day).
    private var isResuming: Bool {
        if type == .pullOut, case .onBreak = shift.status { return true }
        return false
    }

    private var odometerValue: Double? { Double(odometer) }

    private var odometerProblem: String? {
        guard !odometer.isEmpty else { return nil }
        guard let value = odometerValue else { return "Numbers only." }
        if let start = startOdometer, value < start {
            return type == .pullIn
                ? "Lower than your pull-out reading (\(Int(start)))."
                : "Lower than your last pull-in reading (\(Int(start)))."
        }
        if type == .pullIn, let start = startOdometer, value - start > 1_000 {
            return "That is over 1,000 miles since pull-out. Please check it."
        }
        return nil
    }

    private var canSave: Bool {
        odometerValue != nil && odometerProblem == nil && location != .locating && !isSaving
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    header
                    odometerCard
                    timeCard
                    locationCard
                    onlineNote
                    if let errorText {
                        Label(errorText, systemImage: "exclamationmark.triangle.fill")
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.danger)
                            .transition(.opacity)
                    }
                }
                .padding(Spacing.l)
                .animation(Motion.snappy, value: location)
                .animation(Motion.snappy, value: errorText)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Brand.canvas.ignoresSafeArea())
            .safeAreaInset(edge: .bottom) { saveBar }
            .navigationTitle(type.title)
            .navigationBarTitleDisplayMode(.inline)
            // No Close / Done buttons: swipe the sheet down to close it; scrolling hides the keyboard.
            .interactiveDismissDisabled(isSaving)
            .task {
                // Keep the time current while the sheet is open (until the driver sets it by hand).
                while !Task.isCancelled {
                    if !timeEdited && !isSaving {
                        let now = Date()
                        if !Calendar.current.isDate(now, equalTo: time, toGranularity: .minute) {
                            withAnimation(Motion.snappy) { time = now }
                        } else {
                            time = now
                        }
                    }
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                }
            }
            .task {
                // Keyboard up straight away: the reading is the only thing to type.
                try? await Task.sleep(nanoseconds: 450_000_000)
                odometerFocused = true
            }
            .task { await locate() }
            .sensoryFeedback(.success, trigger: saved)
            .sensoryFeedback(.error, trigger: errorText) { _, new in new != nil }
        }
    }

    // MARK: Sections

    private var header: some View {
        HStack(spacing: Spacing.m) {
            Image(systemName: type.symbol)
                .font(.system(size: 34))
                .foregroundStyle(accent)
                .symbolEffect(.bounce, value: saved)
            VStack(alignment: .leading, spacing: 2) {
                Text(type.actionTitle)
                    .font(AppFont.bold(22))
                    .foregroundStyle(Brand.ink)
                Text(type == .pullOut
                     ? "Record when and where you take the vehicle out."
                     : "Record when and where you bring the vehicle back.")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.muted)
            }
        }
    }

    /// What saving does: pull out starts sharing location (online), pull in stops it (offline).
    private var onlineNote: some View {
        let text: String
        let icon: String
        if type == .pullOut {
            icon = "dot.radiowaves.left.and.right"
            text = isResuming
                ? "Welcome back. Saving ends your break and starts sharing your location to receive trips."
                : "Saving starts sharing your live location, so you receive trips."
        } else {
            icon = "cup.and.saucer.fill"
            text = "Saving stops sharing your location and starts a break. Pull out again to continue."
        }
        return Label(text, systemImage: icon)
            .font(AppFont.regular(13))
            .foregroundStyle(Brand.slate)
            .padding(Spacing.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(accent.opacity(0.10), in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
            .accessibilityIdentifier("pull-online-note")
    }

    private var timeCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            sectionLabel("TIME")
            HStack(alignment: .firstTextBaseline) {
                Text(time, format: .dateTime.hour().minute())
                    .font(AppFont.bold(34))
                    .foregroundStyle(Brand.ink)
                    .contentTransition(.numericText())
                Text(time, format: .dateTime.weekday(.wide).month().day())
                    .font(AppFont.regular(14))
                    .foregroundStyle(Brand.muted)
                Spacer()
                if timeEdited || editingTime {
                    Button("Use current time") {
                        withAnimation(Motion.snappy) {
                            timeEdited = false
                            editingTime = false
                            time = Date()
                        }
                    }
                    .font(AppFont.semibold(14))
                    .foregroundStyle(Brand.info)
                    .accessibilityIdentifier("pull-time-now")
                } else if !editingTime {
                    Button("Edit") {
                        withAnimation(Motion.snappy) { editingTime = true }
                    }
                    .font(AppFont.semibold(14))
                    .foregroundStyle(Brand.info)
                    .accessibilityIdentifier("pull-time-edit")
                }
            }
            if editingTime {
                DatePicker("Time", selection: Binding(
                    get: { time },
                    set: { time = $0; timeEdited = true }
                ), in: timeRange, displayedComponents: .hourAndMinute)
                    .datePickerStyle(.wheel)
                    .labelsHidden()
                    .frame(maxWidth: .infinity)
                    .transition(.opacity.combined(with: .move(edge: .top)))
                Text("Only change this if you forgot to record it on time.")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }

    /// Today, up to now. A pull-in cannot be before the pull-out.
    private var timeRange: ClosedRange<Date> {
        let now = Date()
        var start = Calendar.current.startOfDay(for: now)
        // A pull-in can't be before its pull-out (which may be yesterday, for an overnight shift);
        // a pull-out after a break can't be before the last pull-in.
        if type == .pullIn, let out = shift.openPullOut?.time { start = out }
        if isResuming, let back = shift.lastPullIn?.time, back > start { start = back }
        return start...max(start, now)
    }

    private var locationCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            sectionLabel("LOCATION")
            switch location {
            case .locating:
                HStack(spacing: Spacing.m) {
                    ProgressView()
                    Text("Finding your location…")
                        .font(AppFont.medium(15))
                        .foregroundStyle(Brand.slate)
                }
                .frame(maxWidth: .infinity, minHeight: 120)
                .background(Brand.canvas, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                .shimmer()
            case .found(let coordinate, let accuracy):
                Map(initialPosition: .region(MKCoordinateRegion(center: coordinate, latitudinalMeters: 400, longitudinalMeters: 400)),
                    interactionModes: []) {
                    Annotation("", coordinate: coordinate) {
                        ZStack {
                            PulseRings(color: accent, size: 16, count: 2, period: 2)
                            Circle().fill(Brand.surface).frame(width: 22, height: 22).shadow(radius: 2)
                            Circle().fill(accent).frame(width: 14, height: 14)
                        }
                    }
                }
                .frame(height: 140)
                .clipShape(RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                .allowsHitTesting(false)
                HStack(alignment: .top, spacing: Spacing.s) {
                    Image(systemName: "mappin.and.ellipse").foregroundStyle(accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(address ?? "Looking up the address…")
                            .font(AppFont.semibold(15))
                            .foregroundStyle(Brand.ink)
                            .redacted(reason: address == nil ? .placeholder : [])
                        Text("Accurate to about \(Int(accuracy.rounded())) m")
                            .font(AppFont.regular(12))
                            .foregroundStyle(Brand.muted)
                    }
                    Spacer()
                    Button {
                        Task { await locate() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .accessibilityLabel("Find location again")
                }
            case .denied:
                locationProblem(
                    "Location is off for Urban Captain",
                    "You can still save, but dispatch will not see where the shift started. Turn on Location in Settings.",
                    action: ("Open Settings", { if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) } })
                )
            case .unavailable:
                locationProblem(
                    "Could not get your location",
                    "Move to an open area and try again, or save without it.",
                    action: ("Try again", { Task { await locate() } })
                )
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }

    private var odometerCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            sectionLabel("ODOMETER")
            HStack {
                TextField("Enter reading", text: $odometer)
                    .keyboardType(.numberPad)
                    .textContentType(.none)
                    .autocorrectionDisabled()
                    .focused($odometerFocused)
                    .accessibilityIdentifier("odometer-field")
                    .font(AppFont.bold(26))
                    .monospacedDigit()
                    .frame(maxWidth: .infinity, minHeight: 44)
                    // Keep 0-9 only (also from a Mac keyboard or paste), at most 7 digits. Reassigning
                    // the state here also refreshes what the field shows.
                    .onChange(of: odometer) { _, new in
                        let clean = String(new.filter { ("0"..."9").contains($0) }.prefix(7))
                        if clean != new { odometer = clean }
                    }
                Text("mi").font(AppFont.medium(15)).foregroundStyle(Brand.muted)
            }
            .padding(.horizontal, Spacing.m)
            .padding(.vertical, Spacing.s)
            // The whole box takes the tap, not just the line of text.
            .contentShape(Rectangle())
            .onTapGesture { odometerFocused = true }
            .background(Brand.canvas, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                    .stroke(odometerProblem != nil ? Brand.danger : (odometerFocused ? Brand.yellow : .clear), lineWidth: 1.5)
            )
            if let problem = odometerProblem {
                Text(problem).font(AppFont.regular(12)).foregroundStyle(Brand.danger)
            } else if type == .pullOut, let start = startOdometer, isResuming {
                Text("Your last pull-in reading was \(Int(start)).")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            } else if type == .pullIn, let start = startOdometer {
                if let value = odometerValue {
                    Text("Shift distance: \(Int(value - start)) mi (pull-out reading \(Int(start)))")
                        .font(AppFont.medium(12))
                        .foregroundStyle(Brand.success)
                } else {
                    Text("Pull-out reading was \(Int(start)).")
                        .font(AppFont.regular(12))
                        .foregroundStyle(Brand.muted)
                }
            } else {
                Text("The number on the vehicle's dashboard.")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .animation(Motion.snappy, value: odometerProblem)
    }

    private var saveBar: some View {
        Button(action: save) {
            HStack(spacing: Spacing.s) {
                if isSaving { ProgressView().tint(Brand.onYellow) }
                Text(isSaving ? "Saving…" : "\(type.title) at \(time.formatted(.dateTime.hour().minute()))")
            }
            .font(AppFont.semibold(16))
            // Same button as pull-out: readable in light and dark (ink turns light in dark mode).
            .foregroundStyle(Brand.onYellow)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(Brand.yellow, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
        }
        .buttonStyle(.pressable)
        .accessibilityIdentifier("pull-save")
        .disabled(!canSave)
        .opacity(canSave ? 1 : 0.45)
        .padding(.horizontal, Spacing.l)
        .padding(.vertical, Spacing.m)
        .background(.regularMaterial)
    }

    private func sectionLabel(_ text: String) -> some View {
        Text(text)
            .font(AppFont.semibold(11))
            .tracking(0.8)
            .foregroundStyle(Brand.muted)
    }

    private func locationProblem(_ title: String, _ message: String, action: (String, () -> Void)) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Label(title, systemImage: "location.slash.fill")
                .font(AppFont.semibold(15))
                .foregroundStyle(Brand.warning)
            Text(message).font(AppFont.regular(13)).foregroundStyle(Brand.slate)
            Button(action.0, action: action.1)
                .font(AppFont.semibold(14))
                .foregroundStyle(Brand.info)
        }
    }

    // MARK: Actions

    private func locate() async {
        location = .locating
        address = nil
        let locator = locator ?? OneShotLocation()
        self.locator = locator
        switch await locator.fix() {
        case .success(let fix):
            location = .found(fix.coordinate, accuracy: max(fix.horizontalAccuracy, 1))
            address = await Geocoder.address(for: fix.coordinate)
        case .failure(.denied):
            location = .denied
        case .failure:
            location = .unavailable
        }
    }

    private func save() {
        guard let value = odometerValue else { return }
        odometerFocused = false
        isSaving = true
        errorText = nil
        // Saved time = shown time: "now" at the moment of saving unless set by hand.
        if !timeEdited { time = Date() }
        let draft = PullDraft(type: type, time: time, odometer: String(Int(value)),
                              coordinate: location.coordinate, address: address)
        Task {
            do {
                try await shift.record(draft)
                saved = true
                onSaved(type == .pullOut)
                try? await Task.sleep(nanoseconds: 350_000_000)
                dismiss()
            } catch {
                #if DEBUG
                print("[shift] save failed:", error)
                #endif
                errorText = "We could not save your \(type.title.lowercased()). Check your connection and try again."
            }
            isSaving = false
        }
    }
}
