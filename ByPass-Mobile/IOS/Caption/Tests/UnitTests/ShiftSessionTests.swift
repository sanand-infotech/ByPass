import Foundation
import Testing
@testable import UrbanCaptain

/// Shift sessions: several pull-out / pull-in cycles a day (Go online / Go offline), overnight shifts,
/// and the break status the online bar is kept in step with.
@MainActor
struct ShiftSessionTests {
    private func event(_ id: Int64, _ type: PullType, _ time: Date, odometer: Double? = nil) -> PullEvent {
        PullEvent(id: id, pullType: type, time: time, odometer: odometer.map { String(Int($0)) }, latLon: nil, address: nil)
    }

    private func today(_ hour: Int, _ minute: Int = 0) -> Date {
        Calendar.current.date(bySettingHour: hour, minute: minute, second: 0, of: Date())!
    }

    private func model(_ events: [PullEvent]) async -> ShiftViewModel {
        let model = ShiftViewModel(backend: StubShiftBackend(events: events))
        await model.load()
        return model
    }

    @Test func twoCyclesOneDayAddUpWithoutTheBreak() {
        let day = Calendar.current.date(byAdding: .day, value: -3, to: Calendar.current.startOfDay(for: Date()))!
        let at = { (h: Int) in day.addingTimeInterval(Double(h) * 3600) }
        let days = ShiftViewModel.group([
            event(1, .pullOut, at(7), odometer: 1000),
            event(2, .pullIn, at(11), odometer: 1040),
            event(3, .pullOut, at(12), odometer: 1040),
            event(4, .pullIn, at(16), odometer: 1100),
        ])
        #expect(days.count == 1)
        #expect(days[0].sessions.count == 2)
        #expect(days[0].duration == TimeInterval(8 * 3600))
        #expect(days[0].miles == 100)
        #expect(days[0].breaks == [3600])
        #expect(days[0].pullOut?.id == 1)
        #expect(days[0].pullIn?.id == 4)
        #expect(!days[0].isOpen)
    }

    @Test func overnightShiftStaysOnTheDayItStarted() {
        let midnight = Calendar.current.startOfDay(for: Date())
        let days = ShiftViewModel.group([
            event(1, .pullOut, midnight.addingTimeInterval(-2 * 3600)),
            event(2, .pullIn, midnight.addingTimeInterval(3 * 3600)),
        ])
        #expect(days.count == 1)
        #expect(Calendar.current.isDateInYesterday(days[0].date))
        #expect(days[0].duration == TimeInterval(5 * 3600))
    }

    @Test func pullInWithoutPullOutIsKeptAlone() {
        let sessions = ShiftViewModel.sessions([event(1, .pullIn, today(9))])
        #expect(sessions.count == 1)
        #expect(sessions[0].pullOut == nil)
        #expect(sessions[0].duration == nil)
    }

    @Test func openPullOutIsOnShift() async {
        let out = Date().addingTimeInterval(-2 * 3600)
        let shift = await model([event(1, .pullOut, out)])
        #expect(shift.status == .onShift(since: out))
        #expect(shift.isOnShift)
        #expect(shift.nextAction == .pullIn)
    }

    @Test func forgottenPullInIsNotOnShift() async {
        let shift = await model([event(1, .pullOut, Date().addingTimeInterval(-26 * 3600))])
        #expect(!shift.isOnShift)
        #expect(shift.openPullOut == nil)
    }

    @Test func pullInTodayIsABreak() async {
        let out = Date().addingTimeInterval(-3 * 3600)
        let back = Date().addingTimeInterval(-1 * 3600)
        guard Calendar.current.isDateInToday(out) else { return }  // Too close to midnight to test today.
        let shift = await model([event(2, .pullIn, back), event(1, .pullOut, out)])
        #expect(shift.status == .onBreak(since: back, worked: 2 * 3600))
        #expect(shift.nextAction == .pullOut)
    }

    @Test func noPullsIsOffShift() async {
        let shift = await model([])
        #expect(shift.status == .offShift)
    }

    @Test func firstPullOfTheDayKeepsTheFlutterKey() async {
        let earlier = Date().addingTimeInterval(-60)
        let shift = await model([event(1, .pullOut, earlier)])
        #expect(shift.uniqueSuffix(for: .pullIn, at: Date()) == nil)
        if Calendar.current.isDateInToday(earlier) {
            #expect(shift.uniqueSuffix(for: .pullOut, at: Date()) != nil)
        }
    }
}

private struct StubShiftBackend: ShiftBackend {
    let events: [PullEvent]

    func history(limit: Int) async throws -> [PullEvent] { events.sorted { $0.time > $1.time } }

    func history(from start: Date, to end: Date, limit: Int) async throws -> [PullEvent] {
        events.filter { $0.time >= start && $0.time < end }.sorted { $0.time > $1.time }
    }

    func record(_ draft: PullDraft) async throws -> PullEvent {
        PullEvent(id: 99, pullType: draft.type, time: draft.time, odometer: draft.odometer, latLon: nil, address: nil)
    }
}
