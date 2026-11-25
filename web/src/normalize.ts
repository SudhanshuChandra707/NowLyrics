import type { NowPlaying } from './bridge/types';

const NOISE =
  /\s*[([](?:official\s*)?(?:music\s*|lyric\s*|lyrics\s*|audio\s*|visuali[sz]er\s*|hd\s*|hq\s*|4k\s*|video\s*|mv\s*|clip\s*|explicit\s*)+[)\]]/gi;
const CHANNEL_SUFFIX = /\s*(?:-\s*topic|vevo|official|\(official\))$/i;

/**
 * Cleans the metadata browsers and video apps report (e.g. YouTube in Edge:
 * title "The Weeknd - Blinding Lights (Official Video)", artist "TheWeekndVEVO")
 * so lyric lookups match. Dedicated music apps pass through mostly unchanged.
 */
export function normalize(np: NowPlaying): NowPlaying {
  let title = np.title.replace(NOISE, '').trim();
  let artist = np.artist.replace(CHANNEL_SUFFIX, '').trim();

  // "Artist - Title" in the title field, typical for video uploads.
  const dash = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash && (!artist || looselyEqual(dash[1], artist) || !np.album)) {
    artist = dash[1].trim();
    title = dash[2].trim();
  }

  return { ...np, title: title || np.title, artist: artist || np.artist };
}

function looselyEqual(a: string, b: string) {
  const k = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return k(a) === k(b) || k(b).includes(k(a)) || k(a).includes(k(b));
}
