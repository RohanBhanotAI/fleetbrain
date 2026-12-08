"use client";

import React, { useEffect, useState } from "react";
import { Lock, LogOut, ShieldCheck } from "lucide-react";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<"loading" | "unauthenticated" | "authenticated">("loading");
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [provider, setProvider] = useState<string>("");

  const [mode, setMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        const data = await res.json();
        if (!active) return;
        setProvider(data.provider || "");
        if (data.authenticated && data.user) {
          setUser(data.user);
          setStatus("authenticated");
        } else {
          setStatus("unauthenticated");
        }
      } catch {
        if (active) setStatus("unauthenticated");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === "sign_up" ? "/api/auth/sign-up" : "/api/auth/sign-in";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "sign_up" ? { name, email, password } : { email, password }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Authentication failed.");
        return;
      }
      setUser(data.user);
      setStatus("authenticated");
    } catch {
      setError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/sign-out", { method: "POST" }).catch(() => {});
    setUser(null);
    setStatus("unauthenticated");
    setPassword("");
  };

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <img src="/icon-512.png" alt="FleetBrain" className="h-8 w-8 rounded-lg" />
          <span className="text-sm font-medium text-slate-700">Verifying FleetBrain session…</span>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-slate-200/90 bg-white p-7 shadow-xl shadow-slate-900/5">
          <div className="flex items-center gap-3.5">
            <img
              src="/icon-512.png"
              alt="FleetBrain"
              className="h-12 w-12 rounded-2xl shadow-sm"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">FleetBrain</h1>
              <p className="text-xs text-slate-500">
                Protected Live-Layer Route & Visit Engine
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode("sign_in");
                setError(null);
              }}
              className={`rounded-lg py-2 transition ${
                mode === "sign_in"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("sign_up");
                setError(null);
              }}
              className={`rounded-lg py-2 transition ${
                mode === "sign_up"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === "sign_up" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Rohan Bhanot"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0A7B73] focus:bg-white focus:ring-2 focus:ring-[#0A7B73]/15"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0A7B73] focus:bg-white focus:ring-2 focus:ring-[#0A7B73]/15"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete={mode === "sign_up" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0A7B73] focus:bg-white focus:ring-2 focus:ring-[#0A7B73]/15"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0A7B73] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#086760] disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {submitting
                ? "Please wait…"
                : mode === "sign_up"
                ? "Create Protected Account"
                : "Sign In to FleetBrain"}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0A7B73]" />
              {provider === "aws_amplify_gen3_better_auth"
                ? "AWS Amplify Gen 3 · Better Auth"
                : "FleetBrain Encrypted Session Auth"}
            </span>
            <span>All APIs locked</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen">
      {/* Compact floating authenticated user badge + Sign Out */}
      <div className="fixed right-3 top-3 z-[60] flex items-center gap-2 rounded-full border border-slate-200/90 bg-white/95 px-3 py-1.5 text-xs shadow-md backdrop-blur">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <span className="max-w-[160px] truncate font-medium text-slate-700">
          {user?.email}
        </span>
        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-3 w-3" />
          Sign out
        </button>
      </div>
      {children}
    </div>
  );
}
