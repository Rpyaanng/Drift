// Drift — Surf's own pages, the ones a browser keeps for itself: drift://downloads, drift://history, drift://bookmarks and
// drift://settings (renderer/surf-pages.html, one page that shows whichever it was opened as). And what they show: the history
// of pages gone to, the bookmarks, and the browser's settings (the search engine, where downloads go…), kept here, per browser.
// The downloads themselves are web.js's (it has the DownloadItems); this asks it through `hooks`.
//
// Only the PC's own browser has these pages: the hub's browser is everyone's, and its settings and history aren't theirs to see.
//
// The pages' requests carry a token made fresh each run (x-drift-page), as the start page's do (see surf-home.js): a page of
// another origin can't read one of these pages to learn it.
//
// GET  /api/state                 { settings, adblock, engines, about }
// PUT  /api/settings              changes some settings (a JSON body of the ones changing)
// POST /api/folder                asks for a new downloads folder (a folder picker over Drift)
// POST /api/clear                 { history, downloads, cookies, cache, since }: clears what's ticked
// GET  /api/history?q=&before=&n= [{ id, u, t, at }] newest first
// POST /api/history-delete        { ids: [...] }
// GET  /api/bookmarks             [{ id, u, t, icon, at }]
// POST /api/bookmark              { u, t } adds; { id, remove: true } removes; { id, t, u } edits
// GET  /api/downloads             [{ id, name, file, url, site, total, got, state, at, speed, exists }]
// POST /api/download              { id, op }: open, show, pause, resume, cancel, retry, remove, clear, copy
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const TOKEN = crypto.randomBytes(16).toString('hex');

const PAGES = ['downloads', 'history', 'bookmarks', 'settings'];
const ENGINES = {
  google: { name: 'Google', q: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', q: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', q: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', q: 'https://search.brave.com/search?q=' },
  ecosia: { name: 'Ecosia', q: 'https://www.ecosia.org/search?q=' },
  startpage: { name: 'Startpage', q: 'https://www.startpage.com/do/search?q=' },
};
const DEFAULTS = { search: 'google', dlDir: '', dlAsk: false, dlPop: true, history: true };
const MAX_HISTORY = 5000, MAX_BOOKMARKS = 500;
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const isWeb = (u) => /^https?:\/\//i.test(String(u || ''));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const clip = (s, n) => String(s || '').replace(/[\x00-\x1f]/g, ' ').slice(0, n);

// a JSON file in Drift's data folder, read once and written a moment after each change
function store(file, empty) {
  let v = null, timer = null;
  const load = () => {
    if (v) return v;
    try { v = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { v = null; }
    if (!v || typeof v !== 'object') v = empty();
    return v;
  };
  const flush = () => { clearTimeout(timer); timer = null; if (v) { try { fs.writeFileSync(file(), JSON.stringify(v)); } catch { /* next time */ } } };
  const save = () => { if (!timer) timer = setTimeout(flush, 1500); };
  app.on('before-quit', flush);
  return { get: load, set: (x) => { v = x; save(); }, save, flush };
}

// hooks (web.js):
//   downloads()            the downloads, newest first, as the pages show them
//   dlAct(id, op)          does something with one (open, show, pause…); returns { error } if it can't
//   adblock() / setAdblock(on)   Drift's "Block adverts in Surf" setting
//   prefs() / setPrefs(p)  Drift's own settings for Surf, kept with Drift's (main.js state), shown here and nowhere else:
//                          { surfTheme, surfGpu, surfFit, windowed, displays: [{ key, index, width, height }] }
//   pickFolder(start)      a folder picker over Drift: resolves to a folder, or '' if none was picked
//   clearSite({ cookies, cache })   clears the browser's site data and/or its cache
//   accent()               { a, b }: Drift's accent colours
//   changed()              something the Surf bar shows changed (a bookmark, a setting)
module.exports = function createPages(part, hooks) {
  const tag = String(part || 'web').replace(/[^a-z0-9_-]+/gi, '_');
  const file = (what) => () => path.join(app.getPath('userData'), `surf-${what}-${tag}.json`);
  const settingsS = store(file('settings'), () => ({}));
  const historyS = store(file('history'), () => ({ list: [], next: 1 }));
  const marksS = store(file('bookmarks'), () => ({ list: [], next: 1 }));

  // ---- settings ----
  const settings = () => {
    const s = { ...DEFAULTS, ...settingsS.get() };
    if (!ENGINES[s.search]) s.search = DEFAULTS.search;
    return s;
  };
  function setSettings(p) {
    const s = settingsS.get(), was = settings();
    if (typeof p.search === 'string' && ENGINES[p.search]) s.search = p.search;
    if (typeof p.dlAsk === 'boolean') s.dlAsk = p.dlAsk;
    if (typeof p.dlPop === 'boolean') s.dlPop = p.dlPop;
    if (typeof p.history === 'boolean') s.history = p.history;
    if (p.dlDir === '') s.dlDir = '';       // (back to the Downloads folder; a new one only comes from the picker)
    settingsS.set(s);
    if (typeof p.adblock === 'boolean' && hooks.setAdblock) hooks.setAdblock(p.adblock);
    const mine = {};       // Drift's settings for Surf: main.js checks each value
    if (typeof p.surfTheme === 'string') mine.surfTheme = p.surfTheme;
    if (typeof p.surfFit === 'string') mine.surfFit = p.surfFit;
    if (typeof p.surfGpu === 'boolean') mine.surfGpu = p.surfGpu;
    if (Object.keys(mine).length && hooks.setPrefs) hooks.setPrefs(mine);
    if (was.search !== settings().search && hooks.changed) hooks.changed();
  }
  const engine = () => ENGINES[settings().search];
  const searchUrl = (q) => engine().q + encodeURIComponent(String(q || '').trim().slice(0, 2000));
  const downloadsDir = () => {
    const d = settings().dlDir;
    if (d && fs.existsSync(d)) return d;
    try { return app.getPath('downloads'); } catch { return app.getPath('home'); }
  };

  // ---- history ----
  // A page gone to: added, or (the same address again within a few minutes, a reload) its time brought up to date
  function visit(u, title) {
    if (!isWeb(u) || !settings().history) return;
    const h = historyS.get(), last = h.list[h.list.length - 1], now = Date.now();
    if (last && last.u === u && now - last.at < 5 * 60000) { last.at = now; if (title) last.t = clip(title, 300); }
    else {
      h.list.push({ id: h.next++, u: clip(u, 2048), t: clip(title, 300), at: now });
      if (h.list.length > MAX_HISTORY) h.list.splice(0, h.list.length - MAX_HISTORY);
    }
    historyS.save();
  }
  // its title came after it
  function titled(u, title) {
    const h = historyS.get();
    for (let i = h.list.length - 1; i >= Math.max(0, h.list.length - 5); i--) if (h.list[i].u === u) { if (title && h.list[i].t !== title) { h.list[i].t = clip(title, 300); historyS.save(); } return; }
  }
  function history(q, before, n) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean), out = [], list = historyS.get().list;
    for (let i = list.length - 1; i >= 0 && out.length < n; i--) {
      const e = list[i];
      if (before && e.at >= before) continue;
      if (words.length) { const hay = (e.t + ' ' + e.u).toLowerCase(); if (!words.every((w) => hay.includes(w))) continue; }
      out.push(e);
    }
    return out;
  }
  function clearHistory(since) {
    const h = historyS.get();
    h.list = since ? h.list.filter((e) => e.at < since) : [];
    historyS.set(h);
  }

  // ---- bookmarks ----
  const marks = () => marksS.get().list;
  const marked = (u) => !!u && marks().some((b) => b.u === u);
  function addMark(u, t, icon) {
    if (!isWeb(u)) return null;
    const m = marksS.get(), had = m.list.find((b) => b.u === u);
    if (had) return had;
    if (m.list.length >= MAX_BOOKMARKS) return null;
    const b = { id: m.next++, u: clip(u, 2048), t: clip(t, 300) || host(u), icon: /^data:image\/png;base64,/.test(icon || '') && icon.length < 12000 ? icon : '', at: Date.now() };
    m.list.push(b); marksS.set(m);
    if (hooks.changed) hooks.changed();
    return b;
  }
  function removeMark(test) {
    const m = marksS.get(), n = m.list.length;
    m.list = m.list.filter((b) => !test(b));
    if (m.list.length !== n) { marksS.set(m); if (hooks.changed) hooks.changed(); }
  }
  // Ctrl+D, or the star in the address bar: bookmarks the page, or takes its bookmark away. Returns whether it's bookmarked now.
  function toggleMark(u, t, icon) {
    if (marked(u)) { removeMark((b) => b.u === u); return false; }
    return !!addMark(u, t, icon);
  }

  // ---- what the address bar suggests as it's typed into: bookmarks, then the history, best first ----
  function suggest(text) {
    const q = String(text || '').trim().toLowerCase();
    if (!q) return [];
    const strip = (u) => u.replace(/^https?:\/\/(www\.)?/i, '').toLowerCase();
    const score = (u, t, n) => {
      const s = strip(u), tl = String(t || '').toLowerCase();
      if (s.startsWith(q)) return 100 + n;
      if (host(u).split('.').some((p) => p.startsWith(q))) return 60 + n;
      if (tl.split(/\W+/).some((w) => w.startsWith(q))) return 30 + n;
      if (s.includes(q) || tl.includes(q)) return 10 + n;
      return 0;
    };
    const seen = new Map();
    for (const b of marks()) { const sc = score(b.u, b.t, 20); if (sc) seen.set(b.u, { u: b.u, t: b.t, mark: true, sc }); }
    const counts = new Map(), list = historyS.get().list;
    for (let i = list.length - 1; i >= Math.max(0, list.length - 3000); i--) {
      const e = list[i], c = counts.get(e.u);
      if (c) { c.n++; continue; }
      counts.set(e.u, { e, n: 1 });
    }
    for (const { e, n } of counts.values()) {
      if (seen.has(e.u)) continue;
      const sc = score(e.u, e.t, Math.min(15, n));
      if (sc) seen.set(e.u, { u: e.u, t: e.t, sc });
    }
    return [...seen.values()].sort((a, b) => b.sc - a.sc).slice(0, 6).map(({ u, t, mark }) => ({ u, t, mark: !!mark }));
  }

  function forget() { clearHistory(0); }       // (Settings → forget Surf's data: the bookmarks and settings stay)

  // ---- the pages' requests ----
  async function api(req, u) {
    if (req.headers.get('x-drift-page') !== TOKEN) return json({ error: 'forbidden' }, 403);
    const what = u.pathname.replace(/^\/api\//, ''), post = req.method === 'POST' || req.method === 'PUT';
    let body = {};
    if (post) { const t = await req.text(); if (t.length > 100000) return json({ error: 'too big' }, 413); try { body = JSON.parse(t || '{}') || {}; } catch { return json({ error: 'bad json' }, 400); } }
    try {
      if (what === 'state') return json({ settings: { ...settings(), dlDir: downloadsDir() }, adblock: hooks.adblock ? !!hooks.adblock() : false,
        prefs: hooks.prefs ? hooks.prefs() : null,
        engines: Object.entries(ENGINES).map(([id, e]) => ({ id, name: e.name })), accent: hooks.accent ? hooks.accent() : null,
        about: { drift: app.getVersion(), chrome: process.versions.chrome, electron: process.versions.electron, node: process.versions.node, v8: process.versions.v8 },
        counts: { history: historyS.get().list.length, bookmarks: marks().length } });
      if (what === 'settings' && post) { setSettings(body); return json({ ok: true }); }
      if (what === 'folder' && post) {
        const d = hooks.pickFolder ? await hooks.pickFolder(downloadsDir()) : '';
        if (d) { const s = settingsS.get(); s.dlDir = d; settingsS.set(s); }
        return json({ dlDir: downloadsDir() });
      }
      if (what === 'clear' && post) {
        const since = +body.since > 0 ? +body.since : 0;
        if (body.history) clearHistory(since);
        if (body.downloads && hooks.dlAct) hooks.dlAct(0, 'clear', since);
        if ((body.cookies || body.cache) && hooks.clearSite) await hooks.clearSite({ cookies: !!body.cookies, cache: !!body.cache });
        return json({ ok: true });
      }
      if (what === 'history') return json(history(u.searchParams.get('q'), +u.searchParams.get('before') || 0, Math.max(1, Math.min(500, +u.searchParams.get('n') || 150))));
      if (what === 'history-delete' && post) {
        const ids = new Set((Array.isArray(body.ids) ? body.ids : []).map(Number));
        const h = historyS.get(); h.list = h.list.filter((e) => !ids.has(e.id)); historyS.set(h);
        return json({ ok: true });
      }
      if (what === 'bookmarks') return json(marks().slice().reverse());
      if (what === 'bookmark' && post) {
        if (body.remove) { removeMark((b) => b.id === +body.id); return json({ ok: true }); }
        if (body.id) {
          const m = marksS.get(), b = m.list.find((x) => x.id === +body.id);
          if (!b) return json({ error: 'gone' }, 404);
          if (typeof body.t === 'string') b.t = clip(body.t, 300);
          if (typeof body.u === 'string') { const to = String(body.u).trim(); if (!isWeb(to)) return json({ error: 'That isn\'t a web address (it should start with https://).' }, 400); b.u = clip(to, 2048); }
          marksS.set(m); if (hooks.changed) hooks.changed();
          return json({ ok: true });
        }
        const b = addMark(String(body.u || '').trim(), body.t);
        return b ? json(b) : json({ error: 'That isn\'t a web address (it should start with https://).' }, 400);
      }
      if (what === 'downloads') return json(hooks.downloads ? hooks.downloads() : []);
      if (what === 'download' && post) {
        const r = hooks.dlAct ? hooks.dlAct(+body.id || 0, String(body.op || '')) : { error: 'no' };
        return json(r || { ok: true });
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  }
  async function page(fileName) {
    const html = (await fs.promises.readFile(fileName, 'utf8')).replace('__DRIFT_PAGE_TOKEN__', TOKEN);
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  return { PAGES, api, page, settings, engine, searchUrl, downloadsDir, visit, titled, suggest, marked, toggleMark, forget, flush: () => { historyS.flush(); marksS.flush(); settingsS.flush(); } };
};
module.exports.PAGES = PAGES;
