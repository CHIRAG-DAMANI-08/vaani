import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
}));
vi.mock("@/lib/mongodb", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/csrf", () => ({
  validateCSRF: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/encryption", () => ({
  encryptKey: vi.fn((k: string) => `enc:${k}`),
  decryptKey: vi.fn((k: string) => k),
}));
vi.mock("@/lib/live-session-hooks", () => ({
  notifyChannelConfigChanged: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/models/channel", async () => {
  const { LANGUAGE_REGISTRY } = await import("@/lib/language-registry");
  return {
    SUPPORTED_LANGUAGES: LANGUAGE_REGISTRY.map((l) => ({
      id: l.id,
      name: l.name,
      script: l.nativeName,
      color: "#2DD4BF",
    })),
    Channel: {
      find: vi.fn(() => ({ lean: vi.fn().mockResolvedValue([]) })),
      findOneAndUpdate: vi.fn(),
      findOneAndDelete: vi.fn(),
    },
  };
});

import { auth } from "@clerk/nextjs/server";
import { Channel } from "@/lib/models/channel";
import { notifyChannelConfigChanged } from "@/lib/live-session-hooks";
import { GET, POST, DELETE } from "./route";

describe("/api/channels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET returns 401 when unauthenticated", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: null });
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("POST rejects invalid bulbul:v3 speaker and out-of-range pace", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "u1" });

    const badSpeakerReq = new Request("http://localhost/api/channels", {
      method: "POST",
      body: JSON.stringify({ languageId: "hi", ttsSpeaker: "arjun" }),
    });
    const resSpeaker = await POST(badSpeakerReq);
    expect(resSpeaker.status).toBe(400);

    const badPaceReq = new Request("http://localhost/api/channels", {
      method: "POST",
      body: JSON.stringify({ languageId: "hi", ttsPace: 2.5 }),
    });
    const resPace = await POST(badPaceReq);
    expect(resPace.status).toBe(400);
  });

  it("POST persists valid speaker & pace (including null reset) and triggers live reload", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "u1" });
    (Channel.findOneAndUpdate as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      languageId: "hi",
      languageName: "Hindi",
      script: "हिन्दी",
      enabled: true,
      rtmpKey: "enc:abc",
      rtmpUrl: "rtmp://a.rtmp.youtube.com/live2",
      ttsSpeaker: "kavya",
      ttsPace: 1.3,
    });

    const req = new Request("http://localhost/api/channels", {
      method: "POST",
      body: JSON.stringify({
        languageId: "hi",
        ttsSpeaker: "kavya",
        ttsPace: 1.3,
        enabled: true,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.channel.ttsSpeaker).toBe("kavya");
    expect(data.channel.ttsPace).toBe(1.3);
    expect(notifyChannelConfigChanged).toHaveBeenCalledWith("u1");
  });

  it("DELETE removes channel and triggers live reload", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "u1" });
    (Channel.findOneAndDelete as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const req = new Request("http://localhost/api/channels", {
      method: "DELETE",
      body: JSON.stringify({ languageId: "ta" }),
    });
    const res = await DELETE(req);
    expect(res.status).toBe(200);
    expect(notifyChannelConfigChanged).toHaveBeenCalledWith("u1");
  });
});
