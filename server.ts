import { createServer, type IncomingMessage } from "http";
import { parse } from "url";
import next from "next";
import { WebSocketServer, WebSocket } from "ws";
import { verifyToken } from "@clerk/backend";
import { connectToDatabase } from "./src/lib/mongodb";
import { User } from "./src/lib/models/user";
import { Channel } from "./src/lib/models/channel";
import { Session } from "./src/lib/models/session";
import { runPipeline, type ChannelVoiceOverride } from "./src/lib/sarvam-pipeline";
import { sessionManager, type SessionData } from "./src/lib/stream-session";
import {
  RTMPStreamer,
  type ChannelRTMPConfig,
  type RTMPStreamerSnapshot,
} from "./src/lib/rtmp-streamer";
import { groupTTSPayloadsByLanguage, mergeSnapshots } from "./src/lib/channel-routing";
import NodeMediaServer from "node-media-server";
import { spawn, type ChildProcess } from "child_process";
import ffmpegPath from "ffmpeg-static";
import { logger } from "./src/lib/logger";
import { decryptKey } from "./src/lib/encryption";
import { validateServerEnv } from "./src/lib/env-config";
import {
  DEFAULT_LATENCY_MODE,
  getChunkBytes,
  getLatencyConfig,
  getMaxQueueChunks,
  isValidLatencyMode,
  type LatencyMode,
} from "./src/lib/latency-mode";
import { analyzeAudioChunk, createWavHeader } from "./src/lib/vad";
import { PipelineQueueManager, type CachedChannelConfig } from "./src/lib/pipeline-queue";
import { registerChannelReloadHook } from "./src/lib/live-session-hooks";
import {
  buildChannelConfigSignature,
  shouldHotReloadAudio,
  KeyedSerialRunner,
  DisconnectGraceTracker,
} from "./src/lib/live-relay-helpers";

const dev = process.env.NODE_ENV !== "production";
const hostname = "localhost";
const port = parseInt(process.env.PORT || "3000", 10);

const envCheck = validateServerEnv();
if (!envCheck.ok) {
  for (const envVar of envCheck.missing) {
    logger.fatal({ envVar }, "Missing required environment variable");
  }
  for (const err of envCheck.invalid) {
    logger.fatal(err);
  }
  process.exit(1);
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

function decryptValue(encryptedStr: string | null | undefined): string | null {
  if (!encryptedStr) return null;
  try {
    return decryptKey(encryptedStr);
  } catch (err) {
    logger.error({ err }, "Failed to decrypt value");
    return null;
  }
}

type ChannelLeanDoc = {
  _id: { toString(): string };
  languageId: string;
  languageName: string;
  rtmpUrl?: string | null;
  rtmpKey?: string | null;
  enabled?: boolean;
  ttsSpeaker?: string | null;
  ttsPace?: number | null;
};

type ObsStatusEntry = { obsConnected: boolean; lastSeen: number };

const globalForServer = globalThis as typeof globalThis & {
  activeObsStatus?: Map<string, ObsStatusEntry>;
};

// In-memory connection state registry per user
const activeSessions = new Map<string, WebSocket>();
const activeStreamers = new Map<string, Map<string, RTMPStreamer>>();
const activeStreamerConfigs = new Map<string, Map<string, string>>();
const activeIngests = new Set<string>();
export const activeObsStatus: Map<string, ObsStatusEntry> =
  globalForServer.activeObsStatus || new Map<string, ObsStatusEntry>();
globalForServer.activeObsStatus = activeObsStatus;

const userTranslationSources = new Map<string, string>();
const userTTSSettings = new Map<string, { speaker: string; pace: number; sourceLang: string }>();
const userLatencyModes = new Map<string, LatencyMode>();
const activeAudioExtractors = new Map<string, ChildProcess>();
const audioReloadTimers = new Map<string, ReturnType<typeof setTimeout>>();

const pipelineQueue = new PipelineQueueManager();
const channelReloadRunner = new KeyedSerialRunner();
const goLiveRunner = new KeyedSerialRunner();
const disconnectGrace = new DisconnectGraceTracker();
const WS_DISCONNECT_GRACE_MS = 60_000;

async function saveSessionToDb(userId: string, sessionData: SessionData): Promise<void> {
  try {
    if (sessionData.durationMs && sessionData.durationMs > 0) {
      await connectToDatabase();
      await Session.create({
        clerkId: userId,
        startedAt: new Date(sessionData.startedAt),
        endedAt: new Date(sessionData.startedAt + sessionData.durationMs),
        durationMs: sessionData.durationMs,
        activeLanguages: sessionData.activeLanguages,
        chunksProcessed: sessionData.chunksProcessed,
        estimatedCostINR: sessionData.estimatedCostINR,
        transcript: sessionData.fullTranscript,
      });
      logger.info({ userId }, "Session saved to DB");
    }
  } catch (err) {
    logger.error({ err, userId }, "Failed to save session to DB");
  }
}

// ── Pipeline Processing Loop ───────────────────────────────────────────────

function processAudioChunk(
  userId: string,
  audioBase64: string,
  captureTime: number
): void {
  if (!sessionManager.isActive(userId)) return;

  const modeConfig = getLatencyConfig(userLatencyModes.get(userId));
  const maxQueueChunks = getMaxQueueChunks(modeConfig);
  const { dropped } = pipelineQueue.enqueue(userId, audioBase64, captureTime, maxQueueChunks);

  if (dropped) {
    sessionManager.recordDroppedChunk(userId);
    logger.warn({ userId, droppedSeq: dropped.seq, mode: modeConfig.id }, "Pipeline queue full, dropped chunk");
  }

  const state = pipelineQueue.getState(userId);
  if (!state.processing) {
    void drainPipelineQueue(userId);
  }
}

async function drainPipelineQueue(userId: string): Promise<void> {
  const state = pipelineQueue.getState(userId);
  if (state.processing) return;
  state.processing = true;
  const startEpoch = state.epoch;

  while (state.queue.length > 0 && sessionManager.isActive(userId)) {
    if (pipelineQueue.currentEpochOf(userId) !== startEpoch) {
      logger.info(
        { userId, startEpoch, liveEpoch: pipelineQueue.currentEpochOf(userId) },
        "Pipeline drain superseded by session restart — stopping"
      );
      state.processing = false;
      return;
    }
    const item = state.queue.shift()!;
    try {
      await executeChunkPipeline(userId, item.audioBase64, item.seq, item.captureTime);
    } catch (err) {
      logger.error({ err, userId, seq: item.seq }, "Chunk pipeline failed");
      sessionManager.setError(userId, err instanceof Error ? err.message : "Pipeline failed");
      sendToUser(userId, {
        type: "PIPELINE_ERROR",
        error: err instanceof Error ? err.message : "Pipeline processing failed",
      });
    }
  }

  if (pipelineQueue.currentEpochOf(userId) === startEpoch) {
    state.processing = false;
  }
}

async function getCachedCredentials(
  userId: string
): Promise<{ apiKey: string; channels: CachedChannelConfig[] } | null> {
  const state = pipelineQueue.getState(userId);
  const now = Date.now();

  if (pipelineQueue.isCacheFresh(state, now)) {
    return { apiKey: state.cachedApiKey!, channels: state.cachedChannels! };
  }

  await connectToDatabase();
  const user = await User.findOne({ clerkId: userId }).lean();
  if (!user?.sarvamKeyEnc) return null;

  const apiKey = decryptValue(user.sarvamKeyEnc);
  if (!apiKey) return null;

  const channelDocs = (await Channel.find({
    clerkId: userId,
    enabled: true,
  }).lean()) as unknown as ChannelLeanDoc[];

  const channels: CachedChannelConfig[] = channelDocs.map((ch) => ({
    languageId: ch.languageId,
    ttsSpeaker: typeof ch.ttsSpeaker === "string" ? ch.ttsSpeaker : null,
    ttsPace: typeof ch.ttsPace === "number" ? ch.ttsPace : null,
  }));

  if (channels.length === 0) return null;

  pipelineQueue.setCache(userId, apiKey, channels, now);
  return { apiKey, channels };
}

async function executeChunkPipeline(
  userId: string,
  audioBase64: string,
  seq: number,
  captureTime: number
): Promise<void> {
  const chunkLogger = logger.child({ userId, seq });
  const audioBuffer = Buffer.from(audioBase64, "base64");
  chunkLogger.debug({ audioBytes: audioBuffer.length }, "Chunk pipeline started");

  const creds = await getCachedCredentials(userId);
  if (!creds) {
    sendToUser(userId, {
      type: "PIPELINE_ERROR",
      error: "No Sarvam API key or channels configured.",
    });
    return;
  }

  const languages = creds.channels.map((ch) => ch.languageId);
  const channelConfigs: Record<string, ChannelVoiceOverride> = {};
  for (const ch of creds.channels) {
    channelConfigs[ch.languageId] = {
      speaker: ch.ttsSpeaker,
      pace: ch.ttsPace,
    };
  }

  const ttsOpts = userTTSSettings.get(userId) || {
    speaker: "shubh",
    pace: 1.0,
    sourceLang: "auto",
  };
  const modeConfig = getLatencyConfig(userLatencyModes.get(userId));

  const result = await runPipeline(
    audioBuffer,
    creds.apiKey,
    languages,
    (stage, status, data) => {
      const timeVal = typeof data?.time === "number" ? `${(data.time / 1000).toFixed(1)}s` : undefined;
      if (stage === "stt" || stage === "translate" || stage === "tts" || stage === "stream") {
        sessionManager.updateStage(userId, stage, status, timeVal);
      }
      sendToUser(userId, {
        type: "PIPELINE_STAGE_UPDATE",
        stage,
        status,
        data,
      });
    },
    {
      speaker: ttsOpts.speaker,
      pace: ttsOpts.pace,
      sourceLang: ttsOpts.sourceLang !== "auto" ? ttsOpts.sourceLang : undefined,
      sttTimeoutMs: modeConfig.sttTimeoutMs,
      channelConfigs,
    }
  );

  if (result.stt?.transcript) {
    sessionManager.addTranscriptLine(userId, result.stt.transcript);
    sessionManager.recordChunkProcessed(userId, languages.length);
  }

  if (result.timings?.total) {
    sessionManager.recordLatency(userId, result.timings.total);
  }

  if (result.error) {
    sessionManager.setError(userId, result.error);
  }

  const languageStreamers = activeStreamers.get(userId);
  if (languageStreamers && result.timings?.total) {
    for (const streamer of languageStreamers.values()) {
      streamer.setTargetDelay(result.timings.total);
    }
  }

  if (languageStreamers && result.ttsOutputs.length > 0) {
    const payloadsByLanguage = groupTTSPayloadsByLanguage(result.ttsOutputs);
    let pushedCount = 0;
    for (const [languageId, payloads] of payloadsByLanguage) {
      const streamer = languageStreamers.get(languageId);
      if (!streamer?.active) continue;
      for (const payload of payloads) {
        streamer.pushAudio(payload.audioBase64, captureTime);
        pushedCount++;
      }
    }
    if (pushedCount > 0) {
      sessionManager.updateStage(userId, "stream", "done", `${pushedCount} ch`);
    }
  }

  sendToUser(userId, {
    type: "PIPELINE_RESULT",
    seq,
    transcript: result.stt?.transcript || "",
    translations: result.translations.map((t) => ({
      language: t.targetLanguage,
      text: t.translatedText,
    })),
    ttsCount: result.ttsOutputs.length,
    timings: result.timings,
    error: result.error,
  });

  chunkLogger.info(
    {
      transcriptLen: result.stt?.transcript?.length || 0,
      translations: result.translations.length,
      ttsCount: result.ttsOutputs.length,
      totalMs: result.timings?.total || 0,
      error: result.error,
    },
    "Chunk pipeline completed"
  );

  const rtmpSnapshot = getStreamersSnapshot(userId);
  sendToUser(userId, {
    type: "SESSION_SNAPSHOT",
    ...sessionManager.getSnapshot(userId),
    rtmp: rtmpSnapshot,
  });
}

function sendToClient(ws: WebSocket | undefined, msg: Record<string, unknown>): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendToUser(userId: string, msg: Record<string, unknown>): void {
  sendToClient(activeSessions.get(userId), msg);
}

// ── Per-language RTMP streamer helpers ─────────────────────────────────────

function createLanguageStreamer(
  userId: string,
  languageId: string,
  configs: ChannelRTMPConfig[]
): RTMPStreamer | null {
  const ingestUrl = `rtmp://localhost:1935/live/${userId}`;
  const streamer = new RTMPStreamer();

  streamer.on("error", (err: Error) => {
    logger.error({ err: err.message, userId, languageId }, "RTMP streamer error");
    sendToUser(userId, {
      type: "RTMP_ERROR",
      error: err.message,
    });
  });

  streamer.on("stopped", () => {
    logger.info({ userId, languageId }, "RTMP stopped");
  });

  streamer.on("channel-error", (channelId: string, error: string) => {
    sendToUser(userId, {
      type: "RTMP_CHANNEL_ERROR",
      channelId,
      error,
    });
  });

  const started = streamer.start(configs, ingestUrl);
  if (started) {
    logger.info({ userId, languageId, destinations: configs.length }, "RTMP streamer started");
    return streamer;
  }

  logger.warn({ userId, languageId }, "RTMP streamer failed to start");
  streamer.stop();
  return null;
}

function buildConfigsByLanguage(channels: ChannelLeanDoc[]): Map<string, ChannelRTMPConfig[]> {
  const configsByLanguage = new Map<string, ChannelRTMPConfig[]>();
  for (const ch of channels) {
    if (!ch.rtmpUrl || !ch.rtmpKey) continue;
    let rtmpKey = ch.rtmpKey;
    if (rtmpKey.includes(":")) {
      const decrypted = decryptValue(rtmpKey);
      if (decrypted) rtmpKey = decrypted;
    }

    const config: ChannelRTMPConfig = {
      channelId: ch._id.toString(),
      languageId: ch.languageId,
      languageName: ch.languageName,
      rtmpUrl: ch.rtmpUrl,
      rtmpKey,
    };

    const group = configsByLanguage.get(config.languageId);
    if (group) group.push(config);
    else configsByLanguage.set(config.languageId, [config]);
  }
  return configsByLanguage;
}

function stopStreamersForUser(userId: string): void {
  const languageStreamers = activeStreamers.get(userId);
  if (languageStreamers) {
    for (const streamer of languageStreamers.values()) {
      streamer.stop();
    }
  }
  activeStreamers.delete(userId);
  activeStreamerConfigs.delete(userId);
}

function stopUserSession(userId: string, reason: string): void {
  disconnectGrace.cancel(userId);
  stopAudioExtraction(userId);
  stopStreamersForUser(userId);
  if (sessionManager.isActive(userId)) {
    const session = sessionManager.stopSession(userId);
    void saveSessionToDb(userId, session);
    pipelineQueue.clearState(userId);
    const ws = activeSessions.get(userId);
    sendToClient(ws, {
      type: "SESSION_STOPPED",
      reason,
      ...sessionManager.getSnapshot(userId),
    });
  }
}

function getStreamersSnapshot(userId: string): RTMPStreamerSnapshot {
  const languageStreamers = activeStreamers.get(userId);
  if (!languageStreamers || languageStreamers.size === 0) {
    return { active: false, channels: [] };
  }
  return mergeSnapshots(
    Array.from(languageStreamers.values()).map((streamer) => streamer.getSnapshot())
  );
}

/**
 * Mid-stream channel hot-reload (Phases 18 & 19):
 *  1. Immediately busts the 60s credential/channel cache so voice & pace edits apply on the next chunk.
 *  2. Diffs enabled RTMP channels against running per-language streamers: stops newly disabled
 *     languages and starts newly enabled ones without restarting active streamers or audio extraction.
 */
async function reloadChannelsForUser(userId: string): Promise<void> {
  return channelReloadRunner.run(userId, async () => {
    pipelineQueue.bustCache(userId);

    if (!sessionManager.isActive(userId)) {
      return;
    }

    const ws = activeSessions.get(userId);
    try {
      await connectToDatabase();
      const channels = (await Channel.find({
        clerkId: userId,
        enabled: true,
      }).lean()) as unknown as ChannelLeanDoc[];

      const newLanguages = channels.map((ch) => ch.languageId);
      sessionManager.updateActiveLanguages(userId, newLanguages);

      const desiredByLang = buildConfigsByLanguage(channels);
      let userStreamers = activeStreamers.get(userId);
      if (!userStreamers) {
        userStreamers = new Map<string, RTMPStreamer>();
        activeStreamers.set(userId, userStreamers);
      }
      let userConfigs = activeStreamerConfigs.get(userId);
      if (!userConfigs) {
        userConfigs = new Map<string, string>();
        activeStreamerConfigs.set(userId, userConfigs);
      }

      // Stop streamers for disabled or removed channels
      for (const [langId, streamer] of userStreamers.entries()) {
        if (!desiredByLang.has(langId)) {
          logger.info({ userId, langId }, "Stopping disabled channel streamer mid-stream");
          streamer.stop();
          userStreamers.delete(langId);
          userConfigs.delete(langId);
        }
      }

      // Start newly enabled channels, or restart ONLY a language whose RTMP config changed
      for (const [langId, configs] of desiredByLang.entries()) {
        const nextSig = buildChannelConfigSignature(configs);
        const existingStreamer = userStreamers.get(langId);
        const existingSig = userConfigs.get(langId);

        if (existingStreamer && existingSig === nextSig) {
          continue;
        }

        if (existingStreamer) {
          logger.info({ userId, langId }, "Restarting channel streamer after RTMP edit mid-stream");
          existingStreamer.stop();
          userStreamers.delete(langId);
          userConfigs.delete(langId);
        } else {
          logger.info({ userId, langId }, "Starting newly enabled channel streamer mid-stream");
        }

        const streamer = createLanguageStreamer(userId, langId, configs);
        if (streamer) {
          userStreamers.set(langId, streamer);
          userConfigs.set(langId, nextSig);
        }
      }

      if (userStreamers.size === 0) {
        activeStreamers.delete(userId);
        activeStreamerConfigs.delete(userId);
      }

      sendToClient(ws, {
        type: "SESSION_SNAPSHOT",
        ...sessionManager.getSnapshot(userId),
        rtmp: getStreamersSnapshot(userId),
      });
    } catch (err) {
      logger.error({ err, userId }, "Failed to hot-reload channels mid-stream");
    }
  });
}

registerChannelReloadHook(reloadChannelsForUser);

// ── Audio Extraction for Native RTMP ───────────────────────────────────────

function startAudioExtraction(userId: string): void {
  if (activeAudioExtractors.has(userId)) return;

  const modeConfig = getLatencyConfig(userLatencyModes.get(userId));
  logger.info({ userId, latencyMode: modeConfig.id, chunkMs: modeConfig.chunkDurationMs }, "Audio extraction starting");
  const rtmpUrl = `rtmp://localhost:1935/live/${userId}`;

  const sourcePref = userTranslationSources.get(userId) || "mic_only";
  let channelMapArgs = ["-ac", "1"]; // mixed
  if (sourcePref === "mic_only") {
    channelMapArgs = ["-af", "pan=mono|c0=c1"]; // Right channel
  } else if (sourcePref === "desktop_only") {
    channelMapArgs = ["-af", "pan=mono|c0=c0"]; // Left channel
  }

  const ffmpegExec = typeof ffmpegPath === "string" && ffmpegPath ? ffmpegPath : "ffmpeg";
  const ffmpeg = spawn(ffmpegExec, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    rtmpUrl,
    "-vn",
    "-f",
    "s16le",
    "-ar",
    "16000",
    ...channelMapArgs,
    "pipe:1",
  ]);

  let chunkBuffer = Buffer.alloc(0);
  const CHUNK_SIZE = getChunkBytes(modeConfig.chunkDurationMs);
  let nextCaptureTime = Date.now();

  ffmpeg.stdout.on("data", (data: Buffer) => {
    chunkBuffer = Buffer.concat([chunkBuffer, data]);
    while (chunkBuffer.length >= CHUNK_SIZE) {
      const chunk = chunkBuffer.subarray(0, CHUNK_SIZE);
      const captureTime = nextCaptureTime;
      nextCaptureTime += modeConfig.chunkDurationMs;
      chunkBuffer = chunkBuffer.subarray(CHUNK_SIZE);

      const vad = analyzeAudioChunk(chunk, modeConfig.chunkDurationMs);

      const ws = activeSessions.get(userId);
      sendToClient(ws, {
        type: "AUDIO_LEVEL",
        rms: Math.round(vad.rms),
        zcr: vad.zcr,
        vadStatus: vad.vadStatus,
        bufferPercent: Math.min(100, Math.round((chunkBuffer.length / CHUNK_SIZE) * 100)),
      });

      if (!vad.isSpeech) {
        continue;
      }

      const wavHeader = createWavHeader(chunk.length, 16000, 1, 16);
      const wavBuffer = Buffer.concat([wavHeader, chunk]);
      const audioBase64 = wavBuffer.toString("base64");
      processAudioChunk(userId, audioBase64, captureTime);
    }
  });

  ffmpeg.stderr.on("data", (data: Buffer) => {
    logger.error({ userId, error: data.toString() }, "Audio extraction error");
  });

  ffmpeg.on("close", (code) => {
    logger.info({ userId, code }, "Audio extraction stopped");
    activeAudioExtractors.delete(userId);
  });

  activeAudioExtractors.set(userId, ffmpeg);
}

function stopAudioExtraction(userId: string): void {
  const pendingTimer = audioReloadTimers.get(userId);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    audioReloadTimers.delete(userId);
  }
  const ffmpeg = activeAudioExtractors.get(userId);
  if (ffmpeg) {
    logger.info({ userId }, "Audio extraction stopping");
    ffmpeg.kill("SIGTERM");
    setTimeout(() => {
      try {
        ffmpeg.kill("SIGKILL");
      } catch {
        // already dead
      }
    }, 3000);
    activeAudioExtractors.delete(userId);
  }
}

function hotReloadAudioExtraction(userId: string): void {
  if (!activeAudioExtractors.has(userId) && !audioReloadTimers.has(userId)) return;
  logger.info({ userId }, "Audio extraction hot-reload");
  stopAudioExtraction(userId);
  const timer = setTimeout(() => {
    audioReloadTimers.delete(userId);
    if (sessionManager.isActive(userId) && activeIngests.has(userId)) {
      startAudioExtraction(userId);
    }
  }, 1000);
  audioReloadTimers.set(userId, timer);
}

// ── NMS Event Helpers ──────────────────────────────────────────────────────

type NMSSessionLike = {
  id?: string;
  streamName?: string;
  streamPath?: string;
  client?: { streamName?: string };
};

function extractStreamKey(args: unknown[]): string {
  const arg0 = args[0] as string | NMSSessionLike | undefined;
  const arg1 = args[1] as string | NMSSessionLike | undefined;

  if (typeof arg1 === "string") return arg1.split("/").pop() || "";
  if (typeof arg0 === "string") return arg0;
  if (arg1 && typeof arg1 === "object" && typeof arg1.streamPath === "string") {
    return arg1.streamPath.split("/").pop() || "";
  }
  if (arg0 && typeof arg0 === "object") {
    if (arg0.streamName) return arg0.streamName;
    if (arg0.client?.streamName) return arg0.client.streamName;
    if (typeof arg0.id === "string") return arg0.id;
  }
  return "";
}

// ── Server Setup ───────────────────────────────────────────────────────────

app.prepare().then(() => {
  const server = createServer(async (req, res) => {
    try {
      const parsedUrl = parse(req.url!, true);
      await handle(req, res, parsedUrl);
    } catch (err) {
      logger.error({ err, url: req.url }, "Request handler error");
      res.statusCode = 500;
      res.end("internal server error");
    }
  });

  // ── RTMP Ingest Server Setup ──
  const nmsConfig = {
    rtmp: {
      port: 1935,
      chunk_size: 60000,
      gop_cache: true,
      ping: 30,
      ping_timeout: 60,
    },
  };
  const nms = new NodeMediaServer(nmsConfig);
  nms.run();

  nms.on("postPublish", (...args: unknown[]) => {
    logger.debug({ argCount: args.length, argTypes: args.map((a) => typeof a) }, "postPublish event");
    const streamKey = extractStreamKey(args);
    logger.debug({ streamKey }, "Extracted stream key");
    const userId = streamKey;
    if (userId) {
      const ws = activeSessions.get(userId);
      if (!ws) {
        logger.warn({ userId }, "RTMP publish rejected: no authenticated dashboard session for this stream key");
        return;
      }
      activeIngests.add(userId);
      void handleGoLive(userId, ws);
    }
  });

  nms.on("donePublish", (...args: unknown[]) => {
    const streamKey = extractStreamKey(args);
    logger.debug({ streamKey }, "donePublish event");
    const userId = streamKey;
    if (userId) {
      activeIngests.delete(userId);
      stopUserSession(userId, "OBS stream ended");
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 * 1024 * 1024 });

  server.on("upgrade", async (req, socket, head) => {
    const { pathname } = parse(req.url || "/", true);

    if (pathname === "/ws/relay") {
      const origin = req.headers.origin;
      const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",") || [
        "http://localhost:3000",
        "https://localhost:3000",
      ];
      if (origin && !allowedOrigins.includes(origin)) {
        logger.warn({ origin }, "WebSocket rejected: disallowed origin");
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }

      try {
        const protocols = req.headers["sec-websocket-protocol"];
        const protocolList = Array.isArray(protocols)
          ? protocols
          : protocols?.split(",").map((p: string) => p.trim()) || [];

        const sessionToken = protocolList.find(
          (p: string) => p !== "vaani-relay-v1" && p.includes(".")
        );

        if (!sessionToken || !process.env.CLERK_SECRET_KEY) {
          logger.warn("WebSocket auth missing");
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }

        try {
          const payload = await verifyToken(sessionToken, {
            secretKey: process.env.CLERK_SECRET_KEY,
            audience: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
          });

          if (!payload) {
            logger.warn("WebSocket invalid session token");
            socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
            socket.destroy();
            return;
          }

          const userId = typeof payload.sub === "string" ? payload.sub : String(payload.sub);

          wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit("connection", ws, req, userId);
          });
        } catch (authError) {
          logger.error({ err: authError }, "WebSocket auth error");
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
        }
      } catch (err) {
        logger.error({ err }, "Upgrade handler exception");
        socket.destroy();
      }
    }
  });

  wss.on("connection", async (ws: WebSocket, _req: IncomingMessage, userId: string) => {
    disconnectGrace.cancel(userId);
    const prevWs = activeSessions.get(userId);
    if (prevWs && prevWs !== ws && prevWs.readyState === WebSocket.OPEN) {
      prevWs.close(1000, "REPLACED_BY_NEW_SESSION");
    }
    activeSessions.set(userId, ws);
    logger.info({ userId }, "WS connected");

    try {
      await connectToDatabase();
      const user = await User.findOne({ clerkId: userId }).lean();

      if (user && user.obsHost) {
        const password = decryptValue(user.obsPasswordEnc) || "";
        ws.send(
          JSON.stringify({
            type: "OBS_CREDENTIALS",
            host: user.obsHost,
            port: user.obsPort,
            password,
          })
        );
      }

      if (sessionManager.isActive(userId)) {
        const rtmpSnap = getStreamersSnapshot(userId);
        sendToClient(ws, {
          type: "SESSION_SNAPSHOT",
          ...sessionManager.getSnapshot(userId),
          rtmp: rtmpSnap,
        });
      }
    } catch (e) {
      logger.error({ err: e, userId }, "Failed to fetch OBS credentials");
    }

    const pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "PING" }));
      }
    }, 30000);

    let lastPong = Date.now();

    const pongCheckInterval = setInterval(() => {
      if (Date.now() - lastPong > 45000) {
        logger.warn({ userId }, "PONG timeout");
        ws.close(1001, "PONG_TIMEOUT");
      }
    }, 5000);

    const snapshotInterval = setInterval(() => {
      if (sessionManager.isActive(userId) && ws.readyState === WebSocket.OPEN) {
        const rtmpSnap = getStreamersSnapshot(userId);
        sendToClient(ws, {
          type: "SESSION_SNAPSHOT",
          ...sessionManager.getSnapshot(userId),
          rtmp: rtmpSnap,
        });
      }
    }, 1000);

    ws.on("message", (rawMsg: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
      if (isBinary) {
        if (sessionManager.isActive(userId)) {
          const buf = Buffer.isBuffer(rawMsg)
            ? rawMsg
            : Array.isArray(rawMsg)
            ? Buffer.concat(rawMsg)
            : Buffer.from(rawMsg);
          processAudioChunk(userId, buf.toString("base64"), Date.now());
        }
        return;
      }

      try {
        const msg = JSON.parse(rawMsg.toString()) as Record<string, unknown>;

        if (msg.type === "PONG") {
          lastPong = Date.now();
        } else if (msg.type === "OBS_CONNECTED") {
          activeObsStatus.set(userId, { obsConnected: true, lastSeen: Date.now() });
          logger.info({ userId }, "OBS connected");
        } else if (msg.type === "OBS_DISCONNECTED") {
          activeObsStatus.set(userId, { obsConnected: false, lastSeen: Date.now() });
          logger.info({ userId, reason: msg.reason }, "OBS disconnected");

          if (sessionManager.isActive(userId)) {
            stopUserSession(userId, "OBS disconnected");
            logger.info({ userId, reason: "OBS disconnected" }, "Session auto-stopped");
          }
        } else if (msg.type === "GO_LIVE") {
          logger.info({ userId }, "GO_LIVE requested");
          void handleGoLive(userId, ws);
        } else if (msg.type === "STOP_STREAM") {
          logger.info({ userId }, "STOP_STREAM requested");
          stopUserSession(userId, "User stopped");
        } else if (msg.type === "AUDIO_CHUNK") {
          if (sessionManager.isActive(userId) && typeof msg.audio === "string") {
            processAudioChunk(userId, msg.audio, Date.now());
          }
        } else if (msg.type === "OBS_EVENT") {
          logger.debug({ userId, event: msg.event }, "OBS event");
        } else if (msg.type === "SET_TRANSLATION_SOURCE" && typeof msg.source === "string") {
          const changed = shouldHotReloadAudio(
            userTranslationSources.get(userId),
            msg.source,
            "mic_only"
          );
          userTranslationSources.set(userId, msg.source);
          if (changed) {
            logger.info({ userId, source: msg.source }, "Translation source set");
            hotReloadAudioExtraction(userId);
          }
        } else if (msg.type === "SET_TTS_SETTINGS") {
          const speaker = typeof msg.speaker === "string" ? msg.speaker : "shubh";
          const pace = typeof msg.pace === "number" ? msg.pace : 1.0;
          const sourceLang = typeof msg.sourceLang === "string" ? msg.sourceLang : "auto";
          logger.debug({ userId, speaker, pace, sourceLang }, "TTS settings set");
          userTTSSettings.set(userId, { speaker, pace, sourceLang });
        } else if (msg.type === "SET_LATENCY_MODE" && isValidLatencyMode(msg.mode)) {
          const changed = shouldHotReloadAudio(
            userLatencyModes.get(userId),
            msg.mode,
            DEFAULT_LATENCY_MODE
          );
          userLatencyModes.set(userId, msg.mode);
          sessionManager.setLatencyMode(userId, msg.mode);
          if (changed) {
            logger.info({ userId, mode: msg.mode }, "Latency mode set");
            hotReloadAudioExtraction(userId);
            if (sessionManager.isActive(userId)) {
              sendToClient(ws, {
                type: "SESSION_SNAPSHOT",
                ...sessionManager.getSnapshot(userId),
                rtmp: getStreamersSnapshot(userId),
              });
            }
          }
        } else if (msg.type === "RELOAD_CHANNELS") {
          void reloadChannelsForUser(userId);
        }
      } catch (err) {
        logger.debug({ err, userId }, "Ignored invalid WebSocket JSON payload");
      }
    });

    ws.on("close", () => {
      logger.info({ userId }, "WS closed");
      clearInterval(pingInterval);
      clearInterval(pongCheckInterval);
      clearInterval(snapshotInterval);

      // Ignore close events from a superseded socket
      if (activeSessions.get(userId) !== ws) {
        return;
      }
      activeSessions.delete(userId);

      // Give the client a grace window to reconnect & recover via SESSION_SNAPSHOT
      if (
        sessionManager.isActive(userId) ||
        activeStreamers.has(userId) ||
        activeAudioExtractors.has(userId)
      ) {
        disconnectGrace.schedule(userId, WS_DISCONNECT_GRACE_MS, () => {
          if (!activeSessions.has(userId) && sessionManager.isActive(userId)) {
            logger.info({ userId }, "WS reconnect grace expired — stopping active session");
            stopUserSession(userId, "Dashboard disconnected");
          }
        });
      }
    });

    ws.on("error", (err: Error) => {
      logger.error({ err, userId }, "WS error");
    });
  });

  server.listen(port, () => {
    logger.info({ hostname, port }, "Server ready");
  });

  // ── Periodic Stale State Cleanup ──────────────────────────────────────────
  const STALE_TTL_MS = 60 * 60 * 1000; // 1 hour
  const CLEANUP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
  const staleCleanupInterval = setInterval(() => {
    for (const [userId, ws] of activeSessions.entries()) {
      if (ws.readyState !== WebSocket.OPEN) {
        activeSessions.delete(userId);
        logger.debug({ userId }, "Cleaned up stale session");
      }
    }
    for (const [userId] of activeStreamers.entries()) {
      if (!sessionManager.isActive(userId)) {
        stopStreamersForUser(userId);
        logger.debug({ userId }, "Cleaned up stale streamer");
      }
    }
    pipelineQueue.pruneStale(STALE_TTL_MS);
  }, CLEANUP_INTERVAL_MS);
  staleCleanupInterval.unref();

  // ── Graceful Shutdown ──────────────────────────────────────────────────────
  let shuttingDown = false;
  async function gracefulShutdown(): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("Graceful shutdown initiated");

    const forceTimer = setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    disconnectGrace.clearAll();

    // 1. Stop all active RTMP streamers
    for (const [userId] of activeStreamers.entries()) {
      logger.info({ userId }, "Stopping RTMP streamers");
      stopStreamersForUser(userId);
    }

    // 2. Stop all active audio extractors
    for (const [userId] of activeAudioExtractors.entries()) {
      logger.info({ userId }, "Stopping audio extractor");
      stopAudioExtraction(userId);
    }

    // 3. Persist any active sessions (including temporarily disconnected ones) and notify open WS clients
    const savePromises: Array<Promise<void>> = [];
    const { activeUserIds } = sessionManager.getActiveSessionsSummary();
    for (const userId of activeUserIds) {
      const stopped = sessionManager.stopSession(userId);
      savePromises.push(saveSessionToDb(userId, stopped));
      const ws = activeSessions.get(userId);
      sendToClient(ws, {
        type: "SESSION_STOPPED",
        reason: "Server shutting down",
        ...sessionManager.getSnapshot(userId),
      });
    }
    await Promise.allSettled(savePromises);

    // 4. Stop Node Media Server
    if (nms) {
      logger.info("Stopping NMS");
      try {
        const nmsAny = nms as unknown as { stop?: () => void; close?: () => void };
        if (typeof nmsAny.stop === "function") {
          nmsAny.stop();
        } else if (typeof nmsAny.close === "function") {
          nmsAny.close();
        }
      } catch {
        // NMS v4 doesn't always expose a clean stop method
      }
    }

    // 5. Close WS and HTTP servers
    wss.close(() => {
      server.close(() => {
        logger.info("Servers closed");
        process.exit(0);
      });
    });
  }

  process.on("SIGTERM", () => void gracefulShutdown());
  process.on("SIGINT", () => void gracefulShutdown());
});

// ── Go Live Handler ────────────────────────────────────────────────────────

async function handleGoLive(userId: string, ws?: WebSocket): Promise<void> {
  return goLiveRunner.run(userId, async () => {
    try {
      if (activeStreamers.has(userId)) {
        logger.warn({ userId }, "handleGoLive: stopping existing streamers before restart");
        stopStreamersForUser(userId);
      }
      stopAudioExtraction(userId);
      if (sessionManager.isActive(userId)) {
        const prevSession = sessionManager.stopSession(userId);
        void saveSessionToDb(userId, prevSession);
        pipelineQueue.clearState(userId);
      }

      await connectToDatabase();

      const user = await User.findOne({ clerkId: userId }).lean();
      if (!user?.sarvamKeyEnc) {
        sendToClient(ws, {
          type: "GO_LIVE_ERROR",
          error: "No Sarvam API key configured. Add one in Settings.",
        });
        return;
      }

      const channels = (await Channel.find({
        clerkId: userId,
        enabled: true,
      }).lean()) as unknown as ChannelLeanDoc[];

      if (channels.length === 0) {
        sendToClient(ws, {
          type: "GO_LIVE_ERROR",
          error: "No enabled channels. Enable at least one language in Channels.",
        });
        return;
      }

      const languages = channels.map((ch) => ch.languageId);
      const configsByLanguage = buildConfigsByLanguage(channels);

      if (configsByLanguage.size > 0) {
        const languageStreamers = new Map<string, RTMPStreamer>();
        const configSignatures = new Map<string, string>();

        for (const [languageId, configs] of configsByLanguage) {
          const streamer = createLanguageStreamer(userId, languageId, configs);
          if (streamer) {
            languageStreamers.set(languageId, streamer);
            configSignatures.set(languageId, buildChannelConfigSignature(configs));
          }
        }

        if (languageStreamers.size > 0) {
          activeStreamers.set(userId, languageStreamers);
          activeStreamerConfigs.set(userId, configSignatures);
          sessionManager.updateStage(userId, "stream", "active", "Connecting...");
        } else {
          sessionManager.updateStage(userId, "stream", "error", "FFmpeg failed");
        }
      } else {
        logger.info({ userId }, "Pipeline-only mode");
        sessionManager.updateStage(userId, "stream", "idle", "No RTMP");
      }

      const mode = userLatencyModes.get(userId) ?? DEFAULT_LATENCY_MODE;
      sessionManager.startSession(userId, languages, mode);

      if (activeIngests.has(userId)) {
        startAudioExtraction(userId);
      }

      const rtmpSnap = getStreamersSnapshot(userId);
      sendToClient(ws, {
        type: "SESSION_STARTED",
        languages,
        ...sessionManager.getSnapshot(userId),
        rtmp: rtmpSnap,
      });

      logger.info({ userId, languages: languages.join(", "), latencyMode: mode }, "Session started");
    } catch (err) {
      logger.error({ err, userId }, "GO_LIVE failed");
      sendToClient(ws, {
        type: "GO_LIVE_ERROR",
        error: "Failed to start session. Please try again.",
      });
    }
  });
}
