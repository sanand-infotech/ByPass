import SwiftUI

/// "Delete account": sends a deletion request to the driver's office as a support ticket (`AccountDeletion`).
/// Driver accounts belong to the office, which deletes the account and keeps the records the law requires.
/// When a request is already open, shows its status instead of a second form.
struct DeleteAccountView: View {
    let user: DBUser
    /// Nil when support tickets are not available; then the screen offers email instead.
    let support: SupportViewModel?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var reason = ""
    @State private var understood = false
    @State private var isSending = false
    @State private var errorText: String?
    @State private var openTicket: Int64?

    private var pending: SupportTicket? { support.flatMap { AccountDeletion.pending(in: $0.tickets) } }
    private var canUseTickets: Bool { support?.isEnabled ?? false }

    var body: some View {
        NavigationStack {
            Form {
                if let pending {
                    pendingSection(pending)
                } else {
                    Section {
                        ForEach(Array(AccountDeletion.whatHappens.enumerated()), id: \.offset) { _, line in
                            Label {
                                Text(line).font(AppFont.regular(14)).foregroundStyle(Brand.ink)
                            } icon: {
                                Image(systemName: "info.circle").foregroundStyle(Brand.muted)
                            }
                        }
                    } header: {
                        Text("What happens")
                    }

                    if canUseTickets {
                        requestForm
                    } else {
                        emailFallback
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Delete account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }.disabled(isSending)
                }
            }
            .navigationDestination(item: $openTicket) { id in
                if let support { TicketDetailView(support: support, ticketId: id) }
            }
            .task { await support?.load() }
            .interactiveDismissDisabled(isSending)
        }
    }

    @ViewBuilder
    private var requestForm: some View {
        Section {
            TextField("Reason (optional)", text: $reason, axis: .vertical)
                .lineLimit(3...6)
                .onChange(of: reason) { _, text in
                    if text.count > AccountDeletion.maxReason { reason = String(text.prefix(AccountDeletion.maxReason)) }
                }
                .accessibilityIdentifier("delete-reason")
            Toggle("I understand my account and personal details will be deleted", isOn: $understood)
                .font(AppFont.regular(14))
                .accessibilityIdentifier("delete-understood")
        } footer: {
            if let errorText {
                Text(errorText).foregroundStyle(Brand.danger)
            }
        }
        Section {
            Button(role: .destructive) {
                Task { await send() }
            } label: {
                HStack {
                    Spacer()
                    if isSending { ProgressView() } else { Text("Request account deletion").font(AppFont.semibold(16)) }
                    Spacer()
                }
            }
            .disabled(!understood || isSending)
            .accessibilityIdentifier("delete-send")
        }
    }

    @ViewBuilder
    private var emailFallback: some View {
        Section {
            if let mail = AppConfig.supportMailURL(subject: AccountDeletion.subject) {
                Text("Support tickets aren't available right now. Email the office to ask for your account to be deleted.")
                    .font(AppFont.regular(14))
                Button("Email support") { openURL(mail) }
            } else {
                Text("Support tickets aren't available right now. Ask your office or dispatcher to delete your account.")
                    .font(AppFont.regular(14))
            }
        }
    }

    private func pendingSection(_ ticket: SupportTicket) -> some View {
        Section {
            VStack(alignment: .leading, spacing: Spacing.s) {
                HStack {
                    Text("Request \(ticket.reference)").font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                    Spacer()
                    StatusBadge(text: ticket.status.title, color: ticket.status.color)
                }
                Text("Sent \(ticket.createdAt.formatted(date: .abbreviated, time: .shortened)). \(ticket.status.explanation)")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.muted)
            }
            Button("Open the request") { openTicket = ticket.id }
                .accessibilityIdentifier("delete-open-request")
        } header: {
            Text("Your deletion request")
        }
    }

    private func send() async {
        guard let support, understood else { return }
        isSending = true
        errorText = nil
        defer { isSending = false }
        do {
            let ticket = try await support.create(AccountDeletion.draft(reason: reason, name: user.name, email: user.email))
            openTicket = ticket.id
        } catch {
            errorText = (error as? LocalizedError)?.errorDescription ?? "Could not send the request. Check your connection and try again."
        }
    }
}
