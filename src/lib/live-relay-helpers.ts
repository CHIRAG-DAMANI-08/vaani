/**
 * Testable concurrency, diffing, and reconnect-grace helpers for `server.ts`.
 */

export type RTMPConfigComparable = {
  channelId: string;
  rtmpUrl: string;
  rtmpKey: string;
};

/**
 * Compute a deterministic signature for a language streamer's RTMP destinations
 * so mid-stream channel reloads restart a language streamer ONLY if its
 * destinations or credentials actually changed.
 */
export function buildChannelConfigSignature(configs: RTMPConfigComparable[]): string {
  return [...configs]
    .sort((a, b) => a.channelId.localeCompare(b.channelId))
    .map((c) => `${c.channelId}|${c.rtmpUrl}|${c.rtmpKey}`)
    .join(";");
}

/**
 * Only hot-reload FFmpeg audio extraction when the effective value actually
 * changes — prevents 30s PING preference re-syncs from killing active audio
 * extraction.
 */
export function shouldHotReloadAudio(
  currentValue: string | undefined,
  nextValue: string,
  defaultValue: string
): boolean {
  return (currentValue ?? defaultValue) !== nextValue;
}

/**
 * Serialize async operations per key (e.g., per userId) so concurrent
 * `/api/channels` + WebSocket `RELOAD_CHANNELS` calls cannot spawn duplicate
 * FFmpeg processes.
 */
export class KeyedSerialRunner {
  private tails = new Map<string, Promise<void>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.then(task, task);
    const settled = next.then(
      () => undefined,
      () => undefined
    );
    this.tails.set(key, settled);
    try {
      return await next;
    } finally {
      if (this.tails.get(key) === settled) {
        this.tails.delete(key);
      }
    }
  }
}

/**
 * Manages reconnect grace-period timers so transient WebSocket drops do not
 * immediately destroy active server-side RTMP sessions.
 */
export class DisconnectGraceTracker {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  schedule(userId: string, graceMs: number, onExpire: () => void): void {
    this.cancel(userId);
    const timer = setTimeout(() => {
      this.timers.delete(userId);
      onExpire();
    }, graceMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
    this.timers.set(userId, timer);
  }

  cancel(userId: string): boolean {
    const existing = this.timers.get(userId);
    if (!existing) return false;
    clearTimeout(existing);
    this.timers.delete(userId);
    return true;
  }

  hasPending(userId: string): boolean {
    return this.timers.has(userId);
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
