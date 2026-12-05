import { describe, it, expect } from "vitest";
import { analyzeAudioChunk, createWavHeader } from "./vad";

function makeSinePcm(durationMs: number, freqHz: number, amplitude: number): Buffer {
  const sampleRate = 16000;
  const totalSamples = Math.round((sampleRate * durationMs) / 1000);
  const buf = Buffer.alloc(totalSamples * 2);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.round(amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate));
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, val)), i * 2);
  }
  return buf;
}

describe("vad", () => {
  it("classifies zero-filled buffers as silent", () => {
    const res = analyzeAudioChunk(Buffer.alloc(96000, 0), 3000);
    expect(res.vadStatus).toBe("silent");
    expect(res.isSpeech).toBe(false);
    expect(res.rms).toBe(0);
  });

  it("classifies low-frequency rumble above RMS threshold as noise", () => {
    // 5 Hz hum for 3s -> ~30 zero crossings (< 100 threshold)
    const hum = makeSinePcm(3000, 5, 1000);
    const res = analyzeAudioChunk(hum, 3000);
    expect(res.vadStatus).toBe("noise");
    expect(res.isSpeech).toBe(false);
  });

  it("normalizes ZCR threshold across Snappy (2s) and Studio (4.5s) chunk durations", () => {
    // 250 Hz speech-range tone at amplitude 1000 (~500 crossings/sec)
    const snappySpeech = makeSinePcm(2000, 250, 1000);
    const studioSpeech = makeSinePcm(4500, 250, 1000);

    const rSnappy = analyzeAudioChunk(snappySpeech, 2000);
    const rStudio = analyzeAudioChunk(studioSpeech, 4500);

    expect(rSnappy.minZcrThreshold).toBe(67);
    expect(rStudio.minZcrThreshold).toBe(150);
    expect(rSnappy.isSpeech).toBe(true);
    expect(rStudio.isSpeech).toBe(true);
  });

  it("builds a valid 44-byte RIFF WAV header", () => {
    const hdr = createWavHeader(64000, 16000, 1, 16);
    expect(hdr.length).toBe(44);
    expect(hdr.toString("ascii", 0, 4)).toBe("RIFF");
    expect(hdr.toString("ascii", 8, 12)).toBe("WAVE");
    expect(hdr.readUInt32LE(40)).toBe(64000);
  });
});
