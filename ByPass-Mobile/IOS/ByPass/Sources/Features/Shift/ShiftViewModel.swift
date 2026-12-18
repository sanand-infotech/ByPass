import Foundation
import Observation

/// Today's shift (pull-out / pull-in) and past shifts.
@MainActor
@Observable
final class ShiftViewModel {
    enum Status: Equatable {
        /// No pull today and no open shift.
        case offShift
        /// Pulled out and not pulled in yet (may have started yesterday, for overnight shifts).
        case onShift(since: Date)
        /// Pulled in earlier today: on a break until the next pull-out. `worked` is today's time on shift.
        case onBreak(since: Date, worked: TimeInterval)
    }

    enum LoadState: Equatable { case idle, loading, loaded, failed(String) }

    private(set) var events: [PullEvent] = []
    private(set) var loadState: LoadState = .idle

    private let backend: any ShiftBackend

    init(backend: any ShiftBackend) {
        self.backend = backend
    }

    // MARK: Sessions

    /// One pull-out and the pull-in that closed it. Either end can be missing in old or partial data.
    struct Session: Identifiable, Hashable {
        let pullOut: PullEvent?
        let pullIn: PullEvent?
        var id: String { "\(pullOut?.id ?? 0)-\(pullIn?.id ?? 0)" }
        var start: Date { pullOut?.time ?? pullIn?.time ?? .distantPast }

        var duration: TimeInterval? {
            guard let out = pullOut?.time, let back = pullIn?.time, back > out else { return nil }
            return back.timeIntervalSince(out)
        }

        var miles: Double? {
            guard let start = pullOut?.odometerValue, let end = pullIn?.odometerValue, end >= start else { return nil }
            return end - start
        }
    }

    /// A shift left open longer than this is treated as a forgotten pull-in, not as still on shift.
    static let maxShiftLength: TimeInterval = 20 * 3600

    /// Pairs each pull-out with the next pull-in, oldest first. Works across midnight.
    static func sessions(_ events: [PullEvent]) -> [Session] {
        var result: [Session] = []
        var open: PullEvent?
        for event in events.sorted(by: { $0.time < $1.time }) {
            switch event.pullType {
            case .pullOut:
                if let open { result.append(Session(pullOut: open, pullIn: nil)) }
                open = event
            case .pullIn:
                if let out = open, event.time.timeIntervalSince(out.time) <= maxShiftLength {
                    result.append(Session(pullOut: out, pullIn: event))
                } else {
                    if let open { result.append(Session(pullOut: open, pullIn: nil)) }
                    result.append(Session(pullOut: nil, pullIn: event))
                }
                open = nil
            }
        }
        if let open { result.append(Session(pullOut: open, pullIn: nil)) }
        return result
    }

    // MARK: Today

    /// The pull-out of the shift in progress, if any (it may be from yesterday for an overnight shift).
    var openPullOut: PullEvent? {
        guard let newest = events.max(by: { $0.time < $1.time }), newest.pullType == .pullOut,
              Date().timeIntervalSince(newest.time) <= Self.maxShiftLength else { return nil }
        return newest
    }

    /// The latest pull-in, for checking the next pull-out's odometer reading.
    var lastPullIn: PullEvent? { events.filter { $0.pullType == .pullIn }.max { $0.time < $1.time } }

    var status: Status {
        if let out = openPullOut { return .onShift(since: out.time) }
        let today = Self.sessions(events).filter { Calendar.current.isDateInToday($0.start) || ($0.pullIn.map { Calendar.current.isDateInToday($0.time) } ?? false) }
        guard let lastIn = today.compactMap(\.pullIn).max(by: { $0.time < $1.time }) else { return .offShift }
        return .onBreak(since: lastIn.time, worked: today.compactMap(\.duration).reduce(0, +))
    }

    var isOnShift: Bool {
        if case .onShift = status { return true }
        return false
    }

    /// The action the driver can take next.
    var nextAction: PullType { isOnShift ? .pullIn : .pullOut }

    /// The key suffix for a new pull: nil for the first of its type that day (the Flutter key), otherwise the
    /// time, so several online/offline cycles a day are kept instead of overwriting each other.
    func uniqueSuffix(for type: PullType, at time: Date) -> String? {
        let taken = events.contains { $0.pullType == type && Calendar.current.isDate($0.time, inSameDayAs: time) }
        guard taken else { return nil }
        let parts = Calendar.current.dateComponents([.hour, .minute, .second], from: time)
        return String(format: "%02d%02d%02d", parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0)
    }

    // MARK: History

    /// One row per day, newest day first. A day holds every shift that started on it (several when the driver
    /// took breaks); a shift that runs past midnight stays on the day it started.
    struct Day: Identifiable, Hashable {
        let date: Date
        /// Oldest first.
        let sessions: [Session]
        var id: Date { date }

        /// First pull-out and last pull-in of the day.
        var pullOut: PullEvent? { sessions.first?.pullOut }
        var pullIn: PullEvent? { sessions.last?.pullIn }

        /// Time on shift, breaks excluded. Nil until at least one shift is closed.
        var duration: TimeInterval? {
            let parts = sessions.compactMap(\.duration)
            return parts.isEmpty ? nil : parts.reduce(0, +)
        }

        /// Odometer miles over the day's shifts, when the readings make sense.
        var miles: Double? {
            let parts = sessions.compactMap(\.miles)
            return parts.isEmpty ? nil : parts.reduce(0, +)
        }

        /// The last shift has no pull-in yet.
        var isOpen: Bool { sessions.last.map { $0.pullOut != nil && $0.pullIn == nil } ?? false }

        /// Breaks between shifts on this day.
        var breaks: [TimeInterval] {
            zip(sessions, sessions.dropFirst()).compactMap { previous, next in
                guard let back = previous.pullIn?.time, let out = next.pullOut?.time, out > back else { return nil }
                return out.timeIntervalSince(back)
            }
        }
    }

    var days: [Day] { Self.group(events) }

    static func group(_ events: [PullEvent]) -> [Day] {
        let calendar = Calendar.current
        let grouped = Dictionary(grouping: sessions(events)) { calendar.startOfDay(for: $0.start) }
        return grouped.keys.sorted(by: >).map { day in
            Day(date: day, sessions: (grouped[day] ?? []).sorted { $0.start < $1.start })
        }
    }

    /// Hours on shift over the last 7 days, for the history header.
    var weekHours: Double {
        let start = Calendar.current.date(byAdding: .day, value: -6, to: Calendar.current.startOfDay(for: Date())) ?? Date()
        return days.filter { $0.date >= start }.compactMap(\.duration).reduce(0, +) / 3600
    }

    var weekShifts: Int {
        let start = Calendar.current.date(byAdding: .day, value: -6, to: Calendar.current.startOfDay(for: Date())) ?? Date()
        return days.filter { $0.date >= start && $0.pullOut != nil }.count
    }

    // MARK: Date filter

    /// Which shifts the history screen shows. Recent (newest first) is the default.
    enum HistoryRange: Hashable {
        case recent
        /// The last `n` days, today included.
        case lastDays(Int)
        case thisMonth
        /// One day or a span of days, both ends included.
        case custom(start: Date, end: Date)

        /// `start <= time < end`, or nil for `recent`.
        var interval: (start: Date, end: Date)? {
            let calendar = Calendar.current
            let today = calendar.startOfDay(for: Date())
            let tomorrow = calendar.date(byAdding: .day, value: 1, to: today) ?? today
            switch self {
            case .recent:
                return nil
            case .lastDays(let n):
                return (calendar.date(byAdding: .day, value: -(n - 1), to: today) ?? today, tomorrow)
            case .thisMonth:
                return (calendar.dateInterval(of: .month, for: today)?.start ?? today, tomorrow)
            case .custom(let start, let end):
                let from = calendar.startOfDay(for: min(start, end))
                let to = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: max(start, end))) ?? from
                return (from, to)
            }
        }

        /// "Mar 3" or "Mar 3 – Mar 9", for the filter chip and summary.
        var title: String {
            switch self {
            case .recent: return "Recent"
            case .lastDays(let n): return n == 1 ? "Today" : "Last \(n) days"
            case .thisMonth: return "This month"
            case .custom(let start, let end):
                let a = min(start, end), b = max(start, end)
                let style = Date.FormatStyle.dateTime.month(.abbreviated).day()
                if Calendar.current.isDate(a, inSameDayAs: b) {
                    return a.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
                }
                let sameYear = Calendar.current.isDate(a, equalTo: b, toGranularity: .year)
                let end = sameYear ? b.formatted(style) : b.formatted(style.year())
                return "\(a.formatted(style)) – \(end)"
            }
        }
    }

    private(set) var range: HistoryRange = .recent
    /// Events for a range older than what `events` holds, fetched on demand.
    private(set) var rangeEvents: [PullEvent]?
    private(set) var isLoadingRange = false
    private(set) var rangeError: String?
    @ObservationIgnored private var rangeTask: Task<Void, Never>?

    /// Days shown on the history screen for the selected range, newest first.
    var historyDays: [Day] {
        guard let interval = range.interval else { return days }
        let source = rangeEvents ?? events
        return Self.group(source.filter { $0.time >= interval.start && $0.time < interval.end })
    }

    /// Totals over the shown days: shifts, hours on shift and odometer miles.
    var rangeShifts: Int { historyDays.filter { $0.pullOut != nil }.count }
    var rangeHours: Double { historyDays.compactMap(\.duration).reduce(0, +) / 3600 }
    var rangeMiles: Double? {
        let miles = historyDays.compactMap(\.miles)
        return miles.isEmpty ? nil : miles.reduce(0, +)
    }

    /// Oldest moment `events` is complete from: everything after it is loaded.
    private var loadedFrom: Date? {
        guard loadState == .loaded else { return nil }
        if events.count < Self.recentLimit { return .distantPast }
        return events.last?.time
    }

    private static let recentLimit = 120

    func select(_ newRange: HistoryRange) {
        guard newRange != range else { return }
        range = newRange
        rangeError = nil
        rangeTask?.cancel()
        guard let interval = newRange.interval else {
            rangeEvents = nil
            isLoadingRange = false
            return
        }
        // The recent list already covers it: filter at once, no network.
        if let loadedFrom, interval.start >= loadedFrom {
            rangeEvents = nil
            isLoadingRange = false
            return
        }
        rangeEvents = nil
        isLoadingRange = true
        let backend = self.backend
        rangeTask = Task { [weak self] in
            do {
                let fetched = try await backend.history(from: interval.start, to: interval.end, limit: 1000)
                guard !Task.isCancelled, let self, self.range == newRange else { return }
                self.rangeEvents = fetched
            } catch {
                guard !Task.isCancelled, let self, self.range == newRange else { return }
                self.rangeError = "We could not load shifts for \(newRange.title). Pull down to try again."
            }
            if !Task.isCancelled { self?.isLoadingRange = false }
        }
    }

    /// Pull to refresh on the history screen: reloads recent shifts and the selected range.
    func reloadHistory() async {
        await load()
        let current = range
        if current != .recent {
            range = .recent
            select(current)
            await rangeTask?.value
        }
    }

    // MARK: Actions

    private var lastLoaded: Date?

    /// Reloads only when older than `maxAge`. Saving a pull updates the list directly.
    func refreshIfStale(maxAge: TimeInterval = 120) async {
        if loadState == .loaded, let lastLoaded, Date().timeIntervalSince(lastLoaded) < maxAge { return }
        await load()
    }

    func load() async {
        if events.isEmpty { loadState = .loading }
        do {
            let fetched = try await backend.history(limit: Self.recentLimit)
            #if DEBUG
            print("[shift] loaded \(fetched.count) pulls")
            #endif
            if fetched != events { events = fetched }
            if loadState != .loaded { loadState = .loaded }
            lastLoaded = Date()
        } catch {
            #if DEBUG
            print("[shift] load failed:", error)
            #endif
            if events.isEmpty { loadState = .failed("We could not load your shifts. Pull down to try again.") }
        }
    }

    func record(_ draft: PullDraft) async throws {
        // Fresh list first, so the key choice below sees pulls made on another device.
        await load()
        var draft = draft
        draft.uniqueSuffix = uniqueSuffix(for: draft.type, at: draft.time)
        let saved = try await backend.record(draft)
        // A day's first pull re-recorded replaces the earlier one, like the database upsert does.
        if draft.uniqueSuffix == nil {
            events.removeAll {
                $0.pullType == draft.type && Calendar.current.isDate($0.time, inSameDayAs: draft.time)
            }
        }
        events.removeAll { $0.id == saved.id }
        events.insert(saved, at: 0)
        events.sort { $0.time > $1.time }
    }

    // MARK: Formatting

    static func duration(_ interval: TimeInterval) -> String {
        let minutes = max(0, Int(interval / 60))
        let hours = minutes / 60
        return hours > 0 ? "\(hours)h \(minutes % 60)m" : "\(minutes)m"
    }
}
