"use client";

import { useState, useEffect } from "react";
import { Clock, CurrencyInr, Stack, Globe, Lightning, Warning } from "@phosphor-icons/react";
import { GlassCard } from "@/app/components/GlassCard";
import { getLatencyConfig, type LatencyMode } from "@/lib/latency-mode";
import { useDashboardLocale } from "@/lib/i18n";

export function SessionStats() {
  const { t } = useDashboardLocale();
  const [duration, setDuration] = useState("—");
  const [cost, setCost] = useState("—");
  const [chunks, setChunks] = useState("—");
  const [languages, setLanguages] = useState("—");
  const [latency, setLatency] = useState("—");
  const [latencyMode, setLatencyMode] = useState<LatencyMode>("balanced");
  const [droppedChunks, setDroppedChunks] = useState(0);
  const [isStreaming, setIsStreaming] = useState(false);

  useEffect(() => {
    let unsubStream: (() => void) | undefined;
    let unsubSnapshot: (() => void) | undefined;

    import("@/lib/obs-relay-client").then((mod) => {
      setLatencyMode(mod.obsRelayManager.latencyMode);

      unsubStream = mod.obsRelayManager.subscribeStreaming((streaming) => {
        setIsStreaming(streaming);
        if (!streaming) {
          setDroppedChunks(0);
        }
      });

      unsubSnapshot = mod.obsRelayManager.subscribeSnapshot((snapshot) => {
        if (snapshot.stats) {
          setCost(`₹${snapshot.stats.estimatedCostINR.toFixed(2)}`);
          setChunks(String(snapshot.stats.chunksProcessed));
          setLanguages(String(snapshot.stats.activeLanguages));
          setDroppedChunks(snapshot.stats.droppedChunks ?? 0);
          if (snapshot.stats.latencyMode) {
            setLatencyMode(snapshot.stats.latencyMode);
          }

          if (snapshot.stats.avgLatencyMs > 0) {
            setLatency(`${(snapshot.stats.avgLatencyMs / 1000).toFixed(1)}s`);
          } else {
            setLatency("—");
          }

          if (snapshot.active) {
            setDuration(snapshot.stats.durationFormatted);
          }
        }
      });
    });

    return () => {
      unsubStream?.();
      unsubSnapshot?.();
    };
  }, []);

  const modeCfg = getLatencyConfig(latencyMode);

  const stats = [
    { label: t.duration, value: isStreaming ? duration : "—", icon: Clock },
    { label: t.apiCost, value: isStreaming ? cost : "—", icon: CurrencyInr },
    {
      label: t.chunks,
      value: isStreaming ? chunks : "—",
      icon: Stack,
      badge:
        isStreaming && droppedChunks > 0 ? `${droppedChunks} ${t.droppedLabel}` : undefined,
    },
    { label: t.languages, value: isStreaming ? languages : "—", icon: Globe },
    {
      label: t.latency,
      value: isStreaming ? latency : "—",
      icon: Lightning,
      sub: `${modeCfg.label} (${(modeCfg.chunkDurationMs / 1000).toFixed(1)}s)`,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 h-full">
      {stats.map((s, idx) => (
        <GlassCard
          key={s.label}
          delay={idx * 0.05}
          className="p-5 flex flex-col justify-between relative overflow-hidden min-h-[140px]"
        >
          <s.icon className="absolute -right-3 -top-3 w-20 h-20 text-white/[0.04] pointer-events-none" />

          <div className="flex items-start justify-between mb-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-white">
              <s.icon className="w-4 h-4" />
            </div>
            {s.badge && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                <Warning className="w-3 h-3" />
                {s.badge}
              </span>
            )}
          </div>

          <div>
            <p className="text-[11px] font-sans font-semibold text-neutral-400 mb-1">
              {s.label}
            </p>
            <p
              className={`text-2xl font-serif italic text-white ${
                isStreaming && s.value !== "—" ? "" : "text-neutral-500"
              }`}
            >
              {s.value}
            </p>
            {s.sub && (
              <p className="text-[11px] font-mono text-neutral-400 mt-0.5">{s.sub}</p>
            )}
          </div>
        </GlassCard>
      ))}
    </div>
  );
}
