(function () {
  const host = location.hostname;
  let lastKey = null;

  function sendTrack(track) {
    if (!track || !track.source) return;
    const key = (track.audioUrl || track.url || track.title || '') + '|' + (track.artist || '');
    if (key === lastKey) return;
    lastKey = key;
    chrome.runtime.sendMessage({ type: 'track', track });
  }

  function audioSrc() {
    const audios = Array.from(document.querySelectorAll('audio'));
    // prefer one with src and readyState>0
    let a = audios.find(x => x.src && x.readyState > 0);
    if (!a) a = audios.find(x => x.src);
    return a ? a.src : '';
  }

  function captureYouTube() {
    const m = location.pathname.match(/watch\?v=([^&]+)/) || location.search.match(/[?&]v=([^&]+)/);
    let id = m ? m[1] : '';
    if (!id) {
      const mm = location.pathname.match(/\/embed\/([^/?]+)/);
      if (mm) id = mm[1];
    }
    // try player
    const titleEl = document.querySelector('h1.title, #title h1, ytd-watch-metadata h1 yt-formatted-string');
    const title = (titleEl && titleEl.textContent.trim()) || document.title.replace(' - YouTube', '').trim();
    if (!id && !title) return null;
    const cover = id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
    return { source: 'youtube', title: title || ('YouTube · ' + id), url: location.href, id, cover };
  }

  function captureYandex() {
    // selectors may vary; try common
    let title = '';
    let artist = '';
    const tEl = document.querySelector('.track__title, .d-track__title, [class*="title"][class*="track"], .player-controls__track .d-track__name');
    const aEl = document.querySelector('.track__artists, .d-track__artists, .player-controls__track .d-track__artists');
    if (tEl) title = tEl.textContent.trim();
    if (aEl) artist = aEl.textContent.trim();
    if (!title) {
      // fallback from document title "Artist — Title" or "Title — Яндекс Музыка"
      const dt = document.title.replace(' — Яндекс Музыка', '').replace(' - Яндекс Музыка', '').trim();
      if (dt.includes(' — ')) { const parts = dt.split(' — '); artist = parts[0]; title = parts[1]; }
      else title = dt;
    }
    const src = audioSrc();
    const url = location.href;
    const usable = src && !src.startsWith('blob:') && !src.startsWith('mediasource:');
    const coverEl = document.querySelector('.track__cover img, .d-track__cover img, img[class*="cover"], .player-controls img');
    const cover = coverEl ? coverEl.src : '';
    if (!title && !url) return null;
    return { source: 'yandex', title: title || 'Яндекс Музыка · трек', artist, url, audioUrl: usable ? src : '', cover };
  }

  function captureVK() {
    let title = '';
    let artist = '';
    // playing audio row
    const playing = document.querySelector('.audio_row._audio_row.playing, .audio_row.playing, [class*="audio"][class*="playing"]');
    if (playing) {
      const t = playing.querySelector('.audio_row__title, .title, [class*="title"]');
      const a = playing.querySelector('.audio_row__performer, .performer, [class*="performer"]');
      if (t) title = t.textContent.trim();
      if (a) artist = a.textContent.trim();
    }
    if (!title) {
      const dt = document.title.trim();
      if (dt && !/vk/i.test(dt) === false) {}
      // fallback
      if (!title) title = dt.replace(' | ВКонтакте', '').trim();
    }
    const src = audioSrc();
    const coverEl = document.querySelector('.audio_row img, .audio_page__cover img, img[class*="cover"]');
    const cover = coverEl ? coverEl.src : '';
    if (!title && !src) return null;
    return { source: 'vk', title: title || 'VK · трек', artist, url: location.href, audioUrl: src, cover };
  }

  function capture() {
    let track = null;
    if (host.includes('youtube.com')) track = captureYouTube();
    else if (host.includes('yandex')) track = captureYandex();
    else if (host.includes('vk') || host.includes('vkvideo')) track = captureVK();
    if (track) sendTrack(track);
  }

  // initial + interval
  setTimeout(capture, 2000);
  setInterval(capture, 4000);

  // also observe audio play events
  document.addEventListener('play', (e) => { if (e.target && e.target.tagName === 'AUDIO') setTimeout(capture, 500); }, true);
})();
