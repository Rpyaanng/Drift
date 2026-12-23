/* Drift — the little helpers every game screen had its own copy of (blackjack.js, roulette.js, poker.js, sketch.js,
   pachinko.js, crane.js, pusher.js, mines.js, scratch.js, stacker.js, derby.js). Each screen takes the ones it uses under the
   same names it always had:
     const { el, fmt, btn } = window.driftKit;
   Loaded before the game screens (renderer/index.html). */
(() => {
  // an element: a tag, its class, its text (put in as text, never as markup)
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  // a whole number of chips, with the thousands marked
  const fmt = (n) => Math.round(n).toLocaleString();
  // a bar's button: "bjBtn" and any classes of its own, what a click does, and whether it's off
  const btn = (label, cls, fn, off) => { const b = el('button', 'bjBtn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.onclick = fn; b.disabled = !!off; return b; };
  // a key pressed while typing into something (left alone by the games' keys)
  const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  // colours: '#rgb' or '#rrggbb' (spaces round it are let go) as [r, g, b]; two mixed (t: 0 the first, 1 the second); one
  // with an alpha
  function hexRgb(h) { h = String(h || '#000').trim().replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(a, b, t) { const x = hexRgb(a), y = hexRgb(b); return '#' + x.map((v0, i) => Math.round(v0 + (y[i] - v0) * t).toString(16).padStart(2, '0')).join(''); }
  function hexA(h, a) { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; }
  // fires when the window moves between monitors with different DPI scales (or zoom changes)
  function onDprChange(fn) {
    if (!window.matchMedia) return () => {};
    let mql = null, dead = false;
    const arm = () => {
      if (dead) return;
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mql.addEventListener('change', onChange, { once: true });
    };
    const onChange = () => {
      if (dead) return;
      arm();
      fn();
    };
    arm();
    return () => {
      dead = true;
      if (mql) mql.removeEventListener('change', onChange);
    };
  }
  // the cabinets' ink (outlines, the cats' faces), their lettering, and their party colours (confetti, shouts)
  const INK = '#1a1230';
  const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui';
  const PARTY = ['#ff4f8b', '#ffd84a', '#6fe8ff', '#b98cff', '#7dff9a', '#ff9a3c'];

  window.driftKit = Object.freeze({ el, fmt, btn, typing, hexRgb, mix, hexA, onDprChange, INK, FONT, PARTY });
})();
