import type { HazardZone, VehicleRoute } from "@/types/fleet";
import { buildHazardAwarePolyline, segmentIntersectsPolygon } from "@/lib/geo";

const routeCache = new Map<string, [number, number][]>();

/**
 * Fetches real street-network geometry via public OSRM for a vehicle route.
 * Automatically falls back to hazard-perimeter-aware geometry if hazards intersect
 * or if the external routing API is unavailable/rate-limited.
 */
export async function fetchRealStreetGeometry(
  route: VehicleRoute,
  hazards: HazardZone[]
): Promise<[number, number][]> {
  const coords = route.nodes.map((n) => ({ lat: n.lat, lng: n.lng }));
  if (coords.length < 2) {
    return coords.map((c) => [c.lng, c.lat]);
  }

  // If hazards exist, check whether any leg intersects a painted hazard polygon.
  // For hazard-crossing legs, use our explicit perimeter detour so routes visibly bend around floods!
  const hasHazardIntersection =
    hazards.length > 0 &&
    coords.some(
      (c, i) =>
        i < coords.length - 1 &&
        hazards.some((hz) => segmentIntersectsPolygon(c, coords[i + 1], hz.polygon))
    );

  if (hasHazardIntersection) {
    return buildHazardAwarePolyline(coords, hazards);
  }

  const key = coords.map((c) => `${c.lng.toFixed(4)},${c.lat.toFixed(4)}`).join(";");
  const cached = routeCache.get(key);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3200);
    const url = `https://router.project-osrm.org/route/v1/driving/${key}?overview=full&geometries=geojson`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!resp.ok) throw new Error(`OSRM HTTP ${resp.status}`);
    const data = await resp.json();
    const geometry: [number, number][] | undefined = data?.routes?.[0]?.geometry?.coordinates;
    if (geometry && geometry.length >= 2) {
      routeCache.set(key, geometry);
      return geometry;
    }
  } catch {
    // Graceful fallback to clean hazard-aware polyline
  }

  return buildHazardAwarePolyline(coords, hazards);
}

/**
 * Interpolates a vehicle's [lng, lat] and heading along its route geometry at simulation time `simTimeMin`.
 */
export function interpolateVehiclePosition(
  route: VehicleRoute,
  simTimeMin: number
): { lat: number; lng: number; headingDeg: number; progressPct: number; activeNodeIndex: number } {
  const nodes = route.nodes;
  if (nodes.length === 0) {
    return { lat: 0, lng: 0, headingDeg: 0, progressPct: 0, activeNodeIndex: 0 };
  }
  if (nodes.length === 1) {
    return {
      lat: nodes[0].lat,
      lng: nodes[0].lng,
      headingDeg: 0,
      progressPct: 100,
      activeNodeIndex: 0,
    };
  }

  const firstTime = nodes[0].departureMin;
  const lastTime = nodes[nodes.length - 1].arrivalMin;

  if (simTimeMin <= firstTime) {
    return {
      lat: nodes[0].lat,
      lng: nodes[0].lng,
      headingDeg: 0,
      progressPct: 0,
      activeNodeIndex: 0,
    };
  }
  if (simTimeMin >= lastTime) {
    const last = nodes[nodes.length - 1];
    return {
      lat: last.lat,
      lng: last.lng,
      headingDeg: 0,
      progressPct: 100,
      activeNodeIndex: nodes.length - 1,
    };
  }

  // Find active segment between nodes[i] and nodes[i+1]
  let activeNodeIndex = 0;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    if (simTimeMin <= a.departureMin) {
      // Dwell at node a (delivering or fast-charging)
      return {
        lat: a.lat,
        lng: a.lng,
        headingDeg: 0,
        progressPct: ((simTimeMin - firstTime) / Math.max(1, lastTime - firstTime)) * 100,
        activeNodeIndex: i,
      };
    }
    if (simTimeMin <= b.arrivalMin) {
      activeNodeIndex = i;
      const t = (simTimeMin - a.departureMin) / Math.max(0.01, b.arrivalMin - a.departureMin);

      // If we have detailed street geometry, interpolate smoothly along it proportionally
      const geom = route.roadGeometry;
      if (geom && geom.length >= 2) {
        const overallT = (simTimeMin - firstTime) / Math.max(1, lastTime - firstTime);
        const exactIdx = overallT * (geom.length - 1);
        const idx0 = Math.min(geom.length - 2, Math.max(0, Math.floor(exactIdx)));
        const localT = exactIdx - idx0;
        const p0 = geom[idx0];
        const p1 = geom[idx0 + 1];
        const lng = p0[0] + (p1[0] - p0[0]) * localT;
        const lat = p0[1] + (p1[1] - p0[1]) * localT;
        const headingDeg =
          ((Math.atan2(p1[0] - p0[0], p1[1] - p0[1]) * 180) / Math.PI + 360) % 360;
        return { lat, lng, headingDeg, progressPct: overallT * 100, activeNodeIndex };
      }

      const lat = a.lat + (b.lat - a.lat) * t;
      const lng = a.lng + (b.lng - a.lng) * t;
      const headingDeg =
        ((Math.atan2(b.lng - a.lng, b.lat - a.lat) * 180) / Math.PI + 360) % 360;
      return {
        lat,
        lng,
        headingDeg,
        progressPct: ((simTimeMin - firstTime) / Math.max(1, lastTime - firstTime)) * 100,
        activeNodeIndex,
      };
    }
  }

  const last = nodes[nodes.length - 1];
  return {
    lat: last.lat,
    lng: last.lng,
    headingDeg: 0,
    progressPct: 100,
    activeNodeIndex: nodes.length - 1,
  };
}
