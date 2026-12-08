import { NextRequest, NextResponse } from "next/server";
import {
  STRATEGY_PRESETS,
  solveALNS,
  type RealRoadMatrix,
} from "@/lib/solver";
import { buildLiveLayerField, getSignalDwellSummary } from "@/lib/liveLayers";
import { requireAuth } from "@/lib/auth";
import type {
  ChargingStation,
  DeliveryStop,
  HazardZone,
  StrategyMode,
  Vehicle,
} from "@/types/fleet";

export const dynamic = "force-dynamic";

const ONTARIO_CRA_RATE_PER_KM = 0.7;

/**
 * Public FleetBrain REST API v1 — POST /api/v1/optimize
 * Designed for direct integration by home-care agencies, logistics platforms, and native iOS/Android apps.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  try {
    const body = await req.json();

    const depot = body.depot;
    const vehicles: Vehicle[] = body.vehicles ?? [];
    const stops: DeliveryStop[] = body.stops ?? [];
    const chargingStations: ChargingStation[] = body.chargingStations ?? [];
    const hazards: HazardZone[] = body.hazards ?? [];
    const strategy: StrategyMode = body.strategy ?? "balanced";
    const roadMatrix: RealRoadMatrix | undefined = body.roadMatrix;
    const weatherSpeedMultiplier = Number(body.weatherSpeedMultiplier ?? 1.0);
    const delayOffsetMin = Number(body.delayOffsetMin ?? 0);
    const lunchBreakEnabled = Boolean(body.lunchBreak?.enabled);
    const lunchStartMin = Number(body.lunchBreak?.startMin ?? 720); // 12:00 PM
    const lunchDurationMin = Number(body.lunchBreak?.durationMin ?? 30);

    if (!depot || !Number.isFinite(depot.lat) || !Number.isFinite(depot.lng)) {
      return NextResponse.json(
        { ok: false, error: "Valid depot { name, lat, lng } is required." },
        { status: 400 }
      );
    }

    if (!Array.isArray(vehicles) || vehicles.length === 0) {
      return NextResponse.json(
        { ok: false, error: "At least one vehicle is required." },
        { status: 400 }
      );
    }

    if (!Array.isArray(stops) || stops.length === 0) {
      return NextResponse.json(
        { ok: false, error: "At least one stop is required." },
        { status: 400 }
      );
    }

    // Build fused Live Layers Field in fastMode (<2ms) — traffic lights, rail crossings,
    // school zones, live probes, and GPS-learned red-light dwell memory!
    const liveLayers = await buildLiveLayerField(
      { lat: depot.lat, lng: depot.lng },
      { radiusKm: 20, weatherSpeedMultiplier, fastMode: true }
    );

    // Apply live delay offset (weatherSpeedMultiplier is now applied cleanly inside liveLayers)
    const adjustedVehicles: Vehicle[] = vehicles.map((v) => ({
      ...v,
      shiftStartMin: (v.shiftStartMin ?? 480) + delayOffsetMin,
      speedKmh: Math.max(14, v.speedKmh ?? 36),
    }));

    const solution = solveALNS({
      depot,
      vehicles: adjustedVehicles,
      stops,
      chargingStations,
      hazards,
      weights: STRATEGY_PRESETS[strategy] ?? STRATEGY_PRESETS.balanced,
      roadMatrix,
      liveLayers,
      iterations: 65,
    });

    // Optional protected lunch break shift adjustment for clinicians/drivers
    const formattedRoutes = solution.routes.map((r) => {
      let lunchApplied = false;
      let lunchAtMin: number | null = null;
      const nodes = r.nodes.map((n) => {
        if (
          lunchBreakEnabled &&
          !lunchApplied &&
          n.kind === "stop" &&
          n.arrivalMin >= lunchStartMin
        ) {
          lunchApplied = true;
          lunchAtMin = Math.round(n.arrivalMin);
        }
        if (lunchApplied && n.kind !== "depot_start") {
          const newArr = n.arrivalMin + lunchDurationMin;
          const newDep = n.departureMin + lunchDurationMin;
          const newLate = n.windowEndMin ? Math.max(0, newArr - n.windowEndMin) : n.lateMin;
          return {
            ...n,
            arrivalMin: newArr,
            departureMin: newDep,
            lateMin: newLate,
          };
        }
        return n;
      });

      const waypoints = nodes
        .filter((n) => n.kind === "stop" || n.kind === "charge")
        .map((n) => `${n.lat.toFixed(5)},${n.lng.toFixed(5)}`);
      const origin = `${depot.lat.toFixed(5)},${depot.lng.toFixed(5)}`;
      const googleMapsUrl =
        waypoints.length > 0
          ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
              origin
            )}&destination=${encodeURIComponent(origin)}&waypoints=${encodeURIComponent(
              waypoints.slice(0, 9).join("|")
            )}&travelmode=driving`
          : null;

      // Apple Maps multi-stop URL for iOS devices
      const appleMapsUrl =
        waypoints.length > 0
          ? `https://maps.apple.com/?saddr=${encodeURIComponent(
              origin
            )}&daddr=${waypoints.map((w) => encodeURIComponent(w)).join("+to:")}&dirflg=d`
          : null;

      return {
        ...r,
        nodes,
        lunchBreakAtMin: lunchAtMin,
        lunchDurationMin: lunchApplied ? lunchDurationMin : 0,
        estimatedReimbursementCad: Number(
          (r.totalDistanceKm * ONTARIO_CRA_RATE_PER_KM).toFixed(2)
        ),
        navigation: {
          googleMapsUrl,
          appleMapsUrl,
        },
      };
    });

    const totalDistanceKm = Number(
      formattedRoutes.reduce((a, r) => a + r.totalDistanceKm, 0).toFixed(2)
    );
    const totalReimbursementCad = Number(
      (totalDistanceKm * ONTARIO_CRA_RATE_PER_KM).toFixed(2)
    );

    const totalLayerDelayMin = Number(
      formattedRoutes.reduce((a, r) => a + (r.totalLayerDelayMin ?? 0), 0).toFixed(1)
    );
    const totalTrafficLights = formattedRoutes.reduce(
      (a, r) => a + (r.trafficLightsCount ?? 0),
      0
    );
    const totalRailCrossings = formattedRoutes.reduce(
      (a, r) => a + (r.railCrossingsCount ?? 0),
      0
    );

    return NextResponse.json({
      ok: true,
      apiVersion: "v1",
      engine: "fleetbrain-td-alns-live-layers-v2",
      weatherSpeedMultiplier,
      delayOffsetMin,
      liveLayersSummary: {
        sourcesActive: liveLayers.sourcesActive,
        monitoredNodes: liveLayers.nodes.length,
        activeProbes: liveLayers.probes.length,
        cameraDirectoryUrl: liveLayers.cameraDirectoryUrl,
        totalLayerDelayMin,
        totalTrafficLights,
        totalRailCrossings,
        dwellMemory: getSignalDwellSummary(),
      },
      metrics: {
        ...solution.metrics,
        totalDistanceKm,
        totalLayerDelayMin,
        craRatePerKmCad: ONTARIO_CRA_RATE_PER_KM,
        estimatedReimbursementCad: totalReimbursementCad,
      },
      routes: formattedRoutes,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Optimization error" },
      { status: 400 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    service: "FleetBrain Routing & Dispatch API",
    version: "v1",
    endpoints: {
      optimize: "POST /api/v1/optimize",
      conditions: "GET /api/v1/conditions?lat=43.3616&lng=-80.3144",
    },
    docs: "Send depot, vehicles[], stops[] (with serviceMin, windowStartMin, windowEndMin), optional lunchBreak, and optional roadMatrix to receive optimized routes, ETAs, Apple Maps / Google Maps deep links, and CRA mileage reimbursement.",
  });
}
