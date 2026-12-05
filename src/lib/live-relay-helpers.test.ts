import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  buildChannelConfigSignature,
  shouldHotReloadAudio,
  KeyedSerialRunner,
  DisconnectGraceTracker,
} from "./live-relay-helpers";

describe("live-relay-helpers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("buildChannelConfigSignature detects RTMP URL/key edits and ignores ordering", () => {
    const sigA = buildChannelConfigSignature([
      { channelId: "c2", rtmpUrl: "rtmp://b", rtmpKey: "k2" },
      { channelId: "c1", rtmpUrl: "rtmp://a", rtmpKey: "k1" },
    ]);
    const sigB = buildChannelConfigSignature([
      { channelId: "c1", rtmpUrl: "rtmp://a", rtmpKey: "k1" },
      { channelId: "c2", rtmpUrl: "rtmp://b", rtmpKey: "k2" },
    ]);
    const sigEditedKey = buildChannelConfigSignature([
      { channelId: "c1", rtmpUrl: "rtmp://a", rtmpKey: "k1-new" },
      { channelId: "c2", rtmpUrl: "rtmp://b", rtmpKey: "k2" },
    ]);

    expect(sigA).toBe(sigB);
    expect(sigA).not.toBe(sigEditedKey);
  });

  it("shouldHotReloadAudio avoids redundant FFmpeg restarts on PING preference sync", () => {
    expect(shouldHotReloadAudio(undefined, "balanced", "balanced")).toBe(false);
    expect(shouldHotReloadAudio("balanced", "balanced", "balanced")).toBe(false);
    expect(shouldHotReloadAudio("balanced", "snappy", "balanced")).toBe(true);
    expect(shouldHotReloadAudio(undefined, "desktop_only", "mic_only")).toBe(true);
    expect(shouldHotReloadAudio("mic_only", "mic_only", "mic_only")).toBe(false);
  });

  it("KeyedSerialRunner serializes concurrent runs for the same user without overlap", async () => {
    vi.useRealTimers();
    const runner = new KeyedSerialRunner();
    const events: string[] = [];

    const p1 = runner.run("u1", async () => {
      events.push("start-1");
      await new Promise((r) => setTimeout(r, 20));
      events.push("end-1");
      return 1;
    });
    const p2 = runner.run("u1", async () => {
      events.push("start-2");
      events.push("end-2");
      return 2;
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(1);
    expect(r2).toBe(2);
    expect(events).toEqual(["start-1", "end-1", "start-2", "end-2"]);
  });

  it("DisconnectGraceTracker cancels cleanup when client reconnects within grace window", () => {
    const tracker = new DisconnectGraceTracker();
    const onExpire = vi.fn();

    tracker.schedule("u1", 30_000, onExpire);
    expect(tracker.hasPending("u1")).toBe(true);

    vi.advanceTimersByTime(15_000);
    expect(onExpire).not.toHaveBeenCalled();

    expect(tracker.cancel("u1")).toBe(true);
    expect(tracker.hasPending("u1")).toBe(false);

    vi.advanceTimersByTime(30_000);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("DisconnectGraceTracker fires cleanup if client does not reconnect in time", () => {
    const tracker = new DisconnectGraceTracker();
    const onExpire = vi.fn();

    tracker.schedule("u1", 30_000, onExpire);
    vi.advanceTimersByTime(30_000);

    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(tracker.hasPending("u1")).toBe(false);
  });
});
