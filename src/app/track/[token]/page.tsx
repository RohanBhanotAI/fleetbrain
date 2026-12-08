"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BatteryCharging,
  CheckCircle2,
  Clock,
  Leaf,
  Package,
  RefreshCw,
  Route,
  Snowflake,
  Truck,
} from "lucide-react";
import { formatMinutesToClock } from "@/lib/geo";
import { getCleanVehicleColor } from "@/components/CityMap3D";

interface TrackingData {
  trackingToken: string;
  orderCode: string;
  customerName: string;
  address: string;
  status: string;
  priority: string;
  requiresColdChain: boolean;
  windowStartMin: number;
  windowEndMin: number;
  etaMin: number | null;
  stopsAhead: number;
  simTimeMin: number;
  vehicle: {
    code: string;
    name: string;
    driverName: string;
    color: string;
    status: string;
    batteryPct: number;
    type: string;
  } | null;
  updatedAt: string;
}

export default function CustomerTrackPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [data, setData] = useState<TrackingData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const resp = await fetch(`/api/session?track=${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      if (!resp.ok) {
        setError("Tracking link not found in current live session.");
        return;
      }
      const json = await resp.json();
      setData(json);
      setError(null);
    } catch {
      setError("Unable to reach live tracking feed.");
    }
  }, [token]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 3000);
    return () => clearInterval(id);
  }, [load]);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <Package className="h-9 w-9 text-slate-400" />
        <h1 className="mt-3 text-base font-semibold text-slate-900">Live Delivery Tracker</h1>
        <p className="mt-1 max-w-sm text-xs text-slate-500">{error}</p>
        <Link
          href="/"
          className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white"
        >
          Back to FleetBrain
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
        Loading delivery status...
      </div>
    );
  }

  const delivered = data.status === "delivered";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Route className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-bold text-slate-900">FleetBrain Track</span>
          </div>
          <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
            <Leaf className="h-3 w-3" /> Electric Delivery
          </span>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-blue-600">
              {data.orderCode}
            </span>
            {data.requiresColdChain && (
              <span className="flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700">
                <Snowflake className="h-3 w-3" /> Cold-Chain
              </span>
            )}
          </div>

          <h1 className="mt-1.5 text-xl font-bold text-slate-900">
            {delivered
              ? "Delivered"
              : data.stopsAhead === 0
              ? "Arriving next"
              : `${data.stopsAhead} ${data.stopsAhead === 1 ? "stop" : "stops"} away`}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">{data.customerName}</p>

          <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div>
              <div className="flex items-center gap-1 text-[11px] text-slate-500">
                <Clock className="h-3 w-3" /> Estimated Arrival
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
                {delivered
                  ? "Completed"
                  : data.etaMin
                  ? formatMinutesToClock(data.etaMin)
                  : "Updating"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Delivery Window</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-800">
                {formatMinutesToClock(data.windowStartMin)} –{" "}
                {formatMinutesToClock(data.windowEndMin)}
              </div>
            </div>
          </div>

          {data.vehicle && (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: getCleanVehicleColor(data.vehicle.color) }}
                >
                  <Truck className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    {data.vehicle.code} · {data.vehicle.name}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Driver: {data.vehicle.driverName.split(" ")[0]}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 font-mono text-xs font-semibold text-emerald-700">
                <BatteryCharging className="h-4 w-4" />
                {data.vehicle.batteryPct}%
              </div>
            </div>
          )}

          <div className="mt-5 space-y-2.5">
            {[
              { label: "Route optimized & assigned", done: true },
              { label: "Out for same-day delivery", done: Boolean(data.vehicle) || delivered },
              { label: "Delivered at destination", done: delivered },
            ].map((step) => (
              <div key={step.label} className="flex items-center gap-2.5 text-xs">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    step.done ? "text-emerald-600" : "text-slate-300"
                  }`}
                />
                <span className={step.done ? "text-slate-900" : "text-slate-400"}>
                  {step.label}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-400">
            <span>Powered by AWS Amplify</span>
            <Link href="/" className="font-medium text-blue-600 hover:underline">
              Open FleetBrain →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
