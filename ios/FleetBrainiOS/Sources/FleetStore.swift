import Foundation
import MapKit
import UIKit
import Combine

/// Unified real-time store powering BOTH the standalone iPhone SwiftUI app and Apple CarPlay.
/// Works 100% standalone on-device (Apple Maps MKDirections + local persistence + Open-Meteo weather)
/// AND syncs seamlessly with the FleetBrain AWS Amplify REST API when connected.
@MainActor
final class FleetStore: ObservableObject {
    static let shared = FleetStore()

    @Published var apiBaseURL: String {
        didSet {
            UserDefaults.standard.set(apiBaseURL, forKey: "fleetbrain_api_url")
            locationManager.apiBaseURL = apiBaseURL
        }
    }

    @Published var depot: DepotInfo
    @Published var vehicle: VehicleInfo
    @Published var stops: [VisitStop] = []
    @Published var activeRoute: OptimizedRoute?
    @Published var roadPolylines: [MKPolyline] = []
    @Published var weather: LiveWeatherInfo?
    @Published var cameras: [HighwayCameraInfo] = HighwayCameraInfo.cambridgeOntario

    @Published var lunchBreakEnabled: Bool = true
    @Published var delayOffsetMin: Int = 0
    @Published var isOptimizing = false
    @Published var toastMessage: String?

    // Interactive Live Map Layer toggles (ON/OFF in Drive Map & Dashboard)
    @Published var showAppleLiveTraffic: Bool = true
    @Published var showTrafficLightsLayer: Bool = true
    @Published var showRailCrossingsLayer: Bool = true
    @Published var showSchoolZonesLayer: Bool = false
    @Published var showCamerasLayer: Bool = true

    var activeLayerCount: Int {
        [showAppleLiveTraffic, showTrafficLightsLayer, showRailCrossingsLayer, showSchoolZonesLayer, showCamerasLayer]
            .filter { $0 }
            .count
    }

    let locationManager = LocationManager()

    private let storageKey = "fleetbrain_ios_local_state_v1"
    private let customHomeKey = "fleetbrain_custom_home_set_v1"
    private var cachedTrafficMatrix: (fetchedAt: Date, key: String, matrix: LiveTrafficMatrix)?

    private struct LocalSnapshot: Codable {
        let depot: DepotInfo
        let vehicle: VehicleInfo
        let stops: [VisitStop]
        let lunchBreakEnabled: Bool
        let delayOffsetMin: Int
    }

    private init() {
        let rawUrl = UserDefaults.standard.string(forKey: "fleetbrain_api_url") ?? "https://fleetbrain.amplify.app"
        let savedUrl = (rawUrl.contains("192.168.") || rawUrl.contains("localhost"))
            ? "https://fleetbrain.amplify.app"
            : rawUrl
        self.apiBaseURL = savedUrl
        UserDefaults.standard.set(savedUrl, forKey: "fleetbrain_api_url")
        self.locationManager.apiBaseURL = savedUrl

        let defaultDepot = DepotInfo(
            id: "depot-cambridge",
            name: "Home",
            address: "50 Dickson St, Cambridge, ON",
            lat: 43.3601,
            lng: -80.3127
        )
        let defaultVehicle = VehicleInfo(
            id: "veh-1",
            code: "CAR-1",
            name: "Primary Care Vehicle",
            driverName: "Clinician",
            type: "ev_van",
            color: "#2563EB",
            capacityKg: 350,
            batteryCapacityKwh: 75,
            currentBatteryPct: 90,
            kwhPerKm: 0.22,
            costPerKmUsd: 0.70,
            co2KgPerKm: 0.0,
            speedKmh: 42,
            shiftStartMin: 510, // 8:30 AM
            shiftEndMin: 1020,  // 5:00 PM
            coldChain: true,
            status: "active",
            currentPos: CoordinatePayload(lat: defaultDepot.lat, lng: defaultDepot.lng)
        )

        if let data = UserDefaults.standard.data(forKey: storageKey),
           let snap = try? JSONDecoder().decode(LocalSnapshot.self, from: data) {
            self.depot = snap.depot
            self.vehicle = snap.vehicle
            self.stops = snap.stops
            self.lunchBreakEnabled = snap.lunchBreakEnabled
            self.delayOffsetMin = snap.delayOffsetMin
        } else {
            self.depot = defaultDepot
            self.vehicle = defaultVehicle
            self.stops = []
        }

        self.locationManager.vehicleId = self.vehicle.id
    }

    var remainingNodes: [RouteNode] {
        guard let route = activeRoute else { return [] }
        let byId = Dictionary(uniqueKeysWithValues: stops.map { ($0.id, $0) })
        return route.nodes.filter { node in
            guard node.kind == "stop" else { return false }
            return byId[node.refId]?.isPending ?? true
        }
    }

    var nextStop: RouteNode? {
        remainingNodes.first
    }

    var completedCount: Int {
        stops.filter { $0.status == "delivered" }.count
    }

    var trackedKm: Double {
        max(locationManager.odometerKm, activeRoute?.totalDistanceKm ?? 0)
    }

    var totalReimbursementCad: Double {
        trackedKm * RouteEngine.craRateCadPerKm
    }

    func addressFor(stopId: String) -> String {
        stops.first(where: { $0.id == stopId })?.address ?? ""
    }

    func durationFor(stopId: String) -> Int {
        stops.first(where: { $0.id == stopId })?.serviceMin ?? 30
    }

    func showToast(_ message: String) {
        toastMessage = message
        Task {
            try? await Task.sleep(nanoseconds: 2_800_000_000)
            if self.toastMessage == message {
                self.toastMessage = nil
            }
        }
    }

    private func saveLocal() {
        let snap = LocalSnapshot(
            depot: depot,
            vehicle: vehicle,
            stops: stops,
            lunchBreakEnabled: lunchBreakEnabled,
            delayOffsetMin: delayOffsetMin
        )
        if let data = try? JSONEncoder().encode(snap) {
            UserDefaults.standard.set(data, forKey: storageKey)
        }
    }

    func bootstrap() async {
        await refreshWeather()
        await syncFromServerIfReachable()
        if !stops.filter(\.isPending).isEmpty {
            await optimizeNow()
        }
    }

    func refreshWeather() async {
        let coord = locationManager.currentLocation?.coordinate ?? depot.coordinate
        if let wx = await RouteEngine.fetchLiveWeather(at: coord) {
            self.weather = wx
            self.cameras = HighwayCameraInfo.cambridgeOntario.filter { cam in
                let d = CLLocation(latitude: coord.latitude, longitude: coord.longitude)
                    .distance(from: CLLocation(latitude: cam.lat, longitude: cam.lng))
                return d <= 40_000
            }
        }
    }

    func updateDepot(from resolved: ResolvedAddress) async {
        depot = DepotInfo(
            id: "depot-home",
            name: "Home",
            address: resolved.address,
            lat: resolved.coordinate.latitude,
            lng: resolved.coordinate.longitude
        )
        vehicle.currentPos = CoordinatePayload(lat: depot.lat, lng: depot.lng)
        UserDefaults.standard.set(true, forKey: customHomeKey)
        cachedTrafficMatrix = nil
        saveLocal()
        await refreshWeather()
        if !stops.filter(\.isPending).isEmpty {
            await optimizeNow()
        } else {
            await pushDepotOnlyIfReachable()
        }
        showToast("Home set to \(resolved.title)")
    }

    /// Sets starting Home location directly from the iPhone's live CoreLocation GPS
    /// and reverse-geocodes it into a real street address via Apple CLGeocoder.
    func setHomeFromCurrentLocation() async -> Bool {
        if !locationManager.isTracking {
            locationManager.requestPermissionAndStart()
            try? await Task.sleep(nanoseconds: 1_200_000_000)
        }
        guard let loc = locationManager.currentLocation else {
            showToast("Waiting for GPS signal — try again in a second")
            return false
        }

        var streetLabel = String(format: "%.4f, %.4f", loc.coordinate.latitude, loc.coordinate.longitude)
        if let placemark = try? await CLGeocoder().reverseGeocodeLocation(loc).first {
            let parts = [
                placemark.subThoroughfare,
                placemark.thoroughfare,
                placemark.locality,
                placemark.administrativeArea
            ].compactMap { $0 }
            if !parts.isEmpty {
                if let num = placemark.subThoroughfare, let st = placemark.thoroughfare {
                    let rest = [placemark.locality, placemark.administrativeArea].compactMap { $0 }.joined(separator: ", ")
                    streetLabel = rest.isEmpty ? "\(num) \(st)" : "\(num) \(st), \(rest)"
                } else {
                    streetLabel = parts.joined(separator: ", ")
                }
            }
        }

        depot = DepotInfo(
            id: "depot-home",
            name: "Home",
            address: streetLabel,
            lat: loc.coordinate.latitude,
            lng: loc.coordinate.longitude
        )
        vehicle.currentPos = CoordinatePayload(lat: depot.lat, lng: depot.lng)
        UserDefaults.standard.set(true, forKey: customHomeKey)
        cachedTrafficMatrix = nil
        saveLocal()
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        await refreshWeather()
        if !stops.filter(\.isPending).isEmpty {
            await optimizeNow()
        } else {
            await pushDepotOnlyIfReachable()
        }
        showToast("Home set to current GPS location")
        return true
    }

    private func pushDepotOnlyIfReachable() async {
        guard let url = URL(string: "\(apiBaseURL)/api/workspace") else { return }
        let ws = WorkspacePayload(
            id: "default",
            updatedAt: ISO8601DateFormatter().string(from: Date()),
            depot: depot,
            vehicles: [vehicle],
            stops: stops,
            solution: nil,
            lunchBreakEnabled: lunchBreakEnabled,
            delayOffsetMin: delayOffsetMin
        )
        var req = URLRequest(url: url)
        req.httpMethod = "PUT"
        req.timeoutInterval = 3
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = AuthManager.shared.authToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.httpBody = try? JSONEncoder().encode(ws)
        _ = try? await URLSession.shared.data(for: req)
    }

    func addVisit(
        from resolved: ResolvedAddress,
        label: String,
        durationMin: Int,
        windowStartMin: Int,
        windowEndMin: Int,
        isPriority: Bool
    ) async {
        let num = stops.count + 1
        let stop = VisitStop(
            id: "ios-\(UUID().uuidString.prefix(8))",
            code: String(format: "V-%02d", num),
            customerName: label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                ? "Visit \(num)"
                : label.trimmingCharacters(in: .whitespacesAndNewlines),
            address: resolved.address,
            lat: resolved.coordinate.latitude,
            lng: resolved.coordinate.longitude,
            demandKg: 10,
            windowStartMin: windowStartMin,
            windowEndMin: windowEndMin,
            serviceMin: durationMin,
            priority: isPriority ? "P1_EXPRESS" : "P2_PRIORITY",
            requiresColdChain: false,
            status: "pending",
            trackingToken: "ios-\(Int(Date().timeIntervalSince1970))"
        )
        stops.append(stop)
        saveLocal()
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        await optimizeNow()
        showToast("Added \(stop.customerName) (\(durationMin)m)")
    }

    func deleteStop(_ id: String) async {
        stops.removeAll { $0.id == id }
        saveLocal()
        await optimizeNow()
    }

    func clearAllStops() {
        stops = []
        activeRoute = nil
        roadPolylines = []
        delayOffsetMin = 0
        saveLocal()
        showToast("Cleared all visits")
    }

    func markStop(_ stopId: String, status: String) async {
        stops = stops.map { s in
            var copy = s
            if copy.id == stopId { copy.status = status }
            return copy
        }
        saveLocal()
        UINotificationFeedbackGenerator().notificationOccurred(
            status == "delivered" ? .success : .warning
        )
        await optimizeNow()
        showToast(status == "delivered" ? "Visit marked complete" : "Visit cancelled — route updated")
    }

    func adjustDelay(deltaMin: Int) async {
        delayOffsetMin = deltaMin == 0 ? 0 : max(0, delayOffsetMin + deltaMin)
        saveLocal()
        await optimizeNow()
        showToast(delayOffsetMin > 0 ? "Adjusted ETAs +\(delayOffsetMin)m" : "Schedule reset")
    }

    func toggleLunchBreak(_ enabled: Bool) async {
        lunchBreakEnabled = enabled
        saveLocal()
        await optimizeNow()
    }

    /// Optimizes via FleetBrain REST API (`POST /api/v1/optimize`) when connected,
    /// falling back seamlessly to our on-device Swift RouteEngine + Apple MKDirections roads!
    func optimizeNow() async {
        let pending = stops.filter(\.isPending)
        guard !pending.isEmpty else {
            activeRoute = nil
            roadPolylines = []
            return
        }

        isOptimizing = true
        defer { isOptimizing = false }

        var chosenRoute: OptimizedRoute?

        // 0. Fetch REAL Apple MapKit live-traffic ETA matrix (free, zero API keys, cached 5 min)
        let matrixCoords = [depot.coordinate] + pending.map(\.coordinate)
        let matrixKey = matrixCoords.map { String(format: "%.3f,%.3f", $0.latitude, $0.longitude) }.joined(separator: "|")
        let trafficMatrix: LiveTrafficMatrix?
        if let cached = cachedTrafficMatrix,
           cached.key == matrixKey,
           Date().timeIntervalSince(cached.fetchedAt) < 300 {
            trafficMatrix = cached.matrix
        } else if let fresh = await RouteEngine.fetchAppleTrafficMatrix(coords: matrixCoords) {
            cachedTrafficMatrix = (Date(), matrixKey, fresh)
            trafficMatrix = fresh
        } else {
            trafficMatrix = nil
        }

        // 1. Try FleetBrain Cloud/Local REST API first (fusing Apple live traffic + 6 Live Layers!)
        if let url = URL(string: "\(apiBaseURL)/api/v1/optimize") {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.timeoutInterval = 3.5
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            if let token = AuthManager.shared.authToken {
                req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            }

            struct Payload: Encodable {
                let depot: DepotInfo
                let vehicles: [VehicleInfo]
                let stops: [VisitStop]
                let roadMatrix: LiveTrafficMatrix?
                let weatherSpeedMultiplier: Double
                let delayOffsetMin: Int
                let lunchBreak: Lunch
                struct Lunch: Encodable { let enabled: Bool; let startMin: Int; let durationMin: Int }
            }

            let body = Payload(
                depot: depot,
                vehicles: [vehicle],
                stops: pending,
                roadMatrix: trafficMatrix,
                weatherSpeedMultiplier: weather?.speedMultiplier ?? 1.0,
                delayOffsetMin: delayOffsetMin,
                lunchBreak: .init(enabled: lunchBreakEnabled, startMin: 720, durationMin: 30)
            )

            if let encoded = try? JSONEncoder().encode(body) {
                req.httpBody = encoded
                if let (data, resp) = try? await URLSession.shared.data(for: req),
                   let http = resp as? HTTPURLResponse, http.statusCode == 200,
                   let decoded = try? JSONDecoder().decode(OptimizeApiResponse.self, from: data),
                   let first = decoded.routes?.first {
                    chosenRoute = first
                }
            }
        }

        // 2. Standalone on-device Time-Dependent Live-Layer optimizer fallback (100% reliable anywhere!)
        if chosenRoute == nil {
            chosenRoute = RouteEngine.optimizeLocally(
                depot: depot,
                vehicle: vehicle,
                stops: pending,
                weatherSpeedMultiplier: weather?.speedMultiplier ?? 1.0,
                delayOffsetMin: delayOffsetMin,
                lunchBreakEnabled: lunchBreakEnabled,
                trafficMatrix: trafficMatrix
            )
        }

        guard let route = chosenRoute else { return }
        self.activeRoute = route

        // 3. Snap to real turn-by-turn Apple Maps street roads (`MKDirections`)
        let polylines = await RouteEngine.fetchAppleRoadPolylines(for: route.nodes)
        self.roadPolylines = polylines

        // Background sync to workspace API if reachable
        await pushWorkspaceIfReachable(route: route)
    }

    func syncFromServerIfReachable() async {
        guard let url = URL(string: "\(apiBaseURL)/api/workspace") else { return }
        var req = URLRequest(url: url)
        req.timeoutInterval = 2.5
        if let token = AuthManager.shared.authToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse, http.statusCode == 200,
              let env = try? JSONDecoder().decode(WorkspaceEnvelope.self, from: data) else {
            return
        }
        // Only adopt server stops if local stops are empty (never overwrite custom Home)
        if stops.isEmpty && !env.workspace.stops.isEmpty {
            if !UserDefaults.standard.bool(forKey: customHomeKey) {
                self.depot = env.workspace.depot
            }
            if let v = env.workspace.vehicles.first { self.vehicle = v }
            self.stops = env.workspace.stops
            saveLocal()
        }
    }

    private func pushWorkspaceIfReachable(route: OptimizedRoute) async {
        guard let url = URL(string: "\(apiBaseURL)/api/workspace") else { return }
        let ws = WorkspacePayload(
            id: "default",
            updatedAt: ISO8601DateFormatter().string(from: Date()),
            depot: depot,
            vehicles: [vehicle],
            stops: stops,
            solution: StoredSolution(
                id: "ios-\(Int(Date().timeIntervalSince1970))",
                routes: [route],
                metrics: OptimizeMetrics(
                    totalDistanceKm: route.totalDistanceKm,
                    onTimeSlaPct: 100,
                    estimatedReimbursementCad: route.estimatedReimbursementCad
                )
            ),
            lunchBreakEnabled: lunchBreakEnabled,
            delayOffsetMin: delayOffsetMin
        )
        var req = URLRequest(url: url)
        req.httpMethod = "PUT"
        req.timeoutInterval = 2.5
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = AuthManager.shared.authToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.httpBody = try? JSONEncoder().encode(ws)
        _ = try? await URLSession.shared.data(for: req)
    }

    func mileageCsvText() -> String {
        var lines = ["Stop #,Visit,Address,Arrival,Departure,Visit Min,Leg km,CRA ($0.70/km)"]
        var idx = 0
        for n in activeRoute?.nodes ?? [] where n.kind == "stop" {
            idx += 1
            let addr = addressFor(stopId: n.refId).replacingOccurrences(of: "\"", with: "\"\"")
            let dur = durationFor(stopId: n.refId)
            let cra = n.distanceFromPrevKm * RouteEngine.craRateCadPerKm
            lines.append(
                "\(idx),\"\(n.label)\",\"\(addr)\",\(TimeFormatterUtil.clockString(minutesFromMidnight: n.arrivalMin)),\(TimeFormatterUtil.clockString(minutesFromMidnight: n.departureMin)),\(dur),\(String(format: "%.2f", n.distanceFromPrevKm)),$\(String(format: "%.2f", cra))"
            )
        }
        return lines.joined(separator: "\n")
    }

    /// Opens native Apple Maps turn-by-turn driving directions (hands off seamlessly to CarPlay!).
    func navigateInAppleMaps(to node: RouteNode) {
        let placemark = MKPlacemark(coordinate: node.coordinate)
        let item = MKMapItem(placemark: placemark)
        item.name = node.label
        item.openInMaps(launchOptions: [
            MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDriving
        ])
    }
}
