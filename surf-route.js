// Drift — input for a page drawn offscreen, sent to the frame under the pointer.
// An offscreen page's mouse is played into it with webContents.sendInputEvent (web.js input()), and Electron gives those events
// to the page's top frame only: it never looks for which frame is under the point. A frame from another site (a video player
// embedded from elsewhere, uBlock Origin's element picker) runs in a process of its own, and never got a click, a scroll or the
// pointer at all. (Chromium's DevTools input for the whole page is no better offscreen: it can't find the frame either.)
// So the page is opened to the DevTools protocol (nothing is shown, and the page's scripts can't see it), which lists those
// frames and can find what is under a point. While a page has any, each mouse event is aimed: at the deepest such frame under
// the point, sent to that frame itself (Input.dispatchMouseEvent on its own session, at its own coordinates), or, over the page's
// own parts, by sendInputEvent as before. A page with none goes on exactly as before, straight to sendInputEvent.
//   route(wc, ev)    send `ev` (what sendInputEvent takes) to the page `wc`, to the frame it is for
//   watch(wc)        start following the page's frames now (as it is made: the frames it has are told of a moment later)
const routers = new WeakMap();
const AUTO = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };
const MOD_BITS = { alt: 1, control: 2, meta: 4, shift: 8 };
const HELD = { leftButtonDown: ['left', 1], rightButtonDown: ['right', 2], middleButtonDown: ['middle', 4] };
const TYPES = { mouseMove: 'mouseMoved', mouseDown: 'mousePressed', mouseUp: 'mouseReleased', mouseWheel: 'mouseWheel' };
const KEY_TYPES = { keyDown: 'rawKeyDown', keyUp: 'keyUp', char: 'char' };
// sendInputEvent's key names (web.js KEYS) as the DOM's, and Windows' key codes (letters and digits are their own capitals)
const DOM_KEY = { Space: ' ', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', Esc: 'Escape' };
const VK = { Backspace: 8, Tab: 9, Enter: 13, Escape: 27, Esc: 27, Space: 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, Left: 37, Up: 38, Right: 39, Down: 40, Insert: 45, Delete: 46 };
const vk = (k) => VK[k] || (/^F([1-9]|1[0-2])$/.test(k) ? 111 + +k.slice(1) : /^[a-z0-9]$/i.test(k) ? k.toUpperCase().charCodeAt(0) : 0);

function watch(wc) {
  let r = routers.get(wc);
  if (r) return r;
  // frames: sessionId -> { id, parent } (parent: '' the page). capture: where a press went, till its release. over: the frame the
  // pointer is in. focus: the frame last clicked in ('' the page), which the keys go to.
  r = { frames: new Map(), dead: false, queue: [], busy: false, capture: null, over: null, focus: '',
    scroll: null, scrollAt: 0, nonFrame: new Set(), boxCache: new Map(), moveAt: 0, lastAt: null };
  routers.set(wc, r);
  const clearCache = () => { r.scroll = null; r.scrollAt = 0; r.nonFrame.clear(); r.boxCache.clear(); r.lastAt = null; };
  wc.on('did-navigate', clearCache);
  const dbg = wc.debugger;
  try { if (!dbg.isAttached()) dbg.attach('1.3'); } catch { r.dead = true; return r; }       // (someone else has it: DevTools open on the page)
  dbg.on('message', (_e, method, params, sessionId) => {
    if (method === 'Target.attachedToTarget') {
      const s = params.sessionId, info = params.targetInfo || {};
      if (info.type !== 'iframe') { dbg.sendCommand('Runtime.runIfWaitingForDebugger', {}, s).catch(() => {}); return; }       // (workers and the like: not ours)
      r.frames.set(s, { id: info.targetId, parent: sessionId || '' });
      clearCache();
      dbg.sendCommand('Target.setAutoAttach', AUTO, s).catch(() => {});       // its own frames from other sites, inside it
    } else if (method === 'Target.detachedFromTarget') {
      r.frames.delete(params.sessionId);
      clearCache();
      if (r.capture && r.capture.s === params.sessionId) r.capture = null;
      if (r.over && r.over.s === params.sessionId) r.over = null;
      if (r.focus === params.sessionId) r.focus = '';
    }
  });
  dbg.on('detach', () => { r.dead = true; r.frames.clear(); clearCache(); r.capture = r.over = null; r.focus = ''; });
  dbg.sendCommand('Target.setAutoAttach', AUTO).catch(() => { r.dead = true; });
  return r;
}

const cmd = (wc, method, params, s) => wc.debugger.sendCommand(method, params, s || undefined);

// The frame from another site under (x, y), CSS pixels of the page's viewport: { s: its session ('' the page itself), x, y: its own coordinates }
async function hit(wc, r, x, y) {
  let at = { s: '', x, y };
  const now = Date.now();
  for (let depth = 0; depth < 6; depth++) {
    const kids = [...r.frames].filter(([, f]) => f.parent === at.s);
    if (!kids.length) break;
    // (getNodeForLocation takes a point on the document, not on screen: a page scrolled down to its video, as a forum thread is,
    // is looked up at the point plus how far it's scrolled. The box below comes back on screen.)
    let sx = 0, sy = 0;
    if (at.s === '' && r.scroll && now - r.scrollAt < 150) { sx = r.scroll.x; sy = r.scroll.y; }
    else {
      const m = await cmd(wc, 'Page.getLayoutMetrics', {}, at.s).catch(() => null);
      const v = (m && (m.cssLayoutViewport || m.layoutViewport)) || {};
      sx = v.pageX || 0; sy = v.pageY || 0;
      if (at.s === '') { r.scroll = { x: sx, y: sy }; r.scrollAt = now; }
    }
    const n = await cmd(wc, 'DOM.getNodeForLocation', { x: Math.round(at.x + sx), y: Math.round(at.y + sy), includeUserAgentShadowDOM: false, ignorePointerEventsNone: false }, at.s).catch(() => null);
    if (!n || !n.backendNodeId) break;
    const nodeKey = `${at.s}:${n.backendNodeId}`;
    if (r.nonFrame.has(nodeKey)) break;       // already checked: ordinary element, not a cross-origin iframe
    let cached = r.boxCache.get(nodeKey), kid, ox, oy;
    if (cached && now - cached.at < 200 && r.frames.has(cached.s)) {
      kid = [cached.s]; ox = cached.x; oy = cached.y;
    } else {
      const d = await cmd(wc, 'DOM.describeNode', { backendNodeId: n.backendNodeId }, at.s).catch(() => null);
      kid = d && d.node && /^(IFRAME|FRAME)$/i.test(d.node.nodeName) && d.node.frameId ? kids.find(([, f]) => f.id === d.node.frameId) : null;
      if (!kid) {
        if (r.nonFrame.size > 256) r.nonFrame.clear();
        r.nonFrame.add(nodeKey);
        break;       // the page's own (or a frame of its own site, which it hit-tests by itself)
      }
      const box = await cmd(wc, 'DOM.getBoxModel', { backendNodeId: n.backendNodeId }, at.s).catch(() => null);
      if (!box || !box.model) break;
      const q = box.model.content;       // [x1, y1, x2, y2, x3, y3, x4, y4]
      ox = Math.min(q[0], q[2], q[4], q[6]); oy = Math.min(q[1], q[3], q[5], q[7]);
      r.boxCache.set(nodeKey, { s: kid[0], x: ox, y: oy, x2: Math.max(q[0], q[2], q[4], q[6]), y2: Math.max(q[1], q[3], q[5], q[7]), at: now });
    }
    at = { s: kid[0], x: at.x - ox, y: at.y - oy };
  }
  return at;
}

// sendInputEvent's mouse event as the DevTools protocol's, at the frame's own point
function cdpMouse(ev, x, y) {
  const mods = (ev.modifiers || []).filter((m) => MOD_BITS[m] !== undefined).reduce((a, m) => a | MOD_BITS[m], 0);
  const held = (ev.modifiers || []).filter((m) => HELD[m]);
  const o = { type: TYPES[ev.type], x, y, modifiers: mods, buttons: held.reduce((a, m) => a | HELD[m][1], 0), button: ev.button || (held.length ? HELD[held[0]][0] : 'none') };
  if (ev.type === 'mouseDown' || ev.type === 'mouseUp') { o.clickCount = ev.clickCount || 1; o.buttons |= ev.type === 'mouseDown' ? ({ left: 1, right: 2, middle: 4 }[o.button] || 0) : 0; }
  if (ev.type === 'mouseWheel') { o.deltaX = -(ev.deltaX || 0); o.deltaY = -(ev.deltaY || 0); o.button = 'none'; }       // (sendInputEvent's wheel deltas are the other way round)
  return o;
}

// sendInputEvent's key event as the DevTools protocol's
function cdpKey(ev) {
  const k = String(ev.keyCode || ''), mods = (ev.modifiers || []).filter((m) => MOD_BITS[m] !== undefined).reduce((a, m) => a | MOD_BITS[m], 0);
  if (ev.type === 'char') { const text = k === '\r' ? '\r' : k; return { type: 'char', text, unmodifiedText: text, key: k === '\r' ? 'Enter' : k, modifiers: mods }; }
  return { type: KEY_TYPES[ev.type], key: DOM_KEY[k] || k, windowsVirtualKeyCode: vk(k), nativeVirtualKeyCode: vk(k), modifiers: mods };
}

async function deliver(wc, r, ev) {
  if (KEY_TYPES[ev.type]) {       // keys go to the frame last clicked in, as focus does
    if (ev.type === 'keyDown') { r.scroll = null; r.scrollAt = 0; }
    if (r.focus && r.frames.has(r.focus) && !r.dead) await cmd(wc, 'Input.dispatchKeyEvent', cdpKey(ev), r.focus).catch(() => wc.sendInputEvent(ev));
    else wc.sendInputEvent(ev);
    return;
  }
  if (!TYPES[ev.type] || r.dead || !r.frames.size) { wc.sendInputEvent(ev); return; }
  const z = wc.getZoomFactor() || 1, x = ev.x / z, y = ev.y / z;
  if (ev.type === 'mouseDown') { r.scroll = null; r.scrollAt = 0; r.boxCache.clear(); r.lastAt = null; }
  else if (ev.type === 'mouseWheel') { r.scroll = null; r.scrollAt = 0; }
  // A press and everything up to its release go where it went (a drag doesn't change frames on the way)
  let at;
  const now = Date.now();
  if (r.capture) at = { s: r.capture.s, x: x - r.capture.ox, y: y - r.capture.oy };
  else if ((ev.type === 'mouseMove' || ev.type === 'mouseWheel') && r.lastAt && now - r.moveAt < 65 && (!r.lastAt.s || r.frames.has(r.lastAt.s))) {
    // Throttle hover & wheel hit-tests (~15 Hz max) so moving/scrolling over a page doesn't force 60 Hz Blink layout/hit-tests via CDP
    at = r.lastAt.s ? { s: r.lastAt.s, x: x - r.lastAt.ox, y: y - r.lastAt.oy } : { s: '', x, y };
  } else {
    at = await hit(wc, r, x, y);
    if (ev.type === 'mouseMove' || ev.type === 'mouseWheel') { r.moveAt = now; r.lastAt = { s: at.s, ox: x - at.x, oy: y - at.y }; }
  }
  if (ev.type === 'mouseDown') { r.capture = { s: at.s, ox: x - at.x, oy: y - at.y }; r.focus = at.s; }
  if (ev.type === 'mouseUp') r.capture = null;
  // The pointer left a frame: it is told, so what it lit up under the pointer goes out
  if (r.over && r.over.s !== at.s && r.frames.has(r.over.s)) await cmd(wc, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: -1, y: -1, button: 'none' }, r.over.s).catch(() => {});
  r.over = at.s ? { s: at.s } : null;
  if (!at.s) { wc.sendInputEvent(ev); return; }
  await cmd(wc, 'Input.dispatchMouseEvent', cdpMouse(ev, at.x, at.y), at.s).catch(() => wc.sendInputEvent(ev));
}

// One at a time, in order. A move waiting behind others is replaced by a newer one (the pointer is where it is now).
function route(wc, ev) {
  if (!wc || wc.isDestroyed()) return;
  const r = routers.get(wc) || watch(wc);
  const aimed = TYPES[ev.type] ? r.frames.size > 0 : !!KEY_TYPES[ev.type] && !!r.focus;
  if (!r.busy && (r.dead || !aimed)) { wc.sendInputEvent(ev); return; }       // (the usual case: nothing to aim)
  const last = r.queue[r.queue.length - 1];
  if (ev.type === 'mouseMove' && last && last.type === 'mouseMove') r.queue[r.queue.length - 1] = ev;
  else if (ev.type === 'mouseWheel' && last && last.type === 'mouseWheel') {
    r.queue[r.queue.length - 1] = { ...ev, deltaX: (last.deltaX || 0) + (ev.deltaX || 0), deltaY: (last.deltaY || 0) + (ev.deltaY || 0) };
  } else r.queue.push(ev);
  if (r.busy) return;
  r.busy = true;
  (async () => {
    while (r.queue.length) {
      const e = r.queue.shift();
      if (wc.isDestroyed()) break;
      try { await deliver(wc, r, e); } catch { /* the page went */ }
    }
    r.busy = false;
  })();
}

module.exports = { route, watch };
