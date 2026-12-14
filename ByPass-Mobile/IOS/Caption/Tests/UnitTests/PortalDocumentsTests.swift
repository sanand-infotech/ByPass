import Foundation
import Testing
import UIKit
@testable import UrbanCaptain

/// Portal documents mapping and the upload size cap.
struct PortalDocumentsTests {
    @Test func reviewStatusesMapLikeAndroid() {
        #expect(DocumentReview(apiStatus: "submitted") == .submitted)
        #expect(DocumentReview(apiStatus: "verified") == .verified)
        #expect(DocumentReview(apiStatus: "change_requested") == .changeRequested)
        #expect(DocumentReview(apiStatus: "change_approved") == .changeApproved)
        #expect(DocumentReview(apiStatus: nil) == .missing)
        #expect(DocumentReview(apiStatus: "something_new") == .missing)
    }

    @Test func kindsUseThePortalEnum() {
        #expect(DriverDocumentKind.allCases.map(\.apiKind) == ["profile_photo", "driving_licence", "national_id", "vehicle_registration"])
    }

    @Test func largePhotosAreScaledUnderTheUploadLimit() throws {
        // Random noise compresses badly, like a real camera photo: a 4000×3000 PNG of it is far over 3 MB.
        let size = CGSize(width: 4000, height: 3000)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            var generator = SystemRandomNumberGenerator()
            for x in stride(from: 0, to: Int(size.width), by: 8) {
                for y in stride(from: 0, to: Int(size.height), by: 8) {
                    UIColor(
                        red: .random(in: 0...1, using: &generator),
                        green: .random(in: 0...1, using: &generator),
                        blue: .random(in: 0...1, using: &generator),
                        alpha: 1
                    ).setFill()
                    context.fill(CGRect(x: x, y: y, width: 8, height: 8))
                }
            }
        }
        let png = try #require(DocumentImage.uploadPNG(from: image))
        #expect(png.count <= DocumentImage.maxBytes)
        let decoded = try #require(UIImage(data: png))
        #expect(max(decoded.size.width, decoded.size.height) <= DocumentImage.maxSide)
    }
}
