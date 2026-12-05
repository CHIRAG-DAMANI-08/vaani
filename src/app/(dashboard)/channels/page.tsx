"use client";

import { useState, useEffect, useCallback } from "react";
import { logger } from "@/lib/logger";
import {
  Plus,
  PencilSimple,
  Trash,
  Eye,
  EyeSlash,
  Check,
  X,
  CircleNotch,
  Broadcast,
  ArrowSquareOut,
  Microphone,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { GlassCard } from "@/app/components/GlassCard";
import { useCSRF } from "@/lib/use-csrf";
import { SPEAKER_OPTIONS, clampPace } from "@/lib/tts-config";

type ChannelData = {
  id: string;
  name: string;
  script: string;
  color: string;
  defaultSpeaker?: string;
  enabled: boolean;
  configured: boolean;
  rtmpUrl: string | null;
  hasRtmpKey: boolean;
  ttsSpeaker: string | null;
  ttsPace: number | null;
  updatedAt: string | null;
};

function formatSpeakerLabel(speakerId: string | null): string {
  if (!speakerId) return "Global default";
  const match = SPEAKER_OPTIONS.find((s) => s.id === speakerId);
  return match ? match.label.split(" — ")[0] : speakerId;
}

export default function ChannelsPage() {
  const [channels, setChannels] = useState<ChannelData[]>([]);
  const [loading, setLoading] = useState(true);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRtmpUrl, setEditRtmpUrl] = useState("");
  const [editRtmpKey, setEditRtmpKey] = useState("");
  const [editSpeaker, setEditSpeaker] = useState<string>(""); // "" = inherit global default
  const [editUseCustomPace, setEditUseCustomPace] = useState(false);
  const [editPace, setEditPace] = useState<number>(1.0);
  const [showRtmpKey, setShowRtmpKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const { csrfToken } = useCSRF();

  const fetchChannels = useCallback(async () => {
    try {
      const res = await fetch("/api/channels");
      if (res.ok) {
        const data = await res.json();
        setChannels(data.channels || []);
      }
    } catch (err) {
      logger.error({ err }, "Channels fetch failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchChannels();
  }, [fetchChannels]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDeleteConfirm(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const notifyLiveRelayReload = () => {
    import("@/lib/obs-relay-client")
      .then((mod) => {
        mod.obsRelayManager.reloadChannels();
      })
      .catch(() => {
        // Non-critical if relay isn't active
      });
  };

  const handleSave = async (languageId: string) => {
    setSaving(true);
    try {
      const existing = channels.find((c) => c.id === languageId);
      const payload: Record<string, unknown> = {
        languageId,
        rtmpUrl: editRtmpUrl || null,
        ttsSpeaker: editSpeaker ? editSpeaker : null,
        ttsPace: editUseCustomPace ? clampPace(editPace) : null,
        enabled:
          !!editRtmpKey ||
          (!editRtmpKey && existing?.hasRtmpKey ? existing.enabled : false),
      };

      // Only overwrite rtmpKey if the user typed a new key (never wipe an existing key on voice-only edits)
      if (editRtmpKey.trim().length > 0) {
        payload.rtmpKey = editRtmpKey.trim();
      }

      const res = await fetch("/api/channels", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken ?? "",
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        toast.success("Channel saved");
        setEditingId(null);
        setEditRtmpUrl("");
        setEditRtmpKey("");
        setShowRtmpKey(false);
        await fetchChannels();
        notifyLiveRelayReload();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.message || data.error || "Failed to save channel. Please try again.");
      }
    } catch (err) {
      logger.error({ err }, "Channel save failed");
      toast.error("Failed to save channel. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (ch: ChannelData) => {
    if (togglingId === ch.id) return;
    setTogglingId(ch.id);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken ?? "",
        },
        body: JSON.stringify({
          languageId: ch.id,
          enabled: !ch.enabled,
        }),
      });
      if (!res.ok) {
        toast.error("Failed to update channel.");
      } else {
        notifyLiveRelayReload();
      }
      await fetchChannels();
    } catch (err) {
      logger.error({ err }, "Channel toggle failed");
      toast.error("Failed to update channel.");
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (languageId: string) => {
    if (deletingId === languageId) return;
    setDeletingId(languageId);
    try {
      const res = await fetch("/api/channels", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken ?? "",
        },
        body: JSON.stringify({ languageId }),
      });
      if (!res.ok) {
        toast.error("Failed to delete channel.");
      } else {
        notifyLiveRelayReload();
      }
      setDeleteConfirm(null);
      await fetchChannels();
    } catch (err) {
      logger.error({ err }, "Channel delete failed");
      toast.error("Failed to delete channel.");
    } finally {
      setDeletingId(null);
    }
  };

  const startEdit = (ch: ChannelData) => {
    setEditingId(ch.id);
    setEditRtmpUrl(ch.rtmpUrl || "rtmp://a.rtmp.youtube.com/live2");
    setEditRtmpKey("");
    setEditSpeaker(ch.ttsSpeaker || "");
    setEditUseCustomPace(ch.ttsPace !== null && ch.ttsPace !== undefined);
    setEditPace(ch.ttsPace ?? 1.0);
    setShowRtmpKey(false);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditRtmpUrl("");
    setEditRtmpKey("");
    setEditSpeaker("");
    setEditUseCustomPace(false);
    setEditPace(1.0);
    setShowRtmpKey(false);
  };

  return (
    <div className="space-y-8 max-w-5xl">
      {/* Page Header */}
      <div>
        <h1 className="text-4xl lg:text-5xl font-sans font-bold text-white tracking-tight leading-none">
          Chan<span className="font-serif italic font-normal">nels</span>
        </h1>
        <p className="text-sm font-sans text-neutral-400 mt-2">
          Configure RTMP destinations, per-language voices, and speaking pace.
        </p>
      </div>

      {/* Channels List */}
      {loading ? (
        <div className="flex items-center justify-center gap-3 py-16">
          <CircleNotch className="w-5 h-5 text-neutral-500 motion-safe:animate-spin" />
          <p className="text-xs text-neutral-400 font-sans">Loading channels…</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {channels.map((ch, idx) => {
            const isEditing = editingId === ch.id;
            const isDeleting = deleteConfirm === ch.id;
            const displayScript = ch.script || ch.name || "A";
            const firstChar = displayScript.charAt(0);

            return (
              <GlassCard key={ch.id} delay={idx * 0.05} className="flex flex-col">
                {/* Channel Header */}
                <div className="p-6 pb-4 flex items-start justify-between">
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center font-sans font-bold text-lg text-white shrink-0">
                      {firstChar}
                    </div>

                    <div>
                      <h3 className="font-serif italic text-2xl font-normal text-white leading-tight">
                        {displayScript}
                      </h3>
                      <p className="text-xs font-sans text-neutral-400 mt-0.5">{ch.name}</p>
                    </div>
                  </div>

                  {/* Status badge */}
                  <span
                    className={`text-xs font-sans font-medium px-2.5 py-1 rounded-full ${
                      ch.configured && ch.enabled
                        ? "border border-brand-teal/40 text-brand-teal bg-transparent"
                        : ch.configured
                        ? "border border-white/15 text-neutral-400 bg-transparent"
                        : "border border-dashed border-white/20 text-neutral-500 bg-transparent"
                    }`}
                  >
                    {ch.configured && ch.enabled
                      ? "Active"
                      : ch.configured
                      ? "Paused"
                      : "Setup"}
                  </span>
                </div>

                <div className="px-6 pb-6 mt-auto">
                  {/* Configured View */}
                  {ch.configured && !isEditing && (
                    <div className="space-y-3.5">
                      {/* RTMP Row */}
                      <div className="liquid-glass border border-white/10 rounded-xl p-3 flex items-center gap-2">
                        <Broadcast className="w-4 h-4 text-neutral-400 shrink-0" />
                        <p className="font-mono text-xs text-neutral-300 truncate">
                          {ch.rtmpUrl || "rtmp://a.rtmp.youtube.com/live2"}
                        </p>
                        <span className="text-xs text-brand-teal font-medium ml-auto shrink-0 flex items-center gap-1">
                          Key saved
                        </span>
                      </div>

                      {/* Voice & Pace summary */}
                      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.02] border border-white/10 text-xs">
                        <span className="flex items-center gap-1.5 text-neutral-400">
                          <Microphone className="w-3.5 h-3.5" />
                          Voice: <span className="text-white font-medium">{formatSpeakerLabel(ch.ttsSpeaker)}</span>
                        </span>
                        <span className="font-mono text-neutral-300">
                          {ch.ttsPace !== null && ch.ttsPace !== undefined
                            ? `${ch.ttsPace.toFixed(1)}×`
                            : "Global pace"}
                        </span>
                      </div>

                      {/* Toggle & Action Buttons */}
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={ch.enabled}
                            aria-label={`Toggle ${ch.name} channel`}
                            disabled={togglingId === ch.id}
                            onClick={() => handleToggle(ch)}
                            className={`w-10 h-5 rounded-full relative transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.96] disabled:opacity-40 disabled:cursor-not-allowed ${
                              ch.enabled ? "bg-white" : "bg-neutral-800"
                            }`}
                          >
                            <div
                              className={`absolute top-0.5 w-4 h-4 bg-black rounded-full transition-transform duration-200 motion-reduce:transition-none ${
                                ch.enabled ? "translate-x-5" : "translate-x-0.5"
                              }`}
                            />
                          </button>
                          <span className="text-xs font-sans text-neutral-400">
                            {ch.enabled ? "Enabled" : "Disabled"}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(ch)}
                            aria-label={`Edit ${ch.name} channel`}
                            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.95] disabled:opacity-40"
                          >
                            <PencilSimple className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirm(ch.id)}
                            aria-label={`Delete ${ch.name} channel`}
                            className="p-2 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.95] disabled:opacity-40"
                          >
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Delete confirmation inline */}
                      {isDeleting && (
                        <div className="p-3 rounded-xl bg-red-950/30 border border-red-500/30 space-y-2 mt-2">
                          <p className="text-xs font-sans text-red-200">
                            Remove this channel? The RTMP key will be deleted.
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={deletingId === ch.id}
                              onClick={() => handleDelete(ch.id)}
                              className="px-3 py-1 rounded-full text-xs font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {deletingId === ch.id ? "Removing…" : "Remove"}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === ch.id}
                              onClick={() => setDeleteConfirm(null)}
                              className="px-3 py-1 rounded-full text-xs font-medium text-neutral-400 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.97] disabled:opacity-40"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Unconfigured (Setup) or Editing */}
                  {(!ch.configured || isEditing) && (
                    <div className="space-y-3">
                      {!isEditing && !ch.configured && (
                        <button
                          type="button"
                          onClick={() => startEdit(ch)}
                          className="w-full py-3.5 border border-dashed border-white/20 hover:border-white/40 rounded-xl text-xs font-medium text-neutral-400 hover:text-white transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.99] disabled:opacity-40"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Configure channel</span>
                        </button>
                      )}

                      {isEditing && (
                        <div className="space-y-3.5 pt-1">
                          {/* RTMP Server URL */}
                          <div>
                            <label
                              htmlFor={`rtmp-url-${ch.id}`}
                              className="text-xs font-sans font-semibold text-neutral-400 mb-1.5 block"
                            >
                              RTMP server URL
                            </label>
                            <input
                              id={`rtmp-url-${ch.id}`}
                              type="text"
                              value={editRtmpUrl}
                              onChange={(e) => setEditRtmpUrl(e.target.value)}
                              placeholder="rtmp://a.rtmp.youtube.com/live2"
                              className="w-full rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs text-white outline-none font-mono placeholder:text-neutral-600 focus:border-white/30 focus-visible:ring-2 focus-visible:ring-accent-saffron transition-colors disabled:opacity-40"
                            />
                          </div>

                          {/* Stream Key */}
                          <div>
                            <label
                              htmlFor={`rtmp-key-${ch.id}`}
                              className="text-xs font-sans font-semibold text-neutral-400 mb-1.5 block"
                            >
                              Stream key
                            </label>
                            <div className="relative">
                              <input
                                id={`rtmp-key-${ch.id}`}
                                type={showRtmpKey ? "text" : "password"}
                                value={editRtmpKey}
                                onChange={(e) => setEditRtmpKey(e.target.value)}
                                placeholder={
                                  ch.hasRtmpKey
                                    ? "Leave blank to keep existing key"
                                    : "Paste your stream key…"
                                }
                                className="w-full rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 pr-10 text-xs text-white outline-none font-mono placeholder:text-neutral-600 focus:border-white/30 focus-visible:ring-2 focus-visible:ring-accent-saffron transition-colors disabled:opacity-40"
                              />
                              <button
                                type="button"
                                onClick={() => setShowRtmpKey(!showRtmpKey)}
                                aria-label={showRtmpKey ? "Hide stream key" : "Show stream key"}
                                className="absolute right-3 top-1/2 -translate-y-1/2 rounded text-neutral-400 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-95"
                              >
                                {showRtmpKey ? (
                                  <EyeSlash className="w-4 h-4" />
                                ) : (
                                  <Eye className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Per-Channel Voice Override (VOICE-01, VOICE-03) */}
                          <div>
                            <label
                              htmlFor={`channel-voice-${ch.id}`}
                              className="text-xs font-sans font-semibold text-neutral-400 mb-1.5 block"
                            >
                              Channel TTS voice
                            </label>
                            <select
                              id={`channel-voice-${ch.id}`}
                              value={editSpeaker}
                              onChange={(e) => setEditSpeaker(e.target.value)}
                              className="w-full text-xs font-sans bg-white/[0.02] border border-white/10 rounded-xl px-3.5 py-2.5 text-white outline-none focus:border-white/30 focus-visible:ring-2 focus-visible:ring-accent-saffron transition-colors cursor-pointer disabled:opacity-40"
                            >
                              <option value="" className="bg-neutral-900 text-white">
                                Use global default
                              </option>
                              {SPEAKER_OPTIONS.map((s) => (
                                <option key={s.id} value={s.id} className="bg-neutral-900 text-white">
                                  {s.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Per-Channel Pace Override (VOICE-02, VOICE-03) */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <label
                                htmlFor={`channel-pace-toggle-${ch.id}`}
                                className="text-xs font-sans font-semibold text-neutral-400"
                              >
                                Custom speech pace
                              </label>
                              <button
                                id={`channel-pace-toggle-${ch.id}`}
                                type="button"
                                role="switch"
                                aria-checked={editUseCustomPace}
                                onClick={() => setEditUseCustomPace((v) => !v)}
                                className={`text-xs font-sans px-2.5 py-1 rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.97] disabled:opacity-40 ${
                                  editUseCustomPace
                                    ? "bg-white text-black border-white font-semibold"
                                    : "border-white/15 text-neutral-400 hover:text-white"
                                }`}
                              >
                                {editUseCustomPace ? `${editPace.toFixed(1)}× custom` : "Use global default"}
                              </button>
                            </div>

                            {editUseCustomPace && (
                              <input
                                type="range"
                                aria-label={`${ch.name} speech pace`}
                                min="0.5"
                                max="2.0"
                                step="0.1"
                                value={editPace}
                                onChange={(e) => setEditPace(parseFloat(e.target.value))}
                                className="w-full h-1 bg-white/10 rounded-full appearance-none cursor-pointer accent-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:opacity-90 disabled:opacity-40 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:border-0"
                              />
                            )}
                          </div>

                          {/* Help Link */}
                          <a
                            href="https://support.google.com/youtube/answer/2907883"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-sans text-neutral-400 hover:text-white inline-flex items-center gap-1 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:opacity-80"
                          >
                            Where to find your stream key
                            <ArrowSquareOut className="w-3 h-3" />
                          </a>

                          {/* Form Action Buttons */}
                          <div className="flex items-center gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() => handleSave(ch.id)}
                              disabled={saving || (!editRtmpKey && !ch.hasRtmpKey) || !editRtmpUrl.trim()}
                              className="px-4 py-2 rounded-full text-xs font-semibold bg-white text-black hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas active:scale-[0.97]"
                            >
                              {saving ? (
                                <CircleNotch className="w-3.5 h-3.5 motion-safe:animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              {saving ? "Saving…" : "Save"}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={cancelEdit}
                              className="px-4 py-2 rounded-full text-xs font-medium text-neutral-400 hover:text-white hover:bg-white/10 transition-colors flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <X className="w-3.5 h-3.5" />
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
