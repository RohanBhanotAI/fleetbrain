"use client";

import React, { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import type {
  ChargingStation,
  Coordinate,
  DeliveryStop,
  DispatchSolution,
  FleetScenario,
  HazardZone,
  TransferArc,
  Vehicle,
} from "@/types/fleet";
import type { HighwayCamera } from "@/lib/realApis";
import { interpolateVehiclePosition } from "@/lib/osrm";

export type MapInteractionMode = "inspect" | "paint_hazard" | "drop_express" | "add_stop";

// Tasteful, distinct enterprise fleet palette (high contrast on light basemap, zero neon)
const FLEET_ROUTE_PALETTE: Record<string, string> = {
  "#06B6D4": "#2563EB", // Cobalt Blue
  "#10B981": "#0D9488", // Deep Teal
  "#A855F7": "#7C3AED", // Indigo Violet
  "#F59E0B": "#D97706", // Warm Amber
  "#EC4899": "#E11D48", // Crimson
};

export function getCleanVehicleColor(raw: string): string {
  return FLEET_ROUTE_PALETTE[raw] ?? raw;
}

interface CityMap3DProps {
  scenario: FleetScenario;
  vehicles: Vehicle[];
  stops: DeliveryStop[];
  chargingStations: ChargingStation[];
  cameras?: HighwayCamera[];
  tomtomApiKey?: string;
  hazards: HazardZone[];
  solution: DispatchSolution | null;
  comparisonSolution?: DispatchSolution | null;
  showNaiveOverlay?: boolean;
  simTimeMin: number;
  interactionMode: MapInteractionMode;
  selectedVehicleId: string | null;
  selectedStopId: string | null;
  transferArcs: TransferArc[];
  pitch3D: boolean;
  compact?: boolean;
  onMapClickCoordinate?: (coord: Coordinate) => void;
  onSelectStop?: (stopId: string | null) => void;
  onSelectVehicle?: (vehicleId: string | null) => void;
  onVehiclePositionsUpdate?: (positions: Record<string, Coordinate>) => void;
}

// Clean, Apple Maps / Positron-inspired light architectural vector style on OpenFreeMap (100% free, zero API key)
const CLEAN_LIGHT_3D_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  name: "FleetBrain Clean Architectural",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    openfreemap: {
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#f1f5f9" },
    },
    {
      id: "park",
      type: "fill",
      source: "openfreemap",
      "source-layer": "park",
      paint: { "fill-color": "#dcfce7", "fill-opacity": 0.65 },
    },
    {
      id: "landcover",
      type: "fill",
      source: "openfreemap",
      "source-layer": "landcover",
      filter: ["in", ["get", "class"], ["literal", ["wood", "grass", "wetland"]]],
      paint: { "fill-color": "#e2f5ea", "fill-opacity": 0.6 },
    },
    {
      id: "water",
      type: "fill",
      source: "openfreemap",
      "source-layer": "water",
      paint: { "fill-color": "#dbeafe" },
    },
    {
      id: "waterway",
      type: "line",
      source: "openfreemap",
      "source-layer": "waterway",
      paint: { "line-color": "#bfdbfe", "line-width": 1.2 },
    },
    {
      id: "roads-minor",
      type: "line",
      source: "openfreemap",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["minor", "service", "tertiary"]]],
      paint: {
        "line-color": "#ffffff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.8, 14, 2.2, 16, 4.5],
      },
    },
    {
      id: "roads-secondary",
      type: "line",
      source: "openfreemap",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["secondary", "primary"]]],
      paint: {
        "line-color": "#ffffff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 13, 3.2, 16, 6.5],
      },
    },
    {
      id: "roads-highway-casing",
      type: "line",
      source: "openfreemap",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["trunk", "motorway"]]],
      paint: {
        "line-color": "#cbd5e1",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.8, 13, 4.6, 16, 8.5],
      },
    },
    {
      id: "roads-highway",
      type: "line",
      source: "openfreemap",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["trunk", "motorway"]]],
      paint: {
        "line-color": "#f8fafc",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.0, 13, 3.0, 16, 6.0],
      },
    },
    {
      id: "buildings-3d",
      type: "fill-extrusion",
      source: "openfreemap",
      "source-layer": "building",
      minzoom: 12,
      paint: {
        "fill-extrusion-color": [
          "interpolate",
          ["linear"],
          ["coalesce", ["get", "render_height"], 12],
          0,
          "#e2e8f0",
          60,
          "#cbd5e1",
          180,
          "#94a3b8",
        ],
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 12],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.55,
      },
    },
    {
      id: "place-labels",
      type: "symbol",
      source: "openfreemap",
      "source-layer": "place",
      filter: ["in", ["get", "class"], ["literal", ["suburb", "neighbourhood", "quarter", "city"]]],
      layout: {
        "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 12],
        "text-transform": "uppercase",
        "text-letter-spacing": 0.08,
      },
      paint: {
        "text-color": "#64748b",
        "text-halo-color": "#f8fafc",
        "text-halo-width": 1.5,
      },
    },
  ],
};

function buildCurvedArc(from: Coordinate, to: Coordinate, steps = 20): [number, number][] {
  const pts: [number, number][] = [];
  const dLat = to.lat - from.lat;
  const dLng = to.lng - from.lng;
  const perpLat = -dLng * 0.2;
  const perpLng = dLat * 0.2;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bulge = Math.sin(t * Math.PI);
    pts.push([
      from.lng + dLng * t + perpLng * bulge,
      from.lat + dLat * t + perpLat * bulge,
    ]);
  }
  return pts;
}

export default function CityMap3D({
  scenario,
  vehicles,
  stops,
  chargingStations,
  cameras = [],
  tomtomApiKey,
  hazards,
  solution,
  comparisonSolution,
  showNaiveOverlay = false,
  simTimeMin,
  interactionMode,
  selectedVehicleId,
  selectedStopId,
  transferArcs,
  pitch3D,
  compact = false,
  onMapClickCoordinate,
  onSelectStop,
  onSelectVehicle,
  onVehiclePositionsUpdate,
}: CityMap3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const vehicleMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const stopMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const staticMarkersRef = useRef<maplibregl.Marker[]>([]);
  const interactionRef = useRef<MapInteractionMode>(interactionMode);
  const clickCallbackRef = useRef(onMapClickCoordinate);

  interactionRef.current = interactionMode;
  clickCallbackRef.current = onMapClickCoordinate;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: CLEAN_LIGHT_3D_STYLE,
      center: [scenario.center.lng, scenario.center.lat],
      zoom: compact ? scenario.zoom - 0.55 : scenario.zoom,
      pitch: pitch3D ? 42 : 0,
      bearing: pitch3D ? scenario.bearing : 0,
      maxPitch: 60,
      attributionControl: false,
    });

    if (!compact) {
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    }

    map.on("load", () => {
      // Offset map center to clear the floating left panel so Depot & vehicles stay centered in open view
      if (!compact) {
        map.setPadding({ left: 380, top: 32, right: 32, bottom: 32 });
      }
      // Optional before/naive comparison overlay (subtle dashed gray-red)
      map.addSource("naive-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "naive-routes-line",
        type: "line",
        source: "naive-routes",
        paint: {
          "line-color": "#ef4444",
          "line-width": 2,
          "line-opacity": 0.4,
          "line-dasharray": [2.5, 2],
        },
      });

      // Crisp solid routes with clean white casing (Google/Apple Maps style)
      map.addSource("active-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "active-routes-casing",
        type: "line",
        source: "active-routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": ["case", ["get", "selected"], 7, 5],
          "line-opacity": ["case", ["get", "dimmed"], 0.15, 0.9],
        },
      });
      map.addLayer({
        id: "active-routes-core",
        type: "line",
        source: "active-routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "selected"], 4.5, 3],
          "line-opacity": ["case", ["get", "dimmed"], 0.16, 0.92],
        },
      });

      // Road closure / hazard polygons (clean red tint)
      map.addSource("hazards", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "hazards-fill",
        type: "fill",
        source: "hazards",
        paint: {
          "fill-color": "#ef4444",
          "fill-opacity": 0.16,
        },
      });
      map.addLayer({
        id: "hazards-outline",
        type: "line",
        source: "hazards",
        paint: {
          "line-color": "#dc2626",
          "line-width": 2,
          "line-dasharray": [3, 2],
        },
      });

      // Reassignment transfer arcs
      map.addSource("transfer-arcs", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "transfer-arcs-line",
        type: "line",
        source: "transfer-arcs",
        paint: {
          "line-color": ["get", "color"],
          "line-width": 2.4,
          "line-dasharray": [2, 1.5],
          "line-opacity": 0.9,
        },
      });

      setMapReady(true);
    });

    map.on("click", (e) => {
      if (interactionRef.current !== "inspect" && clickCallbackRef.current) {
        clickCallbackRef.current({
          lat: Number(e.lngLat.lat.toFixed(5)),
          lng: Number(e.lngLat.lng.toFixed(5)),
        });
      }
    });

    mapRef.current = map;

    return () => {
      vehicleMarkersRef.current.forEach((m) => m.remove());
      vehicleMarkersRef.current.clear();
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current.clear();
      staticMarkersRef.current.forEach((m) => m.remove());
      staticMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({
      center: [scenario.center.lng, scenario.center.lat],
      zoom: compact ? scenario.zoom - 0.55 : scenario.zoom,
      pitch: pitch3D ? 42 : 0,
      bearing: pitch3D ? scenario.bearing : 0,
      padding: compact ? undefined : { left: 380, top: 32, right: 32, bottom: 32 },
      duration: 800,
    });
  }, [scenario.id, scenario.center.lat, scenario.center.lng, scenario.zoom, scenario.bearing, compact, pitch3D]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: pitch3D ? 42 : 0,
      bearing: pitch3D ? scenario.bearing : 0,
      duration: 450,
    });
  }, [pitch3D, scenario.bearing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = interactionMode === "inspect" ? "" : "crosshair";
  }, [interactionMode]);

  // Depot + EV Fast Charger markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    staticMarkersRef.current.forEach((m) => m.remove());
    staticMarkersRef.current = [];

    const depotEl = document.createElement("div");
    depotEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:5px;background:#0f172a;color:#ffffff;padding:4px 9px;border-radius:8px;font-size:11px;font-weight:700;box-shadow:0 4px 12px rgba(15,23,42,0.22);border:1.5px solid #ffffff;white-space:nowrap;">
        DEPOT
      </div>
    `;
    const depotMarker = new maplibregl.Marker({ element: depotEl })
      .setLngLat([scenario.depot.lng, scenario.depot.lat])
      .setPopup(
        new maplibregl.Popup({ offset: 14 }).setHTML(
          `<div style="font-size:12px;"><strong>${scenario.depot.name}</strong><br/><span style="color:#64748b">${scenario.depot.address}</span></div>`
        )
      )
      .addTo(map);
    staticMarkersRef.current.push(depotMarker);

    chargingStations.forEach((chg) => {
      const el = document.createElement("div");
      el.innerHTML = `
        <div title="${chg.name}" style="display:flex;align-items:center;gap:3px;background:#ffffff;border:1.5px solid #059669;color:#047857;padding:2px 6px;border-radius:6px;font-size:10px;font-weight:700;box-shadow:0 2px 6px rgba(15,23,42,0.12);cursor:pointer;">
          ⚡ ${chg.powerKw}kW
        </div>
      `;
      const m = new maplibregl.Marker({ element: el })
        .setLngLat([chg.lng, chg.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 12 }).setHTML(
            `<div style="font-size:12px;"><strong>${chg.name}</strong><br/><span style="color:#059669">${chg.powerKw} kW Fast Charger · ${chg.stalls} stalls</span></div>`
          )
        )
        .addTo(map);
      staticMarkersRef.current.push(m);
    });

    // Live Ontario 511 Highway Camera Pins
    cameras.forEach((cam) => {
      const borderCol =
        cam.status === "congested"
          ? "#dc2626"
          : cam.status === "caution"
          ? "#d97706"
          : "#334155";
      const el = document.createElement("div");
      el.innerHTML = `
        <div title="${cam.name}" style="display:flex;align-items:center;gap:4px;background:#ffffff;border:1.5px solid ${borderCol};color:#0f172a;padding:2px 6px;border-radius:6px;font-size:10px;font-weight:700;box-shadow:0 2px 6px rgba(15,23,42,0.14);cursor:pointer;white-space:nowrap;">
          📷 ${cam.highway}
        </div>
      `;
      const m = new maplibregl.Marker({ element: el })
        .setLngLat([cam.lng, cam.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 12 }).setHTML(
            `<div style="font-size:12px;max-width:220px;">
              <strong>📷 ${cam.name}</strong>
              <div style="color:#475569;margin-top:3px;">${cam.surfaceNote}</div>
              <a href="${cam.liveViewerUrl}" target="_blank" rel="noreferrer" style="display:inline-block;margin-top:6px;color:#2563eb;font-weight:600;text-decoration:none;">Open Live 511 CCTV Feed →</a>
            </div>`
          )
        )
        .addTo(map);
      staticMarkersRef.current.push(m);
    });
  }, [mapReady, scenario.depot, chargingStations, cameras]);

  // Optional live TomTom Green/Yellow/Red Traffic Flow tile overlay when user supplies a free TomTom API key
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (map.getLayer("tomtom-traffic-flow-layer")) {
      map.removeLayer("tomtom-traffic-flow-layer");
    }
    if (map.getSource("tomtom-traffic-flow")) {
      map.removeSource("tomtom-traffic-flow");
    }

    if (tomtomApiKey && tomtomApiKey.trim().length > 8) {
      map.addSource("tomtom-traffic-flow", {
        type: "raster",
        tiles: [
          `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(
            tomtomApiKey.trim()
          )}`,
        ],
        tileSize: 256,
      });
      map.addLayer(
        {
          id: "tomtom-traffic-flow-layer",
          type: "raster",
          source: "tomtom-traffic-flow",
          paint: { "raster-opacity": 0.72 },
        },
        "active-routes-casing"
      );
    }
  }, [mapReady, tomtomApiKey]);

  // Routes GeoJSON
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const activeSrc = map.getSource("active-routes") as maplibregl.GeoJSONSource | undefined;
    if (activeSrc) {
      const features =
        solution?.routes
          .filter((r) => r.nodes.length >= 2)
          .map((r) => ({
            type: "Feature" as const,
            properties: {
              vehicleId: r.vehicleId,
              color: getCleanVehicleColor(r.vehicleColor),
              selected: selectedVehicleId === r.vehicleId,
              dimmed: selectedVehicleId !== null && selectedVehicleId !== r.vehicleId,
            },
            geometry: {
              type: "LineString" as const,
              coordinates:
                r.roadGeometry && r.roadGeometry.length >= 2
                  ? r.roadGeometry
                  : r.nodes.map((n) => [n.lng, n.lat]),
            },
          })) ?? [];
      activeSrc.setData({ type: "FeatureCollection", features });
    }

    const naiveSrc = map.getSource("naive-routes") as maplibregl.GeoJSONSource | undefined;
    if (naiveSrc) {
      const features =
        showNaiveOverlay && comparisonSolution
          ? comparisonSolution.routes
              .filter((r) => r.nodes.length >= 2)
              .map((r) => ({
                type: "Feature" as const,
                properties: { vehicleId: r.vehicleId },
                geometry: {
                  type: "LineString" as const,
                  coordinates:
                    r.roadGeometry && r.roadGeometry.length >= 2
                      ? r.roadGeometry
                      : r.nodes.map((n) => [n.lng, n.lat]),
                },
              }))
          : [];
      naiveSrc.setData({ type: "FeatureCollection", features });
    }
  }, [mapReady, solution, comparisonSolution, showNaiveOverlay, selectedVehicleId]);

  // Hazard zones
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const hzSrc = map.getSource("hazards") as maplibregl.GeoJSONSource | undefined;
    if (!hzSrc) return;

    const features = hazards
      .filter((h) => h.polygon.length >= 3)
      .map((h) => {
        const ring = h.polygon.map((p) => [p.lng, p.lat]);
        ring.push([h.polygon[0].lng, h.polygon[0].lat]);
        return {
          type: "Feature" as const,
          properties: { id: h.id, name: h.name },
          geometry: { type: "Polygon" as const, coordinates: [ring] },
        };
      });
    hzSrc.setData({ type: "FeatureCollection", features });
  }, [mapReady, hazards]);

  // Transfer arcs
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const arcSrc = map.getSource("transfer-arcs") as maplibregl.GeoJSONSource | undefined;
    if (!arcSrc) return;

    const features = transferArcs.map((arc) => ({
      type: "Feature" as const,
      properties: { id: arc.id, color: getCleanVehicleColor(arc.toVehicleColor) },
      geometry: {
        type: "LineString" as const,
        coordinates: buildCurvedArc(arc.from, arc.to),
      },
    }));
    arcSrc.setData({ type: "FeatureCollection", features });
  }, [mapReady, transferArcs]);

  // Delivery Stop markers (clean, crisp dots with sequence numbers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    stopMarkersRef.current.forEach((m) => m.remove());
    stopMarkersRef.current.clear();

    const assignmentByStop = new Map<
      string,
      { vehicleColor: string; vehicleId: string; departureMin: number; lateMin: number; seq: number }
    >();
    solution?.routes.forEach((r) => {
      let seq = 0;
      r.nodes.forEach((n) => {
        if (n.kind === "stop") {
          seq += 1;
          assignmentByStop.set(n.refId, {
            vehicleColor: getCleanVehicleColor(r.vehicleColor),
            vehicleId: r.vehicleId,
            departureMin: n.departureMin,
            lateMin: n.lateMin,
            seq,
          });
        }
      });
    });

    stops.forEach((stop) => {
      const assign = assignmentByStop.get(stop.id);
      const isSelected = selectedStopId === stop.id;
      const isDimmed = selectedVehicleId !== null && assign?.vehicleId !== selectedVehicleId;
      const isDelivered =
        stop.status === "delivered" ||
        (simTimeMin > 480 && assign !== undefined && simTimeMin >= assign.departureMin);
      const isLate = (assign?.lateMin ?? 0) > 0.5;

      const bg = isDelivered
        ? "#10b981"
        : isLate
        ? "#dc2626"
        : assign?.vehicleColor ?? "#64748b";
      const size = isSelected ? 22 : 16;

      const el = document.createElement("div");
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.borderRadius = "999px";
      el.style.background = bg;
      el.style.border = isSelected ? "2.5px solid #0f172a" : "2px solid #ffffff";
      el.style.boxShadow = "0 1px 4px rgba(15,23,42,0.28)";
      el.style.opacity = isDimmed ? "0.25" : "1";
      el.style.cursor = "pointer";
      el.style.display = "flex";
      el.style.alignItems = "center";
      el.style.justifyContent = "center";
      el.style.fontSize = "9px";
      el.style.fontWeight = "700";
      el.style.color = "#ffffff";
      el.textContent = isDelivered ? "✓" : assign ? String(assign.seq) : "";

      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onSelectStop?.(stop.id);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([stop.lng, stop.lat])
        .addTo(map);
      stopMarkersRef.current.set(stop.id, marker);
    });
  }, [mapReady, stops, solution, selectedStopId, selectedVehicleId, simTimeMin, onSelectStop]);

  // Animated vehicle badges
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const livePositions: Record<string, Coordinate> = {};

    vehicles.forEach((v) => {
      const route = solution?.routes.find((r) => r.vehicleId === v.id);
      let pos: Coordinate = v.currentPos;
      let batteryDisplay = Math.round(v.currentBatteryPct);

      if (v.status !== "broken_down" && route && route.nodes.length >= 2) {
        const interp = interpolateVehiclePosition(route, simTimeMin);
        pos = { lat: interp.lat, lng: interp.lng };
        const node = route.nodes[interp.activeNodeIndex];
        if (node) batteryDisplay = Math.round(node.batteryPctAfter);
      }
      livePositions[v.id] = pos;

      let marker = vehicleMarkersRef.current.get(v.id);
      const isBroken = v.status === "broken_down";
      const isSelected = selectedVehicleId === v.id;
      const color = getCleanVehicleColor(v.color);

      const html = `
        <div style="display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:${
          isBroken ? "#dc2626" : "#ffffff"
        };border:2px solid ${
        isBroken ? "#ffffff" : isSelected ? "#0f172a" : color
      };color:${
        isBroken ? "#ffffff" : "#0f172a"
      };font-size:11px;font-weight:700;box-shadow:0 3px 10px rgba(15,23,42,0.18);white-space:nowrap;cursor:pointer;">
          <span style="width:7px;height:7px;border-radius:999px;background:${
            isBroken ? "#fecaca" : color
          };display:inline-block;"></span>
          <span>${v.code}</span>
          <span style="color:${
            isBroken ? "#fee2e2" : batteryDisplay < 25 ? "#d97706" : "#059669"
          };font-family:monospace;font-size:10px;">${isBroken ? "DOWN" : `${batteryDisplay}%`}</span>
        </div>
      `;

      if (!marker) {
        const el = document.createElement("div");
        el.innerHTML = html;
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectVehicle?.(v.id === selectedVehicleId ? null : v.id);
        });
        marker = new maplibregl.Marker({ element: el })
          .setLngLat([pos.lng, pos.lat])
          .addTo(map);
        vehicleMarkersRef.current.set(v.id, marker);
      } else {
        marker.getElement().innerHTML = html;
        marker.setLngLat([pos.lng, pos.lat]);
      }
    });

    vehicleMarkersRef.current.forEach((m, id) => {
      if (!vehicles.some((v) => v.id === id)) {
        m.remove();
        vehicleMarkersRef.current.delete(id);
      }
    });

    onVehiclePositionsUpdate?.(livePositions);
  }, [mapReady, vehicles, solution, simTimeMin, selectedVehicleId, onSelectVehicle, onVehiclePositionsUpdate]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedStopId) return;
    const stop = stops.find((s) => s.id === selectedStopId);
    if (!stop) return;
    map.easeTo({
      center: [stop.lng, stop.lat],
      zoom: Math.max(map.getZoom(), 13.4),
      duration: 450,
    });
  }, [selectedStopId, stops]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-100">
      <div ref={containerRef} className="h-full w-full" />

      {interactionMode !== "inspect" && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full border border-slate-900/10 bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg">
          {interactionMode === "paint_hazard"
            ? "Click on the map to add a road closure"
            : "Click anywhere on the map to add a delivery stop at that street address"}
        </div>
      )}
    </div>
  );
}
