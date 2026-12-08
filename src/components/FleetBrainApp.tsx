"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BatteryCharging,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  CloudSnow,
  Code2,
  Copy,
  Download,
  ExternalLink,
  ListPlus,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Route,
  Search,
  Smartphone,
  Snowflake,
  Trash2,
  Truck,
  Utensils,
  X,
  Zap,
} from "lucide-react";
import CityMap3D, {
  getCleanVehicleColor,
  type MapInteractionMode,
} from "@/components/CityMap3D";
import DriverPairModal from "@/components/DriverPairModal";
import type { RealRoadMatrix } from "@/lib/solver";
import { formatMinutesToClock } from "@/lib/geo";
import { fetchRealStreetGeometry } from "@/lib/osrm";
import {
  fetchLiveOsmChargers,
  fetchLiveWeather,
  fetchRealOsrmMatrix,
  getNearbyHighwayCameras,
  reverseGeocodeReal,
  searchRealAddresses,
  type GeoSearchResult,
  type HighwayCamera,
  type LiveWeatherTelemetry,
} from "@/lib/realApis";
import type { RealDepot, RealWorkspaceData } from "@/lib/workspaceStore";
import type {
  ChargingStation,
  Coordinate,
  DeliveryStop,
  DispatchSolution,
  FleetScenario,
  HazardZone,
  Vehicle,
  VehicleRoute,
} from "@/types/fleet";

type WorkspaceTab = "stops" | "fleet" | "routes" | "api";
type CodeLang = "curl" | "swift" | "typescript";

interface ApiRouteWithNav extends VehicleRoute {
  lunchBreakAtMin?: number | null;
  lunchDurationMin?: number;
  estimatedReimbursementCad?: number;
  navigation?: {
    googleMapsUrl: string | null;
    appleMapsUrl: string | null;
  };
}

const VEHICLE_COLORS = ["#2563EB", "#0D9488", "#7C3AED", "#D97706", "#E11D48"];
const CRA_RATE_CAD = 0.7;

function parseClockToMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 540;
  return h * 60 + m;
}

function buildGoogleMapsRouteUrl(depot: RealDepot, route: VehicleRoute): string {
  const waypoints = route.nodes
    .filter((n) => n.kind === "stop" || n.kind === "charge")
    .map((n) => `${n.lat.toFixed(5)},${n.lng.toFixed(5)}`);
  const origin = `${depot.lat.toFixed(5)},${depot.lng.toFixed(5)}`;
  if (waypoints.length === 0) {
    return `https://www.google.com/maps/search/?api=1&query=${origin}`;
  }
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
    origin
  )}&destination=${encodeURIComponent(origin)}&waypoints=${encodeURIComponent(
    waypoints.slice(0, 9).join("|")
  )}&travelmode=driving`;
}

function buildAppleMapsRouteUrl(depot: RealDepot, route: VehicleRoute): string {
  const waypoints = route.nodes
    .filter((n) => n.kind === "stop" || n.kind === "charge")
    .map((n) => `${n.lat.toFixed(5)},${n.lng.toFixed(5)}`);
  const origin = `${depot.lat.toFixed(5)},${depot.lng.toFixed(5)}`;
  if (waypoints.length === 0) {
    return `https://maps.apple.com/?ll=${origin}`;
  }
  return `https://maps.apple.com/?saddr=${encodeURIComponent(
    origin
  )}&daddr=${waypoints.map((w) => encodeURIComponent(w)).join("+to:")}&dirflg=d`;
}

export default function FleetBrainApp() {
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);
  const [tab, setTab] = useState<WorkspaceTab>("stops");

  // Persisted real workspace (defaults to Cambridge, Ontario)
  const [depot, setDepot] = useState<RealDepot>({
    id: "depot-main",
    name: "Cambridge Base",
    address: "50 Dickson St, Cambridge, ON",
    lat: 43.3601,
    lng: -80.3127,
  });
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [stops, setStops] = useState<DeliveryStop[]>([]);
  const [chargingStations, setChargingStations] = useState<ChargingStation[]>([]);
  const [hazards, setHazards] = useState<HazardZone[]>([]);
  const [solution, setSolution] = useState<DispatchSolution | null>(null);
  const [apiRoutes, setApiRoutes] = useState<ApiRouteWithNav[]>([]);
  const [matrixSource, setMatrixSource] = useState<string>("");

  // Clinician / daily schedule controls
  const [lunchBreakEnabled, setLunchBreakEnabled] = useState(true);
  const [delayOffsetMin, setDelayOffsetMin] = useState(0);

  // Live weather & real Ontario 511 highway cameras
  const [weather, setWeather] = useState<LiveWeatherTelemetry | null>(null);
  const [tomtomApiKey, setTomtomApiKey] = useState("");

  // UI & search states
  const [interactionMode, setInteractionMode] = useState<MapInteractionMode>("inspect");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [loadingChargers, setLoadingChargers] = useState(false);
  const [savingNotice, setSavingNotice] = useState<string | null>(null);
  const [driverModalOpen, setDriverModalOpen] = useState(false);

  // API tab states
  const [codeLang, setCodeLang] = useState<CodeLang>("swift");
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [lastApiResponse, setLastApiResponse] = useState<string>("");

  // Depot search
  const [editingDepot, setEditingDepot] = useState(false);
  const [depotQuery, setDepotQuery] = useState("");
  const [depotSuggestions, setDepotSuggestions] = useState<GeoSearchResult[]>([]);
  const [searchingDepot, setSearchingDepot] = useState(false);

  // Add real visit/stop form
  const [stopQuery, setStopQuery] = useState("");
  const [stopSuggestions, setStopSuggestions] = useState<GeoSearchResult[]>([]);
  const [searchingStop, setSearchingStop] = useState(false);
  const [pickedGeo, setPickedGeo] = useState<GeoSearchResult | null>(null);
  const [visitLabel, setVisitLabel] = useState("");
  const [visitDurationMin, setVisitDurationMin] = useState("30");
  const [winStart, setWinStart] = useState("09:00");
  const [winEnd, setWinEnd] = useState("15:00");
  const [isExpress, setIsExpress] = useState(false);

  // Bulk real address paste modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);

  // Add real vehicle form
  const [newVehName, setNewVehName] = useState("");
  const [newVehDriver, setNewVehDriver] = useState("");
  const [newVehBattery, setNewVehBattery] = useState("75");
  const [newVehCap, setNewVehCap] = useState("350");

  const hydratedRef = useRef(false);

  const cameras: HighwayCamera[] = useMemo(
    () => getNearbyHighwayCameras({ lat: depot.lat, lng: depot.lng }, weather),
    [depot.lat, depot.lng, weather]
  );

  const notify = useCallback((msg: string) => {
    setSavingNotice(msg);
    setTimeout(() => setSavingNotice((p) => (p === msg ? null : p)), 3400);
  }, []);

  const persistWorkspace = useCallback(
    async (next: Partial<RealWorkspaceData>) => {
      const payload: RealWorkspaceData = {
        id: "default",
        updatedAt: new Date().toISOString(),
        depot: next.depot ?? depot,
        vehicles: next.vehicles ?? vehicles,
        stops: next.stops ?? stops,
        chargingStations: next.chargingStations ?? chargingStations,
        hazards: next.hazards ?? hazards,
        solution: next.solution !== undefined ? next.solution : solution,
        matrixSource: next.matrixSource ?? matrixSource,
        lunchBreakEnabled:
          next.lunchBreakEnabled !== undefined ? next.lunchBreakEnabled : lunchBreakEnabled,
        delayOffsetMin:
          next.delayOffsetMin !== undefined ? next.delayOffsetMin : delayOffsetMin,
      };
      try {
        await fetch("/api/workspace", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch {
        // non-blocking
      }
    },
    [
      depot,
      vehicles,
      stops,
      chargingStations,
      hazards,
      solution,
      matrixSource,
      lunchBreakEnabled,
      delayOffsetMin,
    ]
  );

  const loadLocalEnvironment = useCallback(async (lat: number, lng: number) => {
    const [wx, chargers] = await Promise.all([
      fetchLiveWeather({ lat, lng }),
      (async () => {
        setLoadingChargers(true);
        try {
          return await fetchLiveOsmChargers(lat, lng, 10000);
        } finally {
          setLoadingChargers(false);
        }
      })(),
    ]);
    if (wx) setWeather(wx);
    setChargingStations(chargers);
    return { wx, chargers };
  }, []);

  // Load workspace + live weather + real EV chargers on mount
  useEffect(() => {
    const savedKey = typeof window !== "undefined" ? localStorage.getItem("fb_tomtom_key") : null;
    if (savedKey) setTomtomApiKey(savedKey);

    (async () => {
      try {
        const resp = await fetch("/api/workspace", { cache: "no-store" });
        if (resp.ok) {
          const { workspace } = (await resp.json()) as { workspace: RealWorkspaceData };
          setDepot(workspace.depot);
          setVehicles(workspace.vehicles);
          setStops(workspace.stops);
          setHazards(workspace.hazards ?? []);
          setSolution(workspace.solution ?? null);
          setApiRoutes((workspace.solution?.routes as ApiRouteWithNav[]) ?? []);
          setMatrixSource(workspace.matrixSource ?? "");
          setLunchBreakEnabled(workspace.lunchBreakEnabled ?? true);
          setDelayOffsetMin(workspace.delayOffsetMin ?? 0);

          const { chargers } = await loadLocalEnvironment(
            workspace.depot.lat,
            workspace.depot.lng
          );
          if (chargers.length > 0) {
            await fetch("/api/workspace", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...workspace, chargingStations: chargers }),
            });
          }
        }
      } finally {
        hydratedRef.current = true;
        setLoadingWorkspace(false);
      }
    })();
  }, [loadLocalEnvironment]);

  // Autocomplete Depot
  useEffect(() => {
    if (!editingDepot || depotQuery.trim().length < 3) {
      setDepotSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingDepot(true);
      try {
        const results = await searchRealAddresses(depotQuery);
        setDepotSuggestions(results);
      } finally {
        setSearchingDepot(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [depotQuery, editingDepot]);

  // Autocomplete Stop
  useEffect(() => {
    if (pickedGeo && stopQuery === pickedGeo.label) {
      setStopSuggestions([]);
      return;
    }
    if (stopQuery.trim().length < 3) {
      setStopSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingStop(true);
      try {
        const results = await searchRealAddresses(stopQuery, {
          lat: depot.lat,
          lng: depot.lng,
        });
        setStopSuggestions(results);
      } finally {
        setSearchingStop(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [stopQuery, pickedGeo, depot.lat, depot.lng]);

  const handleSelectDepot = async (geo: GeoSearchResult) => {
    const nextDepot: RealDepot = {
      id: "depot-main",
      name: "Home Base",
      address: geo.label,
      lat: geo.lat,
      lng: geo.lng,
    };
    const nextVehicles = vehicles.map((v) => ({
      ...v,
      currentPos: { lat: geo.lat, lng: geo.lng },
    }));
    setDepot(nextDepot);
    setVehicles(nextVehicles);
    setEditingDepot(false);
    setDepotQuery("");
    setDepotSuggestions([]);
    setSolution(null);
    setApiRoutes([]);

    notify(`Base updated to ${geo.label}`);
    const { chargers } = await loadLocalEnvironment(geo.lat, geo.lng);
    void persistWorkspace({
      depot: nextDepot,
      vehicles: nextVehicles,
      chargingStations: chargers,
      solution: null,
    });
  };

  // Add real visit/stop
  const handleAddStop = async (e: React.FormEvent) => {
    e.preventDefault();
    let target = pickedGeo;

    if (!target && stopQuery.trim().length >= 3) {
      setSearchingStop(true);
      try {
        const results = await searchRealAddresses(stopQuery, {
          lat: depot.lat,
          lng: depot.lng,
        });
        target = results[0] ?? null;
      } finally {
        setSearchingStop(false);
      }
    }

    if (!target) {
      notify("Enter a street address or use Pin on Map");
      return;
    }

    const dur = Math.max(5, parseInt(visitDurationMin || "30", 10) || 30);
    const newStop: DeliveryStop = {
      id: `visit-${Date.now()}`,
      code: `V-${(stops.length + 1).toString().padStart(2, "0")}`,
      customerName: visitLabel.trim() || `Visit ${stops.length + 1}`,
      address: target.label,
      lat: target.lat,
      lng: target.lng,
      demandKg: 10,
      windowStartMin: parseClockToMin(winStart),
      windowEndMin: parseClockToMin(winEnd),
      serviceMin: dur,
      priority: isExpress ? "P1_EXPRESS" : "P2_PRIORITY",
      requiresColdChain: false,
      status: "pending",
      trackingToken: `fb-${Date.now().toString(36)}`,
    };

    const nextStops = [...stops, newStop];
    setStops(nextStops);
    setStopQuery("");
    setPickedGeo(null);
    setVisitLabel("");
    setStopSuggestions([]);
    setSelectedStopId(newStop.id);
    notify(`Added ${newStop.customerName} (${dur} min)`);
    void persistWorkspace({ stops: nextStops });
  };

  // Reverse geocode clicked map coordinate into a real street address
  const handleMapClick = async (coord: Coordinate) => {
    if (interactionMode !== "add_stop") return;
    setInteractionMode("inspect");
    const addressLabel = await reverseGeocodeReal(coord);
    const dur = Math.max(5, parseInt(visitDurationMin || "30", 10) || 30);
    const newStop: DeliveryStop = {
      id: `visit-${Date.now()}`,
      code: `V-${(stops.length + 1).toString().padStart(2, "0")}`,
      customerName: `Visit ${stops.length + 1}`,
      address: addressLabel,
      lat: coord.lat,
      lng: coord.lng,
      demandKg: 10,
      windowStartMin: parseClockToMin(winStart),
      windowEndMin: parseClockToMin(winEnd),
      serviceMin: dur,
      priority: isExpress ? "P1_EXPRESS" : "P2_PRIORITY",
      requiresColdChain: false,
      status: "pending",
      trackingToken: `fb-${Date.now().toString(36)}`,
    };
    const nextStops = [...stops, newStop];
    setStops(nextStops);
    setSelectedStopId(newStop.id);
    notify(`Pinned ${addressLabel}`);
    void persistWorkspace({ stops: nextStops });
  };

  // Bulk paste real addresses ("Visit 1 | 400 Hespeler Rd, Cambridge, ON | 30")
  const handleBulkImport = async () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 20);
    if (lines.length === 0) return;

    const added: DeliveryStop[] = [];
    for (let i = 0; i < lines.length; i++) {
      setBulkProgress(`Geocoding ${i + 1} of ${lines.length}...`);
      const parts = lines[i].split("|").map((p) => p.trim());
      const addrQuery = parts.length > 1 ? parts[1] : parts[0];
      const labelOverride = parts.length > 1 ? parts[0] : "";
      const durOverride = parts.length > 2 ? parseInt(parts[2], 10) || 30 : 30;

      try {
        const results = await searchRealAddresses(addrQuery, {
          lat: depot.lat,
          lng: depot.lng,
        });
        const hit = results[0];
        if (hit) {
          const n = stops.length + added.length + 1;
          added.push({
            id: `visit-${Date.now()}-${i}`,
            code: `V-${n.toString().padStart(2, "0")}`,
            customerName: labelOverride || `Visit ${n}`,
            address: hit.label,
            lat: hit.lat,
            lng: hit.lng,
            demandKg: 10,
            windowStartMin: 540,
            windowEndMin: 960,
            serviceMin: durOverride,
            priority: "P2_PRIORITY",
            requiresColdChain: false,
            status: "pending",
            trackingToken: `fb-${Date.now().toString(36)}-${i}`,
          });
        }
      } catch {
        // skip
      }
      if (i < lines.length - 1) await new Promise((r) => setTimeout(r, 260));
    }

    setBulkProgress(null);
    setBulkOpen(false);
    setBulkText("");

    if (added.length > 0) {
      const nextStops = [...stops, ...added];
      setStops(nextStops);
      notify(`Added ${added.length} real visits`);
      void persistWorkspace({ stops: nextStops });
    } else {
      notify("Could not geocode addresses — include city (e.g. Cambridge, ON)");
    }
  };

  // REAL OPTIMIZATION VIA PUBLIC REST API `POST /api/v1/optimize`!
  const runRealOptimization = useCallback(
    async (
      nextStops = stops,
      nextVehicles = vehicles,
      nextLunch = lunchBreakEnabled,
      nextDelay = delayOffsetMin
    ) => {
      const activeVehicles = nextVehicles.filter((v) => v.status !== "broken_down");
      const pendingStops = nextStops.filter(
        (s) => s.status !== "delivered" && s.status !== "failed"
      );

      if (activeVehicles.length === 0) {
        notify("At least 1 active vehicle is required");
        return;
      }
      if (pendingStops.length === 0) {
        setSolution(null);
        setApiRoutes([]);
        notify("All visits completed or no stops queued");
        return;
      }

      setIsOptimizing(true);
      try {
        const allCoords: Coordinate[] = [
          { lat: depot.lat, lng: depot.lng },
          ...pendingStops.map((s) => ({ lat: s.lat, lng: s.lng })),
          ...chargingStations.map((c) => ({ lat: c.lat, lng: c.lng })),
        ];
        const coordIndex: Record<string, number> = {};
        allCoords.forEach((c, idx) => {
          coordIndex[`${c.lat.toFixed(4)},${c.lng.toFixed(4)}`] = idx;
        });

        // 1. Real OSRM street distance & weather-adjusted driving duration matrix
        const wxSpeedMult = weather?.speedMultiplier ?? 1.0;
        const mat = await fetchRealOsrmMatrix(allCoords, wxSpeedMult);
        const roadMatrix: RealRoadMatrix = {
          coordIndex,
          distancesKm: mat.distancesKm,
          durationsMin: mat.durationsMin,
        };

        // 2. Call our own Public REST API v1 (`POST /api/v1/optimize`)
        const apiPayload = {
          depot,
          vehicles: activeVehicles.map((v) => ({
            ...v,
            kwhPerKm: Number(
              (v.kwhPerKm * (1 + (weather?.evRangePenaltyPct ?? 0) / 100)).toFixed(3)
            ),
          })),
          stops: pendingStops,
          chargingStations,
          hazards,
          strategy: "balanced",
          roadMatrix,
          weatherSpeedMultiplier: wxSpeedMult,
          delayOffsetMin: nextDelay,
          lunchBreak: {
            enabled: nextLunch,
            startMin: 720,
            durationMin: 30,
          },
        };

        const resp = await fetch("/api/v1/optimize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(apiPayload),
        });

        if (!resp.ok) throw new Error("API optimization failed");
        const apiJson = await resp.json();

        setLastApiResponse(
          JSON.stringify(
            {
              ok: apiJson.ok,
              apiVersion: apiJson.apiVersion,
              weatherSpeedMultiplier: apiJson.weatherSpeedMultiplier,
              delayOffsetMin: apiJson.delayOffsetMin,
              metrics: apiJson.metrics,
              routes: (apiJson.routes as ApiRouteWithNav[]).map((r) => ({
                vehicleCode: r.vehicleCode,
                totalDistanceKm: r.totalDistanceKm,
                estimatedReimbursementCad: r.estimatedReimbursementCad,
                lunchBreakAtMin: r.lunchBreakAtMin,
                stops: r.nodes
                  .filter((n) => n.kind === "stop")
                  .map((n) => ({
                    code: n.code,
                    label: n.label,
                    arrival: formatMinutesToClock(n.arrivalMin),
                    departure: formatMinutesToClock(n.departureMin),
                  })),
                navigation: r.navigation,
              })),
            },
            null,
            2
          )
        );

        // 3. Snap winning routes to real city streets via OSRM
        const enrichedRoutes: ApiRouteWithNav[] = await Promise.all(
          (apiJson.routes as ApiRouteWithNav[]).map(async (r) => {
            if (r.nodes.length < 2) return r;
            const geom = await fetchRealStreetGeometry(r, hazards);
            return { ...r, roadGeometry: geom };
          })
        );

        const finalSolution: DispatchSolution = {
          id: `v1-${Date.now()}`,
          algorithm: "alns",
          createdAt: new Date().toISOString(),
          routes: enrichedRoutes,
          unassignedStopIds: [],
          metrics: apiJson.metrics,
          convergence: [],
        };

        setSolution(finalSolution);
        setApiRoutes(enrichedRoutes);
        setMatrixSource(mat.source);
        setTab("routes");
        notify(
          `Optimized ${pendingStops.length} ${
            pendingStops.length === 1 ? "visit" : "visits"
          } (${apiJson.metrics.totalDistanceKm} km · $${apiJson.metrics.estimatedReimbursementCad} CRA)`
        );
        void persistWorkspace({
          stops: nextStops,
          vehicles: nextVehicles,
          solution: finalSolution,
          matrixSource: mat.source,
          lunchBreakEnabled: nextLunch,
          delayOffsetMin: nextDelay,
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : "Could not optimize route");
      } finally {
        setIsOptimizing(false);
      }
    },
    [
      stops,
      vehicles,
      lunchBreakEnabled,
      delayOffsetMin,
      depot,
      chargingStations,
      hazards,
      weather,
      notify,
      persistWorkspace,
    ]
  );

  // Mid-day real schedule actions: Complete / Cancel / +15m Running Late
  const handleMarkStopStatus = (stopId: string, status: "delivered" | "failed") => {
    const nextStops = stops.map((s) => (s.id === stopId ? { ...s, status } : s));
    setStops(nextStops);
    void runRealOptimization(nextStops, vehicles, lunchBreakEnabled, delayOffsetMin);
  };

  const handleAdjustDelay = (deltaMin: number) => {
    const nextDelay = deltaMin === 0 ? 0 : Math.max(0, delayOffsetMin + deltaMin);
    setDelayOffsetMin(nextDelay);
    if (stops.some((s) => s.status !== "delivered" && s.status !== "failed")) {
      void runRealOptimization(stops, vehicles, lunchBreakEnabled, nextDelay);
    } else {
      void persistWorkspace({ delayOffsetMin: nextDelay });
    }
  };

  const handleAddVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    const idx = vehicles.length;
    const nextVeh: Vehicle = {
      id: `veh-${Date.now()}`,
      code: `CAR-${idx + 1}`,
      name: newVehName.trim() || "Care / Courier Vehicle",
      driverName: newVehDriver.trim() || `Clinician ${idx + 1}`,
      type: "ev_van",
      color: VEHICLE_COLORS[idx % VEHICLE_COLORS.length],
      capacityKg: Math.max(50, parseInt(newVehCap || "350", 10) || 350),
      batteryCapacityKwh: Math.max(30, parseInt(newVehBattery || "75", 10) || 75),
      currentBatteryPct: 90,
      kwhPerKm: 0.22,
      costPerKmUsd: CRA_RATE_CAD,
      co2KgPerKm: 0.0,
      speedKmh: 42,
      shiftStartMin: 510,
      shiftEndMin: 1020,
      coldChain: true,
      status: "active",
      currentPos: { lat: depot.lat, lng: depot.lng },
    };
    const nextVehicles = [...vehicles, nextVeh];
    setVehicles(nextVehicles);
    setNewVehName("");
    setNewVehDriver("");
    notify(`Added ${nextVeh.code}`);
    void persistWorkspace({ vehicles: nextVehicles });
  };

  const handleExportCsv = () => {
    if (!solution) return;
    const rows = [
      [
        "Vehicle",
        "Order #",
        "Visit",
        "Address",
        "Arrival",
        "Visit Min",
        "Departure",
        "Leg km",
        "Est CRA ($0.70/km)",
      ],
    ];
    apiRoutes.forEach((r) => {
      let seq = 0;
      r.nodes.forEach((n) => {
        if (n.kind === "stop") {
          seq += 1;
          const st = stops.find((s) => s.id === n.refId);
          rows.push([
            r.vehicleCode,
            String(seq),
            n.label,
            st?.address ?? "",
            formatMinutesToClock(n.arrivalMin),
            String(st?.serviceMin ?? 30),
            formatMinutesToClock(n.departureMin),
            n.distanceFromPrevKm.toFixed(2),
            `$${(n.distanceFromPrevKm * CRA_RATE_CAD).toFixed(2)}`,
          ]);
        }
      });
    });

    const csv = rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fleetbrain-mileage-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Code snippets for API tab (iOS Swift / TypeScript / curl)
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-amplify-url";

  const apiSnippet = useMemo(() => {
    const sampleStop = stops[0] ?? {
      id: "v-1",
      code: "V-01",
      customerName: "Visit 1",
      lat: 43.3925,
      lng: -80.3212,
      serviceMin: 30,
      windowStartMin: 540,
      windowEndMin: 720,
      demandKg: 10,
      priority: "P2_PRIORITY",
      requiresColdChain: false,
      status: "pending",
      address: "Hespeler Rd, Cambridge, ON",
      trackingToken: "sample",
    };

    if (codeLang === "swift") {
      return `// Native iOS (Swift) — Call FleetBrain Optimization API
struct OptimizeRequest: Encodable {
  let depot: Depot
  let vehicles: [Vehicle]
  let stops: [VisitStop]
  let lunchBreak: LunchBreak
}

let url = URL(string: "${origin}/api/v1/optimize")!
var req = URLRequest(url: url)
req.httpMethod = "POST"
req.setValue("application/json", forHTTPHeaderField: "Content-Type")
req.httpBody = try JSONEncoder().encode(payload)

let (data, _) = try await URLSession.shared.data(for: req)
// Returns ordered stops, ETAs, Apple Maps URL & CRA mileage`;
    }

    if (codeLang === "typescript") {
      return `const res = await fetch("${origin}/api/v1/optimize", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    depot: { id: "base", name: "${depot.name}", lat: ${depot.lat}, lng: ${depot.lng} },
    vehicles: [{ id: "car-1", code: "CAR-1", speedKmh: 42, batteryCapacityKwh: 75, currentBatteryPct: 90, kwhPerKm: 0.22, capacityKg: 350, shiftStartMin: 510, shiftEndMin: 1020, costPerKmUsd: 0.7, co2KgPerKm: 0, type: "ev_van", color: "#2563EB", name: "Primary EV", driverName: "Clinician 1", coldChain: true, status: "active", currentPos: { lat: ${depot.lat}, lng: ${depot.lng} } }],
    stops: [${JSON.stringify({ id: sampleStop.id, code: sampleStop.code, customerName: sampleStop.customerName, address: sampleStop.address, lat: sampleStop.lat, lng: sampleStop.lng, serviceMin: sampleStop.serviceMin, windowStartMin: sampleStop.windowStartMin, windowEndMin: sampleStop.windowEndMin, demandKg: 10, priority: "P2_PRIORITY", requiresColdChain: false, status: "pending", trackingToken: "t1" })}],
    lunchBreak: { enabled: true, startMin: 720, durationMin: 30 }
  })
});
const plan = await res.json();`;
    }

    return `curl -X POST "${origin}/api/v1/optimize" \\
  -H "Content-Type: application/json" \\
  -d '{
    "depot": { "id": "base", "name": "${depot.name}", "lat": ${depot.lat}, "lng": ${depot.lng} },
    "lunchBreak": { "enabled": true, "startMin": 720, "durationMin": 30 },
    "vehicles": [{ "id": "car-1", "code": "CAR-1", "name": "Care EV", "driverName": "Clinician 1", "type": "ev_van", "color": "#2563EB", "capacityKg": 350, "batteryCapacityKwh": 75, "currentBatteryPct": 90, "kwhPerKm": 0.22, "costPerKmUsd": 0.7, "co2KgPerKm": 0, "speedKmh": 42, "shiftStartMin": 510, "shiftEndMin": 1020, "coldChain": true, "status": "active", "currentPos": { "lat": ${depot.lat}, "lng": ${depot.lng} } }],
    "stops": [{ "id": "v1", "code": "V-01", "customerName": "Visit 1", "address": "Cambridge, ON", "lat": ${sampleStop.lat}, "lng": ${sampleStop.lng}, "demandKg": 10, "windowStartMin": 540, "windowEndMin": 780, "serviceMin": 30, "priority": "P2_PRIORITY", "requiresColdChain": false, "status": "pending", "trackingToken": "v1" }]
  }'`;
  }, [codeLang, origin, depot, stops]);

  const mapScenario: FleetScenario = useMemo(
    () => ({
      id: `${depot.lat.toFixed(3)}-${depot.lng.toFixed(3)}`,
      name: depot.name,
      city: depot.address,
      badge: "",
      subtitle: "",
      center: { lat: depot.lat, lng: depot.lng },
      zoom: 12.2,
      pitch: 36,
      bearing: 0,
      depot,
      vehicles,
      chargingStations,
      stops,
      presetHazard: {
        id: "none",
        name: "",
        type: "traffic_closure",
        polygon: [],
        severity: "blocked",
        penaltyKm: 0,
      },
    }),
    [depot, vehicles, chargingStations, stops]
  );

  const selectedStop = stops.find((s) => s.id === selectedStopId) ?? null;
  const pendingCount = stops.filter(
    (s) => s.status !== "delivered" && s.status !== "failed"
  ).length;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-100 text-slate-900">
      {/* FULL-SCREEN REAL INTERACTIVE MAP */}
      <div className="absolute inset-0">
        <CityMap3D
          scenario={mapScenario}
          vehicles={vehicles}
          stops={stops}
          chargingStations={chargingStations}
          cameras={cameras}
          tomtomApiKey={tomtomApiKey}
          hazards={hazards}
          solution={solution}
          simTimeMin={510}
          interactionMode={interactionMode}
          selectedVehicleId={selectedVehicleId}
          selectedStopId={selectedStopId}
          transferArcs={[]}
          pitch3D={true}
          onMapClickCoordinate={handleMapClick}
          onSelectStop={setSelectedStopId}
          onSelectVehicle={setSelectedVehicleId}
        />
      </div>

      {/* FLOATING TOP RIGHT: LIVE WEATHER PILL + MOBILE APP */}
      <div className="pointer-events-none absolute right-4 top-4 z-20 flex items-center gap-2">
        {weather && (
          <div
            title={weather.advisory}
            className="pointer-events-auto hidden items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur md:flex"
          >
            <CloudSnow className="h-3.5 w-3.5 text-blue-600" />
            <span className="font-mono font-bold text-slate-900">
              {weather.temperatureC}°C
            </span>
            <span className="text-slate-600">{weather.conditionLabel}</span>
            {weather.speedMultiplier > 1.05 && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                +{Math.round((weather.speedMultiplier - 1) * 100)}% drive
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setDriverModalOpen(true)}
          className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-lg backdrop-blur hover:bg-white"
        >
          <Smartphone className="h-3.5 w-3.5 text-blue-600" />
          Mobile App
        </button>
      </div>

      {/* LEFT REAL OPERATIONAL PANEL */}
      <aside className="pointer-events-auto absolute bottom-4 left-4 top-4 z-20 flex w-[378px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/98 shadow-2xl backdrop-blur">
        {/* Header + Real Base Address */}
        <div className="border-b border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
                <Route className="h-4 w-4" />
              </div>
              <span className="text-sm font-bold tracking-tight text-slate-900">
                FleetBrain
              </span>
              <span className="rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                API v1
              </span>
            </div>
            <span className="text-[11px] text-slate-400">
              {cameras.length > 0
                ? `${cameras.length} live 511 cams`
                : loadingChargers
                ? "Loading..."
                : `${chargingStations.length} EV chargers`}
            </span>
          </div>

          {/* Real Starting Address / Base */}
          <div className="mt-3">
            {editingDepot ? (
              <div className="relative">
                <div className="flex items-center gap-1.5 rounded-lg border border-blue-500 bg-white px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    autoFocus
                    value={depotQuery}
                    onChange={(e) => setDepotQuery(e.target.value)}
                    placeholder="Enter starting address (e.g. Cambridge, ON)..."
                    className="flex-1 text-xs text-slate-900 outline-none"
                  />
                  {searchingDepot ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingDepot(false)}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {depotSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-10 z-30 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                    {depotSuggestions.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => void handleSelectDepot(g)}
                        className="flex w-full items-start gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-slate-50 last:border-0"
                      >
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                        <span className="text-slate-800">{g.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingDepot(true);
                  setDepotQuery(depot.address);
                }}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-slate-300"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-medium text-slate-400">Starting Base</div>
                    <div className="truncate text-xs font-semibold text-slate-800">
                      {depot.address}
                    </div>
                  </div>
                </div>
                <span className="ml-2 shrink-0 text-[11px] font-medium text-blue-600">
                  Change
                </span>
              </button>
            )}
          </div>

          {/* 4 Clean Tabs: Visits / Fleet / Routes / API */}
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-semibold">
            {(
              [
                { id: "stops", label: `Visits (${stops.length})` },
                { id: "routes", label: "Schedule" },
                { id: "fleet", label: `Cars (${vehicles.length})` },
                { id: "api", label: "API" },
              ] as const
            ).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg py-1.5 transition ${
                  tab === id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB BODY */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loadingWorkspace ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading workspace...
            </div>
          ) : tab === "stops" ? (
            <div className="space-y-3.5">
              {/* Live Weather Road Advisory */}
              {weather && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-900">
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      Live Weather: {weather.temperatureC}°C · {weather.conditionLabel}
                    </span>
                    <span className="font-mono text-[10px]">
                      Wind {weather.windKmh} km/h
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-blue-700">{weather.advisory}</div>
                </div>
              )}

              {/* Add Real Visit Form */}
              <form
                onSubmit={handleAddStop}
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
              >
                <div className="relative">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Visit / Stop Address
                  </label>
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 focus-within:border-blue-500">
                    <Search className="h-3.5 w-3.5 text-slate-400" />
                    <input
                      value={stopQuery}
                      onChange={(e) => {
                        setStopQuery(e.target.value);
                        setPickedGeo(null);
                      }}
                      placeholder="Search any street address..."
                      className="flex-1 text-xs text-slate-900 outline-none"
                    />
                    {searchingStop && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                    )}
                  </div>

                  {stopSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-[60px] z-30 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                      {stopSuggestions.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            setPickedGeo(g);
                            setStopQuery(g.label);
                            setStopSuggestions([]);
                          }}
                          className="flex w-full items-start gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-slate-50 last:border-0"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                          <span className="text-slate-800">{g.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={visitLabel}
                    onChange={(e) => setVisitLabel(e.target.value)}
                    placeholder="Label (e.g. Visit 1)"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                  />
                  <select
                    value={visitDurationMin}
                    onChange={(e) => setVisitDurationMin(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none"
                  >
                    <option value="15">15 min visit</option>
                    <option value="20">20 min visit</option>
                    <option value="30">30 min visit</option>
                    <option value="45">45 min visit</option>
                    <option value="60">60 min visit</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="mb-0.5 block text-[10px] text-slate-400">Earliest</span>
                    <input
                      type="time"
                      value={winStart}
                      onChange={(e) => setWinStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none"
                    />
                  </div>
                  <div>
                    <span className="mb-0.5 block text-[10px] text-slate-400">Latest</span>
                    <input
                      type="time"
                      value={winEnd}
                      onChange={(e) => setWinEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-600">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isExpress}
                      onChange={(e) => setIsExpress(e.target.checked)}
                    />
                    Strict Priority Time Window
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={lunchBreakEnabled}
                      onChange={(e) => {
                        setLunchBreakEnabled(e.target.checked);
                        void persistWorkspace({ lunchBreakEnabled: e.target.checked });
                      }}
                    />
                    30m Lunch Break
                  </label>
                </div>

                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Visit
                </button>
              </form>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setInteractionMode((m) => (m === "add_stop" ? "inspect" : "add_stop"))
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium transition ${
                    interactionMode === "add_stop"
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  {interactionMode === "add_stop" ? "Click Map..." : "Pin on Map"}
                </button>
                <button
                  type="button"
                  onClick={() => setBulkOpen(true)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ListPlus className="h-3.5 w-3.5" /> Paste 10 Visits
                </button>
              </div>

              {/* Stops List */}
              {stops.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center">
                  <p className="text-xs font-semibold text-slate-700">
                    Ready for your real visits
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Add addresses above, pin locations in Cambridge / Waterloo Region on the map,
                    or paste a full 10-visit list.
                  </p>
                  <p className="mt-1.5 text-[10px] text-slate-400">
                    Privacy tip: Use anonymous labels like Visit 1, Visit 2 — never patient full names.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                    <span>Today&apos;s Visits ({stops.length})</span>
                    <button
                      type="button"
                      onClick={() => {
                        setStops([]);
                        setSolution(null);
                        setApiRoutes([]);
                        void persistWorkspace({ stops: [], solution: null });
                      }}
                      className="text-slate-400 hover:text-red-600"
                    >
                      Clear all
                    </button>
                  </div>
                  {stops.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => setSelectedStopId(s.id)}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 transition ${
                        s.status === "delivered"
                          ? "border-emerald-200 bg-emerald-50/40 opacity-75"
                          : s.status === "failed"
                          ? "border-slate-200 bg-slate-100 line-through opacity-50"
                          : selectedStopId === s.id
                          ? "border-slate-900 bg-slate-50"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-bold text-blue-600">
                            {s.code}
                          </span>
                          <span className="truncate text-xs font-semibold text-slate-900">
                            {s.customerName}
                          </span>
                          <span className="rounded bg-slate-100 px-1 font-mono text-[9px] text-slate-500">
                            {s.serviceMin}m
                          </span>
                        </div>
                        <div className="truncate text-[11px] text-slate-500">{s.address}</div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = stops.filter((x) => x.id !== s.id);
                          setStops(next);
                          void persistWorkspace({ stops: next });
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : tab === "routes" ? (
            /* SCHEDULE TAB — REAL TIMELINE, DELAY/CANCEL, CAMERAS, APPLE/GOOGLE MAPS, CRA MILEAGE */
            <div className="space-y-3">
              {!solution || apiRoutes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                  <Truck className="mx-auto h-6 w-6 text-slate-400" />
                  <p className="mt-2 text-xs font-semibold text-slate-700">
                    No optimized schedule yet
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Add your visits and click <strong>Optimize Schedule</strong> below.
                  </p>
                </div>
              ) : (
                <>
                  {/* Summary + CRA Mileage Card */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                    <div>
                      <div className="font-mono text-sm font-bold text-slate-900">
                        {solution.metrics.totalDistanceKm.toFixed(1)} km
                      </div>
                      <div className="text-[10px] text-slate-500">Real Driving</div>
                    </div>
                    <div>
                      <div className="font-mono text-sm font-bold text-emerald-600">
                        ${(solution.metrics.totalDistanceKm * CRA_RATE_CAD).toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500">CRA ($0.70/km)</div>
                    </div>
                    <div>
                      <div className="font-mono text-sm font-bold text-blue-600">
                        {solution.metrics.onTimeSlaPct}%
                      </div>
                      <div className="text-[10px] text-slate-500">On-Time</div>
                    </div>
                  </div>

                  {/* Live Mid-Day Delay Recovery Controls */}
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-amber-600" />
                      <span className="font-medium text-slate-700">
                        {delayOffsetMin > 0
                          ? `Running +${delayOffsetMin}m late`
                          : "Schedule on track"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleAdjustDelay(15)}
                        className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        +15m Late
                      </button>
                      {delayOffsetMin > 0 && (
                        <button
                          type="button"
                          onClick={() => handleAdjustDelay(0)}
                          className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-slate-100"
                          title="Reset delay"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {matrixSource === "osrm_real_roads"
                        ? "Real OSRM street network"
                        : "Road estimate"}
                    </span>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700"
                    >
                      <Download className="h-3 w-3" /> Mileage CSV
                    </button>
                  </div>

                  {/* Per-Vehicle Ordered Schedule with 1-Tap Done / Cancel / Apple & Google Maps */}
                  {apiRoutes
                    .filter((r) => r.nodes.some((n) => n.kind === "stop"))
                    .map((r) => {
                      const stopNodes = r.nodes.filter(
                        (n) => n.kind === "stop" || n.kind === "charge"
                      );
                      const color = getCleanVehicleColor(r.vehicleColor);
                      const gmaps =
                        r.navigation?.googleMapsUrl ?? buildGoogleMapsRouteUrl(depot, r);
                      const amaps =
                        r.navigation?.appleMapsUrl ?? buildAppleMapsRouteUrl(depot, r);

                      return (
                        <div
                          key={r.vehicleId}
                          className="rounded-xl border border-slate-200 bg-white p-3"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: color }}
                              />
                              <span className="text-xs font-bold text-slate-900">
                                {r.vehicleCode}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {r.totalDistanceKm.toFixed(1)} km
                              </span>
                            </div>
                            <span className="flex items-center gap-0.5 font-mono text-[11px] text-emerald-700">
                              <BatteryCharging className="h-3 w-3" />
                              {Math.round(r.minBatteryPct)}%
                            </span>
                          </div>

                          {r.lunchBreakAtMin && (
                            <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                              <Utensils className="h-3 w-3" />
                              30-min lunch break protected at{" "}
                              {formatMinutesToClock(r.lunchBreakAtMin)}
                            </div>
                          )}

                          <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5">
                            {stopNodes.map((n, i) => {
                              const st = stops.find((x) => x.id === n.refId);
                              return (
                                <div
                                  key={`${n.refId}-${i}`}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono text-[10px] font-bold text-slate-400">
                                        {i + 1}.
                                      </span>
                                      <span className="truncate font-semibold text-slate-800">
                                        {n.kind === "charge" ? `⚡ ${n.label}` : n.label}
                                      </span>
                                      {n.lateMin > 0.5 && (
                                        <span className="rounded bg-red-100 px-1 text-[9px] font-semibold text-red-700">
                                          +{Math.round(n.lateMin)}m
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[10px] text-slate-500">
                                      {formatMinutesToClock(n.arrivalMin)} –{" "}
                                      {formatMinutesToClock(n.departureMin)}
                                      {st ? ` (${st.serviceMin}m)` : ""}
                                    </div>
                                  </div>

                                  {n.kind === "stop" && (
                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        title="Mark Completed"
                                        onClick={() => handleMarkStopStatus(n.refId, "delivered")}
                                        className="rounded-md border border-emerald-200 bg-emerald-50 p-1 text-emerald-700 hover:bg-emerald-100"
                                      >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        title="Patient Cancelled — Re-route remaining"
                                        onClick={() => handleMarkStopStatus(n.refId, "failed")}
                                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* 1-Tap Apple Maps (iPhone) + Google Maps */}
                          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5">
                            <a
                              href={amaps}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                            >
                              <Navigation className="h-3 w-3" /> Apple Maps
                            </a>
                            <a
                              href={gmaps}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Navigation className="h-3 w-3 text-blue-600" /> Google Maps
                            </a>
                          </div>
                        </div>
                      );
                    })}

                  {/* Live Ontario 511 Highway Cameras Near Route */}
                  {cameras.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                        <Camera className="h-3.5 w-3.5 text-blue-600" />
                        Live Ontario 511 Highway Cameras
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Click any camera pin on the map or link below to inspect Hwy 401 / Hwy 8 live.
                      </p>
                      <div className="mt-2 space-y-1">
                        {cameras.map((cam) => (
                          <a
                            key={cam.id}
                            href={cam.liveViewerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-[11px] hover:bg-blue-50"
                          >
                            <span className="truncate font-medium text-slate-700">
                              {cam.name}
                            </span>
                            <ExternalLink className="ml-2 h-3 w-3 shrink-0 text-blue-600" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : tab === "fleet" ? (
            <div className="space-y-4">
              <form
                onSubmit={handleAddVehicle}
                className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
              >
                <div className="text-xs font-semibold text-slate-800">Add Vehicle / Clinician</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={newVehName}
                    onChange={(e) => setNewVehName(e.target.value)}
                    placeholder="Vehicle model"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                  />
                  <input
                    value={newVehDriver}
                    onChange={(e) => setNewVehDriver(e.target.value)}
                    placeholder="Driver / Clinician"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={newVehBattery}
                    onChange={(e) => setNewVehBattery(e.target.value)}
                    placeholder="Battery kWh"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                  />
                  <input
                    type="number"
                    value={newVehCap}
                    onChange={(e) => setNewVehCap(e.target.value)}
                    placeholder="Capacity kg"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Vehicle
                </button>
              </form>

              <div className="space-y-2">
                {vehicles.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: getCleanVehicleColor(v.color) }}
                        />
                        <span className="text-xs font-bold text-slate-900">{v.code}</span>
                        <span className="text-xs text-slate-600">{v.driverName}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {v.name} · {v.batteryCapacityKwh} kWh
                      </div>
                    </div>
                    {vehicles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = vehicles.filter((x) => x.id !== v.id);
                          setVehicles(next);
                          void persistWorkspace({ vehicles: next });
                        }}
                        className="rounded p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {chargingStations.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Zap className="h-3.5 w-3.5 text-emerald-600" />
                    Live OpenStreetMap EV Chargers ({chargingStations.length})
                  </div>
                  <div className="mt-2 max-h-32 space-y-1 overflow-y-auto">
                    {chargingStations.slice(0, 6).map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="truncate text-slate-700">{c.name}</span>
                        <span className="ml-2 font-mono text-emerald-700">{c.powerKw} kW</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* API TAB — FOR COMPANIES & NATIVE iOS APP INTEGRATION */
            <div className="space-y-3.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Code2 className="h-3.5 w-3.5 text-blue-600" />
                  FleetBrain Public REST API v1
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  Integrate our real-time optimizer directly into your native iOS app, home-care
                  EHR, or courier backend.
                </p>
                <div className="mt-2 space-y-1 font-mono text-[10px]">
                  <div className="rounded bg-white px-2 py-1 text-slate-800 border border-slate-200">
                    <span className="font-bold text-emerald-700">POST</span> /api/v1/optimize
                  </div>
                  <div className="rounded bg-white px-2 py-1 text-slate-800 border border-slate-200">
                    <span className="font-bold text-blue-700">GET</span> /api/v1/conditions?lat=43.36&amp;lng=-80.31
                  </div>
                </div>
              </div>

              {/* Language Switcher: Swift (iOS) / TypeScript / curl */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <div className="flex gap-1">
                    {(["swift", "typescript", "curl"] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setCodeLang(lang)}
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold uppercase ${
                          codeLang === lang
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {lang === "swift" ? "iOS Swift" : lang}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(apiSnippet);
                      setCopiedSnippet(true);
                      setTimeout(() => setCopiedSnippet(false), 1600);
                    }}
                    className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700"
                  >
                    <Copy className="h-3 w-3" /> {copiedSnippet ? "Copied" : "Copy"}
                  </button>
                </div>

                <pre className="max-h-48 overflow-auto rounded-xl bg-slate-900 p-3 font-mono text-[10px] leading-relaxed text-slate-100">
                  {apiSnippet}
                </pre>
              </div>

              {lastApiResponse && (
                <div>
                  <div className="mb-1 text-[11px] font-semibold text-slate-700">
                    Last Live API Response
                  </div>
                  <pre className="max-h-40 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[10px] text-slate-700">
                    {lastApiResponse}
                  </pre>
                </div>
              )}

              {/* Optional Live Green/Yellow/Red Traffic Overlay Key */}
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs font-semibold text-slate-900">
                  Live Traffic Flow Layer (Optional)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Paste a free TomTom API key to overlay real-time green/yellow/red traffic speeds
                  directly onto the map.
                </p>
                <input
                  type="password"
                  value={tomtomApiKey}
                  onChange={(e) => {
                    setTomtomApiKey(e.target.value);
                    if (typeof window !== "undefined") {
                      localStorage.setItem("fb_tomtom_key", e.target.value);
                    }
                  }}
                  placeholder="TomTom API key (optional)"
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}
        </div>

        {/* STICKY PRIMARY OPTIMIZE CTA */}
        <div className="border-t border-slate-200 bg-white p-3.5">
          <button
            type="button"
            disabled={isOptimizing || pendingCount === 0}
            onClick={() => void runRealOptimization()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            {isOptimizing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Optimizing via /api/v1/optimize...
              </>
            ) : (
              <>
                <Route className="h-4 w-4" />
                {solution
                  ? `Re-Optimize (${pendingCount} ${pendingCount === 1 ? "Visit" : "Visits"})`
                  : `Optimize ${pendingCount} ${pendingCount === 1 ? "Visit" : "Visits"}`}
              </>
            )}
          </button>
        </div>
      </aside>

      {/* FLOATING STOP DETAILS CARD */}
      {selectedStop && (
        <div className="pointer-events-auto absolute right-4 top-16 z-20 w-64 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] font-bold text-blue-600">
                  {selectedStop.code}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                  {selectedStop.serviceMin}m
                </span>
                {selectedStop.requiresColdChain && (
                  <Snowflake className="h-3.5 w-3.5 text-sky-600" />
                )}
              </div>
              <h3 className="mt-0.5 text-sm font-bold text-slate-900">
                {selectedStop.customerName}
              </h3>
              <p className="text-xs text-slate-500">{selectedStop.address}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedStopId(null)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <a
            href={`/track/${selectedStop.trackingToken}`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Live ETA Share Link <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {/* BULK PASTE REAL ADDRESSES MODAL */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => !bulkProgress && setBulkOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Paste Daily Visits</h2>
              <button
                type="button"
                disabled={Boolean(bulkProgress)}
                onClick={() => setBulkOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              One per line: <code>Label | Street Address, City | Visit Minutes</code> (e.g.{" "}
              <code>Visit 1 | 400 Hespeler Rd, Cambridge, ON | 30</code>).
            </p>

            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Visit 1 | 400 Hespeler Rd, Cambridge, ON | 30\nVisit 2 | 700 Coronation Blvd, Cambridge, ON | 45\nVisit 3 | 150 Holiday Inn Dr, Cambridge, ON | 20`}
              className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 outline-none focus:border-blue-500"
            />

            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(bulkProgress)}
                onClick={() => setBulkOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(bulkProgress) || !bulkText.trim()}
                onClick={() => void handleBulkImport()}
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {bulkProgress ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {bulkProgress}
                  </>
                ) : (
                  "Geocode & Add Visits"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <DriverPairModal
        open={driverModalOpen}
        sessionId="default"
        vehicles={vehicles}
        stops={stops}
        onClose={() => setDriverModalOpen(false)}
      />

      {savingNotice && (
        <div className="pointer-events-auto fixed bottom-4 right-14 z-30 flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          {savingNotice}
        </div>
      )}
    </div>
  );
}
