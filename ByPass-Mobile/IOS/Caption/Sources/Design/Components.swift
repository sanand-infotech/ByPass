import SwiftUI

struct PrimaryButtonStyle: ButtonStyle {
    var isDestructive = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(AppFont.semibold(16))
            .foregroundStyle(isDestructive ? Color.white : Brand.onYellow)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(
                (isDestructive ? Brand.danger : Brand.yellow)
                    .opacity(configuration.isPressed ? 0.85 : 1),
                in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
            )
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

struct CardModifier: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(Spacing.l)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                    .stroke(Brand.border, lineWidth: 1)
            )
    }
}

extension View {
    func card() -> some View { modifier(CardModifier()) }
}

struct StatusBadge: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(AppFont.semibold(12))
            .foregroundStyle(color)
            .contentTransition(.interpolate)
            .animation(Motion.snappy, value: text)
            .padding(.horizontal, Spacing.s)
            .padding(.vertical, Spacing.xs)
            .background(color.opacity(0.12), in: Capsule())
            .accessibilityLabel("Status: \(text)")
    }
}

struct SectionHeader: View {
    let title: String
    var trailing: String?

    var body: some View {
        HStack {
            Text(title).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
            Spacer()
            if let trailing {
                Text(trailing).font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct InfoRow: View {
    let icon: String
    let title: String
    let value: String

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            Image(icon)
                .resizable()
                .scaledToFit()
                .frame(width: 20, height: 20)
                .foregroundStyle(Brand.muted)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                Text(value).font(AppFont.medium(15)).foregroundStyle(Brand.ink)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

struct EmptyStateView: View {
    let title: String
    let message: String
    var actionTitle: String?
    var action: (() -> Void)?
    /// Animated route scene instead of the static picture. Error states keep the picture.
    var illustration: RouteIllustration.Kind?

    var body: some View {
        VStack(spacing: Spacing.m) {
            if let illustration {
                RouteIllustration(kind: illustration)
                    .padding(.bottom, Spacing.xs)
            } else {
                Image("not_found_location")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 96, height: 96)
                    .foregroundStyle(Brand.muted)
            }
            Text(title).font(AppFont.semibold(17)).foregroundStyle(Brand.ink)
            Text(message)
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
                .multilineTextAlignment(.center)
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(PrimaryButtonStyle())
                    .frame(maxWidth: 220)
                    .padding(.top, Spacing.s)
            }
        }
        .padding(Spacing.xl)
        .frame(maxWidth: .infinity)
        .appear()
    }
}
