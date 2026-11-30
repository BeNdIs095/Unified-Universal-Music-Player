const STATE_KEY = 'ump_state';
const MAX_TRACKS = 500;

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    allTracks: Array.isArray(s.allTracks) ? s.allTracks.slice(-MAX_TRACKS) : [],
    playlists: Array.isArray(s.playlists) ? s.playlists : [],
    volume: typeof s.volume === 'number' ? s.volume : 0.7,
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

async function addTrack(track) {
  if (!track) return;
  const state = await getState();
  const key = track.audioUrl || track.url || track.title;
  if (state.allTracks.some(t => (t.audioUrl || t.url || t.title) === key)) return;
  state.allTracks.push({ ...track, capturedAt: Date.now() });
  if (state.allTracks.length > MAX_TRACKS) state.allTracks = state.allTracks.slice(-MAX_TRACKS);
  await setState(state);
  await broadcast({ source: 'ump-extension', type: 'state', state });
}

async function getSiteTabs() {
  const tabs = await chrome.tabs.query({});
  return tabs.filter(t => t.url && /github\.io|localhost|127\.0\.0\.1/.test(t.url));
}

async function broadcast(msg) {
  const tabs = await getSiteTabs();
  for (const tab of tabs) {
    try { await chrome.tabs.sendMessage(tab.id, msg); } catch (e) {}
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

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
    addTrack(msg.track).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'tracks') {
    (async () => {
      for (const t of (msg.tracks || [])) await addTrack(t);
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg.type === 'siteReady') {
    getState().then(state => {
      broadcast({ source: 'ump-extension', type: 'state', state });
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === 'clear') {
    setState({ allTracks: [], playlists: [], volume: 0.7 }).then(state => {
      broadcast({ source: 'ump-extension', type: 'state', state });
      sendResponse({ ok: true });
    });
    return true;
  }
  return false;
});

// keep site tabs in sync periodically
setInterval(async () => {
  const state = await getState();
  if (state.allTracks.length || state.playlists.length) {
    broadcast({ source: 'ump-extension', type: 'state', state });
  }
}, 15000);
