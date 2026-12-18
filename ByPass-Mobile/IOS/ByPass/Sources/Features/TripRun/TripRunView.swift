import SwiftUI

/// Full-screen trip run: pickup, drop-off, passenger signature, feedback.
/// Mirrors the step flow of the Flutter `TripPage`.
struct TripRunView: View {
    @State var model: TripRunModel
    /// Called when the screen closes, so the trip lists can reload.
    var onClose: () -> Void
    /// Called with every change to the trip, so the lists move it between Upcoming and Completed at once.
    var onTripChange: (Trip) -> Void = { _ in }

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(AuthService.self) private var auth: AuthService?
    @Environment(SupportViewModel.self) private var support: SupportViewModel?
    @State private var pickupNote = ""
    @State private var dropOffNote = ""
    @State private var showFinishSheet = false
    @State private var showNoShowDialog = false
    @State private var noShowNote = ""
    @State private var showReport = false
    @State private var reportSent = false

    var body: some View {
        NavigationStack {
            Group {
                switch model.outcome {
                case .completed:
                    TripCompletedView(model: model) { close() }
                case .returnLegReady:
                    ReturnLegReadyView(passenger: model.trip.passengerName) { close() }
                case .noShow:
                    NoShowView(model: model) { close() }
                case nil:
                    steps
                }
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(model.trip.uniqueTripNumber.map { "Trip \($0)" } ?? "Trip \(model.trip.id)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if model.outcome == nil {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close") { close() }
                    }
                }
                // Report a passenger or a problem without leaving the trip; the ticket is tied to this trip.
                if support != nil {
                    ToolbarItem(placement: .primaryAction) {
                        Button {
                            showReport = true
                        } label: {
                            Image(systemName: "flag")
                        }
                        .accessibilityLabel("Report a problem")
                        .accessibilityIdentifier("run-report")
                    }
                }
            }
            .overlay {
                if model.isBusy && !showFinishSheet {
                    BusyOverlay(title: "Updating status")
                }
            }
            .alert("Something went wrong", isPresented: errorBinding) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(model.errorMessage ?? "")
            }
            .sheet(isPresented: $showFinishSheet) {
                FinishTripSheet(model: model, note: $dropOffNote)
                    .interactiveDismissDisabled(model.isBusy)
            }
            .sheet(isPresented: $showReport) {
                if let support {
                    // Stay on the trip; the ticket is in Support.
                    NewTicketView(support: support, tripLoader: reportTripLoader, preselectedTrip: model.trip) { _ in
                        reportSent = true
                    }
                }
            }
            .alert("Report sent", isPresented: $reportSent) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("The office has it. You'll see their reply in Account > Support tickets.")
            }
            .alert("Mark \(model.trip.passengerName) as a no-show?", isPresented: $showNoShowDialog) {
                TextField("What happened? (optional)", text: $noShowNote)
                Button("Keep waiting", role: .cancel) {}
                Button("Mark no-show", role: .destructive) {
                    Task { await model.markNoShow(note: noShowNote) }
                }
            } message: {
                Text(noShowExplanation)
            }
            .onChange(of: noShowNote) { _, note in
                if note.count > NoShowResult.maxNote { noShowNote = String(note.prefix(NoShowResult.maxNote)) }
            }
        }
        .onChange(of: model.trip) { _, trip in onTripChange(trip) }
        .task {
            // Let the full-screen transition finish before location services start.
            try? await Task.sleep(nanoseconds: 450_000_000)
            model.resumeRecordingIfUnderWay()
        }
    }

    private var noShowExplanation: String {
        var text = "The trip will be cancelled and dispatch will see it as a no-show in the trip history."
        if model.plan.isAppointmentPhase {
            text += " Your organisation's rules decide whether the return trip is cancelled too."
        }
        return text + " Only do this after waiting at the pickup and trying to reach the passenger."
    }

    /// Recent trips for the report form's trip picker.
    private var reportTripLoader: @Sendable () async throws -> [Trip] {
        guard let auth, case .driver(let user) = auth.phase else { return { [] } }
        return auth.historyLoaderOrFailure(for: user)
    }

    private var errorBinding: Binding<Bool> {
        Binding(get: { model.errorMessage != nil && !showFinishSheet }, set: { if !$0 { model.errorMessage = nil } })
    }

    private func close() {
        if model.outcome == nil { model.pause() }
        onClose()
        dismiss()
    }

    // MARK: Steps

    private var steps: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                header
                VStack(spacing: 0) {
                    ForEach(TripRunModel.Step.allCases) { step in
                        StepRow(
                            number: step.rawValue,
                            title: title(for: step),
                            detail: detail(for: step),
                            state: state(of: step),
                            isLast: step == .dropOff
                        ) {
                            actions(for: step)
                        }
                    }
                }
                if model.step != .dropOff || model.trip.tripStatus == .dropping {
                    Label("Keep ByPass running while you drive. Your route is recorded for mileage.", systemImage: "location.circle")
                        .font(AppFont.regular(12))
                        .foregroundStyle(Brand.muted)
                        .padding(.horizontal, Spacing.xs)
                }
            }
            .padding(Spacing.l)
        }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: 6) {
                Text(model.trip.passengerName)
                    .font(AppFont.bold(22))
                    .foregroundStyle(Brand.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                HStack(spacing: Spacing.s) {
                    Label(model.legTitle, systemImage: model.plan.isReturnPhase ? "arrow.uturn.backward" : "arrow.right")
                        .font(AppFont.medium(12))
                        .foregroundStyle(Brand.slate)
                        .padding(.horizontal, Spacing.s + 2)
                        .padding(.vertical, 5)
                        .background(Brand.canvas, in: Capsule())
                    if let status = model.trip.tripStatus {
                        StatusBadge(text: status.title, color: status.color)
                    }
                }
            }
            Spacer(minLength: 0)
            if let call = callURL {
                Button {
                    openURL(call)
                } label: {
                    Image(systemName: "phone.fill")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(Brand.onYellow)
                        .frame(width: 48, height: 48)
                        .background(Brand.yellow, in: Circle())
                }
                .accessibilityLabel("Call passenger")
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private var callURL: URL? {
        guard let digits = model.trip.passengers?.users?.mobile?.filter(\.isNumber), !digits.isEmpty else { return nil }
        return URL(string: "tel:\(digits)")
    }

    private func title(for step: TripRunModel.Step) -> String {
        switch step {
        case .toPickup: "Head to pickup"
        case .pickup: "Pick up passenger"
        case .toDropOff: "Head to drop-off"
        case .dropOff: "Drop off passenger"
        }
    }

    private func detail(for step: TripRunModel.Step) -> String {
        switch step {
        case .toPickup: model.pickupAddress
        case .pickup: currentPickupNote ?? "Confirm when the passenger is on board."
        case .toDropOff: model.dropOffAddress
        case .dropOff: currentDropOffNote ?? "The passenger signs to complete this leg."
        }
    }

    private var currentPickupNote: String? {
        let note = model.trip.apptCompleted ? model.trip.returnPickupComment : model.trip.pickupComment
        guard let note, !note.isEmpty, note != "NA" else { return nil }
        return "Note: \(note)"
    }

    private var currentDropOffNote: String? {
        let note = model.plan.isAppointmentPhase ? model.trip.dropOffComment : model.trip.returnDropOffComment
        guard let note, !note.isEmpty, note != "NA" else { return nil }
        return "Note: \(note)"
    }

    private func state(of step: TripRunModel.Step) -> TripStepState {
        if step.rawValue < model.step.rawValue { return .done }
        if step == model.step { return .active }
        return .upcoming
    }

    @ViewBuilder
    private func actions(for step: TripRunModel.Step) -> some View {
        if step == model.step {
            switch step {
            case .toPickup:
                Button {
                    Task {
                        if await model.headToPickup(), let url = model.navigationURL(toPickup: true) { openURL(url) }
                    }
                } label: {
                    Label("Start & get directions", systemImage: "location.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
            case .pickup:
                VStack(spacing: Spacing.s) {
                    NoteField(placeholder: "Pickup note (optional)", text: $pickupNote)
                    Button {
                        Task { await model.confirmPickup(note: pickupNote) }
                    } label: {
                        Label("Passenger picked up", systemImage: "person.fill.checkmark")
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    directionsLink(toPickup: true)
                    if model.canMarkNoShow {
                        Button {
                            showNoShowDialog = true
                        } label: {
                            Label("Passenger didn't show up", systemImage: "person.fill.xmark")
                                .font(AppFont.medium(14))
                                .foregroundStyle(Brand.danger)
                                .frame(maxWidth: .infinity, minHeight: 40)
                        }
                        .accessibilityIdentifier("run-no-show")
                    }
                }
            case .toDropOff:
                Button {
                    Task {
                        if await model.headToDropOff(), let url = model.navigationURL(toPickup: false) { openURL(url) }
                    }
                } label: {
                    Label("Get directions to drop-off", systemImage: "location.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
            case .dropOff:
                VStack(spacing: Spacing.s) {
                    NoteField(placeholder: "Drop-off note (optional)", text: $dropOffNote)
                    Button {
                        showFinishSheet = true
                    } label: {
                        Label("Collect signature", systemImage: "signature")
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    directionsLink(toPickup: false)
                }
            }
        }
    }

    private func directionsLink(toPickup: Bool) -> some View {
        Button {
            if let url = model.navigationURL(toPickup: toPickup) { openURL(url) }
        } label: {
            Label(toPickup ? "Directions to pickup" : "Directions to drop-off", systemImage: "map")
                .font(AppFont.medium(14))
                .foregroundStyle(Brand.slate)
                .frame(maxWidth: .infinity, minHeight: 40)
        }
    }
}

// MARK: - Step row

enum TripStepState {
    case done, active, upcoming
}

struct StepRow<Actions: View>: View {
    let number: Int
    let title: String
    let detail: String
    let state: TripStepState
    let isLast: Bool
    @ViewBuilder var actions: () -> Actions

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            VStack(spacing: 0) {
                marker
                if !isLast {
                    Rectangle()
                        .fill(state == .done ? Brand.success : Brand.border)
                        .frame(width: 2)
                        .frame(maxHeight: .infinity)
                }
            }
            .frame(width: 32)

            VStack(alignment: .leading, spacing: Spacing.s) {
                Text("STEP \(number)")
                    .font(AppFont.medium(11))
                    .tracking(0.8)
                    .foregroundStyle(Brand.muted)
                Text(title)
                    .font(AppFont.semibold(16))
                    .foregroundStyle(Brand.ink)
                Text(detail)
                    .font(AppFont.regular(14))
                    .foregroundStyle(Brand.slate)
                    .fixedSize(horizontal: false, vertical: true)
                if state == .active {
                    actions()
                        .padding(.top, Spacing.xs)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Spacing.l)
            .background(
                Brand.surface.opacity(state == .active ? 1 : 0.6),
                in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                    .stroke(state == .active ? Brand.yellow : Brand.border, lineWidth: state == .active ? 1.5 : 1)
            )
            .opacity(state == .upcoming ? 0.55 : 1)
            .padding(.bottom, isLast ? 0 : Spacing.m)
        }
        .animation(Motion.snappy, value: state)
        .sensoryFeedback(trigger: state) { _, new in new == .done ? .success : nil }
    }

    private var marker: some View {
        ZStack {
            if state == .active {
                PulseRings(color: Brand.yellow, size: 32, count: 1, period: 2.2)
            }
            Circle()
                .fill(fill)
                .frame(width: 32, height: 32)
            switch state {
            case .done:
                Image(systemName: "checkmark").font(.system(size: 13, weight: .bold)).foregroundStyle(.white)
                    .transition(.scale.combined(with: .opacity))
            case .active:
                Text("\(number)").font(AppFont.bold(14)).foregroundStyle(Brand.onYellow)
            case .upcoming:
                Text("\(number)").font(AppFont.semibold(14)).foregroundStyle(Brand.muted)
            }
        }
        .padding(.top, Spacing.l)
    }

    private var fill: Color {
        switch state {
        case .done: Brand.success
        case .active: Brand.yellow
        case .upcoming: Brand.border
        }
    }
}

private struct NoteField: View {
    let placeholder: String
    @Binding var text: String

    var body: some View {
        TextField(placeholder, text: $text, axis: .vertical)
            .lineLimit(1...4)
            .font(AppFont.regular(14))
            .padding(Spacing.m)
            .background(Brand.canvas, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
    }
}

struct BusyOverlay: View {
    let title: String

    var body: some View {
        ZStack {
            Color.black.opacity(0.25).ignoresSafeArea()
            VStack(spacing: Spacing.m) {
                ProgressView()
                Text(title).font(AppFont.medium(14)).foregroundStyle(Brand.ink)
            }
            .padding(Spacing.xl)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        }
        .transition(.opacity)
    }
}

// MARK: - Finish: signature, then route confirmation

private struct FinishTripSheet: View {
    let model: TripRunModel
    @Binding var note: String

    @Environment(\.dismiss) private var dismiss
    @State private var drawing = SignatureDrawing()
    @State private var signaturePNG: Data?
    @State private var hint: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    if signaturePNG == nil {
                        signatureStage
                    } else {
                        summaryStage
                    }
                }
                .padding(Spacing.l)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(signaturePNG == nil ? "Passenger signature" : "Confirm trip")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }.disabled(model.isBusy)
                }
            }
            .overlay {
                if model.isBusy { BusyOverlay(title: signaturePNG == nil ? "Getting your drop-off location" : "Completing trip") }
            }
            .onChange(of: model.outcome) { _, outcome in
                if outcome != nil { dismiss() }
            }
        }
        .presentationDragIndicator(.visible)
    }

    private var firstName: String {
        model.trip.passengerName.split(separator: " ").first.map(String.init) ?? "the passenger"
    }

    private var signatureStage: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            Text("Hand the phone to \(firstName.capitalized) to sign.")
                .font(AppFont.semibold(17))
                .foregroundStyle(Brand.ink)
            Text("The signature confirms the passenger was dropped off.")
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
            SignaturePad(drawing: $drawing)
                .accessibilityIdentifier("signature-pad")
                .onChange(of: drawing.pointCount) { _, _ in hint = nil }
            HStack {
                SignatureActions(
                    canUndo: !drawing.strokes.isEmpty,
                    canRetake: !drawing.isEmpty,
                    onUndo: { drawing.undo() },
                    onRetake: { drawing.clear() }
                )
                Spacer()
                if drawing.isSubstantial {
                    Label("Signature looks good", systemImage: "checkmark.circle.fill")
                        .font(AppFont.medium(13))
                        .foregroundStyle(Brand.success)
                }
            }
            if let hint {
                Text(hint).font(AppFont.regular(13)).foregroundStyle(Brand.danger)
            }
            Button {
                Task { await accept() }
            } label: {
                Text("Continue")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(drawing.isEmpty)
            .opacity(drawing.isEmpty ? 0.5 : 1)
        }
    }

    private var summaryStage: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: Spacing.m) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Pickup → drop-off")
                        .font(AppFont.medium(13))
                        .foregroundStyle(Brand.muted)
                    Text(String(format: "%.2f mi", model.measuredMiles ?? 0))
                        .font(AppFont.bold(34))
                        .foregroundStyle(Brand.ink)
                    Text(distanceSourceText)
                        .font(AppFont.regular(12))
                        .foregroundStyle(Brand.muted)
                }
                Divider()
                summaryRow(icon: model.finalPositionCaptured ? "location.fill" : "location.slash",
                           title: "Drop-off location",
                           value: model.finalPositionCaptured ? "Captured" : "Not available")
                Divider()
                summaryRow(icon: "mappin.and.ellipse", title: "GPS points on this leg", value: "\(model.measuredPoints)")
                Divider()
                summaryRow(icon: "flag.checkered", title: "This completes",
                           value: model.plan.isAppointmentPhase ? "Outbound leg" : (model.plan.isReturnPhase ? "Return leg" : "Trip"))
            }
            .card()

            if model.distanceSource == .unavailable {
                Label("No route or location was available for this leg, so 0 miles will be saved. Turn on Location for ByPass to record mileage.",
                      systemImage: "exclamationmark.triangle.fill")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.warning)
            }

            if let png = signaturePNG, let image = UIImage(data: png) {
                VStack(alignment: .leading, spacing: Spacing.s) {
                    Text("Signature").font(AppFont.medium(13)).foregroundStyle(Brand.muted)
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 110)
                        .frame(maxWidth: .infinity)
                        .background(Color.white, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                }
            }

            if let error = model.errorMessage {
                Text(error).font(AppFont.regular(13)).foregroundStyle(Brand.danger)
            }

            Button {
                guard let png = signaturePNG else { return }
                Task { await model.finish(signature: png, note: note) }
            } label: {
                Text(model.plan.isAppointmentPhase ? "Complete drop-off" : "Complete trip")
            }
            .buttonStyle(PrimaryButtonStyle())

            Button("Sign again") {
                signaturePNG = nil
                drawing.clear()
            }
            .font(AppFont.medium(14))
            .foregroundStyle(Brand.slate)
            .frame(maxWidth: .infinity)
        }
    }

    private var distanceSourceText: String {
        switch model.distanceSource {
        case .gps: "Measured from your GPS route, from pickup to your drop-off location."
        case .roadEstimate: "Too little GPS data: road distance from pickup to your drop-off location (Apple Maps)."
        case .unavailable: "Could not be measured."
        }
    }

    private func summaryRow(icon: String, title: String, value: String) -> some View {
        HStack {
            Label(title, systemImage: icon)
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.slate)
            Spacer()
            Text(value).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
        }
    }

    private func accept() async {
        guard drawing.isSubstantial else {
            hint = "The signature is too short. Please ask the passenger to sign in full."
            return
        }
        guard let png = drawing.png() else {
            hint = "The signature could not be saved. Please try again."
            return
        }
        await model.measureRoute()
        signaturePNG = png
    }
}

// MARK: - Outcomes

private struct TripCompletedView: View {
    let model: TripRunModel
    var onDone: () -> Void

    @State private var rating = 5
    @State private var feedback = ""
    @State private var sent = false
    @State private var landed = false

    var body: some View {
        ScrollView {
            VStack(spacing: Spacing.l) {
                RouteIllustration(kind: .allDone, height: 150)
                    .padding(.top, Spacing.l)
                Text("Trip completed")
                    .font(AppFont.bold(26))
                    .foregroundStyle(Brand.ink)
                Text("\(model.trip.passengerName) was dropped off and the signature is saved.")
                    .font(AppFont.regular(14))
                    .foregroundStyle(Brand.muted)
                    .multilineTextAlignment(.center)
                    .appear(delay: 0.1)

                VStack(alignment: .leading, spacing: Spacing.m) {
                    Text("How did the trip go?")
                        .font(AppFont.semibold(16))
                        .foregroundStyle(Brand.ink)
                    HStack(spacing: Spacing.s) {
                        ForEach(1...5, id: \.self) { star in
                            Button {
                                withAnimation(.spring(response: 0.3, dampingFraction: 0.55)) { rating = star }
                            } label: {
                                Image(systemName: star <= rating ? "star.fill" : "star")
                                    .font(.system(size: 30))
                                    .foregroundStyle(star <= rating ? Brand.yellow : Brand.border)
                                    .scaleEffect(star == rating ? 1.15 : 1)
                                    .symbolEffect(.bounce, value: star == rating ? rating : 0)
                            }
                            .buttonStyle(.pressable)
                            .accessibilityLabel("\(star) star\(star == 1 ? "" : "s")")
                        }
                    }
                    TextField("Anything dispatch should know? (optional)", text: $feedback, axis: .vertical)
                        .lineLimit(3...6)
                        .font(AppFont.regular(14))
                        .padding(Spacing.m)
                        .background(Brand.canvas, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                }
                .card()
                .appear(delay: 0.2)
                .sensoryFeedback(.selection, trigger: rating)

                if let error = model.errorMessage {
                    Text(error).font(AppFont.regular(13)).foregroundStyle(Brand.danger)
                }

                Button {
                    Task {
                        if await model.sendFeedback(rating: rating, text: feedback) {
                            sent = true
                            onDone()
                        }
                    }
                } label: {
                    if model.isBusy { ProgressView() } else { Text("Send feedback") }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(model.isBusy)

                Button("Skip for now") { onDone() }
                    .font(AppFont.medium(15))
                    .foregroundStyle(Brand.slate)
            }
            .padding(Spacing.l)
        }
        .onAppear { landed = true }
        .sensoryFeedback(.success, trigger: landed)
    }
}

private struct NoShowView: View {
    let model: TripRunModel
    var onDone: () -> Void
    @State private var shown = false

    private var message: String {
        var text = "The trip for \(model.trip.passengerName) was cancelled and dispatch has been told."
        if model.noShowReturnCancelled {
            text += " The return trip was cancelled too."
        } else if model.plan.isAppointmentPhase {
            text += " The return trip is still scheduled."
        }
        return text
    }

    var body: some View {
        VStack(spacing: Spacing.l) {
            Spacer()
            Image(systemName: "person.fill.xmark")
                .font(.system(size: 40, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 84, height: 84)
                .background(Brand.danger, in: Circle())
                .onAppear { shown = true }
                .sensoryFeedback(.success, trigger: shown)
            Text("Marked as a no-show")
                .font(AppFont.bold(26))
                .foregroundStyle(Brand.ink)
            Text(message)
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
                .multilineTextAlignment(.center)
            Spacer()
            Button("Done", action: onDone)
                .buttonStyle(PrimaryButtonStyle())
        }
        .padding(Spacing.l)
    }
}

private struct ReturnLegReadyView: View {
    let passenger: String
    var onDone: () -> Void
    @State private var shown = false

    var body: some View {
        VStack(spacing: Spacing.l) {
            Spacer()
            Image(systemName: "arrow.uturn.backward.circle.fill")
                .font(.system(size: 84))
                .foregroundStyle(Brand.info)
                .symbolEffect(.bounce, value: shown)
                .onAppear { shown = true }
                .sensoryFeedback(.success, trigger: shown)
            Text("Drop-off complete")
                .font(AppFont.bold(26))
                .foregroundStyle(Brand.ink)
            Text("\(passenger)'s return trip is ready. Start it from the trip when the passenger is ready to go home.")
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
                .multilineTextAlignment(.center)
            Spacer()
            Button("Done", action: onDone)
                .buttonStyle(PrimaryButtonStyle())
        }
        .padding(Spacing.l)
    }
}
