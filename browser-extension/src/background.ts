/**
 * NowLyrics extension service worker.
 *
 * - Collects now-playing reports from music tabs (content.ts) and picks the one to show:
 *   whatever is playing, most recently updated; otherwise the last one that played.
 * - Feeds the lyrics window (index.html, connected through a "nowlyrics-ui" port) and relays
 *   its commands (seek, play/pause, next, previous) to that tab.
 * - Clicking the toolbar icon opens the lyrics window, or focuses it if it's already open.
 *
 * Tab state lives in chrome.storage.session so it survives the worker being suspended.
 */
import type { NowPlaying } from '../../web/src/bridge/types';

interface TabEntry {
  np: NowPlaying;
  updatedAt: number;
  lastPlayedAt: number;
}

type TabMap = Record<string, TabEntry>;

const ports = new Set<chrome.runtime.Port>();
let tabs: TabMap = {};
const loaded = chrome.storage.session.get('tabs').then((v) => {
  tabs = (v.tabs as TabMap) ?? {};
});

const save = () => chrome.storage.session.set({ tabs });

function pick(): { tabId: number; np: NowPlaying } | null {
  let best: [string, TabEntry] | null = null;
  for (const entry of Object.entries(tabs)) {
    const [, e] = entry;
    if (!best) {
      best = entry;
      continue;
    }
    const b = best[1];
    const better =
      e.np.isPlaying !== b.np.isPlaying ? e.np.isPlaying : e.np.isPlaying ? e.updatedAt > b.updatedAt : e.lastPlayedAt > b.lastPlayedAt;
    if (better) best = entry;
  }
  return best ? { tabId: Number(best[0]), np: best[1].np } : null;
}

let lastPushed = '';
function push(force = false) {
  const current = pick();
  const np = current?.np ?? null;
  const msg = { type: 'nowPlaying', data: np };
  const key = JSON.stringify(msg);
  if (!force && key === lastPushed) return;
  lastPushed = key;
  for (const p of ports) p.postMessage(msg);
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'np' || sender.tab?.id === undefined) return;
  void loaded.then(() => {
    const id = String(sender.tab!.id);
    const np = msg.np as NowPlaying | null;
    if (!np) {
      delete tabs[id];
    } else {
      // Keep the same track key per tab so lyrics don't reload when only the position changes.
      tabs[id] = {
        np: { ...np, trackKey: `${id}|${np.trackKey}` },
        updatedAt: Date.now(),
        lastPlayedAt: np.isPlaying ? Date.now() : (tabs[id]?.lastPlayedAt ?? 0),
      };
    }
    void save();
    push();
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void loaded.then(() => {
    if (tabs[String(tabId)]) {
      delete tabs[String(tabId)];
      void save();
      push();
    }
  });
});

// A page navigation inside a tab (new video, different site) clears it until it reports again.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== 'loading') return;
  void loaded.then(() => {
    if (tabs[String(tabId)]) {
      delete tabs[String(tabId)];
      void save();
      push();
    }
  });
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'nowlyrics-ui') return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener((msg: { type: string; ms?: number }) => {
    if (msg.type === 'ready') {
      void loaded.then(() => {
        push(true);
        // Ask music tabs for a fresh report (e.g. after the worker was asleep).
        for (const id of Object.keys(tabs)) {
          chrome.tabs.sendMessage(Number(id), { type: 'cmd', cmd: { type: 'refresh' } }).catch(() => {});
        }
      });
      return;
    }
    void loaded.then(() => {
      const current = pick();
      if (!current) return;
      chrome.tabs.sendMessage(current.tabId, { type: 'cmd', cmd: msg }).catch(() => {});
    });
  });
});

// ---------- Toolbar icon: open or focus the lyrics window ----------

chrome.action.onClicked.addListener(async () => {
  const { windowId } = await chrome.storage.session.get('windowId');
  if (typeof windowId === 'number') {
    try {
      await chrome.windows.update(windowId, { focused: true });
      return;
    } catch {
      /* it was closed */
    }
  }
  const win = await chrome.windows.create({
    url: chrome.runtime.getURL('index.html'),
    type: 'popup',
    width: 1100,
    height: 720,
  });
  await chrome.storage.session.set({ windowId: win?.id });
});

chrome.windows.onRemoved.addListener(async (closed) => {
  const { windowId } = await chrome.storage.session.get('windowId');
  if (closed === windowId) await chrome.storage.session.remove('windowId');
});
