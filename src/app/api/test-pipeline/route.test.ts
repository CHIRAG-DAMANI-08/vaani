import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
}));
vi.mock("@/lib/csrf", () => ({
  validateCSRF: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/mongodb", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/encryption", () => ({
  decryptKey: vi.fn(() => "decrypted-key"),
}));
vi.mock("@/lib/models/user", () => ({
  User: {
    findOne: vi.fn(() => ({
      lean: vi.fn().mockResolvedValue({ sarvamKeyEnc: "enc:key" }),
    })),
  },
}));
vi.mock("@/lib/sarvam-pipeline", () => ({
  translateText: vi.fn().mockResolvedValue({
    translatedText: "नमस्ते",
    sourceLanguage: "en-IN",
    targetLanguage: "hi-IN",
  }),
  textToSpeech: vi.fn().mockResolvedValue({
    audioBase64: "AQID",
    targetLanguage: "hi-IN",
    speaker: "kavya",
  }),
}));

import { auth } from "@clerk/nextjs/server";
import { POST } from "./route";

describe("/api/test-pipeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: null });
    const res = await POST(
      new Request("http://localhost/api/test-pipeline", {
        method: "POST",
        body: JSON.stringify({ text: "hello", targetLanguages: ["hi"] }),
      })
    );
    expect(res.status).toBe(401);
  });

  it("translates and synthesizes audio for valid input", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "u1" });
    const res = await POST(
      new Request("http://localhost/api/test-pipeline", {
        method: "POST",
        body: JSON.stringify({
          text: "hello",
          targetLanguages: ["hi"],
          speaker: "kavya",
          pace: 1.2,
        }),
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results).toHaveLength(1);
    expect(data.results[0].translatedText).toBe("नमस्ते");
  });

  it("rejects retired bulbul:v1 speakers with 400 INVALID_SPEAKER", async () => {
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: "u1" });
    const res = await POST(
      new Request("http://localhost/api/test-pipeline", {
        method: "POST",
        body: JSON.stringify({
          text: "hello",
          targetLanguages: ["hi"],
          speaker: "arjun",
        }),
      })
    );
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("INVALID_SPEAKER");
  });
});
