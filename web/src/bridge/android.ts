import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { Bridge, NowPlaying } from './types';

interface NowPlayingPlugin {
  hasPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<void>;
  start(): Promise<void>;
  seek(opts: { ms: number }): Promise<void>;
  togglePlay(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  addListener(
    event: 'nowPlaying',
    cb: (e: { playing: NowPlaying | null }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'permissionChanged',
    cb: (e: { granted: boolean }) => void,
  ): Promise<PluginListenerHandle>;
}

const NowPlayingNative = registerPlugin<NowPlayingPlugin>('NowPlaying');

export const isAndroidHost = () => Capacitor.getPlatform() === 'android';

/** Talks to android/app/.../NowPlayingPlugin.kt (MediaSessionManager). */
export function createAndroidBridge(): Bridge {
  return {
    platform: 'android',
    async start(onUpdate) {
      await NowPlayingNative.addListener('nowPlaying', (e) => onUpdate(e.playing ?? null));
      await NowPlayingNative.start();
    },
    seek: (ms) => void NowPlayingNative.seek({ ms: Math.max(0, Math.round(ms)) }),
    togglePlay: () => void NowPlayingNative.togglePlay(),
    next: () => void NowPlayingNative.next(),
    previous: () => void NowPlayingNative.previous(),
    permission: {
      check: async () => (await NowPlayingNative.hasPermission()).granted,
      request: () => NowPlayingNative.requestPermission(),
      onChange: (cb) => void NowPlayingNative.addListener('permissionChanged', (e) => cb(e.granted)),
    },
  };
}
