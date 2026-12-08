import type { Coordinate, HazardZone } from "@/types/fleet";

const EARTH_RADIUS_KM = 6371;
const URBAN_ROAD_FACTOR = 1.28; // realistic city grid tortuosity vs crow-flies

export function haversineKm(a: Coordinate, b: Coordinate): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function roadDistanceKm(a: Coordinate, b: Coordinate): number {
  return haversineKm(a, b) * URBAN_ROAD_FACTOR;
}

export function isPointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;

    const intersect =
      yi > point.lat !== yj > point.lat &&
      point.lng < ((xj - xi) * (point.lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function orientation(p: Coordinate, q: Coordinate, r: Coordinate): number {
  const val = (q.lat - p.lat) * (r.lng - q.lng) - (q.lng - p.lng) * (r.lat - q.lat);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(p: Coordinate, q: Coordinate, r: Coordinate): boolean {
  return (
    q.lng <= Math.max(p.lng, r.lng) &&
    q.lng >= Math.min(p.lng, r.lng) &&
    q.lat <= Math.max(p.lat, r.lat) &&
    q.lat >= Math.min(p.lat, r.lat)
  );
}

export function segmentsIntersect(
  p1: Coordinate,
  q1: Coordinate,
  p2: Coordinate,
  q2: Coordinate
): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

export function segmentIntersectsPolygon(
  a: Coordinate,
  b: Coordinate,
  polygon: Coordinate[]
): boolean {
  if (polygon.length < 3) return false;
  if (isPointInPolygon(a, polygon) || isPointInPolygon(b, polygon)) return true;
  const mid: Coordinate = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  if (isPointInPolygon(mid, polygon)) return true;

  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    if (segmentsIntersect(a, b, p1, p2)) return true;
  }
  return false;
}

export function countHazardCrossings(
  a: Coordinate,
  b: Coordinate,
  hazards: HazardZone[]
): { count: number; extraKm: number } {
  let count = 0;
  let extraKm = 0;
  for (const hz of hazards) {
    if (segmentIntersectsPolygon(a, b, hz.polygon)) {
      count += 1;
      extraKm += hz.penaltyKm;
    }
  }
  return { count, extraKm };
}

/**
 * Computes a clean visual detour around a hazard polygon when routing a segment
 * that crosses it, so routes physically bend around flooded/closed zones on the 3D map.
 */
export function buildHazardAwarePolyline(
  points: Coordinate[],
  hazards: HazardZone[]
): [number, number][] {
  if (points.length === 0) return [];
  const result: [number, number][] = [[points[0].lng, points[0].lat]];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];

    const blockingHazard = hazards.find((hz) =>
      segmentIntersectsPolygon(a, b, hz.polygon)
    );

    if (blockingHazard && blockingHazard.polygon.length >= 3) {
      const detour = computePerimeterDetour(a, b, blockingHazard.polygon);
      for (const wp of detour) {
        result.push([wp.lng, wp.lat]);
      }
    }
    result.push([b.lng, b.lat]);
  }
  return result;
}

function computePerimeterDetour(
  a: Coordinate,
  b: Coordinate,
  polygon: Coordinate[]
): Coordinate[] {
  // Expand vertices slightly outward from centroid so routes hug outside perimeter cleanly
  const centroid = polygon.reduce(
    (acc, p) => ({ lat: acc.lat + p.lat / polygon.length, lng: acc.lng + p.lng / polygon.length }),
    { lat: 0, lng: 0 }
  );
  const padded = polygon.map((p) => ({
    lat: centroid.lat + (p.lat - centroid.lat) * 1.22,
    lng: centroid.lng + (p.lng - centroid.lng) * 1.22,
  }));

  // Pick the 2-vertex perimeter arc (clockwise vs counter-clockwise) with shortest total length
  let entryIdx = 0;
  let exitIdx = 0;
  let bestEntry = Infinity;
  let bestExit = Infinity;

  padded.forEach((v, idx) => {
    const da = haversineKm(a, v);
    const db = haversineKm(b, v);
    if (da < bestEntry) {
      bestEntry = da;
      entryIdx = idx;
    }
    if (db < bestExit) {
      bestExit = db;
      exitIdx = idx;
    }
  });

  const n = padded.length;
  const cw: Coordinate[] = [];
  for (let i = entryIdx; ; i = (i + 1) % n) {
    cw.push(padded[i]);
    if (i === exitIdx) break;
    if (cw.length > n) break;
  }

  const ccw: Coordinate[] = [];
  for (let i = entryIdx; ; i = (i - 1 + n) % n) {
    ccw.push(padded[i]);
    if (i === exitIdx) break;
    if (ccw.length > n) break;
  }

  const pathLen = (pts: Coordinate[]) => {
    let total = haversineKm(a, pts[0]) + haversineKm(pts[pts.length - 1], b);
    for (let i = 0; i < pts.length - 1; i++) total += haversineKm(pts[i], pts[i + 1]);
    return total;
  };

  return pathLen(cw) <= pathLen(ccw) ? cw : ccw;
}

export function createCirclePolygon(
  center: Coordinate,
  radiusKm: number,
  sides = 14
): Coordinate[] {
  const latDegPerKm = 1 / 110.574;
  const lngDegPerKm = 1 / (111.32 * Math.cos((center.lat * Math.PI) / 180));
  const pts: Coordinate[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    pts.push({
      lat: center.lat + Math.sin(angle) * radiusKm * latDegPerKm,
      lng: center.lng + Math.cos(angle) * radiusKm * lngDegPerKm,
    });
  }
  return pts;
}

export function computeBearingDeg(a: Coordinate, b: Coordinate): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function formatMinutesToClock(minFromMidnight: number): string {
  const clamped = Math.max(0, Math.round(minFromMidnight));
  const hours24 = Math.floor(clamped / 60) % 24;
  const mins = clamped % 60;
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${mins.toString().padStart(2, "0")} ${ampm}`;
}
