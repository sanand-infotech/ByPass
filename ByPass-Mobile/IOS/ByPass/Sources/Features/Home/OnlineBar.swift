import SwiftUI

/// Top control on the map: a single, large Go Online / Go Offline action, like ride-hailing apps.
struct OnlineBar: View {
    let controller: DrivingController
    /// Go online / Go offline. Home routes it through the pull-out / pull-in sheet so the shift stays in sync.
    var onToggle: (() -> Void)?

    private var isDriving: Bool { controller.mode == .driving }

    var body: some View {
        VStack(spacing: Spacing.s) {
            HStack(spacing: Spacing.m) {
                ZStack {
                    if isDriving {
                        PulseRings(color: Brand.success, size: 10, count: 2, period: 1.8)
                    }
                    Circle()
                        .fill(isDriving ? Brand.success : Brand.muted)
                        .frame(width: 10, height: 10)
                }
                .frame(width: 22, height: 22)
                VStack(alignment: .leading, spacing: 0) {
                    Text(isDriving ? "You're online" : "You're offline")
                        .font(AppFont.semibold(16))
                        .foregroundStyle(Brand.ink)
                        .contentTransition(.opacity)
                    Text(isDriving ? "Sharing live location" : "Go online to receive trips")
                        .font(AppFont.regular(12))
                        .foregroundStyle(Brand.muted)
                }
                Spacer(minLength: Spacing.s)
                Button {
                    if let onToggle {
                        onToggle()
                    } else {
                        isDriving ? controller.goOnBreak() : controller.startDriving()
                    }
                } label: {
                    Text(isDriving ? "Go offline" : "Go online")
                        .font(AppFont.semibold(15))
                        .foregroundStyle(isDriving ? Brand.ink : Brand.onYellow)
                        .padding(.horizontal, Spacing.l)
                        .padding(.vertical, Spacing.s + 2)
                        .background(isDriving ? Brand.canvas : Brand.yellow, in: Capsule())
                }
                .buttonStyle(.pressable)
                .accessibilityIdentifier("online-toggle")
            }
            if let message = controller.message {
                Text(message)
                    .font(AppFont.medium(12))
                    .foregroundStyle(Brand.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(Spacing.m)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .shadow(color: .black.opacity(0.12), radius: 16, y: 6)
        .accessibilityElement(children: .contain)
        .animation(Motion.snappy, value: isDriving)
        .animation(Motion.snappy, value: controller.message)
        .sensoryFeedback(trigger: isDriving) { _, online in online ? .success : .impact(weight: .light) }
    }
}

/// With the online button gone (pull out / pull in drive it), location problems still need to be seen:
/// e.g. location permission off after a pull-out, or reports failing. Hidden when all is well.
struct LocationIssueBanner: View {
    let controller: DrivingController

    var body: some View {
        if let message = controller.message {
            HStack(spacing: Spacing.s) {
                Circle().fill(Brand.danger).frame(width: 8, height: 8)
                Text(message)
                    .font(AppFont.medium(12))
                    .foregroundStyle(Brand.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    controller.startDriving()
                } label: {
                    Text("Retry")
                        .font(AppFont.semibold(13))
                        .foregroundStyle(Brand.onYellow)
                        .padding(.horizontal, Spacing.m)
                        .padding(.vertical, Spacing.xs + 2)
                        .background(Brand.yellow, in: Capsule())
                }
                .buttonStyle(.pressable)
            }
            .padding(.horizontal, Spacing.m)
            .padding(.vertical, Spacing.s)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .shadow(color: .black.opacity(0.12), radius: 12, y: 4)
            .accessibilityIdentifier("location-issue")
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}
