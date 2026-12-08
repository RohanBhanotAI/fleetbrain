/// <reference lib="webworker" />

import { reoptimizeLive, solveALNS, solveNaiveDispatch } from "@/lib/solver";
import type { DispatchSolution } from "@/types/fleet";
import type { SolverInput } from "@/lib/solver";

export type WorkerRequest =
  | { type: "solve_both"; requestId: string; input: SolverInput }
  | { type: "solve_alns"; requestId: string; input: SolverInput }
  | {
      type: "reoptimize_live";
      requestId: string;
      input: SolverInput;
      previousSolution: DispatchSolution | null;
    };

export type WorkerResponse =
  | {
      type: "progress";
      requestId: string;
      snapshot: DispatchSolution;
      progressPct: number;
    }
  | {
      type: "solved_both";
      requestId: string;
      naive: DispatchSolution;
      optimized: DispatchSolution;
    }
  | {
      type: "solved_alns";
      requestId: string;
      optimized: DispatchSolution;
    }
  | {
      type: "reoptimized";
      requestId: string;
      result: ReturnType<typeof reoptimizeLive>;
    }
  | { type: "error"; requestId: string; message: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === "solve_both") {
      const naive = solveNaiveDispatch(msg.input);
      const optimized = solveALNS(msg.input, (snapshot, progressPct) => {
        const update: WorkerResponse = {
          type: "progress",
          requestId: msg.requestId,
          snapshot,
          progressPct,
        };
        self.postMessage(update);
      });
      const res: WorkerResponse = {
        type: "solved_both",
        requestId: msg.requestId,
        naive,
        optimized,
      };
      self.postMessage(res);
    } else if (msg.type === "solve_alns") {
      const optimized = solveALNS(msg.input, (snapshot, progressPct) => {
        const update: WorkerResponse = {
          type: "progress",
          requestId: msg.requestId,
          snapshot,
          progressPct,
        };
        self.postMessage(update);
      });
      const res: WorkerResponse = {
        type: "solved_alns",
        requestId: msg.requestId,
        optimized,
      };
      self.postMessage(res);
    } else if (msg.type === "reoptimize_live") {
      const result = reoptimizeLive(msg.input, msg.previousSolution);
      const res: WorkerResponse = {
        type: "reoptimized",
        requestId: msg.requestId,
        result,
      };
      self.postMessage(res);
    }
  } catch (err) {
    const res: WorkerResponse = {
      type: "error",
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : "Solver error",
    };
    self.postMessage(res);
  }
};
