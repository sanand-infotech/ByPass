#if DEBUG
import SwiftUI

/// Design-mode shortcut for screenshots: `-mockData -runTrip 2` opens trip 2's run screen at launch.
/// Compiled out of release builds.
struct DebugTripRunLauncher: ViewModifier {
    let trips: TripsViewModel

    @State private var session: Session?
    @State private var opened = false

    private struct Session: Identifiable {
        let id: Int64
        let model: TripRunModel
    }

    private static var tripId: Int64? {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("-mockData"), let index = args.firstIndex(of: "-runTrip"), args.indices.contains(index + 1) else { return nil }
        return Int64(args[index + 1])
    }

    func body(content: Content) -> some View {
        content
            .onChange(of: trips.trips.count) { _, _ in open() }
            .onAppear { open() }
            .fullScreenCover(item: $session) { session in
                TripRunView(model: session.model) {}
            }
    }

    private func open() {
        guard !opened, let id = Self.tripId, let trip = trips.trips.first(where: { $0.id == id }) else { return }
        opened = true
        session = Session(id: id, model: TripRunModel(trip: trip, backend: MockTripRunBackend()))
    }
}
#endif
