import { describe, it, expect } from "vitest";
import {
  LATENCY_MODES,
  isValidLatencyMode,
  getLatencyConfig,
  getChunkBytes,
  getMaxQueueChunks,
} from "./latency-mode";

describe("latency-mode", () => {
  it("defines Snappy (2s), Balanced (3s), and Studio (4.5s) modes with scaled STT timeouts", () => {
    expect(LATENCY_MODES.snappy.chunkDurationMs).toBe(2000);
    expect(LATENCY_MODES.balanced.chunkDurationMs).toBe(3000);
    expect(LATENCY_MODES.studio.chunkDurationMs).toBe(4500);
    expect(LATENCY_MODES.studio.sttTimeoutMs).toBeGreaterThan(15000);
  });

  it("validates mode strings and falls back safely to balanced", () => {
    expect(isValidLatencyMode("snappy")).toBe(true);
    expect(isValidLatencyMode("balanced")).toBe(true);
    expect(isValidLatencyMode("studio")).toBe(true);
    expect(isValidLatencyMode("ultra")).toBe(false);
    expect(getLatencyConfig("unknown").id).toBe("balanced");
    expect(getLatencyConfig(undefined).id).toBe("balanced");
  });

  it("computes exact PCM 16kHz 16-bit mono chunk bytes and seconds-bounded queue capacity", () => {
    expect(getChunkBytes(2000)).toBe(64000);
    expect(getChunkBytes(3000)).toBe(96000);
    expect(getChunkBytes(4500)).toBe(144000);

    expect(getMaxQueueChunks(LATENCY_MODES.snappy)).toBe(10); // 20s / 2s
    expect(getMaxQueueChunks(LATENCY_MODES.balanced)).toBe(10); // 30s / 3s
    expect(getMaxQueueChunks(LATENCY_MODES.studio)).toBe(10); // 45s / 4.5s
  });
});
