import { NextRequest, NextResponse } from "next/server";
import {
  enqueueDriverSignal,
  getOrCreateSession,
  lookupTrackingToken,
  saveRunToLedger,
  syncSessionState,
} from "@/lib/sessionStore";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const trackToken = searchParams.get("track");
  if (trackToken) {
    const data = lookupTrackingToken(trackToken);
    if (!data) {
      return NextResponse.json({ error: "Tracking token not found" }, { status: 404 });
    }
    return NextResponse.json(data);
  }

  const sessionId = searchParams.get("sessionId") || "default";
  const scenarioId = searchParams.get("scenarioId") || "nyc-ev-metro";
  const record = getOrCreateSession(sessionId, scenarioId);

  return NextResponse.json({
    state: record.state,
    pendingSignals: record.pendingSignals,
    savedRuns: record.savedRuns,
    storageMode: process.env.NEXT_PUBLIC_AMPLIFY_DATA_API_URL
      ? "amplify_postgres_17"
      : "live_session_sync",
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const sessionId: string = body.sessionId || "default";

    if (body.action === "DRIVER_SIGNAL") {
      const { signal, record } = enqueueDriverSignal(sessionId, {
        type: body.type,
        vehicleId: body.vehicleId,
        stopId: body.stopId,
        note: body.note,
      });
      return NextResponse.json({
        ok: true,
        signal,
        updatedAt: record.state.updatedAt,
      });
    }

    if (body.action === "SAVE_RUN" && body.run) {
      const savedRuns = saveRunToLedger(sessionId, body.run);
      return NextResponse.json({ ok: true, savedRuns });
    }

    const record = syncSessionState(sessionId, body);
    return NextResponse.json({
      ok: true,
      pendingSignals: record.pendingSignals,
      savedRuns: record.savedRuns,
      updatedAt: record.state.updatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid payload" },
      { status: 400 }
    );
  }
}
