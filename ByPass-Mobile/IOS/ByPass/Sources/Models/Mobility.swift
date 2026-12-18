import Foundation

// Pilot and passenger accounts (the `mobility` schema), as returned by the portal's `/api/v1/mobility/me`.
// Kept free of UI types so the rules can be unit-tested. Same rules as the Android app (data/mobility/Mobility.kt).

/// What the app is showing: the office driver app, or one of the public roles.
enum AppMode: String, CaseIterable, Identifiable, Sendable {
    case organization, passenger, pilot

    var id: String { rawValue }

    var title: String {
        switch self {
        case .organization: "Office driver"
        case .passenger: "Passenger"
        case .pilot: "Pilot"
        }
    }

    var subtitle: String {
        switch self {
        case .organization: "Trips from your office"
        case .passenger: "Book rides and send parcels"
        case .pilot: "Offer rides and deliver parcels"
        }
    }

    var systemImage: String {
        switch self {
        case .organization: "building.2"
        case .passenger: "figure.wave"
        case .pilot: "car.fill"
        }
    }
}

/// A public role a person can sign up for.
enum MobilityRole: String, CaseIterable, Codable, Sendable {
    case passenger, pilot

    var mode: AppMode { self == .passenger ? .passenger : .pilot }
}

struct RoleState: Equatable, Sendable {
    let role: MobilityRole
    let status: String
    let suspendedReason: String?

    var isActive: Bool { status == "active" }
    var isSuspended: Bool { status == "suspended" }
}

struct MobilityAccount: Equatable, Sendable, Decodable {
    let id: String
    let name: String
    let email: String?
    let mobile: String?
    let cityId: Int?
    let emergencyName: String?
    let emergencyPhone: String?
    let photoPath: String?
    let status: String?
}

struct PilotSummary: Equatable, Sendable, Decodable {
    /// draft, submitted, approved or rejected.
    let verification: String
    let rejectionReason: String?
    let quickRide: Bool?
    let parcels: Bool?
}

struct OrgLink: Equatable, Sendable, Decodable {
    let orgId: Int
    let userType: String?
}

struct MobilityMe: Equatable, Sendable, Decodable {
    let onboardingRequired: Bool
    let account: MobilityAccount?
    let roles: [RoleState]
    let pilot: PilotSummary?
    let organization: OrgLink?

    func role(_ role: MobilityRole) -> RoleState? { roles.first { $0.role == role } }

    /// Office drivers keep the office app. Other office users (dispatchers, admins) only get the public roles.
    var isOrgDriver: Bool { organization?.userType == "driver" }

    var isSuspended: Bool { account?.status == "suspended" }

    /// Modes shown in the role switcher. A pending pilot still gets Pilot mode (to finish setup); a suspended role,
    /// or every public role of a suspended account, is hidden. Order: office, passenger, pilot.
    var modes: [AppMode] {
        var result: [AppMode] = []
        if isOrgDriver { result.append(.organization) }
        if !isSuspended {
            for r in MobilityRole.allCases where role(r).map({ !$0.isSuspended }) == true { result.append(r.mode) }
        }
        return result
    }

    /// Roles this login can still add. Only after onboarding, since a role needs an account.
    var addableRoles: [MobilityRole] {
        guard account != nil, !isSuspended else { return [] }
        return MobilityRole.allCases.filter { role($0) == nil }
    }

    /// The mode to open: the last one used on this phone if still allowed, else the first.
    func startMode(saved: AppMode?) -> AppMode? {
        if let saved, modes.contains(saved) { return saved }
        return modes.first
    }

    var suspendedReason: String? { roles.compactMap(\.suspendedReason).first }

    // MARK: Decoding (unknown roles from a newer server are skipped)

    private enum CodingKeys: String, CodingKey { case onboardingRequired, account, roles, pilot, organization }
    private struct RawRole: Decodable { let role: String; let status: String?; let suspendedReason: String? }

    init(onboardingRequired: Bool, account: MobilityAccount?, roles: [RoleState], pilot: PilotSummary?, organization: OrgLink?) {
        self.onboardingRequired = onboardingRequired
        self.account = account
        self.roles = roles
        self.pilot = pilot
        self.organization = organization
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        onboardingRequired = try c.decodeIfPresent(Bool.self, forKey: .onboardingRequired) ?? false
        account = try c.decodeIfPresent(MobilityAccount.self, forKey: .account)
        roles = (try c.decodeIfPresent([RawRole].self, forKey: .roles) ?? []).compactMap { raw in
            MobilityRole(rawValue: raw.role).map { RoleState(role: $0, status: raw.status ?? "pending", suspendedReason: raw.suspendedReason) }
        }
        pilot = try c.decodeIfPresent(PilotSummary.self, forKey: .pilot)
        organization = try c.decodeIfPresent(OrgLink.self, forKey: .organization)
    }
}

struct City: Identifiable, Equatable, Sendable, Decodable {
    let id: Int
    let name: String
    let state: String?

    var label: String { [name, state].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: ", ") }
}

/// What the onboarding form sends.
struct OnboardingDraft: Equatable, Sendable {
    var name: String
    var mobile: String
    var cityId: Int?
    var emergencyName: String
    var emergencyPhone: String
    var roles: Set<MobilityRole>
}

/// Same rule as the portal (`normalizeIndianMobile`), so most mistakes are caught before sending.
enum IndianMobile {
    /// `+91` plus 10 digits, or nil when it is not an Indian mobile number. Spaces, dashes and brackets are ignored.
    static func normalize(_ input: String) -> String? {
        let compact = input.filter { !" -()".contains($0) }
        guard let match = compact.wholeMatch(of: /(?:\+?91|0)?([6-9]\d{9})/) else { return nil }
        return "+91" + match.1
    }

    /// `+91 98765 43210` for display; anything else is shown as stored.
    static func format(_ stored: String?) -> String? {
        guard let stored else { return nil }
        guard let digits = normalize(stored)?.dropFirst(3) else { return stored }
        return "+91 \(digits.prefix(5)) \(digits.dropFirst(5))"
    }

    /// The 10 digits without +91, for editing a stored number.
    static func local(_ stored: String?) -> String {
        guard let stored, let n = normalize(stored) else { return stored ?? "" }
        return String(n.dropFirst(3))
    }
}

/// Checks the onboarding form one step at a time. Each returns the first problem, or nil when it is fine.
enum OnboardingRules {
    static let nameMax = 80

    static func about(name: String, mobile: String, cityId: Int?) -> String? {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if n.count < 2 { return "Enter your full name." }
        if n.count > nameMax { return "Name is too long." }
        if IndianMobile.normalize(mobile) == nil { return "Enter a 10-digit Indian mobile number." }
        if cityId == nil { return "Choose your city." }
        return nil
    }

    /// Optional, but if started it must be complete and differ from the person's own number.
    static func emergency(ownMobile: String, name: String, phone: String) -> String? {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let p = phone.trimmingCharacters(in: .whitespacesAndNewlines)
        if n.isEmpty && p.isEmpty { return nil }
        if p.isEmpty { return "Enter your emergency contact's number." }
        guard let normalized = IndianMobile.normalize(p) else {
            return "Enter a 10-digit mobile number for your emergency contact."
        }
        if normalized == IndianMobile.normalize(ownMobile) { return "Your emergency contact needs a different number from yours." }
        if n.count < 2 { return "Enter your emergency contact's name." }
        return nil
    }

    static func roles(_ roles: Set<MobilityRole>) -> String? {
        roles.isEmpty ? "Choose Passenger, Pilot or both." : nil
    }

    static func problem(_ d: OnboardingDraft) -> String? {
        about(name: d.name, mobile: d.mobile, cityId: d.cityId)
            ?? emergency(ownMobile: d.mobile, name: d.emergencyName, phone: d.emergencyPhone)
            ?? roles(d.roles)
    }
}

/// Remembers the last role used on this phone, so the app reopens in it. Cleared on sign-out.
enum ModeStore {
    private static let key = "app_mode"

    static func load() -> AppMode? { UserDefaults.standard.string(forKey: key).flatMap(AppMode.init(rawValue:)) }
    static func save(_ mode: AppMode) { UserDefaults.standard.set(mode.rawValue, forKey: key) }
    static func clear() { UserDefaults.standard.removeObject(forKey: key) }
}
