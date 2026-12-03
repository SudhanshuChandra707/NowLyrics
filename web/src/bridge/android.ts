import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { Bridge, EditionInfo, NowPlaying } from './types';

interface NowPlayingPlugin {
  info(): Promise<EditionInfo>;
  openSpotify(): Promise<void>;
  openPro(): Promise<void>;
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
    info: async () => {
      try {
        return await NowPlayingNative.info();
      } catch {
        return { edition: 'full', canSeek: true }; // older native builds
      }
    },
    openSpotify: () => void NowPlayingNative.openSpotify().catch(() => {}),
    openPro: () => void NowPlayingNative.openPro().catch(() => {}),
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
