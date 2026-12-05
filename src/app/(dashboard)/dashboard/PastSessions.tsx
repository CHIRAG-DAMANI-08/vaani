"use client";

import { Clock, Calendar, ChatCircleDots, CaretDown, CaretUp } from "@phosphor-icons/react";
import { useState } from "react";
import { GlassCard } from "@/app/components/GlassCard";
import { useDashboardLocale } from "@/lib/i18n";

export type SessionRecord = {
  _id: string;
  startedAt: string;
  durationMs: number;
  estimatedCostINR: number;
  chunksProcessed: number;
  activeLanguages: string[];
  transcript?: string[];
};

export function PastSessions({ sessions }: { sessions: SessionRecord[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { t } = useDashboardLocale();

  if (!sessions || sessions.length === 0) {
    return (
      <div className="mt-8 space-y-3">
        <h2 className="text-xs font-sans font-semibold text-neutral-400">
          {t.pastSessions}
        </h2>
        <GlassCard className="p-8 text-center text-neutral-400 text-xs font-sans">
          {t.noPastSessions}
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-3">
      <h2 className="text-xs font-sans font-semibold text-neutral-400">
        {t.pastSessions}
      </h2>

      <div className="space-y-3">
        {sessions.map((s, idx) => {
          const durationMins = Math.round(s.durationMs / 60000);
          const isExpanded = expandedId === s._id;

          return (
            <GlassCard key={s._id} delay={idx * 0.05} className="p-0 overflow-hidden">
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => setExpandedId(isExpanded ? null : s._id)}
                className="w-full p-5 flex items-center justify-between cursor-pointer hover:bg-white/[0.03] transition-colors text-left"
              >
                <div className="flex items-center gap-6">
                  <div className="flex items-center gap-2 text-white font-sans text-sm font-medium">
                    <Calendar className="w-4 h-4 text-neutral-400" />
                    <span>
                      {new Date(s.startedAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  <div className="hidden md:flex items-center gap-6 text-neutral-400 text-xs">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-neutral-400" />
                      {durationMins} min
                    </div>
                    <div className="flex items-center gap-1.5 font-serif italic text-sm text-white">
                      ₹{s.estimatedCostINR.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="flex -space-x-1.5">
                    {s.activeLanguages.map((lang) => (
                      <div
                        key={lang}
                        className="w-7 h-7 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-[10px] font-bold text-white uppercase"
                      >
                        {lang.slice(0, 2)}
                      </div>
                    ))}
                  </div>
                  {isExpanded ? (
                    <CaretUp className="w-4 h-4 text-neutral-400" />
                  ) : (
                    <CaretDown className="w-4 h-4 text-neutral-400" />
                  )}
                </div>
              </button>

              {isExpanded && (
                <div className="border-t border-white/10 bg-black/40 p-5 max-h-[280px] overflow-y-auto font-sans text-xs leading-relaxed text-neutral-300 space-y-2">
                  <div className="flex items-center gap-2 mb-3 text-neutral-400">
                    <ChatCircleDots className="w-4 h-4" />
                    <span className="text-[11px] font-semibold">{t.finalTranscript}</span>
                  </div>
                  {s.transcript && s.transcript.length > 0 ? (
                    <div className="space-y-1 font-mono text-xs text-neutral-300">
                      {s.transcript.map((line, i) => (
                        <p key={i}>&ldquo;{line}&rdquo;</p>
                      ))}
                    </div>
                  ) : (
                    <p className="italic text-neutral-500">
                      {t.noSpeechDetected}
                    </p>
                  )}
                </div>
              )}
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
}
