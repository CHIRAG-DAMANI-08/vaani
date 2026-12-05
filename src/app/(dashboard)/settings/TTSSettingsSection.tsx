"use client";

import { useState, useEffect } from "react";
import { Microphone, Gauge } from "@phosphor-icons/react";
import { GlassCard } from "@/app/components/GlassCard";
import {
  DEFAULT_SPEAKER,
  SPEAKER_OPTIONS,
  clampPace,
  normalizeSpeaker,
} from "@/lib/tts-config";
import {
  DEFAULT_LATENCY_MODE,
  LATENCY_MODE_LIST,
  isValidLatencyMode,
  type LatencyMode,
} from "@/lib/latency-mode";

const SOURCE_LANGUAGES = [
  { value: "auto", label: "Auto-detect" },
  { value: "en-IN", label: "English" },
  { value: "hi-IN", label: "Hindi" },
  { value: "ta-IN", label: "Tamil" },
  { value: "te-IN", label: "Telugu" },
  { value: "bn-IN", label: "Bengali" },
  { value: "kn-IN", label: "Kannada" },
  { value: "ml-IN", label: "Malayalam" },
  { value: "gu-IN", label: "Gujarati" },
  { value: "pa-IN", label: "Punjabi" },
];

function formatPaceLabel(pace: number) {
  if (pace < 0.9) return `${pace.toFixed(1)}× Slower`;
  if (pace > 1.1) return `${pace.toFixed(1)}× Faster`;
  return `${pace.toFixed(1)}× Normal`;
}

export function TTSSettingsSection() {
  const [speaker, setSpeaker] = useState<string>(DEFAULT_SPEAKER);
  const [pace, setPace] = useState(1.0);
  const [sourceLang, setSourceLang] = useState("auto");
  const [latencyMode, setLatencyMode] = useState<LatencyMode>(DEFAULT_LATENCY_MODE);

  useEffect(() => {
    const savedSpeaker = localStorage.getItem("vaani_tts_speaker");
    const savedPace = localStorage.getItem("vaani_tts_pace");
    const savedSourceLang = localStorage.getItem("vaani_source_lang");
    const savedLatencyMode = localStorage.getItem("vaani_latency_mode");

    const validSpeaker = normalizeSpeaker(savedSpeaker);
    if (validSpeaker) {
      setSpeaker(validSpeaker);
    } else if (savedSpeaker) {
      // Migrate retired bulbul:v1/v2 speaker from localStorage
      localStorage.setItem("vaani_tts_speaker", DEFAULT_SPEAKER);
      setSpeaker(DEFAULT_SPEAKER);
    }

    if (savedPace) {
      const parsed = parseFloat(savedPace);
      if (Number.isFinite(parsed)) setPace(clampPace(parsed));
    }
    if (savedSourceLang) setSourceLang(savedSourceLang);
    if (savedLatencyMode && isValidLatencyMode(savedLatencyMode)) {
      setLatencyMode(savedLatencyMode);
    }
  }, []);

  const saveAndSync = (newSpeaker: string, newPace: number, newSourceLang: string) => {
    localStorage.setItem("vaani_tts_speaker", newSpeaker);
    localStorage.setItem("vaani_tts_pace", String(newPace));
    localStorage.setItem("vaani_source_lang", newSourceLang);
    import("@/lib/obs-relay-client")
      .then((mod) => {
        mod.obsRelayManager.setTTSSettings({
          speaker: newSpeaker,
          pace: newPace,
          sourceLang: newSourceLang,
        });
      })
      .catch(() => {
        // Non-critical
      });
  };

  const handleSpeakerChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    setSpeaker(v);
    saveAndSync(v, pace, sourceLang);
  };

  const handlePaceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value);
    setPace(v);
    saveAndSync(speaker, v, sourceLang);
  };

  const handleSourceLangChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    setSourceLang(v);
    saveAndSync(speaker, pace, v);
  };

  const handleLatencyModeChange = (mode: LatencyMode) => {
    setLatencyMode(mode);
    localStorage.setItem("vaani_latency_mode", mode);
    import("@/lib/obs-relay-client")
      .then((mod) => {
        mod.obsRelayManager.setLatencyMode(mode);
      })
      .catch(() => {
        // Non-critical
      });
  };

  const selectClass =
    "w-full text-xs font-sans bg-white/[0.02] border border-white/10 rounded-xl px-3.5 py-2.5 text-white outline-none focus:border-white/30 focus-visible:ring-2 focus-visible:ring-accent-saffron active:border-white/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer";

  return (
    <GlassCard className="flex flex-col h-full">
      {/* Header */}
      <div className="p-6 pb-4 border-b border-white/10">
        <div className="flex items-center gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-white shrink-0">
            <Microphone className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-sans font-bold text-white tracking-tight">
              Voice, Language &amp; Latency
            </h2>
            <p className="text-xs font-sans text-neutral-400 mt-0.5">
              Global bulbul:v3 defaults and live chunking tradeoff. Override per language in Channels.
            </p>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-4">
        {/* Global TTS Voice Row */}
        <div className="space-y-1.5">
          <label
            htmlFor="global-tts-speaker"
            className="text-xs font-sans font-semibold text-neutral-400 block"
          >
            Default TTS voice
          </label>
          <select
            id="global-tts-speaker"
            value={speaker}
            onChange={handleSpeakerChange}
            className={selectClass}
          >
            {SPEAKER_OPTIONS.map((s) => (
              <option key={s.id} value={s.id} className="bg-neutral-900 text-white">
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Global Pace / Speed Slider */}
        <div className="h-px bg-white/10" />
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="global-tts-pace"
              className="text-xs font-sans font-semibold text-neutral-400"
            >
              Default speech pace
            </label>
            <span className="text-xs font-sans font-medium text-white tabular-nums">
              {formatPaceLabel(pace)}
            </span>
          </div>
          <input
            id="global-tts-pace"
            type="range"
            min="0.5"
            max="2.0"
            step="0.1"
            value={pace}
            onChange={handlePaceChange}
            className="w-full h-1 bg-white/10 rounded-full appearance-none cursor-pointer accent-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-white/20 [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer"
          />
          <p className="text-[11px] font-sans text-neutral-500">
            Used for any channel set to &ldquo;Use global default&rdquo;.
          </p>
        </div>

        <div className="h-px bg-white/10" />

        {/* Source Language Row */}
        <div className="space-y-1.5">
          <label
            htmlFor="global-source-lang"
            className="text-xs font-sans font-semibold text-neutral-400 block"
          >
            Source language lock
          </label>
          <select
            id="global-source-lang"
            value={sourceLang}
            onChange={handleSourceLangChange}
            className={selectClass}
          >
            {SOURCE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value} className="bg-neutral-900 text-white">
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="h-px bg-white/10" />

        {/* Latency Mode Selector (LAT-01..03) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-sans font-semibold text-neutral-400 flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-neutral-400" />
              Latency vs. quality mode
            </span>
            <span className="text-xs font-sans font-medium tabular-nums text-brand-teal">
              {(LATENCY_MODE_LIST.find((m) => m.id === latencyMode)?.chunkDurationMs ?? 3000) / 1000}s chunks
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Latency mode">
            {LATENCY_MODE_LIST.map((mode) => {
              const selected = latencyMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleLatencyModeChange(mode.id)}
                  className={`px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ${
                    selected
                      ? "bg-white text-black border-white"
                      : "bg-white/[0.02] text-neutral-300 border-white/10 hover:border-white/25 hover:text-white"
                  }`}
                >
                  <div className="text-xs font-sans font-semibold leading-tight">
                    {mode.label}
                  </div>
                  <div
                    className={`text-xs font-sans tabular-nums mt-0.5 ${
                      selected ? "opacity-75" : "text-neutral-500"
                    }`}
                  >
                    {(mode.chunkDurationMs / 1000).toFixed(1)}s
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] font-sans text-neutral-500">
            {LATENCY_MODE_LIST.find((m) => m.id === latencyMode)?.description} Applies mid-stream without restarting.
          </p>
        </div>
      </div>
    </GlassCard>
  );
}
