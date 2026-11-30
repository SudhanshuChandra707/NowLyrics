import type { Bridge, NowPlaying } from './types';

/** Minimal slice of the extension API used here (avoids a global @types dependency in web/). */
interface ExtPort {
  postMessage(msg: unknown): void;
  onMessage: { addListener(cb: (msg: { type: string; data?: NowPlaying | null }) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}
interface ExtRuntime {
  id?: string;
  connect(info: { name: string }): ExtPort;
}

const runtime = (): ExtRuntime | undefined =>
  (globalThis as unknown as { chrome?: { runtime?: ExtRuntime } }).chrome?.runtime;

/** True when this page is the NowLyrics browser extension's lyrics window. */
export const isExtensionHost = () => location.protocol === 'chrome-extension:' && !!runtime()?.id;

/** Talks to browser-extension/src/background.ts over a long-lived port. */
export function createExtensionBridge(): Bridge {
  let port: ExtPort | null = null;
  const send = (msg: Record<string, unknown>) => port?.postMessage(msg);

  return {
    platform: 'extension',
    async start(onUpdate) {
      const connect = () => {
        port = runtime()!.connect({ name: 'nowlyrics-ui' });
        port.onMessage.addListener((msg) => {
          if (msg.type === 'nowPlaying') onUpdate(msg.data ?? null);
        });
        // The background worker can be restarted by the browser: reconnect.
        port.onDisconnect.addListener(() => {
          port = null;
          setTimeout(connect, 500);
        });
        send({ type: 'ready' });
      };
      connect();
    },
    seek: (ms) => send({ type: 'seek', ms: Math.max(0, Math.round(ms)) }),
    togglePlay: () => send({ type: 'togglePlay' }),
    next: () => send({ type: 'next' }),
    previous: () => send({ type: 'previous' }),
    // Full screen for the lyrics window itself.
    toggleFullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen();
    },
    leaveFullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen();
    },
    exit: () => window.close(),
  };
}
