// The cats (Summon the cats), drawn once, then only moved.
//
// The drawing is the SVG in index.html (#coCat). It's never shown: each piece of it (the glow, the tail, the body, the eyes,
// and asleep the whole cat and each "z") is drawn once into a small bitmap, gradients, mask, blur and glow baked in, and
// the cats are stacks of <img>s that CSS only moves and fades (style.css). Drawn live, every awake cat had every window
// draw it again 60 times a second, all in Chromium's one GPU process, and with many cats that left no room for a 60 fps
// video in Surf (docs/plans/cats.md).
//
// The bitmaps are drawn again when what they depend on changes: the theme's accent (their colours are mixed from it), the
// window's devicePixelRatio, or the cat's size (--cat-w follows the window's width).
(() => {
  const VB = { x: 150, y: 90, w: 1360, h: 820 };       // the drawing's viewBox
  const PAD = 56;          // CSS px of room around the cat for its glow (its wider blur fades out ~48 px out; the old clip-path left 60)
  const HEAD = 1.1;        // drawn a little larger than shown, so it stays sharp at the top of a breath
  const CUT = .063;        // the paws end 6.3% above the drawing's bottom: nothing below is shown
  // the glow around the whole cat (it was a CSS drop-shadow on it): two blurs, in CSS px, awake and asleep. Their colours are
  // --cat-glow1 and --cat-glow2 in style.css
  const GLOW = { awake: [2, 8], asleep: [2, 6] };
  const COLOURS = ['base', 'mid', 'hi', 'rim', 'lo', 'shade', 'deep', 'dark', 'glow1', 'glow2', 'z'];
  // the layers, back to front. Awake, the glows sit behind everything (as the drop-shadow did), each moving with its piece
  const AWAKE = ['haloBang', 'haloTail', 'haloBody', 'bang', 'tail', 'body', 'eyes'];
  const ASLEEP = ['sleep', 'z1', 'z2', 'z3'];
  // happy eyes (^ ^), shown in place of the open ones while a cat is pleased (petted, greeted, stretching: app.js catMotion)
  const MOOD = ['joy'];
  // what a cat "says" in a little picture above its head, drawn once like the rest (catEmote in app.js): EMOTE_W of the cat's width
  const EMOTES = ['heart', 'bang', 'huh', 'note'], EMOTE_W = .62;
  const GAP = 1800;       // least time between two re-bakes (a cycling palette changes continually)

  let tpl = null, pivots = null, drawnKey = '', lastDraw = 0, busy = false, inited = false, syncTimer = 0, pendingSync = false;
  const urls = {}, probes = {};
  const toBlobUrl = (c) => new Promise((res) => c.toBlob((b) => res(b ? URL.createObjectURL(b) : c.toDataURL('image/png')), 'image/png'));

  const probe = (cls) => {
    const d = document.createElement('div'); d.className = cls;
    d.style.cssText = 'position:fixed;left:-9999px;top:0;height:1px;width:var(--cat-w);color:var(--accent);visibility:hidden;pointer-events:none';
    d._c = {};
    for (const n of COLOURS) { const i = document.createElement('i'); i.style.color = `var(--cat-${n})`; d.append(i); d._c[n] = i; }
    document.body.append(d); return d;
  };
  const keyNow = () => [document.body.dataset.holiday, getComputedStyle(probes.awake).color, devicePixelRatio || 1, probes.awake.getBoundingClientRect().width].join('|');

  // the template, cut down to some of its pieces: keepOnly keeps those (with their parents, for their fill and filter, and
  // the <defs>); drop removes some
  const keepOnly = (svg, sel) => {
    const keep = [...svg.querySelectorAll(sel)];
    const walk = (el) => {
      for (const ch of [...el.children]) {
        if (ch.tagName === 'defs' || keep.includes(ch)) continue;
        if (keep.some((k) => ch.contains(k))) walk(ch); else ch.remove();
      }
    };
    walk(svg); return svg;
  };
  const drop = (svg, sel) => { svg.querySelectorAll(sel).forEach((e) => e.remove()); return svg; };
  const set = (svg, sel, attrs) => { svg.querySelectorAll(sel).forEach((e) => { for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v); }); return svg; };
  const PIECES = {
    bang: (s) => keepOnly(s, '.catBang'),
    tail: (s) => keepOnly(s, '.catTail'),
    body: (s) => drop(s, '.catBang, .catTail, .catEyes, .catShut, .catJoy, .catZ'),
    eyes: (s) => keepOnly(s, '.catEyes'),
    joy: (s) => keepOnly(s, '.catJoy'),
    // asleep it's a bright ghost: its colours lighter (style.css .catPaint.asleep), its fur faded right down as one piece (so
    // no overlaps show through), eyes shut. The face stays solid, light and glowing, a little bolder: dark lines over fur that
    // faint vanished into the scene
    sleep: (s) => set(set(set(drop(s, '.catBang, .catEyes, .catJoy, .catZ'), '.catFur', { opacity: .15 }), '.catFace', { opacity: 1 }),
      '.catShut, .catMouth', { stroke: 'var(--cat-rim)', 'stroke-width': 34 }),
    z: (n, z) => (s) => set(keepOnly(s, `.catZ > path:nth-child(${n})`), '.catZ', { stroke: z }),
  };

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  async function render(piece, g, col) {
    const svg = piece(tpl.cloneNode(true));
    const hat = window.HolidayArt?.hats[document.body.dataset.holiday];
    if (hat && svg.querySelector('.catMouth')) svg.querySelector('.catBody').insertAdjacentHTML('beforeend', hat);
    svg.removeAttribute('id'); svg.removeAttribute('aria-hidden'); svg.removeAttribute('style');
    svg.setAttribute('viewBox', `${g.x0} ${g.y0} ${g.vw} ${g.vh}`); svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('width', g.cw); svg.setAttribute('height', g.chFull);
    // a stand-alone SVG image can't see CSS variables: each is swapped for its colour
    const text = new XMLSerializer().serializeToString(svg).replace(/var\(--cat-(\w+)\)/g, (m, n) => col[n] || m);
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
    await img.decode();
    const c = canvas(g.cw, g.chFull); c.getContext('2d').drawImage(img, 0, 0, g.cw, g.chFull); return c;
  }
  // just the glow around a piece (none of the piece): drop-shadow(r1 glow1) then drop-shadow(r2 glow2), as CSS did it (the
  // second blurs the piece with the first glow). The piece is drawn far off the canvas, and only its shadow lands on it
  const OFF = 20000;
  const shadowOnly = (dst, src, color, blur) => {
    const x = dst.getContext('2d'); x.save(); x.shadowColor = color; x.shadowBlur = blur; x.shadowOffsetX = OFF; x.drawImage(src, -OFF, 0); x.restore();
  };
  function halo(c, col, radii, k) {
    // (Chromium blurs a CSS drop-shadow with its length as the standard deviation; a canvas shadowBlur is twice that)
    const [r1, r2] = radii.map((r) => 2 * r * k);
    const lit = canvas(c.width, c.height), lx = lit.getContext('2d');
    lx.shadowColor = col.glow1; lx.shadowBlur = r1; lx.drawImage(c, 0, 0);       // the piece with its first glow
    const out = canvas(c.width, c.height);
    shadowOnly(out, lit, col.glow2, r2); shadowOnly(out, c, col.glow1, r1);
    return out;
  }
  // the emotes: a flat sticker each, in Drift's ink outline, with a soft glow. s: its size in CSS px, k: device px per CSS px
  function emote(kind, s, k, col) {
    const n = Math.ceil(s * k), c = canvas(n, n), x = c.getContext('2d'), u = n / 100;       // drawn on a 100 × 100 grid
    x.scale(u, u); x.lineJoin = 'round'; x.lineCap = 'round';
    x.shadowColor = col.glow2; x.shadowBlur = 3 * k;       // (a shadow's blur ignores the scale)
    const ink = '#1a1230', inked = (fill, w = 9) => { x.lineWidth = w; x.strokeStyle = ink; x.stroke(); x.shadowColor = 'transparent'; x.fillStyle = fill; x.fill(); };
    if (kind === 'heart') {
      x.beginPath(); x.moveTo(50, 86);
      x.bezierCurveTo(18, 64, 8, 46, 12, 32); x.bezierCurveTo(16, 14, 42, 10, 50, 30);
      x.bezierCurveTo(58, 10, 84, 14, 88, 32); x.bezierCurveTo(92, 46, 82, 64, 50, 86); x.closePath();
      inked('#ff8fb8');
      x.beginPath(); x.ellipse(30, 32, 7, 4, -0.6, 0, 7); x.fillStyle = 'rgba(255,255,255,.7)'; x.fill();
    } else if (kind === 'note') {
      x.beginPath(); x.ellipse(34, 74, 15, 11, -0.4, 0, 7); x.moveTo(47, 70); x.lineTo(47, 16); x.lineTo(80, 26); x.lineTo(80, 40); x.lineTo(47, 30);
      x.lineWidth = 22; x.strokeStyle = ink; x.stroke(); x.shadowColor = 'transparent';
      x.lineWidth = 8; x.strokeStyle = col.z; x.stroke(); x.fillStyle = col.z; x.beginPath(); x.ellipse(34, 74, 15, 11, -0.4, 0, 7); x.fill();
    } else {       // "!" or "?": a fat letter in the z's colour
      x.font = '900 88px "Segoe UI", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const t = kind === 'bang' ? '!' : '?';
      x.lineWidth = 14; x.strokeStyle = ink; x.strokeText(t, 50, 54); x.shadowColor = 'transparent'; x.fillStyle = col.z; x.fillText(t, 50, 54);
    }
    return toBlobUrl(c);
  }
  const finish = (c, g) => { const o = canvas(g.cw, g.ch); o.getContext('2d').drawImage(c, 0, 0); return toBlobUrl(o); };       // cut at the paw line
  const finishData = (c, g) => { const o = canvas(g.cw, g.ch); o.getContext('2d').drawImage(c, 0, 0); return o.toDataURL('image/png'); };

  // the size and colours to draw at now
  function geometry() {
    const rectW = probes.awake.getBoundingClientRect().width, W = rectW || 33, k = (devicePixelRatio || 1) * HEAD;
    const key = keyNow();
    const u = VB.w / W, H = W * VB.h / VB.w, bw = W + 2 * PAD, bh = H * (1 - CUT) + PAD;
    // the canvas covers the cat and PAD around it, to the paw line; drawn PAD further down, so what's below the line still
    // casts its glow up, as it did before it was cut off
    const cw = Math.ceil(bw * k), ch = Math.ceil(bh * k), chFull = Math.ceil((bh + PAD) * k);
    const g = { cw, ch, chFull, x0: VB.x - PAD * u, y0: VB.y - PAD * u, vw: cw / k * u, vh: chFull / k * u };
    const cols = {};
    for (const s of ['awake', 'asleep']) cols[s] = Object.fromEntries(COLOURS.map((n) => [n, getComputedStyle(probes[s]._c[n]).color]));
    return { key, W: rectW, k, u, g, cols };
  }

  async function draw() {
    if (!ensureInit()) return;
    busy = true;
    try {
      const { key, W, k, u, g, cols } = geometry(), { cw, ch } = g;
      const a = cols.awake, z = cols.asleep;
      const ew = Math.round(W * EMOTE_W) || 12;
      const tasks = [];
      const put = (name, p) => tasks.push(p.then((url) => [name, url]));
      for (const p of ['bang', 'tail', 'body']) {
        const rendered = render(PIECES[p], g, a);
        put(p, rendered.then((c) => finish(c, g)));
        put('halo' + p[0].toUpperCase() + p.slice(1), rendered.then((c) => finish(halo(c, a, GLOW.awake, k), g)));
      }
      put('eyes', render(PIECES.eyes, g, a).then((c) => finish(c, g)));
      put('joy', render(PIECES.joy, g, a).then((c) => finish(c, g)));
      for (const e of EMOTES) put('emote-' + e, emote(e, ew, k / HEAD, a));
      // asleep nothing moves, so the glow is baked into each picture
      const still = (piece) => render(piece, g, z).then((c) => { const o = halo(c, z, GLOW.asleep, k); o.getContext('2d').drawImage(c, 0, 0); return finish(o, g); });
      put('sleep', still(PIECES.sleep));
      for (let n = 1; n <= 3; n++) put('z' + n, still(PIECES.z(n, z.z)));
      const out = Object.fromEntries(await Promise.all(tasks));
      const oldUrls = Object.values(urls).filter((v) => typeof v === 'string' && v.startsWith('blob:'));
      Object.assign(urls, out);
      // where the images sit, and the pivots, in CSS px of the image (the tail and eyes turn about the same points as before)
      const st = document.documentElement.style, at = (x, y) => `${((x - g.x0) / u).toFixed(2)}px ${((y - g.y0) / u).toFixed(2)}px`;
      st.setProperty('--cat-pad', PAD + 'px'); st.setProperty('--cat-iw', (cw / k).toFixed(2) + 'px'); st.setProperty('--cat-ih', (ch / k).toFixed(2) + 'px'); st.setProperty('--cat-ew', ew + 'px');
      st.setProperty('--cat-tail-o', at(...pivots.tail)); st.setProperty('--cat-eyes-o', at(...pivots.eyes));
      document.querySelectorAll('.coCat img[data-l]').forEach((i) => { i.src = urls[i.dataset.l]; });
      document.querySelectorAll('.coCat img.catEmote[data-e]').forEach((i) => { const u0 = urls['emote-' + i.dataset.e]; if (u0) i.src = u0; });
      if (oldUrls.length) setTimeout(() => { for (const u0 of oldUrls) URL.revokeObjectURL(u0); }, 2000);
      drawnKey = key; lastDraw = performance.now();
    } catch (e) { console.warn('cats: drawing failed', e); lastDraw = performance.now(); }
    busy = false;
    if (pendingSync) { pendingSync = false; sync(false); }
  }

  function ensureInit() {
    if (inited) return true;
    if (!tpl) return false;
    inited = true;
    probes.awake = probe('catPaint'); probes.asleep = probe('catPaint asleep');
    // the pivots, from the drawing's own boxes (what transform-box: fill-box used): the tail at 13% / 91% of its box, the
    // eyes about their middle. getBBox needs it laid out, so it's put in the page, hidden, for a moment
    const hold = document.createElement('div');
    hold.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:120px;visibility:hidden;pointer-events:none';
    const s = tpl.cloneNode(true); s.removeAttribute('id'); s.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    s.style.cssText = 'width:200px;height:120px'; hold.append(s); document.body.append(hold);
    const tb = s.querySelector('.catTail').getBBox(), eb = s.querySelector('.catEyes').getBBox();
    hold.remove();
    pivots = { tail: [tb.x + tb.width * .13, tb.y + tb.height * .91], eyes: [eb.x + eb.width / 2, eb.y + eb.height / 2] };
    let resizeTimer = 0;
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => sync(false), 150); };
    addEventListener('resize', onResize, { passive: true });
    if (window.driftKit && window.driftKit.onDprChange) window.driftKit.onDprChange(onResize);
    return true;
  }

  function sync(immediate) {
    if (!tpl) return;
    const anyHere = !!document.querySelector('.coCat.here');
    if (!anyHere) return;
    if (!inited) { ensureInit(); draw(); return; }
    if (busy) { pendingSync = true; return; }
    const wait = immediate ? 0 : Math.max(0, GAP - (performance.now() - lastDraw));
    if (wait > 0) {
      if (!syncTimer) syncTimer = setTimeout(() => { syncTimer = 0; sync(false); }, wait + 20);
      return;
    }
    if (keyNow() !== drawnKey) draw();
  }

  window.Cats = {
    // tpl: the drawing (#coCat), already taken out of the page. Rasterisation waits until a cat is actually shown.
    start(t) { tpl = t; },
    sync,
    ensure() { if (!inited && ensureInit()) draw(); else if (inited && busy) pendingSync = true; else if (inited && keyNow() !== drawnKey) draw(); },
    // one cat: a box the size of the drawing, holding the layers (clipped at the paw line)
    make() {
      const c = document.createElement('div'), clip = document.createElement('div');
      c.className = 'coCat'; clip.className = 'catClip'; c.append(clip);
      for (const l of [...AWAKE, ...MOOD, ...ASLEEP]) {
        const i = document.createElement('img');
        i.alt = ''; i.draggable = false; i.dataset.l = l; i.className = `cl-${l} ${AWAKE.includes(l) ? 'catAwake' : MOOD.includes(l) ? 'catMood' : 'catAsleep'}`;
        if (urls[l]) i.src = urls[l];
        clip.append(i);
      }
      // the emote above its head, outside the clip (and not turned with the cat when it faces the other way)
      const e = document.createElement('img');
      e.alt = ''; e.draggable = false; e.className = 'catEmote';
      c.append(e);
      return c;
    },
    // the emote picture for one kind ('heart', 'bang', 'huh', 'note'); app.js sets data-e and src together
    emote: (kind) => urls['emote-' + kind] || '',
    // for the test (DRIFT_TESTCATS): the whole cat awake at rest drawn as one piece, its glow by CSS's own drop-shadow, the way
    // it was shown before, to hold the stacked layers up against
    async reference() {
      ensureInit();
      const { k, g, cols: { awake: a } } = geometry(), c = await render((s) => drop(s, '.catShut, .catJoy, .catZ'), g, a);
      const o = canvas(g.cw, g.chFull), x = o.getContext('2d');
      x.filter = `drop-shadow(0 0 ${GLOW.awake[0] * k}px ${a.glow1}) drop-shadow(0 0 ${GLOW.awake[1] * k}px ${a.glow2})`; x.drawImage(c, 0, 0);
      return finishData(o, g);
    },
  };
})();
