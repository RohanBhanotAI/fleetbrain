import Foundation
import CoreLocation
import Combine

/// Continuous CoreLocation GPS manager that measures real CRA driving km
/// and streams live coordinates to FleetBrain API (`POST /api/v1/location`).
@MainActor
final class LocationManager: NSObject, ObservableObject {
    @Published var currentLocation: CLLocation?
    @Published var authorizationStatus: CLAuthorizationStatus = .notDetermined
    @Published var isTracking = false
    @Published var speedKmh: Int = 0
    @Published var headingDeg: Double = -1
    @Published var accuracyMeters: Int = 0
    @Published var odometerKm: Double = 0.0
    @Published var activeSignalStatus: String?
    @Published var liveTrafficAlert: String?

    var headingCardinal: String {
        guard headingDeg >= 0 else { return "GPS" }
        let dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
        let idx = Int(((headingDeg + 22.5).truncatingRemainder(dividingBy: 360)) / 45.0)
        return dirs[max(0, min(7, idx))]
    }

    func toggleTracking() {
        if isTracking {
            stopTracking()
        } else {
            requestPermissionAndStart()
        }
    }

    var apiBaseURL: String = "https://fleetbrain.amplify.app"
    var vehicleId: String = "veh-1"

    private let manager = CLLocationManager()
    private var lastRecordedLocation: CLLocation?
    private var lastUploadDate: Date = .distantPast

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        manager.distanceFilter = 15 // update every 15 meters to save battery
        manager.activityType = .automotiveNavigation
        authorizationStatus = manager.authorizationStatus
    }

    func requestPermissionAndStart() {
        if manager.authorizationStatus == .notDetermined {
            manager.requestAlwaysAuthorization()
        }
        startTracking()
    }

    func startTracking() {
        manager.startUpdatingLocation()
        isTracking = true
    }

    func stopTracking() {
        manager.stopUpdatingLocation()
        isTracking = false
    }

    private func sendPingToAPI(_ loc: CLLocation) {
        let now = Date()
        guard now.timeIntervalSince(lastUploadDate) >= 5 else { return }
        lastUploadDate = now

        guard let url = URL(string: "\(apiBaseURL)/api/v1/location") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = AuthManager.shared.authToken {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        let payload: [String: Any] = [
            "vehicleId": vehicleId,
            "lat": loc.coordinate.latitude,
            "lng": loc.coordinate.longitude,
            "speedKmh": max(0, loc.speed * 3.6),
            "headingDeg": max(0, loc.course),
            "accuracyM": loc.horizontalAccuracy
        ]

        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return }
        request.httpBody = data

        Task { [weak self] in
            guard let (respData, _) = try? await URLSession.shared.data(for: request) else { return }
            struct DwellNode: Decodable { let name: String; let kind: String }
            struct StuckAlert: Decodable { let active: Bool; let reason: String }
            struct DwellInfo: Decodable {
                let nearNode: DwellNode?
                let activeWaitSec: Int
                let stuckAlert: StuckAlert?
            }
            struct PingResp: Decodable { let signalDwell: DwellInfo? }
            if let decoded = try? JSONDecoder().decode(PingResp.self, from: respData),
               let dwell = decoded.signalDwell {
                await MainActor.run {
                    if let stuck = dwell.stuckAlert, stuck.active {
                        self?.liveTrafficAlert = stuck.reason
                    } else {
                        self?.liveTrafficAlert = nil
                    }
                    if let node = dwell.nearNode, dwell.activeWaitSec >= 8 {
                        self?.activeSignalStatus = "\(node.name) · \(dwell.activeWaitSec)s wait"
                    } else {
                        self?.activeSignalStatus = nil
                    }
                }
            }
        }
    }
}

extension LocationManager: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            self.authorizationStatus = status
            if status == .authorizedWhenInUse || status == .authorizedAlways {
                if self.isTracking {
                    manager.startUpdatingLocation()
                }
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let latest = locations.last, latest.horizontalAccuracy >= 0, latest.horizontalAccuracy <= 100 else {
            return
        }
        Task { @MainActor in
            self.currentLocation = latest
            self.speedKmh = max(0, Int((latest.speed * 3.6).rounded()))
            self.headingDeg = latest.course >= 0 ? latest.course : self.headingDeg
            self.accuracyMeters = max(1, Int(latest.horizontalAccuracy.rounded()))

            if let prev = self.lastRecordedLocation {
                let deltaKm = latest.distance(from: prev) / 1000.0
                if deltaKm >= 0.015 && deltaKm <= 10.0 {
                    self.odometerKm += deltaKm
                }
            }
            self.lastRecordedLocation = latest
            self.sendPingToAPI(latest)
        }
    }
}
