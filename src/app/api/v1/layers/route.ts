import { NextRequest, NextResponse } from "next/server";
import {
  buildLiveLayerField,
  getSignalDwellSummary,
  GODSVIEW_CAMBRIDGE_URL,
} from "@/lib/liveLayers";

export const dynamic = "force-dynamic";

/**
 * Public FleetBrain Live Layers API — GET /api/v1/layers?lat=43.3616&lng=-80.3144&radiusKm=18
 * Returns fused street intelligence layers:
 * - Traffic lights (Cambridge arterial signals + OSM Overpass)
 * - Freight rail crossings (CP/CN)
 * - Active school zones
 * - Highway cameras (Ontario 511 + GodsView Cambridge directory)
 * - Live corridor probes & GPS-learned red-light dwell heatmap
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lat = parseFloat(searchParams.get("lat") || "43.3616");
  const lng = parseFloat(searchParams.get("lng") || "-80.3144");
  const radiusKm = Math.min(35, Math.max(5, parseFloat(searchParams.get("radiusKm") || "18")));
  const weatherSpeedMultiplier = parseFloat(searchParams.get("weatherMult") || "1.0");
  const fastMode = searchParams.get("fast") === "1";

  const field = await buildLiveLayerField(
    { lat, lng },
    { radiusKm, weatherSpeedMultiplier, fastMode }
  );

  const signals = field.nodes.filter((n) => n.kind === "traffic_signal");
  const railCrossings = field.nodes.filter((n) => n.kind === "rail_crossing");
  const schoolZones = field.nodes.filter((n) => n.kind === "school_zone");
  const cameras = field.nodes.filter((n) => n.kind === "camera");
  const closures = field.nodes.filter((n) => n.kind === "road_closure");
  const dwellStats = getSignalDwellSummary();

  return NextResponse.json({
    ok: true,
    apiVersion: "v1",
    generatedAt: field.generatedAt,
    region: field.region,
    radiusKm: field.radiusKm,
    sourcesActive: field.sourcesActive,
    cameraDirectoryUrl: GODSVIEW_CAMBRIDGE_URL,
    counts: {
      trafficLights: signals.length,
      railCrossings: railCrossings.length,
      schoolZones: schoolZones.length,
      cameras: cameras.length,
      closures: closures.length,
      liveProbes: field.probes.length,
    },
    dwellStats,
    probes: field.probes,
    nodes: field.nodes,
  });
}
