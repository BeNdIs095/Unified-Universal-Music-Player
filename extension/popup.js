document.getElementById('clear').onclick = () => chrome.runtime.sendMessage({ type: 'clear' }, () => render());
document.getElementById('open').onclick = () => chrome.runtime.sendMessage({ type: 'openPlayer' });

function render() {
  chrome.runtime.sendMessage({ type: 'getTracks' }, (r) => {
    const list = (r && r.tracks) || [];
    const el = document.getElementById('list');
    el.innerHTML = '';
    if (!list.length) { el.innerHTML = '<div class="empty">Треков пока нет. Открой VK / Яндекс / YouTube.</div>'; return; }
    list.slice().reverse().forEach(t => {
      const d = document.createElement('div');
      d.className = 'item';
      d.innerHTML = `<b>${escape(t.title)}</b><small>${(t.artist||'')+' · '+t.source.toUpperCase()}</small>`;
      el.append(d);
    });
  });
}
function escape(s){return String(s||'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
render();
setInterval(render, 2000);