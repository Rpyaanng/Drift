// Drift — runs in every Surf page and frame (see web.js): scrolling with the middle mouse button, as Chrome does it on Windows.
// Electron leaves Chromium's own autoscroll off, so it's done here. A middle press on a part of the page that scrolls (not on a link,
// a box to type in or a control) leaves a marker where it was pressed; the page then scrolls towards the pointer, the faster the
// further it is from the marker. Let go after dragging and it stops; let go without dragging and it keeps on until the next click,
// key or wheel turn. While it runs, a sheet over the page takes the pointer, so the click that ends it lands on nothing.
// It runs in the frame's isolated world, so the page's own scripts can't see or change it.
(() => {
  const DEAD = 14;       // px round the marker where nothing moves
  const MAX = 9000;      // px per second
  const SKIP = 'a[href], area[href], input, textarea, select, button, label, summary, video, audio, embed, object, iframe, [role="button"], [role="link"], [role="slider"], [role="scrollbar"]';
  const MOUSE = ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'auxclick', 'contextmenu'];
  let on = null;         // { el (null: the viewport), ax: { x, y }, x, y, mx, my, far, fx, fy, last, raf, host }
  let swallowUntil = 0;  // the presses that ended it: their mouseup, click and menu go nowhere

  const overflowOk = (v) => v === 'auto' || v === 'scroll' || v === 'overlay';
  function boxAxes(el) {
    const s = getComputedStyle(el);
    return { x: overflowOk(s.overflowX) && el.scrollWidth - el.clientWidth > 1, y: overflowOk(s.overflowY) && el.scrollHeight - el.clientHeight > 1 };
  }
  function viewAxes() {
    const se = document.scrollingElement || document.documentElement;
    if (!se) return { x: false, y: false };
    const hs = getComputedStyle(document.documentElement), bs = document.body ? getComputedStyle(document.body) : null;
    // html's overflow decides the viewport's; while html's is visible, body's is passed up to it
    const ov = (ax) => { const h = ax === 'x' ? hs.overflowX : hs.overflowY; return h === 'visible' && bs ? (ax === 'x' ? bs.overflowX : bs.overflowY) : h; };
    const shut = (v) => v === 'hidden' || v === 'clip';
    return { x: !shut(ov('x')) && se.scrollWidth - innerWidth > 1, y: !shut(ov('y')) && se.scrollHeight - innerHeight > 1 };
  }
  // The nearest thing under the press that scrolls: a box on the way up, else the page itself
  function scroller(path) {
    for (const n of path) {
      if (!n || n.nodeType !== 1) continue;
      if (n === document.documentElement || n === document.body) break;
      const ax = boxAxes(n);
      if (ax.x || ax.y) return { el: n, ax };
    }
    const ax = viewAxes();
    return ax.x || ax.y ? { el: null, ax } : null;
  }

  const speed = (d) => { const a = Math.abs(d) - DEAD; return a > 0 ? Math.sign(d) * Math.min(MAX, 4 * Math.pow(a, 1.2)) : 0; };
  function step(t) {
    if (!on) return;
    const dt = on.last ? Math.min(120, t - on.last) / 1000 : 0;       // (a tab drawn at a low frame rate still scrolls at full speed; a long stall doesn't jump)
    on.last = t;
    if (on.el && !on.el.isConnected) { end(); return; }
    on.fx += on.ax.x ? speed(on.mx - on.x) * dt : 0;
    on.fy += on.ax.y ? speed(on.my - on.y) * dt : 0;
    const dx = Math.trunc(on.fx), dy = Math.trunc(on.fy);
    on.fx -= dx; on.fy -= dy;
    if (dx || dy) (on.el || window).scrollBy({ left: dx, top: dy, behavior: 'instant' });       // (instant: a page's smooth scrolling would lag every step)
    on.raf = requestAnimationFrame(step);
  }
  function aim() {
    const dx = on.ax.x ? on.mx - on.x : 0, dy = on.ax.y ? on.my - on.y : 0;
    const dir = (Math.abs(dy) > DEAD ? (dy < 0 ? 'n' : 's') : '') + (Math.abs(dx) > DEAD ? (dx < 0 ? 'w' : 'e') : '');
    on.host.style.cursor = dir ? dir + '-resize' : on.ax.x && on.ax.y ? 'all-scroll' : on.ax.y ? 'ns-resize' : 'ew-resize';
  }

  function mark(x, y, ax) {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;cursor:all-scroll';
    const root = host.attachShadow({ mode: 'closed' });
    const tri = (r) => `<path d="M14 3.5l4 4.5h-8z" transform="rotate(${r} 14 14)"/>`;
    root.innerHTML = `<style>
      svg { position: fixed; left: ${x - 14}px; top: ${y - 14}px; width: 28px; height: 28px; pointer-events: none; filter: drop-shadow(0 1px 2px rgba(0,0,0,.35)); }
    </style><svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="13" fill="rgba(255,255,255,.92)" stroke="rgba(0,0,0,.45)" stroke-width="1"/>
      <g fill="#3c4043">${ax.y ? tri(0) + tri(180) : ''}${ax.x ? tri(90) + tri(270) : ''}<circle cx="14" cy="14" r="2"/></g></svg>`;
    document.documentElement.append(host);
    return host;
  }

  const onMouse = (e) => {
    if (on && (e.type === 'mousemove' || e.type === 'pointermove')) { on.mx = e.clientX; on.my = e.clientY; on.far = Math.max(on.far, Math.hypot(on.mx - on.x, on.my - on.y)); aim(); }
    if (on && e.type === 'mousedown') { end(); swallowUntil = Infinity; }       // any press ends it, and goes no further (until it's let go)
    else if (on && e.type === 'mouseup' && e.button === 1 && on.far > DEAD) { end(); swallowUntil = performance.now() + 60; }       // let go after a drag
    else if (!on && e.type === 'mouseup' && swallowUntil === Infinity) swallowUntil = performance.now() + 60;       // (its click or menu follows at once)
    else if (!on && performance.now() > swallowUntil) { listen(false); return; }
    e.stopImmediatePropagation();
    if (e.cancelable && e.type.startsWith('mouse') && e.type !== 'mousemove') e.preventDefault();       // (not a pointerdown: that would keep its mousedown, which ends this, from coming)
  };
  const onKey = (e) => { if (!on) return; end(); if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); } };
  const stop = () => end();
  let listening = false;
  function listen(yes) {
    if (yes === listening) return;
    listening = yes;
    const fn = yes ? addEventListener : removeEventListener;
    for (const type of MOUSE) fn(type, onMouse, true);
    fn('keydown', onKey, true); fn('wheel', stop, true); fn('blur', stop); fn('pagehide', stop);
    (yes ? document.addEventListener : document.removeEventListener).call(document, 'visibilitychange', stop);
  }
  function end() {
    if (!on) return;
    cancelAnimationFrame(on.raf);
    on.host.remove();
    on = null;
    swallowUntil = performance.now() + 60;
  }

  // On the way back up (not captured), so a page that takes middle presses itself, and says so, keeps them
  addEventListener('mousedown', (e) => {
    if (on || e.button !== 1 || e.defaultPrevented || !e.isTrusted) return;
    const path = e.composedPath();
    if (path.some((n) => n && n.nodeType === 1 && (n.isContentEditable || n.matches(SKIP)))) return;
    const s = scroller(path);
    if (!s) return;
    e.preventDefault();
    on = { el: s.el, ax: s.ax, x: e.clientX, y: e.clientY, mx: e.clientX, my: e.clientY, far: 0, fx: 0, fy: 0, last: 0, raf: 0, host: mark(e.clientX, e.clientY, s.ax) };
    aim();
    swallowUntil = 0;
    listen(true);
    on.raf = requestAnimationFrame(step);
  });
})();
