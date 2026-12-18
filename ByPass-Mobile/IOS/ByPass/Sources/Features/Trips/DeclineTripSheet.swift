import SwiftUI

/// Pick a reason and decline a trip. The trip is cancelled for this driver and posted to Open trips,
/// where any driver can take it. Same flow as cancel_ride_page.dart.
struct DeclineTripSheet: View {
    let trip: Trip
    let onDecline: (String) async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var reason: DeclineReason?
    @State private var otherText = ""
    @State private var isSending = false
    @State private var errorText: String?
    @FocusState private var otherFocused: Bool

    private var finalReason: String? {
        guard let reason else { return nil }
        if reason == .other {
            let text = otherText.trimmingCharacters(in: .whitespacesAndNewlines)
            return text.count >= 3 ? "Other: \(text)" : nil
        }
        return reason.rawValue
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    VStack(alignment: .leading, spacing: Spacing.xs) {
                        Text("Why can't you take this trip?")
                            .font(AppFont.bold(20))
                            .foregroundStyle(Brand.ink)
                        Text("\(trip.passengerName)'s trip will be removed from your list and offered to other drivers. Dispatch and the passenger will be told.")
                            .font(AppFont.regular(14))
                            .foregroundStyle(Brand.muted)
                        if trip.tripStatus != .pending {
                            Label("This trip is already under way. Only decline if you cannot finish it.", systemImage: "exclamationmark.triangle.fill")
                                .font(AppFont.medium(13))
                                .foregroundStyle(Brand.warning)
                                .padding(.top, Spacing.xs)
                        }
                    }

                    VStack(spacing: 0) {
                        ForEach(DeclineReason.allCases) { option in
                            Button {
                                withAnimation(Motion.snappy) { reason = option }
                                otherFocused = option == .other
                            } label: {
                                HStack {
                                    Text(option.rawValue)
                                        .font(AppFont.medium(15))
                                        .foregroundStyle(Brand.ink)
                                    Spacer()
                                    Image(systemName: reason == option ? "checkmark.circle.fill" : "circle")
                                        .font(.system(size: 20))
                                        .contentTransition(.symbolEffect(.replace))
                                        .foregroundStyle(reason == option ? Brand.danger : Brand.border)
                                }
                                .padding(.horizontal, Spacing.l)
                                .frame(minHeight: 52)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            if option != DeclineReason.allCases.last { Divider().padding(.leading, Spacing.l) }
                        }
                    }
                    .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))

                    if reason == .other {
                        TextField("Tell dispatch what happened", text: $otherText, axis: .vertical)
                            .lineLimit(2...4)
                            .focused($otherFocused)
                            .font(AppFont.regular(15))
                            .padding(Spacing.m)
                            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).stroke(Brand.border))
                            .transition(.move(edge: .top).combined(with: .opacity))
                    }

                    if let errorText {
                        Label(errorText, systemImage: "exclamationmark.triangle.fill")
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.danger)
                    }
                }
                .padding(Spacing.l)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .safeAreaInset(edge: .bottom) {
                Button(action: send) {
                    HStack {
                        if isSending { ProgressView().tint(.white) }
                        Text(isSending ? "Declining…" : "Decline trip")
                    }
                    .font(AppFont.semibold(16))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Brand.danger, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                }
                .buttonStyle(.pressable)
                .accessibilityIdentifier("decline-confirm")
                .disabled(finalReason == nil || isSending)
                .opacity(finalReason == nil ? 0.45 : 1)
                .padding(.horizontal, Spacing.l)
                .padding(.vertical, Spacing.m)
                .background(.regularMaterial)
            }
            .navigationTitle("Decline trip")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }.disabled(isSending)
                }
            }
            .interactiveDismissDisabled(isSending)
            .sensoryFeedback(.selection, trigger: reason)
            .sensoryFeedback(.error, trigger: errorText) { _, new in new != nil }
        }
    }

    private func send() {
        guard let finalReason else { return }
        isSending = true
        errorText = nil
        Task {
            do {
                try await onDecline(finalReason)
                dismiss()
            } catch {
                #if DEBUG
                print("[decline] failed:", error)
                #endif
                errorText = "We could not decline this trip. Check your connection and try again."
            }
            isSending = false
        }
    }
}
