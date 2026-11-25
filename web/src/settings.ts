/** User preferences shown in the settings sidebar, persisted per device. */
export type TextSize = 'small' | 'default' | 'large';

export interface Settings {
  /** Pure black background; artwork and controls only on tap. */
  oled: boolean;
  /** Magnify the word being sung. */
  fisheye: boolean;
  /** Blur lines further from the current one (am-lyrics default). */
  blur: boolean;
  /** Hide lines that have already been sung. */
  hidePlayed: boolean;
  textSize: TextSize;
}

export const TEXT_SCALE: Record<TextSize, number> = { small: 0.85, default: 1, large: 1.18 };

const KEY = 'nowlyrics.settings';
const LEGACY_OLED_KEY = 'nowlyrics.oled';

const DEFAULTS: Settings = {
  oled: false,
  fisheye: false,
  blur: true,
  hidePlayed: false,
  textSize: 'default',
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
    // Carry over the OLED switch from before the sidebar existed.
    return { ...DEFAULTS, oled: localStorage.getItem(LEGACY_OLED_KEY) === '1' };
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
