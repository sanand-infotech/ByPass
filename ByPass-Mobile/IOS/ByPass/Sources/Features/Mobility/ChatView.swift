import SwiftUI

/// The trip chat between the pilot and the passenger or sender. Fetches new messages every 3 seconds, and at once when
/// a chat push arrives. Quick replies send in one tap; "Share location" sends where this phone is now.
struct ChatView: View {
    @Environment(AuthService.self) private var auth
    let target: ChatTarget
    let fallbackTitle: String

    @State private var title: String?
    @State private var messages: [ChatMessage] = []
    @State private var open = true
    @State private var loaded = false
    @State private var missing = false
    @State private var draft = ""
    @State private var sending: String?
    @State private var error: String?

    var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: Spacing.s) {
                        ForEach(messages) { m in bubble(m).id(m.id) }
                    }
                    .padding(.horizontal, Spacing.l)
                    .padding(.vertical, Spacing.m)
                }
                .overlay {
                    if !loaded && error == nil {
                        ProgressView()
                    } else if missing {
                        placeholder("The chat opens once a pilot accepts.")
                    } else if loaded && messages.isEmpty {
                        placeholder("No messages yet. Say where you are, or tap a quick reply.")
                    }
                }
                .onChange(of: messages.count) { _, _ in
                    if let last = messages.last { withAnimation { proxy.scrollTo(last.id, anchor: .bottom) } }
                }
                .accessibilityIdentifier("chat-messages")
            }
            composer
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle(title ?? fallbackTitle)
        .navigationBarTitleDisplayMode(.inline)
        .task(id: target) {
            while !Task.isCancelled {
                await refresh()
                try? await Task.sleep(for: .seconds(3))
            }
        }
        .onChange(of: PushCenter.shared.mobilityEvent) { _, tick in
            guard let e = tick?.event, e.type == "message" else { return }
            if target.quick ? e.requestId == target.id : e.rideId == target.id { Task { await refresh() } }
        }
    }

    private func placeholder(_ text: String) -> some View {
        Text(text).font(AppFont.regular(15)).foregroundStyle(Brand.muted).multilineTextAlignment(.center).padding(Spacing.xl)
    }

    @ViewBuilder private var composer: some View {
        VStack(spacing: Spacing.s) {
            ErrorText(error).padding(.horizontal, Spacing.l).accessibilityIdentifier("chat-error")
            if !open {
                Text("This chat has closed. Chats close 24 hours after the trip.")
                    .font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                    .padding(.horizontal, Spacing.l).padding(.vertical, Spacing.s)
                    .accessibilityIdentifier("chat-closed")
            } else if !missing {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Spacing.s) {
                        chip("Share location", systemImage: "location.fill", key: "location") { shareLocation() }
                            .accessibilityIdentifier("chat-share-location")
                        ForEach(Array(ChatRules.quickReplies.enumerated()), id: \.offset) { i, reply in
                            chip(reply, systemImage: nil, key: reply) {
                                send(reply) { try await $0.sendQuickReply(target, reply) }
                            }
                            .accessibilityIdentifier("chat-quick-\(i)")
                        }
                    }
                    .padding(.horizontal, Spacing.l)
                }
                HStack(spacing: Spacing.s) {
                    TextField("Message", text: $draft, axis: .vertical)
                        .lineLimit(1...4)
                        .font(AppFont.regular(16))
                        .padding(.horizontal, Spacing.m)
                        .padding(.vertical, Spacing.s)
                        .background(Brand.canvas, in: RoundedRectangle(cornerRadius: Radius.control))
                        .overlay(RoundedRectangle(cornerRadius: Radius.control).stroke(Brand.border))
                        .submitLabel(.send)
                        .onSubmit(sendDraft)
                        .onChange(of: draft) { _, v in if v.count > ChatRules.maxLength { draft = String(v.prefix(ChatRules.maxLength)) } }
                        .accessibilityIdentifier("chat-input")
                    Button(action: sendDraft) {
                        Group {
                            if sending == "text" { ProgressView().tint(Brand.onYellow) }
                            else { Image(systemName: "paperplane.fill").foregroundStyle(Brand.onYellow) }
                        }
                        .frame(width: 44, height: 44)
                        .background(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? Brand.border : Brand.yellow, in: Circle())
                    }
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || sending != nil)
                    .accessibilityLabel("Send")
                    .accessibilityIdentifier("chat-send")
                }
                .padding(.horizontal, Spacing.l)
            }
        }
        .padding(.vertical, Spacing.s)
        .background(Brand.surface.ignoresSafeArea(edges: .bottom))
    }

    private func chip(_ text: String, systemImage: String?, key: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: Spacing.xs) {
                if sending == key { ProgressView().controlSize(.small) }
                else if let systemImage { Image(systemName: systemImage) }
                Text(text)
            }
            .font(AppFont.medium(14))
            .foregroundStyle(Brand.ink)
            .padding(.horizontal, Spacing.m)
            .padding(.vertical, Spacing.s)
            .background(Brand.canvas, in: Capsule())
            .overlay(Capsule().stroke(Brand.border))
        }
        .buttonStyle(.plain)
        .disabled(sending != nil)
    }

    private func bubble(_ m: ChatMessage) -> some View {
        let ink = m.mine ? Brand.onYellow : Brand.ink
        return HStack {
            if m.mine { Spacer(minLength: 48) }
            VStack(alignment: .leading, spacing: 2) {
                if !m.mine { Text(m.senderName).font(AppFont.semibold(12)).foregroundStyle(Brand.info) }
                if m.kind == "location" {
                    Label(m.lat != nil ? "Shared location · tap to open" : "Shared location", systemImage: "mappin.circle.fill")
                        .font(AppFont.medium(15)).foregroundStyle(ink)
                } else {
                    Text(m.body ?? "").font(AppFont.regular(15)).foregroundStyle(ink)
                }
                if let at = m.createdAt {
                    Text(RideRules.timeLabel(at)).font(AppFont.regular(11)).foregroundStyle(ink.opacity(0.7))
                        .frame(maxWidth: .infinity, alignment: .trailing)
                }
            }
            .padding(.horizontal, Spacing.m)
            .padding(.vertical, Spacing.s)
            .background(m.mine ? Brand.yellow : Brand.surface,
                        in: UnevenRoundedRectangle(topLeadingRadius: 18, bottomLeadingRadius: m.mine ? 18 : 4,
                                                   bottomTrailingRadius: m.mine ? 4 : 18, topTrailingRadius: 18))
            .fixedSize(horizontal: false, vertical: true)
            .onTapGesture {
                if m.kind == "location", let lat = m.lat, let lng = m.lng { openDirections(lat: lat, lng: lng) }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("chat-bubble-\(m.id)")
            if !m.mine { Spacer(minLength: 48) }
        }
    }

    private func refresh() async {
        do {
            let chat = try await auth.requireMobilityAPI().chat(target, after: messages.last?.id ?? 0)
            if let chat {
                missing = false
                title = chat.title
                open = chat.open
                messages = ChatRules.merge(messages, chat.messages)
            } else {
                missing = true
            }
            loaded = true
        } catch {
            if !loaded { self.error = auth.describe(error) }
        }
    }

    private func sendDraft() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        send("text") { api in
            try await api.sendChat(target, text: text)
            draft = ""
        }
    }

    private func shareLocation() {
        send("location") { api in
            guard let fix = await MobilityPinger.shared.currentLocation() else {
                throw PortalAPIError(status: 0, code: "no_location",
                                     message: MobilityPinger.shared.hasPermission
                                        ? "Couldn't find your location. Try again outside or near a window."
                                        : "Allow location to share where you are.")
            }
            try await api.sendLocation(target, lat: fix.coordinate.latitude, lng: fix.coordinate.longitude)
        }
    }

    private func send(_ key: String, _ call: @escaping (MobilityAPI) async throws -> Void) {
        guard sending == nil else { return }
        sending = key
        error = nil
        Task {
            defer { sending = nil }
            do {
                try await call(try auth.requireMobilityAPI())
                await refresh()
            } catch {
                self.error = auth.describe(error)
                if (error as? PortalAPIError)?.code == "chat_closed" { open = false }
            }
        }
    }
}
