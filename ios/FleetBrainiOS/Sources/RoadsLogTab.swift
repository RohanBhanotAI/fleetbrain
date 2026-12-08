import SwiftUI

/// Tab 3: Modern Automotive & Clinical Bento Live Dashboard.
/// Features a live radial speedometer & GPS toggle, interactive street-layer chips,
/// 2x2 Bento KPI cards (Day Ring, CRA Mileage, Signal/Rail Friction, Shift Protection),
/// horizontal Cambridge & Ontario 511 live camera cards, and collapsible base/cloud settings.
struct RoadsLogTab: View {
    @ObservedObject var store: FleetStore
    @ObservedObject var location: LocationManager
    @Binding var showSetHome: Bool
    @State private var showSettings = false

    private let gridColumns = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12)
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    heroTelemetryCard
                    liveLayerToggleStrip
                    homeLocationCard
                    bentoKpiGrid
                    liveCamerasSection
                    settingsSection
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Dashboard")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task {
                            await store.refreshWeather()
                            await store.optimizeNow()
                        }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                            .fontWeight(.semibold)
                    }
                    .accessibilityLabel("Refresh live telemetry")
                }
            }
        }
    }

    // MARK: - 1. Hero Live Speedometer & GPS Telemetry Card

    private var heroTelemetryCard: some View {
        let speedFraction = min(1.0, max(0.03, Double(location.speedKmh) / 120.0))

        return VStack(spacing: 14) {
            HStack(spacing: 18) {
                // Automotive 240-degree Radial Speed Gauge
                ZStack {
                    Circle()
                        .trim(from: 0.16, to: 0.84)
                        .stroke(
                            Color.primary.opacity(0.08),
                            style: StrokeStyle(lineWidth: 10, lineCap: .round)
                        )
                        .rotationEffect(.degrees(90))

                    Circle()
                        .trim(from: 0.16, to: 0.16 + 0.68 * (location.isTracking ? speedFraction : 0.02))
                        .stroke(
                            location.isTracking ? FBTheme.brandTint : Color.secondary.opacity(0.35),
                            style: StrokeStyle(lineWidth: 10, lineCap: .round)
                        )
                        .rotationEffect(.degrees(90))
                        .animation(.easeOut(duration: 0.35), value: location.speedKmh)

                    VStack(spacing: 1) {
                        Text("\(location.speedKmh)")
                            .font(.system(size: 32, weight: .bold, design: .rounded).monospacedDigit())
                            .foregroundStyle(.primary)
                        Text("km/h")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                        Text(location.isTracking ? location.headingCardinal : "PAUSED")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(location.isTracking ? FBTheme.brandTint : .secondary)
                            .padding(.top, 2)
                    }
                }
                .frame(width: 112, height: 112)

                // Right Telemetry Column + Master Live GPS ON/OFF Button
                VStack(alignment: .leading, spacing: 10) {
                    Button {
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        location.toggleTracking()
                    } label: {
                        HStack(spacing: 8) {
                            Circle()
                                .fill(location.isTracking ? Color.green : Color.secondary.opacity(0.6))
                                .frame(width: 8, height: 8)
                            Text(location.isTracking ? "Live GPS ON" : "Turn GPS ON")
                                .font(.subheadline.weight(.bold))
                            Spacer()
                            Image(systemName: location.isTracking ? "location.fill" : "location.slash")
                                .font(.caption.weight(.bold))
                        }
                        .foregroundStyle(location.isTracking ? FBTheme.onBrand : .primary)
                        .padding(.horizontal, 14)
                        .frame(height: 44)
                        .background(
                            location.isTracking ? FBTheme.brandTint : Color(.tertiarySystemFill),
                            in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                        )
                    }
                    .buttonStyle(.plain)

                    if let wx = store.weather {
                        HStack(spacing: 6) {
                            Image(systemName: wx.sfSymbol)
                                .symbolRenderingMode(.hierarchical)
                                .foregroundStyle(FBTheme.brandTint)
                            Text(String(format: "%.1f°C · %@", wx.temperatureC, wx.conditionLabel))
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.primary)
                                .lineLimit(1)
                                .minimumScaleFactor(0.82)
                            Spacer(minLength: 4)
                            Text("\(wx.windKmh) km/h")
                                .font(.caption2.monospacedDigit())
                                .foregroundStyle(.secondary)
                                .fixedSize()
                        }
                    }

                    HStack(spacing: 6) {
                        Image(systemName: location.liveTrafficAlert != nil ? "exclamationmark.triangle.fill" : "waveform.path.ecg")
                            .font(.caption)
                            .foregroundStyle(location.liveTrafficAlert != nil ? FBTheme.critical : FBTheme.brandTint)
                        Text(
                            location.liveTrafficAlert
                            ?? location.activeSignalStatus
                            ?? (store.showAppleLiveTraffic ? "Live traffic & \(store.activeLayerCount) layers active" : "Tap layers below to enable traffic")
                        )
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    }
                }
            }
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    // MARK: - 2. Interactive Quick Live Layer Toggles Strip

    private var liveLayerToggleStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                layerChip(
                    title: "Live Traffic",
                    icon: "car.2.fill",
                    isOn: $store.showAppleLiveTraffic
                )
                layerChip(
                    title: "18 Signals",
                    icon: "light.beacon.max.fill",
                    isOn: $store.showTrafficLightsLayer
                )
                layerChip(
                    title: "5 Rail",
                    icon: "tram.fill",
                    isOn: $store.showRailCrossingsLayer
                )
                layerChip(
                    title: "School Zones",
                    icon: "figure.walk",
                    isOn: $store.showSchoolZonesLayer
                )
                layerChip(
                    title: "5 Cameras",
                    icon: "video.fill",
                    isOn: $store.showCamerasLayer
                )
            }
            .padding(.vertical, 2)
        }
    }

    private func layerChip(title: String, icon: String, isOn: Binding<Bool>) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            isOn.wrappedValue.toggle()
        } label: {
            HStack(spacing: 6) {
                Image(systemName: icon)
                    .font(.caption.weight(.semibold))
                Text(title)
                    .font(.caption.weight(.semibold))
            }
            .foregroundStyle(isOn.wrappedValue ? FBTheme.onBrand : .primary)
            .padding(.horizontal, 12)
            .frame(height: 36)
            .background(
                isOn.wrappedValue ? FBTheme.brandTint : Color(.secondarySystemGroupedBackground),
                in: Capsule()
            )
            .overlay(
                Capsule()
                    .strokeBorder(
                        isOn.wrappedValue ? Color.clear : Color.primary.opacity(0.08),
                        lineWidth: 1
                    )
            )
        }
        .buttonStyle(.plain)
    }

    // MARK: - 2.5. Prominent Home Starting Location Card

    private var homeLocationCard: some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            showSetHome = true
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "house.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(FBTheme.brandTint)
                    .frame(width: 38, height: 38)
                    .background(FBTheme.brandTint.opacity(0.14), in: Circle())

                VStack(alignment: .leading, spacing: 2) {
                    Text("Home Start Location")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text(store.depot.address)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                }

                Spacer()

                Text("Set Home")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(FBTheme.brandTint)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(FBTheme.brandTint.opacity(0.14), in: Capsule())
            }
            .padding(14)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    // MARK: - 3. 2x2 Modern Bento KPI Grid

    private var bentoKpiGrid: some View {
        let totalStops = max(1, store.stops.count)
        let completion = Double(store.completedCount) / Double(totalStops)
        let lights = store.activeRoute?.trafficLightsCount ?? 0
        let rails = store.activeRoute?.railCrossingsCount ?? 0
        let layerMin = store.activeRoute?.totalLayerDelayMin ?? 0.0
        let finishMin = store.activeRoute?.nodes.last?.arrivalMin

        return LazyVGrid(columns: gridColumns, spacing: 12) {
            // Card 1: Day Progress Ring
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("Day Progress")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Image(systemName: "checkmark.circle.fill")
                        .font(.subheadline)
                        .foregroundStyle(FBTheme.brandTint)
                }

                HStack(spacing: 12) {
                    ZStack {
                        Circle()
                            .stroke(Color.primary.opacity(0.08), lineWidth: 6)
                        Circle()
                            .trim(from: 0, to: max(0.04, completion))
                            .stroke(FBTheme.brandTint, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                        Text("\(Int((completion * 100).rounded()))%")
                            .font(.caption2.weight(.bold).monospacedDigit())
                    }
                    .frame(width: 46, height: 46)

                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(store.completedCount)/\(store.stops.count)")
                            .font(.title3.weight(.bold).monospacedDigit())
                        Text(finishMin != nil ? "End \(TimeFormatterUtil.clockString(minutesFromMidnight: finishMin!))" : "No visits yet")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))

            // Card 2: CRA Mileage & 1-Tap CSV Export
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("CRA Mileage")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    if !store.remainingNodes.isEmpty || store.completedCount > 0 {
                        ShareLink(
                            item: store.mileageCsvText(),
                            subject: Text("FleetBrain Daily Mileage Log")
                        ) {
                            Image(systemName: "square.and.arrow.up")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(FBTheme.brandTint)
                        }
                    } else {
                        Image(systemName: "dollarsign.circle.fill")
                            .font(.subheadline)
                            .foregroundStyle(FBTheme.brandTint)
                    }
                }

                Text(String(format: "$%.2f", store.totalReimbursementCad))
                    .font(.title2.weight(.bold).monospacedDigit())
                    .foregroundStyle(FBTheme.brandTint)

                Text(String(format: "%.1f km · $0.70/km", store.trackedKm))
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))

            // Card 3: Live Traffic Lights & Rail Engine
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("Street Friction")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Image(systemName: "light.beacon.max.fill")
                        .font(.subheadline)
                        .foregroundStyle(FBTheme.caution)
                }

                Text(String(format: "+%.1f min", layerMin))
                    .font(.title2.weight(.bold).monospacedDigit())
                    .foregroundStyle(.primary)

                Text("\(lights) lights · \(rails) rail crossings")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))

            // Card 4: Shift Protection & EV Health
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("Shift & Lunch")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Image(systemName: "fork.knife.circle.fill")
                        .font(.subheadline)
                        .foregroundStyle(FBTheme.brandTint)
                }

                Text(store.lunchBreakEnabled
                     ? (store.activeRoute?.lunchBreakAtMin.map { TimeFormatterUtil.clockString(minutesFromMidnight: Double($0)) } ?? "Protected")
                     : "Lunch Off")
                    .font(.title3.weight(.bold).monospacedDigit())
                    .foregroundStyle(.primary)

                Text(String(format: "GPS %.2f km · %d%% Batt", location.odometerKm, Int(store.vehicle.currentBatteryPct)))
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
    }

    // MARK: - 4. Horizontal Live Traffic Cameras Carousel

    private var liveCamerasSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Live Cambridge Cameras")
                    .font(.headline)
                Spacer()
                Text("Hwy 401 & 8")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 12) {
                    // Featured GodsView Cambridge Camera Wall Card
                    if let gvUrl = URL(string: RouteEngine.godsViewCambridgeUrl) {
                        Link(destination: gvUrl) {
                            VStack(alignment: .leading, spacing: 10) {
                                HStack {
                                    Image(systemName: "camera.viewfinder")
                                        .font(.headline)
                                        .foregroundStyle(FBTheme.onBrand)
                                    Spacer()
                                    Text("LIVE WALL")
                                        .font(.system(size: 10, weight: .bold))
                                        .foregroundStyle(FBTheme.onBrand.opacity(0.9))
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 3)
                                        .background(Color.white.opacity(0.18), in: Capsule())
                                }

                                Spacer()

                                Text("Cambridge Wall")
                                    .font(.subheadline.weight(.bold))
                                    .foregroundStyle(FBTheme.onBrand)
                                    .lineLimit(1)
                                Text("All street & highway feeds")
                                    .font(.caption2)
                                    .foregroundStyle(FBTheme.onBrand.opacity(0.85))
                                    .lineLimit(1)
                            }
                            .padding(14)
                            .frame(width: 184, height: 118, alignment: .leading)
                            .background(FBTheme.brandTint, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                        }
                    }

                    // Ontario 511 MTO Corridor Camera Cards
                    ForEach(store.cameras) { cam in
                        if let url = URL(string: cam.liveViewerUrl) {
                            Link(destination: url) {
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        Text(cam.highway)
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(FBTheme.brandTint)
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 3)
                                            .background(FBTheme.brandTint.opacity(0.14), in: Capsule())
                                        Spacer()
                                        Circle()
                                            .fill(Color.green)
                                            .frame(width: 7, height: 7)
                                    }

                                    Spacer(minLength: 4)

                                    Text(
                                        cam.name
                                            .replacingOccurrences(of: "Hwy 401 at ", with: "")
                                            .replacingOccurrences(of: "Hwy 8 at ", with: "")
                                    )
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Color(.label))
                                    .lineLimit(2)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .multilineTextAlignment(.leading)

                                    Text(cam.direction)
                                        .font(.caption2)
                                        .foregroundStyle(Color(.secondaryLabel))
                                        .lineLimit(1)
                                }
                                .padding(14)
                                .frame(width: 184, height: 118, alignment: .leading)
                                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: - 5. Base, Lunch & Cloud API Settings Card

    private var settingsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                withAnimation(.easeInOut(duration: 0.22)) {
                    showSettings.toggle()
                }
            } label: {
                HStack {
                    Label("Base, Lunch & Cloud Sync", systemImage: "slider.horizontal.3")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                    Spacer()
                    Image(systemName: showSettings ? "chevron.up" : "chevron.down")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
            }
            .buttonStyle(.plain)

            if showSettings {
                Divider()

                Toggle("Protect 30m Lunch Break", isOn: Binding(
                    get: { store.lunchBreakEnabled },
                    set: { enabled in Task { await store.toggleLunchBreak(enabled) } }
                ))
                .font(.subheadline)
                .tint(FBTheme.brandTint)

                Divider()

                VStack(alignment: .leading, spacing: 6) {
                    Text("FleetBrain Cloud API")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    TextField("https://your-amplify-app.amplifyapp.com", text: $store.apiBaseURL)
                        .textFieldStyle(.roundedBorder)
                        .font(.footnote.monospaced())
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                }

                HStack {
                    Text("Apple CarPlay Scene")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Text("Live Sync Ready")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(FBTheme.brandTint)
                }

                if let account = AuthManager.shared.user {
                    Divider()

                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Signed In")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Text(account.email)
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.primary)
                        }
                        Spacer()
                        Button(role: .destructive) {
                            Task {
                                await AuthManager.shared.signOut(apiBaseURL: store.apiBaseURL)
                            }
                        } label: {
                            Text("Sign Out")
                                .font(.caption.weight(.bold))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(FBTheme.critical.opacity(0.12), in: Capsule())
                        }
                    }
                }
            }
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }
}
