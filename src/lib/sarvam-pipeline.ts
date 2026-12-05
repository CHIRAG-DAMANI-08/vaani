import { logger } from "@/lib/logger";
import { LANG_BY_BCP47, LANG_BY_ID, LANG_MAP } from "@/lib/language-registry";
import {
  BULBUL_V3_SPEAKERS,
  DEFAULT_PACE,
  DEFAULT_SPEAKER,
  FEMALE_SPEAKERS,
  clampPace,
  normalizeSpeaker,
  resolveChannelVoiceSettings,
} from "@/lib/tts-config";

export { LANG_MAP };

const SARVAM_BASE = "https://api.sarvam.ai";
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_429_RETRIES = 2;

export type STTResult = {
  transcript: string;
  languageCode: string;
  confidence: number | null;
};

export type TranslateResult = {
  translatedText: string;
  sourceLanguage: string;
  targetLanguage: string;
};

export type TTSResult = {
  audioBase64: string;
  targetLanguage: string;
  speaker?: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRetryDelayMs(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const parsedSeconds = Number(retryAfter);
    if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
      return Math.min(5000, Math.round(parsedSeconds * 1000));
    }
  }
  // Jittered exponential backoff: ~500ms, ~1200ms
  return Math.min(5000, 400 * Math.pow(2, attempt) + Math.round(Math.random() * 150));
}

async function fetchWith429Retry(
  url: string,
  init: RequestInit,
  label: string
): Promise<Response> {
  let response = await fetch(url, init);
  let attempt = 0;

  while (response.status === 429 && attempt < MAX_429_RETRIES) {
    const delayMs = getRetryDelayMs(response, attempt);
    logger.warn({ label, attempt: attempt + 1, delayMs }, "Sarvam 429 rate-limited, backing off");
    await sleep(delayMs);
    attempt += 1;
    response = await fetch(url, init);
  }

  return response;
}

// ── STT ────────────────────────────────────────────────────────────────────

export async function speechToText(
  audioBuffer: Buffer,
  apiKey: string,
  options?: { prompt?: string; timeoutMs?: number }
): Promise<STTResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await (async () => {
      const makeBody = () => {
        const formData = new FormData();
        formData.append(
          "file",
          new Blob([new Uint8Array(audioBuffer)], { type: "audio/wav" }),
          "input.wav"
        );
        formData.append("model", "saaras:v3");
        formData.append("mode", "transcribe");
        formData.append("with_timestamps", "false");
        if (options?.prompt) {
          formData.append("prompt", options.prompt);
        }
        return formData;
      };

      let res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
        method: "POST",
        headers: { "api-subscription-key": apiKey },
        body: makeBody(),
        signal: controller.signal,
      });

      let attempt = 0;
      while (res.status === 429 && attempt < MAX_429_RETRIES) {
        const delayMs = getRetryDelayMs(res, attempt);
        logger.warn({ label: "stt", attempt: attempt + 1, delayMs }, "Sarvam STT 429, backing off");
        await sleep(delayMs);
        attempt += 1;
        res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
          method: "POST",
          headers: { "api-subscription-key": apiKey },
          body: makeBody(),
          signal: controller.signal,
        });
      }
      return res;
    })();

    clearTimeout(timeout);

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`STT API error ${response.status}: ${errText}`);
    }

    const data = await response.json();

    return {
      transcript: data.transcript || "",
      languageCode: data.language_code || "unknown",
      confidence: data.language_probability ?? null,
    };
  } catch (err: unknown) {
    clearTimeout(timeout);
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("STT request timed out");
    }
    throw err;
  }
}

// ── Translate ──────────────────────────────────────────────────────────────

export async function translateText(
  text: string,
  sourceLangCode: string,
  targetLangCode: string,
  apiKey: string,
  options?: { timeoutMs?: number }
): Promise<TranslateResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchWith429Retry(
      `${SARVAM_BASE}/translate`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          input: text,
          source_language_code: sourceLangCode,
          target_language_code: targetLangCode,
          mode: "classic-colloquial",
        }),
        signal: controller.signal,
      },
      "translate"
    );

    clearTimeout(timeout);

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Translate API error ${response.status}: ${errText}`);
    }

    const data = await response.json();

    return {
      translatedText: data.translated_text || "",
      sourceLanguage: sourceLangCode,
      targetLanguage: targetLangCode,
    };
  } catch (err: unknown) {
    clearTimeout(timeout);
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Translation request timed out");
    }
    throw err;
  }
}

// ── TTS ────────────────────────────────────────────────────────────────────

export async function textToSpeech(
  text: string,
  targetLangCode: string,
  apiKey: string,
  options?: { speaker?: string; pace?: number; timeoutMs?: number }
): Promise<TTSResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const requestedRaw = options?.speaker?.trim().toLowerCase();
  if (requestedRaw && !BULBUL_V3_SPEAKERS.has(requestedRaw)) {
    clearTimeout(timeout);
    throw new Error(`Invalid bulbul:v3 speaker: "${options?.speaker}"`);
  }

  const reqSpeaker = normalizeSpeaker(requestedRaw) ?? DEFAULT_SPEAKER;
  const pace = clampPace(options?.pace ?? DEFAULT_PACE);
  const isFemale = FEMALE_SPEAKERS.has(reqSpeaker);

  // Gender-matched bulbul:v3 fallback chain (only validated v3 voices)
  const candidates = Array.from(
    new Set([reqSpeaker, isFemale ? "ritu" : "shubh", isFemale ? "kavya" : "aditya"])
  );

  let lastError: Error | null = null;

  for (const speaker of candidates) {
    try {
      const response = await fetchWith429Retry(
        `${SARVAM_BASE}/text-to-speech`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "api-subscription-key": apiKey,
          },
          body: JSON.stringify({
            text,
            language_code: targetLangCode,
            speaker,
            model: "bulbul:v3",
            sample_rate: 24000,
            pace,
          }),
          signal: controller.signal,
        },
        "tts"
      );

      if (response.ok) {
        clearTimeout(timeout);
        const data = await response.json();
        if (data.audios?.[0]) {
          return {
            audioBase64: data.audios[0],
            targetLanguage: targetLangCode,
            speaker,
          };
        }
        lastError = new Error(`TTS response for speaker "${speaker}" contained no audio`);
      } else {
        const errText = await response.text().catch(() => "");
        logger.warn({ status: response.status, errText, speaker }, "Sarvam TTS attempt failed, trying fallback");
        lastError = new Error(`TTS API error ${response.status}: ${errText}`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        clearTimeout(timeout);
        throw new Error("TTS request timed out");
      }
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  clearTimeout(timeout);
  throw lastError || new Error("TTS request failed for all speaker attempts");
}

// ── Full Pipeline ──────────────────────────────────────────────────────────

export type PipelineStageStatus = "idle" | "active" | "done" | "error";

export type PipelineResult = {
  stt: STTResult | null;
  translations: TranslateResult[];
  ttsOutputs: TTSResult[];
  error: string | null;
  /** Time taken for each stage in ms */
  timings: {
    stt: number;
    translate: number;
    tts: number;
    total: number;
  };
};

export type ChannelVoiceOverride = {
  speaker?: string | null;
  pace?: number | null;
};

export type PipelineOptions = {
  speaker?: string;
  pace?: number;
  sourceLang?: string; // override STT detected language (BCP-47, e.g. "en-IN")
  sttTimeoutMs?: number;
  channelConfigs?: Record<string, ChannelVoiceOverride>;
};

/**
 * Run the full STT → Translate → TTS pipeline for a single audio chunk.
 * Used by server.ts on the per-user serial queue.
 */
export async function runPipeline(
  audioBuffer: Buffer,
  apiKey: string,
  targetLanguages: string[],
  onStageUpdate?: (
    stage: string,
    status: PipelineStageStatus,
    data?: Record<string, unknown>
  ) => void,
  options?: PipelineOptions
): Promise<PipelineResult> {
  const totalStart = Date.now();
  let sttResult: STTResult | null = null;
  const translations: TranslateResult[] = [];
  const ttsOutputs: TTSResult[] = [];
  let error: string | null = null;
  let sttTime = 0,
    translateTime = 0,
    ttsTime = 0;

  try {
    // ── Stage 1: STT ──
    onStageUpdate?.("stt", "active");
    const sttStart = Date.now();
    sttResult = await speechToText(audioBuffer, apiKey, {
      timeoutMs: options?.sttTimeoutMs,
    });
    sttTime = Date.now() - sttStart;
    onStageUpdate?.("stt", "done", { transcript: sttResult.transcript, time: sttTime });

    if (!sttResult.transcript.trim()) {
      onStageUpdate?.("translate", "idle");
      onStageUpdate?.("tts", "idle");
      return {
        stt: sttResult,
        translations: [],
        ttsOutputs: [],
        error: null,
        timings: { stt: sttTime, translate: 0, tts: 0, total: Date.now() - totalStart },
      };
    }

    // Source lang override from TTS settings, else STT-detected language (never pass "unknown" to /translate)
    const detectedLang =
      sttResult.languageCode && sttResult.languageCode !== "unknown"
        ? sttResult.languageCode
        : "auto";
    const sourceLang = options?.sourceLang || detectedLang;

    // ── Stage 2: Translate (parallel for all target languages) ──
    onStageUpdate?.("translate", "active");
    const transStart = Date.now();

    const translatePromises = targetLanguages.map(async (langId) => {
      const targetCode = LANG_MAP[langId];
      if (!targetCode) return null;

      // Skip translation if source and target are the same
      if (sourceLang === targetCode) {
        return {
          translatedText: sttResult!.transcript,
          sourceLanguage: sourceLang,
          targetLanguage: targetCode,
        } as TranslateResult;
      }

      return translateText(sttResult!.transcript, sourceLang, targetCode, apiKey, {
        timeoutMs: options?.sttTimeoutMs,
      });
    });

    const translateResults = await Promise.allSettled(translatePromises);
    let firstTranslateErr: unknown = null;
    for (const result of translateResults) {
      if (result.status === "fulfilled" && result.value) {
        translations.push(result.value);
      } else if (result.status === "rejected" && !firstTranslateErr) {
        firstTranslateErr = result.reason;
      }
    }
    translateTime = Date.now() - transStart;

    if (targetLanguages.length > 0 && translations.length === 0) {
      error =
        firstTranslateErr instanceof Error
          ? firstTranslateErr.message
          : "All translation attempts failed";
      onStageUpdate?.("translate", "error", { error, time: translateTime });
      return {
        stt: sttResult,
        translations: [],
        ttsOutputs: [],
        error,
        timings: { stt: sttTime, translate: translateTime, tts: 0, total: Date.now() - totalStart },
      };
    }

    onStageUpdate?.("translate", "done", { count: translations.length, time: translateTime });

    // ── Stage 3: TTS (parallel for all translations, with per-channel voice/pace) ──
    onStageUpdate?.("tts", "active");
    const ttsStart = Date.now();

    const nonEmptyTranslations = translations.filter((tr) => tr.translatedText.trim().length > 0);
    const ttsPromises = nonEmptyTranslations.map(async (tr) => {
      const langEntry = LANG_BY_BCP47[tr.targetLanguage];
      const langId = langEntry?.id;
      const override =
        (langId && options?.channelConfigs?.[langId]) ||
        options?.channelConfigs?.[tr.targetLanguage];

      const resolved = resolveChannelVoiceSettings(
        override,
        { speaker: options?.speaker, pace: options?.pace },
        langId ? LANG_BY_ID[langId]?.defaultSpeaker : undefined
      );

      return textToSpeech(tr.translatedText, tr.targetLanguage, apiKey, {
        speaker: resolved.speaker,
        pace: resolved.pace,
        timeoutMs: options?.sttTimeoutMs,
      });
    });

    const ttsResults = await Promise.allSettled(ttsPromises);
    let firstTtsErr: unknown = null;
    for (const result of ttsResults) {
      if (result.status === "fulfilled" && result.value) {
        ttsOutputs.push(result.value);
      } else if (result.status === "rejected" && !firstTtsErr) {
        firstTtsErr = result.reason;
      }
    }
    ttsTime = Date.now() - ttsStart;

    if (nonEmptyTranslations.length > 0 && ttsOutputs.length === 0) {
      error =
        firstTtsErr instanceof Error
          ? firstTtsErr.message
          : "All TTS attempts failed";
      onStageUpdate?.("tts", "error", { error, time: ttsTime });
      onStageUpdate?.("stream", "error", { error });
    } else {
      onStageUpdate?.("tts", "done", { count: ttsOutputs.length, time: ttsTime });
      onStageUpdate?.("stream", "done", { count: ttsOutputs.length });
    }
  } catch (err: unknown) {
    error = err instanceof Error ? err.message : "Pipeline failed";
    logger.error({ err: error }, "Pipeline stage failed");
  }

  return {
    stt: sttResult,
    translations,
    ttsOutputs,
    error,
    timings: {
      stt: sttTime,
      translate: translateTime,
      tts: ttsTime,
      total: Date.now() - totalStart,
    },
  };
}
