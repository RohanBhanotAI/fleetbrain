export interface Coordinate {
  lat: number;
  lng: number;
}

export type VehicleType = "ev_van" | "ev_cargo" | "refrigerated_ev" | "hybrid_van";

export type VehicleStatus = "active" | "broken_down" | "charging";

export interface Vehicle {
  id: string;
  code: string;
  name: string;
  driverName: string;
  type: VehicleType;
  color: string;
  capacityKg: number;
  batteryCapacityKwh: number;
  currentBatteryPct: number;
  kwhPerKm: number;
  costPerKmUsd: number;
  co2KgPerKm: number;
  speedKmh: number;
  shiftStartMin: number; // minutes from midnight, e.g. 480 = 08:00
  shiftEndMin: number;   // e.g. 1020 = 17:00
  coldChain: boolean;
  status: VehicleStatus;
  currentPos: Coordinate;
  headingDeg?: number;
}

export interface ChargingStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  powerKw: number;
  stalls: number;
  costPerKwhUsd: number;
}

export type StopPriority = "P1_EXPRESS" | "P2_PRIORITY" | "P3_STANDARD";

export type StopStatus = "pending" | "assigned" | "in_transit" | "delivered" | "failed";

export interface DeliveryStop {
  id: string;
  code: string;
  customerName: string;
  address: string;
  lat: number;
  lng: number;
  demandKg: number;
  windowStartMin: number;
  windowEndMin: number;
  serviceMin: number;
  priority: StopPriority;
  requiresColdChain: boolean;
  status: StopStatus;
  trackingToken: string;
  notes?: string;
}

export type HazardType = "flood" | "traffic_closure" | "construction";

export interface HazardZone {
  id: string;
  name: string;
  type: HazardType;
  polygon: Coordinate[]; // closed or open ring of vertices
  severity: "blocked" | "slow";
  penaltyKm: number;
}

export type StrategyMode = "balanced" | "emergency" | "green_ev" | "profit";

export interface StrategyWeights {
  mode: StrategyMode;
  distanceWeight: number;
  slaWeight: number;
  evGreenWeight: number;
  fairnessWeight: number;
  churnWeight: number;
}

export type RouteNodeKind =
  | "depot_start"
  | "current_pos"
  | "stop"
  | "charge"
  | "depot_end";

export interface RouteStopNode {
  kind: RouteNodeKind;
  refId: string;
  code: string;
  label: string;
  lat: number;
  lng: number;
  arrivalMin: number;
  departureMin: number;
  waitMin: number;
  slackMin: number;
  lateMin: number;
  windowStartMin?: number;
  windowEndMin?: number;
  priority?: StopPriority;
  demandKg?: number;
  batteryPctAfter: number;
  loadKgAfter: number;
  distanceFromPrevKm: number;
  isLocked?: boolean;
  chargeAddedKwh?: number;
  legIntel?: {
    trafficLights: number;
    railCrossings: number;
    schoolZones: number;
    closures: number;
    signalDelayMin: number;
    railDelayMin: number;
    schoolDelayMin: number;
    probeDelayMin: number;
    learnedDwellMin: number;
    totalLayerDelayMin: number;
    liveTrafficMultiplier: number;
    advisories: string[];
  };
}

export interface VehicleRoute {
  vehicleId: string;
  vehicleCode: string;
  vehicleColor: string;
  nodes: RouteStopNode[];
  roadGeometry?: [number, number][]; // [lng, lat][] from OSRM or hazard-avoiding path
  totalDistanceKm: number;
  totalTimeMin: number;
  totalEnergyKwh: number;
  totalCostUsd: number;
  co2Kg: number;
  lateStops: number;
  minBatteryPct: number;
  chargeStopsCount: number;
  loadUsedKg: number;
  loadUtilizationPct: number;
  hazardViolations: number;
  totalLayerDelayMin?: number;
  trafficLightsCount?: number;
  railCrossingsCount?: number;
}

export interface ConvergencePoint {
  iteration: number;
  elapsedMs: number;
  objectiveScore: number;
  totalDistanceKm: number;
  totalCostUsd: number;
  lateStops: number;
  co2Kg: number;
}

export interface DispatchMetrics {
  totalDistanceKm: number;
  totalCostUsd: number;
  co2Kg: number;
  lateStops: number;
  onTimeSlaPct: number;
  chargeStopsCount: number;
  totalDurationMin: number;
  avgUtilizationPct: number;
  assignedStopsCount: number;
  unassignedStopsCount: number;
  solveTimeMs: number;
  objectiveScore: number;
}

export interface DispatchSolution {
  id: string;
  algorithm: "naive" | "alns";
  createdAt: string;
  routes: VehicleRoute[];
  unassignedStopIds: string[];
  metrics: DispatchMetrics;
  convergence: ConvergencePoint[];
}

export interface TransferArc {
  id: string;
  stopCode: string;
  from: Coordinate;
  to: Coordinate;
  fromVehicleCode: string;
  toVehicleCode: string;
  toVehicleColor: string;
}

export interface DisruptionEvent {
  id: string;
  timestampIso: string;
  simTimeMin: number;
  type: "breakdown" | "rush_order" | "hazard_zone" | "driver_delivered" | "nl_command";
  title: string;
  explanation: string;
  solveTimeMs: number;
  reassignedCount: number;
  kmDelta: number;
  slaDelta: number;
  transferArcs?: TransferArc[];
}

export interface FleetScenario {
  id: string;
  name: string;
  city: string;
  badge: string;
  subtitle: string;
  center: Coordinate;
  zoom: number;
  pitch: number;
  bearing: number;
  depot: {
    id: string;
    name: string;
    address: string;
    lat: number;
    lng: number;
  };
  vehicles: Vehicle[];
  chargingStations: ChargingStation[];
  stops: DeliveryStop[];
  presetHazard: HazardZone;
}

export interface SavedRunRecord {
  id: string;
  scenarioId: string;
  scenarioName: string;
  strategyMode: StrategyMode;
  createdAt: string;
  naiveDistanceKm: number;
  optimizedDistanceKm: number;
  distanceSavedPct: number;
  dollarsSavedUsd: number;
  co2SavedKg: number;
  onTimeSlaPct: number;
  chargeStopsCount: number;
  solveTimeMs: number;
  disruptionsHandled: number;
}

export interface LiveSessionState {
  sessionId: string;
  scenarioId: string;
  updatedAt: string;
  simTimeMin: number;
  vehicles: Vehicle[];
  stops: DeliveryStop[];
  hazards: HazardZone[];
  activeSolution: DispatchSolution | null;
  naiveSolution: DispatchSolution | null;
  disruptions: DisruptionEvent[];
}
