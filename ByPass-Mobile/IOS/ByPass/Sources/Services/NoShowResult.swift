import Foundation

/// The answer of `POST /api/v1/trips/{id}/no-show` and its errors as driver-facing text.
enum NoShowResult {
    /// Portal endpoint, relative to `/api/v1`.
    static func endpoint(tripId: Int64) -> String { "trips/\(tripId)/no-show" }

    /// Longest note the portal keeps.
    static let maxNote = 500

    /// The request body: `note` is left out when empty.
    struct Body: Encodable, Equatable {
        let note: String?

        init(note raw: String?) {
            let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            note = trimmed.isEmpty ? nil : String(trimmed.prefix(NoShowResult.maxNote))
        }

        enum CodingKeys: String, CodingKey { case note }

        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encodeIfPresent(note, forKey: .note)
        }
    }

    /// `{ tripId, tripStatus, noShow, returnCancelled }`. Every field is optional: a missing
    /// `returnCancelled` means the return leg was kept.
    struct Response: Decodable, Equatable {
        let tripId: Int64?
        let tripStatus: String?
        let noShow: Bool?
        let returnCancelled: Bool?

        init(tripId: Int64? = nil, tripStatus: String? = nil, noShow: Bool? = nil, returnCancelled: Bool? = nil) {
            self.tripId = tripId
            self.tripStatus = tripStatus
            self.noShow = noShow
            self.returnCancelled = returnCancelled
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            tripId = try? c.decodeIfPresent(Int64.self, forKey: .tripId)
            tripStatus = try? c.decodeIfPresent(String.self, forKey: .tripStatus)
            noShow = try? c.decodeIfPresent(Bool.self, forKey: .noShow)
            returnCancelled = try? c.decodeIfPresent(Bool.self, forKey: .returnCancelled)
        }

        enum CodingKeys: String, CodingKey { case tripId, tripStatus, noShow, returnCancelled }
    }

    static func returnCancelled(_ response: Response?) -> Bool {
        response?.returnCancelled ?? false
    }

    /// What to tell the driver when the portal refused the no-show.
    static func errorMessage(_ error: Error) -> String {
        guard let api = error as? PortalAPIError else {
            return "Could not mark the no-show. Check your connection and try again."
        }
        if api.status == 409 || api.code == "invalid_state" {
            return "This trip is already cancelled or completed, so it can't be marked as a no-show."
        }
        if api.status == 403 { return "This trip is no longer assigned to you." }
        if api.status == 404 { return "This trip could not be found. It may have been removed by dispatch." }
        return "Could not mark the no-show. Check your connection and try again."
    }
}
