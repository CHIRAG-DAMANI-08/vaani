import { describe, it, expect } from "vitest";
import { RTMPStreamer, stripWavHeader } from "./rtmp-streamer";

describe("rtmp-streamer", () => {
  it("strips standard 44-byte WAV header to raw PCM", () => {
    const header = Buffer.alloc(44, 0);
    header.write("RIFF", 0);
    header.write("WAVE", 8);
    header.write("fmt ", 12);
    header.writeUInt32LE(16, 16);
    header.write("data", 36);
    header.writeUInt32LE(4, 40);

    const pcm = Buffer.from([1, 2, 3, 4]);
    const wav = Buffer.concat([header, pcm]);
    expect(stripWavHeader(wav)).toEqual(pcm);
  });

  it("returns raw non-RIFF buffers unchanged", () => {
    const raw = Buffer.from([10, 20, 30, 40, 50]);
    expect(stripWavHeader(raw)).toEqual(raw);
  });

  it("reports inactive snapshot initially and rejects start/pushAudio cleanly", () => {
    const streamer = new RTMPStreamer();
    expect(streamer.active).toBe(false);
    expect(streamer.getSnapshot()).toEqual({ active: false, channels: [] });
    expect(streamer.start([], "rtmp://localhost:1935/live/u1")).toBe(false);
    expect(streamer.pushAudio("AQID")).toBe(false);
  });
});
