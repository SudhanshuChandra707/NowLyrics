/** User preferences shown in the settings sidebar, persisted per device. */
export type TextSize = 'small' | 'default' | 'large';
export type Accent = 'teal' | 'violet' | 'rose' | 'sunset';
export const ACCENTS: Accent[] = ['teal', 'violet', 'rose', 'sunset'];
export type LyricFont = 'default' | 'typewriter' | 'cursive' | 'serif' | 'hindi';
export const FONTS: LyricFont[] = ['default', 'typewriter', 'cursive', 'serif', 'hindi'];

export type StandbyStyle = 1 | 2 | 3;

export interface Settings {
  /** Pure black background. */
  oled: boolean;
  /** Lyrics as Instagram-style direct messages. */
  dm: boolean;
  /** Lock-screen clock with the lyrics one word at a time (never on together with DM mode). */
  standby: boolean;
  /** Standby mode look: 1 = words fly towards you in 3D, 2 = words on a turning drum,
   *  3 = poster: each word set in its own style and popped in a different way. */
  standbyStyle: StandbyStyle;
  /** Standby mode: show the time. */
  standbyClock: boolean;
  /** Standby mode: show the day and date above the time. */
  standbyDate: boolean;
  /** App accent colour (DM mode, switches). */
  accent: Accent;
  /** Artwork and controls hide after a few seconds and the lyrics take over; taps toggle them. */
  fullscreen: boolean;
  /** Moods: word animations for the line being sung (combinable). */
  fisheye: boolean;
  drop: boolean;
  focus: boolean;
  wave: boolean;
  /** Blur lines further from the current one (am-lyrics default). */
  blur: boolean;
  /** Hide lines that have already been sung. */
  hidePlayed: boolean;
  textSize: TextSize;
  /** Typeface for the lyrics (and DM bubbles); the rest of the app stays in Inter. */
  font: LyricFont;
}

export const TEXT_SCALE: Record<TextSize, number> = { small: 0.85, default: 1, large: 1.18 };

const KEY = 'nowlyrics.settings';
const LEGACY_OLED_KEY = 'nowlyrics.oled';

const DEFAULTS: Settings = {
  oled: false,
  dm: false,
  standby: false,
  standbyStyle: 1,
  standbyClock: true,
  standbyDate: true,
  accent: 'teal',
  fullscreen: false,
  fisheye: false,
  drop: false,
  focus: false,
  wave: false,
  blur: true,
  hidePlayed: false,
  textSize: 'default',
  font: 'default',
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings>;
      // Full screen used to be part of OLED mode: keep it on for people who had OLED on.
      return { ...DEFAULTS, fullscreen: saved.oled ?? false, ...saved };
    }
    // Carry over the OLED switch from before the sidebar existed.
    const oled = localStorage.getItem(LEGACY_OLED_KEY) === '1';
    return { ...DEFAULTS, oled, fullscreen: oled };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings just won't persist */
  }
}
