// Drift — the right-click menu of a Surf page (Back, Reload, Copy, Paste, Open link in new tab…), in every Surf page's main frame
// (registered by web.js). web.js hears the right-click (the page's 'context-menu') and picks what goes in it; this only draws it
// and says what was picked.
// It's drawn inside the page itself, not as a window of the PC's: an offscreen page (drawn on the graphics card, or the hub's Surf
// stream) has no screen for a menu window, and in the page it's in the picture friends see, so their pointers can use it the way
// the host's does. Their clicks and keys reach it as they reach the page (web.js input()).
// It runs in the frame's isolated world, in a closed shadow root, so the page's own scripts and styles can't see or change it.
const { ipcRenderer } = require('electron');

(() => {
  if (window.top !== window) return;       // (one menu for the whole page: drawn in its top frame, wherever the click was)
  let open = null;       // { host, token, items, at }
  const close = (tell) => {
    if (!open) return;
    const was = open; open = null;
    was.host.remove();
    removeEventListener('keydown', keys, true); removeEventListener('resize', lost);
    if (tell) ipcRenderer.send('surf-menu-pick', was.token, '');       // (nothing picked: web.js forgets it)
  };
  const lost = () => close(true);
  const pick = (i) => {
    if (!open) return;
    const it = open.items[i];
    if (!it || it.sep || it.off) return;
    const token = open.token;
    close(false);
    ipcRenderer.send('surf-menu-pick', token, it.id);
  };
  // The keyboard, while it's open: up and down move along it, Enter picks, Esc closes (web.js closes it on Esc too: a key the page
  // doesn't get). Nothing else reaches the page until it's gone.
  function keys(e) {
    if (!open) return;
    const k = e.key, rows = open.items.map((it, i) => (it.sep || it.off ? -1 : i)).filter((i) => i >= 0);
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === 'Escape') { close(true); return; }
    if (k === 'Enter' || k === ' ') { if (open.at >= 0) pick(open.at); return; }
    if (k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') return;
    if (!rows.length) return;
    const now = rows.indexOf(open.at);
    const next = k === 'Home' ? 0 : k === 'End' ? rows.length - 1 : now < 0 ? (k === 'ArrowDown' ? 0 : rows.length - 1) : (now + (k === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    mark(rows[next]);
  }
  function mark(i) {
    if (!open) return;
    open.at = i;
    for (const el of open.list.children) el.classList.toggle('on', +el.dataset.i === i);
  }
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : '#22c08a');
  function show(m) {
    close(false);
    const items = Array.isArray(m.items) ? m.items.slice(0, 40) : [];
    if (!items.length) return;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647';
    const root = host.attachShadow({ mode: 'closed' });
    const acc = hex(m.accent);
    root.innerHTML = `<style>
      .cover { position: fixed; inset: 0; }
      .menu { position: fixed; left: 0; top: 0; min-width: 220px; max-width: min(380px, 90vw); max-height: 90vh; overflow: auto; box-sizing: border-box; padding: 5px;
        background: rgba(20,22,30,.97); color: rgba(255,255,255,.92); border: 1px solid rgba(255,255,255,.1); border-radius: 10px;
        box-shadow: 0 14px 40px rgba(0,0,0,.5), 0 2px 8px rgba(0,0,0,.3); font: 13px/1.2 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
        color-scheme: dark; user-select: none; cursor: default; }
      .o { display: flex; align-items: center; gap: 24px; padding: 7px 12px 7px 12px; border-radius: 6px; white-space: nowrap; }
      .o span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .o kbd { font: inherit; font-size: 12px; color: rgba(255,255,255,.45); }
      .o:not(.off):hover, .o.on { background: color-mix(in srgb, ${acc} 30%, rgba(255,255,255,.04)); color: #fff; }
      .o.off { color: rgba(255,255,255,.32); }
      .o.off kbd { color: rgba(255,255,255,.2); }
      .o.b span { font-weight: 600; }
      .s { height: 1px; margin: 5px 8px; background: rgba(255,255,255,.09); }
      .menu::-webkit-scrollbar { width: 8px; } .menu::-webkit-scrollbar-thumb { background: rgba(255,255,255,.16); border-radius: 4px; }
    </style><div class="cover"></div><div class="menu" role="menu"></div>`;
    const cover = root.querySelector('.cover'), list = root.querySelector('.menu');
    items.forEach((it, i) => {
      const el = document.createElement('div');
      if (it.sep) { el.className = 's'; el.setAttribute('role', 'separator'); list.append(el); return; }
      el.className = 'o' + (it.off ? ' off' : '') + (it.bold ? ' b' : '');
      el.dataset.i = i;
      el.setAttribute('role', 'menuitem');
      const t = document.createElement('span'); t.textContent = String(it.label || '').slice(0, 120); el.append(t);
      if (it.key) { const k = document.createElement('kbd'); k.textContent = String(it.key).slice(0, 20); el.append(k); }
      el.addEventListener('pointermove', () => { if (!it.off) mark(i); });
      list.append(el);
    });
    // a click outside closes it, and goes no further (as a menu of the PC's own does); so does a scroll or another right-click
    const outside = (e) => { e.preventDefault(); e.stopPropagation(); close(true); };
    cover.addEventListener('pointerdown', outside);
    cover.addEventListener('wheel', outside, { passive: false });
    cover.addEventListener('contextmenu', (e) => e.preventDefault());
    list.addEventListener('contextmenu', (e) => e.preventDefault());
    list.addEventListener('pointerdown', (e) => e.preventDefault());       // (focus stays where it was: Paste goes into the box that was right-clicked)
    list.addEventListener('click', (e) => { const el = e.target.closest('.o'); if (el) pick(+el.dataset.i); });
    (document.body || document.documentElement).append(host);
    open = { host, token: String(m.token || ''), items, list, at: -1 };
    // where it was clicked, turned to stay on the page: to the left of the point and above it when there's no room to the right or below
    const w = list.offsetWidth, h = list.offsetHeight, x = +m.x || 0, y = +m.y || 0;
    list.style.left = Math.max(0, x + w > innerWidth ? Math.max(0, x - w) : x) + 'px';
    list.style.top = Math.max(0, y + h > innerHeight ? Math.max(0, y - h) : y) + 'px';
    addEventListener('keydown', keys, true); addEventListener('resize', lost);
  }
  // Report HTML5 fullscreen changes (offscreen windows with setFullScreenable(false) don't emit Electron's enter-html-full-screen)
  let wasFull = false;
  const fullSync = () => {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (on === wasFull) return;
    wasFull = on;
    try { ipcRenderer.send('surf-full', on); } catch { /* leaving */ }
  };
  document.addEventListener('fullscreenchange', fullSync, true);
  document.addEventListener('webkitfullscreenchange', fullSync, true);
  ipcRenderer.on('surf-menu', (_e, m) => { if (m && typeof m === 'object') show(m); else close(false); });
  addEventListener('pagehide', () => { close(true); if (wasFull) { wasFull = false; try { ipcRenderer.send('surf-full', false); } catch {} } });
})();
