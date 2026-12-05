"use client";

import { useEffect, useState } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";
import { CircleNotch } from "@phosphor-icons/react";

const LOOP_KEY = "vaani_auth_redirect_guard";
const LOOP_WINDOW_MS = 10_000;
const MAX_AUTO_ATTEMPTS = 2;

function getSafeRedirectTarget(raw?: string | null): string {
  if (!raw) return "/dashboard";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  try {
    const parsed = new URL(raw);
    if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/dashboard";
    }
  } catch {
    // Fallback below
  }
  return "/dashboard";
}

/**
 * Waits for Clerk to sync the short-lived `__session` cookie (`getToken()`)
 * before navigating away from `/sign-in` or `/sign-up`, preventing an
 * immediate 307 bounce back from middleware and avoiding a blank `null` render.
 */
export function AlreadySignedInRedirect() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { signOut } = useClerk();
  const [stalled, setStalled] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const resolveTarget = () => {
    const raw =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("redirect_url")
        : null;
    return getSafeRedirectTarget(raw);
  };

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    let cancelled = false;
    const target = resolveTarget();

    async function syncAndRedirect() {
      try {
        const now = Date.now();
        let attempts = 0;
        try {
          const prev = JSON.parse(sessionStorage.getItem(LOOP_KEY) || "null");
          if (prev && typeof prev.ts === "number" && now - prev.ts < LOOP_WINDOW_MS) {
            attempts = Number(prev.attempts || 0);
          }
        } catch {
          // Ignore storage parse issues
        }

        if (attempts >= MAX_AUTO_ATTEMPTS) {
          if (!cancelled) setStalled(true);
          return;
        }

        try {
          sessionStorage.setItem(
            LOOP_KEY,
            JSON.stringify({ ts: now, attempts: attempts + 1 })
          );
        } catch {
          // Ignore storage issues
        }

        // Force Clerk to finish refreshing/minting `__session` before hitting protected SSR/middleware.
        await getToken({ skipCache: true });

        if (!cancelled) {
          window.location.replace(target);
        }
      } catch {
        if (!cancelled) setStalled(true);
      }
    }

    syncAndRedirect();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken]);

  const handleManualContinue = async () => {
    setStalled(false);
    const target = resolveTarget();
    try {
      sessionStorage.removeItem(LOOP_KEY);
    } catch {
      // Ignore
    }
    try {
      await getToken({ skipCache: true });
    } catch {
      // Continue anyway
    }
    window.location.replace(target);
  };

  const handleResetSession = async () => {
    setSigningOut(true);
    try {
      sessionStorage.removeItem(LOOP_KEY);
    } catch {
      // Ignore
    }
    await signOut({ redirectUrl: "/sign-in" });
  };

  return (
    <div className="flex flex-col items-center justify-center text-center space-y-4 py-8">
      {!stalled ? (
        <>
          <CircleNotch className="w-6 h-6 animate-spin text-black/60" />
          <p className="text-[14px] text-black/60 font-medium">
            Signing you in to your dashboard...
          </p>
        </>
      ) : (
        <>
          <div className="space-y-1.5">
            <h2
              className="text-[22px] font-medium tracking-tight text-black"
              style={{ fontFamily: "var(--font-playfair)" }}
            >
              Session sync needed
            </h2>
            <p className="text-[13px] text-black/50 max-w-xs">
              Your browser session is active, but the server could not verify your session cookie yet.
            </p>
          </div>
          <div className="flex flex-col w-full gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleManualContinue}
              className="w-full rounded-xl bg-[#f0f0f0] hover:bg-[#e4e4e4] active:scale-[0.98] text-black font-medium py-3 text-[14px] transition-all"
            >
              Continue to dashboard
            </button>
            <button
              type="button"
              disabled={signingOut}
              onClick={handleResetSession}
              className="w-full rounded-xl border border-black/10 bg-white hover:bg-black/[0.02] text-black/70 font-medium py-2.5 text-[13px] transition-all disabled:opacity-50"
            >
              {signingOut ? "Signing out..." : "Sign out and sign in again"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
