import type { Bridge, NowPlaying } from './types';

interface WebView2 {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (e: MessageEvent) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebView2 };
  }
}

export const isWindowsHost = () => !!window.chrome?.webview;

/** Talks to windows/NowLyrics.Desktop (WPF + WebView2) via postMessage. */
export function createWindowsBridge(): Bridge {
  const wv = window.chrome!.webview!;
  const send = (msg: Record<string, unknown>) => wv.postMessage(msg);

  return {
    platform: 'windows',
    async start(onUpdate) {
      wv.addEventListener('message', (e) => {
        const msg = e.data as { type: string; data?: NowPlaying | null };
        if (msg?.type === 'nowPlaying') onUpdate(msg.data ?? null);
      });
      send({ type: 'ready' });
    },
    seek: (ms) => send({ type: 'seek', ms: Math.max(0, Math.round(ms)) }),
    togglePlay: () => send({ type: 'togglePlay' }),
    next: () => send({ type: 'next' }),
    previous: () => send({ type: 'previous' }),
    toggleFullscreen: () => send({ type: 'toggleFullscreen' }),
    leaveFullscreen: () => send({ type: 'leaveFullscreen' }),
    openExternal: (url) => send({ type: 'openExternal', url }),
    exit: () => send({ type: 'exit' }),
  };
}
