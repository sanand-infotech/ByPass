import SwiftUI

// Motion system: shared springs, a pressable button style, skeleton loading and the animated
// route illustration used by empty states. Everything respects Reduce Motion.

enum Motion {
    /// Default spring for layout and state changes.
    static let snappy = Animation.spring(response: 0.32, dampingFraction: 0.82)
    /// Softer spring for things that appear.
    static let gentle = Animation.spring(response: 0.5, dampingFraction: 0.85)
}

// MARK: - Pressable

/// Shrinks slightly while pressed and springs back: tells the driver the tap landed.
struct PressableStyle: ButtonStyle {
    var scale: CGFloat = 0.97

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .brightness(configuration.isPressed ? -0.02 : 0)
            .animation(.spring(response: 0.22, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

extension ButtonStyle where Self == PressableStyle {
    static var pressable: PressableStyle { PressableStyle() }
}

// MARK: - Appear

/// Fades and lifts a view in the first time it shows. `delay` staggers lists.
private struct AppearModifier: ViewModifier {
    let delay: Double
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || reduceMotion ? 0 : 12)
            .onAppear {
                guard !shown else { return }
                withAnimation(reduceMotion ? .easeOut(duration: 0.15) : Motion.gentle.delay(delay)) { shown = true }
            }
    }
}

extension View {
    func appear(delay: Double = 0) -> some View { modifier(AppearModifier(delay: delay)) }

}

// MARK: - Skeleton

/// Placeholder shaped like the next-trip card, with a soft shimmer, shown while trips load.
struct SkeletonTripCard: View {
    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            bar(width: 70, height: 10)
            HStack(spacing: Spacing.m) {
                bar(width: 90, height: 24)
                bar(width: 120, height: 14)
            }
            bar(height: 12)
            bar(width: 200, height: 12)
            RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                .fill(Brand.border)
                .frame(height: 50)
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .shimmer()
        .accessibilityElement()
        .accessibilityLabel("Loading trips")
    }

    private func bar(width: CGFloat? = nil, height: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: height / 2, style: .continuous)
            .fill(Brand.border)
            .frame(width: width, height: height)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: .leading)
    }
}

private struct Shimmer: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phase: CGFloat = -1

    func body(content: Content) -> some View {
        content
            .overlay {
                if !reduceMotion {
                    GeometryReader { proxy in
                        LinearGradient(colors: [.clear, Color.white.opacity(0.45), .clear],
                                       startPoint: .leading, endPoint: .trailing)
                            .frame(width: proxy.size.width * 0.6)
                            .offset(x: phase * proxy.size.width * 1.4)
                            .blendMode(.plusLighter)
                    }
                    .mask(content)
                    .allowsHitTesting(false)
                }
            }
            .onAppear {
                withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) { phase = 1 }
            }
    }
}

extension View {
    func shimmer() -> some View { modifier(Shimmer()) }
}

// MARK: - Pulse

/// Expanding ring behind a dot: "live" and "waiting" signals.
/// A looping scale/opacity animation, not a per-frame timeline, so SwiftUI does not rebuild the view 30 times
/// a second; the ring is only interpolated. Stops when off-screen.
struct PulseRings: View {
    var color: Color
    var size: CGFloat = 10
    var count = 2
    var period: Double = 2

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var animating = false

    var body: some View {
        ZStack {
            ForEach(0..<count, id: \.self) { index in
                Circle()
                    .stroke(color, lineWidth: 1.5)
                    .frame(width: size, height: size)
                    .scaleEffect(animating ? 2.8 : 1)
                    .opacity(animating ? 0 : 0.7)
                    .animation(
                        animating
                            ? .easeOut(duration: period).repeatForever(autoreverses: false)
                                .delay(period * Double(index) / Double(max(count, 1)))
                            : .linear(duration: 0),
                        value: animating
                    )
            }
        }
        .opacity(reduceMotion ? 0 : 1)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear { if !reduceMotion { animating = true } }
        .onDisappear { animating = false }
    }
}

// MARK: - Route illustration

/// The empty-state illustration: a driver puck travels a winding road to a pickup pin
/// that sends out "waiting" pulses. `.allDone` shows the route finished with a check.
/// Drawn in SwiftUI, so it follows the brand colours and dark mode and costs almost nothing.
struct RouteIllustration: View {
    enum Kind {
        /// Waiting for trips: the puck loops along the road.
        case waiting
        /// Every trip for the day is finished.
        case allDone
        /// Nothing to show yet (history, open trips): calmer loop, muted pin.
        case quiet
    }

    var kind: Kind = .waiting
    var height: CGFloat = 132

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var celebrated = false
    /// Paused while off-screen (a hidden tab), so the 60 fps loop never runs in the background.
    @State private var visible = false

    /// Loop length in seconds: travel, then a beat at the pin.
    private var period: Double { kind == .quiet ? 5.2 : 4.2 }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion || kind == .allDone || !visible)) { context in
            let time = context.date.timeIntervalSinceReferenceDate
            GeometryReader { proxy in
                scene(in: proxy.size, time: time)
            }
            // Render the scene as one flattened layer (Metal) instead of many composited views per frame.
            .drawingGroup()
        }
        .frame(height: height)
        .frame(maxWidth: 260)
        .accessibilityHidden(true)
        .onDisappear { visible = false }
        .onAppear {
            visible = true
            guard kind == .allDone, !celebrated else { return }
            celebrated = true
        }
    }

    // MARK: Scene

    private func scene(in size: CGSize, time: Double) -> some View {
        let road = Self.road(in: size)
        let loop = (time / period).truncatingRemainder(dividingBy: 1)
        // 0...0.75 travel (eased), 0.75...1 rest at the pin.
        let travel = kind == .allDone ? 1 : (reduceMotion ? 0.62 : Self.ease(min(loop / 0.75, 1)))
        let arrived = kind == .allDone || (!reduceMotion && loop >= 0.75)
        let puck = road.trimmedPath(from: 0, to: max(travel, 0.001)).currentPoint ?? .zero
        let end = road.trimmedPath(from: 0, to: 1).currentPoint ?? .zero
        let accent = kind == .allDone ? Brand.success : Brand.yellow
        // The pin hops once when the puck reaches it.
        let hop = arrived && kind != .allDone ? sin(min((loop - 0.75) / 0.12, 1) * .pi) * 6 : 0
        // The puck fades out at the end of the rest and back in at the start.
        let puckOpacity = kind == .allDone ? 1 : (loop > 0.93 ? (1 - loop) / 0.07 : min(loop / 0.04, 1))

        return ZStack {
            // Soft backdrop blob.
            Ellipse()
                .fill(accent.opacity(0.12))
                .frame(width: size.width * 0.82, height: size.height * 0.92)
                .position(x: size.width * 0.5, y: size.height * 0.52)

            // Little map blocks, like streets seen from above.
            ForEach(Array(Self.blocks(in: size).enumerated()), id: \.offset) { _, rect in
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .fill(Brand.surface.opacity(0.9))
                    .frame(width: rect.width, height: rect.height)
                    .position(x: rect.midX, y: rect.midY)
            }

            // Road bed and centre dashes; dashes drift to suggest motion.
            road.stroke(Brand.border, style: StrokeStyle(lineWidth: 14, lineCap: .round, lineJoin: .round))
            road.stroke(Brand.surface, style: StrokeStyle(lineWidth: 2, lineCap: .round,
                                                         dash: [5, 7], dashPhase: reduceMotion ? 0 : CGFloat(-time * 14)))

            // Travelled part of the route.
            road.trimmedPath(from: 0, to: travel)
                .stroke(accent, style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round))

            // Start dot.
            if let start = road.trimmedPath(from: 0, to: 0.001).currentPoint {
                Circle().fill(Brand.ink).frame(width: 9, height: 9)
                    .overlay(Circle().stroke(Brand.surface, lineWidth: 2))
                    .position(start)
            }

            // Destination: pulses while waiting, check when done.
            ZStack {
                if kind == .waiting && !arrived {
                    PulseRings(color: accent, size: 18, count: 2, period: 1.8)
                }
                destination(accent: accent)
            }
            .position(x: end.x, y: end.y - 14 - hop)

            // Driver puck.
            if kind != .allDone {
                ZStack {
                    Circle().fill(Brand.surface).frame(width: 20, height: 20)
                        .shadow(color: .black.opacity(0.18), radius: 4, y: 2)
                    Circle().fill(Brand.ink).frame(width: 12, height: 12)
                }
                .opacity(puckOpacity)
                .position(puck)
            }

            if kind == .allDone {
                Sparkles(center: CGPoint(x: end.x, y: end.y - 18), color: accent, play: celebrated && !reduceMotion)
            }
        }
    }

    @ViewBuilder
    private func destination(accent: Color) -> some View {
        switch kind {
        case .allDone:
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 30, weight: .semibold))
                .foregroundStyle(.white, accent)
                .background(Circle().fill(Brand.surface).padding(3))
                .symbolEffect(.bounce, value: celebrated)
        case .waiting, .quiet:
            Image(systemName: "mappin.circle.fill")
                .font(.system(size: 28, weight: .semibold))
                .foregroundStyle(Brand.onYellow, kind == .quiet ? Brand.muted.opacity(0.5) : accent)
                .background(Circle().fill(Brand.surface).padding(3))
                .shadow(color: .black.opacity(0.12), radius: 4, y: 2)
        }
    }

    // MARK: Geometry

    private static func road(in size: CGSize) -> Path {
        let w = size.width, h = size.height
        var path = Path()
        path.move(to: CGPoint(x: w * 0.12, y: h * 0.82))
        path.addCurve(to: CGPoint(x: w * 0.5, y: h * 0.56),
                      control1: CGPoint(x: w * 0.34, y: h * 0.86),
                      control2: CGPoint(x: w * 0.26, y: h * 0.56))
        path.addCurve(to: CGPoint(x: w * 0.84, y: h * 0.4),
                      control1: CGPoint(x: w * 0.74, y: h * 0.56),
                      control2: CGPoint(x: w * 0.66, y: h * 0.38))
        return path
    }

    private static func blocks(in size: CGSize) -> [CGRect] {
        let w = size.width, h = size.height
        return [
            CGRect(x: w * 0.2, y: h * 0.18, width: w * 0.2, height: h * 0.26),
            CGRect(x: w * 0.44, y: h * 0.12, width: w * 0.16, height: h * 0.2),
            CGRect(x: w * 0.6, y: h * 0.66, width: w * 0.22, height: h * 0.2),
        ]
    }

    private static func ease(_ t: Double) -> Double {
        t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2
    }
}

/// A one-off burst of dots around the finish check.
private struct Sparkles: View {
    let center: CGPoint
    let color: Color
    let play: Bool

    @State private var burst = false

    var body: some View {
        ZStack {
            ForEach(0..<8, id: \.self) { index in
                let angle = Double(index) / 8 * 2 * .pi
                Circle()
                    .fill(index.isMultiple(of: 2) ? color : Brand.yellow)
                    .frame(width: 5, height: 5)
                    .offset(x: burst ? cos(angle) * 30 : 0, y: burst ? sin(angle) * 30 : 0)
                    .opacity(burst ? 0 : 1)
            }
        }
        .position(center)
        // Hidden until it bursts, and gone after: no dot is ever left on the check.
        .opacity(play && burst ? 1 : 0)
        .onChange(of: play, initial: true) { _, play in
            guard play, !burst else { return }
            withAnimation(.easeOut(duration: 0.9).delay(0.25)) { burst = true }
        }
    }
}
