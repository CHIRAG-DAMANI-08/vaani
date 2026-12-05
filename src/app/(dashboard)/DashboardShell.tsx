"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { AudioMeter } from "./dashboard/AudioMeter";
import { PreflightModal } from "@/app/components/PreflightModal";
import { OnboardingWizard } from "@/app/components/OnboardingWizard";
import { PageTransition } from "@/app/components/PageTransition";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton, useUser } from "@clerk/nextjs";
import { motion, useReducedMotion } from "framer-motion";
import {
  SquaresFour,
  Broadcast,
  Gear,
  Shield,
  List,
  X,
  Lightning,
  Sun,
  Moon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { LOCALE_OPTIONS, useDashboardLocale } from "@/lib/i18n";
import type { RelayConnectionState } from "@/lib/obs-relay-client";

const navItems = [
  { key: "navDashboard" as const, href: "/dashboard", icon: SquaresFour },
  { key: "navChannels" as const, href: "/channels", icon: Broadcast },
];

function StreamStatusPill({
  status,
  labels,
}: {
  status: "ready" | "live" | "error";
  labels: { ready: string; live: string; error: string };
}) {
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium liquid-glass border border-white/10 text-white/80 shadow-sm">
        <span className="relative flex h-2 w-2">
          <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-teal" />
        </span>
        {labels.ready}
      </span>
    );
  }
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium liquid-glass border border-brand-teal/40 text-brand-teal shadow-teal-glow">
        <span className="relative flex h-2 w-2">
          <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-teal opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-teal" />
        </span>
        {labels.live}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium liquid-glass border border-red-500/30 text-red-400">
      <span className="h-2 w-2 rounded-full bg-red-500" />
      {labels.error}
    </span>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useUser();
  const shouldReduceMotion = useReducedMotion();
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const { locale, setLocale, t } = useDashboardLocale();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [relayState, setRelayState] = useState<RelayConnectionState>("disconnected");
  const [estimatedCost, setEstimatedCost] = useState(0);
  const streamStatus = isStreaming ? "live" : "ready";

  const [showPreflight, setShowPreflight] = useState(false);

  useEffect(() => {
    const unsubFns: Array<() => void> = [];

    import("@/lib/obs-relay-client").then((mod) => {
      mod.obsRelayManager.initRelay();

      unsubFns.push(
        mod.obsRelayManager.subscribeRelayState((state) => {
          setRelayState(state);
        })
      );

      unsubFns.push(
        mod.obsRelayManager.subscribeStreaming((streaming) => {
          setIsStreaming(streaming);
        })
      );

      unsubFns.push(
        mod.obsRelayManager.subscribeSnapshot((snapshot) => {
          setEstimatedCost(snapshot.stats?.estimatedCostINR ?? 0);
        })
      );

      unsubFns.push(
        mod.obsRelayManager.subscribeErrors((error) => {
          toast.error(error, {
            description: "Check your settings and try again.",
            duration: 5000,
          });
        })
      );
    });

    return () => {
      unsubFns.forEach((fn) => fn());
    };
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const pillTransition = shouldReduceMotion
    ? { duration: 0 }
    : { type: "spring", stiffness: 380, damping: 34 };

  return (
    <div className="vaani-dashboard-shell relative h-screen w-screen overflow-hidden bg-black text-white font-sans selection:bg-white selection:text-black">
      <OnboardingWizard />
      {showPreflight && (
        <PreflightModal
          onClose={() => setShowPreflight(false)}
          onStart={() => {
            setShowPreflight(false);
          }}
        />
      )}

      {/* Main Layout Grid */}
      <div className="relative z-10 w-full h-full flex">
        {/* Desktop Left Fixed Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 bg-surface-sidebar border-r border-white/10 h-full shrink-0 relative overflow-hidden">
          <div className="flex flex-col h-full p-5">
            {/* Record Icon Logo + vaani wordmark */}
            <div className="h-16 flex items-center px-2">
              <Link
                href="/"
                className="flex items-center gap-3 group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas active:opacity-80"
              >
                <span className="w-7 h-7 rounded-full border-2 border-white flex items-center justify-center transition-transform motion-reduce:transition-none group-hover:scale-105 shrink-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-record-glow" />
                </span>
                <span className="font-sans font-bold text-2xl tracking-tight text-white">
                  vaani
                </span>
              </Link>
            </div>

            {/* Navigation Menu */}
            <nav className="flex-1 space-y-6 mt-6">
              <div>
                <p className="px-3 text-xs font-sans font-medium text-neutral-500 mb-3">
                  {t.menu}
                </p>
                <div className="space-y-1.5">
                  {navItems.map((item) => {
                    const isActive = pathname?.startsWith(item.href) ?? false;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] ${
                          isActive
                            ? "text-white"
                            : "text-neutral-400 hover:text-white hover:bg-white/[0.04]"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sidebar-active-pill"
                            transition={pillTransition}
                            className="absolute inset-0 rounded-2xl bg-white/[0.07] border border-white/15 shadow-nav-pill backdrop-blur-sm z-0"
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-3">
                          <item.icon
                            className={`w-4 h-4 transition-colors duration-300 ${
                              isActive ? "text-white" : "text-neutral-400"
                            }`}
                            strokeWidth={1.6}
                          />
                          {t[item.key]}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-1.5">
                <p className="px-3 text-xs font-sans font-medium text-neutral-500 mb-3">
                  {t.personal}
                </p>
                {(() => {
                  const isSettingsActive =
                    pathname?.startsWith("/settings") ?? false;
                  return (
                    <Link
                      href="/settings"
                      className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] ${
                        isSettingsActive
                          ? "text-white"
                          : "text-neutral-400 hover:text-white hover:bg-white/[0.04]"
                      }`}
                    >
                      {isSettingsActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={pillTransition}
                          className="absolute inset-0 rounded-2xl bg-white/[0.07] border border-white/15 shadow-nav-pill backdrop-blur-sm z-0"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-3">
                        <Gear
                          className={`w-4 h-4 transition-colors duration-300 ${
                            isSettingsActive ? "text-white" : "text-neutral-400"
                          }`}
                          strokeWidth={1.6}
                        />
                        {t.navSettings}
                      </span>
                    </Link>
                  );
                })()}

                {(() => {
                  const userEmail = user?.primaryEmailAddress?.emailAddress?.toLowerCase();
                  const isUserAdmin =
                    userEmail === "damanichiru38@gmail.com" ||
                    (user?.emailAddresses || []).some(
                      (e) => e.emailAddress.toLowerCase() === "damanichiru38@gmail.com"
                    );

                  if (!isUserAdmin) return null;

                  const isAdminActive = pathname?.startsWith("/admin") ?? false;
                  return (
                    <Link
                      href="/admin/beta"
                      className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] ${
                        isAdminActive
                          ? "text-white"
                          : "text-neutral-400 hover:text-white hover:bg-white/[0.04]"
                      }`}
                    >
                      {isAdminActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={pillTransition}
                          className="absolute inset-0 rounded-2xl bg-white/[0.07] border border-white/15 shadow-nav-pill backdrop-blur-sm z-0"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-3">
                        <Shield
                          className={`w-4 h-4 transition-colors duration-300 ${
                            isAdminActive ? "text-brand-teal" : "text-neutral-400"
                          }`}
                          strokeWidth={1.6}
                        />
                        {t.navAdmin}
                      </span>
                    </Link>
                  );
                })()}
              </div>
            </nav>

            {/* Bottom Usage & Action Box */}
            <div className="mt-auto pt-4">
              <div className="liquid-glass rounded-2xl p-4 border border-white/10 space-y-3">
                <p className="text-xs font-sans font-medium text-neutral-400">
                  {t.sarvamUsage}
                </p>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-serif italic text-white">
                    ₹{estimatedCost.toFixed(2)}
                  </span>
                </div>

                <div className="pt-2 border-t border-white/10 space-y-3">
                  <AudioMeter />

                  {isStreaming ? (
                    <div className="py-2 px-3 bg-red-950/40 border border-red-500/30 rounded-xl text-center">
                      <span className="text-red-400 text-xs font-medium flex items-center justify-center gap-2">
                        <span className="relative flex h-2 w-2">
                          <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
                        </span>
                        {t.liveViaObs}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowPreflight(true)}
                      className="w-full py-2.5 px-4 bg-white text-black hover:bg-neutral-200 rounded-full text-xs font-semibold tracking-wide transition-colors cursor-pointer shadow-sm flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Lightning className="w-3.5 h-3.5 fill-current" weight="fill" />
                      {t.checkReadiness}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Area */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-black">
          {/* Top Bar Header */}
          <header className="h-16 lg:h-20 flex items-center justify-between px-6 lg:px-10 shrink-0 border-b border-white/10 bg-black/80 backdrop-blur-md z-20">
            {/* Mobile Hamburger & Logo */}
            <div className="flex items-center gap-3 lg:hidden">
              <button
                type="button"
                aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileOpen}
                className="p-2 rounded-xl liquid-glass border border-white/10 text-neutral-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.96] disabled:opacity-50"
                onClick={() => setMobileOpen(!mobileOpen)}
              >
                {mobileOpen ? (
                  <X className="w-5 h-5" />
                ) : (
                  <List className="w-5 h-5" />
                )}
              </button>
              <Link
                href="/"
                className="flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:opacity-80"
              >
                <span className="w-6 h-6 rounded-full border-2 border-white flex items-center justify-center shrink-0">
                  <span className="w-2 h-2 rounded-full bg-red-500 shadow-record-glow-sm" />
                </span>
                <span className="font-sans font-bold text-xl text-white">
                  vaani
                </span>
              </Link>
            </div>

            {/* Left side stream status pill */}
            <div className="hidden lg:flex items-center gap-3">
              <StreamStatusPill
                status={streamStatus}
                labels={{ ready: t.statusReady, live: t.statusLive, error: t.statusError }}
              />
              {relayState === "reconnecting" && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium liquid-glass border border-amber-500/30 text-amber-300">
                  {t.reconnectingRelay}
                </span>
              )}
            </div>

            {/* Right side controls + user avatar pill */}
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="lg:hidden">
                <StreamStatusPill
                  status={streamStatus}
                  labels={{ ready: t.statusReady, live: t.statusLive, error: t.statusError }}
                />
              </div>

              {/* Dashboard Language Switcher */}
              <div
                className="hidden sm:flex items-center liquid-glass rounded-full border border-white/10 p-0.5"
                role="group"
                aria-label="Dashboard language"
              >
                {LOCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLocale(opt.id)}
                    aria-pressed={locale === opt.id}
                    title={opt.label}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.96] disabled:opacity-50 ${
                      locale === opt.id
                        ? "bg-white text-black font-semibold"
                        : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={() => setTheme(mounted && resolvedTheme === "light" ? "dark" : "light")}
                aria-label={
                  mounted && resolvedTheme === "light"
                    ? "Switch to dark theme"
                    : "Switch to light theme"
                }
                className="p-2 rounded-full liquid-glass border border-white/10 text-neutral-300 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.96] disabled:opacity-50"
              >
                {mounted && resolvedTheme === "light" ? (
                  <Moon className="w-4 h-4" />
                ) : (
                  <Sun className="w-4 h-4" />
                )}
              </button>

              <div className="flex items-center gap-3 liquid-glass px-3.5 py-1.5 rounded-full border border-white/10">
                <span className="hidden sm:inline text-xs font-semibold text-neutral-200">
                  {user?.firstName || "Chirag"}
                </span>
                <UserButton
                  appearance={{
                    elements: {
                      avatarBox:
                        "w-7 h-7 rounded-full border border-white/20",
                    },
                  }}
                />
              </div>
            </div>
          </header>

          {/* Page Content Scrollable Area */}
          <main className="flex-1 overflow-y-auto px-4 md:px-8 lg:px-10 py-6 lg:py-8 minimal-scrollbar">
            <PageTransition>{children}</PageTransition>
          </main>
        </div>
      </div>

      {/* Mobile Menu Overlay */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/80 backdrop-blur-sm"
          onClick={() => setMobileOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="absolute top-20 left-4 right-4 liquid-glass bg-black/95 rounded-2xl border border-white/10 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <nav className="space-y-2">
              {navItems.map((item) => {
                const isActive = pathname?.startsWith(item.href) ?? false;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] ${
                      isActive
                        ? "liquid-glass text-white border border-white/20"
                        : "text-neutral-400 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <item.icon className="w-5 h-5" />
                    {t[item.key]}
                  </Link>
                );
              })}
              <div className="pt-2 border-t border-white/10 space-y-2">
                <Link
                  href="/settings"
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] ${
                    pathname?.startsWith("/settings") ?? false
                      ? "liquid-glass text-white border border-white/20"
                      : "text-neutral-400 hover:text-white hover:bg-white/5"
                  }`}
                >
                  <Gear className="w-5 h-5" />
                  {t.navSettings}
                </Link>

                {(() => {
                  const userEmail = user?.primaryEmailAddress?.emailAddress?.toLowerCase();
                  const isUserAdmin =
                    userEmail === "damanichiru38@gmail.com" ||
                    (user?.emailAddresses || []).some(
                      (e) => e.emailAddress.toLowerCase() === "damanichiru38@gmail.com"
                    );

                  if (!isUserAdmin) return null;

                  const isAdminActive = pathname?.startsWith("/admin") ?? false;
                  return (
                    <Link
                      href="/admin/beta"
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] ${
                        isAdminActive
                          ? "liquid-glass text-white border border-white/20"
                          : "text-neutral-400 hover:text-white hover:bg-white/5"
                      }`}
                    >
                      <Shield className="w-5 h-5 text-brand-teal" />
                      {t.navAdmin}
                    </Link>
                  );
                })()}
              </div>
            </nav>

            {/* Mobile Locale Switcher (<640px) */}
            <div className="sm:hidden pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-neutral-400">Language</span>
              <div
                className="flex items-center liquid-glass rounded-full border border-white/10 p-0.5"
                role="group"
                aria-label="Mobile dashboard language"
              >
                {LOCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLocale(opt.id)}
                    aria-pressed={locale === opt.id}
                    title={opt.label}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.96] ${
                      locale === opt.id
                        ? "bg-white text-black font-semibold"
                        : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <div className="lg:hidden fixed bottom-4 inset-x-4 h-16 liquid-glass rounded-full border border-white/10 z-40 flex items-center justify-around px-3 bg-black/80 backdrop-blur-xl">
        <Link
          href="/dashboard"
          aria-label={t.navDashboard}
          className={`p-2.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.95] ${
            pathname === "/dashboard"
              ? "bg-white text-black"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          <SquaresFour className="w-5 h-5" />
        </Link>
        <Link
          href="/channels"
          aria-label={t.navChannels}
          className={`p-2.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.95] ${
            pathname === "/channels"
              ? "bg-white text-black"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          <Broadcast className="w-5 h-5" />
        </Link>
        <button
          type="button"
          aria-label={t.checkReadiness}
          onClick={() => setShowPreflight(true)}
          className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center shadow-lg hover:scale-105 transition-transform motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.95] disabled:opacity-50"
        >
          <Lightning className="w-5 h-5" weight="fill" />
        </button>
        <Link
          href="/settings"
          aria-label={t.navSettings}
          className={`p-2.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.95] ${
            pathname === "/settings"
              ? "bg-white text-black"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          <Gear className="w-5 h-5" />
        </Link>
      </div>
    </div>
  );
}
