"use client";

import React, { useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, ExternalLink, Smartphone, X } from "lucide-react";
import type { DeliveryStop, Vehicle } from "@/types/fleet";
import { getCleanVehicleColor } from "@/components/CityMap3D";

interface DriverPairModalProps {
  open: boolean;
  sessionId: string;
  vehicles: Vehicle[];
  stops: DeliveryStop[];
  onClose: () => void;
}

export default function DriverPairModal({
  open,
  sessionId,
  vehicles,
  stops,
  onClose,
}: DriverPairModalProps) {
  const [vehicleId, setVehicleId] = useState<string>(vehicles[1]?.id ?? vehicles[0]?.id ?? "");
  const [copied, setCopied] = useState(false);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  const activeVehicle = vehicles.find((v) => v.id === vehicleId) ?? vehicles[0];
  const driverUrl = useMemo(() => {
    if (!activeVehicle) return `${origin}/driver`;
    return `${origin}/driver?sessionId=${encodeURIComponent(sessionId)}&vehicleId=${encodeURIComponent(
      activeVehicle.id
    )}`;
  }, [origin, sessionId, activeVehicle]);

  const sampleTrackUrl = useMemo(() => {
    const first = stops[0];
    return first ? `${origin}/track/${first.trackingToken}` : `${origin}/track/demo`;
  }, [origin, stops]);

  if (!open || !activeVehicle) return null;

  const copyLink = async () => {
    await navigator.clipboard?.writeText(driverUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-600">
              <Smartphone className="h-3.5 w-3.5" /> Driver Mobile Sync
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              Open Driver Mobile App
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Scan on a phone or open in another tab. Marking a stop delivered or reporting a
              vehicle breakdown syncs live to this dispatch map and automatically re-routes the fleet.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {vehicles.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setVehicleId(v.id)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                activeVehicle.id === v.id
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: getCleanVehicleColor(v.color) }}
              />
              {v.code} · {v.driverName.split(" ")[0]}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row">
          <div className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs">
            <QRCodeSVG value={driverUrl} size={124} level="M" />
          </div>
          <div className="flex-1 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">
              {activeVehicle.code} — {activeVehicle.name}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[10px] text-slate-500 break-all">
              {driverUrl}
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={driverUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open Driver Tab
              </a>
              <button
                type="button"
                onClick={copyLink}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy URL"}
              </button>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Customer Live-ETA Link
            </div>
            <div className="text-[11px] text-slate-500">
              Public recipient view showing only live stop countdown &amp; ETA
            </div>
          </div>
          <a
            href={sampleTrackUrl}
            target="_blank"
            rel="noreferrer"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Preview <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
