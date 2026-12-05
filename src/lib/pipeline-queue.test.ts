import { describe, it, expect } from "vitest";
import { PipelineQueueManager } from "./pipeline-queue";

describe("PipelineQueueManager", () => {
  it("increments sequence numbers and drops oldest chunks on saturation", () => {
    const mgr = new PipelineQueueManager();
    const r1 = mgr.enqueue("u1", "a1", 1000, 2);
    const r2 = mgr.enqueue("u1", "a2", 2000, 2);
    const r3 = mgr.enqueue("u1", "a3", 3000, 2);

    expect(r1.seq).toBe(0);
    expect(r2.seq).toBe(1);
    expect(r3.seq).toBe(2);
    expect(r3.dropped?.audioBase64).toBe("a1");
    expect(r3.droppedTotal).toBe(1);
    expect(mgr.getState("u1").queue.map((q) => q.audioBase64)).toEqual(["a2", "a3"]);
  });

  it("bumps epoch on clearState and invalidates cache immediately on bustCache", () => {
    const mgr = new PipelineQueueManager();
    const initialEpoch = mgr.currentEpochOf("u1");
    expect(initialEpoch).toBe(-1);

    mgr.setCache("u1", "key-1", [{ languageId: "hi", ttsSpeaker: "shubh", ttsPace: 1.0 }], 1000);
    expect(mgr.isCacheFresh(mgr.getState("u1"), 2000)).toBe(true);

    mgr.bustCache("u1");
    expect(mgr.isCacheFresh(mgr.getState("u1"), 2000)).toBe(false);

    const cleared = mgr.clearState("u1");
    expect(cleared.epoch).toBe(1);
    expect(cleared.queue).toEqual([]);
    expect(cleared.droppedChunks).toBe(0);
  });
});
