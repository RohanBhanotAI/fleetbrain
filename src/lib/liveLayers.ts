import fs from "node:fs";
import path from "node:path";
import type { Coordinate } from "@/types/fleet";
import { haversineKm } from "@/lib/geo";
import {
  CAMBRIDGE_STREET_NODES,
  GODSVIEW_CAMBRIDGE_URL,
  type CorridorProbe,
  type HourlyDwellBucket,
  type LiveLayerField,
  type StreetIntelNode,
  type StreetNodeKind,
} from "@/lib/liveLayerCore";

export * from "@/lib/liveLayerCore";

export interface SignalDwellObservation {
  nodeId: string;
  nodeName: string;
  kind: StreetNodeKind;
  corridor: string;
  hour: number;
  waitSec: number;
  recordedAtIso: string;
}

export interface GpsDwellEvaluation {
  nearNode: { id: string; name: string; kind: StreetNodeKind; distanceM: number } | null;
  activeWaitSec: number;
  completedObservation: SignalDwellObservation | null;
  stuckAlert: {
    active: boolean;
    delayMin: number;
    corridor: string;
    reason: string;
  } | null;
}

const DWELL_FILE = path.join(process.cwd(), ".fleetbrain-signal-dwell.json");

interface DwellRuntimeState {
  memory: Record<string, Record<number, HourlyDwellBucket>>;
  activeByVehicle: Map<
    string,
    {
      node: StreetIntelNode | null;
      startedAtMs: number;
      lastLat: number;
      lastLng: number;
    }
  >;
  osmCache: Map<string, { fetchedAt: number; nodes: StreetIntelNode[] }>;
  probeCache: { fetchedAt: number; probes: CorridorProbe[]; sources: string[] } | null;
}

const g = globalThis as unknown as { __fleetbrainLiveLayers?: DwellRuntimeState };

function getRuntime(): DwellRuntimeState {
  if (!g.__fleetbrainLiveLayers) {
    let loadedMemory: Record<string, Record<number, HourlyDwellBucket>> = {};
    try {
      if (fs.existsSync(DWELL_FILE)) {
        loadedMemory = JSON.parse(fs.readFileSync(DWELL_FILE, "utf-8"));
      }
    } catch {
      loadedMemory = {};
    }
    g.__fleetbrainLiveLayers = {
      memory: loadedMemory,
      activeByVehicle: new Map(),
      osmCache: new Map(),
      probeCache: null,
    };
  }
  return g.__fleetbrainLiveLayers;
}

function persistDwellMemory(memory: Record<string, Record<number, HourlyDwellBucket>>) {
  try {
    fs.writeFileSync(DWELL_FILE, JSON.stringify(memory, null, 2), "utf-8");
  } catch {
    // Non-fatal in read-only serverless runtimes (AWS Amplify backs this with PostgreSQL 17)
  }
}

async function fetchLiveOverpassSignals(center: Coordinate, radiusKm: number): Promise<StreetIntelNode[]> {
  const rt = getRuntime();
  const cacheKey = `${center.lat.toFixed(2)},${center.lng.toFixed(2)},${Math.round(radiusKm)}`;
  const cached = rt.osmCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 6 * 60 * 60 * 1000) {
    return cached.nodes;
  }

  const radiusM = Math.min(12_000, Math.max(3_000, Math.round(radiusKm * 1000)));
  const query = `[out:json][timeout:6];(node["highway"="traffic_signals"](around:${radiusM},${center.lat.toFixed(
    4
  )},${center.lng.toFixed(4)});node["railway"="level_crossing"](around:${radiusM},${center.lat.toFixed(
    4
  )},${center.lng.toFixed(4)}););out body 120;`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) return [];
    const json = await resp.json();
    const elements = Array.isArray(json?.elements) ? json.elements : [];
    const nodes: StreetIntelNode[] = elements
      .filter((el: { lat?: number; lon?: number }) => Number.isFinite(el.lat) && Number.isFinite(el.lon))
      .slice(0, 110)
      .map((el: { id: number; lat: number; lon: number; tags?: Record<string, string> }) => {
        const isRail = el.tags?.railway === "level_crossing";
        return {
          id: `osm-${el.id}`,
          kind: isRail ? "rail_crossing" : "traffic_signal",
          name: el.tags?.name || (isRail ? "Railway Level Crossing" : "Signalized Intersection"),
          corridor: el.tags?.["addr:street"] || el.tags?.ref || "Local Arterial",
          lat: el.lat,
          lng: el.lon,
          baseDelaySec: isRail ? 85 : 28,
          rushMultiplier: isRail ? 1.35 : 1.5,
          source: "osm_overpass",
        };
      });

    rt.osmCache.set(cacheKey, { fetchedAt: Date.now(), nodes });
    return nodes;
  } catch {
    return [];
  }
}

async function fetchLiveCorridorProbes(center: Coordinate): Promise<{ probes: CorridorProbe[]; sources: string[] }> {
  const rt = getRuntime();
  if (rt.probeCache && Date.now() - rt.probeCache.fetchedAt < 3 * 60 * 1000) {
    return { probes: rt.probeCache.probes, sources: rt.probeCache.sources };
  }

  const probes: CorridorProbe[] = [];
  const sources: string[] = [];

  // 1. Ontario 511 live highway events when developer key is configured
  const apiKey = process.env.ONTARIO_511_API_KEY;
  if (apiKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const resp = await fetch(
        `https://511on.ca/api/v2/get/event?key=${encodeURIComponent(apiKey)}&format=json&lang=en`,
        { cache: "no-store", signal: controller.signal }
      );
      clearTimeout(timer);
      if (resp.ok) {
        const items = await resp.json();
        if (Array.isArray(items)) {
          sources.push("ontario_511_live");
          for (const it of items) {
            if (!Number.isFinite(it.Latitude) || !Number.isFinite(it.Longitude)) continue;
            if (haversineKm(center, { lat: it.Latitude, lng: it.Longitude }) > 30) continue;
            const isClosure = String(it.IsFullClosure || "").toLowerCase() === "true";
            probes.push({
              id: `511-${it.ID}`,
              corridor: String(it.RoadwayName || "Ontario Highway"),
              lat: Number(it.Latitude),
              lng: Number(it.Longitude),
              radiusKm: isClosure ? 1.2 : 0.85,
              delayMultiplier: isClosure ? 1.85 : 1.32,
              extraMinutes: isClosure ? 8 : 3,
              source: "ontario_511",
              advisory: `${it.RoadwayName || "Hwy"}: ${String(it.Description || "Active Incident").slice(0, 80)}`,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  // 2. Fleet GPS self-learned hot intersections become live corridor probes for the current hour
  const curHour = new Date().getHours();
  for (const [nodeId, byHour] of Object.entries(rt.memory)) {
    const bucket = byHour[curHour];
    if (bucket && bucket.samples >= 1 && bucket.avgSec >= 65) {
      const node = CAMBRIDGE_STREET_NODES.find((n) => n.id === nodeId);
      if (node) {
        probes.push({
          id: `gps-hot-${nodeId}`,
          corridor: node.corridor,
          lat: node.lat,
          lng: node.lng,
          radiusKm: 0.45,
          delayMultiplier: bucket.avgSec >= 110 ? 1.4 : 1.22,
          extraMinutes: Number((bucket.avgSec / 60).toFixed(1)),
          source: "fleet_gps",
          advisory: `GPS-learned wait at ${node.name} (${Math.round(bucket.avgSec)}s avg)`,
          updatedAt: bucket.lastUpdatedIso,
        });
      }
    }
  }
  if (Object.keys(rt.memory).length > 0) {
    sources.push("fleet_gps_signal_dwell");
  }

  rt.probeCache = { fetchedAt: Date.now(), probes, sources };
  return { probes, sources };
}

export async function buildLiveLayerField(
  center: Coordinate,
  options?: { radiusKm?: number; weatherSpeedMultiplier?: number; fastMode?: boolean }
): Promise<LiveLayerField> {
  const rt = getRuntime();
  const radiusKm = options?.radiusKm ?? 18;
  const weatherSpeedMultiplier = options?.weatherSpeedMultiplier ?? 1.0;

  const baseNodes = CAMBRIDGE_STREET_NODES.filter(
    (n) => haversineKm(center, n) <= Math.max(radiusKm, 25)
  );

  const sourcesActive = [
    "cambridge_arterial_signals",
    "rail_crossings",
    "school_zone_schedules",
    "ontario_511_cameras",
    "godsview_cambridge_directory",
  ];

  let extraOsm: StreetIntelNode[] = [];
  let probeRes: { probes: CorridorProbe[]; sources: string[] } = { probes: [], sources: [] };

  if (!options?.fastMode) {
    const [osmNodes, liveProbes] = await Promise.all([
      fetchLiveOverpassSignals(center, radiusKm),
      fetchLiveCorridorProbes(center),
    ]);
    extraOsm = osmNodes;
    probeRes = liveProbes;
    if (osmNodes.length > 0) sourcesActive.push("osm_overpass_live");
  } else {
    const cacheKey = `${center.lat.toFixed(2)},${center.lng.toFixed(2)},${Math.round(radiusKm)}`;
    const cachedOsm = rt.osmCache.get(cacheKey);
    if (cachedOsm) {
      extraOsm = cachedOsm.nodes;
      sourcesActive.push("osm_overpass_cached");
    }
    probeRes = await fetchLiveCorridorProbes(center);
  }

  for (const s of probeRes.sources) {
    if (!sourcesActive.includes(s)) sourcesActive.push(s);
  }

  const mergedNodes = [...baseNodes];
  for (const n of extraOsm) {
    const dup = baseNodes.some((b) => haversineKm(b, n) < 0.075);
    if (!dup) mergedNodes.push(n);
  }

  return {
    region: center,
    radiusKm,
    generatedAt: new Date().toISOString(),
    weatherSpeedMultiplier,
    nodes: mergedNodes,
    probes: probeRes.probes,
    dwellMemory: rt.memory,
    cameraDirectoryUrl: GODSVIEW_CAMBRIDGE_URL,
    sourcesActive,
  };
}

/**
 * Self-Learning Red-Light & Rail-Crossing Dwell Detector.
 * Called on every incoming iPhone / CarPlay GPS ping (POST /api/v1/location).
 */
export function evaluateGpsSignalDwell(
  vehicleId: string,
  ping: { lat: number; lng: number; speedKmh?: number; timestampIso: string },
  activeStopCoords: Coordinate[] = []
): GpsDwellEvaluation {
  const rt = getRuntime();
  const nowMs = Date.parse(ping.timestampIso) || Date.now();
  const speed = ping.speedKmh ?? 0;

  const atPatientStop = activeStopCoords.some((s) => haversineKm(s, ping) <= 0.085);
  if (atPatientStop) {
    rt.activeByVehicle.delete(vehicleId);
    return { nearNode: null, activeWaitSec: 0, completedObservation: null, stuckAlert: null };
  }

  let nearest: { node: StreetIntelNode; distM: number } | null = null;
  for (const node of CAMBRIDGE_STREET_NODES) {
    if (node.kind !== "traffic_signal" && node.kind !== "rail_crossing") continue;
    const distM = haversineKm(node, ping) * 1000;
    if (distM <= 65 && (!nearest || distM < nearest.distM)) {
      nearest = { node, distM };
    }
  }

  const prev = rt.activeByVehicle.get(vehicleId);
  let completedObservation: SignalDwellObservation | null = null;

  if (speed <= 6.0) {
    if (!prev) {
      rt.activeByVehicle.set(vehicleId, {
        node: nearest?.node ?? null,
        startedAtMs: nowMs,
        lastLat: ping.lat,
        lastLng: ping.lng,
      });
    } else if (!prev.node && nearest) {
      prev.node = nearest.node;
    }

    const active = rt.activeByVehicle.get(vehicleId)!;
    const waitSec = Math.max(0, Math.round((nowMs - active.startedAtMs) / 1000));

    const stuckAlert =
      waitSec >= 150
        ? {
            active: true,
            delayMin: Math.max(3, Math.round(waitSec / 60)),
            corridor: active.node?.corridor ?? "Current Corridor",
            reason:
              active.node?.kind === "rail_crossing"
                ? `Stopped ${waitSec}s at ${active.node.name} (likely freight train)`
                : active.node
                ? `Heavy red-light queue (${waitSec}s) at ${active.node.name}`
                : `Unexpected traffic standstill (${Math.round(waitSec / 60)} min)`,
          }
        : null;

    return {
      nearNode: nearest
        ? {
            id: nearest.node.id,
            name: nearest.node.name,
            kind: nearest.node.kind,
            distanceM: Math.round(nearest.distM),
          }
        : null,
      activeWaitSec: waitSec,
      completedObservation: null,
      stuckAlert,
    };
  }

  if (prev && prev.node) {
    const waitSec = Math.round((nowMs - prev.startedAtMs) / 1000);
    if (waitSec >= 10 && waitSec <= 600) {
      const hour = new Date(nowMs).getHours();
      const byHour = rt.memory[prev.node.id] ?? {};
      const existing = byHour[hour];
      const nextBucket: HourlyDwellBucket = existing
        ? {
            avgSec: Number((existing.avgSec * 0.7 + waitSec * 0.3).toFixed(1)),
            maxSec: Math.max(existing.maxSec, waitSec),
            samples: existing.samples + 1,
            lastUpdatedIso: new Date(nowMs).toISOString(),
          }
        : {
            avgSec: waitSec,
            maxSec: waitSec,
            samples: 1,
            lastUpdatedIso: new Date(nowMs).toISOString(),
          };
      byHour[hour] = nextBucket;
      rt.memory[prev.node.id] = byHour;
      rt.probeCache = null;
      persistDwellMemory(rt.memory);

      completedObservation = {
        nodeId: prev.node.id,
        nodeName: prev.node.name,
        kind: prev.node.kind,
        corridor: prev.node.corridor,
        hour,
        waitSec,
        recordedAtIso: nextBucket.lastUpdatedIso,
      };
    }
  }
  rt.activeByVehicle.delete(vehicleId);

  return {
    nearNode: nearest
      ? {
          id: nearest.node.id,
          name: nearest.node.name,
          kind: nearest.node.kind,
          distanceM: Math.round(nearest.distM),
        }
      : null,
    activeWaitSec: 0,
    completedObservation,
    stuckAlert: null,
  };
}

export function getSignalDwellSummary() {
  const rt = getRuntime();
  const entries: {
    nodeId: string;
    name: string;
    corridor: string;
    kind: StreetNodeKind;
    hour: number;
    avgSec: number;
    samples: number;
  }[] = [];

  let totalSamples = 0;
  for (const [nodeId, byHour] of Object.entries(rt.memory)) {
    const node = CAMBRIDGE_STREET_NODES.find((n) => n.id === nodeId);
    for (const [hourStr, bucket] of Object.entries(byHour)) {
      totalSamples += bucket.samples;
      entries.push({
        nodeId,
        name: node?.name ?? nodeId,
        corridor: node?.corridor ?? "Cambridge",
        kind: node?.kind ?? "traffic_signal",
        hour: Number(hourStr),
        avgSec: bucket.avgSec,
        samples: bucket.samples,
      });
    }
  }

  entries.sort((a, b) => b.avgSec - a.avgSec);
  return {
    totalSamples,
    monitoredSignals: Object.keys(rt.memory).length,
    topBottlenecks: entries.slice(0, 8),
  };
}
