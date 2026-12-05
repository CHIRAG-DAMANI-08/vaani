"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import {
  ArrowsClockwise,
  DownloadSimple,
  MagnifyingGlass,
  CaretDown,
  CaretUp,
  ArrowSquareOut,
  CircleNotch,
} from "@phosphor-icons/react";
import { format } from "date-fns";
import { toast } from "sonner";
import type { AdminLiveMetrics } from "@/lib/admin-metrics";
import { BetaApplicantsModal, BetaApplicationItem } from "./BetaApplicantsModal";

interface AdminDashboardOverviewProps {
  initialApplications?: BetaApplicationItem[];
  initialMetrics: AdminLiveMetrics;
}

const LANGUAGE_LABELS: Record<string, string> = {
  hi: "Hindi",
  ta: "Tamil",
  te: "Telugu",
  kn: "Kannada",
  mr: "Marathi",
  bn: "Bengali",
  gu: "Gujarati",
  ml: "Malayalam",
};

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCompactCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString("en-IN");
}

function formatInterests(interests?: string[]): string {
  if (!interests || interests.length === 0) return "Not specified";
  return interests.map((code) => LANGUAGE_LABELS[code] || code).join(", ");
}

function getSafeChannelUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("@")) return `https://youtube.com/${trimmed}`;
  if (trimmed.includes("youtube.com") || trimmed.includes("youtu.be")) {
    return `https://${trimmed}`;
  }
  return `https://youtube.com/@${trimmed}`;
}

export function AdminDashboardOverview({
  initialApplications = [],
  initialMetrics,
}: AdminDashboardOverviewProps) {
  const [applications, setApplications] = useState<BetaApplicationItem[]>(initialApplications);
  const [metrics, setMetrics] = useState<AdminLiveMetrics>(initialMetrics);
  const [filter, setFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [search, setSearch] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingInitial, setIsLoadingInitial] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    setLoadError(null);

    try {
      const [appsRes, metricsRes] = await Promise.all([
        fetch("/api/admin/beta-applications?limit=100"),
        fetch("/api/admin/metrics"),
      ]);

      if (!appsRes.ok) throw new Error("Failed to load beta applications");
      const appsData = await appsRes.json();
      if (Array.isArray(appsData.applications)) {
        setApplications(appsData.applications);
      }

      if (metricsRes.ok) {
        const metricsData = await metricsRes.json();
        if (metricsData.metrics) {
          setMetrics(metricsData.metrics);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to refresh admin data";
      if (!silent) {
        setLoadError(msg);
        toast.error(msg);
      }
    } finally {
      if (!silent) setIsRefreshing(false);
      setIsLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        fetchAll(true);
      }
    }, 15_000);
    return () => clearInterval(interval);
  }, [fetchAll]);

  const counts = useMemo(() => {
    const pending = applications.filter(
      (a) => a.status === "pending" || a.status === "review"
    ).length;
    const approved = applications.filter((a) => a.status === "approved").length;
    const rejected = applications.filter((a) => a.status === "rejected").length;
    return {
      pending,
      approved,
      rejected,
      all: applications.length,
    };
  }, [applications]);

  const filteredApplications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((app) => {
      if (filter === "pending" && app.status !== "pending" && app.status !== "review") {
        return false;
      }
      if (filter === "approved" && app.status !== "approved") return false;
      if (filter === "rejected" && app.status !== "rejected") return false;
      if (!q) return true;
      return (
        app.email.toLowerCase().includes(q) ||
        (app.name && app.name.toLowerCase().includes(q)) ||
        (app.youtubeChannel && app.youtubeChannel.toLowerCase().includes(q)) ||
        (app.channelTitle && app.channelTitle.toLowerCase().includes(q))
      );
    });
  }, [applications, filter, search]);

  const handleApprove = async (id: string) => {
    try {
      setProcessingId(id);
      const res = await fetch(`/api/admin/beta-applications/${id}/approve`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to approve");
      }
      setApplications((prev) =>
        prev.map((app) => (app._id === id ? { ...app, status: "approved" as const } : app))
      );
      toast.success("Application approved and invitation email queued");
      fetchAll(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to approve application");
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (id: string) => {
    try {
      setProcessingId(id);
      const res = await fetch(`/api/admin/beta-applications/${id}/reject`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to update application");
      }
      setApplications((prev) =>
        prev.map((app) => (app._id === id ? { ...app, status: "rejected" as const } : app))
      );
      toast.success("Application updated");
      fetchAll(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update application");
    } finally {
      setProcessingId(null);
    }
  };

  const handleExport = async () => {
    try {
      const res = await fetch("/api/admin/beta-applications/export?status=all");
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vaani-beta-applications-${new Date().toISOString().split("T")[0]}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("CSV export downloaded");
    } catch {
      toast.error("Failed to export applications");
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const checkedTime = useMemo(() => {
    try {
      return format(new Date(metrics.checkedAt), "HH:mm:ss");
    } catch {
      return "just now";
    }
  }, [metrics.checkedAt]);

  const pendingTotal = Math.max(metrics.applications.pending, counts.pending);

  return (
    <div className="w-full max-w-6xl mx-auto space-y-6 p-4 sm:p-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2 border-b border-white/10">
        <div>
          <h1 className="text-2xl sm:text-3xl font-sans font-semibold text-white tracking-tight">
            Admin console
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            Live platform telemetry and beta access queue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium border ${
              metrics.databaseConnected
                ? "border-white/10 bg-white/[0.03] text-neutral-200"
                : "border-red-500/40 bg-red-500/10 text-red-300"
            }`}
          >
            {metrics.databaseConnected ? "Database connected" : "Database offline"}
          </span>

          <span className="text-xs text-neutral-500 tabular-nums px-1">
            Synced {checkedTime}
          </span>

          <button
            type="button"
            onClick={handleExport}
            className="h-9 px-3.5 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] active:scale-[0.98] text-xs font-medium text-neutral-200 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <DownloadSimple size={14} />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => fetchAll(false)}
            disabled={isRefreshing}
            className="h-9 px-3.5 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] active:scale-[0.98] text-xs font-medium text-neutral-200 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ArrowsClockwise size={14} className={isRefreshing ? "motion-safe:animate-spin text-brand-teal" : ""} />
            <span>{isRefreshing ? "Syncing" : "Refresh"}</span>
          </button>
        </div>
      </header>

      {/* Live Telemetry Strip (No hardcoded numbers, no icon tiles, tabular numerals) */}
      <section
        aria-label="Live platform telemetry"
        className="rounded-2xl border border-white/10 bg-white/[0.02] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-white/10"
      >
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-neutral-400">Live sessions</p>
          <p className="text-2xl font-semibold text-white tabular-nums mt-1.5">
            {metrics.liveSessions}
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            {metrics.liveSessions > 0
              ? `${metrics.liveLanguageChannels} active channels`
              : "No active broadcasts"}
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-neutral-400">Active streamers (7d)</p>
          <p className="text-2xl font-semibold text-white tabular-nums mt-1.5">
            {metrics.activeStreamers7d}
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            {metrics.enabledChannelsCount} enabled channels
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-neutral-400">Avg pipeline latency</p>
          <p className="text-2xl font-semibold text-white tabular-nums mt-1.5">
            {metrics.avgLatencyMs !== null
              ? `${(metrics.avgLatencyMs / 1000).toFixed(1)}s`
              : "—"}
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            {metrics.avgLatencyMs !== null ? "Live STT to TTS" : "No active stream"}
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-neutral-400">Sarvam spend (MTD)</p>
          <p className="text-2xl font-semibold text-white tabular-nums mt-1.5">
            {inrFormatter.format(metrics.sarvamSpendMtdINR)}
          </p>
          <p className="text-xs text-neutral-500 mt-1">Month to date</p>
        </div>

        <div className="p-4 sm:p-5 col-span-2 sm:col-span-1">
          <p className="text-xs font-medium text-neutral-400">Chunks processed</p>
          <p className="text-2xl font-semibold text-white tabular-nums mt-1.5">
            {formatCompactCount(metrics.chunksProcessedTotal)}
          </p>
          <p className="text-xs text-neutral-500 mt-1">All recorded sessions</p>
        </div>
      </section>

      {/* Beta Applications Queue */}
      <section aria-label="Beta applications" className="rounded-2xl border border-white/10 bg-white/[0.02] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-tight">
              Beta applications
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5 tabular-nums">
              {pendingTotal === 0
                ? "No applicants awaiting review."
                : `${pendingTotal} ${pendingTotal === 1 ? "applicant" : "applicants"} awaiting review.`}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            {/* Search */}
            <div className="relative">
              <MagnifyingGlass
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, channel"
                aria-label="Search beta applications"
                className="h-9 w-full sm:w-56 pl-8 pr-3 rounded-lg border border-white/10 bg-black/40 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/30 transition-colors"
              />
            </div>

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Application status filter">
              {(
                [
                  { id: "pending", label: "Awaiting", count: counts.pending },
                  { id: "approved", label: "Approved", count: counts.approved },
                  { id: "rejected", label: "Rejected", count: counts.rejected },
                  { id: "all", label: "All", count: counts.all },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`h-9 px-3 rounded-lg text-xs font-medium tabular-nums active:scale-[0.98] transition-colors cursor-pointer ${
                      active
                        ? "bg-white text-black"
                        : "border border-white/10 bg-white/[0.03] text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="h-9 px-3 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] active:scale-[0.98] text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer"
              >
                Full view
              </button>
            </div>
          </div>
        </div>

        {/* Queue Body: Loading / Error / Empty / Full */}
        {isLoadingInitial ? (
          <div className="divide-y divide-white/10">
            {[1, 2, 3].map((row) => (
              <div key={row} className="p-4 sm:p-5 flex items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="h-4 w-44 rounded bg-white/10 motion-safe:animate-pulse" />
                  <div className="h-3 w-56 rounded bg-white/[0.06] motion-safe:animate-pulse" />
                </div>
                <div className="h-8 w-28 rounded-lg bg-white/[0.06] motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-red-300">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchAll(false)}
              className="h-9 px-4 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : filteredApplications.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-neutral-300">
              No matching applications
            </p>
            <p className="text-xs text-neutral-500">
              {search
                ? "Try clearing the search query or switching status tabs."
                : "New creator applications will appear here as they arrive."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {filteredApplications.map((app) => {
              const isExpanded = !!expandedIds[app._id];
              const isProcessing = processingId === app._id;
              const isPending = app.status === "pending" || app.status === "review";
              const isApproved = app.status === "approved";
              const isRejected = app.status === "rejected";
              const channelUrl = getSafeChannelUrl(app.youtubeChannel);
              const appliedDate = app.createdAt
                ? format(new Date(app.createdAt), "d MMM yyyy")
                : "Unknown";

              return (
                <div key={app._id} className="bg-transparent">
                  <div className="p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-white truncate">
                          {app.name || app.email.split("@")[0]}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-medium border ${
                            isPending
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                              : isApproved
                              ? "border-brand-teal/30 bg-brand-teal/10 text-brand-teal"
                              : "border-red-500/30 bg-red-500/10 text-red-300"
                          }`}
                        >
                          {app.status === "review"
                            ? "In review"
                            : app.status.charAt(0).toUpperCase() + app.status.slice(1)}
                        </span>
                        <span className="text-xs text-neutral-500 tabular-nums">
                          {appliedDate}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-400">
                        <span className="font-mono text-neutral-300 select-all">
                          {app.email}
                        </span>
                        <span>Languages: {formatInterests(app.interests)}</span>
                        {app.channelTitle && <span>Channel: {app.channelTitle}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleExpand(app._id)}
                        aria-expanded={isExpanded}
                        className="h-9 px-3 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] active:scale-[0.98] text-xs font-medium text-neutral-300 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>Details</span>
                        {isExpanded ? <CaretUp size={13} /> : <CaretDown size={13} />}
                      </button>

                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReject(app._id)}
                            disabled={isProcessing}
                            className="h-9 px-3.5 rounded-lg border border-red-500/25 bg-red-500/10 hover:bg-red-500/20 active:scale-[0.98] text-xs font-medium text-red-300 transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {isProcessing && <CircleNotch size={12} className="motion-safe:animate-spin" />}
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApprove(app._id)}
                            disabled={isProcessing}
                            className="h-9 px-3.5 rounded-lg bg-brand-teal hover:bg-brand-teal/90 active:scale-[0.98] text-xs font-semibold text-black transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {isProcessing && <CircleNotch size={12} className="motion-safe:animate-spin" />}
                            <span>Approve</span>
                          </button>
                        </>
                      )}

                      {isApproved && (
                        <button
                          type="button"
                          onClick={() => handleReject(app._id)}
                          disabled={isProcessing}
                          className="h-9 px-3.5 rounded-lg border border-red-500/25 bg-red-500/10 hover:bg-red-500/20 active:scale-[0.98] text-xs font-medium text-red-300 transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {isProcessing && <CircleNotch size={12} className="motion-safe:animate-spin" />}
                          <span>Revoke</span>
                        </button>
                      )}

                      {isRejected && (
                        <button
                          type="button"
                          onClick={() => handleApprove(app._id)}
                          disabled={isProcessing}
                          className="h-9 px-3.5 rounded-lg bg-white hover:bg-neutral-200 active:scale-[0.98] text-xs font-semibold text-black transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {isProcessing && <CircleNotch size={12} className="motion-safe:animate-spin" />}
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-white/[0.06] bg-black/30 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                      <div>
                        <p className="text-neutral-500 font-medium">YouTube channel</p>
                        {channelUrl ? (
                          <a
                            href={channelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-neutral-200 hover:text-white underline underline-offset-2 font-mono"
                          >
                            <span className="truncate max-w-[200px]">{app.youtubeChannel}</span>
                            <ArrowSquareOut size={12} />
                          </a>
                        ) : (
                          <p className="mt-1 text-neutral-400">Not provided</p>
                        )}
                      </div>

                      <div>
                        <p className="text-neutral-500 font-medium">Subscribers</p>
                        <p className="mt-1 text-neutral-200 tabular-nums">
                          {app.subscriberCount || "Not provided"}
                        </p>
                      </div>

                      <div>
                        <p className="text-neutral-500 font-medium">OBS setup</p>
                        <p className="mt-1 text-neutral-200">
                          {app.obsSetup === "needs_guide"
                            ? "Needs setup guide"
                            : "Using OBS Studio"}
                        </p>
                      </div>

                      <div>
                        <p className="text-neutral-500 font-medium">Sarvam AI key</p>
                        <p className="mt-1 text-neutral-200">
                          {app.sarvamPreference === "bring_own"
                            ? "Bringing own key"
                            : "Needs beta key"}
                        </p>
                      </div>

                      <div className="sm:col-span-2 lg:col-span-4">
                        <p className="text-neutral-500 font-medium">Use case</p>
                        <p className="mt-1 text-neutral-200 leading-relaxed">
                          {app.reason || "No reason provided."}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <BetaApplicantsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        applications={applications}
        onApprove={handleApprove}
        onReject={handleReject}
        processingId={processingId}
      />
    </div>
  );
}
