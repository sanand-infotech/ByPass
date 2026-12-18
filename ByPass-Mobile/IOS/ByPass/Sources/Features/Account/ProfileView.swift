import SwiftUI

/// Driver profile: the details dispatch has on file, the assigned vehicles, and requests to update them.
struct ProfileView: View {
    @Environment(AuthService.self) private var auth
    @Environment(SupportViewModel.self) private var support: SupportViewModel?
    let user: DBUser

    @State private var requestField: ProfileField?
    @State private var toast = CopyToast()

    /// Items on file out of signature, the four photo documents and the vehicle details.
    private var onFileCount: Int {
        (user.needsSignature ? 0 : 1)
            + auth.documents.uploaded.count
            + (auth.documents.vehicleReview.isOnFile ? 1 : 0)
    }

    private var isActive: Bool { user.isActive ?? true }
    private var driver: DBDriver? { user.driverProfile }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                header
                if let support, !support.pendingRequests.isEmpty {
                    pendingBanner(support.pendingRequests.count)
                }
                contactCard
                personalCard
                vehiclesSection
                linksCard
                if let support, !support.requests.isEmpty {
                    requestsCard(support.requests)
                }
            }
            .padding(Spacing.l)
        }
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Driver profile")
        .navigationBarTitleDisplayMode(.inline)
        .task { if support?.isLoaded == false { await support?.load() } }
        .sheet(item: $requestField) { field in
            if let support {
                ProfileUpdateRequestView(support: support, user: user, initialField: field)
            }
        }
        .overlay(alignment: .bottom) {
            CopyToastView(toast: toast).animation(Motion.snappy, value: toast.tick)
        }
    }

    // MARK: Header

    private var header: some View {
        HStack(spacing: Spacing.l) {
            Text(initials)
                .font(AppFont.bold(26))
                .foregroundStyle(Brand.onYellow)
                .frame(width: 72, height: 72)
                .background(Brand.yellow, in: Circle())
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                Text(user.name ?? "Driver")
                    .font(AppFont.bold(21))
                    .foregroundStyle(Brand.ink)
                    .lineLimit(2)
                HStack(spacing: Spacing.s) {
                    StatusBadge(text: isActive ? "Active" : "Inactive", color: isActive ? Brand.success : Brand.danger)
                        .accessibilityIdentifier("profile-status")
                    if let id = user.driverId {
                        Text("Driver ID \(id)")
                            .font(AppFont.medium(12))
                            .foregroundStyle(Brand.muted)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func pendingBanner(_ count: Int) -> some View {
        Label("\(count) update\(count == 1 ? "" : "s") waiting for office approval", systemImage: "hourglass")
            .font(AppFont.semibold(13))
            .foregroundStyle(Brand.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Spacing.m)
            .background(Brand.warning.opacity(0.14), in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            .accessibilityIdentifier("profile-pending-banner")
    }

    // MARK: Details

    private var contactCard: some View {
        card(title: "CONTACT") {
            detailRow(.mobile, icon: "phone.fill", value: user.mobile)
            divider
            detailRow(.alternatePhone, icon: "phone.arrow.up.right.fill", value: driver?.alternatePhone,
                      emptyText: "Add a second number")
            divider
            detailRow(.email, icon: "envelope.fill", value: user.email)
        }
    }

    private var personalCard: some View {
        card(title: "PERSONAL") {
            detailRow(.name, icon: "person.fill", value: user.name)
            divider
            detailRow(.bloodGroup, icon: "drop.fill", value: driver?.bloodGroup)
            if let licence = driver?.licenseNo, !licence.isEmpty {
                divider
                staticRow(icon: "creditcard.fill", title: "Licence", value: [licence, driver?.licenseClass.map { "Class \($0)" }]
                    .compactMap { $0 }.joined(separator: " · "))
                if let expiry = driver?.licenseExpiryDate.flatMap { PaymentDates.parseDate($0) } {
                    divider
                    staticRow(icon: "calendar", title: "Licence expires",
                              value: expiry.formatted(date: .abbreviated, time: .omitted),
                              valueColor: expiry < Date() ? Brand.danger : Brand.ink)
                }
            }
            if support != nil {
                Button {
                    requestField = .name
                } label: {
                    Label("Request an update", systemImage: "square.and.pencil")
                        .font(AppFont.semibold(14))
                        .foregroundStyle(Brand.info)
                        .frame(maxWidth: .infinity, minHeight: 40)
                }
                .buttonStyle(.pressable)
                .padding(.top, Spacing.xs)
                .accessibilityIdentifier("profile-request-update")
            }
        }
    }

    private var divider: some View { Divider().overlay(Brand.border) }

    /// A detail the driver can ask to change: value, a pending request if any, and an edit button.
    private func detailRow(_ field: ProfileField, icon: String, value: String?, emptyText: String = "Not on file") -> some View {
        let pending = support?.pendingRequest(for: field)
        let hasValue = value?.isEmpty == false
        return HStack(alignment: .center, spacing: Spacing.m) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Brand.muted)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(field.title).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                Text(hasValue ? value! : emptyText)
                    .font(AppFont.medium(15))
                    .foregroundStyle(hasValue ? Brand.ink : Brand.muted)
                    .textSelection(.enabled)
                if let pending {
                    Text("Pending: \(pending.requestedValue)")
                        .font(AppFont.semibold(12))
                        .foregroundStyle(Brand.warning)
                }
            }
            Spacer(minLength: Spacing.s)
            if support != nil {
                Button {
                    requestField = field
                } label: {
                    Image(systemName: hasValue ? "pencil" : "plus")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(Brand.ink)
                        .frame(width: 32, height: 32)
                        .background(Brand.canvas, in: Circle())
                }
                .buttonStyle(.pressable)
                .accessibilityLabel(hasValue ? "Request a change to \(field.title)" : "Add \(field.title)")
                .accessibilityIdentifier("profile-edit-\(field.rawValue)")
            }
        }
        .padding(.vertical, Spacing.xs)
    }

    private func staticRow(icon: String, title: String, value: String, valueColor: Color = Brand.ink) -> some View {
        HStack(spacing: Spacing.m) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Brand.muted)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                Text(value).font(AppFont.medium(15)).foregroundStyle(valueColor)
            }
            Spacer()
        }
        .padding(.vertical, Spacing.xs)
    }

    // MARK: Vehicles

    @ViewBuilder
    private var vehiclesSection: some View {
        let vehicles = driver?.vehicles ?? []
        sectionTitle(vehicles.count > 1 ? "ASSIGNED VEHICLES" : "ASSIGNED VEHICLE")
        if vehicles.isEmpty {
            Text("No vehicle assigned. Dispatch assigns your vehicle.")
                .font(AppFont.regular(14))
                .foregroundStyle(Brand.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
                .card()
        } else {
            ForEach(vehicles) { vehicle in
                VehicleCard(vehicle: vehicle) { toast.copy($0, label: "VIN") }
            }
        }
    }

    // MARK: Links

    private var linksCard: some View {
        // No "Payment information" entry: payout details stay hidden until the app is wired to the portal's
        // payout-methods API (PaymentInformationView is not reachable). No unfinished screens in the store build.
        VStack(spacing: 0) {
            NavigationLink {
                MyDocumentsView(user: user)
            } label: {
                linkRow(icon: "folder.fill", title: "My Documents", subtitle: "Signature, licence, ID, registration and insurance",
                        trailing: "\(onFileCount)/\(DriverDocumentKind.allCases.count + 2)")
            }
            .accessibilityIdentifier("my-documents")
        }
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).stroke(Brand.border))
    }

    private func linkRow(icon: String, title: String, subtitle: String, trailing: String? = nil) -> some View {
        HStack(spacing: Spacing.m) {
            Image(systemName: icon)
                .foregroundStyle(Brand.onYellow)
                .frame(width: 34, height: 34)
                .background(Brand.yellow, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                Text(subtitle).font(AppFont.regular(12)).foregroundStyle(Brand.muted).lineLimit(1)
            }
            Spacer()
            if let trailing {
                Text(trailing).font(AppFont.semibold(13)).foregroundStyle(Brand.muted)
            }
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(Brand.muted)
        }
        .padding(Spacing.m)
        .contentShape(Rectangle())
    }

    // MARK: Requests

    private func requestsCard(_ requests: [ProfileChangeRequest]) -> some View {
        card(title: "UPDATE REQUESTS") {
            ForEach(Array(requests.prefix(6).enumerated()), id: \.element.id) { index, request in
                if index > 0 { divider }
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(request.field.title).font(AppFont.semibold(14)).foregroundStyle(Brand.ink)
                        Spacer()
                        StatusBadge(text: request.status.title, color: request.status.color)
                    }
                    Text("\(request.currentValue ?? "Not on file") → \(request.requestedValue)")
                        .font(AppFont.regular(13))
                        .foregroundStyle(Brand.slate)
                    Text(request.createdAt.formatted(date: .abbreviated, time: .shortened))
                        .font(AppFont.regular(11))
                        .foregroundStyle(Brand.muted)
                    if let note = request.resolutionNote, !note.isEmpty {
                        Text("Office: \(note)").font(AppFont.regular(12)).foregroundStyle(Brand.slate)
                    }
                }
                .padding(.vertical, Spacing.xs)
                .accessibilityElement(children: .combine)
            }
        }
        .accessibilityIdentifier("profile-requests")
    }

    // MARK: Helpers

    private func card<Content: View>(title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            Text(title).font(AppFont.semibold(11)).tracking(0.8).foregroundStyle(Brand.muted)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func sectionTitle(_ text: String) -> some View {
        Text(text).font(AppFont.semibold(11)).tracking(0.8).foregroundStyle(Brand.muted)
            .padding(.top, Spacing.xs)
    }

    private var initials: String {
        let parts = (user.name ?? "D").split(separator: " ").prefix(2)
        return parts.compactMap { $0.first }.map(String.init).joined().uppercased()
    }
}

/// An assigned vehicle with everything dispatch has on file.
struct VehicleCard: View {
    let vehicle: DBVehicle
    var onCopyVIN: (String) -> Void = { _ in }

    private var title: String {
        let text = [vehicle.year, vehicle.make, vehicle.model].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        return text.isEmpty ? "Model not on file" : text
    }

    private var facts: [(String, String)] {
        var rows: [(String, String)] = []
        func add(_ title: String, _ value: String?) {
            if let value, !value.trimmingCharacters(in: .whitespaces).isEmpty { rows.append((title, value)) }
        }
        add("Colour", vehicle.color)
        add("Capacity", vehicle.capacityType)
        add("Vehicle type", vehicle.masVehicleType)
        add("Group", vehicle.vehicleGroup)
        return rows
    }

    private var registrationExpiry: Date? { vehicle.expiration.flatMap { PaymentDates.parseDate($0) } }

    var body: some View {
        VStack(alignment: .leading, spacing: Spacing.m) {
            HStack(alignment: .top, spacing: Spacing.m) {
                Image(systemName: "car.side.fill")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Brand.onYellow)
                    .frame(width: 44, height: 44)
                    .background(Brand.yellow, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                    if let name = vehicle.name, !name.isEmpty {
                        Text(name).font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                    }
                }
                Spacer(minLength: Spacing.s)
                Text(vehicle.licensePlate ?? "No plate")
                    .font(AppFont.bold(14))
                    .monospaced()
                    .foregroundStyle(Brand.ink)
                    .padding(.horizontal, Spacing.s)
                    .padding(.vertical, 5)
                    .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).stroke(Brand.border))
                    .accessibilityLabel("Plate \(vehicle.licensePlate ?? "not on file")")
            }

            if !facts.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)],
                          alignment: .leading, spacing: Spacing.m) {
                    ForEach(facts, id: \.0) { fact in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(fact.0).font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                            Text(fact.1).font(AppFont.medium(14)).foregroundStyle(Brand.ink)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }

            if let expiry = registrationExpiry {
                let expired = expiry < Date()
                Label("Registration \(expired ? "expired" : "valid until") \(expiry.formatted(date: .abbreviated, time: .omitted))",
                      systemImage: expired ? "exclamationmark.triangle.fill" : "checkmark.seal.fill")
                    .font(AppFont.medium(13))
                    .foregroundStyle(expired ? Brand.danger : Brand.success)
            }

            if let vin = vehicle.vin, !vin.isEmpty {
                Button {
                    onCopyVIN(vin)
                } label: {
                    HStack {
                        Text("VIN").font(AppFont.regular(12)).foregroundStyle(Brand.muted)
                        Text(vin).font(AppFont.medium(13)).monospaced().foregroundStyle(Brand.ink).lineLimit(1).minimumScaleFactor(0.7)
                        Spacer()
                        Image(systemName: "doc.on.doc").font(.system(size: 12)).foregroundStyle(Brand.muted)
                    }
                    .padding(Spacing.s)
                    .background(Brand.canvas, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
                .buttonStyle(.pressable)
                .accessibilityLabel("Copy VIN \(vin)")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .accessibilityIdentifier("vehicle-\(vehicle.id)")
    }
}
