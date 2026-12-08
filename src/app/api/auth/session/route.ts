import { NextRequest, NextResponse } from "next/server";
import { getAuthProviderName, getAuthenticatedUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      user: null,
      provider: getAuthProviderName(),
    });
  }
  return NextResponse.json({
    ok: true,
    authenticated: true,
    user,
    provider: getAuthProviderName(),
  });
}
