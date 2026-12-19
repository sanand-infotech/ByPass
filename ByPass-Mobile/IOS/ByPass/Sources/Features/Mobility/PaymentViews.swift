import SwiftUI

private func paymentStatusColor(_ status: String) -> Color {
    switch status {
    case "collected": Brand.success
    case "due": Brand.warning
    case "disputed": Brand.danger
    default: Brand.muted
    }
}

/// The pilot collects the fare: cash, or UPI from the QR. The QR is a SAMPLE until pilots add their UPI ID (it can't
/// receive money), so the pilot always confirms by hand. Marking it paid tells the passenger at once.
struct CollectView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss
    let paymentId: Int64

    @State private var payment: Payment?
    @State private var method: String?
    @State private var qr: UpiQr?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        MobilityScroll {
            if let p = payment {
                Text(RideRules.money(p.amountPaise)).font(AppFont.bold(48)).foregroundStyle(Brand.ink)
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("collect-amount")
                Text("\(firstName(p.payerName, "Passenger")) · \(PaymentRules.kindLabel(p.kind)) · \(p.receiptNo)")
                    .font(AppFont.medium(14)).foregroundStyle(Brand.slate)
                    .frame(maxWidth: .infinity)
                if p.isDue { collectForm(p) } else { done(p) }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
            ErrorText(error)
        }
        .navigationTitle("Collect payment")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            do {
                let p = try await auth.requireMobilityAPI().payment(paymentId)
                payment = p
                method = p.method
            } catch {
                self.error = auth.describe(error)
            }
        }
        .task(id: "\(method ?? "")-\(payment?.isDue == true)") {
            guard method == "upi_qr", payment?.isDue == true, qr == nil else { return }
            do { qr = try await auth.requireMobilityAPI().upiQr(paymentId) } catch { self.error = auth.describe(error) }
        }
    }

    @ViewBuilder private func done(_ p: Payment) -> some View {
        VStack(spacing: Spacing.s) {
            Image(systemName: "checkmark.circle.fill").font(.system(size: 48)).foregroundStyle(Brand.success)
            Text("\(PaymentRules.statusLabel(p.status)) · \(PaymentRules.methodLabel(p.method))")
                .font(AppFont.semibold(18)).foregroundStyle(Brand.ink)
                .accessibilityIdentifier("collect-done")
            Text(RideRules.fullLabel(p.collectedAt)).font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            if let net = p.netPaise {
                Text("You keep \(RideRules.money(net)) after ByPass's commission.").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            }
        }
        .frame(maxWidth: .infinity)
        .card()
        Button("Done") { dismiss() }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("collect-close")
    }

    @ViewBuilder private func collectForm(_ p: Payment) -> some View {
        FieldTitle("How is the passenger paying?")
        ChoiceRow(title: "Cash", subtitle: "Take \(RideRules.money(p.amountPaise)) in cash", systemImage: "indianrupeesign", selected: method == "cash") { method = "cash" }
            .padding(Spacing.s).background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
            .accessibilityIdentifier("collect-cash")
        ChoiceRow(title: "UPI", subtitle: "The passenger scans your QR", systemImage: "qrcode", selected: method == "upi_qr") { method = "upi_qr" }
            .padding(Spacing.s).background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control))
            .accessibilityIdentifier("collect-upi")
        if method == "upi_qr" {
            VStack(spacing: Spacing.s) {
                if let q = qr {
                    if q.sample {
                        Text("SAMPLE QR · NOT A REAL ACCOUNT")
                            .font(AppFont.bold(13)).foregroundStyle(Brand.danger)
                            .padding(.horizontal, Spacing.s).padding(.vertical, 4)
                            .background(Brand.danger.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
                            .accessibilityIdentifier("collect-sample")
                    }
                    if let image = QrCode.image(q.uri) {
                        Image(uiImage: image)
                            .interpolation(.none)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 240, height: 240)
                            .padding(Spacing.s)
                            .background(Color.white, in: RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Brand.border))
                            .accessibilityLabel("UPI QR code for \(RideRules.money(q.amountPaise))")
                            .accessibilityIdentifier("collect-qr")
                    }
                    Text("\(q.payeeName) · \(q.upiId)").font(AppFont.medium(14)).foregroundStyle(Brand.slate)
                    if q.sample {
                        Text("UPI payments aren't live yet: this QR can't receive money. Take cash, or your own UPI, and mark it paid below.")
                            .font(AppFont.regular(13)).foregroundStyle(Brand.muted).multilineTextAlignment(.center)
                    }
                } else {
                    ProgressView()
                }
            }
            .frame(maxWidth: .infinity)
            .card()
        }
        BusyButton(title: "I've received \(RideRules.money(p.amountPaise))", busy: busy, enabled: method != nil) { collect(p) }
            .accessibilityIdentifier("collect-confirm")
        Text("Only tap this once the money is with you. The passenger sees it as paid.")
            .font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            .frame(maxWidth: .infinity)
            .multilineTextAlignment(.center)
    }

    private func collect(_ p: Payment) {
        guard let method else { return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do { payment = try await auth.requireMobilityAPI().collect(p.id, method: method) } catch { self.error = auth.describe(error) }
        }
    }
}

struct PaymentRow: View {
    let p: Payment
    let asPilot: Bool

    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(RideRules.money(p.amountPaise)) · \(PaymentRules.kindLabel(p.kind))").font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                // The pilot collects the full fare; once it's in, show what they keep.
                if asPilot && p.status == "collected", let net = p.netPaise {
                    Text("You keep \(RideRules.money(net))").font(AppFont.medium(13)).foregroundStyle(Brand.success)
                }
                let route = [p.from, p.to].compactMap { $0 }.joined(separator: " → ")
                Text(route.isEmpty ? p.receiptNo : route).font(AppFont.regular(13)).foregroundStyle(Brand.muted).lineLimit(1)
                Text(RideRules.fullLabel(p.collectedAt ?? p.createdAt)).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
            }
            Spacer()
            StatusBadge(text: asPilot ? PaymentRules.pilotStatusLabel(p.status) : PaymentRules.statusLabel(p.status), color: paymentStatusColor(p.status))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .accessibilityIdentifier("payment-\(p.id)")
    }
}

/// Payment history: what a passenger paid, or what a pilot collected. Opens a receipt.
struct PaymentsView: View {
    @Environment(AuthService.self) private var auth
    let asPilot: Bool
    let onOpen: (Payment) -> Void

    @State private var items: [Payment]?
    @State private var next: Int64?
    @State private var loadingMore = false
    @State private var error: String?

    var body: some View {
        MobilityScroll(spacing: Spacing.s) {
            ErrorText(error)
            if let list = items {
                if list.isEmpty {
                    Text(asPilot ? "Fares you collect appear here." : "Your trip payments and receipts appear here.")
                        .font(AppFont.regular(15)).foregroundStyle(Brand.muted).padding(.top, Spacing.l)
                }
                ForEach(list) { p in
                    Button { onOpen(p) } label: { PaymentRow(p: p, asPilot: asPilot) }.buttonStyle(.plain)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
            if let before = next {
                Button(loadingMore ? "Loading…" : "Show older") { loadMore(before) }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(loadingMore)
                    .accessibilityIdentifier("payments-more")
            }
        }
        .navigationTitle(asPilot ? "Collected" : "Payments")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            let page = try await auth.requireMobilityAPI().payments(asPilot: asPilot)
            items = page.items
            next = page.next
            error = nil
        } catch {
            self.error = auth.describe(error)
        }
    }

    private func loadMore(_ before: Int64) {
        loadingMore = true
        Task {
            defer { loadingMore = false }
            do {
                let page = try await auth.requireMobilityAPI().payments(asPilot: asPilot, before: before)
                items = (items ?? []) + page.items
                next = page.next
            } catch {
                self.error = auth.describe(error)
            }
        }
    }
}

/// One receipt. A pilot can collect from here if it's still due.
struct ReceiptView: View {
    @Environment(AuthService.self) private var auth
    let paymentId: Int64
    let initial: Payment?
    let onCollect: (Int64) -> Void

    @State private var payment: Payment?
    @State private var error: String?

    var body: some View {
        MobilityScroll {
            if let p = payment ?? initial {
                DetailCard {
                    HStack {
                        Text(RideRules.money(p.amountPaise)).font(AppFont.bold(32)).foregroundStyle(Brand.ink)
                            .accessibilityIdentifier("receipt-amount")
                        Spacer()
                        StatusBadge(text: p.role == "pilot" ? PaymentRules.pilotStatusLabel(p.status) : PaymentRules.statusLabel(p.status),
                                    color: paymentStatusColor(p.status))
                            .accessibilityIdentifier("receipt-status")
                    }
                    DetailLine("Receipt", p.receiptNo)
                    DetailLine("Trip", "\(PaymentRules.kindLabel(p.kind))\n\([p.from, p.to].compactMap { $0 }.joined(separator: " → "))")
                    DetailLine("Date", RideRules.fullLabel(p.tripAt ?? p.createdAt))
                    DetailLine(p.isDue ? "Pay by" : "Paid by", PaymentRules.methodLabel(p.method) + (p.collectedAt.map { " · \(RideRules.fullLabel($0))" } ?? ""))
                    if p.role == "pilot" {
                        if let payer = p.payerName { DetailLine("Passenger", payer) }
                        // Refunded or waived: the pilot keeps nothing from it, so no split to show.
                        if p.status == "due" || p.status == "collected" {
                            if let c = p.commissionPaise { DetailLine("ByPass commission", RideRules.money(c)) }
                            if let n = p.netPaise { DetailLine(p.isDue ? "You'll keep" : "You keep", RideRules.money(n)) }
                        }
                    } else {
                        if let pilot = p.pilotName { DetailLine("Pilot", pilot) }
                        if let v = p.vehicleDescription { DetailLine("Vehicle", [v, p.vehicleRegistration].compactMap { $0 }.joined(separator: "\n")) }
                    }
                    if let note = p.note { DetailLine(p.status == "refunded" ? "Refund" : "Note", note) }
                }
                if p.role == "pilot" && p.isDue {
                    Button("Collect \(RideRules.money(p.amountPaise))") { onCollect(p.id) }
                        .buttonStyle(PrimaryButtonStyle())
                        .accessibilityIdentifier("receipt-collect")
                }
                if p.role == "payer" && p.isDue {
                    Text("Pay the pilot in cash or by UPI. They mark it paid in their app.").font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
            ErrorText(error)
        }
        .navigationTitle("Receipt")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            do { payment = try await auth.requireMobilityAPI().payment(paymentId) } catch { if initial == nil { self.error = auth.describe(error) } }
            // Still due: the pilot may mark it paid while this is open.
            while (payment ?? initial)?.isDue == true && !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                if let p = try? await auth.requireMobilityAPI().payment(paymentId) { payment = p }
            }
        }
        .onChange(of: PushCenter.shared.mobilityEvent) { _, tick in
            guard tick?.event.type == "payment" else { return }
            Task { if let p = try? await auth.requireMobilityAPI().payment(paymentId) { payment = p } }
        }
    }
}

/// The pilot's earnings: today, this week, this month; fares still to collect; all collected fares.
struct PilotEarningsView: View {
    @Environment(AuthService.self) private var auth
    let onCollect: (Int64) -> Void
    let onHistory: () -> Void

    @State private var earnings: Earnings?
    @State private var due: [Payment] = []
    @State private var tab = 0
    @State private var error: String?

    var body: some View {
        MobilityScroll {
            ErrorText(error)
            if let e = earnings {
                Picker("Period", selection: $tab) {
                    Text("Today").tag(0)
                    Text("This week").tag(1)
                    Text("This month").tag(2)
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("earnings-tabs")
                let t = tab == 0 ? e.today : tab == 1 ? e.week : e.month
                DetailCard {
                    Text("You earned").font(AppFont.medium(14)).foregroundStyle(Brand.muted)
                    Text(RideRules.money(t.netPaise)).font(AppFont.bold(40)).foregroundStyle(Brand.ink)
                        .accessibilityIdentifier("earnings-net")
                    DetailLine("Trips paid", "\(t.trips)")
                    DetailLine("Fares", RideRules.money(t.grossPaise))
                    DetailLine("ByPass commission", "− \(RideRules.money(t.commissionPaise))")
                    DetailLine("Cash · UPI", "\(RideRules.money(t.cashPaise)) · \(RideRules.money(t.upiPaise))")
                    if t.refundedPaise > 0 { DetailLine("Refunded", RideRules.money(t.refundedPaise)) }
                }
                if !due.isEmpty {
                    FieldTitle("Still to collect")
                    ForEach(due) { p in
                        Button { onCollect(p.id) } label: { PaymentRow(p: p, asPilot: true) }.buttonStyle(.plain)
                    }
                }
                Button("All collected fares", action: onHistory).buttonStyle(SecondaryButtonStyle()).accessibilityIdentifier("earnings-history")
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .navigationTitle("Earnings")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do {
            let api = try auth.requireMobilityAPI()
            earnings = try await api.earnings()
            due = try await api.payments(asPilot: true).items.filter(\.isDue)
            error = nil
        } catch {
            self.error = auth.describe(error)
        }
    }
}
