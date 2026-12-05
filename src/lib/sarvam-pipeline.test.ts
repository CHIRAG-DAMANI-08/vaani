import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { speechToText, textToSpeech, runPipeline } from "./sarvam-pipeline";

describe("sarvam-pipeline", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("uses saaras:v3 for STT and retries on 429 rate-limit", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0.01" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            transcript: "hello stream",
            language_code: "en-IN",
            language_probability: 0.99,
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await speechToText(Buffer.from("wav"), "test-key", { timeoutMs: 5000 });
    expect(result).toEqual({
      transcript: "hello stream",
      languageCode: "en-IN",
      confidence: 0.99,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const formBody = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(formBody.get("model")).toBe("saaras:v3");
    expect(formBody.get("mode")).toBe("transcribe");
  });

  it("rejects retired/invalid bulbul:v3 speakers without silently substituting shubh", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      textToSpeech("नमस्ते", "hi-IN", "test-key", { speaker: "arjun" })
    ).rejects.toThrow(/Invalid bulbul:v3 speaker/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("routes per-channel speaker & pace overrides and falls back to global defaults", async () => {
    const ttsBodies: Array<{ language_code: string; speaker: string; pace: number }> = [];

    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/speech-to-text")) {
        return new Response(
          JSON.stringify({ transcript: "Welcome everyone", language_code: "en-IN" }),
          { status: 200 }
        );
      }
      if (target.endsWith("/translate")) {
        const body = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({ translated_text: `tr:${body.target_language_code}` }),
          { status: 200 }
        );
      }
      if (target.endsWith("/text-to-speech")) {
        const body = JSON.parse(String(init?.body));
        ttsBodies.push({
          language_code: body.language_code,
          speaker: body.speaker,
          pace: body.pace,
        });
        return new Response(JSON.stringify({ audios: ["AQID"] }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await runPipeline(
      Buffer.from("wav"),
      "test-key",
      ["hi", "ta"],
      undefined,
      {
        speaker: "shubh",
        pace: 1.1,
        channelConfigs: {
          hi: { speaker: "kavya", pace: 1.5 },
          ta: { speaker: null, pace: null }, // inherits global
        },
      }
    );

    expect(result.error).toBeNull();
    expect(result.ttsOutputs).toHaveLength(2);
    expect(ttsBodies).toEqual(
      expect.arrayContaining([
        { language_code: "hi-IN", speaker: "kavya", pace: 1.5 },
        { language_code: "ta-IN", speaker: "shubh", pace: 1.1 },
      ])
    );
  });

  it("surfaces error and emits error stage when all translations or TTS calls fail", async () => {
    const stageEvents: Array<{ stage: string; status: string }> = [];
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.endsWith("/speech-to-text")) {
        return new Response(
          JSON.stringify({ transcript: "Hello", language_code: "en-IN" }),
          { status: 200 }
        );
      }
      if (target.endsWith("/translate")) {
        return new Response("upstream error", { status: 500 });
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await runPipeline(Buffer.from("wav"), "test-key", ["hi"], (stage, status) => {
      stageEvents.push({ stage, status });
    });

    expect(result.error).toMatch(/Translate API error 500/);
    expect(stageEvents).toContainEqual({ stage: "translate", status: "error" });
  });

  it("falls back to source_language_code='auto' instead of 'unknown' when STT omits language_code", async () => {
    let translateSourceLang: string | undefined;
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/speech-to-text")) {
        return new Response(JSON.stringify({ transcript: "Hello" }), { status: 200 });
      }
      if (target.endsWith("/translate")) {
        const body = JSON.parse(String(init?.body));
        translateSourceLang = body.source_language_code;
        return new Response(JSON.stringify({ translated_text: "नमस्ते" }), { status: 200 });
      }
      if (target.endsWith("/text-to-speech")) {
        return new Response(JSON.stringify({ audios: ["AQID"] }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await runPipeline(Buffer.from("wav"), "test-key", ["hi"]);
    expect(result.error).toBeNull();
    expect(translateSourceLang).toBe("auto");
  });
});
