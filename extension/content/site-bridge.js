// Runs on the player site. Bridges window.postMessage <-> extension.
(function () {
  function toPage(msg) {
    window.postMessage(Object.assign({ source: 'ump-extension' }, msg), '*');
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.source === 'ump-extension') toPage(msg);
  });

  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || d.source !== 'ump-page') return;

    if (d.type === 'ready') {
      chrome.runtime.sendMessage({ type: 'getState' }, (r) => {
        if (r && r.state) toPage({ type: 'state', state: r.state });
      });
    }
    if (d.type === 'setState') {
      chrome.runtime.sendMessage({ type: 'setState', state: d.state });
    }
    if (d.type === 'track' || d.type === 'tracks') {
      chrome.runtime.sendMessage(d.type === 'track'
        ? { type: 'track', track: d.track }
        : { type: 'tracks', tracks: d.tracks });
    }
  });

  toPage({ type: 'hello' });
})();
