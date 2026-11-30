// Runs in the extension's isolated world on media sites.
// Relays page-probe data to the background, and remote commands back to the page.
(function () {
  var HOST = location.hostname;
  var IS_YT = /(^|\.)youtube\.com$/.test(HOST) || /(^|\.)youtu\.be$/.test(HOST);
  var IS_YA = /(^|\.)yandex\.(ru|com|by|kz|uz)$/.test(HOST);
  var IS_VK = /(^|\.)vk\.com$/.test(HOST) || /(^|\.)vkvideo\.ru$/.test(HOST);
  var SOURCE = IS_YT ? 'youtube' : IS_YA ? 'yandex' : IS_VK ? 'vk' : 'media';

  var lastKey = '';
  var lastProbeAt = 0;
  var lastSentPlaying = null;

  document.documentElement.setAttribute('data-ump-capture', SOURCE);

  function trackKey(t) {
    if (!t) return '';
    var source = String(t.source || '').toLowerCase();
    var id = String(t.id || '');
    var title = String(t.title || '').trim().toLowerCase();
    var artist = String(t.artist || '').trim().toLowerCase();
    if (source === 'youtube' && id) return 'youtube|' + id;
    if ((source === 'yandex' || source === 'vk') && id) return source + '|' + id;
    if (source === 'audio') return 'audio|' + (t.audioUrl || t.url || title);
    if (id) return source + '|' + id;
    return source + '|' + title + '|' + artist;
  }

  function send(msg) {
    try {
      chrome.runtime.sendMessage(msg, function () { void chrome.runtime.lastError; });
    } catch (e) {}
  }

  function normalize(t) {
    if (!t || !t.title) return null;
    var item = {
      source: t.source || SOURCE,
      id: t.id || '',
      title: String(t.title || '').trim(),
      artist: String(t.artist || '').trim(),
      album: String(t.album || '').trim(),
      cover: t.cover || '',
      url: t.url || location.href,
      audioUrl: t.audioUrl || '',
      duration: Number(t.duration) || 0
    };
    if (item.source === 'youtube') {
      if (!item.id) {
        var m = location.search.match(/[?&]v=([^&]+)/);
        if (m) item.id = m[1];
      }
      if (item.id) item.url = 'https://www.youtube.com/watch?v=' + item.id;
      item.audioUrl = '';
    }
    return item;
  }

  function sendState(track, playing, cur, dur, volume, hasMedia, changed) {
    if (!track) {
      if (lastKey) {
        lastKey = '';
        send({ type: 'mediaState', track: null, playing: false, currentTime: 0, duration: 0, hasMedia: false, changed: true });
      }
      return;
    }
    var key = trackKey(track);
    var isChanged = changed || key !== lastKey;
    lastKey = key;
    lastSentPlaying = playing;
    send({
      type: 'mediaState',
      track: track,
      playing: !!playing,
      currentTime: Number(cur) || 0,
      duration: Number(dur) || 0,
      volume: typeof volume === 'number' ? volume : 1,
      hasMedia: !!hasMedia,
      pageUrl: location.href,
      changed: !!isChanged
    });
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || d.source !== 'ump-media-page') return;
    lastProbeAt = Date.now();
    var track = normalize(d.track);
    sendState(track, d.playing, d.currentTime, d.duration, d.volume, d.hasMedia, false);
  });

  // Fallback for browsers without MAIN-world content scripts.
  function fallbackTrack() {
    if (IS_YT) {
      var id = new URLSearchParams(location.search).get('v') || '';
      if (!id) {
        var sm = location.pathname.match(/\/shorts\/([^/?]+)/);
        if (sm) id = sm[1];
      }
      if (!id) return null;
      var titleEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string, ytd-watch-metadata h1, #title h1 yt-formatted-string, #title h1');
      var artistEl = document.querySelector('#owner #channel-name a, ytd-channel-name a, #channel-name a');
      return {
        source: 'youtube', id: id,
        title: (titleEl && titleEl.textContent.trim()) || document.title.replace(/\s*-\s*YouTube\s*$/, '').trim(),
        artist: (artistEl && artistEl.textContent.trim()) || '',
        cover: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
        url: 'https://www.youtube.com/watch?v=' + id
      };
    }
    if (IS_YA) {
      var wrap = document.querySelector('[data-test-id="VIBE_PLAYERBAR_TRACK_NAME"]');
      var title = '', artist = '';
      if (wrap) {
        var aEl = wrap.querySelector('[class*="VibePlayerbarMeta_artists"]');
        if (aEl) artist = aEl.textContent.replace(/[—–-]\s*$/, '').trim();
        var texts = wrap.querySelectorAll('[class*="VibePlayerbarTrackName_trackNameText"]');
        var textEl = texts.length ? texts[texts.length - 1] : wrap;
        var full = textEl.textContent.trim();
        if (artist && full.indexOf(artist) === 0) full = full.slice(artist.length);
        title = full.replace(/^[—–-]\s*/, '').trim();
      }
      if (!title) {
        var dt = document.title.replace(/\s*[—–-]\s*Яндекс\s*Музыка\s*$/i, '').trim();
        var parts = dt.split(/\s+[—–-]\s+/);
        if (parts.length >= 2) { artist = parts[0]; title = parts.slice(1).join(' - '); }
        else title = dt;
      }
      if (!title) return null;
      var coverEl = document.querySelector('[data-test-id="VIBE_PLAYERBAR"] img, img[data-test-id="ENTITY_COVER_IMAGE"]');
      return { source: 'yandex', title: title, artist: artist, cover: coverEl ? coverEl.src : '', url: location.href };
    }
    if (IS_VK) {
      var root = document.querySelector('.audio_player, [class*="AudioPlayer"], [class*="audio_player"]') || document;
      var tEl = root.querySelector('.audio_player__title, [class*="AudioPlayer"] [class*="title"], [class*="audio_player"] [class*="title"], .audio_row_playing .audio_row__title_inner, .audio_row._audio_row_playing .audio_row__title_inner');
      var arEl = root.querySelector('.audio_player__artist, .audio_player__performer, [class*="AudioPlayer"] [class*="artist"], [class*="audio_player"] [class*="performer"], .audio_row_playing .audio_row__performers, .audio_row._audio_row_playing .audio_row__performers');
      var vkTitle = tEl ? tEl.textContent.trim() : '';
      var vkArtist = arEl ? arEl.textContent.trim() : '';
      if (!vkTitle) {
        var vdt = document.title.replace(/\s*\|\s*ВКонтакте\s*$/i, '').trim();
        var vparts = vdt.split(/\s+[—–-]\s+/);
        if (vparts.length >= 2) { vkArtist = vparts[0]; vkTitle = vparts.slice(1).join(' - '); }
      }
      if (!vkTitle) return null;
      var vkCover = root.querySelector('img');
      return { source: 'vk', title: vkTitle, artist: vkArtist, cover: vkCover ? vkCover.src : '', url: location.href };
    }
    return null;
  }

  function fallbackTime() {
    var els = Array.prototype.slice.call(document.querySelectorAll('video,audio'));
    var el = els.filter(function (x) { return !x.paused && !x.ended; })[0] || els[0];
    if (el) {
      return {
        cur: isFinite(el.currentTime) ? el.currentTime : 0,
        dur: isFinite(el.duration) ? el.duration : 0,
        playing: !el.paused && !el.ended,
        volume: typeof el.volume === 'number' ? el.volume : 1,
        hasMedia: true
      };
    }
    if (IS_YA) {
      var slider = document.querySelector('[data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"] input[type="range"]');
      var btn = document.querySelector('[data-test-id="PLAY_BUTTON"]');
      var use = btn && btn.querySelector('use');
      var href = use ? (use.getAttribute('xlink:href') || use.getAttribute('href') || '') : '';
      return {
        cur: slider ? Number(slider.value) || 0 : 0,
        dur: slider ? Number(slider.max) || 0 : 0,
        playing: /pause/i.test(href),
        volume: 1,
        hasMedia: false
      };
    }
    return { cur: 0, dur: 0, playing: false, volume: 1, hasMedia: false };
  }

  setInterval(function () {
    if (Date.now() - lastProbeAt < 5000) return;
    var track = fallbackTrack();
    var ti = fallbackTime();
    sendState(track, ti.playing, ti.cur, ti.dur, ti.volume, ti.hasMedia, false);
  }, 3000);

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg) return;
    if (msg.type === 'mediaCommand') {
      window.postMessage({ source: 'ump-media-cmd', action: msg.action, value: msg.value }, '*');
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'ping') {
      sendResponse({ ok: true, source: SOURCE, href: location.href });
    }
  });

  window.addEventListener('pagehide', function () {
    send({ type: 'mediaTabClosing' });
  });
})();
