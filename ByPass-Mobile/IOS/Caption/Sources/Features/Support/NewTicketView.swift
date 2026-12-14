import SwiftUI

/// Raise a support ticket: pick a category, then fill in the form for it.
/// Payment issues and passenger reports have their own fields; trips and passengers come from dropdowns.
struct NewTicketView: View {
    let support: SupportViewModel
    let tripLoader: @Sendable () async throws -> [Trip]
    var preselectedCategory: SupportCategory? = nil
    /// Report about this trip (from the active trip screen): it is listed and chosen in the trip picker.
    var preselectedTrip: Trip? = nil
    var onCreated: (SupportTicket) -> Void = { _ in }

    @Environment(\.dismiss) private var dismiss
    @Environment(TripsViewModel.self) private var today: TripsViewModel?
    @Environment(TripEarningsViewModel.self) private var earnings: TripEarningsViewModel?
    @Environment(SettlementViewModel.self) private var settlements: SettlementViewModel?

    @State private var category: SupportCategory?
    @State private var trips: [Trip] = []
    @State private var tripsLoaded = false

    // Form
    @State private var tripId: Int64?
    @State private var passengerKey: String?
    @State private var paymentIssue: PaymentIssue = .missingPayment
    @State private var incident: PassengerIncident = .noShow
    @State private var subject = ""
    @State private var message = ""
    @State private var expectedAmount = ""
    @State private var receivedAmount = ""
    @State private var reference = ""

    @State private var isSending = false
    @State private var errorText: String?

    var body: some View {
        NavigationStack {
            Group {
                if let category {
                    form(category)
                } else {
                    categoryPicker
                }
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(category?.title ?? "New ticket")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if category != nil && preselectedCategory == nil {
                        Button {
                            withAnimation(Motion.snappy) { category = nil; errorText = nil }
                        } label: {
                            Label("Categories", systemImage: "chevron.left")
                        }
                    } else {
                        Button("Cancel") { dismiss() }
                    }
                }
            }
            .task {
                if category == nil { category = preselectedCategory }
                await loadTrips()
                if let trip = preselectedTrip, tripId == nil {
                    tripId = trip.id
                    passengerKey = Self.passengerKey(trip)
                }
            }
            .interactiveDismissDisabled(isSending)
        }
    }

    // MARK: Category

    private var categoryPicker: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.s) {
                Text("What do you need help with?")
                    .font(AppFont.semibold(15))
                    .foregroundStyle(Brand.ink)
                    .padding(.bottom, Spacing.xs)
                ForEach(SupportCategory.allCases) { item in
                    Button {
                        withAnimation(Motion.snappy) { category = item }
                    } label: {
                        HStack(spacing: Spacing.m) {
                            Image(systemName: item.icon)
                                .font(.system(size: 17, weight: .semibold))
                                .foregroundStyle(item == .payment ? Brand.onYellow : Brand.ink)
                                .frame(width: 40, height: 40)
                                .background(item == .payment ? Brand.yellow : Brand.canvas,
                                            in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.title).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                                Text(item.subtitle).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                                    .multilineTextAlignment(.leading)
                            }
                            Spacer()
                            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(Brand.muted)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .card()
                    }
                    .buttonStyle(.pressable)
                    .accessibilityIdentifier("support-category-\(item.rawValue)")
                }
            }
            .padding(Spacing.l)
        }
    }

    // MARK: Form

    private func form(_ category: SupportCategory) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                switch category {
                case .payment: paymentFields
                case .passenger: passengerFields
                case .trip: tripPickerCard(required: false)
                default: EmptyView()
                }

                field(title: subjectTitle(category)) {
                    TextField(subjectPlaceholder(category), text: $subject)
                        .textInputAutocapitalization(.sentences)
                        .accessibilityIdentifier("ticket-subject")
                }

                field(title: category == .passenger ? "What happened" : "Message") {
                    TextField(messagePlaceholder(category), text: $message, axis: .vertical)
                        .lineLimit(4...8)
                        .accessibilityIdentifier("ticket-message")
                }

                if let errorText {
                    Label(errorText, systemImage: "exclamationmark.triangle.fill")
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.danger)
                }

                Text(followUpText(category))
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }
            .padding(Spacing.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            Button {
                Task { await send(category) }
            } label: {
                if isSending { ProgressView().tint(Brand.onYellow) } else { Text("Send ticket") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(problem(category) != nil || isSending)
            .opacity(problem(category) == nil ? 1 : 0.5)
            .accessibilityIdentifier("ticket-submit")
            .padding(.horizontal, Spacing.l)
            .padding(.vertical, Spacing.m)
            .background(.regularMaterial)
        }
    }

    @ViewBuilder
    private var paymentFields: some View {
        field(title: "Issue") {
            Picker("Issue", selection: $paymentIssue) {
                ForEach(PaymentIssue.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.menu)
            .tint(Brand.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("payment-issue")
        }
        .onChange(of: paymentIssue) { prefillPayment() }
        tripPickerCard(required: false)
        if paymentIssue.asksForAmounts {
            HStack(spacing: Spacing.m) {
                field(title: "Expected ($)") {
                    TextField("0.00", text: $expectedAmount).keyboardType(.decimalPad)
                        .accessibilityIdentifier("payment-expected")
                }
                field(title: "Received ($)") {
                    TextField("0.00", text: $receivedAmount).keyboardType(.decimalPad)
                        .accessibilityIdentifier("payment-received")
                }
            }
        }
        if paymentIssue.asksForReference {
            field(title: "Transaction ID (if you have it)") {
                TextField("e.g. ACH-20261206-48812", text: $reference)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("payment-reference-field")
            }
        }
    }

    @ViewBuilder
    private var passengerFields: some View {
        tripPickerCard(required: true)
        field(title: "Passenger") {
            Picker("Passenger", selection: $passengerKey) {
                Text("Choose a passenger").tag(String?.none)
                ForEach(passengers, id: \.key) { Text($0.name).tag(Optional($0.key)) }
            }
            .pickerStyle(.menu)
            .tint(Brand.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("passenger-picker")
        }
        .onChange(of: passengerKey) { _, key in
            // A passenger narrows the trips; keep the trip only if it was theirs.
            if let key, let id = tripId, let trip = trips.first(where: { $0.id == id }), Self.passengerKey(trip) != key {
                tripId = nil
            }
            if let key, tripId == nil, let only = tripChoices.first, tripChoices.count == 1, Self.passengerKey(only) == key {
                tripId = only.id
            }
        }
        field(title: "Incident") {
            Picker("Incident", selection: $incident) {
                ForEach(PassengerIncident.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.menu)
            .tint(Brand.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("passenger-incident")
        }
        if incident == .safety {
            Label("In an emergency, call 911 first.", systemImage: "exclamationmark.shield.fill")
                .font(AppFont.semibold(13))
                .foregroundStyle(Brand.danger)
        }
    }

    private func tripPickerCard(required: Bool) -> some View {
        field(title: required ? "Trip" : "Trip (optional)") {
            if !tripsLoaded {
                HStack(spacing: Spacing.s) { ProgressView(); Text("Loading your trips…").foregroundStyle(Brand.muted) }
            } else if tripChoices.isEmpty {
                Text("No recent trips found.").foregroundStyle(Brand.muted)
            } else {
                Picker("Trip", selection: $tripId) {
                    Text(required ? "Choose a trip" : "Not about one trip").tag(Int64?.none)
                    ForEach(tripChoices) { trip in
                        Text(Self.label(trip)).tag(Optional(trip.id))
                    }
                }
                .pickerStyle(.menu)
                .tint(Brand.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("trip-picker")
            }
        }
        .onChange(of: tripId) { _, id in
            if let id, let trip = trips.first(where: { $0.id == id }) {
                passengerKey = Self.passengerKey(trip)
            }
            prefillPayment()
        }
    }

    private func field<Content: View>(title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text(title).font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
            content()
                .font(AppFont.regular(15))
                .padding(Spacing.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).stroke(Brand.border))
        }
    }

    // MARK: Data

    private var passengers: [(key: String, name: String)] {
        var seen = Set<String>()
        return trips.compactMap { trip in
            let key = Self.passengerKey(trip)
            guard !seen.contains(key) else { return nil }
            seen.insert(key)
            return (key, trip.passengerName)
        }
        .sorted { $0.name < $1.name }
    }

    /// Trips for the picker; narrowed to the chosen passenger on a passenger report.
    private var tripChoices: [Trip] {
        guard category == .passenger, let passengerKey else { return trips }
        return trips.filter { Self.passengerKey($0) == passengerKey }
    }

    private static func passengerKey(_ trip: Trip) -> String {
        trip.passengers?.id.map { "p\($0)" } ?? "n\(trip.passengerName)"
    }

    static func label(_ trip: Trip) -> String {
        "\(tripTitle(trip)) · \(trip.passengerName)"
    }

    private func loadTrips() async {
        var all = (try? await tripLoader()) ?? []
        for trip in (today?.trips ?? []) + [preselectedTrip].compactMap({ $0 }) where !all.contains(where: { $0.id == trip.id }) {
            all.append(trip)
        }
        let day: (Trip) -> Date = { PaymentDates.parseDate($0.tripDate ?? $0.appointmentDate) ?? .distantPast }
        trips = all.sorted { day($0) > day($1) }
        tripsLoaded = true
    }

    /// Payment form: fill the amount and transaction ID the app already knows for the chosen trip.
    private func prefillPayment() {
        guard category == .payment, let id = tripId, let trip = trips.first(where: { $0.id == id }) else { return }
        let status = settlements?.settlement(for: trip, earnings: earnings)
        if expectedAmount.isEmpty, let amount = status?.amount {
            expectedAmount = String(format: "%.2f", amount)
        }
        if paymentIssue.asksForReference, reference.isEmpty, let known = status?.reference {
            reference = known
        }
    }

    // MARK: Validation & send

    private func subjectTitle(_ category: SupportCategory) -> String {
        category == .payment || category == .passenger ? "Subject (optional)" : "Subject"
    }

    private func subjectPlaceholder(_ category: SupportCategory) -> String {
        switch category {
        case .payment: paymentIssue.title
        case .passenger: "Passenger report: \(incident.title)"
        default: "A short summary"
        }
    }

    private func messagePlaceholder(_ category: SupportCategory) -> String {
        switch category {
        case .payment: "Tell the office what you expected and what happened."
        case .passenger: "Describe what happened, when and where."
        default: "Describe the problem."
        }
    }

    private func followUpText(_ category: SupportCategory) -> String {
        switch category {
        case .payment:
            "The office checks your trips and settlements and replies here. You'll see the status change in Support."
        case .passenger:
            "Your report goes to the office with the trip and passenger. They follow up with you here."
        default:
            "The office replies here. You'll see the status change in Support."
        }
    }

    private func problem(_ category: SupportCategory) -> String? {
        if message.trimmingCharacters(in: .whitespacesAndNewlines).count < 5 { return "Write a few words about the problem." }
        if !(category == .payment || category == .passenger), subject.trimmingCharacters(in: .whitespaces).isEmpty {
            return "Add a subject."
        }
        if category.requiresTrip && tripId == nil { return "Choose the trip." }
        if category == .passenger && passengerKey == nil { return "Choose the passenger." }
        for amount in [expectedAmount, receivedAmount] where !amount.isEmpty && Double(amount) == nil {
            return "Amounts must be numbers."
        }
        return nil
    }

    private func send(_ category: SupportCategory) async {
        guard problem(category) == nil else { return }
        isSending = true
        errorText = nil
        defer { isSending = false }

        let trip = tripId.flatMap { id in trips.first { $0.id == id } }
        var details: [String: String] = [:]
        if let trip { details["trip_label"] = Self.label(trip) }
        switch category {
        case .payment:
            details["issue"] = paymentIssue.rawValue
            if paymentIssue.asksForAmounts {
                if !expectedAmount.isEmpty { details["expected_amount"] = expectedAmount }
                if !receivedAmount.isEmpty { details["received_amount"] = receivedAmount }
            }
            let ref = reference.trimmingCharacters(in: .whitespaces)
            if paymentIssue.asksForReference, !ref.isEmpty { details["payment_reference"] = ref }
        case .passenger:
            details["incident"] = incident.rawValue
            if let name = passengers.first(where: { $0.key == passengerKey })?.name { details["passenger_name"] = name }
        default:
            break
        }
        let typed = subject.trimmingCharacters(in: .whitespacesAndNewlines)
        let draft = SupportTicketDraft(
            category: category,
            subject: String((typed.isEmpty ? subjectPlaceholder(category) : typed).prefix(120)),
            description: String(message.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000)),
            tripId: trip?.id,
            passengerId: category == .passenger ? trip?.passengers?.id : nil,
            details: details
        )
        do {
            let ticket = try await support.create(draft)
            dismiss()
            onCreated(ticket)
        } catch {
            errorText = (error as? LocalizedError)?.errorDescription ?? "Could not send your ticket. Check your connection and try again."
        }
    }
}
