import type { StrategyMode, Vehicle } from "@/types/fleet";

export type ParsedCommandAction =
  | { type: "breakdown"; vehicleId: string; vehicleCode: string; label: string }
  | { type: "recover"; vehicleId: string; vehicleCode: string; label: string }
  | {
      type: "rush_order";
      customerName: string;
      requiresColdChain: boolean;
      deadlineOffsetMin: number;
      label: string;
    }
  | { type: "flash_flood"; label: string }
  | { type: "clear_hazards"; label: string }
  | { type: "strategy"; mode: StrategyMode; label: string }
  | { type: "start_race"; label: string }
  | { type: "unknown"; suggestion: string };

/**
 * Natural-Language Dispatch Commander parser (0 ms local execution).
 * Converts operator voice/text commands into hard solver constraints and live disruptions.
 */
export function parseDispatchCommand(
  raw: string,
  vehicles: Vehicle[]
): ParsedCommandAction {
  const q = raw.trim().toLowerCase();

  // Match vehicle by code or number ("van 2", "ev-02", "ev 3", "truck 1", driver name)
  const findVehicle = (): Vehicle | undefined => {
    for (const v of vehicles) {
      const codeNorm = v.code.toLowerCase();
      const num = v.code.replace(/\D/g, "");
      const numInt = String(parseInt(num, 10));
      if (
        q.includes(codeNorm) ||
        q.includes(v.driverName.toLowerCase().split(" ")[0]) ||
        new RegExp(`\\b(van|ev|truck|hyb|unit)\\s*[-#]?0?${numInt}\\b`).test(q)
      ) {
        return v;
      }
    }
    return vehicles.find((v) => v.status === "active") ?? vehicles[0];
  };

  if (/\b(race|duel|compare|naive|before|head to head|head-to-head)\b/.test(q)) {
    return { type: "start_race", label: "Launch Head-to-Head Manual vs. FleetBrain Race" };
  }

  if (/\b(broke|broken|breakdown|flat tire|dead|crash|disable|fail|engine)\b/.test(q)) {
    const v = findVehicle();
    if (v) {
      return {
        type: "breakdown",
        vehicleId: v.id,
        vehicleCode: v.code,
        label: `Trigger breakdown on ${v.code} (${v.driverName}) & live re-route`,
      };
    }
  }

  if (/\b(recover|repair|fix|restore|online)\b/.test(q)) {
    const broken = vehicles.find((v) => v.status === "broken_down") ?? findVehicle();
    if (broken) {
      return {
        type: "recover",
        vehicleId: broken.id,
        vehicleCode: broken.code,
        label: `Restore ${broken.code} to active service`,
      };
    }
  }

  if (/\b(clear hazard|remove flood|open road|clear zone|clear closure)\b/.test(q)) {
    return { type: "clear_hazards", label: "Clear all painted hazard / closure zones" };
  }

  if (/\b(flood|storm|closure|block|traffic|bridge|hazard|accident)\b/.test(q)) {
    return {
      type: "flash_flood",
      label: "Deploy downtown flash-flood closure zone & bend active routes",
    };
  }

  if (/\b(urgent|rush|express|drop|p1|insulin|medical|emergency|order|parcel)\b/.test(q)) {
    const requiresColdChain = /\b(cold|insulin|medical|pharma|clinic|frozen|fresh|hospital)\b/.test(q);
    const nameMatch = raw.match(/(?:at|for|to)\s+([A-Z][A-Za-z0-9\s'-]{2,24})/);
    const customerName = nameMatch
      ? nameMatch[1].trim()
      : requiresColdChain
      ? "Mercy Cold-Chain Express"
      : "VIP 2-Hour Rush Parcel";
    return {
      type: "rush_order",
      customerName,
      requiresColdChain,
      deadlineOffsetMin: 75,
      label: `Inject P1 ${requiresColdChain ? "Cold-Chain " : ""}Express stop (${customerName})`,
    };
  }

  if (/\b(green|eco|ev|battery|carbon|co2)\b/.test(q)) {
    return { type: "strategy", mode: "green_ev", label: "Switch solver to Green EV / Zero-Carbon mode" };
  }
  if (/\b(profit|cheap|cost|fuel|fair)\b/.test(q)) {
    return { type: "strategy", mode: "profit", label: "Switch solver to Profit & Driver Fairness mode" };
  }
  if (/\b(sla|fastest|speed|emergency mode)\b/.test(q)) {
    return { type: "strategy", mode: "emergency", label: "Switch solver to Emergency SLA Priority mode" };
  }
  if (/\b(balanced|default)\b/.test(q)) {
    return { type: "strategy", mode: "balanced", label: "Switch solver to Balanced Dispatch mode" };
  }

  return {
    type: "unknown",
    suggestion:
      'Try: "EV-02 blew a tire", "Drop urgent cold-chain insulin at Mercy Clinic", "Trigger flash flood", or "Switch to Green EV mode".',
  };
}
