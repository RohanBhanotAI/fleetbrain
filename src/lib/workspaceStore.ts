import fs from "fs";
import path from "path";
import type {
  ChargingStation,
  DeliveryStop,
  DispatchSolution,
  HazardZone,
  Vehicle,
} from "@/types/fleet";

export interface RealDepot {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
}

export interface RealWorkspaceData {
  id: string;
  updatedAt: string;
  depot: RealDepot;
  vehicles: Vehicle[];
  stops: DeliveryStop[];
  chargingStations: ChargingStation[];
  hazards: HazardZone[];
  solution: DispatchSolution | null;
  matrixSource?: string;
  lunchBreakEnabled?: boolean;
  delayOffsetMin?: number;
}

const DATA_FILE = path.join(process.cwd(), ".fleetbrain-workspace.json");
const memWorkspaces = new Map<string, RealWorkspaceData>();

function safeOwnerFile(ownerId: string): string {
  if (!ownerId || ownerId === "default") return DATA_FILE;
  const clean = ownerId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return path.join(process.cwd(), `.fleetbrain-workspace-${clean}.json`);
}

function createDefaultWorkspace(ownerId = "default"): RealWorkspaceData {
  const depot: RealDepot = {
    id: "depot-main",
    name: "Home",
    address: "50 Dickson St, Cambridge, ON",
    lat: 43.3601,
    lng: -80.3127,
  };

  return {
    id: ownerId,
    updatedAt: new Date().toISOString(),
    depot,
    vehicles: [
      {
        id: "veh-1",
        code: "CAR-1",
        name: "Primary Care Vehicle (EV/Hybrid)",
        driverName: "Clinician 1",
        type: "ev_van",
        color: "#0A7B73",
        capacityKg: 350,
        batteryCapacityKwh: 75,
        currentBatteryPct: 90,
        kwhPerKm: 0.22,
        costPerKmUsd: 0.7, // CRA reimbursement reference
        co2KgPerKm: 0.0,
        speedKmh: 42,
        shiftStartMin: 510, // 8:30 AM
        shiftEndMin: 1020, // 5:00 PM
        coldChain: true,
        status: "active",
        currentPos: { lat: depot.lat, lng: depot.lng },
      },
    ],
    stops: [],
    chargingStations: [],
    hazards: [],
    solution: null,
    lunchBreakEnabled: true,
    delayOffsetMin: 0,
  };
}

export function loadWorkspace(ownerId = "default"): RealWorkspaceData {
  const cached = memWorkspaces.get(ownerId);
  if (cached) return cached;

  const targetFile = safeOwnerFile(ownerId);
  try {
    if (fs.existsSync(targetFile)) {
      const raw = fs.readFileSync(targetFile, "utf8");
      const parsed = JSON.parse(raw) as RealWorkspaceData;
      if (parsed && parsed.depot && Array.isArray(parsed.vehicles) && Array.isArray(parsed.stops)) {
        memWorkspaces.set(ownerId, parsed);
        return parsed;
      }
    }
  } catch {
    // fallback to clean Cambridge, ON default
  }
  const fresh = createDefaultWorkspace(ownerId);
  saveWorkspace(fresh, ownerId);
  return fresh;
}

export function saveWorkspace(data: RealWorkspaceData, ownerId = "default"): RealWorkspaceData {
  const updated: RealWorkspaceData = {
    ...data,
    id: ownerId,
    updatedAt: new Date().toISOString(),
  };
  memWorkspaces.set(ownerId, updated);
  try {
    fs.writeFileSync(safeOwnerFile(ownerId), JSON.stringify(updated, null, 2), "utf8");
  } catch {
    // ignore read-only FS on serverless runtime
  }
  return updated;
}
