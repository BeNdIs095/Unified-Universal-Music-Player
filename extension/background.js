const STATE_KEY = 'ump_state';
const MEDIA_KEY = 'ump_media_tabs';
const SITE_KEY = 'ump_site_url';
const MAX_TRACKS = 500;
const sessionStore = (chrome.storage && chrome.storage.session) ? chrome.storage.session : chrome.storage.local;

let mediaTabs = new Map();
let mediaLoaded = false;

function trackKey(t) {
  if (!t) return '';
  const source = String(t.source || '').toLowerCase();
  const id = String(t.id || '');
  const title = String(t.title || '').trim().toLowerCase();
  const artist = String(t.artist || '').trim().toLowerCase();
  if (source === 'youtube' && id) return 'youtube|' + id;
  if ((source === 'yandex' || source === 'vk') && id) return source + '|' + id;
  if (source === 'audio') return 'audio|' + (t.audioUrl || t.url || title);
  if (id) return source + '|' + id;
  return source + '|' + title + '|' + artist;
}

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    allTracks: Array.isArray(s.allTracks) ? s.allTracks.slice(-MAX_TRACKS) : [],
    playlists: Array.isArray(s.playlists) ? s.playlists : [],
    volume: typeof s.volume === 'number' ? s.volume : 0.7,
    muted: !!s.muted,
    shuffle: !!s.shuffle,
    repeat: s.repeat === 'all' || s.repeat === 'one' ? s.repeat : 'off'
  };
}

async function getState() {
  const r = await chrome.storage.local.get(STATE_KEY);
  return normalizeState(r[STATE_KEY]);
}

async function setState(state) {
  const normalized = normalizeState(state);
  await chrome.storage.local.set({ [STATE_KEY]: normalized });
  return normalized;
}

async function loadMedia() {
  if (mediaLoaded) return;
  try {
    const r = await sessionStore.get(MEDIA_KEY);
    const obj = (r && r[MEDIA_KEY]) || {};
    mediaTabs = new Map(Object.keys(obj).map(k => [Number(k), obj[k]]));
  } catch (e) {
    mediaTabs = new Map();
  }
  mediaLoaded = true;
}

async function saveMedia() {
  const obj = {};
  for (const [k, v] of mediaTabs) obj[k] = v;
  try { await sessionStore.set({ [MEDIA_KEY]: obj }); } catch (e) {}
}

async function siteTabs() {
  const tabs = await chrome.tabs.query({});
  return tabs.filter(t => {
    if (!t.url) return false;
    if (t.url.startsWith('file://')) return true;
    return /^https?:\/\/([^/]*\.github\.io|localhost|127\.0\.0\.1)(:\d+)?\//.test(t.url);
  });
}

async function broadcast(msg) {
  const tabs = await siteTabs();
  for (const tab of tabs) {
    try { await chrome.tabs.sendMessage(tab.id, msg); } catch (e) {}
  }
}

async function cleanMediaTabs() {
  await loadMedia();
  let changed = false;
  for (const [id] of mediaTabs) {
    try {
      await chrome.tabs.get(id);
    } catch (e) {
      mediaTabs.delete(id);
      changed = true;
    }
  }
  if (changed) await saveMedia();
}

async function captureTrack(track) {
  if (!track || !track.title) return;
  const state = await getState();
  const key = trackKey(track);
  const existing = state.allTracks.find(t => trackKey(t) === key);
  if (existing) {
    let changed = false;
    if (track.tabId && existing.tabId !== track.tabId) { existing.tabId = track.tabId; changed = true; }
    if (track.cover && !existing.cover) { existing.cover = track.cover; changed = true; }
    if (track.artist && !existing.artist) { existing.artist = track.artist; changed = true; }
    if (track.audioUrl && !existing.audioUrl) { existing.audioUrl = track.audioUrl; changed = true; }
    if (track.duration && !existing.duration) { existing.duration = track.duration; changed = true; }
    if (changed) {
      await setState(state);
      await broadcast({ source: 'ump-extension', type: 'state', state });
    }
    return;
  }
  state.allTracks.push(Object.assign({}, track, { capturedAt: Date.now() }));
  if (state.allTracks.length > MAX_TRACKS) state.allTracks = state.allTracks.slice(-MAX_TRACKS);
  await setState(state);
  await broadcast({ source: 'ump-extension', type: 'state', state });
}

async function handleMediaState(msg, sender) {
  await loadMedia();
  const tabId = sender.tab && sender.tab.id;
  if (!tabId) return;
  const prev = mediaTabs.get(tabId);
  const track = msg.track ? Object.assign({}, msg.track, { tabId }) : null;
  const entry = {
    tabId,
    source: track ? track.source : (prev && prev.source) || '',
    track,
    playing: !!msg.playing,
    currentTime: Number(msg.currentTime) || 0,
    duration: Number(msg.duration) || 0,
    volume: typeof msg.volume === 'number' ? msg.volume : 1,
    updatedAt: Date.now(),
    lastCapturedKey: prev ? prev.lastCapturedKey : ''
  };
  if (track && msg.playing) {
    const key = trackKey(track);
    if (entry.lastCapturedKey !== key) {
      entry.lastCapturedKey = key;
      await captureTrack(track);
    }
  }
  mediaTabs.set(tabId, entry);
  await saveMedia();
  await broadcast(Object.assign({ source: 'ump-extension', type: 'mediaState' }, entry));
}

async function handleRemote(msg) {
  await loadMedia();
  let tabId = Number(msg.tabId) || 0;
  if (!tabId) {
    const playing = [...mediaTabs.values()]
      .filter(e => e.playing)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    tabId = playing ? playing.tabId : 0;
  }
  const entry = mediaTabs.get(tabId);
  if (!entry) return { ok: false, reason: 'gone', tabId };
  if (msg.expect && entry.track && trackKey(entry.track) !== msg.expect) {
    return { ok: false, reason: 'mismatch', tabId };
  }
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'mediaCommand', action: msg.action, value: msg.value });
    return { ok: true, tabId };
  } catch (e) {
    mediaTabs.delete(tabId);
    await saveMedia();
    await broadcast({ source: 'ump-extension', type: 'mediaTabClosed', tabId });
    return { ok: false, reason: 'gone', tabId };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'ping') {
    sendResponse({ ok: true, pong: Date.now() });
    return;
  }
  if (msg.type === 'getState') {
    getState().then(state => sendResponse({ state }));
    return true;
  }
  if (msg.type === 'setState') {
    setState(msg.state).then(state => {
      broadcast({ source: 'ump-extension', type: 'state', state });
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === 'track') {
    (async () => {
      const state = await getState();
      const track = msg.track;
      if (track) {
        const key = trackKey(track);
        if (!state.allTracks.some(t => trackKey(t) === key)) {
          state.allTracks.push(Object.assign({}, track, { capturedAt: Date.now() }));
          await setState(state);
          await broadcast({ source: 'ump-extension', type: 'state', state });
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg.type === 'tracks') {
    (async () => {
      for (const t of (msg.tracks || [])) await captureTrack(t);
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg.type === 'mediaState') {
    handleMediaState(msg, sender).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg.type === 'mediaTabClosing') {
    (async () => {
      await loadMedia();
      const tabId = sender.tab && sender.tab.id;
      if (tabId && mediaTabs.has(tabId)) {
        mediaTabs.delete(tabId);
        await saveMedia();
        await broadcast({ source: 'ump-extension', type: 'mediaTabClosed', tabId });
      }
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg.type === 'siteReady' || msg.type === 'ready') {
    (async () => {
      await cleanMediaTabs();
      const state = await getState();
      const tabs = [...mediaTabs.values()];
      if (sender.tab && sender.tab.url) {
        try { await chrome.storage.local.set({ [SITE_KEY]: sender.tab.url }); } catch (e) {}
      }
      sendResponse({ state, tabs });
    })();
    return true;
  }
  if (msg.type === 'getMediaTabs') {
    (async () => {
      await cleanMediaTabs();
      sendResponse({ tabs: [...mediaTabs.values()] });
    })();
    return true;
  }
  if (msg.type === 'remote') {
    handleRemote(msg).then(sendResponse).catch(() => sendResponse({ ok: false, reason: 'error' }));
    return true;
  }
  if (msg.type === 'setSiteUrl') {
    (async () => {
      try { await chrome.storage.local.set({ [SITE_KEY]: String(msg.url || '') }); } catch (e) {}
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg.type === 'getSiteUrl') {
    (async () => {
      const r = await chrome.storage.local.get(SITE_KEY);
      sendResponse({ url: r[SITE_KEY] || '' });
    })();
    return true;
  }
  if (msg.type === 'openPlayer') {
    (async () => {
      const tabs = await siteTabs();
      let known = '';
      try {
        const r = await chrome.storage.local.get(SITE_KEY);
        known = r[SITE_KEY] || '';
      } catch (e) {}
      const base = known.split('#')[0].split('?')[0];
      const preferred = base
        ? tabs.find(t => t.url && t.url.split('#')[0].split('?')[0] === base)
        : null;
      const target = preferred || tabs[0];
      if (target) {
        try {
          await chrome.tabs.update(target.id, { active: true });
          await chrome.windows.update(target.windowId, { focused: true });
          sendResponse({ ok: true, url: target.url });
          return;
        } catch (e) {}
      }
      const url = known;
      if (url) {
        await chrome.tabs.create({ url });
        sendResponse({ ok: true, url });
      } else {
        sendResponse({ ok: false, reason: 'no-url' });
      }
    })();
    return true;
  }
  if (msg.type === 'clear') {
    (async () => {
      const state = await setState({ allTracks: [], playlists: [], volume: 0.7, muted: false, shuffle: false, repeat: 'off' });
      await broadcast({ source: 'ump-extension', type: 'state', state });
      await broadcast({ source: 'ump-extension', type: 'clear' });
      sendResponse({ ok: true });
    })();
    return true;
  }
  return false;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await loadMedia();
  if (mediaTabs.has(tabId)) {
    mediaTabs.delete(tabId);
    await saveMedia();
    await broadcast({ source: 'ump-extension', type: 'mediaTabClosed', tabId });
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const isMedia = /^https:\/\/(music\.yandex\.(ru|com|by|kz|uz)|(www\.)?youtube\.com|youtube\.com|(www\.)?vk\.com|vkvideo\.ru)\//.test(changeInfo.url);
  if (isMedia) return;
  await loadMedia();
  if (mediaTabs.has(tabId)) {
    mediaTabs.delete(tabId);
    await saveMedia();
    await broadcast({ source: 'ump-extension', type: 'mediaTabClosed', tabId });
  }
});

// Periodic safety sync between site tabs.
setInterval(async () => {
  const state = await getState();
  if (state.allTracks.length || state.playlists.length) {
    broadcast({ source: 'ump-extension', type: 'state', state });
  }
}, 20000);
