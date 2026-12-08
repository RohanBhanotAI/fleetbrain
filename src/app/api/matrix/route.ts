import { NextRequest, NextResponse } from "next/server";
import type { Coordinate } from "@/types/fleet";
import { roadDistanceKm } from "@/lib/geo";

export const dynamic = "force-dynamic";

/**
 * Fetches REAL street-network driving distances (km) and durations (minutes)
 * between all provided coordinates using the OSRM Table API.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const coordinates: Coordinate[] = body.coordinates ?? [];

    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      return NextResponse.json({ distancesKm: [], durationsMin: [], source: "empty" });
    }

    // OSRM public table API supports up to ~100 coordinates cleanly
    if (coordinates.length <= 90) {
      try {
        const coordStr = coordinates
          .map((c) => `${c.lng.toFixed(5)},${c.lat.toFixed(5)}`)
          .join(";");
        const url = `https://router.project-osrm.org/table/v1/driving/${coordStr}?annotations=distance,duration`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: { "User-Agent": "FleetBrain-Logistics/1.0" },
        });
        clearTimeout(timeout);

        if (resp.ok) {
          const data = await resp.json();
          if (data.code === "Ok" && Array.isArray(data.distances) && Array.isArray(data.durations)) {
            const distancesKm: number[][] = data.distances.map((row: (number | null)[], i: number) =>
              row.map((val, j) =>
                val !== null && Number.isFinite(val)
                  ? Number((val / 1000).toFixed(3))
                  : Number(roadDistanceKm(coordinates[i], coordinates[j]).toFixed(3))
              )
            );
            const durationsMin: number[][] = data.durations.map((row: (number | null)[], i: number) =>
              row.map((val, j) =>
                val !== null && Number.isFinite(val)
                  ? Number((val / 60).toFixed(2))
                  : Number(((roadDistanceKm(coordinates[i], coordinates[j]) / 32) * 60).toFixed(2))
              )
            );
            return NextResponse.json({ distancesKm, durationsMin, source: "osrm_real_roads" });
          }
        }
      } catch {
        // Fallback below
      }
    }

    // Clean fallback matrix if OSRM is temporarily unreachable
    const distancesKm = coordinates.map((a) =>
      coordinates.map((b) => Number(roadDistanceKm(a, b).toFixed(3)))
    );
    const durationsMin = distancesKm.map((row) =>
      row.map((km) => Number(((km / 32) * 60).toFixed(2)))
    );
    return NextResponse.json({ distancesKm, durationsMin, source: "fallback_estimated" });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Matrix error" },
      { status: 400 }
    );
  }
}
