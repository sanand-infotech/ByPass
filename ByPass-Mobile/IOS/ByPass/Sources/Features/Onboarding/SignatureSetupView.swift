import PhotosUI
import SwiftUI
import UIKit

/// First-login step: draw a digital signature, upload one from the gallery, or skip with a warning.
struct SignatureSetupView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss

    @State private var strokes: [[CGPoint]] = []
    @State private var current: [CGPoint] = []
    @State private var canvasSize: CGSize = .zero
    @State private var pickerItem: PhotosPickerItem?
    @State private var uploadedPNG: Data?
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var showSkipWarning = false

    private var hasDrawing: Bool { uploadedPNG != nil || !strokes.isEmpty }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        Text("Add your digital signature")
                            .font(AppFont.bold(24))
                            .foregroundStyle(Brand.ink)
                        Text("Your signature is used on trip records. Draw it below, or upload an image from your gallery.")
                            .font(AppFont.regular(14))
                            .foregroundStyle(Brand.muted)
                    }

                    if let uploadedPNG, let image = UIImage(data: uploadedPNG) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: .infinity)
                            .frame(height: 200)
                            .background(Color.white, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                    } else {
                        drawingPad
                    }

                    HStack {
                        SignatureActions(
                            canUndo: uploadedPNG == nil && !strokes.isEmpty,
                            canRetake: hasDrawing,
                            onUndo: {
                                current = []
                                if !strokes.isEmpty { strokes.removeLast() }
                            },
                            onRetake: {
                                strokes = []
                                current = []
                                uploadedPNG = nil
                                pickerItem = nil
                                errorMessage = nil
                            }
                        )
                        Spacer()
                        if uploadedPNG != nil {
                            Text("Uploaded image").font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                        }
                    }

                    PhotosPicker(selection: $pickerItem, matching: .images) {
                        Label(uploadedPNG == nil ? "Upload from gallery" : "Choose a different image", systemImage: "photo.on.rectangle")
                            .font(AppFont.semibold(15))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, Spacing.m)
                            .background(Brand.surface, in: Capsule())
                            .foregroundStyle(Brand.ink)
                    }

                    if let errorMessage {
                        Text(errorMessage)
                            .font(AppFont.medium(13))
                            .foregroundStyle(Brand.danger)
                    }

                    Button {
                        Task { await save() }
                    } label: {
                        HStack {
                            Spacer()
                            if isSaving {
                                ProgressView()
                            } else {
                                Text("Save signature").font(AppFont.semibold(16))
                            }
                            Spacer()
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!hasDrawing || isSaving)

                    Button("Skip for now") {
                        showSkipWarning = true
                    }
                    .font(AppFont.semibold(15))
                    .foregroundStyle(Brand.muted)
                    .frame(maxWidth: .infinity)
                }
                .padding(Spacing.l)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Signature")
            .navigationBarTitleDisplayMode(.inline)
            .onChange(of: pickerItem) { _, item in
                guard let item else { return }
                Task { await loadPicked(item) }
            }
            .alert("Skip the signature?", isPresented: $showSkipWarning) {
                Button("Go back", role: .cancel) {}
                Button("Skip for now") {
                    auth.skip(.signature)
                    dismiss()
                }
            } message: {
                Text("You will not be able to start an assigned trip until all mandatory information is uploaded. You can add your signature later from Account.")
            }
        }
    }

    private var drawingPad: some View {
        Canvas { context, _ in
            for stroke in strokes + [current] where stroke.count > 1 {
                var path = Path()
                path.addLines(stroke)
                context.stroke(
                    path,
                    with: .color(Brand.ink),
                    style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)
                )
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 200)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(alignment: .bottomLeading) {
            if !hasDrawing {
                Text("Sign here")
                    .font(AppFont.regular(14))
                    .foregroundStyle(Brand.muted)
                    .padding(Spacing.m)
            }
        }
        .contentShape(Rectangle())
        .background(
            GeometryReader { proxy in
                Color.clear.onAppear { canvasSize = proxy.size }
                    .onChange(of: proxy.size) { _, size in canvasSize = size }
            }
        )
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { current.append($0.location) }
                .onEnded { _ in
                    if !current.isEmpty { strokes.append(current) }
                    current = []
                }
        )
    }

    private func loadPicked(_ item: PhotosPickerItem) async {
        errorMessage = nil
        do {
            guard let data = try await item.loadTransferable(type: Data.self),
                  let image = UIImage(data: data),
                  let png = image.pngData() else {
                errorMessage = "That file could not be read. Please choose an image."
                pickerItem = nil
                return
            }
            uploadedPNG = png
            strokes = []
            current = []
        } catch {
            errorMessage = "That file could not be read. Please choose an image."
            pickerItem = nil
        }
    }

    private func save() async {
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            let png = try uploadedPNG ?? renderedDrawing()
            try await auth.saveSignature(png: png)
            dismiss()
        } catch {
            errorMessage = "Could not save your signature. Please try again."
        }
    }

    /// Renders the drawn strokes as a PNG on white, matching the Flutter app's stored signature format.
    private func renderedDrawing() throws -> Data {
        let renderer = ImageRenderer(
            content: SignatureArt(strokes: strokes, size: canvasSize)
                .frame(width: canvasSize.width, height: canvasSize.height)
        )
        renderer.scale = 3
        guard let png = renderer.uiImage?.pngData() else {
            throw SignatureError.renderFailed
        }
        return png
    }
}

private enum SignatureError: Error {
    case renderFailed
}

/// Static drawing of the strokes on white, used only to render the saved PNG.
private struct SignatureArt: View {
    let strokes: [[CGPoint]]
    let size: CGSize

    var body: some View {
        Canvas { context, _ in
            for stroke in strokes where stroke.count > 1 {
                var path = Path()
                path.addLines(stroke)
                context.stroke(
                    path,
                    with: .color(.black),
                    style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)
                )
            }
        }
        .frame(width: size.width, height: size.height)
        .background(Color.white)
    }
}
