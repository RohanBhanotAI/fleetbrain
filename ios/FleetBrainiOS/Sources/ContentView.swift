import SwiftUI

enum AppTab: Hashable {
    case drive
    case schedule
    case roads
}

struct ContentView: View {
    @ObservedObject var auth = AuthManager.shared
    @ObservedObject var store = FleetStore.shared
    @ObservedObject var location = FleetStore.shared.locationManager

    @State private var selectedTab: AppTab = ProcessInfo.processInfo.arguments.contains("-dashboard") ? .roads : .drive
    @State private var showAddVisit = false
    @State private var showSetHome = false

    var body: some View {
        Group {
            if auth.isCheckingSession {
                VStack(spacing: 12) {
                    ProgressView()
                        .tint(FBTheme.brandTint)
                    Text("Verifying session...")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(.systemGroupedBackground))
            } else if !auth.isAuthenticated {
                LoginView(auth: auth, store: store)
            } else {
                TabView(selection: $selectedTab) {
                    DriveMapTab(
                        store: store,
                        location: location,
                        showAddVisit: $showAddVisit,
                        showSetHome: $showSetHome,
                        selectedTab: $selectedTab
                    )
                    .tabItem {
                        Label("Drive", systemImage: "map.fill")
                    }
                    .tag(AppTab.drive)

                    ScheduleTab(
                        store: store,
                        showAddVisit: $showAddVisit,
                        showSetHome: $showSetHome
                    )
                    .tabItem {
                        Label("Schedule", systemImage: "list.bullet.rectangle.portrait")
                    }
                    .badge(store.remainingNodes.count)
                    .tag(AppTab.schedule)

                    RoadsLogTab(
                        store: store,
                        location: location,
                        showSetHome: $showSetHome
                    )
                    .tabItem {
                        Label("Dashboard", systemImage: "gauge.with.dots.needle.67percent")
                    }
                    .tag(AppTab.roads)
                }
                .tint(FBTheme.brandTint)
                .sheet(isPresented: $showAddVisit) {
                    AddVisitSheet(store: store)
                }
                .sheet(isPresented: $showSetHome) {
                    SetHomeLocationSheet(store: store, location: location)
                }
                .task {
                    await store.bootstrap()
                }
            }
        }
        .task {
            await auth.verifySessionOnLaunch(apiBaseURL: store.apiBaseURL)
        }
    }
}

/// Dedicated native iOS Sheet to set your Home Starting Location
/// via 1-tap Current GPS Location OR Apple Maps Address Autocomplete.
struct SetHomeLocationSheet: View {
    @ObservedObject var store: FleetStore
    @ObservedObject var location: LocationManager
    @Environment(\.dismiss) private var dismiss
    @StateObject private var search = AddressSearchService()
    @State private var isLocating = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 12) {
                        Image(systemName: "house.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(FBTheme.brandTint)
                            .frame(width: 34, height: 34)
                            .background(FBTheme.brandTint.opacity(0.14), in: Circle())

                        VStack(alignment: .leading, spacing: 2) {
                            Text("Current Home Start")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Text(store.depot.address)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.primary)
                        }
                    }
                    .padding(.vertical, 2)

                    Button {
                        isLocating = true
                        Task {
                            let ok = await store.setHomeFromCurrentLocation()
                            isLocating = false
                            if ok { dismiss() }
                        }
                    } label: {
                        HStack(spacing: 10) {
                            if isLocating {
                                ProgressView()
                                    .tint(FBTheme.onBrand)
                            } else {
                                Image(systemName: "location.fill")
                                    .font(.subheadline.weight(.semibold))
                            }
                            Text(isLocating ? "Getting Current Location..." : "Use My Current Location as Home")
                                .font(.subheadline.weight(.bold))
                            Spacer()
                        }
                        .foregroundStyle(FBTheme.onBrand)
                        .padding(.horizontal, 14)
                        .frame(height: 46)
                        .background(FBTheme.brandTint, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .disabled(isLocating)
                    .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                } header: {
                    Text("Start & End Every Route Here")
                }

                Section {
                    TextField("Type your home street address...", text: $search.query)
                        .textContentType(.fullStreetAddress)
                        .autocorrectionDisabled()

                    ForEach(search.suggestions, id: \.self) { item in
                        Button {
                            Task {
                                if let resolved = await search.resolve(item) {
                                    await store.updateDepot(from: resolved)
                                    dismiss()
                                }
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.title)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.primary)
                                if !item.subtitle.isEmpty {
                                    Text(item.subtitle)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.vertical, 2)
                        }
                    }
                } header: {
                    Text("Or Search Home Address")
                } footer: {
                    Text("Your routes always start from Home and return Home at the end of the day.")
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Set Home Location")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }
}

// MARK: - Native Apple Maps Address Autocomplete Sheet

struct AddVisitSheet: View {
    @ObservedObject var store: FleetStore
    @StateObject private var search = AddressSearchService()
    @Environment(\.dismiss) private var dismiss

    @State private var selectedAddress: ResolvedAddress?
    @State private var visitLabel = ""
    @State private var durationMin = 30
    @State private var earliestHour = 9
    @State private var latestHour = 15
    @State private var isPriority = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(.secondary)
                        TextField("Search street address...", text: $search.query)
                            .autocorrectionDisabled()
                        if search.isResolving {
                            ProgressView()
                        } else if !search.query.isEmpty {
                            Button {
                                search.query = ""
                                selectedAddress = nil
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .foregroundStyle(.tertiary)
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    if let picked = selectedAddress {
                        HStack(spacing: 10) {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(FBTheme.brandTint)
                            Text(picked.address)
                                .font(.footnote)
                                .foregroundStyle(.primary)
                        }
                    }

                    ForEach(search.suggestions, id: \.self) { item in
                        Button {
                            Task {
                                if let resolved = await search.resolve(item) {
                                    selectedAddress = resolved
                                    search.query = resolved.title
                                    search.suggestions = []
                                }
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.title)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.primary)
                                if !item.subtitle.isEmpty {
                                    Text(item.subtitle)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.vertical, 2)
                        }
                    }
                } header: {
                    Text("Address")
                }

                Section {
                    TextField("Visit label (e.g. Visit 1)", text: $visitLabel)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Visit Length")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Picker("Visit Length", selection: $durationMin) {
                            Text("15m").tag(15)
                            Text("20m").tag(20)
                            Text("30m").tag(30)
                            Text("45m").tag(45)
                            Text("60m").tag(60)
                        }
                        .pickerStyle(.segmented)
                    }
                    .padding(.vertical, 2)

                    Picker("Earliest Arrival", selection: $earliestHour) {
                        ForEach(7..<18, id: \.self) { h in
                            Text(TimeFormatterUtil.clockString(minutesFromMidnight: Double(h * 60)))
                                .tag(h)
                        }
                    }
                    Picker("Latest Arrival", selection: $latestHour) {
                        ForEach(9..<21, id: \.self) { h in
                            Text(TimeFormatterUtil.clockString(minutesFromMidnight: Double(h * 60)))
                                .tag(h)
                        }
                    }
                    Toggle("Priority Time Window", isOn: $isPriority)
                        .tint(FBTheme.brandTint)
                } header: {
                    Text("Details")
                } footer: {
                    Text("Privacy tip: use anonymous labels like Visit 1 or Visit 2 rather than patient full names.")
                }
            }
            .navigationTitle("Add Visit")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        guard let addr = selectedAddress else { return }
                        Task {
                            await store.addVisit(
                                from: addr,
                                label: visitLabel,
                                durationMin: durationMin,
                                windowStartMin: earliestHour * 60,
                                windowEndMin: max(earliestHour + 1, latestHour) * 60,
                                isPriority: isPriority
                            )
                            dismiss()
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(selectedAddress == nil)
                }
            }
            .onAppear {
                search.updateBias(center: store.depot.coordinate)
            }
        }
    }
}
