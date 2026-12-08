import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthSession {
  user: AuthUser;
  token: string; // Opaque bearer token (safe for iOS Keychain & HttpOnly cookie)
  provider: "amplify_gen3_better_auth" | "local_dev_auth";
}

export const SESSION_COOKIE_NAME = "fb_session";

interface PackedAmplifyToken {
  t?: string; // Better Auth bearer token
  c?: string; // Better Auth session Set-Cookie header pair(s)
}

function getAmplifyConfig() {
  const backendUrl = (
    process.env.AMPLIFY_BACKEND_URL ||
    process.env.AMPLIFY_BACKEND_PUBLIC_URL ||
    ""
  ).replace(/\/$/, "");
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || "";
  return {
    enabled: Boolean(backendUrl && publishableKey),
    backendUrl,
    publishableKey,
  };
}

function packAmplifyToken(data: PackedAmplifyToken): string {
  return `amp3.${Buffer.from(JSON.stringify(data), "utf-8").toString("base64url")}`;
}

function unpackAmplifyToken(raw: string): PackedAmplifyToken | null {
  if (!raw.startsWith("amp3.")) return null;
  try {
    return JSON.parse(Buffer.from(raw.slice(5), "base64url").toString("utf-8")) as PackedAmplifyToken;
  } catch {
    return null;
  }
}

function extractSetCookies(resp: Response): string {
  // Node 20+ / Undici supports headers.getSetCookie()
  const hdrs = resp.headers as Headers & { getSetCookie?: () => string[] };
  const list =
    typeof hdrs.getSetCookie === "function"
      ? hdrs.getSetCookie()
      : resp.headers.get("set-cookie")
      ? [resp.headers.get("set-cookie")!]
      : [];

  // Keep only `name=value` pairs for forwarding in `Cookie:` header
  const pairs = list
    .map((line) => line.split(";")[0]?.trim())
    .filter((p): p is string => Boolean(p && p.includes("=")));
  return pairs.join("; ");
}

// Short-lived in-memory verification cache (30s TTL) to keep GPS pings & routing <2ms overhead
const verifyCache = new Map<string, { user: AuthUser; expiresAt: number }>();

function cacheUser(token: string, user: AuthUser) {
  verifyCache.set(token, { user, expiresAt: Date.now() + 30_000 });
}

// ---------------------------------------------------------------------------
// Local Development Fallback Auth (ONLY active when AMPLIFY_BACKEND_URL is unset)
// ---------------------------------------------------------------------------
const LOCAL_USERS_FILE = path.join(process.cwd(), ".fleetbrain-local-users.json");
const LOCAL_SECRET =
  process.env.FLEETBRAIN_LOCAL_AUTH_SECRET || "fleetbrain-local-dev-secret-change-in-prod";

interface LocalUserRecord {
  id: string;
  email: string;
  name: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

function readLocalUsers(): LocalUserRecord[] {
  try {
    if (fs.existsSync(LOCAL_USERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_USERS_FILE, "utf-8"));
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // ignore
  }
  return [];
}

function writeLocalUsers(users: LocalUserRecord[]) {
  try {
    fs.writeFileSync(LOCAL_USERS_FILE, JSON.stringify(users, null, 2), "utf-8");
  } catch {
    // ignore read-only fs
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function signLocalToken(user: AuthUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    }),
    "utf-8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", LOCAL_SECRET).update(payload).digest("base64url");
  return `loc1.${payload}.${sig}`;
}

function verifyLocalToken(token: string): AuthUser | null {
  if (!token.startsWith("loc1.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, payload, sig] = parts;
  const expected = crypto.createHmac("sha256", LOCAL_SECRET).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as {
      sub: string;
      email: string;
      name: string;
      exp: number;
    };
    if (!data.sub || !data.email || Date.now() > data.exp) return null;
    return { id: data.sub, email: data.email, name: data.name || data.email.split("@")[0] };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public Auth Operations (AWS Amplify Gen 3 Better Auth + Local Dev Fallback)
// ---------------------------------------------------------------------------

export async function signUpEmail(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string; status: number }> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim() || email.split("@")[0];
  const password = input.password;

  if (!email.includes("@") || password.length < 8) {
    return {
      ok: false,
      error: "Please enter a valid email and a password of at least 8 characters.",
      status: 400,
    };
  }

  const amp = getAmplifyConfig();
  if (amp.enabled) {
    try {
      const resp = await fetch(`${amp.backendUrl}/auth/sign-up/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: amp.publishableKey,
          Origin: process.env.AMPLIFY_APP_URL || "https://fleetbrain.amplify.app",
        },
        body: JSON.stringify({ name, email, password }),
        cache: "no-store",
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const msg =
          data?.message || data?.error?.message || data?.error || "Could not create account.";
        return { ok: false, error: String(msg), status: resp.status };
      }

      const cookieHeader = extractSetCookies(resp);
      const rawToken = typeof data?.token === "string" ? data.token : undefined;
      const user: AuthUser = {
        id: String(data?.user?.id || email),
        email: String(data?.user?.email || email),
        name: String(data?.user?.name || name),
      };
      const packed = packAmplifyToken({ t: rawToken, c: cookieHeader || undefined });
      cacheUser(packed, user);
      return {
        ok: true,
        session: { user, token: packed, provider: "amplify_gen3_better_auth" },
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Auth service unreachable.",
        status: 502,
      };
    }
  }

  // Local dev fallback
  const users = readLocalUsers();
  if (users.some((u) => u.email === email)) {
    return { ok: false, error: "An account with this email already exists.", status: 409 };
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const record: LocalUserRecord = {
    id: `usr_${crypto.randomBytes(8).toString("hex")}`,
    email,
    name,
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  writeLocalUsers([...users, record]);
  const user: AuthUser = { id: record.id, email: record.email, name: record.name };
  const token = signLocalToken(user);
  cacheUser(token, user);
  return { ok: true, session: { user, token, provider: "local_dev_auth" } };
}

export async function signInEmail(input: {
  email: string;
  password: string;
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string; status: number }> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!email.includes("@") || !password) {
    return { ok: false, error: "Email and password are required.", status: 400 };
  }

  const amp = getAmplifyConfig();
  if (amp.enabled) {
    try {
      const resp = await fetch(`${amp.backendUrl}/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: amp.publishableKey,
          Origin: process.env.AMPLIFY_APP_URL || "https://fleetbrain.amplify.app",
        },
        body: JSON.stringify({ email, password }),
        cache: "no-store",
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const msg =
          data?.message || data?.error?.message || data?.error || "Invalid email or password.";
        return { ok: false, error: String(msg), status: resp.status === 401 ? 401 : resp.status };
      }

      const cookieHeader = extractSetCookies(resp);
      const rawToken = typeof data?.token === "string" ? data.token : undefined;
      const user: AuthUser = {
        id: String(data?.user?.id || email),
        email: String(data?.user?.email || email),
        name: String(data?.user?.name || email.split("@")[0]),
      };
      const packed = packAmplifyToken({ t: rawToken, c: cookieHeader || undefined });
      cacheUser(packed, user);
      return {
        ok: true,
        session: { user, token: packed, provider: "amplify_gen3_better_auth" },
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Auth service unreachable.",
        status: 502,
      };
    }
  }

  // Local dev fallback
  const users = readLocalUsers();
  const record = users.find((u) => u.email === email);
  if (!record) {
    return { ok: false, error: "Invalid email or password.", status: 401 };
  }
  const computed = hashPassword(password, record.salt);
  const a = Buffer.from(computed);
  const b = Buffer.from(record.passwordHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "Invalid email or password.", status: 401 };
  }
  const user: AuthUser = { id: record.id, email: record.email, name: record.name };
  const token = signLocalToken(user);
  cacheUser(token, user);
  return { ok: true, session: { user, token, provider: "local_dev_auth" } };
}

export function extractTokenFromRequest(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value?.trim();
  return cookieVal || null;
}

export async function getAuthenticatedUser(req: NextRequest): Promise<AuthUser | null> {
  const token = extractTokenFromRequest(req);
  if (!token) return null;

  const cached = verifyCache.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const amp = getAmplifyConfig();
  if (amp.enabled) {
    const unpacked = unpackAmplifyToken(token);
    if (!unpacked) return null;

    const headers: Record<string, string> = {
      apikey: amp.publishableKey,
      Origin: process.env.AMPLIFY_APP_URL || "https://fleetbrain.amplify.app",
    };
    if (unpacked.c) headers.Cookie = unpacked.c;
    if (unpacked.t) headers.Authorization = `Bearer ${unpacked.t}`;

    try {
      const resp = await fetch(`${amp.backendUrl}/auth/get-session`, {
        method: "GET",
        headers,
        cache: "no-store",
      });
      if (!resp.ok) return null;
      const data = await resp.json().catch(() => null);
      const u = data?.user || data?.session?.user;
      if (!u?.id || !u?.email) return null;
      const user: AuthUser = {
        id: String(u.id),
        email: String(u.email),
        name: String(u.name || String(u.email).split("@")[0]),
      };
      cacheUser(token, user);
      return user;
    } catch {
      return null;
    }
  }

  // Local dev fallback
  const localUser = verifyLocalToken(token);
  if (localUser) cacheUser(token, localUser);
  return localUser;
}

export async function signOutRequest(req: NextRequest): Promise<void> {
  const token = extractTokenFromRequest(req);
  if (!token) return;
  verifyCache.delete(token);

  const amp = getAmplifyConfig();
  if (amp.enabled) {
    const unpacked = unpackAmplifyToken(token);
    if (unpacked) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        apikey: amp.publishableKey,
        Origin: process.env.AMPLIFY_APP_URL || "https://fleetbrain.amplify.app",
      };
      if (unpacked.c) headers.Cookie = unpacked.c;
      if (unpacked.t) headers.Authorization = `Bearer ${unpacked.t}`;
      await fetch(`${amp.backendUrl}/auth/sign-out`, {
        method: "POST",
        headers,
        body: "{}",
        cache: "no-store",
      }).catch(() => {});
    }
  }
}

export function attachSessionCookie(res: NextResponse, token: string) {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 days
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function requireAuth(
  req: NextRequest
): Promise<{ user: AuthUser } | { response: NextResponse }> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return {
      response: NextResponse.json(
        { ok: false, error: "Authentication required. Please sign in to FleetBrain." },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export function getAuthProviderName(): string {
  return getAmplifyConfig().enabled ? "aws_amplify_gen3_better_auth" : "local_dev_auth";
}
