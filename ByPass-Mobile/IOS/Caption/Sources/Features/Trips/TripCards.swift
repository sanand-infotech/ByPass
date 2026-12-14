import SwiftUI
import UIKit

// Building blocks of the Trips tab: summary header, filter bar, upcoming and completed trip cards,
// copyable addresses and the distance / earnings strip.

// MARK: - Trip figures

/// Distance figures of a trip, summed over the legs that were planned or driven.
struct TripDistance: Equatable {
    /// Measured from the GPS route recorded between pickup and drop-off. Nil when nothing was recorded.
    let actualMiles: Double?
    /// Planned distance stored on the trip by dispatch. Nil when not set.
    let plannedMiles: Double?

    init(_ trip: Trip) {
        var legs = [trip.mileage.pickup]
        if trip.isRoundTrip { legs.append(trip.mileage.returnLeg) }
        let actual = legs.reduce(0) { $0 + $1.milesCovered }
        let planned = legs.reduce(0) { $0 + $1.miles }
        actualMiles = actual > 0 ? actual : nil
        plannedMiles = planned > 0 ? planned : nil
    }

    /// Driven minus planned, when both are known.
    var difference: Double? {
        guard let actualMiles, let plannedMiles else { return nil }
        return actualMiles - plannedMiles
    }

    static func text(_ miles: Double?) -> String {
        guard let miles else { return "—" }
        return miles.formatted(.number.precision(.fractionLength(1))) + " mi"
    }
}

/// What the earnings column shows for one trip. Built from the earnings engine by the screen.
struct TripEarningsDisplay: Equatable {
    /// Nil when it cannot be worked out (no pay rate set up for this trip).
    let amount: Double?
    let currency: String
    /// "Paid", "Confirmed", "Estimate", "No pay rate", …
    let caption: String
    /// The office has settled or confirmed the figure.
    let isConfirmed: Bool

    var amountText: String {
        guard let amount else { return "—" }
        return amount.formatted(.currency(code: currency.isEmpty ? "USD" : currency))
    }
}

extension TripEarningsViewModel {
    /// What the earnings column shows: the office's settled figure first, then the on-device estimate
    /// from the org's pay rates, otherwise why there is no figure.
    func display(for trip: Trip) -> TripEarningsDisplay? {
        let result = earnings(for: trip)
        if let line = result.confirmed {
            return TripEarningsDisplay(amount: line.netAmount, currency: result.currency,
                                       caption: result.paymentStatus, isConfirmed: true)
        }
        guard result.hasProfiles else {
            // Still loading the first time; afterwards the org simply has no pay rate for drivers.
            if lastSynced == nil && lastError == nil { return nil }
            return TripEarningsDisplay(amount: nil, currency: "USD", caption: "No pay rate", isConfirmed: false)
        }
        if result.isSkipped || !result.isBillable {
            return TripEarningsDisplay(amount: nil, currency: result.currency, caption: "Not payable", isConfirmed: false)
        }
        return TripEarningsDisplay(amount: result.headlineAmount, currency: result.currency,
                                   caption: "Estimate", isConfirmed: false)
    }
}

extension Trip {
    /// When the passenger was dropped off, for the completed card ("Dropped off 9:12 AM").
    var droppedOffAt: Date? {
        let raw = isRoundTrip ? (actualTime.returnLeg.drop ?? actualTime.pickup.drop) : actualTime.pickup.drop
        return raw.flatMap { BackendDate.parse($0) }
    }

    /// Drop-off line: the address, or the destination name when there is no address.
    var dropOffLine: String? {
        let address = dropOffAddress?.singleLine ?? ""
        return address.isEmpty ? destinationName : address
    }

    var pickupLine: String? {
        let address = pickUpAddress?.singleLine ?? ""
        return address.isEmpty ? nil : address
    }
}

// MARK: - Summary header

struct TripsSummaryHeader: View {
    let upcoming: Int
    let completed: Int
    /// Sum of driven miles over completed trips.
    let milesDriven: Double?
    /// Today's earnings text, when the earnings engine has figures.
    let earnedText: String?
    /// Opens the Earnings page from the Earned tile.
    var onEarned: (() -> Void)? = nil

    var body: some View {
        HStack(spacing: Spacing.s) {
            tile(value: "\(upcoming)", label: "Upcoming", icon: "clock", tint: Brand.warning)
            tile(value: "\(completed)", label: "Completed", icon: "checkmark.circle", tint: Brand.success)
            if let earnedText {
                if let onEarned {
                    Button(action: onEarned) {
                        tile(value: earnedText, label: "Earned", icon: "dollarsign.circle", tint: Brand.info, link: true)
                    }
                    .buttonStyle(.pressable)
                    .accessibilityIdentifier("trips-earned-header")
                    .accessibilityHint("Opens Earnings")
                } else {
                    tile(value: earnedText, label: "Earned", icon: "dollarsign.circle", tint: Brand.info)
                }
            } else {
                tile(value: TripDistance.text(milesDriven), label: "Driven", icon: "road.lanes", tint: Brand.info)
            }
        }
    }

    private func tile(value: String, label: String, icon: String, tint: Color, link: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Image(systemName: icon)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(tint)
                Text(label)
                    .font(AppFont.medium(12))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
                if link {
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundStyle(Brand.muted)
                }
            }
            Text(value)
                .font(AppFont.bold(20))
                .foregroundStyle(Brand.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .contentTransition(.numericText())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Spacing.m)
        .padding(.vertical, 10)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Filter bar

struct TripsFilterBar<Filter: Hashable & Identifiable>: View {
    let filters: [Filter]
    @Binding var selection: Filter
    let title: (Filter) -> String
    let count: (Filter) -> Int
    @Namespace private var indicator

    var body: some View {
        HStack(spacing: 4) {
            ForEach(filters) { filter in
                let selected = filter == selection
                Button {
                    withAnimation(Motion.snappy) { selection = filter }
                } label: {
                    HStack(spacing: 6) {
                        Text(title(filter))
                            .font(AppFont.semibold(14))
                        Text("\(count(filter))")
                            .font(AppFont.semibold(12))
                            .monospacedDigit()
                            .padding(.horizontal, 7)
                            .padding(.vertical, 1)
                            .background(selected ? Brand.onYellow.opacity(0.12) : Brand.border, in: Capsule())
                    }
                    .foregroundStyle(selected ? Brand.onYellow : Brand.muted)
                    .frame(maxWidth: .infinity, minHeight: 40)
                    .background {
                        if selected {
                            Capsule()
                                .fill(Brand.yellow)
                                .matchedGeometryEffect(id: "selected", in: indicator)
                        }
                    }
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(title(filter)), \(count(filter)) trips")
                .accessibilityAddTraits(selected ? .isSelected : [])
                .accessibilityIdentifier("filter-\(title(filter))")
            }
        }
        .padding(4)
        .background(Brand.surface, in: Capsule())
        .sensoryFeedback(.selection, trigger: selection)
    }
}

// MARK: - Section header

struct TripsSectionHeader: View {
    let title: String
    let count: Int

    var body: some View {
        HStack(spacing: Spacing.s) {
            Text(title.uppercased())
                .font(AppFont.semibold(12))
                .tracking(0.8)
                .foregroundStyle(Brand.muted)
            Text("\(count)")
                .font(AppFont.semibold(12))
                .foregroundStyle(Brand.muted)
            Spacer()
        }
        .padding(.top, Spacing.s)
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - Upcoming card

struct UpcomingTripCard: View {
    @Environment(TripsViewModel.self) private var tripsModel: TripsViewModel?
    let trip: Trip
    /// The next trip to run: highlighted.
    var isNext = false

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            VStack(alignment: .leading, spacing: 2) {
                Text(trip.pickupTimeText)
                    .font(AppFont.bold(16))
                    .foregroundStyle(Brand.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if let day = trip.laterDayText {
                    Text(day)
                        .font(AppFont.medium(12))
                        .foregroundStyle(Brand.info)
                }
            }
            .frame(width: 80, alignment: .leading)

            VStack(alignment: .leading, spacing: Spacing.s) {
                if trip.isRoundTrip { RoundTripBadge(trip: trip) }
                HStack(alignment: .firstTextBaseline) {
                    Text(trip.passengerName)
                        .font(AppFont.semibold(16))
                        .foregroundStyle(Brand.ink)
                        .lineLimit(1)
                    Spacer(minLength: Spacing.s)
                    if let status = trip.tripStatus {
                        StatusBadge(text: status.title, color: status.color)
                    }
                }
                VStack(alignment: .leading, spacing: 4) {
                    stopLine(color: Brand.success, text: trip.pickUpAddress?.street ?? "Pickup address missing")
                    stopLine(color: Brand.danger, text: dropOffShort)
                    if let back = RoundTripLegs.returnDrop(of: trip, in: tripsModel?.trips ?? []) {
                        let street = back.street?.trimmingCharacters(in: .whitespaces) ?? ""
                        stopLine(color: Brand.info, text: "Return · " + (street.isEmpty ? (back.singleLine.isEmpty ? "address missing" : back.singleLine) : street))
                    }
                }
                if trip.wheelChair == true {
                    HStack(spacing: 6) { tag("Wheelchair", icon: "figure.roll") }
                }
            }
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .stroke(isNext ? Brand.yellow : Brand.border, lineWidth: isNext ? 1.5 : 1)
        )
        .overlay(alignment: .topLeading) {
            if isNext {
                Text("NEXT UP")
                    .font(AppFont.bold(10))
                    .tracking(0.6)
                    .foregroundStyle(Brand.onYellow)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Brand.yellow, in: Capsule())
                    .offset(x: Spacing.l, y: -9)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the trip")
    }

    private var dropOffShort: String {
        let street = trip.dropOffAddress?.street?.trimmingCharacters(in: .whitespaces) ?? ""
        switch (trip.destinationName?.isEmpty == false ? trip.destinationName : nil, street.isEmpty ? nil : street) {
        case let (name?, street?): return "\(name) · \(street)"
        case let (name?, nil): return name
        case let (nil, street?): return street
        default: return "Drop-off address missing"
        }
    }

    private func stopLine(color: Color, text: String) -> some View {
        HStack(spacing: Spacing.s) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(text)
                .font(AppFont.regular(13))
                .foregroundStyle(Brand.slate)
                .lineLimit(1)
        }
    }

    private func tag(_ text: String, icon: String) -> some View {
        Label(text, systemImage: icon)
            .font(AppFont.medium(11))
            .foregroundStyle(Brand.slate)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Brand.canvas, in: Capsule())
    }
}

// MARK: - Completed card

struct CompletedTripCard: View {
    @Environment(TripsViewModel.self) private var tripsModel: TripsViewModel?
    let trip: Trip
    let earnings: TripEarningsDisplay?
    let onCopy: (String) -> Void
    /// Opens this trip's earnings and settlement page from the Earnings figure.
    var onEarnings: (() -> Void)? = nil

    private var cancelled: Bool { trip.tripStatus == .cancelled }

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            header
            Divider().overlay(Brand.border)
            VStack(alignment: .leading, spacing: 0) {
                CopyableStop(kind: .pickup, address: trip.pickupLine, onCopy: onCopy)
                Rectangle()
                    .fill(Brand.border)
                    .frame(width: 2, height: 12)
                    .padding(.leading, 11)
                CopyableStop(kind: .dropOff, title: trip.destinationName, address: trip.dropOffLine, onCopy: onCopy)
                if let back = RoundTripLegs.returnDrop(of: trip, in: tripsModel?.trips ?? []) {
                    Rectangle().fill(Brand.border).frame(width: 2, height: 12).padding(.leading, 11)
                    CopyableStop(kind: .returnDrop, title: "Back to pickup", address: back.singleLine.isEmpty ? nil : back.singleLine, onCopy: onCopy)
                }
            }
            TripFiguresStrip(distance: TripDistance(trip), earnings: earnings, cancelled: cancelled,
                             onEarnings: onEarnings, earningsId: "trip-earnings-\(trip.id)")
        }
        .padding(Spacing.l)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Brand.border))
    }

    private var header: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            Image(systemName: cancelled ? "xmark" : "checkmark")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 30, height: 30)
                .background(cancelled ? Brand.danger : Brand.success, in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(trip.passengerName)
                    .font(AppFont.semibold(16))
                    .foregroundStyle(Brand.ink)
                    .lineLimit(1)
                Text(subtitle)
                    .font(AppFont.regular(12))
                    .foregroundStyle(Brand.muted)
                    .lineLimit(1)
                if trip.isRoundTrip { RoundTripBadge(trip: trip) }
            }
            Spacer(minLength: Spacing.s)
            if let status = trip.tripStatus {
                StatusBadge(text: status.title, color: status.color)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var subtitle: String {
        var parts: [String] = []
        if let number = trip.uniqueTripNumber, !number.isEmpty { parts.append(number) }
        if let dropped = trip.droppedOffAt, !cancelled {
            parts.append("Dropped off \(dropped.formatted(date: .omitted, time: .shortened))")
        } else {
            parts.append("Pickup \(trip.pickupTimeText)")
        }
        return parts.joined(separator: " · ")
    }
}

/// One stop of a route with its own copy button.
struct CopyableStop: View {
    enum Kind {
        case pickup, dropOff, returnDrop
        var label: String {
            switch self {
            case .pickup: "Pickup"
            case .dropOff: "Drop-off"
            case .returnDrop: "Return drop-off"
            }
        }
        var color: Color {
            switch self {
            case .pickup: Brand.success
            case .dropOff: Brand.danger
            case .returnDrop: Brand.info
            }
        }
    }

    let kind: Kind
    var title: String?
    let address: String?
    let onCopy: (String) -> Void

    var body: some View {
        HStack(alignment: .top, spacing: Spacing.m) {
            ZStack {
                Circle().fill(kind.color.opacity(0.15)).frame(width: 24, height: 24)
                if kind == .pickup {
                    Circle().fill(kind.color).frame(width: 9, height: 9)
                } else {
                    RoundedRectangle(cornerRadius: 2).fill(kind.color).frame(width: 9, height: 9)
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(kind.label.uppercased())
                        .font(AppFont.semibold(11))
                        .tracking(0.6)
                        .foregroundStyle(Brand.muted)
                    if let title, !title.isEmpty, title != address {
                        Text("· \(title)")
                            .font(AppFont.medium(11))
                            .foregroundStyle(Brand.muted)
                            .lineLimit(1)
                    }
                }
                Text(address ?? "\(kind.label) address missing")
                    .font(AppFont.medium(14))
                    .foregroundStyle(address == nil ? Brand.muted : Brand.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: Spacing.s)
            if let address {
                Button {
                    onCopy(address)
                } label: {
                    Image(systemName: "doc.on.doc")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Brand.ink)
                        .frame(width: 36, height: 36)
                        .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.pressable)
                .accessibilityLabel("Copy \(kind.label.lowercased()) address")
                .accessibilityIdentifier("copy-\(kind == .pickup ? "pickup" : kind == .dropOff ? "dropoff" : "return")")
            }
        }
    }
}

/// Actual (GPS) distance, planned distance and earnings, side by side.
struct TripFiguresStrip: View {
    let distance: TripDistance
    let earnings: TripEarningsDisplay?
    var cancelled = false
    var onEarnings: (() -> Void)? = nil
    var earningsId = "trip-earnings"

    var body: some View {
        HStack(spacing: 0) {
            figure(
                title: "Actual",
                value: TripDistance.text(distance.actualMiles),
                caption: actualCaption,
                captionColor: actualCaptionColor
            )
            separator
            figure(title: "Planned", value: TripDistance.text(distance.plannedMiles), caption: "Dispatch")
            separator
            if let onEarnings {
                Button(action: onEarnings) { earningsFigure(link: true) }
                    .buttonStyle(.pressable)
                    .accessibilityIdentifier(earningsId)
                    .accessibilityHint("Opens earnings and settlement for this trip")
            } else {
                earningsFigure(link: false)
            }
        }
        .padding(.vertical, Spacing.m)
        .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func earningsFigure(link: Bool) -> some View {
        figure(
            title: link ? "Earnings ›" : "Earnings",
            value: earnings?.amountText ?? "—",
            caption: earnings?.caption ?? "Loading…",
            captionColor: earnings?.isConfirmed == true ? Brand.success : Brand.muted,
            emphasised: true
        )
        .contentShape(Rectangle())
    }

    private var actualCaption: String {
        if cancelled && distance.actualMiles == nil { return "Not driven" }
        guard let difference = distance.difference else { return distance.actualMiles == nil ? "No GPS route" : "GPS route" }
        if abs(difference) < 0.05 { return "As planned" }
        let sign = difference > 0 ? "+" : "−"
        return "\(sign)\(abs(difference).formatted(.number.precision(.fractionLength(1)))) mi"
    }

    private var actualCaptionColor: Color {
        guard let difference = distance.difference, abs(difference) >= 0.05 else { return Brand.muted }
        return difference > 0 ? Brand.warning : Brand.success
    }

    private var separator: some View {
        Rectangle().fill(Brand.border).frame(width: 1, height: 36)
    }

    private func figure(title: String, value: String, caption: String, captionColor: Color = Brand.muted, emphasised: Bool = false) -> some View {
        VStack(spacing: 2) {
            Text(title)
                .font(AppFont.medium(11))
                .foregroundStyle(Brand.muted)
            Text(value)
                .font(AppFont.bold(emphasised ? 17 : 16))
                .foregroundStyle(emphasised && value != "—" ? Brand.ink : Brand.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .monospacedDigit()
            Text(caption)
                .font(AppFont.medium(11))
                .foregroundStyle(captionColor)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 4)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Copy feedback

/// Copies text and shows a short confirmation at the bottom of the screen.
@MainActor
@Observable
final class CopyToast {
    private(set) var message: String?
    private(set) var tick = 0
    private var hideTask: Task<Void, Never>?

    func copy(_ text: String, label: String) {
        UIPasteboard.general.string = text
        message = "\(label) copied"
        tick += 1
        hideTask?.cancel()
        hideTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 1_600_000_000)
            guard !Task.isCancelled else { return }
            withAnimation(Motion.snappy) { self?.message = nil }
        }
    }
}

struct CopyToastView: View {
    let toast: CopyToast

    var body: some View {
        if let message = toast.message {
            Label(message, systemImage: "checkmark.circle.fill")
                .font(AppFont.semibold(14))
                .foregroundStyle(.white)
                .padding(.horizontal, Spacing.l)
                .padding(.vertical, Spacing.m)
                .background(Color(hex: 0x1F2937), in: Capsule())
                .padding(.bottom, Spacing.l)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .accessibilityAddTraits(.isStaticText)
                .id(toast.tick)
        }
    }
}

/// Stands out in the lists: round trips are the ones with a return leg.
struct RoundTripBadge: View {
    let trip: Trip

    var body: some View {
        Label(RoundTripLegs.isLegB(trip) ? "RETURN LEG" : "ROUND TRIP", systemImage: "arrow.triangle.2.circlepath")
            .font(AppFont.bold(10))
            .tracking(0.5)
            .foregroundStyle(Brand.info)
            .padding(.horizontal, 9)
            .padding(.vertical, 3)
            .background(Brand.info.opacity(0.16), in: Capsule())
            .accessibilityIdentifier("round-trip-badge")
    }
}
