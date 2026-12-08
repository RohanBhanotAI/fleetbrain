"use client";

import React from "react";
import { BatteryCharging, CheckCircle2, RotateCcw, Snowflake, Zap } from "lucide-react";
import type { DispatchSolution, Vehicle } from "@/types/fleet";
import { formatMinutesToClock } from "@/lib/geo";
import { getCleanVehicleColor } from "@/components/CityMap3D";

interface GanttTimelineProps {
  vehicles: Vehicle[];
  solution: DispatchSolution | null;
  simTimeMin: number;
  selectedVehicleId: string | null;
  selectedStopId: string | null;
  onSelectVehicle: (id: string | null) => void;
  onSelectStop: (id: string | null) => void;
  onTriggerBreakdown: (vehicleId: string) => void;
  onRecoverVehicle: (vehicleId: string) => void;
}

const SHIFT_START = 480;
const SHIFT_END = 1020;
const SHIFT_SPAN = SHIFT_END - SHIFT_START;

export default function GanttTimeline({
  vehicles,
  solution,
  simTimeMin,
  selectedVehicleId,
  selectedStopId,
  onSelectVehicle,
  onSelectStop,
  onTriggerBreakdown,
  onRecoverVehicle,
}: GanttTimelineProps) {
  const playheadPct = Math.min(100, Math.max(0, ((simTimeMin - SHIFT_START) / SHIFT_SPAN) * 100));
  const hourTicks = [480, 600, 720, 840, 960, 1020];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <div className="flex items-center border-b border-slate-200 bg-slate-50 px-4 py-1.5 text-[11px] font-medium text-slate-500">
        <div className="w-40 shrink-0">Vehicle</div>
        <div className="relative flex-1">
          <div className="flex justify-between font-mono text-[10px]">
            {hourTicks.map((t) => (
              <span key={t} className="select-none">
                {formatMinutesToClock(t).replace(":00 ", "")}
              </span>
            ))}
          </div>
        </div>
        <div className="ml-3 w-24 shrink-0 text-right">EV · Dist</div>
      </div>

      <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
        {vehicles.map((v) => {
          const route = solution?.routes.find((r) => r.vehicleId === v.id);
          const isBroken = v.status === "broken_down";
          const isSelected = selectedVehicleId === v.id;
          const color = getCleanVehicleColor(v.color);
          const stopNodes =
            route?.nodes.filter((n) => n.kind === "stop" || n.kind === "charge") ?? [];

          return (
            <div
              key={v.id}
              onClick={() => onSelectVehicle(isSelected ? null : v.id)}
              className={`group flex cursor-pointer items-center px-4 py-2 transition-colors ${
                isBroken
                  ? "bg-red-50/70"
                  : isSelected
                  ? "bg-blue-50/70"
                  : "hover:bg-slate-50"
              }`}
            >
              <div className="flex w-40 shrink-0 items-center justify-between pr-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: isBroken ? "#dc2626" : color }}
                    />
                    <span className="text-xs font-semibold text-slate-900">{v.code}</span>
                    {v.coldChain && (
                      <span title="Refrigerated EV">
                        <Snowflake className="h-3 w-3 text-sky-600" />
                      </span>
                    )}
                    {isBroken && (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-semibold text-red-700">
                        Offline
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                    {v.driverName}
                    {route && !isBroken ? ` · ${route.loadUtilizationPct}% load` : ""}
                  </div>
                </div>

                {isBroken ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRecoverVehicle(v.id);
                    }}
                    className="flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-100"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTriggerBreakdown(v.id);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 opacity-0 transition group-hover:opacity-100 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                  >
                    Disable
                  </button>
                )}
              </div>

              {/* Timeline Track */}
              <div className="relative h-7 flex-1 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                <div
                  className="pointer-events-none absolute bottom-0 top-0 z-20 w-0.5 bg-slate-900"
                  style={{ left: `${playheadPct}%` }}
                />

                {isBroken ? (
                  <div className="flex h-full items-center justify-center text-[11px] font-medium text-red-600">
                    Vehicle offline — stops reassigned to active fleet
                  </div>
                ) : stopNodes.length === 0 ? (
                  <div className="flex h-full items-center px-3 text-[11px] text-slate-400">
                    Idle at depot
                  </div>
                ) : (
                  <>
                    {route && route.nodes.length >= 2 && (
                      <div
                        className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full opacity-25"
                        style={{
                          backgroundColor: color,
                          left: `${Math.max(
                            0,
                            ((route.nodes[0].departureMin - SHIFT_START) / SHIFT_SPAN) * 100
                          )}%`,
                          width: `${Math.min(
                            100,
                            ((route.nodes[route.nodes.length - 1].arrivalMin -
                              route.nodes[0].departureMin) /
                              SHIFT_SPAN) *
                              100
                          )}%`,
                        }}
                      />
                    )}

                    {stopNodes.map((node, idx) => {
                      const leftPct = Math.min(
                        97,
                        Math.max(0, ((node.arrivalMin - SHIFT_START) / SHIFT_SPAN) * 100)
                      );
                      const durMin = Math.max(10, node.departureMin - node.arrivalMin);
                      const widthPct = Math.max(2.2, Math.min(18, (durMin / SHIFT_SPAN) * 100));
                      const isCharge = node.kind === "charge";
                      const isLate = node.lateMin > 0.5;
                      const isNodeSelected = selectedStopId === node.refId;

                      return (
                        <button
                          key={`${node.refId}-${idx}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isCharge) onSelectStop(node.refId);
                          }}
                          title={
                            isCharge
                              ? `Fast Charge: ${node.label} (${formatMinutesToClock(node.arrivalMin)} – ${formatMinutesToClock(node.departureMin)})`
                              : `${node.code} · ${node.label} · ETA ${formatMinutesToClock(node.arrivalMin)}${
                                  isLate ? ` (Late +${Math.round(node.lateMin)}m)` : " (On-time)"
                                }`
                          }
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor: isCharge
                              ? "#059669"
                              : isLate
                              ? "#dc2626"
                              : color,
                          }}
                          className={`absolute bottom-1 top-1 z-10 flex items-center justify-center rounded px-1 text-[9px] font-semibold text-white transition hover:z-30 hover:brightness-110 ${
                            isNodeSelected ? "ring-2 ring-slate-900 z-30" : ""
                          }`}
                        >
                          {isCharge ? (
                            <Zap className="h-3 w-3 shrink-0" />
                          ) : (
                            <span className="truncate">{node.code.replace("ORD-", "")}</span>
                          )}
                        </button>
                      );
                    })}
                  </>
                )}
              </div>

              <div className="ml-3 flex w-24 shrink-0 items-center justify-end gap-1.5 font-mono text-[11px]">
                {route && !isBroken ? (
                  <>
                    <span
                      className={`flex items-center gap-0.5 ${
                        route.minBatteryPct < 22 ? "text-amber-600" : "text-emerald-600"
                      }`}
                    >
                      <BatteryCharging className="h-3 w-3" />
                      {Math.round(route.minBatteryPct)}%
                    </span>
                    <span className="text-slate-600">{route.totalDistanceKm.toFixed(0)}km</span>
                    {route.lateStops === 0 ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <span className="rounded bg-red-100 px-1 text-[10px] font-semibold text-red-700">
                        {route.lateStops}L
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-300">—</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
