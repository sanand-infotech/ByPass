import SwiftUI

/// Support: open tickets first, then closed ones, and a button to raise a new ticket.
struct SupportView: View {
    let support: SupportViewModel
    /// Past trips for the trip / passenger pickers.
    let tripLoader: @Sendable () async throws -> [Trip]

    @Environment(\.openURL) private var openURL
    @State private var showNew = false
    @State private var showClosed = false
    @State private var openTicket: Int64?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                newTicketCard

                if !support.isEnabled {
                    notice("Support isn't set up for your company yet. Please call the office.")
                } else if let error = support.loadError {
                    notice(error)
                }

                if support.isLoaded && support.isEnabled {
                    section(title: "Open tickets", count: support.activeTickets.count)
                    if support.activeTickets.isEmpty {
                        Text("No open tickets. Raise one above if you need help.")
                            .font(AppFont.regular(14))
                            .foregroundStyle(Brand.muted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .card()
                    } else {
                        ForEach(support.activeTickets) { ticket in
                            ticketLink(ticket)
                        }
                    }

                    if !support.closedTickets.isEmpty {
                        Button {
                            withAnimation(Motion.snappy) { showClosed.toggle() }
                        } label: {
                            HStack {
                                Text("Closed tickets").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                                Text("\(support.closedTickets.count)").font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
                                Spacer()
                                Image(systemName: "chevron.down")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundStyle(Brand.muted)
                                    .rotationEffect(.degrees(showClosed ? 180 : 0))
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("support-closed-toggle")
                        if showClosed {
                            ForEach(support.closedTickets) { ticket in
                                ticketLink(ticket).opacity(0.8)
                            }
                        }
                    }
                } else if !support.isLoaded {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, Spacing.xl)
                }

                Button {
                    if let url = AppConfig.helpURL { openURL(url) }
                } label: {
                    Label("Help website", systemImage: "safari")
                        .font(AppFont.medium(14))
                        .foregroundStyle(Brand.info)
                }
                .padding(.top, Spacing.s)
            }
            .padding(Spacing.l)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Support")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await support.load() }
        .task { await support.load() }
        .sheet(isPresented: $showNew) {
            NewTicketView(support: support, tripLoader: tripLoader) { ticket in
                openTicket = ticket.id
            }
        }
        .navigationDestination(item: $openTicket) { id in
            TicketDetailView(support: support, ticketId: id)
        }
    }

    private var newTicketCard: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack(spacing: Spacing.m) {
                Image(systemName: "lifepreserver.fill")
                    .font(.system(size: 20))
                    .foregroundStyle(Brand.onYellow)
                    .frame(width: 40, height: 40)
                    .background(Brand.yellow, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Need help?").font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                    Text("Payments, passengers, trips, your vehicle or the app. The office replies here.")
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Button("Raise a ticket") { showNew = true }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(!support.isEnabled)
                .accessibilityIdentifier("support-new-ticket")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func ticketLink(_ ticket: SupportTicket) -> some View {
        Button {
            openTicket = ticket.id
        } label: {
            TicketRow(ticket: ticket)
        }
        .buttonStyle(.pressable)
        .accessibilityIdentifier("ticket-\(ticket.id)")
    }

    private func section(title: String, count: Int) -> some View {
        HStack {
            Text(title).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            Text("\(count)").font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
            Spacer()
        }
        .padding(.top, Spacing.xs)
    }

    private func notice(_ text: String) -> some View {
        Label(text, systemImage: "info.circle.fill")
            .font(AppFont.regular(14))
            .foregroundStyle(Brand.slate)
            .frame(maxWidth: .infinity, alignment: .leading)
            .card()
    }
}

/// One ticket in the list.
struct TicketRow: View {
    let ticket: SupportTicket

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            Image(systemName: ticket.category.icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Brand.ink)
                .frame(width: 36, height: 36)
                .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline) {
                    Text(ticket.subject)
                        .font(AppFont.semibold(15))
                        .foregroundStyle(Brand.ink)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Spacer(minLength: Spacing.s)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(Brand.muted)
                }
                Text("\(ticket.reference) · \(ticket.category.title) · \(ticket.lastMessageAt.formatted(.relative(presentation: .named)))")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
                StatusBadge(text: ticket.status.title, color: ticket.status.color)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

// MARK: - Ticket detail

struct TicketDetailView: View {
    let support: SupportViewModel
    let ticketId: Int64

    @State private var reply = ""
    @State private var isSending = false
    @State private var errorText: String?
    @State private var confirmClose = false
    @FocusState private var replyFocused: Bool

    private var ticket: SupportTicket? { support.ticket(ticketId) }
    private var thread: [SupportMessage] { support.messages[ticketId] ?? [] }

    var body: some View {
        Group {
            if let ticket {
                content(ticket)
            } else {
                EmptyStateView(title: "Ticket not found", message: "Pull to refresh the list and try again.")
            }
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle(ticket?.reference ?? "Ticket")
        .navigationBarTitleDisplayMode(.inline)
        .task { await support.loadMessages(for: ticketId) }
        .alert("Close this ticket?", isPresented: $confirmClose) {
            Button("Keep open", role: .cancel) {}
            Button("Close ticket", role: .destructive) { Task { await act { try await support.close(ticketId) } } }
        } message: {
            Text("Close it when your problem is solved. You can raise a new ticket any time.")
        }
    }

    private func content(_ ticket: SupportTicket) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                header(ticket)
                if !ticket.details.isEmpty || ticket.tripId != nil {
                    detailsCard(ticket)
                }
                conversation(ticket)
                if let errorText {
                    Label(errorText, systemImage: "exclamationmark.triangle.fill")
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.danger)
                }
            }
            .padding(Spacing.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            if ticket.status.isActive { composer(ticket) }
        }
    }

    private func header(_ ticket: SupportTicket) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            HStack {
                Label(ticket.category.title, systemImage: ticket.category.icon)
                    .font(AppFont.medium(13))
                    .foregroundStyle(Brand.muted)
                Spacer()
                StatusBadge(text: ticket.status.title, color: ticket.status.color)
                    .accessibilityIdentifier("ticket-status")
            }
            Text(ticket.subject).font(AppFont.bold(20)).foregroundStyle(Brand.ink)
            Text("Raised \(ticket.createdAt.formatted(date: .abbreviated, time: .shortened))")
                .font(AppFont.regular(12))
                .foregroundStyle(Brand.muted)
            statusTracker(ticket.status)
                .padding(.top, Spacing.xs)
            Text(ticket.status.explanation)
                .font(AppFont.regular(13))
                .foregroundStyle(Brand.slate)
            if let note = ticket.resolutionNote, !note.isEmpty {
                Text("Office note: \(note)").font(AppFont.regular(13)).foregroundStyle(Brand.slate)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    /// Sent → Office replied → Closed, with the current step highlighted.
    private func statusTracker(_ status: TicketStatus) -> some View {
        let steps: [(String, Bool)] = [
            ("Sent", true),
            ("Office replied", status == .answered || status == .replied || status == .closed),
            ("Closed", status == .closed),
        ]
        return HStack(spacing: Spacing.xs) {
            ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                HStack(spacing: 4) {
                    Image(systemName: step.1 ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 13))
                        .foregroundStyle(step.1 ? Brand.success : Brand.muted)
                    Text(step.0)
                        .font(AppFont.medium(12))
                        .foregroundStyle(step.1 ? Brand.ink : Brand.muted)
                        .lineLimit(1)
                }
                if index < steps.count - 1 {
                    Rectangle().fill(steps[index + 1].1 ? Brand.success : Brand.border).frame(height: 2)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func detailsCard(_ ticket: SupportTicket) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text("DETAILS").font(AppFont.semibold(11)).tracking(0.8).foregroundStyle(Brand.muted)
            ForEach(TicketDetailsFormat.rows(for: ticket), id: \.0) { row in
                HStack(alignment: .firstTextBaseline) {
                    Text(row.0).font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                    Spacer(minLength: Spacing.m)
                    Text(row.1).font(AppFont.medium(14)).foregroundStyle(Brand.ink).multilineTextAlignment(.trailing)
                        .textSelection(.enabled)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func conversation(_ ticket: SupportTicket) -> some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            Text("CONVERSATION").font(AppFont.semibold(11)).tracking(0.8).foregroundStyle(Brand.muted)
            bubble(body: ticket.description, date: ticket.createdAt, fromOffice: false)
            ForEach(thread) { message in
                bubble(body: message.body, date: message.createdAt, fromOffice: message.fromOffice)
            }
            if thread.isEmpty && ticket.status == .open {
                Text("No reply yet. You'll see the office's answer here.")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.muted)
            }
            if ticket.status == .closed {
                Label(ticket.closedBy == "office" ? "Closed by the office" : "You closed this ticket",
                      systemImage: "lock.fill")
                    .font(AppFont.medium(13))
                    .foregroundStyle(Brand.muted)
            }
        }
    }

    private func bubble(body: String, date: Date, fromOffice: Bool) -> some View {
        VStack(alignment: fromOffice ? .leading : .trailing, spacing: 4) {
            Text(fromOffice ? "Office" : "You")
                .font(AppFont.semibold(12))
                .foregroundStyle(Brand.muted)
            Text(body)
                .font(AppFont.regular(15))
                .foregroundStyle(fromOffice ? Brand.ink : Brand.onYellow)
                .padding(Spacing.m)
                .background(fromOffice ? Brand.surface : Brand.yellow,
                            in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(fromOffice ? Brand.border : .clear))
                .textSelection(.enabled)
            Text(date.formatted(date: .abbreviated, time: .shortened))
                .font(AppFont.regular(11))
                .foregroundStyle(Brand.muted)
        }
        .frame(maxWidth: .infinity, alignment: fromOffice ? .leading : .trailing)
        .padding(fromOffice ? .trailing : .leading, 40)
    }

    private func composer(_ ticket: SupportTicket) -> some View {
        VStack(spacing: Spacing.s) {
            HStack(alignment: .bottom, spacing: Spacing.s) {
                TextField("Write a reply", text: $reply, axis: .vertical)
                    .lineLimit(1...4)
                    .focused($replyFocused)
                    .padding(.horizontal, Spacing.m)
                    .padding(.vertical, 10)
                    .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .accessibilityIdentifier("ticket-reply-field")
                Button {
                    Task { await act { try await support.reply(to: ticketId, body: reply); reply = "" } }
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(Brand.onYellow)
                        .frame(width: 40, height: 40)
                        .background(Brand.yellow, in: Circle())
                        .opacity(canSend ? 1 : 0.4)
                }
                .disabled(!canSend)
                .accessibilityLabel("Send reply")
                .accessibilityIdentifier("ticket-send")
            }
            HStack(spacing: Spacing.s) {
                if ticket.status == .answered {
                    actionButton("Mark as replied", icon: "checkmark.bubble", id: "ticket-mark-replied") {
                        Task { await act { try await support.markReplied(ticketId) } }
                    }
                }
                actionButton("Close ticket", icon: "xmark.circle", id: "ticket-close") { confirmClose = true }
            }
        }
        .padding(.horizontal, Spacing.l)
        .padding(.vertical, Spacing.m)
        .background(.regularMaterial)
    }

    private var canSend: Bool {
        !reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isSending
    }

    private func actionButton(_ title: String, icon: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(AppFont.semibold(13))
                .foregroundStyle(Brand.ink)
                .frame(maxWidth: .infinity, minHeight: 36)
                .background(Brand.surface, in: Capsule())
                .overlay(Capsule().stroke(Brand.border))
        }
        .buttonStyle(.pressable)
        .disabled(isSending)
        .accessibilityIdentifier(id)
    }

    private func act(_ work: () async throws -> Void) async {
        isSending = true
        errorText = nil
        defer { isSending = false }
        do {
            try await work()
            replyFocused = false
        } catch {
            errorText = (error as? LocalizedError)?.errorDescription ?? "Could not update the ticket. Check your connection and try again."
        }
    }
}

/// Labels for the category form fields stored in `details`.
enum TicketDetailsFormat {
    static func rows(for ticket: SupportTicket) -> [(String, String)] {
        var rows: [(String, String)] = []
        let d = ticket.details
        if AccountDeletion.isDeletionRequest(ticket) { rows.append(("Request", AccountDeletion.subject)) }
        if let issue = d["issue"].flatMap(PaymentIssue.init(rawValue:)) { rows.append(("Issue", issue.title)) }
        if let incident = d["incident"].flatMap(PassengerIncident.init(rawValue:)) { rows.append(("Incident", incident.title)) }
        if let trip = d["trip_label"] { rows.append(("Trip", trip)) } else if let id = ticket.tripId { rows.append(("Trip", "#\(id)")) }
        if let name = d["passenger_name"] { rows.append(("Passenger", name)) }
        if let amount = d["expected_amount"] { rows.append(("Expected", "$\(amount)")) }
        if let amount = d["received_amount"] { rows.append(("Received", "$\(amount)")) }
        if let reference = d["payment_reference"] { rows.append(("Transaction ID", reference)) }
        if let period = d["period"] { rows.append(("Period", period)) }
        return rows
    }
}
