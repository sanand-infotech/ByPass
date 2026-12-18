import Foundation
import UIKit

/// Live documents backend: the portal's `/api/v1/drivers/documents`, `/api/v1/drivers/vehicle-details` and
/// `/api/v1/storage/document-url`, the same endpoints the Android app uses. The portal scopes every call to the
/// signed-in driver, so `driverId` is not sent.
struct PortalDocumentsAPI: DriverDocumentsAPI {
    let api: PortalAPIClient
    /// Storage paths from the last `fetch`, so previews do not reload the whole document list.
    private let paths = StoragePathCache()

    init(api: PortalAPIClient) {
        self.api = api
    }

    func fetch(driverId: Int64) async throws -> DriverDocumentsSnapshot {
        guard let data = try await api.get("drivers/documents", as: DocumentsResponse.self) else {
            return DriverDocumentsSnapshot()
        }
        var snapshot = DriverDocumentsSnapshot()
        for kind in DriverDocumentKind.allCases {
            guard let row = data.reviews[kind.apiKind] ?? nil else { continue }
            let review = DocumentReview(apiStatus: row.reviewStatus)
            if review != .missing { snapshot.reviews[kind] = review }
            if let path = row.storagePath, !path.isEmpty { snapshot.storagePaths[kind] = path }
        }
        if let vehicle = data.vehicle {
            snapshot.vehicle = VehicleDetails(
                registrationNumber: vehicle.registrationNumber ?? "",
                engineNumber: vehicle.engineNumber ?? "",
                model: vehicle.model ?? "",
                insurancePolicyNumber: vehicle.insurancePolicyNumber ?? "",
                insurer: vehicle.insurer ?? "",
                insuranceExpiry: vehicle.insuranceExpiry.flatMap(Self.dayFormatter.date(from:))
            )
            snapshot.vehicleReview = DocumentReview(apiStatus: vehicle.reviewStatus)
            snapshot.vehicleId = vehicle.vehicleId
            snapshot.vehicleProvidedByDriverId = vehicle.driverId
        }
        await paths.set(snapshot.storagePaths)
        return snapshot
    }

    func upload(_ kind: DriverDocumentKind, png: Data, driverId: Int64) async throws {
        // The portal rejects images over 5 MB and Vercel rejects request bodies over 4.5 MB (base64 adds a third).
        guard let sized = DocumentImage.uploadPNG(from: png) else {
            throw PortalAPIError(status: 0, code: "invalid_image", message: "That image could not be read. Please try another photo.")
        }
        try await api.post("drivers/documents", body: UploadBody(kind: kind.apiKind, pngBase64: sized.base64EncodedString()))
    }

    func saveVehicle(_ details: VehicleDetails, driverId: Int64) async throws {
        let insurer = details.insurer.trimmingCharacters(in: .whitespaces)
        try await api.post("drivers/vehicle-details", body: VehicleBody(
            registrationNumber: details.registrationNumber,
            engineNumber: details.engineNumber,
            model: details.model,
            insurancePolicyNumber: details.insurancePolicyNumber,
            insurer: insurer.isEmpty ? nil : insurer,
            insuranceExpiry: details.insuranceExpiry.map(Self.dayFormatter.string(from:))
        ))
    }

    func requestChange(_ kind: DriverDocumentKind, reason: String, driverId: Int64) async throws {
        try await api.post("drivers/documents/change-request", body: ChangeBody(kind: kind.apiKind, reason: reason))
    }

    func requestVehicleChange(reason: String, driverId: Int64) async throws {
        try await api.post("drivers/vehicle-details/change-request", body: VehicleChangeBody(reason: reason))
    }

    /// The stored image, through a one-hour signed URL from the portal (the bucket stays private).
    func image(_ kind: DriverDocumentKind, driverId: Int64) async throws -> Data? {
        var path = await paths.path(for: kind)
        if path == nil { path = try await fetch(driverId: driverId).storagePaths[kind] }
        guard let path,
              let signed = try await api.post("storage/document-url", body: PathBody(path: path), as: SignedURLResponse.self),
              let url = URL(string: signed.signedUrl)
        else { return nil }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }

    private actor StoragePathCache {
        private var paths: [DriverDocumentKind: String] = [:]
        func set(_ new: [DriverDocumentKind: String]) { paths = new }
        func path(for kind: DriverDocumentKind) -> String? { paths[kind] }
    }

    // MARK: - Wire types

    private static let dayFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    private struct DocumentsResponse: Decodable {
        let reviews: [String: DocumentRow?]
        let vehicle: VehicleRow?
    }

    private struct DocumentRow: Decodable {
        let reviewStatus: String?
        let storagePath: String?

        enum CodingKeys: String, CodingKey {
            case reviewStatus = "review_status"
            case storagePath = "storage_path"
        }
    }

    private struct VehicleRow: Decodable {
        let registrationNumber: String?
        let engineNumber: String?
        let model: String?
        let insurancePolicyNumber: String?
        let insurer: String?
        let insuranceExpiry: String?
        let reviewStatus: String?
        let vehicleId: Int64?
        let driverId: Int64?

        enum CodingKeys: String, CodingKey {
            case model, insurer
            case vehicleId = "vehicle_id"
            case driverId = "driver_id"
            case registrationNumber = "registration_number"
            case engineNumber = "engine_number"
            case insurancePolicyNumber = "insurance_policy_number"
            case insuranceExpiry = "insurance_expiry"
            case reviewStatus = "review_status"
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            registrationNumber = try c.decodeIfPresent(String.self, forKey: .registrationNumber)
            engineNumber = try c.decodeIfPresent(String.self, forKey: .engineNumber)
            model = try c.decodeIfPresent(String.self, forKey: .model)
            insurancePolicyNumber = try c.decodeIfPresent(String.self, forKey: .insurancePolicyNumber)
            insurer = try c.decodeIfPresent(String.self, forKey: .insurer)
            insuranceExpiry = try c.decodeIfPresent(String.self, forKey: .insuranceExpiry)
            reviewStatus = try c.decodeIfPresent(String.self, forKey: .reviewStatus)
            // Newer columns: tolerate a missing, null or string value rather than failing the whole list.
            func id(_ key: CodingKeys) -> Int64? {
                if let value = try? c.decodeIfPresent(Int64.self, forKey: key) { return value }
                return (try? c.decodeIfPresent(String.self, forKey: key)).flatMap { $0.flatMap { Int64($0) } }
            }
            vehicleId = id(.vehicleId)
            driverId = id(.driverId)
        }
    }

    private struct UploadBody: Encodable {
        let kind: String
        let pngBase64: String
    }

    private struct VehicleBody: Encodable {
        let registrationNumber: String
        let engineNumber: String
        let model: String
        let insurancePolicyNumber: String
        let insurer: String?
        let insuranceExpiry: String?

        func encode(to encoder: Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(registrationNumber, forKey: .registrationNumber)
            try container.encode(engineNumber, forKey: .engineNumber)
            try container.encode(model, forKey: .model)
            try container.encode(insurancePolicyNumber, forKey: .insurancePolicyNumber)
            // Explicit nulls, as the Android app sends them.
            try container.encode(insurer, forKey: .insurer)
            try container.encode(insuranceExpiry, forKey: .insuranceExpiry)
        }

        enum CodingKeys: String, CodingKey {
            case registrationNumber, engineNumber, model, insurancePolicyNumber, insurer, insuranceExpiry
        }
    }

    private struct ChangeBody: Encodable {
        let kind: String
        let reason: String
    }

    private struct VehicleChangeBody: Encodable {
        let reason: String
    }

    private struct PathBody: Encodable {
        let path: String
    }

    private struct SignedURLResponse: Decodable {
        let signedUrl: String
    }
}

extension DriverDocumentKind {
    /// The portal's `driver_document_kind` value.
    var apiKind: String {
        switch self {
        case .profilePhoto: "profile_photo"
        case .drivingLicence: "driving_licence"
        case .nationalID: "national_id"
        case .vehicleRegistration: "vehicle_registration"
        }
    }
}

extension DocumentReview {
    /// Maps the portal's `review_status`. Nil or unknown values mean nothing is on file.
    init(apiStatus: String?) {
        switch apiStatus {
        case "submitted": self = .submitted
        case "verified": self = .verified
        case "change_requested": self = .changeRequested
        case "change_approved": self = .changeApproved
        default: self = .missing
        }
    }
}

/// Prepares document photos for upload: upright (camera EXIF orientation applied) and small enough for the portal.
enum DocumentImage {
    /// Longest side of a stored document photo.
    static let maxSide: CGFloat = 2048
    /// Largest PNG uploaded: base64 adds a third, so 3 MB keeps the request under Vercel's 4.5 MB body limit.
    static let maxBytes = 3_000_000

    /// Re-encodes [data] (any image format) as an upright PNG within [maxSide] and [maxBytes]. Nil if unreadable.
    static func uploadPNG(from data: Data) -> Data? {
        guard let image = UIImage(data: data) else { return nil }
        return uploadPNG(from: image)
    }

    static func uploadPNG(from image: UIImage) -> Data? {
        let size = image.size
        guard size.width > 0, size.height > 0 else { return nil }
        var side = min(maxSide, max(size.width, size.height))
        while true {
            let scale = side / max(size.width, size.height)
            let target = CGSize(width: max(1, (size.width * scale).rounded()), height: max(1, (size.height * scale).rounded()))
            let format = UIGraphicsImageRendererFormat.default()
            format.scale = 1
            let png = UIGraphicsImageRenderer(size: target, format: format).pngData { _ in
                image.draw(in: CGRect(origin: .zero, size: target))
            }
            if png.count <= maxBytes || side <= 640 { return png }
            side *= 0.8
        }
    }
}
