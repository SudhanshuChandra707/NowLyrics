/**
 * Isolated-world relay between page-hook.ts (inside the site) and the extension's background
 * worker. Only passes NowLyrics messages through.
 */
const TAG = '__nowlyrics';

window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.[TAG] !== 'np') return;
  chrome.runtime.sendMessage({ type: 'np', np: e.data.np }).catch(() => {
    /* extension reloaded or background asleep: the next report retries */
  });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'cmd') window.postMessage({ [TAG]: 'cmd', cmd: msg.cmd }, location.origin);
});
