import { describe, it, expect } from "vitest";
import {
  BULBUL_V3_SPEAKERS,
  SPEAKER_OPTIONS,
  isValidSpeaker,
  normalizeSpeaker,
  clampPace,
  isValidPace,
  resolveChannelVoiceSettings,
} from "./tts-config";

describe("tts-config", () => {
  it("excludes retired bulbul:v1/v2 speakers from allowlist and UI options", () => {
    const retired = ["arjun", "arvind", "amol", "amartya", "anushka", "manisha", "vidya"];
    for (const r of retired) {
      expect(BULBUL_V3_SPEAKERS.has(r)).toBe(false);
      expect(isValidSpeaker(r)).toBe(false);
      expect(normalizeSpeaker(r)).toBeNull();
      expect(SPEAKER_OPTIONS.some((opt) => opt.id === r)).toBe(false);
    }
  });

  it("validates every SPEAKER_OPTIONS entry against BULBUL_V3_SPEAKERS", () => {
    expect(SPEAKER_OPTIONS.length).toBeGreaterThan(0);
    for (const opt of SPEAKER_OPTIONS) {
      expect(isValidSpeaker(opt.id)).toBe(true);
    }
  });

  it("clamps and validates pace within [0.5, 2.0]", () => {
    expect(isValidPace(0.5)).toBe(true);
    expect(isValidPace(2.0)).toBe(true);
    expect(isValidPace(0.4)).toBe(false);
    expect(isValidPace(2.1)).toBe(false);
    expect(isValidPace(NaN)).toBe(false);
    expect(clampPace(0.1)).toBe(0.5);
    expect(clampPace(3.5)).toBe(2.0);
    expect(clampPace(1.24)).toBe(1.2);
  });

  it("resolves per-channel overrides and falls back to global defaults when null", () => {
    const resolvedOverride = resolveChannelVoiceSettings(
      { speaker: "kavya", pace: 1.4 },
      { speaker: "shubh", pace: 1.0 },
      "mani"
    );
    expect(resolvedOverride).toEqual({ speaker: "kavya", pace: 1.4 });

    const resolvedInherit = resolveChannelVoiceSettings(
      { speaker: null, pace: null },
      { speaker: "ritu", pace: 1.2 },
      "mani"
    );
    expect(resolvedInherit).toEqual({ speaker: "ritu", pace: 1.2 });

    const resolvedPartial = resolveChannelVoiceSettings(
      { speaker: "tarun", pace: null },
      { speaker: "shubh", pace: 0.8 },
      "mani"
    );
    expect(resolvedPartial).toEqual({ speaker: "tarun", pace: 0.8 });
  });
});
