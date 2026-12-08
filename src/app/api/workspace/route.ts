import { NextRequest, NextResponse } from "next/server";
import { loadWorkspace, saveWorkspace, type RealWorkspaceData } from "@/lib/workspaceStore";
import { syncSessionState } from "@/lib/sessionStore";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  const workspace = loadWorkspace(auth.user.id);
  syncSessionState(auth.user.id, {
    vehicles: workspace.vehicles,
    stops: workspace.stops,
    hazards: workspace.hazards,
    activeSolution: workspace.solution,
  });
  return NextResponse.json({ workspace, user: auth.user });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  try {
    const incoming = (await req.json()) as RealWorkspaceData;
    if (!incoming || !incoming.depot) {
      return NextResponse.json({ error: "Invalid workspace payload" }, { status: 400 });
    }
    const saved = saveWorkspace(incoming, auth.user.id);
    syncSessionState(auth.user.id, {
      vehicles: saved.vehicles,
      stops: saved.stops,
      hazards: saved.hazards,
      activeSolution: saved.solution,
    });
    return NextResponse.json({ workspace: saved, user: auth.user });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Save failed" },
      { status: 400 }
    );
  }
}
