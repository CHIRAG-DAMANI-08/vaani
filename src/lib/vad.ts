/**
 * Voice Activity Detection (VAD) & WAV header utilities for 16kHz 16-bit mono PCM.
 *
 * Normalized for arbitrary chunk durations so Snappy (2s), Balanced (3s), and
 * Studio (4.5s) chunks evaluate zero-crossing rate per second rather than raw
 * sample count.
 */

export type VADStatus = "speech" | "silent" | "noise";

export type VADAnalysis = {
  rms: number;
  zcr: number;
  zcrPerSecond: number;
  minZcrThreshold: number;
  vadStatus: VADStatus;
  isSpeech: boolean;
};

export const MIN_SPEECH_RMS = 150;
// Baseline: 100 zero-crossings per 3-second chunk (~33.33 crossings/sec)
export const BASELINE_ZCR_PER_SECOND = 100 / 3;

export function analyzeAudioChunk(pcmChunk: Buffer, chunkDurationMs = 3000): VADAnalysis {
  const sampleCount = Math.floor(pcmChunk.length / 2);
  if (sampleCount === 0) {
    return {
      rms: 0,
      zcr: 0,
      zcrPerSecond: 0,
      minZcrThreshold: Math.round(BASELINE_ZCR_PER_SECOND * (chunkDurationMs / 1000)),
      vadStatus: "silent",
      isSpeech: false,
    };
  }

  let sumSquares = 0;
  let zeroCrossings = 0;
  let prevSample = 0;

  for (let i = 0; i < sampleCount * 2; i += 2) {
    const sample = pcmChunk.readInt16LE(i);
    sumSquares += sample * sample;
    if (i > 0) {
      if ((sample >= 0 && prevSample < 0) || (sample < 0 && prevSample >= 0)) {
        zeroCrossings++;
      }
    }
    prevSample = sample;
  }

  const rms = Math.sqrt(sumSquares / sampleCount);
  const durationSec = Math.max(0.1, chunkDurationMs / 1000);
  const zcrPerSecond = zeroCrossings / durationSec;
  const minZcrThreshold = Math.round(BASELINE_ZCR_PER_SECOND * durationSec);

  const vadStatus: VADStatus =
    rms < MIN_SPEECH_RMS ? "silent" : zeroCrossings < minZcrThreshold ? "noise" : "speech";
  const isSpeech = vadStatus === "speech";

  return {
    rms,
    zcr: zeroCrossings,
    zcrPerSecond: Math.round(zcrPerSecond * 10) / 10,
    minZcrThreshold,
    vadStatus,
    isSpeech,
  };
}

export function createWavHeader(
  dataLength: number,
  sampleRate = 16000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const buffer = Buffer.alloc(44);
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataLength, 40);

  return buffer;
}
