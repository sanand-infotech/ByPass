import SwiftUI
import UIKit

/// Read-only view of everything the driver has submitted: signature, photo documents and vehicle paperwork.
/// Opened from Driver profile. Changes still go through `DocumentsView`, which this screen only links to.
struct MyDocumentsView: View {
    @Environment(AuthService.self) private var auth
    let user: DBUser

    @State private var images: [DriverDocumentKind: UIImage] = [:]
    @State private var loading = true
    @State private var preview: PreviewItem?

    private var documents: DriverDocumentsSnapshot { auth.documents }
    private var signature: UIImage? { user.signatureImage }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                summaryCard
                section("Signature") { signatureCard }
                section("Photo documents") {
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: Spacing.m), GridItem(.flexible(), spacing: Spacing.m)], spacing: Spacing.m) {
                        ForEach(DriverDocumentKind.allCases) { kind in
                            documentTile(kind)
                        }
                    }
                }
                section("Vehicle & insurance") { vehicleCard }
                NavigationLink {
                    DocumentsView(user: user)
                } label: {
                    Label("Update documents", systemImage: "square.and.pencil")
                        .font(AppFont.semibold(16))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .foregroundStyle(Brand.onYellow)
                        .background(Brand.yellow, in: RoundedRectangle(cornerRadius: 14))
                }
                .accessibilityIdentifier("update-documents")
                Text("Verified documents are locked. To replace one, open Update documents and request a change.")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }
            .padding(Spacing.l)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("My Documents")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .fullScreenCover(item: $preview) { item in
            DocumentPreviewView(item: item)
        }
    }

    private func load() async {
        await auth.refreshDocuments(for: user)
        var next: [DriverDocumentKind: UIImage] = [:]
        for kind in DriverDocumentKind.allCases where documents.review(for: kind).isOnFile {
            if let data = await auth.documentImage(kind, for: user), let image = UIImage(data: data) {
                next[kind] = image
            }
        }
        images = next
        loading = false
    }

    // MARK: Summary

    /// Signature, four photo documents and the vehicle details.
    private var onFileCount: Int {
        (signature != nil || !user.needsSignature ? 1 : 0)
            + DriverDocumentKind.allCases.filter { documents.review(for: $0).isOnFile }.count
            + (documents.vehicleReview.isOnFile ? 1 : 0)
    }

    private var totalCount: Int { DriverDocumentKind.allCases.count + 2 }

    private var summaryCard: some View {
        HStack(spacing: Spacing.m) {
            ZStack {
                Circle().stroke(Brand.border, lineWidth: 6)
                Circle()
                    .trim(from: 0, to: CGFloat(onFileCount) / CGFloat(totalCount))
                    .stroke(Brand.success, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text("\(onFileCount)/\(totalCount)").font(AppFont.bold(14)).foregroundStyle(Brand.ink)
            }
            .frame(width: 56, height: 56)
            VStack(alignment: .leading, spacing: 2) {
                Text(onFileCount == totalCount ? "Everything is on file" : "\(totalCount - onFileCount) still to add")
                    .font(AppFont.semibold(16))
                    .foregroundStyle(Brand.ink)
                Text("\(verifiedCount) verified · \(underReviewCount) under review")
                    .font(AppFont.regular(13))
                    .foregroundStyle(Brand.muted)
            }
            Spacer()
        }
        .padding(Spacing.m)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Brand.border))
    }

    private var allReviews: [DocumentReview] {
        DriverDocumentKind.allCases.map { documents.review(for: $0) } + [documents.vehicleReview]
    }
    private var verifiedCount: Int { allReviews.filter { $0 == .verified }.count }
    private var underReviewCount: Int { allReviews.filter { $0 == .submitted || $0 == .changeRequested || $0 == .changeApproved }.count }

    // MARK: Signature

    private var signatureCard: some View {
        Button {
            if let signature { preview = PreviewItem(title: "Digital signature", image: signature, review: nil) }
        } label: {
            VStack(alignment: .leading, spacing: Spacing.s) {
                ZStack {
                    RoundedRectangle(cornerRadius: 12).fill(Color.white)
                    if let signature {
                        Image(uiImage: signature)
                            .resizable()
                            .scaledToFit()
                            .padding(Spacing.s)
                    } else {
                        placeholder(
                            icon: "signature",
                            text: user.needsSignature ? "No signature on file" : "Saved signature can't be displayed"
                        )
                    }
                }
                .frame(height: 130)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Brand.border))
                HStack {
                    Text("Digital signature").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                    Spacer()
                    StatusBadge(
                        text: user.needsSignature ? "Missing" : "On file",
                        color: user.needsSignature ? Brand.danger : Brand.success
                    )
                }
            }
            .padding(Spacing.m)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Brand.border))
        }
        .buttonStyle(.plain)
        .disabled(signature == nil)
        .accessibilityIdentifier("doc-signature")
    }

    // MARK: Photo documents

    private func documentTile(_ kind: DriverDocumentKind) -> some View {
        let review = documents.review(for: kind)
        let image = images[kind]
        return Button {
            if let image { preview = PreviewItem(title: kind.title, image: image, review: review) }
        } label: {
            VStack(alignment: .leading, spacing: Spacing.s) {
                ZStack {
                    RoundedRectangle(cornerRadius: 12).fill(Brand.canvas)
                    if let image {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .clipped()
                    } else if loading && review.isOnFile {
                        ProgressView()
                    } else {
                        placeholder(
                            icon: review.isOnFile ? "doc.text.image" : "doc.badge.plus",
                            text: review.isOnFile ? "Preview not available" : (kind.isMandatory ? "Not uploaded" : "Optional")
                        )
                    }
                }
                .frame(height: 110)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                Text(kind.title)
                    .font(AppFont.semibold(14))
                    .foregroundStyle(Brand.ink)
                    .lineLimit(2, reservesSpace: true)
                    .multilineTextAlignment(.leading)
                let badge = review.badge(optional: !kind.isMandatory)
                HStack(spacing: 4) {
                    if review.isLocked {
                        Image(systemName: "lock.fill").font(.caption2).foregroundStyle(Brand.muted)
                    }
                    StatusBadge(text: badge.0, color: badge.1)
                }
            }
            .padding(Spacing.s)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Brand.border))
        }
        .buttonStyle(.plain)
        .disabled(image == nil)
        .accessibilityIdentifier("doc-\(kind.rawValue)")
    }

    // MARK: Vehicle

    private var vehicleCard: some View {
        let details = documents.vehicle
        let badge = documents.vehicleReview.badge(optional: false)
        let assigned = user.driverProfile?.vehicles?.first
        return VStack(alignment: .leading, spacing: Spacing.s) {
            HStack {
                Text("Vehicle & insurance details").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                Spacer()
                StatusBadge(text: badge.0, color: badge.1)
            }
            Divider()
            row("Registration number", details?.registrationNumber ?? assigned?.licensePlate)
            row("Model", details?.model ?? [assigned?.make, assigned?.model].compactMap { $0 }.joined(separator: " "))
            row("Engine number", details?.engineNumber)
            row("VIN", assigned?.vin)
            row("Insurance policy", details?.insurancePolicyNumber)
            row("Insurer", details?.insurer)
            row("Insurance expiry", details?.insuranceExpiry?.formatted(date: .abbreviated, time: .omitted))
        }
        .padding(Spacing.m)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Brand.border))
    }

    private func row(_ title: String, _ value: String?) -> some View {
        let text = value?.trimmingCharacters(in: .whitespaces) ?? ""
        return HStack(alignment: .firstTextBaseline) {
            Text(title).font(AppFont.regular(14)).foregroundStyle(Brand.muted)
            Spacer()
            Text(text.isEmpty ? "Not on file" : text)
                .font(AppFont.medium(14))
                .foregroundStyle(text.isEmpty ? Brand.muted : Brand.ink)
                .multilineTextAlignment(.trailing)
                .textSelection(.enabled)
        }
    }

    // MARK: Helpers

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text(title.uppercased())
                .font(AppFont.semibold(12))
                .foregroundStyle(Brand.muted)
                .tracking(0.6)
            content()
        }
    }

    private func placeholder(icon: String, text: String) -> some View {
        VStack(spacing: 6) {
            Image(systemName: icon).font(.title2).foregroundStyle(Brand.muted)
            Text(text).font(AppFont.regular(12)).foregroundStyle(Brand.muted).multilineTextAlignment(.center)
        }
        .padding(Spacing.s)
    }
}

/// One image opened full screen.
struct PreviewItem: Identifiable {
    let id = UUID()
    let title: String
    let image: UIImage
    let review: DocumentReview?
}

/// Full-screen, pinch-to-zoom view of a document or the signature.
private struct DocumentPreviewView: View {
    @Environment(\.dismiss) private var dismiss
    let item: PreviewItem

    @State private var scale: CGFloat = 1
    @State private var baseScale: CGFloat = 1

    var body: some View {
        NavigationStack {
            GeometryReader { proxy in
                ScrollView([.horizontal, .vertical], showsIndicators: false) {
                    Image(uiImage: item.image)
                        .resizable()
                        .scaledToFit()
                        .background(Color.white)
                        .frame(width: proxy.size.width * scale, height: proxy.size.height * scale)
                }
                .gesture(
                    MagnifyGesture()
                        .onChanged { scale = min(max(baseScale * $0.magnification, 1), 5) }
                        .onEnded { _ in baseScale = scale }
                )
                .onTapGesture(count: 2) {
                    withAnimation(.snappy) { scale = scale > 1 ? 1 : 2.5 }
                    baseScale = scale
                }
            }
            .background(Color.black.ignoresSafeArea())
            .navigationTitle(item.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
                ToolbarItem(placement: .topBarLeading) {
                    ShareLink(item: Image(uiImage: item.image), preview: SharePreview(item.title, image: Image(uiImage: item.image)))
                }
            }
        }
    }
}

extension DocumentReview {
    /// Label and colour for a review state, as shown on the documents screens.
    func badge(optional: Bool) -> (String, Color) {
        switch self {
        case .missing: optional ? ("Not added", Brand.muted) : ("Missing", Brand.danger)
        case .submitted: ("Under review", Brand.info)
        case .verified: ("Verified", Brand.success)
        case .changeRequested: ("Change requested", Brand.warning)
        case .changeApproved: ("Change approved", Brand.info)
        }
    }
}

extension DBUser {
    /// The saved signature decoded from `users.signature` (PNG bytes stored as integers), or nil if it is
    /// missing or not a readable image.
    var signatureImage: UIImage? {
        guard let bytes = signature, !bytes.isEmpty else { return nil }
        return UIImage(data: Data(bytes.map { UInt8(truncatingIfNeeded: $0) }))
    }
}

extension AuthService {
    /// The stored image of a submitted document, or nil when none can be read.
    func documentImage(_ kind: DriverDocumentKind, for user: DBUser) async -> Data? {
        guard let driverId = user.driverId else { return nil }
        return try? await documentsAPI.image(kind, driverId: driverId)
    }
}
