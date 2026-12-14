import SwiftUI

/// Drawing state for a signature pad.
struct SignatureDrawing: Equatable {
    var strokes: [[CGPoint]] = []
    var current: [CGPoint] = []
    var canvasSize: CGSize = .zero

    var isEmpty: Bool { strokes.isEmpty && current.isEmpty }

    /// Number of recorded points. The Flutter app asks for more than 20 before it accepts a signature.
    var pointCount: Int { strokes.reduce(0) { $0 + $1.count } + current.count }

    var isSubstantial: Bool { pointCount > 20 }

    mutating func clear() {
        strokes = []
        current = []
    }

    /// Removes the last stroke.
    mutating func undo() {
        current = []
        if !strokes.isEmpty { strokes.removeLast() }
    }

    /// The signature as a PNG: black ink on white, the format stored for trips and drivers.
    @MainActor
    func png(scale: CGFloat = 2) -> Data? {
        guard canvasSize.width > 0, canvasSize.height > 0 else { return nil }
        let renderer = ImageRenderer(content: SignatureInk(strokes: strokes, size: canvasSize))
        renderer.scale = scale
        return renderer.uiImage?.pngData()
    }
}

/// A pad to sign on with a finger.
struct SignaturePad: View {
    @Binding var drawing: SignatureDrawing
    var placeholder = "Sign here"
    var height: CGFloat = 220

    var body: some View {
        Canvas { context, _ in
            for stroke in drawing.strokes + [drawing.current] where stroke.count > 1 {
                var path = Path()
                path.addLines(stroke)
                context.stroke(path, with: .color(Brand.ink), style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                .strokeBorder(Brand.border, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
        )
        .overlay(alignment: .bottom) {
            VStack(spacing: 6) {
                Rectangle().fill(Brand.border).frame(height: 1).padding(.horizontal, Spacing.xl)
                if drawing.isEmpty {
                    Text(placeholder)
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.muted)
                }
            }
            .padding(.bottom, Spacing.m)
            .allowsHitTesting(false)
        }
        .contentShape(Rectangle())
        .background(
            GeometryReader { proxy in
                Color.clear
                    .onAppear { drawing.canvasSize = proxy.size }
                    .onChange(of: proxy.size) { _, size in drawing.canvasSize = size }
            }
        )
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { value in
                    let point = value.location
                    guard point.x >= 0, point.y >= 0,
                          point.x <= drawing.canvasSize.width, point.y <= drawing.canvasSize.height else { return }
                    drawing.current.append(point)
                }
                .onEnded { _ in
                    if !drawing.current.isEmpty { drawing.strokes.append(drawing.current) }
                    drawing.current = []
                }
        )
        .accessibilityLabel("Signature area")
    }
}

/// Static rendering of the strokes, used to produce the PNG.
private struct SignatureInk: View {
    let strokes: [[CGPoint]]
    let size: CGSize

    var body: some View {
        Canvas { context, _ in
            for stroke in strokes where stroke.count > 1 {
                var path = Path()
                path.addLines(stroke)
                context.stroke(path, with: .color(.black), style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            }
        }
        .frame(width: size.width, height: size.height)
        .background(Color.white)
    }
}

/// Undo and Retake for a signature pad. Retake wipes the pad so the signer can start again.
struct SignatureActions: View {
    let canUndo: Bool
    let canRetake: Bool
    let onUndo: () -> Void
    let onRetake: () -> Void

    var body: some View {
        HStack(spacing: Spacing.s) {
            Button(action: onUndo) {
                Label("Undo", systemImage: "arrow.uturn.backward")
            }
            .disabled(!canUndo)
            .accessibilityIdentifier("signature-undo")
            Button(action: onRetake) {
                Label("Retake", systemImage: "arrow.counterclockwise")
            }
            .disabled(!canRetake)
            .accessibilityIdentifier("signature-retake")
        }
        .font(AppFont.semibold(14))
        .foregroundStyle(Brand.slate)
        .buttonStyle(.bordered)
        .buttonBorderShape(.capsule)
        .tint(Brand.slate)
    }
}
