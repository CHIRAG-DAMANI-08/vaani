/**
 * Cross-module bridge between Next.js API routes and the custom Node server
 * (`server.ts`). Both run inside the same Node.js process; registering the
 * handler on `globalThis` lets `/api/channels` bust the 60s credential cache
 * and hot-add/stop per-language RTMP streamers immediately without restarting
 * active sessions.
 */

type ChannelReloadHook = (userId: string) => Promise<void> | void;

const globalForHooks = globalThis as typeof globalThis & {
  __vaaniChannelReloadHook?: ChannelReloadHook;
};

export function registerChannelReloadHook(hook: ChannelReloadHook): void {
  globalForHooks.__vaaniChannelReloadHook = hook;
}

export async function notifyChannelConfigChanged(userId: string): Promise<void> {
  const hook = globalForHooks.__vaaniChannelReloadHook;
  if (!hook) return;
  try {
    await hook(userId);
  } catch {
    // Never let live reload notifications fail the API write response
  }
}
