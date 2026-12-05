/**
 * Latency Mode configuration (Phase 20 — LAT-01..03).
 *
 * Maps user-selected mode ("snappy" | "balanced" | "studio") to:
 *  - Audio chunk size (ms & bytes at 16kHz 16-bit mono PCM)
 *  - Scaled STT timeout (prevents Studio chunks from hitting a fixed 15s cap)
 *  - Time-bounded queue limit (seconds of buffered audio, not raw chunk count)
 */

export type LatencyMode = "snappy" | "balanced" | "studio";

export type LatencyModeConfig = {
  id: LatencyMode;
  label: string;
  chunkDurationMs: number;
  sttTimeoutMs: number;
  maxQueueSeconds: number;
  description: string;
};

// 16kHz * 16-bit (2 bytes) * mono = 32,000 bytes per second
export const PCM_16K_BYTES_PER_SECOND = 32_000;

export const DEFAULT_LATENCY_MODE: LatencyMode = "balanced";

export const LATENCY_MODES: Record<LatencyMode, LatencyModeConfig> = {
  snappy: {
    id: "snappy",
    label: "Snappy",
    chunkDurationMs: 2000,
    sttTimeoutMs: 15000,
    maxQueueSeconds: 20,
    description: "Lowest delay (~2.0s chunks). Best for rapid conversation; higher API call rate.",
  },
  balanced: {
    id: "balanced",
    label: "Balanced",
    chunkDurationMs: 3000,
    sttTimeoutMs: 15000,
    maxQueueSeconds: 30,
    description: "Recommended balance of context accuracy and live delay (3.0s chunks).",
  },
  studio: {
    id: "studio",
    label: "Studio",
    chunkDurationMs: 4500,
    sttTimeoutMs: 22000,
    maxQueueSeconds: 45,
    description: "Longer phrase context (4.5s chunks). Highest translation coherence.",
  },
};

export const LATENCY_MODE_LIST: LatencyModeConfig[] = [
  LATENCY_MODES.snappy,
  LATENCY_MODES.balanced,
  LATENCY_MODES.studio,
];

export function isValidLatencyMode(mode: unknown): mode is LatencyMode {
  return typeof mode === "string" && mode in LATENCY_MODES;
}

export function getLatencyConfig(mode?: string | null): LatencyModeConfig {
  if (mode && isValidLatencyMode(mode)) {
    return LATENCY_MODES[mode];
  }
  return LATENCY_MODES[DEFAULT_LATENCY_MODE];
}

export function getChunkBytes(chunkDurationMs: number): number {
  return Math.round(PCM_16K_BYTES_PER_SECOND * (chunkDurationMs / 1000));
}

export function getMaxQueueChunks(config: LatencyModeConfig): number {
  return Math.max(4, Math.ceil((config.maxQueueSeconds * 1000) / config.chunkDurationMs));
}
