"use client";

import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DispatchSolution } from "@/types/fleet";

interface ConvergenceChartProps {
  naive: DispatchSolution | null;
  optimized: DispatchSolution | null;
}

export default function ConvergenceChart({ naive, optimized }: ConvergenceChartProps) {
  const data = optimized?.convergence ?? [];

  const kmSaved =
    naive && optimized
      ? Math.max(0, naive.metrics.totalDistanceKm - optimized.metrics.totalDistanceKm)
      : 0;
  const kmSavedPct =
    naive && naive.metrics.totalDistanceKm > 0
      ? Math.round((kmSaved / naive.metrics.totalDistanceKm) * 100)
      : 0;
  const dollarsSaved =
    naive && optimized
      ? Math.max(0, naive.metrics.totalCostUsd - optimized.metrics.totalCostUsd)
      : 0;
  const co2Saved =
    naive && optimized ? Math.max(0, naive.metrics.co2Kg - optimized.metrics.co2Kg) : 0;

  return (
    <div className="grid h-full grid-cols-1 gap-4 bg-white p-4 md:grid-cols-12">
      <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/50 p-3 md:col-span-7">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">
            Route Optimization Progress (ALNS Solver)
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {optimized ? `${optimized.metrics.solveTimeMs} ms` : "Ready"}
          </span>
        </div>
        <div className="min-h-[120px] flex-1">
          {data.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="cleanDistGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="iteration"
                  tick={{ fill: "#64748b", fontSize: 10 }}
                  tickFormatter={(v) => `#${v}`}
                />
                <YAxis tick={{ fill: "#64748b", fontSize: 10 }} unit="km" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    fontSize: 11,
                    color: "#0f172a",
                    boxShadow: "0 4px 12px rgba(15,23,42,0.08)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="totalDistanceKm"
                  name="Total Fleet Distance (km)"
                  stroke="#2563eb"
                  strokeWidth={2}
                  fill="url(#cleanDistGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-400">
              Optimize fleet to view convergence
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:col-span-5">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3">
          <span className="text-[11px] font-medium text-slate-500">Distance Reduced</span>
          <div className="font-mono text-2xl font-bold text-emerald-600">-{kmSavedPct}%</div>
          <span className="text-[11px] text-slate-500">
            {naive?.metrics.totalDistanceKm.toFixed(0) ?? "—"} →{" "}
            {optimized?.metrics.totalDistanceKm.toFixed(0) ?? "—"} km
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3">
          <span className="text-[11px] font-medium text-slate-500">Daily Operating Savings</span>
          <div className="font-mono text-2xl font-bold text-slate-900">
            ${dollarsSaved.toFixed(0)}
          </div>
          <span className="text-[11px] text-slate-500">
            ~${(dollarsSaved * 260).toLocaleString(undefined, { maximumFractionDigits: 0 })}/yr
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3">
          <span className="text-[11px] font-medium text-slate-500">On-Time Deliveries</span>
          <div className="font-mono text-2xl font-bold text-blue-600">
            {optimized?.metrics.onTimeSlaPct ?? 0}%
          </div>
          <span className="text-[11px] text-slate-500">
            Unoptimized: {naive?.metrics.onTimeSlaPct ?? 0}%
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3">
          <span className="text-[11px] font-medium text-slate-500">Emissions Avoided</span>
          <div className="font-mono text-2xl font-bold text-slate-900">
            -{co2Saved.toFixed(1)} kg
          </div>
          <span className="text-[11px] text-slate-500">
            {optimized?.metrics.chargeStopsCount ?? 0} auto EV charge stops
          </span>
        </div>
      </div>
    </div>
  );
}
