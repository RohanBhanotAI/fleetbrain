import { NextRequest, NextResponse } from "next/server";
import { CAMBRIDGE_HIGHWAY_CAMERAS } from "@/lib/realApis";
import { haversineKm } from "@/lib/geo";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * FleetBrain Conditions API — GET /api/v1/conditions?lat=...&lng=...
 * Requires authenticated session (cookie or Bearer token).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  const { searchParams } = new URL(req.url);
  const lat = parseFloat(searchParams.get("lat") || "43.3616");
  const lng = parseFloat(searchParams.get("lng") || "-80.3144");
  const apiKey = process.env.ONTARIO_511_API_KEY;

  const cameras = CAMBRIDGE_HIGHWAY_CAMERAS.filter(
    (c) => haversineKm({ lat, lng }, c) <= 40
  );

  let liveEvents: { id: string; roadway: string; description: string; lat: number; lng: number }[] =
    [];
  let source = "ontario_511_corridor_directory";

  if (apiKey) {
    try {
      const resp = await fetch(
        `https://511on.ca/api/v2/get/event?key=${encodeURIComponent(apiKey)}&format=json&lang=en`,
        { cache: "no-store" }
      );
      if (resp.ok) {
        const items = await resp.json();
        if (Array.isArray(items)) {
          liveEvents = items
            .filter(
              (it) =>
                Number.isFinite(it.Latitude) &&
                Number.isFinite(it.Longitude) &&
                haversineKm({ lat, lng }, { lat: it.Latitude, lng: it.Longitude }) <= 35
            )
            .slice(0, 15)
            .map((it) => ({
              id: String(it.ID),
              roadway: String(it.RoadwayName || "Ontario Highway"),
              description: String(it.Description || "Active Traffic Event"),
              lat: Number(it.Latitude),
              lng: Number(it.Longitude),
            }));
          source = "ontario_511_live_api";
        }
      }
    } catch {
      // keep fallback directory
    }
  }

  return NextResponse.json({
    ok: true,
    apiVersion: "v1",
    region: { lat, lng },
    source,
    ontario511Connected: Boolean(apiKey),
    cameraDirectoryUrl: "https://godsviewai.com/live-cameras/cambridge-on",
    cameras,
    events: liveEvents,
  });
}
