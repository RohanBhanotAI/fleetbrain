import type {
  DeliveryStop,
  DispatchSolution,
  DisruptionEvent,
  HazardZone,
  LiveSessionState,
  SavedRunRecord,
  Vehicle,
} from "@/types/fleet";
import { getScenarioById } from "@/data/scenarios";

export interface PendingDriverSignal {
  id: string;
  createdAt: string;
  type: "REPORT_BREAKDOWN" | "MARK_DELIVERED" | "RECOVER_VEHICLE";
  vehicleId: string;
  stopId?: string;
  note?: string;
}

export interface ServerSessionRecord {
  state: LiveSessionState;
  pendingSignals: PendingDriverSignal[];
  savedRuns: SavedRunRecord[];
}

// Keep across Next.js dev hot-reloads via globalThis
const globalStore = globalThis as unknown as {
  __fleetbrainSessions?: Map<string, ServerSessionRecord>;
  __fleetbrainTrackingIndex?: Map<string, { sessionId: string; stopId: string }>;
};

if (!globalStore.__fleetbrainSessions) {
  globalStore.__fleetbrainSessions = new Map();
}
if (!globalStore.__fleetbrainTrackingIndex) {
  globalStore.__fleetbrainTrackingIndex = new Map();
}

const sessions = globalStore.__fleetbrainSessions;
const trackingIndex = globalStore.__fleetbrainTrackingIndex;

export function getOrCreateSession(
  sessionId = "default",
  scenarioId = "nyc-ev-metro"
): ServerSessionRecord {
  const existing = sessions.get(sessionId);
  if (existing) return existing;

  const scenario = getScenarioById(scenarioId);
  const state: LiveSessionState = {
    sessionId,
    scenarioId: scenario.id,
    updatedAt: new Date().toISOString(),
    simTimeMin: 480,
    vehicles: scenario.vehicles.map((v) => ({ ...v, currentPos: { ...v.currentPos } })),
    stops: scenario.stops.map((s) => ({ ...s })),
    hazards: [],
    activeSolution: null,
    naiveSolution: null,
    disruptions: [],
  };

  for (const s of state.stops) {
    trackingIndex.set(s.trackingToken, { sessionId, stopId: s.id });
  }

  const record: ServerSessionRecord = {
    state,
    pendingSignals: [],
    savedRuns: [
      {
        id: "seed-run-1",
        scenarioId: "nyc-ev-metro",
        scenarioName: "NYC Metro Same-Day EV",
        strategyMode: "balanced",
        createdAt: new Date(Date.now() - 86400 * 1000 * 2).toISOString(),
        naiveDistanceKm: 168.4,
        optimizedDistanceKm: 84.2,
        distanceSavedPct: 50.0,
        dollarsSavedUsd: 248.6,
        co2SavedKg: 14.8,
        onTimeSlaPct: 97.6,
        chargeStopsCount: 2,
        solveTimeMs: 285,
        disruptionsHandled: 3,
      },
      {
        id: "seed-run-2",
        scenarioId: "sf-bay-express",
        scenarioName: "San Francisco EV Express",
        strategyMode: "green_ev",
        createdAt: new Date(Date.now() - 86400 * 1000).toISOString(),
        naiveDistanceKm: 132.7,
        optimizedDistanceKm: 67.9,
        distanceSavedPct: 48.8,
        dollarsSavedUsd: 194.2,
        co2SavedKg: 11.4,
        onTimeSlaPct: 100,
        chargeStopsCount: 1,
        solveTimeMs: 240,
        disruptionsHandled: 2,
      },
    ],
  };

  sessions.set(sessionId, record);
  return record;
}

export function syncSessionState(
  sessionId: string,
  payload: Partial<{
    scenarioId: string;
    simTimeMin: number;
    vehicles: Vehicle[];
    stops: DeliveryStop[];
    hazards: HazardZone[];
    activeSolution: DispatchSolution | null;
    naiveSolution: DispatchSolution | null;
    disruptions: DisruptionEvent[];
    ackSignalIds: string[];
  }>
): ServerSessionRecord {
  const rec = getOrCreateSession(sessionId, payload.scenarioId);

  if (payload.scenarioId !== undefined) rec.state.scenarioId = payload.scenarioId;
  if (payload.simTimeMin !== undefined) rec.state.simTimeMin = payload.simTimeMin;
  if (payload.vehicles !== undefined) rec.state.vehicles = payload.vehicles;
  if (payload.stops !== undefined) {
    rec.state.stops = payload.stops;
    for (const s of payload.stops) {
      trackingIndex.set(s.trackingToken, { sessionId, stopId: s.id });
    }
  }
  if (payload.hazards !== undefined) rec.state.hazards = payload.hazards;
  if (payload.activeSolution !== undefined) rec.state.activeSolution = payload.activeSolution;
  if (payload.naiveSolution !== undefined) rec.state.naiveSolution = payload.naiveSolution;
  if (payload.disruptions !== undefined) rec.state.disruptions = payload.disruptions;

  if (payload.ackSignalIds && payload.ackSignalIds.length > 0) {
    const ackSet = new Set(payload.ackSignalIds);
    rec.pendingSignals = rec.pendingSignals.filter((sig) => !ackSet.has(sig.id));
  }

  rec.state.updatedAt = new Date().toISOString();
  return rec;
}

export function enqueueDriverSignal(
  sessionId: string,
  signal: Omit<PendingDriverSignal, "id" | "createdAt">
): { signal: PendingDriverSignal; record: ServerSessionRecord } {
  const rec = getOrCreateSession(sessionId);
  const fullSignal: PendingDriverSignal = {
    ...signal,
    id: `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };

  // Immediately update local server mirror so Driver & Tracker reflect action right away
  if (signal.type === "MARK_DELIVERED" && signal.stopId) {
    rec.state.stops = rec.state.stops.map((s) =>
      s.id === signal.stopId ? { ...s, status: "delivered" } : s
    );
  } else if (signal.type === "REPORT_BREAKDOWN") {
    rec.state.vehicles = rec.state.vehicles.map((v) =>
      v.id === signal.vehicleId ? { ...v, status: "broken_down" } : v
    );
  } else if (signal.type === "RECOVER_VEHICLE") {
    rec.state.vehicles = rec.state.vehicles.map((v) =>
      v.id === signal.vehicleId ? { ...v, status: "active" } : v
    );
  }

  rec.pendingSignals.push(fullSignal);
  rec.state.updatedAt = new Date().toISOString();
  return { signal: fullSignal, record: rec };
}

export function saveRunToLedger(sessionId: string, run: SavedRunRecord): SavedRunRecord[] {
  const rec = getOrCreateSession(sessionId);
  rec.savedRuns = [run, ...rec.savedRuns].slice(0, 25);
  return rec.savedRuns;
}

export function lookupTrackingToken(token: string) {
  const idx = trackingIndex.get(token);
  const sessionId = idx?.sessionId ?? "default";
  const rec = getOrCreateSession(sessionId);

  let stop = idx
    ? rec.state.stops.find((s) => s.id === idx.stopId)
    : rec.state.stops.find((s) => s.trackingToken === token);

  if (!stop) {
    // Search all sessions if token belongs to another active session
    for (const [, sessionRec] of sessions.entries()) {
      const found = sessionRec.state.stops.find((s) => s.trackingToken === token);
      if (found) {
        stop = found;
        return buildTrackingPayload(sessionRec, found);
      }
    }
    return null;
  }

  return buildTrackingPayload(rec, stop);
}

function buildTrackingPayload(rec: ServerSessionRecord, stop: DeliveryStop) {
  const solution = rec.state.activeSolution;
  let assignedVehicle: Vehicle | null = null;
  let etaMin: number | null = null;
  let stopsAhead = 0;

  if (solution) {
    for (const r of solution.routes) {
      const idx = r.nodes.findIndex((n) => n.kind === "stop" && n.refId === stop.id);
      if (idx !== -1) {
        assignedVehicle = rec.state.vehicles.find((v) => v.id === r.vehicleId) ?? null;
        etaMin = Math.round(r.nodes[idx].arrivalMin);
        stopsAhead = r.nodes
          .slice(0, idx)
          .filter((n) => {
            if (n.kind !== "stop") return false;
            const st = rec.state.stops.find((s) => s.id === n.refId);
            return st && st.status !== "delivered";
          }).length;
        break;
      }
    }
  }

  return {
    trackingToken: stop.trackingToken,
    orderCode: stop.code,
    customerName: stop.customerName,
    address: stop.address,
    status: stop.status,
    priority: stop.priority,
    requiresColdChain: stop.requiresColdChain,
    windowStartMin: stop.windowStartMin,
    windowEndMin: stop.windowEndMin,
    etaMin,
    stopsAhead,
    simTimeMin: rec.state.simTimeMin,
    vehicle: assignedVehicle
      ? {
          code: assignedVehicle.code,
          name: assignedVehicle.name,
          driverName: assignedVehicle.driverName,
          color: assignedVehicle.color,
          status: assignedVehicle.status,
          batteryPct: Math.round(assignedVehicle.currentBatteryPct),
          type: assignedVehicle.type,
        }
      : null,
    updatedAt: rec.state.updatedAt,
  };
}
