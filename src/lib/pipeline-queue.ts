/**
 * Per-user serial pipeline queue & credential/channel cache with epoch-based
 * cancellation, configVersion cache-busting, and time-bounded backpressure.
 */

export type QueuedChunk = {
  audioBase64: string;
  seq: number;
  captureTime: number;
};

export type CachedChannelConfig = {
  languageId: string;
  ttsSpeaker: string | null;
  ttsPace: number | null;
};

export type UserPipelineState = {
  queue: QueuedChunk[];
  processing: boolean;
  nextSeq: number;
  cachedApiKey: string | null;
  cachedChannels: CachedChannelConfig[] | null;
  cacheTimestamp: number;
  /** Bumped on session clear/restart so stale drain loops exit immediately */
  epoch: number;
  /** Bumped on channel/voice/pace edit so 60s cache is bypassed mid-stream */
  configVersion: number;
  /** Recorded configVersion when cache was populated */
  cachedConfigVersion: number;
  /** Total chunks dropped due to queue saturation during the current session */
  droppedChunks: number;
};

export const CACHE_TTL_MS = 60_000;

export class PipelineQueueManager {
  private states = new Map<string, UserPipelineState>();

  getState(userId: string): UserPipelineState {
    let state = this.states.get(userId);
    if (!state) {
      state = {
        queue: [],
        processing: false,
        nextSeq: 0,
        cachedApiKey: null,
        cachedChannels: null,
        cacheTimestamp: 0,
        epoch: 0,
        configVersion: 0,
        cachedConfigVersion: -1,
        droppedChunks: 0,
      };
      this.states.set(userId, state);
    }
    return state;
  }

  clearState(userId: string): UserPipelineState {
    const cur = this.states.get(userId);
    const next: UserPipelineState = {
      queue: [],
      processing: false,
      nextSeq: 0,
      cachedApiKey: null,
      cachedChannels: null,
      cacheTimestamp: 0,
      epoch: cur ? cur.epoch + 1 : 0,
      configVersion: cur ? cur.configVersion + 1 : 0,
      cachedConfigVersion: -1,
      droppedChunks: 0,
    };
    this.states.set(userId, next);
    return next;
  }

  currentEpochOf(userId: string): number {
    return this.states.get(userId)?.epoch ?? -1;
  }

  /** Bust the 60s credential/channel cache immediately on config change (VOICE-05). */
  bustCache(userId: string): void {
    const state = this.getState(userId);
    state.configVersion += 1;
    state.cachedChannels = null;
    state.cacheTimestamp = 0;
  }

  isCacheFresh(state: UserPipelineState, now = Date.now()): boolean {
    return Boolean(
      state.cachedApiKey &&
        state.cachedChannels &&
        state.cachedConfigVersion === state.configVersion &&
        now - state.cacheTimestamp < CACHE_TTL_MS
    );
  }

  setCache(
    userId: string,
    apiKey: string,
    channels: CachedChannelConfig[],
    now = Date.now()
  ): void {
    const state = this.getState(userId);
    state.cachedApiKey = apiKey;
    state.cachedChannels = channels;
    state.cacheTimestamp = now;
    state.cachedConfigVersion = state.configVersion;
  }

  enqueue(
    userId: string,
    audioBase64: string,
    captureTime: number,
    maxQueueChunks: number
  ): { seq: number; dropped?: QueuedChunk; droppedTotal: number } {
    const state = this.getState(userId);
    const seq = state.nextSeq++;
    let dropped: QueuedChunk | undefined;

    if (state.queue.length >= maxQueueChunks) {
      dropped = state.queue.shift();
      state.droppedChunks += 1;
    }

    state.queue.push({ audioBase64, seq, captureTime });
    return { seq, dropped, droppedTotal: state.droppedChunks };
  }

  pruneStale(staleTtlMs: number, now = Date.now()): number {
    let removed = 0;
    for (const [userId, state] of this.states.entries()) {
      if (!state.processing && state.queue.length === 0 && now - state.cacheTimestamp > staleTtlMs) {
        this.states.delete(userId);
        removed++;
      }
    }
    return removed;
  }
}
