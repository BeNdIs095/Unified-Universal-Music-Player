// Runs on the player site. Bridges window.postMessage <-> extension.
(function () {
  function toPage(msg) {
    window.postMessage(Object.assign({ source: 'ump-extension' }, msg), '*');
  }

  function send(payload, cb) {
    try {
      chrome.runtime.sendMessage(payload, function (r) {
        const err = chrome.runtime.lastError && chrome.runtime.lastError.message;
        if (cb) cb(r, err);
      });
    } catch (e) {}
  }

  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg && msg.source === 'ump-extension') toPage(msg);
  });

  window.addEventListener('message', function (ev) {
    const d = ev.data;
    if (!d || d.source !== 'ump-page') return;

    if (d.type === 'ping') {
      send({ type: 'ping' }, function (r) {
        toPage({ type: 'pong', ok: !!(r && r.ok) });
      });
      return;
    }
    if (d.type === 'ready') {
      send({ type: 'siteReady' }, function (r) {
        if (r && r.state) toPage({ type: 'state', state: r.state, initial: true });
        if (r && r.tabs) toPage({ type: 'mediaTabs', tabs: r.tabs });
      });
      return;
    }
    if (d.type === 'setState') {
      send({ type: 'setState', state: d.state });
      return;
    }
    if (d.type === 'getMediaTabs') {
      send({ type: 'getMediaTabs' }, function (r) {
        toPage({ type: 'mediaTabs', tabs: (r && r.tabs) || [] });
      });
      return;
    }
    if (d.type === 'remote') {
      send({ type: 'remote', tabId: d.tabId, action: d.action, value: d.value, expect: d.expect }, function (r) {
        toPage({
          type: 'remoteResult',
          ok: !!(r && r.ok),
          reason: (r && r.reason) || '',
          tabId: d.tabId,
          action: d.action
        });
      });
      return;
    }
    if (d.type === 'track' || d.type === 'tracks') {
      send(d.type === 'track'
        ? { type: 'track', track: d.track }
        : { type: 'tracks', tracks: d.tracks });
      return;
    }
    if (d.type === 'openSource') {
      if (d.url) window.open(d.url, '_blank', 'noopener');
      return;
    }
    if (d.type === 'openPlayer') {
      send({ type: 'openPlayer' });
    }
  });

  document.documentElement.setAttribute('data-ump-bridge', '1');
  toPage({ type: 'hello' });
})();
