"use client";

import { useState, useMemo } from "react";
import { ChartBar, CurrencyInr, Translate, Stack } from "@phosphor-icons/react";
import { GlassCard } from "@/app/components/GlassCard";
import { getLanguageName } from "@/lib/language-registry";
import { useDashboardLocale } from "@/lib/i18n";
import type { SessionRecord } from "./PastSessions";

type AnalyticsPanelProps = {
  totalDurationMs: number;
  totalCostINR: number;
  totalChunks: number;
  sessions: SessionRecord[];
};

export function AnalyticsPanel({
  totalDurationMs,
  totalCostINR,
  totalChunks,
  sessions,
}: AnalyticsPanelProps) {
  const { t } = useDashboardLocale();
  const [humanHourlyRateINR, setHumanHourlyRateINR] = useState(1500);

  const totalHours = totalDurationMs / 3_600_000;
  const languageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of sessions) {
      for (const lang of s.activeLanguages || []) {
        counts.set(lang, (counts.get(lang) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [sessions]);

  const timelineSessions = useMemo(() => sessions.slice(0, 8).reverse(), [sessions]);
  const maxDurationMs = useMemo(
    () => Math.max(60_000, ...timelineSessions.map((s) => s.durationMs || 0)),
    [timelineSessions]
  );

  // Real formula: (hours * active language avg or 1 * rate) - actual Sarvam spend
  const humanBaselineINR = totalHours * humanHourlyRateINR;
  const estimatedSavingsINR = Math.max(0, humanBaselineINR - totalCostINR);

  return (
    <section aria-label={t.analyticsTitle} className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-sans font-bold text-white tracking-tight">
            {t.analyticsTitle}
          </h2>
          <p className="text-xs font-sans text-neutral-400 mt-0.5">{t.analyticsSubtitle}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: Session Timeline Visualization */}
        <GlassCard className="p-6 lg:col-span-2 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-white">
                <ChartBar className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-sans font-bold text-white">{t.sessionTimeline}</h3>
            </div>
            <div className="flex items-center gap-4 text-xs font-sans tabular-nums text-neutral-400">
              <span className="inline-flex items-center gap-1">
                <Stack className="w-3.5 h-3.5" />
                {totalChunks.toLocaleString("en-IN")} {t.totalChunks.toLowerCase()}
              </span>
              <span className="inline-flex items-center gap-1">
                <Translate className="w-3.5 h-3.5" />
                {languageCounts.length} {t.languagesUsed.toLowerCase()}
              </span>
            </div>
          </div>

          {timelineSessions.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-500 border border-dashed border-white/10 rounded-xl">
              {t.noSessionsYet}
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className="flex items-end gap-2.5 h-32 pt-4 px-2 border-b border-white/10"
                role="img"
                aria-label="Recent session duration chart"
              >
                {timelineSessions.map((s) => {
                  const pct = Math.max(8, Math.round(((s.durationMs || 0) / maxDurationMs) * 100));
                  const mins = Math.max(1, Math.round((s.durationMs || 0) / 60_000));
                  const label = new Date(s.startedAt).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  });
                  return (
                    <div
                      key={s._id}
                      className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full group"
                    >
                      <span className="text-[10px] font-sans tabular-nums text-neutral-400 opacity-0 group-hover:opacity-100 transition-opacity">
                        {mins}m
                      </span>
                      <div
                        className="w-full max-w-[36px] rounded-t-lg bg-brand-teal/70 group-hover:bg-brand-teal transition-colors"
                        style={{ height: `${pct}%` }}
                        title={`${label}: ${mins} min · ₹${s.estimatedCostINR.toFixed(2)}`}
                      />
                      <span className="text-[10px] font-sans tabular-nums text-neutral-500 pb-1 truncate max-w-full">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {languageCounts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {languageCounts.map(([langId, count]) => (
                    <span
                      key={langId}
                      className="text-xs font-sans px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-neutral-300"
                    >
                      {getLanguageName(langId)} · {count}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </GlassCard>

        {/* Card 2: Cost-Savings Calculator */}
        <GlassCard className="p-6 flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-white">
              <CurrencyInr className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-sans font-bold text-white">{t.costSavingsTitle}</h3>
              <p className="text-[11px] font-sans text-neutral-400">{t.costSavingsSubtitle}</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="human-rate-slider" className="text-neutral-400 font-sans">
                {t.humanRateLabel}
              </label>
              <span className="font-sans font-medium tabular-nums text-white">₹{humanHourlyRateINR.toLocaleString("en-IN")}/hr</span>
            </div>
            <input
              id="human-rate-slider"
              type="range"
              min="500"
              max="5000"
              step="100"
              value={humanHourlyRateINR}
              onChange={(e) => setHumanHourlyRateINR(Number(e.target.value))}
              className="w-full h-1 bg-white/10 rounded-full appearance-none cursor-pointer accent-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas active:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:cursor-pointer"
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-white/10 text-xs">
            <div className="flex justify-between text-neutral-400">
              <span>{t.humanBaseline} ({totalHours.toFixed(1)}h)</span>
              <span className="font-mono text-neutral-200">₹{humanBaselineINR.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-neutral-400">
              <span>{t.sarvamSpend}</span>
              <span className="font-mono text-neutral-200">₹{totalCostINR.toFixed(2)}</span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-white/10">
              <span className="font-sans font-semibold text-white">{t.estimatedSavings}</span>
              <span className="text-2xl font-serif italic text-brand-teal">
                ₹{estimatedSavingsINR.toFixed(2)}
              </span>
            </div>
          </div>
        </GlassCard>
      </div>
    </section>
  );
}
