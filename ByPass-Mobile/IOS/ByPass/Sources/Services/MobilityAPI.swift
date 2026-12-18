import Foundation

/// Pilot and passenger accounts through the portal (`/api/v1/mobility/*`). Each call runs as the signed-in user,
/// so the database functions and Row Level Security decide what is allowed.
struct MobilityAPI: Sendable {
    let portal: PortalAPIClient

    func me() async throws -> MobilityMe { try required(await portal.get("mobility/me", as: MobilityMe.self)) }

    func cities() async throws -> [City] { try await portal.get("mobility/cities", as: [City].self) ?? [] }

    /// First sign-up: creates the account and its roles. Returns the new `me`.
    func onboard(_ draft: OnboardingDraft) async throws -> MobilityMe {
        struct Body: Encodable {
            let name: String
            let mobile: String
            let cityId: Int?
            let emergencyName: String?
            let emergencyPhone: String?
            let roles: [String]
        }
        func blankToNil(_ s: String) -> String? {
            let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return t.isEmpty ? nil : t
        }
        let body = Body(
            name: draft.name.trimmingCharacters(in: .whitespacesAndNewlines),
            mobile: draft.mobile.trimmingCharacters(in: .whitespacesAndNewlines),
            cityId: draft.cityId,
            emergencyName: blankToNil(draft.emergencyName),
            emergencyPhone: blankToNil(draft.emergencyPhone),
            roles: MobilityRole.allCases.filter(draft.roles.contains).map(\.rawValue)
        )
        return try required(await portal.post("mobility/onboarding", body: body, as: MobilityMe.self))
    }

    func addRole(_ role: MobilityRole) async throws -> MobilityMe {
        struct Body: Encodable { let role: String }
        return try required(await portal.post("mobility/roles", body: Body(role: role.rawValue), as: MobilityMe.self))
    }

    /// Only the fields that are not nil are sent (and changed).
    struct ProfileChanges: Encodable, Equatable {
        var name: String?
        var mobile: String?
        var cityId: Int?
        var emergencyName: String?
        var emergencyPhone: String?

        var isEmpty: Bool { self == ProfileChanges() }
    }

    func updateProfile(_ changes: ProfileChanges) async throws -> MobilityMe {
        try required(await portal.patch("mobility/profile", body: changes, as: MobilityMe.self))
    }

    private func required(_ me: MobilityMe?) throws -> MobilityMe {
        guard let me else { throw PortalAPIError(status: 500, code: "invalid_response", message: "Empty account response.") }
        return me
    }
}
