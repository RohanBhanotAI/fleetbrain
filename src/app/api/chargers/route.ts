import { NextRequest, NextResponse } from "next/server";
import type { ChargingStation } from "@/types/fleet";

export const dynamic = "force-dynamic";

const cache = new Map<string, { ts: number; stations: ChargingStation[] }>();

interface OverpassNode {
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * Fetches REAL EV charging stations near a given lat/lng from OpenStreetMap (Overpass API).
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lat = parseFloat(searchParams.get("lat") || "");
  const lng = parseFloat(searchParams.get("lng") || "");
  const radiusM = Math.min(25000, Math.max(2000, parseInt(searchParams.get("radius") || "12000", 10)));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ stations: [], error: "lat and lng required" }, { status: 400 });
  }

  const key = `${lat.toFixed(2)},${lng.toFixed(2)},${radiusM}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.ts < 1000 * 60 * 15) {
    return NextResponse.json({ stations: cached.stations, source: "openstreetmap_cache" });
  }

  const query = `[out:json][timeout:10];(node["amenity"="charging_station"](around:${radiusM},${lat},${lng});way["amenity"="charging_station"](around:${radiusM},${lat},${lng}););out center 20;`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    const resp = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "FleetBrain-Logistics/1.0",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      return NextResponse.json({ stations: [], source: "overpass_unavailable" });
    }

    const json = await resp.json();
    const elements: OverpassNode[] = json?.elements ?? [];

    const stations: ChargingStation[] = elements
      .map((el) => {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        if (!Number.isFinite(elLat) || !Number.isFinite(elLng)) return null;

        const tags = el.tags ?? {};
        const name =
          tags.name ||
          tags.operator ||
          tags.network ||
          tags.brand ||
          "Public EV Charging Station";

        // Parse kW output if tagged in OSM
        const outputRaw =
          tags["socket:type2_combo:output"] ||
          tags["socket:chademo:output"] ||
          tags["socket:tesla_supercharger:output"] ||
          tags["charging_station:output"] ||
          tags.output ||
          "";
        const kwMatch = outputRaw.match(/(\d+(?:\.\d+)?)/);
        const isSuper = /supercharger|electrify|evgo|fast|dcfc/i.test(name);
        const powerKw = kwMatch ? Math.round(parseFloat(kwMatch[1])) : isSuper ? 150 : 50;
        const stalls = parseInt(tags.capacity || "4", 10) || 4;

        return {
          id: `osm-chg-${el.id}`,
          name,
          lat: elLat as number,
          lng: elLng as number,
          powerKw,
          stalls,
          costPerKwhUsd: powerKw >= 150 ? 0.36 : 0.28,
        };
      })
      .filter((s): s is ChargingStation => s !== null)
      .slice(0, 12);

    cache.set(key, { ts: Date.now(), stations });
    return NextResponse.json({ stations, source: "openstreetmap_live" });
  } catch {
    return NextResponse.json({ stations: [], source: "overpass_timeout" });
  }
}
