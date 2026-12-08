import Foundation
import CoreLocation

struct CoordinatePayload: Codable, Hashable {
    var lat: Double
    var lng: Double

    var clLocationCoordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }
}

struct VisitStop: Identifiable, Codable, Hashable {
    let id: String
    var code: String
    var customerName: String
    var address: String
    var lat: Double
    var lng: Double
    var demandKg: Int
    var windowStartMin: Int
    var windowEndMin: Int
    var serviceMin: Int
    var priority: String // "P1_EXPRESS" | "P2_PRIORITY"
    var requiresColdChain: Bool
    var status: String // "pending" | "delivered" | "failed"
    var trackingToken: String

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }

    var isPending: Bool {
        status != "delivered" && status != "failed"
    }
}

struct LegIntelPayload: Codable, Hashable {
    let trafficLights: Int
    let railCrossings: Int
    let schoolZones: Int
    let closures: Int
    let signalDelayMin: Double
    let railDelayMin: Double
    let schoolDelayMin: Double
    let probeDelayMin: Double
    let learnedDwellMin: Double
    let totalLayerDelayMin: Double
    let liveTrafficMultiplier: Double
    let advisories: [String]
}

struct RouteNode: Identifiable, Codable, Hashable {
    var id: String { "\(kind)-\(refId)-\(Int(arrivalMin))" }
    let kind: String // "depot_start" | "stop" | "charge" | "depot_end"
    let refId: String
    let code: String
    let label: String
    let lat: Double
    let lng: Double
    let arrivalMin: Double
    let departureMin: Double
    let lateMin: Double
    let batteryPctAfter: Double
    let distanceFromPrevKm: Double
    let legIntel: LegIntelPayload?

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }

    init(
        kind: String,
        refId: String,
        code: String,
        label: String,
        lat: Double,
        lng: Double,
        arrivalMin: Double,
        departureMin: Double,
        lateMin: Double,
        batteryPctAfter: Double,
        distanceFromPrevKm: Double,
        legIntel: LegIntelPayload? = nil
    ) {
        self.kind = kind
        self.refId = refId
        self.code = code
        self.label = label
        self.lat = lat
        self.lng = lng
        self.arrivalMin = arrivalMin
        self.departureMin = departureMin
        self.lateMin = lateMin
        self.batteryPctAfter = batteryPctAfter
        self.distanceFromPrevKm = distanceFromPrevKm
        self.legIntel = legIntel
    }
}

struct RouteNavigationLinks: Codable, Hashable {
    let googleMapsUrl: String?
    let appleMapsUrl: String?
}

struct OptimizedRoute: Identifiable, Codable, Hashable {
    var id: String { vehicleId }
    let vehicleId: String
    let vehicleCode: String
    let vehicleColor: String
    let nodes: [RouteNode]
    let totalDistanceKm: Double
    let totalTimeMin: Int
    let minBatteryPct: Double
    let lunchBreakAtMin: Int?
    let estimatedReimbursementCad: Double?
    let navigation: RouteNavigationLinks?
    let totalLayerDelayMin: Double?
    let trafficLightsCount: Int?
    let railCrossingsCount: Int?
}

struct OptimizeMetrics: Codable {
    let totalDistanceKm: Double
    let onTimeSlaPct: Double
    let estimatedReimbursementCad: Double?
}

struct OptimizeApiResponse: Codable {
    let ok: Bool
    let apiVersion: String?
    let weatherSpeedMultiplier: Double?
    let delayOffsetMin: Int?
    let metrics: OptimizeMetrics?
    let routes: [OptimizedRoute]?
}

struct DepotInfo: Codable, Hashable {
    var id: String
    var name: String
    var address: String
    var lat: Double
    var lng: Double

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }
}

struct VehicleInfo: Codable, Identifiable, Hashable {
    let id: String
    var code: String
    var name: String
    var driverName: String
    var type: String
    var color: String
    var capacityKg: Int
    var batteryCapacityKwh: Double
    var currentBatteryPct: Double
    var kwhPerKm: Double
    var costPerKmUsd: Double
    var co2KgPerKm: Double
    var speedKmh: Double
    var shiftStartMin: Int
    var shiftEndMin: Int
    var coldChain: Bool
    var status: String
    var currentPos: CoordinatePayload
}

struct StoredSolution: Codable {
    let id: String
    let routes: [OptimizedRoute]
    let metrics: OptimizeMetrics
}

struct WorkspacePayload: Codable {
    let id: String
    var updatedAt: String
    var depot: DepotInfo
    var vehicles: [VehicleInfo]
    var stops: [VisitStop]
    var solution: StoredSolution?
    var lunchBreakEnabled: Bool?
    var delayOffsetMin: Int?
}

struct WorkspaceEnvelope: Codable {
    let workspace: WorkspacePayload
}

struct LiveWeatherInfo: Codable, Equatable {
    let temperatureC: Double
    let windKmh: Int
    let conditionLabel: String
    let sfSymbol: String
    let speedMultiplier: Double
    let advisory: String
}

struct HighwayCameraInfo: Identifiable, Codable, Hashable {
    let id: String
    let name: String
    let highway: String
    let direction: String
    let lat: Double
    let lng: Double
    let liveViewerUrl: String
    let status: String
    let surfaceNote: String

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }

    static let cambridgeOntario: [HighwayCameraInfo] = [
        HighwayCameraInfo(
            id: "mto-401-hespeler",
            name: "Hwy 401 at Hespeler Rd (Exit 282)",
            highway: "Hwy 401",
            direction: "East / West",
            lat: 43.4136,
            lng: -80.3237,
            liveViewerUrl: "https://511on.ca/map/Cctv/loc278",
            status: "clear",
            surfaceNote: "Cambridge N–S arterial interchange"
        ),
        HighwayCameraInfo(
            id: "mto-401-franklin",
            name: "Hwy 401 at Franklin Blvd (Exit 284)",
            highway: "Hwy 401",
            direction: "East / West",
            lat: 43.4198,
            lng: -80.2929,
            liveViewerUrl: "https://511on.ca/map/Cctv/loc279",
            status: "clear",
            surfaceNote: "East Cambridge clinic & industrial corridor"
        ),
        HighwayCameraInfo(
            id: "mto-401-townline",
            name: "Hwy 401 at Townline Rd (Exit 286)",
            highway: "Hwy 401",
            direction: "East / West",
            lat: 43.4284,
            lng: -80.2646,
            liveViewerUrl: "https://511on.ca/map/Cctv/loc280",
            status: "clear",
            surfaceNote: "Hespeler / Guelph commuter corridor"
        ),
        HighwayCameraInfo(
            id: "mto-401-hwy8",
            name: "Hwy 401 at Hwy 8 / King St (Exit 278)",
            highway: "Hwy 401 / 8",
            direction: "Westbound / Northbound",
            lat: 43.4044,
            lng: -80.3886,
            liveViewerUrl: "https://511on.ca/map/Cctv/loc276",
            status: "clear",
            surfaceNote: "Preston / Kitchener gateway"
        ),
        HighwayCameraInfo(
            id: "mto-hwy8-fountain",
            name: "Hwy 8 at Fountain St / Sportsworld",
            highway: "Hwy 8",
            direction: "North / South",
            lat: 43.4178,
            lng: -80.4052,
            liveViewerUrl: "https://511on.ca/map/Cctv/loc275",
            status: "clear",
            surfaceNote: "Grand River crossing"
        )
    ]
}

struct ConditionsApiResponse: Codable {
    let ok: Bool
    let cameras: [HighwayCameraInfo]
}

enum TimeFormatterUtil {
    static func clockString(minutesFromMidnight: Double) -> String {
        let clamped = max(0, Int(minutesFromMidnight.rounded()))
        let h24 = (clamped / 60) % 24
        let m = clamped % 60
        let ampm = h24 >= 12 ? "PM" : "AM"
        let h12 = h24 % 12 == 0 ? 12 : h24 % 12
        return String(format: "%d:%02d %@", h12, m, ampm)
    }
}
