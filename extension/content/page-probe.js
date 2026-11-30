// Runs in the page's MAIN world. Reads mediaSession + real media elements,
// and executes remote-control commands (play/pause/seek/next/prev/volume).
(function () {
  if (window.__umpPageProbe) return;
  window.__umpPageProbe = true;

  var HOST = location.hostname;
  var IS_YT = /(^|\.)youtube\.com$/.test(HOST) || /(^|\.)youtu\.be$/.test(HOST);
  var IS_YA = /(^|\.)yandex\.(ru|com|by|kz|uz)$/.test(HOST);
  var IS_VK = /(^|\.)vk\.com$/.test(HOST) || /(^|\.)vkvideo\.ru$/.test(HOST);
  var SOURCE = IS_YT ? 'youtube' : IS_YA ? 'yandex' : IS_VK ? 'vk' : 'media';

  var lastSig = '';

  function visible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function mediaEls() {
    return Array.prototype.slice.call(document.querySelectorAll('video,audio')).filter(function (el) {
      return el && el.isConnected;
    });
  }

  function activeMedia() {
    var els = mediaEls();
    if (!els.length) return null;
    if (IS_YT) {
      var main = document.querySelector('#movie_player video, ytd-player video, video.html5-main-video');
      if (main) return main;
    }
    var playing = els.filter(function (el) { return !el.paused && !el.ended; })[0];
    if (playing) return playing;
    var withDur = els.filter(function (el) { return isFinite(el.duration) && el.duration > 0; });
    if (withDur.length) return withDur.sort(function (a, b) { return b.currentTime - a.currentTime; })[0];
    return els[0];
  }

  function readMeta() {
    try {
      var m = navigator.mediaSession && navigator.mediaSession.metadata;
      if (!m) return null;
      return {
        title: (m.title || '').trim(),
        artist: (m.artist || '').trim(),
        album: (m.album || '').trim(),
        cover: m.artwork && m.artwork.length ? m.artwork[m.artwork.length - 1].src : ''
      };
    } catch (e) { return null; }
  }

  function parseDocTitle() {
    var t = document.title
      .replace(/\s*[—–-]\s*Яндекс\s*Музыка\s*$/i, '')
      .replace(/\s*\|\s*ВКонтакте\s*$/i, '')
      .replace(/\s*-\s*YouTube\s*$/i, '')
      .trim();
    var m = t.match(/^(.+?)\s+[—–-]\s+(.+)$/);
    if (m) return { artist: m[1].trim(), title: m[2].trim() };
    return { artist: '', title: t };
  }

  function ytUi() {
    var id = new URLSearchParams(location.search).get('v') || '';
    if (!id) {
      var mm = location.pathname.match(/\/shorts\/([^/?]+)/);
      if (mm) id = mm[1];
    }
    var titleEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string, ytd-watch-metadata h1, #title h1 yt-formatted-string, #title h1');
    var artistEl = document.querySelector('#owner #channel-name a, ytd-channel-name a, #channel-name a, ytd-video-owner-renderer a');
    return {
      id: id,
      title: (titleEl && titleEl.textContent.trim()) || '',
      artist: (artistEl && artistEl.textContent.trim()) || '',
      cover: id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : ''
    };
  }

  function yandexUi() {
    var bar = document.querySelector('[data-test-id="VIBE_PLAYERBAR"]') || document;
    var wrap = bar.querySelector('[data-test-id="VIBE_PLAYERBAR_TRACK_NAME"]');
    var title = '', artist = '';
    if (wrap) {
      var artistEl = wrap.querySelector('[class*="VibePlayerbarMeta_artists"]');
      if (artistEl) artist = artistEl.textContent.replace(/[—–-]\s*$/, '').trim();
      var texts = wrap.querySelectorAll('[class*="VibePlayerbarTrackName_trackNameText"]');
      var textEl = texts.length ? texts[texts.length - 1] : wrap;
      var full = textEl.textContent.trim();
      if (artist && full.indexOf(artist) === 0) full = full.slice(artist.length);
      title = full.replace(/^[—–-]\s*/, '').trim();
    }
    var coverEl = bar.querySelector('img[data-test-id="ENTITY_COVER_IMAGE"], img');
    var slider = bar.querySelector('[data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"] input[type="range"]') ||
                 bar.querySelector('input[type="range"][class*="VibePlayerbarMeta_slider"]');
    var cur = 0, dur = 0;
    if (slider) { cur = Number(slider.value) || 0; dur = Number(slider.max) || 0; }
    var idm = location.pathname.match(/\/track\/(\d+)/);
    return {
      id: idm ? idm[1] : '',
      title: title,
      artist: artist,
      cover: coverEl ? (coverEl.currentSrc || coverEl.src || '') : '',
      cur: cur,
      dur: dur
    };
  }

  function vkUi() {
    var roots = ['.audio_player', '[class*="AudioPlayer"]', '[class*="audio_player"]'];
    var root = null;
    for (var i = 0; i < roots.length; i++) {
      root = document.querySelector(roots[i]);
      if (root) break;
    }
    if (!root) root = document;
    var titleEl = root.querySelector('.audio_player__title, [class*="AudioPlayer"] [class*="title"], [class*="audio_player"] [class*="title"], .audio_row_playing .audio_row__title_inner, .audio_row._audio_row_playing .audio_row__title_inner, [class*="audio_row"][class*="playing"] [class*="title"]');
    var artistEl = root.querySelector('.audio_player__artist, .audio_player__performer, [class*="AudioPlayer"] [class*="artist"], [class*="audio_player"] [class*="performer"], .audio_row_playing .audio_row__performers, .audio_row._audio_row_playing .audio_row__performers, [class*="audio_row"][class*="playing"] [class*="performer"]');
    var row = document.querySelector('.audio_row_playing, ._audio_row_playing, [class*="audio_row"][class*="playing"]');
    var coverEl = root.querySelector('img');
    return {
      id: row ? (row.getAttribute('data-audio-id') || row.getAttribute('data-id') || '') : '',
      title: titleEl ? titleEl.textContent.trim() : '',
      artist: artistEl ? artistEl.textContent.trim() : '',
      cover: coverEl ? (coverEl.currentSrc || coverEl.src || '') : ''
    };
  }

  function yandexPlaying() {
    var btn = document.querySelector('[data-test-id="PLAY_BUTTON"]');
    if (!btn) return false;
    var use = btn.querySelector('use');
    var href = use ? (use.getAttribute('xlink:href') || use.getAttribute('href') || '') : '';
    if (/pause/i.test(href)) return true;
    if (/play/i.test(href)) return false;
    return /пауз|pause/i.test(btn.getAttribute('aria-label') || '');
  }

  function buildTrack() {
    var m = readMeta();
    var ui = {};
    if (IS_YT) ui = ytUi();
    else if (IS_YA) ui = yandexUi();
    else if (IS_VK) ui = vkUi();
    var fb = parseDocTitle();
    var title = (m && m.title) || ui.title || fb.title || '';
    var artist = (m && m.artist) || ui.artist || fb.artist || '';
    var cover = (m && m.cover) || ui.cover || '';
    if (!title) return null;
    var el = activeMedia();
    var audioUrl = '';
    if (!IS_YT && el && el.currentSrc && /^https?:\/\//i.test(el.currentSrc) && el.currentSrc.indexOf('blob:') !== 0) {
      audioUrl = el.currentSrc;
    }
    return {
      source: SOURCE,
      id: ui.id || '',
      title: title.trim(),
      artist: artist.trim(),
      album: (m && m.album) || '',
      cover: cover,
      url: location.href,
      audioUrl: audioUrl,
      duration: 0
    };
  }

  function timeInfo() {
    var el = activeMedia();
    var cur = 0, dur = 0, volume = 1, playing = false;
    if (el) {
      cur = isFinite(el.currentTime) ? el.currentTime : 0;
      dur = isFinite(el.duration) ? el.duration : 0;
      volume = typeof el.volume === 'number' ? el.volume : 1;
      playing = !el.paused && !el.ended;
    }
    if (IS_YA) {
      var ui = yandexUi();
      if (!dur && ui.dur) { cur = ui.cur; dur = ui.dur; }
      if (!el) {
        playing = yandexPlaying();
        var vol = document.querySelector('[data-test-id="CHANGE_VOLUME_SLIDER"] input[type="range"]') ||
                  document.querySelector('input[type="range"][aria-label*="громк"]');
        if (vol) volume = (Number(vol.value) || 0) / 100;
      }
    }
    try {
      var ps = navigator.mediaSession && navigator.mediaSession.playbackState;
      if (ps === 'playing') playing = true;
      else if (ps === 'paused') playing = false;
    } catch (e) {}
    return { cur: cur, dur: dur, volume: volume, playing: playing, hasMedia: !!el };
  }

  function snapshot() {
    var t = buildTrack();
    var ti = timeInfo();
    if (t) t.duration = ti.dur || t.duration;
    var data = {
      track: t,
      playing: ti.playing,
      currentTime: ti.cur,
      duration: ti.dur,
      volume: ti.volume,
      hasMedia: ti.hasMedia,
      url: location.href,
      ts: Date.now()
    };
    var sig = JSON.stringify([
      t && t.title, t && t.artist, t && t.cover, t && t.id, t && t.audioUrl,
      Math.round(ti.cur), Math.round(ti.dur), ti.playing,
      Math.round(ti.volume * 100), location.href
    ]);
    if (sig !== lastSig) {
      lastSig = sig;
      window.postMessage(Object.assign({ source: 'ump-media-page' }, data), '*');
    }
  }

  function clickFirst(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && visible(el)) { el.click(); return true; }
    }
    return false;
  }

  function clickByText(patterns, scope) {
    var root = scope || document;
    var els = Array.prototype.slice.call(root.querySelectorAll('button,[role="button"],a'));
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!visible(el)) continue;
      var s = ((el.getAttribute('aria-label') || '') + ' ' +
               (el.getAttribute('title') || '') + ' ' +
               (el.getAttribute('data-test-id') || '') + ' ' +
               (el.className || '')).toLowerCase();
      for (var j = 0; j < patterns.length; j++) {
        if (s.indexOf(patterns[j]) !== -1) { el.click(); return true; }
      }
    }
    return false;
  }

  function dispatchKey(key, shift) {
    var ev = new KeyboardEvent('keydown', {
      key: key, code: 'Key' + key, shiftKey: !!shift, bubbles: true, cancelable: true
    });
    (document.activeElement || document.body).dispatchEvent(ev);
    document.dispatchEvent(ev);
  }

  function yandexSlider() {
    return document.querySelector('[data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"] input[type="range"]') ||
           document.querySelector('input[type="range"][class*="VibePlayerbarMeta_slider"]');
  }

  function yandexVolume() {
    return document.querySelector('[data-test-id="CHANGE_VOLUME_SLIDER"] input[type="range"]') ||
           document.querySelector('input[type="range"][aria-label*="громк"]');
  }

  function setRange(el, value) {
    if (!el) return false;
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function command(action, value) {
    var el = activeMedia();
    if (action === 'play') {
      if (el) {
        var p = el.play();
        if (p && p.catch) p.catch(function () {});
        return true;
      }
      if (IS_YA) {
        if (!yandexPlaying()) clickFirst(['[data-test-id="PLAY_BUTTON"]']);
        return true;
      }
      if (IS_YT) return clickFirst(['.ytp-play-button']);
      if (IS_VK) return clickFirst(['.audio_player__btn--play', '[class*="audio_player"] [class*="play"]', '[class*="AudioPlayer"] [class*="play"]']);
      return false;
    }
    if (action === 'pause') {
      if (el) { el.pause(); return true; }
      if (IS_YA) {
        if (yandexPlaying()) clickFirst(['[data-test-id="PLAY_BUTTON"]']);
        return true;
      }
      if (IS_YT) return clickFirst(['.ytp-play-button']);
      if (IS_VK) return clickFirst(['.audio_player__btn--play', '[class*="audio_player"] [class*="play"]', '[class*="AudioPlayer"] [class*="play"]']);
      return false;
    }
    if (action === 'seek') {
      var v = Math.max(0, Number(value) || 0);
      if (el && isFinite(el.duration) && el.duration > 0) { el.currentTime = v; return true; }
      if (IS_YA) return setRange(yandexSlider(), v);
      return false;
    }
    if (action === 'volume') {
      var vol = Math.max(0, Math.min(1, Number(value) || 0));
      if (el) { el.volume = vol; el.muted = vol === 0; return true; }
      if (IS_YA) return setRange(yandexVolume(), Math.round(vol * 100));
      return false;
    }
    if (action === 'next') {
      if (IS_YT) {
        if (clickFirst(['.ytp-next-button'])) return true;
        dispatchKey('N', true);
        return true;
      }
      if (IS_YA) return clickFirst(['[data-test-id="NEXT_TRACK_BUTTON"]', '[class*="skipButton"]']);
      if (IS_VK) {
        var root = document.querySelector('.audio_player, [class*="AudioPlayer"], [class*="audio_player"]');
        if (clickFirst(['.audio_player__btn--next', '[class*="audio_player"] [class*="next"]', '[class*="AudioPlayer"] [class*="next"]'])) return true;
        return clickByText(['следующ', 'next'], root);
      }
      return false;
    }
    if (action === 'prev') {
      if (IS_YT) {
        if (clickFirst(['.ytp-prev-button'])) return true;
        dispatchKey('P', true);
        return true;
      }
      if (IS_YA) return clickFirst(['[data-test-id="PREVIOUS_TRACK_BUTTON"]', '[class*="skipButton"]']);
      if (IS_VK) {
        var root2 = document.querySelector('.audio_player, [class*="AudioPlayer"], [class*="audio_player"]');
        if (clickFirst(['.audio_player__btn--prev', '[class*="audio_player"] [class*="prev"]', '[class*="AudioPlayer"] [class*="prev"]'])) return true;
        return clickByText(['предыдущ', 'prev'], root2);
      }
      return false;
    }
    if (action === 'load' && value) {
      location.href = String(value);
      return true;
    }
    return false;
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || d.source !== 'ump-media-cmd') return;
    try { command(d.action, d.value); } catch (e) {}
    setTimeout(snapshot, 150);
    setTimeout(snapshot, 800);
  });

  setInterval(snapshot, 1000);
  setTimeout(snapshot, 400);
})();
