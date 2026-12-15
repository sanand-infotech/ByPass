import SwiftUI

/// The Home bottom sheet. It follows the finger and settles at one of three heights:
/// - collapsed: a compact bar (today's count, next pickup, shift status)
/// - medium: the next trip
/// - expanded: the whole day, with details and quick actions for every trip
/// Drag anywhere on it while collapsed or medium; when expanded the list scrolls and
/// the header drags it back down.
struct TripsPanel: View {
    let trips: TripsViewModel
    var shift: ShiftViewModel?
    /// Keep room at the top for the online bar (only shown without shift tracking).
    var reserveTop: Bool = true
    var onPull: (PullType) -> Void = { _ in }
    /// Tapping the shift strip (outside its button) opens today's shift history.
    var onOpenShiftHistory: () -> Void = {}

    enum Detent: CaseIterable { case collapsed, medium, expanded }

    @State private var detent: Detent = TripsPanel.initialDetent

    /// `-panel collapsed|expanded` opens the sheet at that height, for screenshots.
    private static var initialDetent: Detent {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let index = args.firstIndex(of: "-panel"), args.indices.contains(index + 1) {
            switch args[index + 1] {
            case "collapsed": return .collapsed
            case "expanded": return .expanded
            default: break
            }
        }
        #endif
        return .medium
    }
    @State private var dragOffset: CGFloat = 0
    @State private var isDragging = false
    @State private var headerHeight: CGFloat = 132
    @State private var primaryHeight: CGFloat = 250
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var settle: Animation {
        reduceMotion ? .easeOut(duration: 0.2) : .interpolatingSpring(stiffness: 320, damping: 32)
    }

    var body: some View {
        GeometryReader { proxy in
            let heights = heights(available: proxy.size.height)
            let base = heights[detent] ?? 0
            let low = heights[.collapsed] ?? 0
            let high = heights[.expanded] ?? 0
            let height = Self.rubberBand(base - dragOffset, min: low, max: high)
            // Content fades in as the sheet rises past the bar.
            let reveal = min(1, max(0, (height - low) / 60))

            VStack(spacing: 0) {
                header
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { headerHeight = $0 }
                    .contentShape(Rectangle())
                    .gesture(drag(heights: heights))
                    .onTapGesture {
                        if detent == .collapsed { move(to: .medium) }
                    }

                ScrollView {
                    content
                        .padding(.horizontal, Spacing.l)
                        // Room to scroll the last card clear of the floating tab bar.
                        .padding(.bottom, 96)
                }
                .scrollDisabled(detent != .expanded || isDragging)
                .scrollIndicators(.hidden)
                .opacity(reveal)
                // Outside the expanded list, a drag anywhere moves the sheet.
                .gesture(drag(heights: heights), including: detent == .expanded ? .subviews : .all)
            }
            .frame(height: height, alignment: .top)
            .frame(maxWidth: .infinity)
            .background(Brand.canvas)
            .clipShape(UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous))
            .shadow(color: .black.opacity(0.14), radius: 18, y: -4)
            .frame(maxHeight: .infinity, alignment: .bottom)
            .sensoryFeedback(.selection, trigger: detent)
            .accessibilityAction(named: "Expand trips") { move(to: .expanded) }
            .accessibilityAction(named: "Collapse trips") { move(to: .collapsed) }
        }
    }

    // MARK: Geometry

    private func heights(available: CGFloat) -> [Detent: CGFloat] {
        let collapsed = headerHeight
        // Expanded leaves a strip of map (and the online bar, when there is one) above the sheet.
        let expanded = max(collapsed + 200, available - (reserveTop ? 104 : 56))
        let medium = min(max(collapsed + 120, headerHeight + primaryHeight + Spacing.l), available * 0.70, expanded)
        return [.collapsed: collapsed, .medium: medium, .expanded: expanded]
    }

    /// Past the first and last detent the sheet resists, like a native sheet.
    private static func rubberBand(_ value: CGFloat, min low: CGFloat, max high: CGFloat) -> CGFloat {
        if value < low { return low - (low - value) * 0.25 }
        if value > high { return high + (value - high) * 0.25 }
        return value
    }

    private func drag(heights: [Detent: CGFloat]) -> some Gesture {
        DragGesture(minimumDistance: 6, coordinateSpace: .global)
            .onChanged { value in
                isDragging = true
                dragOffset = value.translation.height
            }
            .onEnded { value in
                let base = heights[detent] ?? 0
                // Where the finger was heading, so a flick goes further than a slow drag.
                let projected = base - value.predictedEndTranslation.height
                let target = Detent.allCases.min {
                    abs((heights[$0] ?? 0) - projected) < abs((heights[$1] ?? 0) - projected)
                } ?? detent
                withAnimation(settle) {
                    detent = target
                    dragOffset = 0
                }
                isDragging = false
            }
    }

    private func move(to target: Detent) {
        withAnimation(settle) { detent = target }
    }

    // MARK: Header (always visible)

    private var header: some View {
        VStack(spacing: Spacing.m) {
            Capsule()
                .fill(Brand.muted.opacity(0.35))
                .frame(width: 40, height: 5)
                .padding(.top, Spacing.s)
                .accessibilityLabel("Trips panel")
                .accessibilityHint("Swipe up for all of today's trips")

            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Today").font(AppFont.bold(22)).foregroundStyle(Brand.ink)
                    Text(subtitle)
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.muted)
                        .lineLimit(1)
                        .contentTransition(.numericText())
                        .animation(Motion.snappy, value: subtitle)
                }
                Spacer()
                Button {
                    move(to: detent == .expanded ? .medium : .expanded)
                } label: {
                    Image(systemName: "chevron.up")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(Brand.ink)
                        .rotationEffect(.degrees(detent == .expanded ? 180 : 0))
                        .frame(width: 36, height: 36)
                        .background(Brand.surface, in: Circle())
                }
                .buttonStyle(.pressable)
                .accessibilityLabel(detent == .expanded ? "Show less" : "Show all trips")
            }

            if let shift {
                ShiftStrip(shift: shift, onPull: onPull, onOpen: onOpenShiftHistory)
            }
        }
        .padding(.horizontal, Spacing.l)
        .padding(.bottom, Spacing.m)
    }

    private var subtitle: String {
        guard case .loaded = trips.state else { return "Loading trips…" }
        if detent == .collapsed, let next = trips.next {
            return "Next \(next.pickupTimeText) · \(next.passengerName)"
        }
        let left = trips.upcoming.count
        let done = trips.done.filter { $0.tripStatus == .completed }.count
        return "\(left) left · \(done) done"
    }

    // MARK: Content

    private var content: some View {
        VStack(alignment: .leading, spacing: Spacing.l) {
            primary
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { primaryHeight = $0 }

            if case .loaded = trips.state, !trips.trips.isEmpty {
                dayStats
                if trips.upcoming.count > 1 {
                    section("Later today")
                    ForEach(Array(trips.upcoming.dropFirst().enumerated()), id: \.element.id) { index, trip in
                        TripTimelineCard(trip: trip, isLast: index == trips.upcoming.count - 2)
                    }
                }
                if !trips.done.isEmpty {
                    section("Finished")
                    ForEach(trips.done) { trip in
                        NavigationLink(value: trip) { TripRow(trip: trip).opacity(0.75) }
                            .buttonStyle(.pressable)
                    }
                }
            }
        }
        .animation(Motion.snappy, value: trips.upcoming.map(\.id))
    }

    @ViewBuilder
    private var primary: some View {
        switch trips.state {
        case .loading:
            SkeletonTripCard()
        case .failed(let message):
            VStack(alignment: .leading, spacing: Spacing.s) {
                Text(message).font(AppFont.regular(14)).foregroundStyle(Brand.muted)
                Button("Try again") { Task { await trips.load() } }
                    .font(AppFont.semibold(14))
                    .foregroundStyle(Brand.info)
            }
        case .loaded where trips.upcoming.isEmpty:
            PanelEmptyState(finished: trips.done.filter { $0.tripStatus == .completed }.count, hadTrips: !trips.trips.isEmpty)
        case .loaded:
            VStack(spacing: Spacing.s) {
                if let next = trips.next {
                    NextTripCard(trip: next)
                        .id(next.id)
                        .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity),
                                                removal: .move(edge: .leading).combined(with: .opacity)))
                }
                if detent == .medium && trips.trips.count > 1 {
                    Button {
                        move(to: .expanded)
                    } label: {
                        Label("Swipe up for all \(trips.trips.count) trips", systemImage: "chevron.compact.up")
                            .font(AppFont.medium(13))
                            .foregroundStyle(Brand.muted)
                            .frame(maxWidth: .infinity, minHeight: 32)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var dayStats: some View {
        let completed = trips.done.filter { $0.tripStatus == .completed }
        return HStack(spacing: Spacing.s) {
            // Each tile opens the trip it is about: the next to do, the latest finished, the last pickup.
            statLink(trips.next ?? trips.upcoming.first, "\(trips.upcoming.count)", "To do", Brand.warning, id: "stat-todo")
            statLink(completed.last, "\(completed.count)", "Done", Brand.success, id: "stat-done")
            statLink(trips.upcoming.last, trips.upcoming.last.map(\.pickupTimeText) ?? "—", "Last pickup", Brand.info, id: "stat-last-pickup")
        }
    }

    @ViewBuilder
    private func statLink(_ trip: Trip?, _ value: String, _ label: String, _ color: Color, id: String) -> some View {
        if let trip {
            NavigationLink(value: trip) { stat(value, label, color, link: true) }
                .buttonStyle(.pressable)
                .accessibilityIdentifier(id)
                .accessibilityHint("Opens the trip")
        } else {
            stat(value, label, color).accessibilityIdentifier(id)
        }
    }

    private func stat(_ value: String, _ label: String, _ color: Color, link: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .font(AppFont.bold(18))
                .foregroundStyle(Brand.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .contentTransition(.numericText())
            HStack(spacing: 4) {
                Circle().fill(color).frame(width: 6, height: 6)
                Text(label).font(AppFont.regular(12)).foregroundStyle(Brand.muted).lineLimit(1)
                if link {
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(Brand.muted)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Spacing.m)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func section(_ title: String) -> some View {
        Text(title)
            .font(AppFont.semibold(15))
            .foregroundStyle(Brand.ink)
            .padding(.top, Spacing.xs)
    }
}

// MARK: - Shift strip

/// Pull-out / pull-in control in the sheet header, always one tap away.
struct ShiftStrip: View {
    let shift: ShiftViewModel
    let onPull: (PullType) -> Void
    var onOpen: () -> Void = {}

    var body: some View {
        HStack(spacing: Spacing.m) {
            indicator
            VStack(alignment: .leading, spacing: 1) {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    Text(title(now: context.date))
                        .font(AppFont.semibold(14))
                        .foregroundStyle(Brand.ink)
                        .contentTransition(.numericText())
                }
                Text(detail)
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
            }
            Spacer(minLength: Spacing.s)
            action
        }
        .padding(.horizontal, Spacing.m)
        .padding(.vertical, Spacing.s + 2)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .animation(Motion.snappy, value: shift.status)
        // The whole strip opens today's shift history; the Pull out / Pull in button keeps its own tap.
        .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .onTapGesture(perform: onOpen)
        .accessibilityElement(children: .contain)
        .accessibilityAction(named: "Shift history", onOpen)
        .accessibilityIdentifier("shift-strip")
    }

    @ViewBuilder
    private var indicator: some View {
        switch shift.status {
        case .offShift:
            Image(systemName: "steeringwheel")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(Brand.muted)
                .frame(width: 28, height: 28)
        case .onShift:
            ZStack {
                PulseRings(color: Brand.success, size: 10, count: 2, period: 1.8)
                Circle().fill(Brand.success).frame(width: 10, height: 10)
            }
            .frame(width: 28, height: 28)
        case .onBreak:
            Image(systemName: "cup.and.saucer.fill")
                .font(.system(size: 17))
                .foregroundStyle(Brand.warning)
                .frame(width: 28, height: 28)
                .transition(.scale.combined(with: .opacity))
        }
    }

    private func title(now: Date) -> String {
        switch shift.status {
        case .offShift: "Not on shift"
        case .onShift(let since): "On shift · \(ShiftViewModel.duration(now.timeIntervalSince(since)))"
        case .onBreak(let since, _): "On break · \(ShiftViewModel.duration(now.timeIntervalSince(since)))"
        }
    }

    private var detail: String {
        switch shift.status {
        case .offShift:
            return "Pull out to start your day"
        case .onShift(let since):
            let place = shift.openPullOut?.address.map { " · \(Self.short($0))" } ?? ""
            return "Pulled out \(since.formatted(.dateTime.hour().minute()))\(place)"
        case .onBreak(let since, let worked):
            return "Pulled in \(since.formatted(.dateTime.hour().minute())) · \(ShiftViewModel.duration(worked)) worked today"
        }
    }

    @ViewBuilder
    private var action: some View {
        switch shift.status {
        case .offShift:
            pill("Pull out", filled: true) { onPull(.pullOut) }
        case .onShift:
            pill("Pull in", filled: false) { onPull(.pullIn) }
        case .onBreak:
            pill("Pull out", filled: true) { onPull(.pullOut) }
        }
    }

    private func pill(_ title: String, filled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(AppFont.semibold(13))
                .foregroundStyle(filled ? Brand.onYellow : Brand.ink)
                .padding(.horizontal, Spacing.m + 2)
                .frame(minHeight: 34)
                .background(filled ? Brand.yellow : Brand.canvas, in: Capsule())
                .overlay(Capsule().stroke(filled ? .clear : Brand.border, lineWidth: 1))
        }
        .buttonStyle(.pressable)
        .accessibilityHint(filled ? "Records your pull-out time and location" : "Records your pull-in time and location")
    }

    /// "1450 Market St, San Francisco, CA" → "1450 Market St".
    private static func short(_ address: String) -> String {
        address.split(separator: ",").first.map(String.init) ?? address
    }
}

// MARK: - Trip card for the expanded list

/// A trip on the day's timeline: time rail on the left, details and quick actions on the right.
struct TripTimelineCard: View {
    let trip: Trip
    var isLast = false

    @Environment(\.openURL) private var openURL

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            VStack(spacing: Spacing.xs) {
                Text(trip.pickupTimeText)
                    .font(AppFont.semibold(13))
                    .foregroundStyle(Brand.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if let day = trip.laterDayText {
                    Text(day).font(AppFont.medium(10)).foregroundStyle(Brand.info)
                }
                Circle()
                    .fill(trip.tripStatus?.color ?? Brand.muted)
                    .frame(width: 10, height: 10)
                    .overlay(Circle().stroke(Brand.canvas, lineWidth: 2))
                if !isLast {
                    Rectangle().fill(Brand.border).frame(width: 2).frame(maxHeight: .infinity)
                }
            }
            .frame(width: 62)

            VStack(alignment: .leading, spacing: Spacing.m) {
                NavigationLink(value: trip) {
                    VStack(alignment: .leading, spacing: Spacing.s) {
                        HStack {
                            Text(trip.passengerName)
                                .font(AppFont.semibold(16))
                                .foregroundStyle(Brand.ink)
                            Spacer()
                            if let status = trip.tripStatus {
                                StatusBadge(text: status.title, color: status.color)
                            }
                        }
                        RouteSummary(pickup: trip.pickUpAddress?.singleLine,
                                     dropoff: trip.dropOffAddress?.singleLine ?? trip.destinationName)
                        chips
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.pressable)

                HStack(spacing: Spacing.s) {
                    if let destination = TripDetailView.pickupDirections(for: trip) {
                        quickAction("Directions", "arrow.triangle.turn.up.right.diamond.fill") {
                            openURL(Directions.appleMapsURL(destination: destination))
                        }
                    }
                    if let digits = trip.passengers?.users?.mobile?.filter(\.isNumber), !digits.isEmpty,
                       let call = URL(string: "tel:\(digits)") {
                        quickAction("Call", "phone.fill") { openURL(call) }
                    }
                }
            }
            .padding(Spacing.m)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .padding(.bottom, Spacing.s)
        }
    }

    private var chips: some View {
        HStack(spacing: Spacing.xs) {
            if trip.wheelChair == true { chip("figure.roll", "Wheelchair") }
            if trip.isRoundTrip { chip("arrow.triangle.2.circlepath", "Round trip") }
            if let number = trip.uniqueTripNumber, !number.isEmpty { chip("number", number) }
        }
    }

    private func chip(_ icon: String, _ text: String) -> some View {
        Label(text, systemImage: icon)
            .font(AppFont.medium(11))
            .foregroundStyle(Brand.slate)
            .lineLimit(1)
            .padding(.horizontal, Spacing.s)
            .padding(.vertical, 3)
            .background(Brand.canvas, in: Capsule())
    }

    private func quickAction(_ title: String, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(AppFont.semibold(13))
                .foregroundStyle(Brand.ink)
                .frame(maxWidth: .infinity, minHeight: 36)
                .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.pressable)
    }
}
