import CoreLocation
import SwiftUI

/// Past pull-outs and pull-ins, one card per day, with times, places, hours and miles.
/// Newest first; a date filter narrows it to a quick range, one day or a span of days.
struct ShiftHistoryView: View {
    let shift: ShiftViewModel
    /// Filter to start with, e.g. Today when opened from the Home shift strip.
    var initialRange: ShiftViewModel.HistoryRange? = nil
    @State private var showDatePicker = false
    @State private var appliedInitial = false

    private let quickRanges: [ShiftViewModel.HistoryRange] = [.lastDays(1), .recent, .lastDays(7), .lastDays(30), .thisMonth]

    var body: some View {
        Group {
            switch shift.loadState {
            case .idle, .loading:
                ScrollView { skeleton.padding(Spacing.l) }
            case .failed(let message):
                EmptyStateView(title: "Shifts unavailable", message: message, actionTitle: "Try again") {
                    Task { await shift.load() }
                }
            case .loaded where shift.days.isEmpty && shift.range == .recent:
                EmptyStateView(
                    title: "No shifts yet",
                    message: "Start a shift from the Home screen. Your pull-out and pull-in times and places will show here.",
                    illustration: .quiet
                )
            case .loaded:
                content
            }
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Shift history")
        .navigationBarTitleDisplayMode(.large)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showDatePicker = true
                } label: {
                    Image(systemName: "calendar")
                }
                .accessibilityLabel("Choose dates")
            }
        }
        .refreshable { await shift.reloadHistory() }
        .task {
            if let initialRange, !appliedInitial {
                appliedInitial = true
                shift.select(initialRange)
            }
            await shift.load()
            #if DEBUG
            // Design-mode shortcut: `-shiftRange 7 | 30 | month | day | span` preselects a filter.
            let args = ProcessInfo.processInfo.arguments
            if let i = args.firstIndex(of: "-shiftRange"), args.indices.contains(i + 1) {
                let cal = Calendar.current
                switch args[i + 1] {
                case "7": shift.select(.lastDays(7))
                case "30": shift.select(.lastDays(30))
                case "month": shift.select(.thisMonth)
                case "day": shift.select(.custom(start: cal.date(byAdding: .day, value: -2, to: Date())!, end: cal.date(byAdding: .day, value: -2, to: Date())!))
                case "span": shift.select(.custom(start: cal.date(byAdding: .day, value: -40, to: Date())!, end: cal.date(byAdding: .day, value: -33, to: Date())!))
                default: break
                }
            }
            if args.contains("-shiftPicker") { showDatePicker = true }
            #endif
        }
        .sheet(isPresented: $showDatePicker) {
            ShiftDateRangeSheet(current: shift.range) { shift.select($0) }
                .presentationDetents([.large])
        }
    }

    private var content: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Spacing.m, pinnedViews: []) {
                filterBar
                summary
                if shift.isLoadingRange {
                    skeleton
                } else if let error = shift.rangeError {
                    EmptyStateView(title: "Shifts unavailable", message: error, actionTitle: "Try again") {
                        let range = shift.range
                        shift.select(.recent)
                        shift.select(range)
                    }
                } else if shift.historyDays.isEmpty {
                    EmptyStateView(
                        title: "No shifts in this period",
                        message: "No pull-outs or pull-ins were recorded for \(shift.range.title). Try other dates.",
                        actionTitle: "Show recent shifts",
                        action: { shift.select(.recent) },
                        illustration: .quiet
                    )
                } else {
                    ForEach(monthSections, id: \.month) { section in
                        if monthSections.count > 1 {
                            Text(section.month.formatted(.dateTime.month(.wide).year()).uppercased())
                                .font(AppFont.semibold(12))
                                .tracking(0.8)
                                .foregroundStyle(Brand.muted)
                                .padding(.top, Spacing.s)
                                .accessibilityAddTraits(.isHeader)
                        }
                        ForEach(section.days) { day in
                            ShiftDayCard(day: day)
                        }
                    }
                }
            }
            .padding(Spacing.l)
            .animation(Motion.snappy, value: shift.range)
        }
    }

    // MARK: Filter

    private var filterBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Spacing.s) {
                // The date chip leads, so a chosen day or span is always visible.
                if case .custom = shift.range {
                    chip(shift.range.title, icon: "calendar", selected: true, clearable: true) { shift.select(.recent) }
                } else {
                    chip("Pick dates", icon: "calendar", selected: false) { showDatePicker = true }
                }
                ForEach(quickRanges, id: \.self) { range in
                    chip(range.title, selected: shift.range == range) { shift.select(range) }
                }
            }
            .padding(.vertical, 2)
        }
        .scrollClipDisabled()
        .sensoryFeedback(.selection, trigger: shift.range)
    }

    private func chip(_ title: String, icon: String? = nil, selected: Bool, clearable: Bool = false,
                      action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let icon { Image(systemName: icon).font(.system(size: 12, weight: .semibold)) }
                Text(title).font(AppFont.semibold(13))
                if clearable { Image(systemName: "xmark").font(.system(size: 10, weight: .bold)) }
            }
            .foregroundStyle(selected ? Brand.onYellow : Brand.slate)
            .padding(.horizontal, 14)
            .frame(minHeight: 36)
            .background(selected ? Brand.yellow : Brand.surface, in: Capsule())
            .overlay(Capsule().stroke(selected ? Color.clear : Brand.border))
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityHint(clearable ? "Clears the date filter" : "")
    }

    // MARK: Summary

    private var summary: some View {
        let isRecent = shift.range == .recent
        let label = isRecent ? "Last 7 days" : shift.range.title
        let hours = isRecent ? shift.weekHours : shift.rangeHours
        let shifts = isRecent ? shift.weekShifts : shift.rangeShifts
        return HStack(spacing: Spacing.s) {
            stat(value: "\(shifts)", unit: shifts == 1 ? "shift" : "shifts", label: label)
            stat(value: String(format: "%.1f", hours), unit: "hours", label: label)
            if !isRecent {
                stat(value: shift.rangeMiles.map { "\(Int($0))" } ?? "—", unit: "mi", label: "Odometer")
            }
        }
        .redacted(reason: shift.isLoadingRange ? .placeholder : [])
    }

    private func stat(value: String, unit: String, label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value).font(AppFont.bold(24)).foregroundStyle(Brand.ink).contentTransition(.numericText())
                    .lineLimit(1).minimumScaleFactor(0.7)
                Text(unit).font(AppFont.medium(13)).foregroundStyle(Brand.muted)
            }
            Text(label).font(AppFont.regular(12)).foregroundStyle(Brand.muted).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.m + 2)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private struct MonthSection { let month: Date; let days: [ShiftViewModel.Day] }

    private var monthSections: [MonthSection] {
        let calendar = Calendar.current
        var sections: [MonthSection] = []
        for day in shift.historyDays {
            let month = calendar.dateInterval(of: .month, for: day.date)?.start ?? day.date
            if let last = sections.last, last.month == month {
                sections[sections.count - 1] = MonthSection(month: month, days: last.days + [day])
            } else {
                sections.append(MonthSection(month: month, days: [day]))
            }
        }
        return sections
    }

    private var skeleton: some View {
        VStack(spacing: Spacing.m) {
            ForEach(0..<3, id: \.self) { _ in
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .fill(Brand.surface)
                    .frame(height: 170)
                    .shimmer()
            }
        }
    }
}

/// Picks one day or a span of days. Future days cannot be chosen.
private struct ShiftDateRangeSheet: View {
    let current: ShiftViewModel.HistoryRange
    let onApply: (ShiftViewModel.HistoryRange) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var mode: Mode = .single
    @State private var day = Date()
    @State private var from = Calendar.current.date(byAdding: .day, value: -6, to: Date()) ?? Date()
    @State private var to = Date()

    enum Mode: String, CaseIterable, Identifiable {
        case single = "Single day", range = "Date range"
        var id: String { rawValue }
    }

    private var today: Date { Date() }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Spacing.l) {
                    Picker("Mode", selection: $mode) {
                        ForEach(Mode.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)

                    switch mode {
                    case .single:
                        DatePicker("Day", selection: $day, in: ...today, displayedComponents: .date)
                            .datePickerStyle(.graphical)
                            .tint(Brand.yellow)
                    case .range:
                        VStack(spacing: 0) {
                            DatePicker("From", selection: $from, in: ...to, displayedComponents: .date)
                                .padding(.vertical, Spacing.s)
                            Divider()
                            DatePicker("To", selection: $to, in: from...today, displayedComponents: .date)
                                .padding(.vertical, Spacing.s)
                        }
                        .font(AppFont.medium(15))
                        .padding(.horizontal, Spacing.l)
                        .padding(.vertical, Spacing.s)
                        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                        .tint(Brand.yellow)

                        Text(spanText)
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.muted)
                    }
                }
                .padding(Spacing.l)
            }
            .background(Brand.canvas.ignoresSafeArea())
            .navigationTitle("Choose dates")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Show") {
                        onApply(mode == .single ? .custom(start: day, end: day) : .custom(start: from, end: to))
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
            .onAppear {
                if case .custom(let start, let end) = current {
                    if Calendar.current.isDate(start, inSameDayAs: end) {
                        mode = .single
                        day = start
                    } else {
                        mode = .range
                        from = start
                        to = end
                    }
                }
            }
        }
    }

    private var spanText: String {
        let days = (Calendar.current.dateComponents([.day], from: Calendar.current.startOfDay(for: from),
                                                     to: Calendar.current.startOfDay(for: to)).day ?? 0) + 1
        return "\(days) day\(days == 1 ? "" : "s") selected"
    }
}

private struct ShiftDayCard: View {
    let day: ShiftViewModel.Day

    private var title: String {
        if Calendar.current.isDateInToday(day.date) { return "Today" }
        if Calendar.current.isDateInYesterday(day.date) { return "Yesterday" }
        return day.date.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack {
                Text(title).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                Spacer()
                if let duration = day.duration {
                    StatusBadge(text: ShiftViewModel.duration(duration), color: Brand.info)
                } else if day.isOpen {
                    StatusBadge(text: Calendar.current.isDateInToday(day.date) ? "On shift" : "No pull-in",
                                color: Calendar.current.isDateInToday(day.date) ? Brand.success : Brand.warning)
                }
            }

            VStack(alignment: .leading, spacing: 0) {
                let breaks = day.breaks
                ForEach(Array(day.sessions.enumerated()), id: \.element.id) { index, session in
                    PullRow(type: .pullOut, event: session.pullOut, isLast: false)
                    PullRow(type: .pullIn, event: session.pullIn, isLast: index == day.sessions.count - 1)
                    if index < day.sessions.count - 1 {
                        Label(index < breaks.count ? "Break · \(ShiftViewModel.duration(breaks[index]))" : "Break",
                              systemImage: "cup.and.saucer.fill")
                            .font(AppFont.medium(12))
                            .foregroundStyle(Brand.muted)
                            .padding(.leading, 30)
                            .padding(.vertical, Spacing.xs)
                    }
                }
            }
            if day.sessions.count > 1 {
                Text("\(day.sessions.count) shifts · breaks not counted in hours")
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
            }

            if let miles = day.miles {
                Divider()
                Label("\(Int(miles)) mi on the odometer", systemImage: "gauge.with.dots.needle.33percent")
                    .font(AppFont.medium(13))
                    .foregroundStyle(Brand.slate)
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .shadow(color: .black.opacity(0.04), radius: 8, y: 2)
    }
}

/// One pull in a day card: dot on a timeline, time, place (opens in Maps), odometer.
private struct PullRow: View {
    let type: PullType
    let event: PullEvent?
    let isLast: Bool

    @Environment(\.openURL) private var openURL
    @State private var resolvedAddress: String?

    private var color: Color { type == .pullOut ? Brand.success : Brand.info }
    private var place: String? { event?.address ?? resolvedAddress }

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            VStack(spacing: 0) {
                Circle()
                    .fill(event == nil ? Brand.border : color)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().stroke(Brand.surface, lineWidth: 2))
                    .padding(.top, 4)
                if !isLast {
                    Rectangle().fill(Brand.border).frame(width: 2).frame(maxHeight: .infinity)
                }
            }
            .frame(width: 12)

            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline) {
                    Text(type.title.uppercased())
                        .font(AppFont.semibold(11))
                        .tracking(0.6)
                        .foregroundStyle(Brand.muted)
                    Spacer()
                    if let odometer = event?.odometer, !odometer.isEmpty {
                        Text("\(odometer) mi")
                            .font(AppFont.medium(12))
                            .monospacedDigit()
                            .foregroundStyle(Brand.muted)
                    }
                }
                if let event {
                    Text(event.time, format: .dateTime.hour().minute())
                        .font(AppFont.bold(18))
                        .foregroundStyle(Brand.ink)
                    if let coordinate = event.coordinate {
                        Button {
                            openURL(Self.mapsURL(coordinate, label: type.title))
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "mappin.circle.fill")
                                Text(place ?? String(format: "%.4f, %.4f", coordinate.latitude, coordinate.longitude))
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                            }
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.info)
                        }
                        .buttonStyle(.plain)
                        .accessibilityHint("Opens in Maps")
                    } else {
                        Text("Location not recorded")
                            .font(AppFont.regular(13))
                            .foregroundStyle(Brand.muted)
                    }
                } else {
                    Text("Not recorded")
                        .font(AppFont.medium(15))
                        .foregroundStyle(Brand.muted)
                }
            }
            .padding(.bottom, isLast ? 0 : Spacing.m)
        }
        .task(id: event?.id) {
            // Older rows have only coordinates: look the address up for display.
            guard event?.address == nil, let coordinate = event?.coordinate else { return }
            resolvedAddress = await Geocoder.address(for: coordinate)
        }
    }

    static func mapsURL(_ coordinate: CLLocationCoordinate2D, label: String) -> URL {
        var components = URLComponents(string: "https://maps.apple.com/")!
        components.queryItems = [
            URLQueryItem(name: "ll", value: "\(coordinate.latitude),\(coordinate.longitude)"),
            URLQueryItem(name: "q", value: label),
        ]
        return components.url!
    }
}
