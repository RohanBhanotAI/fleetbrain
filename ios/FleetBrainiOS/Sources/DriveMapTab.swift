import SwiftUI
import MapKit

/// Tab 1: Full-screen Apple MapKit 3D Driving Canvas + Minimal Floating Driving Dock.
/// Follows Apple HIG: 44pt+ touch targets, Dynamic Type, semantic materials, zero visual noise.
struct DriveMapTab: View {
    @ObservedObject var store: FleetStore
    @ObservedObject var location: LocationManager
    @Binding var showAddVisit: Bool
    @Binding var showSetHome: Bool
    @Binding var selectedTab: AppTab

    @State private var showLayersSheet = false
    @State private var cameraPosition: MapCameraPosition = .region(
        MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: 43.3601, longitude: -80.3127),
            span: MKCoordinateSpan(latitudeDelta: 0.085, longitudeDelta: 0.085)
        )
    )

    private var trafficSignals: [StreetIntelPoint] {
        RouteEngine.cambridgeIntelPoints.filter { $0.kind == .trafficSignal }
    }

    private var railCrossings: [StreetIntelPoint] {
        RouteEngine.cambridgeIntelPoints.filter { $0.kind == .railCrossing }
    }

    private var schoolZones: [StreetIntelPoint] {
        RouteEngine.cambridgeIntelPoints.filter { $0.kind == .schoolZone }
    }

    var body: some View {
        ZStack {
            Map(position: $cameraPosition) {
                UserAnnotation()

                // Home Starting Pin (tap to change Home location!)
                Annotation(store.depot.name, coordinate: store.depot.coordinate) {
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        showSetHome = true
                    } label: {
                        Image(systemName: "house.fill")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color(.systemBackground))
                            .frame(width: 32, height: 32)
                            .background(Color(.label), in: Circle())
                            .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 2))
                            .shadow(color: .black.opacity(0.24), radius: 5, y: 2)
                    }
                    .buttonStyle(.plain)
                }

                // Real Apple Maps Street-Following Route Polylines (MKDirections)
                ForEach(Array(store.roadPolylines.enumerated()), id: \.offset) { _, polyline in
                    MapPolyline(polyline)
                        .stroke(
                            FBTheme.brandTint,
                            style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round)
                        )
                }

                // Live Layer: Arterial Traffic Lights (subtle surgical markers)
                if store.showTrafficLightsLayer {
                    ForEach(trafficSignals, id: \.id) { sig in
                        Annotation("", coordinate: CLLocationCoordinate2D(latitude: sig.lat, longitude: sig.lng)) {
                            ZStack {
                                Circle()
                                    .fill(FBTheme.brandTint.opacity(0.22))
                                    .frame(width: 18, height: 18)
                                Circle()
                                    .fill(FBTheme.brandTint)
                                    .frame(width: 8, height: 8)
                                    .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 1.5))
                            }
                        }
                    }
                }

                // Live Layer: CP/CN Freight Rail Crossings
                if store.showRailCrossingsLayer {
                    ForEach(railCrossings, id: \.id) { rail in
                        Annotation("", coordinate: CLLocationCoordinate2D(latitude: rail.lat, longitude: rail.lng)) {
                            Image(systemName: "tram.fill")
                                .font(.system(size: 9, weight: .bold))
                                .foregroundStyle(Color(.systemBackground))
                                .frame(width: 22, height: 22)
                                .background(FBTheme.caution, in: Circle())
                                .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 1.5))
                                .shadow(color: .black.opacity(0.2), radius: 3, y: 1)
                        }
                    }
                }

                // Live Layer: School Zones (when toggled ON)
                if store.showSchoolZonesLayer {
                    ForEach(schoolZones, id: \.id) { school in
                        Annotation("", coordinate: CLLocationCoordinate2D(latitude: school.lat, longitude: school.lng)) {
                            Image(systemName: "figure.walk")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 22, height: 22)
                                .background(Color.indigo, in: Circle())
                                .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 1.5))
                                .shadow(color: .black.opacity(0.2), radius: 3, y: 1)
                        }
                    }
                }

                // Ordered Pending Visit Markers
                ForEach(Array(store.remainingNodes.enumerated()), id: \.element.id) { idx, node in
                    Annotation(node.label, coordinate: node.coordinate) {
                        ZStack {
                            Circle()
                                .fill(idx == 0 ? FBTheme.brandTint : Color(.label))
                                .frame(width: idx == 0 ? 34 : 28, height: idx == 0 ? 34 : 28)
                                .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 2.5))
                                .shadow(color: .black.opacity(0.24), radius: 5, y: 2)
                            Text("\(idx + 1)")
                                .font(.caption.weight(.bold).monospacedDigit())
                                .foregroundStyle(idx == 0 ? FBTheme.onBrand : Color(.systemBackground))
                        }
                    }
                }

                // Live Ontario 511 Highway Cameras
                if store.showCamerasLayer {
                    ForEach(store.cameras) { cam in
                        Annotation("", coordinate: cam.coordinate) {
                            HStack(spacing: 4) {
                                Image(systemName: "video.fill")
                                    .font(.caption2)
                                Text(cam.highway)
                                    .font(.caption2.weight(.semibold))
                            }
                            .foregroundStyle(.primary)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 5)
                            .background(.regularMaterial, in: Capsule())
                            .shadow(color: .black.opacity(0.14), radius: 4, y: 2)
                        }
                    }
                }
            }
            .mapStyle(.standard(elevation: .realistic, showsTraffic: store.showAppleLiveTraffic))
            .mapControls {
                MapCompass()
            }
            .ignoresSafeArea(edges: .top)

            // Safe-Area Overlay Controls (Top HUD + Bottom Driving Card)
            VStack(spacing: 0) {
                topHudBar
                    .padding(.horizontal, 16)
                    .padding(.top, 8)

                if let toast = store.toastMessage {
                    Text(toast)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color(.systemBackground))
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color(.label), in: Capsule())
                        .shadow(color: .black.opacity(0.16), radius: 8, y: 3)
                        .padding(.top, 10)
                        .transition(.opacity)
                }

                Spacer()

                bottomDrivingDeck
                    .padding(.horizontal, 16)
                    .padding(.bottom, 12)
            }
        }
        .sheet(isPresented: $showLayersSheet) {
            LiveLayersControlSheet(store: store, location: location)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .onAppear {
            recenterMap(animated: false)
        }
        .onChange(of: store.depot) { _, _ in
            recenterMap(animated: true, focusHome: true)
        }
    }

    // MARK: - Top Automotive Speed + Live Layers HUD

    private var topHudBar: some View {
        HStack(spacing: 8) {
            // Redesigned Live GPS Speedometer & Traffic Status Pill (1-tap toggles GPS ON/OFF)
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                location.toggleTracking()
            } label: {
                HStack(spacing: 8) {
                    ZStack {
                        Circle()
                            .fill(location.isTracking ? Color.green.opacity(0.24) : Color.secondary.opacity(0.18))
                            .frame(width: 22, height: 22)
                        Circle()
                            .fill(location.isTracking ? Color.green : Color.secondary)
                            .frame(width: 8, height: 8)
                    }

                    HStack(alignment: .firstTextBaseline, spacing: 3) {
                        Text("\(location.speedKmh)")
                            .font(.headline.weight(.bold).monospacedDigit())
                            .foregroundStyle(.primary)
                        Text("km/h")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }

                    Divider()
                        .frame(height: 16)

                    Text(location.isTracking ? location.headingCardinal : "GPS OFF")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(location.isTracking ? FBTheme.brandTint : .secondary)
                }
                .frame(minHeight: 44)
                .padding(.horizontal, 12)
                .background(.regularMaterial, in: Capsule())
                .overlay(
                    Capsule()
                        .strokeBorder(
                            location.isTracking ? FBTheme.brandTint.opacity(0.35) : Color.primary.opacity(0.08),
                            lineWidth: 1
                        )
                )
                .shadow(color: .black.opacity(0.12), radius: 8, y: 3)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(location.isTracking ? "Live GPS active at \(location.speedKmh) km/h. Tap to pause." : "GPS paused. Tap to turn on live GPS.")

            Spacer(minLength: 4)

            // Compact Live Weather Pill -> opens Live Dashboard
            if let wx = store.weather {
                Button {
                    selectedTab = .roads
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: wx.sfSymbol)
                            .symbolRenderingMode(.hierarchical)
                            .foregroundStyle(FBTheme.brandTint)
                        Text(String(format: "%.0f°", wx.temperatureC))
                            .font(.subheadline.weight(.semibold).monospacedDigit())
                            .foregroundStyle(.primary)
                    }
                    .frame(minHeight: 44)
                    .padding(.horizontal, 12)
                    .background(.regularMaterial, in: Capsule())
                    .shadow(color: .black.opacity(0.10), radius: 8, y: 3)
                }
                .buttonStyle(.plain)
            }

            // Live Layers Control Button (44x44 with active layer badge)
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                showLayersSheet = true
            } label: {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: "square.3.layers.3d")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(store.showAppleLiveTraffic ? FBTheme.brandTint : .primary)
                        .frame(width: 44, height: 44)
                        .background(.regularMaterial, in: Circle())
                        .shadow(color: .black.opacity(0.10), radius: 8, y: 3)

                    Text("\(store.activeLayerCount)")
                        .font(.system(size: 10, weight: .bold).monospacedDigit())
                        .foregroundStyle(FBTheme.onBrand)
                        .frame(width: 17, height: 17)
                        .background(FBTheme.brandTint, in: Circle())
                        .offset(x: 2, y: -2)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Live traffic and street layers")

            // Recenter Button (44x44)
            Button {
                recenterMap(animated: true)
            } label: {
                Image(systemName: "scope")
                    .font(.body.weight(.medium))
                    .foregroundStyle(.primary)
                    .frame(width: 44, height: 44)
                    .background(.regularMaterial, in: Circle())
                    .shadow(color: .black.opacity(0.10), radius: 8, y: 3)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Recenter map")
        }
    }

    // MARK: - Bottom Glanceable Driving Card

    @ViewBuilder
    private var bottomDrivingDeck: some View {
        if let next = store.nextStop {
            VStack(alignment: .leading, spacing: 14) {
                // Header: Destination Title + Tabular ETA (zero eyebrow kicker)
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(next.label)
                            .font(.title3.weight(.bold))
                            .foregroundStyle(.primary)
                            .lineLimit(1)
                        Text(store.addressFor(stopId: next.refId))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }

                    Spacer()

                    VStack(alignment: .trailing, spacing: 2) {
                        Text(TimeFormatterUtil.clockString(minutesFromMidnight: next.arrivalMin))
                            .font(.headline.monospacedDigit())
                            .foregroundStyle(next.lateMin > 0.5 ? FBTheme.critical : FBTheme.brandTint)
                        Text("\(store.durationFor(stopId: next.refId)) min visit")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }

                // Segmented Progress + CRA Mileage Line
                HStack(spacing: 10) {
                    ProgressView(
                        value: Double(store.completedCount),
                        total: Double(max(1, store.stops.count))
                    )
                    .tint(FBTheme.brandTint)

                    Text("\(store.remainingNodes.count) left")
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(.secondary)
                        .fixedSize()

                    Text("·")
                        .foregroundStyle(.tertiary)

                    Text(String(format: "%.1f km", store.trackedKm))
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(.secondary)
                        .fixedSize()
                }

                // Live Street Intelligence pill (signals, rail crossings, or live red-light wait)
                if let alert = location.liveTrafficAlert {
                    Label(alert, systemImage: "exclamationmark.triangle.fill")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(FBTheme.critical)
                        .lineLimit(1)
                } else if let sigWait = location.activeSignalStatus {
                    Label(sigWait, systemImage: "light.beacon.max.fill")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(FBTheme.caution)
                        .lineLimit(1)
                } else if let intel = next.legIntel, (intel.trafficLights > 0 || intel.railCrossings > 0) {
                    HStack(spacing: 6) {
                        Image(systemName: "waveform.path.ecg")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(FBTheme.brandTint)
                        Text(
                            intel.advisories.first
                            ?? "\(intel.trafficLights) \(intel.trafficLights == 1 ? "signal" : "signals") · \(intel.railCrossings) rail · +\(String(format: "%.1f", intel.totalLayerDelayMin))m"
                        )
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    }
                }

                // Primary Thumb Actions (48pt height, crystal-clear visual hierarchy)
                HStack(spacing: 10) {
                    Button {
                        store.navigateInAppleMaps(to: next)
                    } label: {
                        Label("Navigate", systemImage: "arrow.triangle.turn.up.right.diamond.fill")
                            .font(.headline)
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .background(FBTheme.brandTint, in: RoundedRectangle(cornerRadius: FBTheme.controlRadius))
                            .foregroundStyle(FBTheme.onBrand)
                    }
                    .buttonStyle(.plain)

                    Button {
                        Task { await store.markStop(next.refId, status: "delivered") }
                    } label: {
                        Label("Done", systemImage: "checkmark")
                            .font(.headline)
                            .frame(minWidth: 112, minHeight: 48)
                            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: FBTheme.controlRadius))
                            .foregroundStyle(.primary)
                    }
                    .buttonStyle(.plain)
                }

                // Quiet Mid-Day Recovery Row
                HStack {
                    Button {
                        Task { await store.adjustDelay(deltaMin: 15) }
                    } label: {
                        Label(
                            store.delayOffsetMin > 0 ? "Running +\(store.delayOffsetMin)m" : "+15m Late",
                            systemImage: "clock"
                        )
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(FBTheme.caution)
                    }

                    Spacer()

                    Button {
                        Task { await store.markStop(next.refId, status: "failed") }
                    } label: {
                        Text("Cancel Visit")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(FBTheme.critical)
                    }
                }
                .padding(.top, 2)
            }
            .padding(16)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: FBTheme.cardRadius))
            .shadow(color: .black.opacity(0.14), radius: 16, y: 6)
        } else {
            // Crisp First-Run Action Card That Teaches Immediately
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(store.stops.isEmpty ? "Plan Today's Visits" : "All Visits Complete")
                            .font(.headline)
                            .foregroundStyle(.primary)
                        Button {
                            showSetHome = true
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "house.fill")
                                    .font(.caption2)
                                Text("Home: \(store.depot.address)")
                                    .font(.footnote)
                                    .lineLimit(1)
                                Image(systemName: "chevron.right")
                                    .font(.system(size: 10, weight: .semibold))
                            }
                            .foregroundStyle(FBTheme.brandTint)
                        }
                        .buttonStyle(.plain)
                    }
                    Spacer()
                    Text(String(format: "$%.2f CRA", store.totalReimbursementCad))
                        .font(.footnote.weight(.semibold).monospacedDigit())
                        .foregroundStyle(FBTheme.brandTint)
                }

                HStack(spacing: 10) {
                    Button {
                        showAddVisit = true
                    } label: {
                        Label("Add Visit", systemImage: "plus")
                            .font(.headline)
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .background(FBTheme.brandTint, in: RoundedRectangle(cornerRadius: FBTheme.controlRadius))
                            .foregroundStyle(FBTheme.onBrand)
                    }
                    .buttonStyle(.plain)

                    Button {
                        selectedTab = .schedule
                    } label: {
                        Text("Schedule")
                            .font(.subheadline.weight(.semibold))
                            .frame(minWidth: 96, minHeight: 48)
                            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: FBTheme.controlRadius))
                            .foregroundStyle(.primary)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: FBTheme.cardRadius))
            .shadow(color: .black.opacity(0.14), radius: 16, y: 6)
        }
    }

    private func recenterMap(animated: Bool, focusHome: Bool = false) {
        let center = focusHome
            ? store.depot.coordinate
            : (location.currentLocation?.coordinate ?? store.depot.coordinate)
        let update = {
            cameraPosition = .region(
                MKCoordinateRegion(
                    center: center,
                    span: MKCoordinateSpan(latitudeDelta: 0.085, longitudeDelta: 0.085)
                )
            )
        }
        if animated {
            withAnimation(.easeInOut(duration: 0.35), update)
        } else {
            update()
        }
    }
}

/// Native iOS Live Layers & GPS Control Sheet (Apple Maps / Weather pattern).
private struct LiveLayersControlSheet: View {
    @ObservedObject var store: FleetStore
    @ObservedObject var location: LocationManager
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Toggle(isOn: Binding(
                        get: { location.isTracking },
                        set: { enabled in
                            if enabled {
                                location.requestPermissionAndStart()
                            } else {
                                location.stopTracking()
                            }
                        }
                    )) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Live GPS Telemetry")
                                    .font(.subheadline.weight(.semibold))
                                Text(location.isTracking
                                     ? "\(location.speedKmh) km/h · \(location.headingCardinal) · ±\(max(5, location.accuracyMeters))m"
                                     : "Turn on for real-time speed, red-light learning & CRA km")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "location.fill")
                                .foregroundStyle(location.isTracking ? Color.green : .secondary)
                        }
                    }
                    .tint(FBTheme.brandTint)
                } header: {
                    Text("Live GPS & Speed")
                }

                Section {
                    Toggle(isOn: $store.showAppleLiveTraffic) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Live Road Traffic")
                                    .font(.subheadline.weight(.semibold))
                                Text("Real-time street congestion & closures on map")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "car.2.fill")
                                .foregroundStyle(FBTheme.brandTint)
                        }
                    }
                    .tint(FBTheme.brandTint)

                    Toggle(isOn: $store.showTrafficLightsLayer) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Arterial Traffic Lights (18)")
                                    .font(.subheadline.weight(.semibold))
                                Text("Cambridge signal corridors & rush-hour waits")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "light.beacon.max.fill")
                                .foregroundStyle(FBTheme.brandTint)
                        }
                    }
                    .tint(FBTheme.brandTint)

                    Toggle(isOn: $store.showRailCrossingsLayer) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("CP / CN Rail Crossings (5)")
                                    .font(.subheadline.weight(.semibold))
                                Text("Freight train delay hotspots (Eagle, Bishop, Water)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "tram.fill")
                                .foregroundStyle(FBTheme.caution)
                        }
                    }
                    .tint(FBTheme.brandTint)

                    Toggle(isOn: $store.showSchoolZonesLayer) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("School Zones (5)")
                                    .font(.subheadline.weight(.semibold))
                                Text("Auto-avoided 8:00–9:05 AM & 2:40–3:50 PM")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "figure.walk")
                                .foregroundStyle(Color.indigo)
                        }
                    }
                    .tint(FBTheme.brandTint)

                    Toggle(isOn: $store.showCamerasLayer) {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Ontario 511 Cameras (5)")
                                    .font(.subheadline.weight(.semibold))
                                Text("Hwy 401 & Hwy 8 corridor camera pins")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "video.fill")
                                .foregroundStyle(FBTheme.brandTint)
                        }
                    }
                    .tint(FBTheme.brandTint)
                } header: {
                    Text("Live Street Intelligence Layers")
                }

                if let gvUrl = URL(string: RouteEngine.godsViewCambridgeUrl) {
                    Section {
                        Link(destination: gvUrl) {
                            Label("Open Cambridge Live Camera Wall", systemImage: "camera.viewfinder")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(FBTheme.brandTint)
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Live Layers")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .fontWeight(.semibold)
                }
            }
        }
    }
}
