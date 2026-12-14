import PhotosUI
import SwiftUI
import UIKit

/// Photo capture for one document: take a photo, upload from the gallery, or skip.
/// Pass `skipRequirement` for mandatory documents; leave it nil for optional ones (National ID).
struct DocumentCaptureView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss

    let kind: DriverDocumentKind
    let skipRequirement: DriverRequirement?
    let user: DBUser

    @State private var png: Data?
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var showSkipWarning = false

    private var alreadyOnFile: Bool { auth.documents.uploaded.contains(kind) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        Text("Upload your \(kind.title.lowercased())")
                            .font(AppFont.bold(24))
                            .foregroundStyle(Brand.ink)
                        Text(subtitle)
                            .font(AppFont.regular(14))
                            .foregroundStyle(Brand.muted)
                        if alreadyOnFile {
                            StatusBadge(text: "On file. Upload again to replace it.", color: Brand.success)
                        }
                    }

                    PhotoInputSection(png: $png, preferFrontCamera: kind == .profilePhoto)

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
                                Text("Save").font(AppFont.semibold(16))
                            }
                            Spacer()
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(png == nil || isSaving)

                    if skipRequirement != nil {
                        Button("Skip for now") { showSkipWarning = true }
                            .font(AppFont.semibold(15))
                            .foregroundStyle(Brand.muted)
                            .frame(maxWidth: .infinity)
                    }
                }
                .padding(Spacing.l)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle(kind.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
            .alert("Skip for now?", isPresented: $showSkipWarning) {
                Button("Go back", role: .cancel) {}
                Button("Skip for now") {
                    if let skipRequirement { auth.skip(skipRequirement) }
                    dismiss()
                }
            } message: {
                Text("You will not be able to start an assigned trip until all mandatory information is uploaded. You can add this later from Account.")
            }
        }
    }

    private var subtitle: String {
        kind.isMandatory
            ? "Required. Make sure every detail is clear and readable."
            : "Optional. Make sure every detail is clear and readable."
    }

    private func save() async {
        guard let png else { return }
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            try await auth.uploadDocument(kind, png: png, for: user)
            dismiss()
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not upload. Please try again."
        }
    }
}

/// Shared photo input: camera (when the device has one) and gallery. Once a photo is chosen it is previewed
/// with Retake, Choose another and Remove, so a blurred or wrong photo is never a dead end.
struct PhotoInputSection: View {
    @Binding var png: Data?
    /// Selfie camera first, for the profile photo.
    var preferFrontCamera = false

    @State private var pickerItem: PhotosPickerItem?
    @State private var showCamera = false
    @State private var showGallery = false
    @State private var loadError: String?

    private var hasCamera: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    var body: some View {
        VStack(spacing: Spacing.m) {
            if let png, let image = UIImage(data: png) {
                preview(image)
            } else {
                if hasCamera {
                    Button {
                        showCamera = true
                    } label: {
                        Label("Take photo", systemImage: "camera.fill")
                            .font(AppFont.semibold(15))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, Spacing.m)
                            .background(Brand.yellow, in: Capsule())
                            .foregroundStyle(Brand.onYellow)
                    }
                }
                Button {
                    showGallery = true
                } label: {
                    Label("Upload from gallery", systemImage: "photo.on.rectangle")
                        .font(AppFont.semibold(15))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, Spacing.m)
                        .background(Brand.surface, in: Capsule())
                        .foregroundStyle(Brand.ink)
                }
                .accessibilityIdentifier("photo-gallery")
            }
            if let loadError {
                Text(loadError).font(AppFont.medium(13)).foregroundStyle(Brand.danger)
            }
        }
        .animation(Motion.snappy, value: png)
        .photosPicker(isPresented: $showGallery, selection: $pickerItem, matching: .images)
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self),
                   let image = UIImage(data: data),
                   let converted = DocumentImage.uploadPNG(from: image) {
                    png = converted
                    loadError = nil
                } else {
                    loadError = "That file could not be read. Please choose an image."
                }
                pickerItem = nil
            }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker(
                preferFront: preferFrontCamera,
                onCapture: { image in png = DocumentImage.uploadPNG(from: image) },
                onFinish: { showCamera = false }
            )
            .ignoresSafeArea()
        }
    }

    private func preview(_ image: UIImage) -> some View {
        VStack(spacing: Spacing.s) {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: .infinity)
                .frame(height: 240)
                .background(Color.white, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                .overlay(alignment: .topTrailing) {
                    Button {
                        png = nil
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 32, height: 32)
                            .background(.black.opacity(0.55), in: Circle())
                    }
                    .padding(Spacing.s)
                    .accessibilityLabel("Remove photo")
                    .accessibilityIdentifier("photo-remove")
                }
            Text("Check that every detail is sharp and readable before saving.")
                .font(AppFont.regular(12))
                .foregroundStyle(Brand.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: Spacing.s) {
                Button {
                    if hasCamera { showCamera = true } else { showGallery = true }
                } label: {
                    Label("Retake photo", systemImage: "arrow.counterclockwise")
                        .font(AppFont.semibold(14))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, Spacing.m)
                        .background(Brand.surface, in: Capsule())
                        .overlay(Capsule().stroke(Brand.border))
                        .foregroundStyle(Brand.ink)
                }
                .accessibilityIdentifier("photo-retake")
                if hasCamera {
                    Button {
                        showGallery = true
                    } label: {
                        Label("Choose another", systemImage: "photo.on.rectangle")
                            .font(AppFont.semibold(14))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, Spacing.m)
                            .background(Brand.surface, in: Capsule())
                            .overlay(Capsule().stroke(Brand.border))
                            .foregroundStyle(Brand.ink)
                    }
                }
            }
        }
        .transition(.opacity)
    }
}

/// Wraps the system camera. Captured photos are handed back as UIImages.
struct CameraPicker: UIViewControllerRepresentable {
    var preferFront = false
    let onCapture: (UIImage) -> Void
    let onFinish: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onCapture: onCapture, onFinish: onFinish)
    }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        if preferFront, UIImagePickerController.isCameraDeviceAvailable(.front) {
            picker.cameraDevice = .front
        }
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onCapture: (UIImage) -> Void
        let onFinish: () -> Void

        init(onCapture: @escaping (UIImage) -> Void, onFinish: @escaping () -> Void) {
            self.onCapture = onCapture
            self.onFinish = onFinish
        }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            if let image = info[.originalImage] as? UIImage {
                onCapture(image)
            }
            onFinish()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            onFinish()
        }
    }
}
