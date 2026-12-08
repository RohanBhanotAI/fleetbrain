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

function createDefaultWorkspace(): RealWorkspaceData {
  const depot: RealDepot = {
    id: "depot-main",
    name: "Cambridge Base",
    address: "50 Dickson St, Cambridge, ON",
    lat: 43.3601,
    lng: -80.3127,
  };

  return {
    id: "default",
    updatedAt: new Date().toISOString(),
    depot,
    vehicles: [
      {
        id: "veh-1",
        code: "CAR-1",
        name: "Primary Care Vehicle (EV/Hybrid)",
        driverName: "Clinician 1",
        type: "ev_van",
        color: "#2563EB",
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

export function loadWorkspace(): RealWorkspaceData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw) as RealWorkspaceData;
      if (parsed && parsed.depot && Array.isArray(parsed.vehicles) && Array.isArray(parsed.stops)) {
        return parsed;
      }
    }
  } catch {
    // fallback to clean Cambridge, ON default
  }
  const fresh = createDefaultWorkspace();
  saveWorkspace(fresh);
  return fresh;
}

export function saveWorkspace(data: RealWorkspaceData): RealWorkspaceData {
  const updated: RealWorkspaceData = {
    ...data,
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(updated, null, 2), "utf8");
  } catch {
    // ignore read-only FS
  }
  return updated;
}
