"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  LocateFixed,
  Navigation,
  RefreshCw,
  X,
} from "lucide-react";
import type { RealWorkspaceData } from "@/lib/workspaceStore";
import { formatMinutesToClock } from "@/lib/geo";
import AuthGate from "@/components/AuthGate";

function DriverCoPilotInner() {
  const params = useSearchParams();
  const initialVehicleId = params.get("vehicleId") || "";

  const [workspace, setWorkspace] = useState<RealWorkspaceData | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(initialVehicleId);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number; speedKmh: number } | null>(
    null
  );
  const [odometerKm, setOdometerKm] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const resp = await fetch("/api/workspace", { cache: "no-store" });
      if (!resp.ok) return;
      const data = (await resp.json()) as { workspace: RealWorkspaceData };
      setWorkspace(data.workspace);
      setSelectedVehicleId((prev) => prev || data.workspace.vehicles[0]?.id || "veh-1");
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
    const id = setInterval(() => void loadWorkspace(), 4000);
    return () => clearInterval(id);
  }, [loadWorkspace]);

  const vehicle = useMemo(() => {
    if (!workspace) return null;
    return (
      workspace.vehicles.find((v) => v.id === selectedVehicleId) ??
      workspace.vehicles[0] ??
      null
    );
  }, [workspace, selectedVehicleId]);

  // Real continuous browser GPS tracking -> POST /api/v1/location
  const toggleLiveGps = () => {
    if (gpsEnabled) {
      if (watchIdRef.current !== null && typeof navigator !== "undefined") {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsEnabled(false);
      setBanner("Live GPS paused");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setBanner("GPS not supported in this browser");
      return;
    }

    setGpsEnabled(true);
    setBanner("Live GPS tracking active — logging real km");
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const speedKmh = pos.coords.speed ? Math.max(0, Math.round(pos.coords.speed * 3.6)) : 0;
        setGpsCoords({ lat, lng, speedKmh });

        try {
          const resp = await fetch("/api/v1/location", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              vehicleId: vehicle?.id ?? "veh-1",
              lat,
              lng,
              speedKmh,
              headingDeg: pos.coords.heading ?? undefined,
              accuracyM: pos.coords.accuracy,
            }),
          });
          if (resp.ok) {
            const d = await resp.json();
            if (typeof d.odometerKm === "number") setOdometerKm(d.odometerKm);
          }
        } catch {
          // ignore transient network drop
        }
      },
      () => {
        setBanner("Enable Location permission in Safari/Settings for live GPS");
        setGpsEnabled(false);
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== "undefined") {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const assignedRoute = useMemo(() => {
    if (!workspace?.solution || !vehicle) return null;
    return workspace.solution.routes.find((r) => r.vehicleId === vehicle.id) ?? null;
  }, [workspace, vehicle]);

  const stopNodes = useMemo(
    () => assignedRoute?.nodes.filter((n) => n.kind === "stop") ?? [],
    [assignedRoute]
  );

  const nextStopNode = useMemo(() => {
    if (!workspace) return null;
    return (
      stopNodes.find((n) => {
        const s = workspace.stops.find((x) => x.id === n.refId);
        return s && s.status !== "delivered" && s.status !== "failed";
      }) ?? null
    );
  }, [stopNodes, workspace]);

  const updateStopStatus = async (stopId: string, status: "delivered" | "failed") => {
    if (!workspace) return;
    const nextStops = workspace.stops.map((s) => (s.id === stopId ? { ...s, status } : s));
    const nextWs: RealWorkspaceData = { ...workspace, stops: nextStops };
    setWorkspace(nextWs);
    await fetch("/api/workspace", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextWs),
    });
    setBanner(status === "delivered" ? "Visit marked completed" : "Visit marked cancelled");
    setTimeout(() => setBanner(null), 2600);
  };

  if (!workspace || !vehicle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading Mobile View...
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-slate-50 text-slate-900">
      {/* Clean iOS-Style Mobile Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3.5 backdrop-blur">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Dispatch Map
          </Link>
          <button
            type="button"
            onClick={toggleLiveGps}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
              gpsEnabled
                ? "bg-emerald-600 text-white"
                : "border border-slate-200 bg-slate-50 text-slate-700"
            }`}
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {gpsEnabled ? "GPS Live" : "Start GPS"}
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {vehicle.driverName} · {vehicle.code}
            </h1>
            <p className="text-xs text-slate-500">
              {gpsCoords
                ? `${gpsCoords.speedKmh} km/h · Live GPS locked`
                : workspace.depot.address}
            </p>
          </div>
          <div className="text-right font-mono">
            <div className="text-xs font-bold text-slate-900">{odometerKm.toFixed(1)} km</div>
            <div className="text-[10px] font-semibold text-emerald-700">
              ${(odometerKm * 0.7).toFixed(2)} CRA
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 space-y-3 p-4">
        {banner && (
          <div className="rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-white">
            {banner}
          </div>
        )}

        {/* Glanceable Hero Next-Visit Card (Dribbble / Apple Maps inspired) */}
        {nextStopNode && (
          <div className="rounded-2xl bg-slate-900 p-4 text-white shadow-lg">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-semibold uppercase tracking-wider text-blue-400">
                Up Next
              </span>
              <span className="font-mono">
                ETA {formatMinutesToClock(nextStopNode.arrivalMin)}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-bold">{nextStopNode.label}</h2>
            <p className="text-xs text-slate-300">
              {workspace.stops.find((s) => s.id === nextStopNode.refId)?.address}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <a
                href={`https://maps.apple.com/?daddr=${nextStopNode.lat},${nextStopNode.lng}&dirflg=d`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <Navigation className="h-3.5 w-3.5" /> Apple Maps
              </a>
              <button
                type="button"
                onClick={() => void updateStopStatus(nextStopNode.refId, "delivered")}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Mark Done
              </button>
            </div>
          </div>
        )}

        {/* Full Day Stop List */}
        <div className="pt-1 text-xs font-semibold text-slate-500">
          Today&apos;s Visits ({stopNodes.length})
        </div>

        {stopNodes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            Add visits and click <strong>Optimize</strong> on the main map to load your mobile
            schedule here.
          </div>
        ) : (
          <div className="space-y-2 pb-8">
            {stopNodes.map((n, idx) => {
              const st = workspace.stops.find((x) => x.id === n.refId);
              const done = st?.status === "delivered";
              const cancelled = st?.status === "failed";
              return (
                <div
                  key={`${n.refId}-${idx}`}
                  className={`rounded-2xl border p-3.5 ${
                    done
                      ? "border-emerald-200 bg-emerald-50/50 opacity-75"
                      : cancelled
                      ? "border-slate-200 bg-slate-100 line-through opacity-50"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                          #{idx + 1}
                        </span>
                        <span className="truncate text-sm font-bold text-slate-900">
                          {n.label}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">{st?.address}</p>
                    </div>
                    <div className="shrink-0 text-right font-mono text-xs font-semibold text-slate-800">
                      <div className="flex items-center gap-1">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {formatMinutesToClock(n.arrivalMin)}
                      </div>
                      <div className="text-[10px] text-slate-400">{st?.serviceMin ?? 30}m</div>
                    </div>
                  </div>

                  {!done && !cancelled && (
                    <div className="mt-3 flex gap-2">
                      <a
                        href={`https://maps.apple.com/?daddr=${n.lat},${n.lng}&dirflg=d`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-800"
                      >
                        <Navigation className="h-3 w-3 text-blue-600" /> Navigate
                      </a>
                      <button
                        type="button"
                        onClick={() => void updateStopStatus(n.refId, "delivered")}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 py-1.5 text-xs font-semibold text-white"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Done
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateStopStatus(n.refId, "failed")}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-400 hover:text-red-600"
                        title="Cancel visit"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function DriverPage() {
  return (
    <AuthGate>
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500">
            Loading...
          </div>
        }
      >
        <DriverCoPilotInner />
      </Suspense>
    </AuthGate>
  );
}
