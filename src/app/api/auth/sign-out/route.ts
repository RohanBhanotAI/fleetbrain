import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, signOutRequest } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  await signOutRequest(req);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
