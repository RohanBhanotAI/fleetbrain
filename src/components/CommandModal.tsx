"use client";

import React, { useEffect, useRef, useState } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";
import type { Vehicle } from "@/types/fleet";
import { parseDispatchCommand, type ParsedCommandAction } from "@/lib/nlCommander";

interface CommandModalProps {
  open: boolean;
  vehicles: Vehicle[];
  onClose: () => void;
  onExecute: (action: ParsedCommandAction, rawText: string) => void;
}

const QUICK_COMMANDS = [
  "EV-02 broke down — reassign remaining stops",
  "Drop urgent cold-chain order at Mercy Clinic",
  "Trigger downtown road closure",
  "Switch to Green EV mode",
  "Compare Before vs After routes",
];

export default function CommandModal({
  open,
  vehicles,
  onClose,
  onExecute,
}: CommandModalProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  if (!open) return null;

  const parsed = query.trim() ? parseDispatchCommand(query, vehicles) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    const action = parseDispatchCommand(query, vehicles);
    if (action.type !== "unknown") {
      onExecute(action, query.trim());
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/35 pt-24 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Type a command, e.g. "EV-02 broke down" or "Add urgent order"...'
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder-slate-400 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </form>

        {parsed && (
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            {parsed.type === "unknown" ? (
              <p className="text-slate-500">{parsed.suggestion}</p>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-slate-800">{parsed.label}</span>
                <button
                  type="button"
                  onClick={() => {
                    onExecute(parsed, query.trim());
                    onClose();
                  }}
                  className="flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                >
                  Run <CornerDownLeft className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        )}

        <div className="p-2">
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400">
            Quick actions
          </div>
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => {
                const action = parseDispatchCommand(cmd, vehicles);
                if (action.type !== "unknown") {
                  onExecute(action, cmd);
                  onClose();
                }
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100"
            >
              <span>{cmd}</span>
              <span className="text-[10px] text-slate-400">↵</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
