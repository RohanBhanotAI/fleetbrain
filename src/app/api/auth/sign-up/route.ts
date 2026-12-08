import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, signUpEmail } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const res = await signUpEmail({
      name: String(body?.name ?? ""),
      email: String(body?.email ?? ""),
      password: String(body?.password ?? ""),
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }

    const response = NextResponse.json({
      ok: true,
      user: res.session.user,
      token: res.session.token,
      provider: res.session.provider,
    });
    attachSessionCookie(response, res.session.token);
    return response;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
  }
}
