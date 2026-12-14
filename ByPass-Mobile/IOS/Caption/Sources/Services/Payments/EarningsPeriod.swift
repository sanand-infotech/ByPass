import Foundation

enum EarningsPeriod: String, CaseIterable, Identifiable {
    case allTime
    case monthly
    case weekly
    case individualTrip

    var id: String { rawValue }

    var title: String {
        switch self {
        case .allTime: "All time"
        case .monthly: "This month"
        case .weekly: "This week"
        case .individualTrip: "Individual trip"
        }
    }

    func includes(
        _ trip: Trip,
        selectedTripId: Int64?,
        relativeTo date: Date = Date(),
        calendar: Calendar = .current
    ) -> Bool {
        if self == .individualTrip { return trip.id == selectedTripId }
        guard self != .allTime else { return true }
        guard let tripDate = PaymentDates.parseDate(trip.tripDate ?? trip.appointmentDate) else { return false }

        let component: Calendar.Component = self == .monthly ? .month : .weekOfYear
        guard let interval = calendar.dateInterval(of: component, for: date) else { return false }
        return interval.contains(tripDate)
    }
}
