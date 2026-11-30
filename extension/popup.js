const $ = s => document.querySelector(s);

function send(msg) {
  return new Promise(resolve => {
    try {
      chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; resolve(r); });
    } catch (e) { resolve(null); }
  });
}

function esc(s) {
  return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function sourceName(s) {
  return ({ youtube: 'YouTube', yandex: 'Яндекс', vk: 'VK', audio: 'AUDIO' }[s] || String(s || '').toUpperCase());
}

async function render() {
  const site = await send({ type: 'getSiteUrl' });
  if (site && site.url && document.activeElement !== $('#siteUrl')) $('#siteUrl').value = site.url;

  const r = await send({ type: 'getState' });
  const state = (r && r.state) || { allTracks: [] };
  const list = state.allTracks || [];
  const el = $('#list');
  el.innerHTML = '';
  if (!list.length) {
    el.innerHTML = '<div class="empty">Пока пусто. Включи музыку на VK / Яндекс / YouTube.</div>';
  } else {
    list.slice().reverse().slice(0, 60).forEach(t => {
      const d = document.createElement('div');
      d.className = 'item';
      d.innerHTML =
        (t.cover ? `<img src="${esc(t.cover)}" alt="">` : '<img alt="">') +
        `<div class="txt"><b>${esc(t.title || 'Без названия')}</b><small>${esc(t.artist || sourceName(t.source))}</small></div>`;
      el.append(d);
    });
  }

  const m = await send({ type: 'getMediaTabs' });
  const tabs = (m && m.tabs) || [];
  const mediaEl = $('#media');
  mediaEl.innerHTML = '';
  if (!tabs.length) {
    mediaEl.innerHTML = '<div class="empty">Нет активных вкладок с музыкой.</div>';
  } else {
    tabs.forEach(t => {
      const d = document.createElement('div');
      d.className = 'item';
      const track = t.track || {};
      d.innerHTML =
        `<span class="dot${t.playing ? '' : ' off'}"></span>` +
        (track.cover ? `<img src="${esc(track.cover)}" alt="">` : '<img alt="">') +
        `<div class="txt"><b>${esc(track.title || 'Вкладка')}</b><small>${esc(track.artist || sourceName(t.source))}${t.playing ? ' · играет' : ' · пауза'}</small></div>`;
      mediaEl.append(d);
    });
  }
}

$('#saveUrl').onclick = async () => {
  await send({ type: 'setSiteUrl', url: $('#siteUrl').value.trim() });
  render();
};

$('#open').onclick = async () => {
  const r = await send({ type: 'openPlayer' });
  if (r && r.ok) { window.close(); return; }
  const url = $('#siteUrl').value.trim();
  if (url) {
    await send({ type: 'setSiteUrl', url });
    const r2 = await send({ type: 'openPlayer' });
    if (r2 && r2.ok) window.close();
  } else {
    alert('Вставь адрес сайта плеера (например, https://username.github.io/repo/) и нажми OK.');
  }
};

$('#clear').onclick = async () => {
  if (!confirm('Очистить все треки и плейлисты?')) return;
  await send({ type: 'clear' });
  render();
};

render();
setInterval(render, 2000);
