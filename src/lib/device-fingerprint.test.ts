// src/lib/device-fingerprint.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashDeviceId, checkDeviceCardinality, checkIpCardinality } from "./device-fingerprint";

vi.mock("@/lib/mongodb", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/models/beta-application", () => ({
  BetaApplication: {
    countDocuments: vi.fn(),
  },
}));

import { BetaApplication } from "@/lib/models/beta-application";

const countDocsMock = vi.mocked(BetaApplication.countDocuments);

describe("device-fingerprint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hashDeviceId produces deterministic SHA-256 hex", () => {
    const h1 = hashDeviceId("visitor-123");
    const h2 = hashDeviceId("visitor-123");
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
    expect(h1).toMatch(/^[a-f0-9]+$/);
  });

  it("hashDeviceId differs for different inputs", () => {
    expect(hashDeviceId("a")).not.toBe(hashDeviceId("b"));
  });

  it("checkDeviceCardinality returns count and flag", async () => {
    countDocsMock.mockResolvedValue(2 as unknown as Awaited<ReturnType<typeof BetaApplication.countDocuments>>);
    const r = await checkDeviceCardinality("hash-abc");
    expect(r).toEqual({ flagged: false, count: 2 });
  });

  it("checkDeviceCardinality flags at >= 3", async () => {
    countDocsMock.mockResolvedValue(3 as unknown as Awaited<ReturnType<typeof BetaApplication.countDocuments>>);
    const r = await checkDeviceCardinality("hash-abc");
    expect(r).toEqual({ flagged: true, count: 3 });
  });

  it("checkIpCardinality mirrors device logic", async () => {
    countDocsMock.mockResolvedValue(5 as unknown as Awaited<ReturnType<typeof BetaApplication.countDocuments>>);
    const r = await checkIpCardinality("1.2.3.4");
    expect(r).toEqual({ flagged: true, count: 5 });
  });
});
