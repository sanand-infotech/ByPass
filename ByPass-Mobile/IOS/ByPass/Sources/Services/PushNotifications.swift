import FirebaseCore
import FirebaseMessaging
import Foundation
import Observation
import Supabase
import UIKit
import UserNotifications

/// What a push is about. The backend (`trips_notifications` edge function) sends `notification { title, body }`
/// and `data { tripId }`, with no type key, so the kind comes from the title (`TripEventTitles` in the Flutter
/// app). A `type` data key is honoured if the backend adds one later.
struct PushTarget: Equatable, Sendable {
    let tripId: Int64?
    let openTrip: Bool

    /// Titles that mean "a trip needs a new driver": these open the Open trips tab.
    private static let openTripTitles: Set<String> = ["trip available"]

    init?(userInfo: [AnyHashable: Any], title: String?) {
        func string(_ key: String) -> String? {
            switch userInfo[key] {
            case let value as String: value
            case let value as NSNumber: value.stringValue
            default: nil
            }
        }
        let id = (string("tripId") ?? string("trip_id")).flatMap { Int64($0.trimmingCharacters(in: .whitespaces)) }
        let type = string("type")?.lowercased()
        let titleKey = title?.trimmingCharacters(in: .whitespaces).lowercased() ?? ""
        let openTrip = type == "open_trip" || type == "trip_available" || Self.openTripTitles.contains(titleKey)
        let tripId = (id ?? 0) > 0 ? id : nil
        guard tripId != nil || openTrip else { return nil }
        self.tripId = tripId
        self.openTrip = openTrip
    }

    init(tripId: Int64?, openTrip: Bool) {
        self.tripId = tripId
        self.openTrip = openTrip
    }
}

/// A pilot or passenger push (`mobility-push` edge function): `data { type: offer | request | message | payment,
/// request_id }`; chat messages also carry `thread_id`, and `ride_id` instead of `request_id` for a shared ride.
struct MobilityPushEvent: Equatable, Sendable {
    let type: String
    let requestId: Int64?
    let rideId: Int64?
    let threadId: Int64?

    private static let types: Set<String> = ["offer", "request", "message", "payment"]

    init?(userInfo: [AnyHashable: Any]) {
        func string(_ key: String) -> String? {
            switch userInfo[key] {
            case let value as String: value
            case let value as NSNumber: value.stringValue
            default: nil
            }
        }
        guard let type = string("type")?.lowercased(), Self.types.contains(type) else { return nil }
        self.type = type
        requestId = string("request_id").flatMap { Int64($0) }
        rideId = string("ride_id").flatMap { Int64($0) }
        threadId = string("thread_id").flatMap { Int64($0) }
    }

    init(type: String, requestId: Int64? = nil, rideId: Int64? = nil, threadId: Int64? = nil) {
        self.type = type
        self.requestId = requestId
        self.rideId = rideId
        self.threadId = threadId
    }
}

/// One arrival of a mobility push; `tick` makes the same event twice still count as a change.
struct MobilityPushTick: Equatable, Sendable {
    let tick: Int
    let event: MobilityPushEvent
}

/// Push notifications. Port of the Flutter `firebase_messaging` setup:
/// - asks for permission once the driver is signed in;
/// - saves the FCM token in `users.fcmToken` (the column the edge function reads), again on refresh, and sets it
///   to "" on sign-out;
/// - shows pushes that arrive while the app is open as banners and reloads the trip lists;
/// - opens the trip (or Open trips) when a notification is tapped.
@MainActor
@Observable
final class PushCenter: NSObject {
    static let shared = PushCenter()

    /// The notification the driver tapped, until the main screen opens it. Survives sign-in after a cold start.
    var pending: PushTarget?
    /// Bumped for each trip push that arrives while the app is open: the trip lists reload.
    private(set) var receivedTick = 0
    /// The latest pilot or passenger push (arrived or tapped), with a counter so the same event twice still fires.
    private(set) var mobilityEvent: MobilityPushTick?

    @ObservationIgnored private var client: SupabaseClient?
    @ObservationIgnored private var userId: Int64?
    /// Pilots and passengers: their tokens go to `mobility.push_tokens` through the portal.
    @ObservationIgnored private var mobilityAPI: MobilityAPI?
    @ObservationIgnored private var mobilityToken: String?

    private var firebaseReady: Bool { FirebaseApp.app() != nil }

    /// Called at launch from the app delegate, before the first notification can be delivered.
    func configure() {
        UNUserNotificationCenter.current().delegate = self
        if firebaseReady {
            Messaging.messaging().delegate = self
        }
    }

    /// Signed in: ask for permission, register with APNs and save this device's token for the driver.
    func register(userId: Int64, client: SupabaseClient?, askPermission: Bool = true) async {
        self.userId = userId
        self.client = client
        if askPermission {
            _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])
        }
        UIApplication.shared.registerForRemoteNotifications()
        guard firebaseReady else {
            #if DEBUG
            print("[push] Firebase not configured (no GoogleService-Info.plist); token not saved.")
            #endif
            return
        }
        // Without an APNs token yet (first launch), FCM returns an error; the delegate saves the token when it comes.
        if let token = try? await Messaging.messaging().token() {
            await save(token)
        }
    }

    /// Sign-out: the driver must stop getting this device's pushes. Runs before the session ends (RLS).
    func unregister() async {
        if client != nil, userId != nil {
            await save("")
        }
        client = nil
        userId = nil
    }

    /// Pilot or passenger home opened: ask for permission and save this phone's token for offers and trip updates.
    func registerMobility(api: MobilityAPI) async {
        mobilityAPI = api
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])
        UIApplication.shared.registerForRemoteNotifications()
        guard firebaseReady, let token = try? await Messaging.messaging().token() else { return }
        await saveMobility(token)
    }

    /// Sign-out: remove this phone's pilot or passenger token while the session still allows it.
    func unregisterMobility() async {
        if let api = mobilityAPI, let token = mobilityToken {
            try? await api.removePushToken(token)
        }
        mobilityAPI = nil
        mobilityToken = nil
    }

    private func saveMobility(_ token: String) async {
        guard let api = mobilityAPI, !token.isEmpty, token != mobilityToken else { return }
        do {
            try await api.savePushToken(token)
            mobilityToken = token
        } catch {
            #if DEBUG
            print("[push] saving the mobility token failed: \(error)")
            #endif
        }
    }

    fileprivate func mobilityReceived(_ event: MobilityPushEvent) {
        mobilityEvent = MobilityPushTick(tick: (mobilityEvent?.tick ?? 0) + 1, event: event)
    }

    func didRegister(apnsToken: Data) {
        guard firebaseReady else { return }
        Messaging.messaging().apnsToken = apnsToken
    }

    fileprivate func tokenRefreshed(_ token: String) async {
        await save(token)
        await saveMobility(token)
    }

    fileprivate func received(_ target: PushTarget) {
        receivedTick += 1
    }

    fileprivate func opened(_ target: PushTarget) {
        pending = target
    }

    /// Hands over the tapped notification once and clears it.
    func consume() -> PushTarget? {
        defer { pending = nil }
        return pending
    }

    private func save(_ token: String) async {
        guard let client, let userId else { return }
        do {
            try await client.from("users")
                .update(["fcmToken": token])
                .eq("id", value: String(userId))
                .execute()
            #if DEBUG
            print(token.isEmpty ? "[push] token cleared" : "[push] token saved")
            #endif
        } catch {
            #if DEBUG
            print("[push] saving the token failed: \(error)")
            #endif
        }
    }
}

// Completion-handler versions on the main actor: UIKit calls these on the main thread and expects the handler
// there. (The async versions finish off the main thread and crash UIKit when a notification is tapped.)
extension PushCenter: @preconcurrency UNUserNotificationCenterDelegate {
    /// App in front: show the banner (iOS hides it otherwise, Flutter showed a local notification) and reload trips.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let content = notification.request.content
        if let event = MobilityPushEvent(userInfo: content.userInfo) {
            mobilityReceived(event)
        } else if let target = PushTarget(userInfo: content.userInfo, title: content.title) {
            received(target)
        }
        completionHandler([.banner, .list, .sound, .badge])
    }

    /// Notification tapped (app running, in the background or launched by the tap).
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let content = response.notification.request.content
        if let event = MobilityPushEvent(userInfo: content.userInfo) {
            mobilityReceived(event)
        } else if let target = PushTarget(userInfo: content.userInfo, title: content.title) {
            opened(target)
        }
        completionHandler()
    }
}

extension PushCenter: MessagingDelegate {
    nonisolated func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {
        guard let fcmToken else { return }
        Task { await self.tokenRefreshed(fcmToken) }
    }
}
