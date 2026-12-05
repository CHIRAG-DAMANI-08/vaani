import OBSWebSocket from "obs-websocket-js";
import type { SessionSnapshot } from "./stream-session";
import { logger } from "./logger";
import {
  DEFAULT_LATENCY_MODE,
  isValidLatencyMode,
  type LatencyMode,
} from "./latency-mode";
import { DEFAULT_SPEAKER, clampPace, normalizeSpeaker } from "./tts-config";

export type RTMPChannelStatus = {
  channelId: string;
  languageId: string;
  status: "connecting" | "live" | "error" | "stopped";
  error?: string;
};

export type RTMPSnapshot = {
  active: boolean;
  channels: RTMPChannelStatus[];
};

type ConnectionState = "connected" | "disconnected" | "reconnecting" | "unconfigured";
export type RelayConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export type PipelineUpdate = {
  stage: string;
  status: string;
  data?: Record<string, unknown>;
};

export type PipelineResult = {
  transcript: string;
  translations: { language: string; text: string }[];
  ttsCount: number;
  timings: { stt: number; translate: number; tts: number; total: number };
  error: string | null;
};

export type AudioLevel = {
  rms: number;
  zcr: number;
  vadStatus: "speech" | "silent" | "noise";
  bufferPercent: number;
};

type ClerkWindow = Window & {
  Clerk?: {
    session?: {
      getToken?: () => Promise<string | null>;
    };
  };
};

class OBSRelayManager {
  private static instance: OBSRelayManager;
  private relayWs: WebSocket | null = null;
  private obsClient: OBSWebSocket = new OBSWebSocket();
  private credentials: { host: string; port: number; password?: string } | null = null;

  private retryCount = 0;
  private maxObsRetries = 5;
  private backoffDelays = [2000, 4000, 8000, 16000, 30000];
  private retryTimeout: NodeJS.Timeout | null = null;

  private relayRetryCount = 0;
  private relayRetryTimeout: NodeJS.Timeout | null = null;
  private intentionalClose = false;

  public state: ConnectionState = "unconfigured";
  public relayState: RelayConnectionState = "disconnected";
  private listeners: Set<(state: ConnectionState) => void> = new Set();
  private relayStateListeners: Set<(state: RelayConnectionState) => void> = new Set();

  // ── Streaming state ──
  private _isStreaming = false;
  private streamListeners: Set<(streaming: boolean) => void> = new Set();

  // ── Session snapshot ──
  private _sessionSnapshot: SessionSnapshot | null = null;
  private _rtmpSnapshot: RTMPSnapshot | null = null;
  private _translationSource = "mic_only";
  private _latencyMode: LatencyMode = DEFAULT_LATENCY_MODE;
  private snapshotListeners: Set<(snapshot: SessionSnapshot) => void> = new Set();

  // ── Pipeline events ──
  private pipelineListeners: Set<(update: PipelineUpdate) => void> = new Set();
  private pipelineResultListeners: Set<(result: PipelineResult) => void> = new Set();
  private errorListeners: Set<(error: string) => void> = new Set();

  // ── RTMP status ──
  private rtmpListeners: Set<(snapshot: RTMPSnapshot) => void> = new Set();

  // ── Audio level ──
  private _audioLevel: AudioLevel = { rms: 0, zcr: 0, vadStatus: "silent", bufferPercent: 0 };
  private audioLevelListeners: Set<(level: AudioLevel) => void> = new Set();

  private isConnectingOBS = false;

  private constructor() {}

  public static getInstance(): OBSRelayManager {
    if (!OBSRelayManager.instance) {
      OBSRelayManager.instance = new OBSRelayManager();
    }
    return OBSRelayManager.instance;
  }

  // ── Subscriptions ──

  public subscribe(listener: (state: ConnectionState) => void) {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  public subscribeRelayState(listener: (state: RelayConnectionState) => void) {
    this.relayStateListeners.add(listener);
    listener(this.relayState);
    return () => this.relayStateListeners.delete(listener);
  }

  public subscribeStreaming(listener: (streaming: boolean) => void) {
    this.streamListeners.add(listener);
    listener(this._isStreaming);
    return () => this.streamListeners.delete(listener);
  }

  public subscribeSnapshot(listener: (snapshot: SessionSnapshot) => void) {
    this.snapshotListeners.add(listener);
    if (this._sessionSnapshot) listener(this._sessionSnapshot);
    return () => this.snapshotListeners.delete(listener);
  }

  public subscribePipelineUpdates(listener: (update: PipelineUpdate) => void) {
    this.pipelineListeners.add(listener);
    return () => this.pipelineListeners.delete(listener);
  }

  public subscribePipelineResults(listener: (result: PipelineResult) => void) {
    this.pipelineResultListeners.add(listener);
    return () => this.pipelineResultListeners.delete(listener);
  }

  public subscribeErrors(listener: (error: string) => void) {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  public subscribeRTMP(listener: (snapshot: RTMPSnapshot) => void) {
    this.rtmpListeners.add(listener);
    if (this._rtmpSnapshot) listener(this._rtmpSnapshot);
    return () => this.rtmpListeners.delete(listener);
  }

  public subscribeAudioLevel(listener: (level: AudioLevel) => void) {
    this.audioLevelListeners.add(listener);
    return () => this.audioLevelListeners.delete(listener);
  }

  // ── Getters ──

  get isStreaming() {
    return this._isStreaming;
  }
  get sessionSnapshot() {
    return this._sessionSnapshot;
  }
  get rtmpSnapshot() {
    return this._rtmpSnapshot;
  }
  get translationSource() {
    return this._translationSource;
  }
  get latencyMode() {
    return this._latencyMode;
  }
  get audioLevel() {
    return this._audioLevel;
  }

  // ── Notifications ──

  private notify() {
    this.listeners.forEach((l) => l(this.state));
  }

  private setState(newState: ConnectionState) {
    if (this.state !== newState) {
      this.state = newState;
      this.notify();
    }
  }

  private setRelayState(newState: RelayConnectionState) {
    if (this.relayState !== newState) {
      this.relayState = newState;
      this.relayStateListeners.forEach((l) => l(newState));
    }
  }

  private setStreaming(streaming: boolean) {
    if (this._isStreaming !== streaming) {
      this._isStreaming = streaming;
      this.streamListeners.forEach((l) => l(streaming));
    }
  }

  private syncPreferencesToRelay() {
    try {
      const rawSpeaker = localStorage.getItem("vaani_tts_speaker");
      const speaker = normalizeSpeaker(rawSpeaker) ?? DEFAULT_SPEAKER;
      if (rawSpeaker && speaker !== rawSpeaker) {
        localStorage.setItem("vaani_tts_speaker", speaker);
      }
      const rawPace = parseFloat(localStorage.getItem("vaani_tts_pace") || "1.0");
      const pace = clampPace(Number.isFinite(rawPace) ? rawPace : 1.0);
      const sourceLang = localStorage.getItem("vaani_source_lang") || "auto";
      this.setTTSSettings({ speaker, pace, sourceLang });

      const savedLatency = localStorage.getItem("vaani_latency_mode");
      if (savedLatency && isValidLatencyMode(savedLatency)) {
        this._latencyMode = savedLatency;
      }
      this.notifyRelay({ type: "SET_LATENCY_MODE", mode: this._latencyMode });

      const savedSource = localStorage.getItem("vaani_translation_source");
      if (
        savedSource === "mic_only" ||
        savedSource === "desktop_only" ||
        savedSource === "mixed"
      ) {
        this._translationSource = savedSource;
      }
      if (this._translationSource) {
        this.notifyRelay({ type: "SET_TRANSLATION_SOURCE", source: this._translationSource });
      }
    } catch (e) {
      logger.debug({ err: e }, "Preferences sync failed");
    }
  }

  // ── Relay WebSocket ──

  public async initRelay() {
    if (
      this.relayWs &&
      (this.relayWs.readyState === WebSocket.OPEN ||
        this.relayWs.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.intentionalClose = false;
    this.setRelayState(this.relayRetryCount > 0 ? "reconnecting" : "connecting");

    let sessionToken = "";
    try {
      const clerkWin = window as ClerkWindow;
      if (clerkWin.Clerk?.session?.getToken) {
        sessionToken = (await clerkWin.Clerk.session.getToken()) || "";
      }
    } catch (e) {
      logger.warn({ err: e }, "Could not get Clerk session token");
    }

    if (!sessionToken) {
      logger.debug("Clerk session not ready, retrying initRelay");
      if (this.relayRetryTimeout) clearTimeout(this.relayRetryTimeout);
      this.relayRetryTimeout = setTimeout(() => void this.initRelay(), 500);
      return;
    }

    const host = window.location.host;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const protocols = [sessionToken, "vaani-relay-v1"];

    this.relayWs = new WebSocket(`${protocol}//${host}/ws/relay`, protocols);

    this.relayWs.onopen = () => {
      logger.info("Relay WS connected");
      this.relayRetryCount = 0;
      this.setRelayState("connected");
      this.syncPreferencesToRelay();
    };

    this.relayWs.onmessage = (event: MessageEvent<string>) => {
      try {
        const msg = JSON.parse(event.data) as Record<string, unknown>;

        if (msg.type === "PING") {
          this.relayWs?.send(JSON.stringify({ type: "PONG" }));
          this.syncPreferencesToRelay();
        } else if (msg.type === "OBS_CREDENTIALS") {
          this.credentials = {
            host: String(msg.host || ""),
            port: Number(msg.port || 4455),
            password: typeof msg.password === "string" ? msg.password : undefined,
          };
          void this.connectOBS();
        } else if (msg.type === "CLOSE") {
          this.cleanup();
        } else if (msg.type === "SESSION_STARTED") {
          const snap = msg as unknown as SessionSnapshot & { rtmp?: RTMPSnapshot };
          this.setStreaming(true);
          this._sessionSnapshot = snap;
          this.snapshotListeners.forEach((l) => l(snap));
          if (snap.rtmp) {
            this._rtmpSnapshot = snap.rtmp;
            this.rtmpListeners.forEach((l) => l(snap.rtmp!));
          }
        } else if (msg.type === "SESSION_STOPPED") {
          const snap = msg as unknown as SessionSnapshot;
          this.setStreaming(false);
          this._sessionSnapshot = snap;
          this.snapshotListeners.forEach((l) => l(snap));
          this._rtmpSnapshot = { active: false, channels: [] };
          this.rtmpListeners.forEach((l) => l(this._rtmpSnapshot!));
        } else if (msg.type === "SESSION_SNAPSHOT") {
          const snap = msg as unknown as SessionSnapshot & { rtmp?: RTMPSnapshot };
          if (typeof snap.active === "boolean") {
            this.setStreaming(snap.active);
          }
          if (snap.stats?.latencyMode && isValidLatencyMode(snap.stats.latencyMode)) {
            this._latencyMode = snap.stats.latencyMode;
          }
          this._sessionSnapshot = snap;
          this.snapshotListeners.forEach((l) => l(snap));
          if (snap.rtmp) {
            this._rtmpSnapshot = snap.rtmp;
            this.rtmpListeners.forEach((l) => l(snap.rtmp!));
          }
        } else if (msg.type === "PIPELINE_STAGE_UPDATE") {
          const update = msg as unknown as PipelineUpdate;
          this.pipelineListeners.forEach((l) => l(update));
        } else if (msg.type === "PIPELINE_RESULT") {
          const result = msg as unknown as PipelineResult;
          this.pipelineResultListeners.forEach((l) => l(result));
        } else if (msg.type === "PIPELINE_ERROR") {
          this.errorListeners.forEach((l) => l(String(msg.error || "Pipeline error")));
        } else if (msg.type === "GO_LIVE_ERROR") {
          this.setStreaming(false);
          this.errorListeners.forEach((l) => l(String(msg.error || "Go Live failed")));
        } else if (msg.type === "RTMP_ERROR") {
          this.errorListeners.forEach((l) => l(`RTMP: ${String(msg.error || "Error")}`));
        } else if (msg.type === "RTMP_CHANNEL_ERROR") {
          this.errorListeners.forEach((l) =>
            l(`RTMP Channel ${String(msg.channelId || "")}: ${String(msg.error || "Error")}`)
          );
        } else if (msg.type === "AUDIO_LEVEL") {
          this._audioLevel = {
            rms: Number(msg.rms || 0),
            zcr: Number(msg.zcr || 0),
            vadStatus:
              msg.vadStatus === "speech" || msg.vadStatus === "noise" ? msg.vadStatus : "silent",
            bufferPercent: Number(msg.bufferPercent || 0),
          };
          this.audioLevelListeners.forEach((l) => l(this._audioLevel));
        }
      } catch (e) {
        logger.error({ err: e }, "Relay WS message error");
      }
    };

    this.relayWs.onclose = () => {
      this.relayWs = null;
      logger.info("Relay WS closed");

      if (this.intentionalClose) {
        this.setRelayState("disconnected");
        return;
      }

      const baseDelay =
        this.backoffDelays[Math.min(this.relayRetryCount, this.backoffDelays.length - 1)] ||
        30000;
      const jitter = Math.round(Math.random() * 500);
      const delay = baseDelay + jitter;
      this.relayRetryCount++;
      this.setRelayState("reconnecting");
      logger.info({ delay, attempt: this.relayRetryCount }, "Retrying relay connection");
      if (this.relayRetryTimeout) clearTimeout(this.relayRetryTimeout);
      this.relayRetryTimeout = setTimeout(() => void this.initRelay(), delay);
    };
  }

  // ── OBS Connection ──

  private async connectOBS() {
    if (!this.credentials || this.isConnectingOBS) return;
    this.isConnectingOBS = true;
    this.setState("reconnecting");

    try {
      if (this.obsClient) {
        try {
          await this.obsClient.disconnect();
        } catch (e) {
          logger.debug({ err: e }, "OBS disconnect during reconnect failed");
        }
      }

      await this.obsClient.connect(
        `ws://${this.credentials.host}:${this.credentials.port}`,
        this.credentials.password
      );

      this.isConnectingOBS = false;
      this.retryCount = 0;
      this.setState("connected");
      this.notifyRelay({ type: "OBS_CONNECTED" });

      this.obsClient.once("ConnectionClosed", () => this.handleOBSDisconnect("CONNECTION_LOST"));
      this.obsClient.once("ConnectionError", () => this.handleOBSDisconnect("CONNECTION_ERROR"));
    } catch (err: unknown) {
      this.isConnectingOBS = false;
      let reason = "CONNECTION_ERROR";
      if (typeof err === "object" && err !== null && "code" in err && err.code === 4009) {
        reason = "AUTH_FAILED";
      }
      this.handleOBSDisconnect(reason);
    }
  }

  private handleOBSDisconnect(reason: string) {
    if (this.state === "unconfigured") return;
    this.setState("disconnected");
    this.notifyRelay({ type: "OBS_DISCONNECTED", reason });

    if (this.retryCount < this.maxObsRetries) {
      this.setState("reconnecting");
      const delay = this.backoffDelays[this.retryCount];
      this.retryCount++;
      if (this.retryTimeout) clearTimeout(this.retryTimeout);
      this.retryTimeout = setTimeout(() => void this.connectOBS(), delay);
    }
  }

  public retryNow() {
    this.retryCount = 0;
    if (this.retryTimeout) clearTimeout(this.retryTimeout);
    void this.connectOBS();
  }

  // ── Go Live / Stop Stream ──

  public stopStream() {
    if (!this.relayWs || this.relayWs.readyState !== WebSocket.OPEN) return;
    this.relayWs.send(JSON.stringify({ type: "STOP_STREAM" }));
  }

  // ── Relay Communication ──

  public setTranslationSource(source: string) {
    this._translationSource = source;
    try {
      localStorage.setItem("vaani_translation_source", source);
    } catch {
      // ignore storage errors
    }
    this.notifyRelay({ type: "SET_TRANSLATION_SOURCE", source });
  }

  public setTTSSettings(settings: { speaker: string; pace: number; sourceLang: string }) {
    this.notifyRelay({ type: "SET_TTS_SETTINGS", ...settings });
  }

  public setLatencyMode(mode: LatencyMode) {
    this._latencyMode = mode;
    try {
      localStorage.setItem("vaani_latency_mode", mode);
    } catch {
      // ignore storage errors
    }
    this.notifyRelay({ type: "SET_LATENCY_MODE", mode });
  }

  public reloadChannels() {
    this.notifyRelay({ type: "RELOAD_CHANNELS" });
  }

  private notifyRelay(msg: Record<string, unknown>) {
    if (this.relayWs && this.relayWs.readyState === WebSocket.OPEN) {
      this.relayWs.send(JSON.stringify(msg));
    }
  }

  public cleanup() {
    this.intentionalClose = true;
    this.credentials = null;
    this.setState("unconfigured");
    this.setRelayState("disconnected");
    if (this.retryTimeout) clearTimeout(this.retryTimeout);
    if (this.relayRetryTimeout) clearTimeout(this.relayRetryTimeout);
    if (this.obsClient) {
      try {
        void this.obsClient.disconnect();
      } catch (e) {
        logger.debug({ err: e }, "Cleanup OBS disconnect failed");
      }
    }
    if (this.relayWs) {
      this.relayWs.close();
      this.relayWs = null;
    }
  }
}

export const obsRelayManager = OBSRelayManager.getInstance();
