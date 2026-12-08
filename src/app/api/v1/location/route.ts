import { NextRequest, NextResponse } from "next/server";
import { loadWorkspace, saveWorkspace } from "@/lib/workspaceStore";
import { haversineKm } from "@/lib/geo";
import { evaluateGpsSignalDwell, getSignalDwellSummary } from "@/lib/liveLayers";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export interface GpsPing {
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh?: number;
  headingDeg?: number;
  accuracyM?: number;
  timestampIso: string;
}

const globalGps = globalThis as unknown as {
  __fleetbrainGpsTrail?: Map<string, { pings: GpsPing[]; totalOdometerKm: number }>;
};

if (!globalGps.__fleetbrainGpsTrail) {
  globalGps.__fleetbrainGpsTrail = new Map();
}

const gpsStore = globalGps.__fleetbrainGpsTrail;

/**
 * Live GPS Location Ingestion API — POST /api/v1/location
 * Called continuously by the native iOS / CarPlay app (CoreLocation) or mobile browser (Geolocation API).
 * Updates the vehicle's live map position and accumulates real GPS-measured CRA mileage km.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  try {
    const body = await req.json();
    const vehicleId: string = body.vehicleId || "veh-1";
    const lat = Number(body.lat);
    const lng = Number(body.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return NextResponse.json(
        { ok: false, error: "Valid lat and lng coordinates are required." },
        { status: 400 }
      );
    }

    const ping: GpsPing = {
      vehicleId,
      lat,
      lng,
      speedKmh: Number.isFinite(body.speedKmh) ? Number(body.speedKmh) : undefined,
      headingDeg: Number.isFinite(body.headingDeg) ? Number(body.headingDeg) : undefined,
      accuracyM: Number.isFinite(body.accuracyM) ? Number(body.accuracyM) : undefined,
      timestampIso: body.timestampIso || new Date().toISOString(),
    };

    const existing = gpsStore.get(vehicleId) ?? { pings: [], totalOdometerKm: 0 };
    const prev = existing.pings[existing.pings.length - 1];
    if (prev) {
      const stepKm = haversineKm({ lat: prev.lat, lng: prev.lng }, { lat, lng });
      // Filter GPS jitter (<15m) and unrealistic jumps (>20km in 1 ping)
      if (stepKm >= 0.015 && stepKm <= 20) {
        existing.totalOdometerKm = Number((existing.totalOdometerKm + stepKm).toFixed(3));
      }
    }
    existing.pings = [...existing.pings.slice(-240), ping];
    gpsStore.set(vehicleId, existing);

    // Update vehicle live coordinates in authenticated user's isolated workspace
    const ws = loadWorkspace(auth.user.id);
    let updated = false;
    const nextVehicles = ws.vehicles.map((v) => {
      if (v.id === vehicleId || v.code === vehicleId) {
        updated = true;
        return {
          ...v,
          currentPos: { lat, lng },
          headingDeg: ping.headingDeg ?? v.headingDeg,
        };
      }
      return v;
    });

    if (updated) {
      saveWorkspace({ ...ws, vehicles: nextVehicles }, auth.user.id);
    }

    // Real-Time Red-Light & Rail-Crossing Dwell Detection (Self-Learning FleetBrain Loop)
    const activeStops = ws.stops
      .filter((s) => s.status !== "delivered" && s.status !== "failed")
      .map((s) => ({ lat: s.lat, lng: s.lng }));
    const dwell = evaluateGpsSignalDwell(vehicleId, ping, activeStops);

    return NextResponse.json({
      ok: true,
      vehicleId,
      latest: ping,
      odometerKm: existing.totalOdometerKm,
      craMileageCad: Number((existing.totalOdometerKm * 0.7).toFixed(2)),
      trailCount: existing.pings.length,
      signalDwell: dwell,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid GPS payload" },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  const { searchParams } = new URL(req.url);
  const vehicleId = searchParams.get("vehicleId") || "veh-1";
  const record = gpsStore.get(vehicleId);

  return NextResponse.json({
    ok: true,
    vehicleId,
    latest: record?.pings[record.pings.length - 1] ?? null,
    odometerKm: record?.totalOdometerKm ?? 0,
    craMileageCad: Number(((record?.totalOdometerKm ?? 0) * 0.7).toFixed(2)),
    trail: record?.pings ?? [],
    dwellSummary: getSignalDwellSummary(),
  });
}
