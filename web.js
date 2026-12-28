// Drift — the Surf tab's browser: web pages (YouTube, or any other page) in tabs, inside Drift. One set of tabs, but each view (a
// monitor showing Surf, or a person on the hub's Surf stream) has its own tab in front: see "views" below.
// While this PC is sharing, the picture and sound of the Surf monitor's tab are streamed to friends' copies of Drift (renderer/app.js
// does that, over WebRTC), and what friends do with their mouse and keyboard over that picture is played back into the page here.
// Only this PC loads the pages: friends never open them themselves.
// Two ways to show a page (Settings → "Draw Surf on the graphics card"):
//   - normally, as a <webview> in the Drift window of the Surf monitor (renderer/app.js makes it). Other monitors mirroring it get a
//     WebRTC stream of it, as friends do, so they show the same tab.
//   - "gpu": in a hidden offscreen window made here. Each frame it draws is a texture on the graphics card, handed as it is to
//     every Drift window showing that tab (see preload.js), with no video encoding: each monitor can be on a tab of its own, and a
//     tab on several is drawn once. Their mouse and keyboard are played back into it (input()). Chromium doesn't draw a <select>'s
//     open list offscreen, so surf-select.js stands in for it there.
//
// It can be made twice (docs/plans/streams.md §3): the host's own browser (persist:web) and, on the PC hosting a hub, the hub's
// Surf stream, a browser of the whole hub's in a profile of its own (persist:hub-<id>, `headless`). That one always draws offscreen,
// keeps running whether or not any window of this PC shows it, and each tab someone is on is captured from the page itself to
// stream to the hub's members on it. Everyone in the hub can drive it, so its profile refuses what would happen on this PC instead of theirs: pop-up
// windows, file pickers, page dialogs, permissions, this PC's own network (surf-lan.js), and downloads the host hasn't agreed to.
const { app, session, ipcMain, webContents, BrowserWindow, sharedTexture, screen, nativeImage, clipboard, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const createOutside = require('./outside');
const ublock = require('./surf-ublock');
const { createExtensionManager } = require('./surf-extensions');
const createLanGuard = require('./surf-lan');
const createHome = require('./surf-home');       // the start page's data: its settings, quotes, weather, news and stats
const createPages = require('./surf-pages');       // drift://downloads, history, bookmarks and settings, and what they keep
const surfKey = require('./renderer/surf-keys');       // the browser's keyboard shortcuts (Ctrl+T, Ctrl+W, Ctrl+Tab…)
const { route, watch } = require('./surf-route');       // input for an offscreen page, to the frame under the pointer

const isWeb = (u) => /^https?:\/\//i.test(String(u || ''));
const isSource = (u) => /^view-source:https?:\/\//i.test(String(u || ''));
const isHome = (u) => /^drift:\/\/home\//i.test(String(u || ''));
const isPage = (u) => isWeb(u) || isHome(u);       // what a tab may show: web pages, and Drift's own start page
// ...and, in the PC's own browser, Surf's own pages (surf-pages.js). A web page can't go to one by itself (navOk).
const INTERNAL = new RegExp(`^drift://(${createPages.PAGES.join('|')})/`, 'i');
const isInternal = (u) => INTERNAL.test(String(u || ''));
const internalName = (u) => { const m = INTERNAL.exec(String(u || '')); return m ? m[1].toLowerCase() : ''; };
const unit = (n) => Math.max(0, Math.min(1, +n || 0));
const BUTTONS = ['left', 'middle', 'right'];
const HELD = ['leftButtonDown', 'rightButtonDown', 'middleButtonDown'];       // the bits of a mouse event's `buttons`
const MODS = ['shift', 'control', 'alt', 'meta'];
const KEYS = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Delete: 'Delete',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert' };

// A new tab opens on Drift's own start page (renderer/surf-home.html), served inside the browser's session as drift://home/.
const HOME = 'drift://home/', MAX_TABS = 24;
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];       // Chrome's zoom steps
const HOME_FILE = path.join(__dirname, 'renderer', 'surf-home.html');
const PAGES_FILE = path.join(__dirname, 'renderer', 'surf-pages.html');
// Run in a page brought back from last time: pauses anything already playing, and anything that starts by itself before someone
// clicks or presses a key in the page (YouTube starts its video a moment after the page is in).
const HOLD = `(() => {
  let user = false; const until = Date.now() + 20000;
  const mark = (e) => { if (e.isTrusted) user = true; };
  addEventListener('pointerdown', mark, true); addEventListener('keydown', mark, true);
  document.addEventListener('play', (e) => { if (!user && Date.now() < until && e.target && e.target.pause) e.target.pause(); }, true);
  for (const m of document.querySelectorAll('video, audio')) m.pause();
})()`;
const site = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

// ---- what the browser says it is, in the Sec-CH-UA headers (surf-net/background.js adds them to requests) ----
// navigator.userAgentData, read from a Drift window (its values are the same in every page): when the window loads, and again
// whenever a Surf page attaches to it (the window is surely loaded then, and the page hasn't loaded anything yet). Until it is known, the basic
// headers say what Chromium itself would ("Not:A-Brand" is Chromium's made-up brand, and can change between versions: hence
// reading it), and the detailed ones aren't sent.
const ID_FIELDS = ['brands', 'mobile', 'platform', 'fullVersionList', 'uaFullVersion', 'platformVersion', 'architecture', 'bitness', 'wow64', 'model', 'formFactors'];
let ident = { brands: [{ brand: 'Not:A-Brand', version: '8' }, { brand: 'Chromium', version: (process.versions.chrome || '').split('.')[0] }],
  mobile: false, platform: { win32: 'Windows', darwin: 'macOS' }[process.platform] || 'Linux', known: false };
// `then()` is called once it is known
function learnIdent(wc, then) {
  if (ident.known || !wc || wc.isDestroyed()) return;
  const read = () => {
    if (ident.known || wc.isDestroyed()) return;
    wc.executeJavaScript(`navigator.userAgentData ? navigator.userAgentData.getHighEntropyValues(${JSON.stringify(ID_FIELDS)}) : null`)
      .then((v) => { if (v && Array.isArray(v.brands) && v.brands.length && !ident.known) { ident = { ...v, known: true }; then(); } })
      .catch(() => {});
  };
  if (wc.isLoading()) wc.once('did-finish-load', read); else read();
}

// ---- what is per session but has to be answered once ----
// A page's preloads ask with a synchronous IPC message, and every session's pages ask on the same channel: two browsers each
// registering their own handler would answer each other's pages (the last returnValue wins). So the handlers are here, once,
// and each finds the browser whose session the page is in.
const browsers = new Map();       // session -> { scriptlets(e, url), gain(), note(wc, what) }
const initSessions = new WeakSet();       // sessions that already have Drift's preload scripts, protocol & download hook
ipcMain.on('surf-scriptlets', (e, u) => { const b = browsers.get(e.sender.session); if (b) b.scriptlets(e, u); else e.returnValue = ''; });
ipcMain.on('surf-gain', (e) => { const b = browsers.get(e.sender.session); e.returnValue = b ? b.gain(e.sender) : 1; });
ipcMain.on('surf-menu-pick', (e, token, id) => { const b = browsers.get(e.sender.session); if (b && b.menuPick) b.menuPick(e.sender, String(token || ''), String(id || '')); });       // (surf-menu.js)
ipcMain.on('surf-full', (e, on) => { const b = browsers.get(e.sender.session); if (b && b.full) b.full(e.sender, !!on); });       // (surf-menu.js: HTML5 full screen)
ipcMain.on('surf-hub-note', (e, what) => { const b = browsers.get(e.sender.session); if (b && b.note) b.note(e.sender, String(what || '').slice(0, 20)); });       // (surf-hub-guard.js)
ipcMain.on('surf-video', (e, m) => { const b = browsers.get(e.sender.session); if (b && b.video && m && typeof m === 'object') b.video(e.sender, { playing: m.playing === true, more: typeof m.more === 'boolean' ? m.more : undefined }); });       // (surf-frames.js)
ipcMain.on('surf-media', (e, m) => { const b = browsers.get(e.sender.session); if (b && b.media && m && typeof m === 'object') b.media(e.sender, e.senderFrame, m); });       // (surf-frames.js: video metadata & playback for Media tab)
ipcMain.on('surf-media-frame', (e, buf) => { const b = browsers.get(e.sender.session); if (b && b.mediaFrame) b.mediaFrame(e.sender, e.senderFrame, buf); });       // (surf-frames.js: 48x27 RGBA video frame for blurred Media backdrop)
let uaSet = false;

// hooks (all supplied by the main process):
//   changed()      the browser changed: tell the windows and any friends
//   screen(key)    the monitor the browser is shown on: `key` if Drift has a window there, otherwise the main one
//   escape()       Esc was pressed in a page: bring Drift's own controls up
//   unfull(host)   a page left full screen (`host` is the Drift window it sits in)
//   blockAds()     should adverts be blocked in pages?
//   ublockDir()    the folder the advert blocker (uBlock Origin, downloaded the first time) is kept in
//   say(text)      show a message on screen
//   bounds(key)    where monitor `key`'s Drift window is, to open the outside browser over it
//   away(on)       a browser window of the PC's own is (on) or is no longer over the Surf monitor: Drift must not stay above it
//   profile()      the folder the outside browser keeps Drift's profile in
//   gpu()          should pages be drawn offscreen and handed to the windows as textures? (read each time the browser is put somewhere)
//   win(key)       monitor `key`'s Drift window, and display(key) its display (for the offscreen page's size, scale and frame rate)
//   pageSize(key)  { w, h }: the pixels to draw the page at, with the browser on monitor `key` (that monitor's own size, stretched a little toward mirrors' shapes)
//   gain()         the volume mixer's level for the pages' sound, 0..1
//   accent()       { a, b }: Drift's accent and its second colour, for the start page (surf-home.js /api/accent)
// and for the hub's browser (`headless`) only:
//   muted()        should its pages be silent on this PC (a capture still has their sound: spike S1)
//   held(d)        a download is waiting for the host: d = { id, name, size, site, who, save(), refuse() }. Returns false to refuse it now.
//   holdDir()      the folder downloads wait in (never the Downloads folder itself)
//   allowLan()     the local addresses the host lets the hub's browser reach (surf-lan.js)
//   note(what)     a page noticed something: 'password' (someone is typing into a password box)
//   showcase()     { specs, browsing }: what the host shows guests on the start page (their PC's specs, their own browsing)
//   owner()        the host's own browser's start-page data (its browsing stats)
//   cursor(who, c) the pointer the page asks for (CSS: 'pointer' over a link…) is for member `who`, the one with the hover (see
//                  input()); '' when it's this PC's own
//   chatOk(who)    can `who` (a member, or this PC's own id) write in the hub's chat? Then Enter the page isn't taking opens it
//   chat(who, from) open `who`'s chat box: `from` is the Drift window the key was pressed in, for this PC's own (see "Enter")
//   clip(who, text) member `who` picked Copy in the right-click menu: the text goes to their clipboard (see "the right-click menu")
// opts: { partition, headless, size: { w, h } (a headless browser's pages, in pixels) }
module.exports = function createWeb(hooks, opts = {}) {
  const PART = opts.partition || 'persist:web', headless = !!opts.headless;
  const SIZE = { w: 1920, h: 1080, ...(opts.size || {}) };
  let local = false;         // headless: the host's Surf tab shows it (on monitor `key`); its pages run either way while `on`
  let on = false, key = '';  // is the browser showing, and on which monitor
  let parked = false;        // put away (Scenes or Media chosen) with its pages kept loaded, out of sight: showing it again there is instant
  let gen = 0;               // goes up each time the browser is put somewhere: the window makes new <webview>s for it
  let holder = null;         // the Drift window the pages are in
  const tabs = [];           // see makeTab: wc is the tab's page, a <webview> in that window (renderer/app.js makes it) or an offscreen one of ours
  let nextId = 1;
  // ---- views (docs/plans/surf-tabs-per-person.md): one browser, one set of tabs, but each view has a tab of its own in front ----
  // A view is a monitor (its key, 'd0'…) in this PC's own browser, and a person (their member id, the host's own too) in the hub's.
  // The default view is the Surf monitor's (`key`), or the host's in the hub's browser (hooks.me()). Pages drawn as <webview>s
  // belong to one window, so there every monitor shares the Surf monitor's tab (decision (a): per-monitor tabs need the pages drawn
  // on the graphics card). Work is done once per tab, however many views show it.
  const views = new Map();   // view -> tab id
  const dflt = () => (headless ? (hooks.me ? String(hooks.me() || '') : '') : key);
  const given = (v) => v !== undefined && v !== null;
  const norm = (v) => (!given(v) || (!headless && !gpu) ? dflt() : String(v));
  // a view asked for by a monitor not showing Surf acts for the Surf monitor (main.js passes each window's monitor)
  const usable = (v) => (given(v) && !headless && !shows(String(v)) ? undefined : v);
  const closed = [];         // the addresses of the last tabs closed, newest last: Ctrl+Shift+T opens them again
  let outSid = '';           // names the stream of the page open in the PC's own browser (each tab names its own: t.sid)
  let out = null;            // { name, id, title, stop }: the page is open in the PC's own browser, whose window (`id`, a capture source) friends see instead
  let gpu = false;           // the pages are offscreen windows of ours, drawn into the Drift windows in `viewers` (see the top)
  const viewers = new Map(); // webContents of the Drift windows drawing a page -> the view (monitor) each is (they say so: viewer())
  const outside = createOutside();
  let ses = null, made = 0;
  const fresh = new Map();   // pages the window has made that it hasn't yet said which tab they are for
  const run = crypto.randomBytes(4).toString('hex');
  const byId = (id) => tabs.find((t) => t.id === id) || null;
  // the tab in front for view `v` (the default view's when `v` has none of its own yet, then the first)
  const cur = (v) => byId(views.get(norm(v))) || byId(views.get(dflt())) || tabs[0] || null;
  const live = (t) => !!t && !!t.wc && !t.wc.isDestroyed();
  const alive = (v) => live(cur(v));
  // A view keeps the tab it's on from now on, whatever the default view does (a monitor that starts showing Surf, someone who joins)
  const pin = (v) => { v = norm(v); const t = cur(v); if (t && !views.has(v)) views.set(v, t.id); };
  // The views on tab `t`, and whether anyone at all is looking at it
  const viewsOn = (t) => { const ks = new Set(); for (const [v, id] of views) if (id === t.id) ks.add(v); if (cur() === t) ks.add(dflt()); return [...ks]; };
  // whose a page is, for what it does by itself (opens a tab): the view whose input last reached it, else one on its tab
  const lastBy = new WeakMap();
  const viewFor = (t) => { const v = t && live(t) ? lastBy.get(t.wc) : undefined; return v !== undefined && cur(v) === t ? v : t ? viewsOn(t)[0] : undefined; };
  // Surf's own pages (drift://downloads…): the PC's own browser only. A web page can't go to one, or open one, by itself, as in
  // Chrome (chrome://settings): only the bar, the shortcuts and the pages themselves lead there.
  const extMgr = headless ? null : createExtensionManager(hooks.extensionsDir ? hooks.extensionsDir() : path.join(app.getPath('userData'), 'surf-extensions'), { changed: () => hooks.changed() });
  if (extMgr) extMgr.pruneRemoved();
  const isExtUrl = (u) => !!extMgr && extMgr.isAllowedExtUrl(u);
  const okPage = (u) => isPage(u) || (!headless && (isInternal(u) || isSource(u) || isExtUrl(u)));
  const navOk = (page, u) => okPage(u) && (!isInternal(u) || /^drift:/i.test(page.getURL() || '')) && (!isSource(u) || /^view-source:/i.test(page.getURL() || '')) && (!isExtUrl(u) || /^(?:drift|chrome-extension):/i.test(page.getURL() || ''));
  const pickExtFolder = async () => {
    const host = holderNow(), parent = host && !host.isDestroyed() ? BrowserWindow.fromWebContents(host) : null;
    const opts = { title: 'Load unpacked extension folder', properties: ['openDirectory'] };
    const r = await (parent ? dialog.showOpenDialog(parent, opts) : dialog.showOpenDialog(opts));
    return !r.canceled && r.filePaths && r.filePaths[0] ? r.filePaths[0] : '';
  };
  const pickExtArchive = async () => {
    const host = holderNow(), parent = host && !host.isDestroyed() ? BrowserWindow.fromWebContents(host) : null;
    const opts = { title: 'Install extension (.crx or .zip)', properties: ['openFile'], filters: [{ name: 'Browser Extensions', extensions: ['crx', 'zip'] }] };
    const r = await (parent ? dialog.showOpenDialog(parent, opts) : dialog.showOpenDialog(opts));
    return !r.canceled && r.filePaths && r.filePaths[0] ? r.filePaths[0] : '';
  };
  const openExtPage = (u, k, v) => {
    if (!extMgr || !extMgr.isAllowedExtUrl(u)) return { error: 'That extension page is not available.' };
    const had = tabs.find((x) => (x.url || x.pending) === u);
    if (had) select(had.id, v); else newTab(u, false, v);
    up(k);
    return { ok: true };
  };
  const pages = headless ? null : createPages(PART, {
    downloads: () => dlList(), dlAct: (id, op, since) => dlAct(id, op, since),
    adblock: () => hooks.blockAds(), setAdblock: (v) => { if (hooks.setAdblock) hooks.setAdblock(v); },
    prefs: () => (hooks.prefs ? hooks.prefs() : null), setPrefs: (p) => { if (hooks.setPrefs) hooks.setPrefs(p); },
    pickFolder, clearSite, accent: hooks.accent, changed: () => { resized(); hooks.changed(); },
    extState: () => extMgr.state(),
    extInstallStore: async (input) => { await userExtsReady().catch(() => {}); return extMgr.installFromStore(input, sess()); },
    extInstallFolder: async () => { const dir = await pickExtFolder(); if (!dir) return null; await userExtsReady().catch(() => {}); return extMgr.installFromFolder(dir, sess()); },
    extInstallFile: async () => { const file = await pickExtArchive(); if (!file) return null; await userExtsReady().catch(() => {}); return extMgr.installFromArchive(file, sess()); },
    extToggle: async (id, on) => { await userExtsReady().catch(() => {}); return extMgr.setEnabled(id, on, sess()); },
    extRemove: (id) => extMgr.remove(id),
    extOpen: (u) => openExtPage(u),
  });
  // The hub's browser is everyone's: its start page shows the host's specs and browsing only as hooks.showcase() allows, and only
  // the host may change it, which they're taken to be doing when the last click or key in its pages was theirs (`lastHand`).
  // (The start page's requests don't say which tab they come from, so it's the last hand in any of the pages: someone else's click in
  // another tab since the host's takes the right away, which errs on the safe side.)
  let lastHand = false;
  const home = createHome(PART, { private: headless, tabs: () => tabs.length, front: () => (on && !parked && !out && alive() ? cur().url : ''),
    showcase: hooks.showcase, owner: hooks.owner, hostTouched: () => lastHand, accent: hooks.accent });
  // Each tab names the stream of its page: watchers ask for it again when it changes (a page still on its way in can't be captured yet)
  const restream = (t) => { if (t) { t.sid = live(t) && t.ready ? `${run}-${++made}` : ''; return; } outSid = out && out.id ? `${run}-${++made}` : ''; };
  const sidOf = (t) => (out ? outSid : (t && t.sid) || '');

  function sess() {
    if (ses) return ses;
    ses = session.fromPartition(PART);       // its own cookies and sign-ins, kept between runs, apart from Drift's own windows (and from the other browser)
    widevine();       // fetched in the background if this is the first time
    // Sites turn away browsers they don't recognise, so it says what it is, a Chromium, the way Chrome says it: no app names, and
    // only the major version (Chrome has sent "Chrome/156.0.0.0" for years; the full number is a sign of an embedded browser)
    // Said twice: the session's is what a page's own frame says, but a frame from another site runs in a process of its own, which
    // says Electron's (app.userAgentFallback: "Drift/… Electron/…"), in navigator.userAgent and in every request its scripts make,
    // whatever the session or the page is told. Cloudflare's check always runs in such a frame: it passed, but its clearance was for
    // the Electron user agent, so the page that came next, saying Chrome, was challenged again, forever. (Drift's own windows say
    // Chrome too from then on, which nothing in them minds.)
    const ua = ses.getUserAgent().replace(/\s(?:Electron|Drift)\/\S+/gi, '').replace(/\bChrome\/(\d+)\.[\d.]+/, 'Chrome/$1.0.0.0');
    if (!uaSet) { uaSet = true; app.userAgentFallback = ua; }       // (once: it is the whole app's)
    ses.setUserAgent(ua);
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));       // no camera, microphone, location, notifications…
    ses.setPermissionCheckHandler((_wc, perm) => perm === 'fullscreen');                 // ...and pages are told so up front (otherwise they read "granted")
    // Nothing here may use ses.webRequest: Electron gives a session's requests either to session.webRequest or to its
    // extensions, never both, and the advert blocker is an extension. What Drift does to requests (the Sec-CH-UA headers
    // every Chrome sends, which sites' bot checks look for) is an extension too: surf-net/background.js.
    netReady().catch(() => {});
    // uBlock Origin's scriptlets, for a page or frame that is starting (see surf-scriptlets.js). Its preload waits for them.
    // (Asked on the module's one handler, at the top, which finds this browser by the page's session.)
    // Cached by hostname (uBO itself caches scriptlets per hostname) so subframes and repeat navigations don't block on a cross-process hop.
    const TIMEOUT = Symbol();
    const scHost = (u) => { try { return new URL(String(u)).hostname.toLowerCase(); } catch { return ''; } };
    const scriptlets = (e, u) => {
      if (!blocking || !loading) { e.returnValue = ''; return; }
      const h = scHost(u);
      if (h && scCache.has(h)) { e.returnValue = scCache.get(h); return; }
      Promise.race([
        loading.then((x) => (x.bg.isDestroyed() ? '' : x.bg.executeJavaScript(`self.driftScriptlets ? self.driftScriptlets(${JSON.stringify(String(u))}) : ''`))),
        new Promise((r) => setTimeout(() => r(TIMEOUT), 3000)),       // (a page isn't held up for long)
      ]).then((c) => {
        if (c === TIMEOUT) { e.returnValue = ''; return; }
        const code = typeof c === 'string' ? c : '';
        if (h && blocking) { scCache.set(h, code); if (scCache.size > 400) scCache.delete(scCache.keys().next().value); }
        e.returnValue = code;
      }, () => { e.returnValue = ''; });
    };
    // video: a page of one of this browser's tabs says a video in it plays (surf-frames.js). The PC's own Surf only: the hub's draws
    // for its stream, which reaches this PC's monitors as a video of Drift's own.
    const video = headless ? null : (wc, m) => {
      const t = tabs.find((x) => live(x) && x.wc === wc);
      if (!t) return;
      const now = Date.now(), was = !!(t.vidAt && now - t.vidAt < 5000);
      if (m.playing) t.vidAt = now;
      if (!was && m.playing) painting();       // may restore 60 fps if this tab was stepped down as a non-video tab
      if (hooks.video) hooks.video({ ...m, tab: t.id });
    };
    const okArt = (u) => {
      const s = String(u || '').trim();
      if (!s || s.length > 4000000) return '';
      if (/^https?:\/\//i.test(s) && s.length <= 2000) return s;
      if (/^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
      return '';
    };
    const ytThumbs = (u) => {
      try {
        const p = new URL(u), host = p.hostname.toLowerCase(), h = host.replace(/^www\.|^m\.|^music\./i, '');
        let id = '';
        if (h === 'youtu.be') id = p.pathname.slice(1).split('/')[0];
        else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
          const v = p.searchParams.get('v');
          if (v) id = v;
          else { const m = /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(p.pathname); if (m) id = m[1]; }
        }
        if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return [];
        return [`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`];
      } catch { return []; }
    };
    const media = headless ? null : (wc, frame, m) => {
      const t = tabs.find((x) => live(x) && x.wc === wc);
      if (!t) return;
      if (m.gone) {
        if (t.media && (!t.media.frame || !frame || t.media.frame === frame)) { t.media = null; notifyMedia(); }
        return;
      }
      const clean = (s, max) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
      const rawTitle = clean(m.title, 200);
      const title = rawTitle || clean(t.title, 200) || site(t.url);
      if (!title) return;
      const now = Date.now(), prev = t.media;
      const playing = !!m.playing;
      const playAt = playing ? ((!prev || !prev.playing || prev.title !== title) ? now : prev.playAt) : (prev ? prev.playAt : now);
      const arts = [];
      const addArt = (u) => { const s = okArt(u); if (s && !arts.includes(s) && arts.length < 8) arts.push(s); };
      if (Array.isArray(m.arts)) for (const u of m.arts) addArt(u);
      if (m.art) addArt(m.art);
      for (const u of ytThumbs(t.url)) addArt(u);
      t.media = {
        tab: t.id, frame, title, hasMeta: !!m.hasMeta,
        artist: clean(m.artist, 160), album: clean(m.album, 160), site: site(t.url),
        arts, playing, muted: !!m.muted,
        can: String(m.can || '').replace(/[^pbns]/g, ''),
        dur: Math.max(0, Math.round(+m.dur || 0)), pos: Math.max(0, Math.round(+m.pos || 0)),
        at: now, playAt,
      };
      notifyMedia();
    };
    const mediaFrame = headless ? null : (wc, frame, buf) => {
      if (!hooks.mediaFrame || !backdropWant) return;
      if (!(buf instanceof Uint8Array || Buffer.isBuffer(buf)) || buf.byteLength !== 48 * 27 * 4) return;
      const m = pickMedia();
      if (!m) return;
      const t = byId(m.tab);
      if (!live(t) || t.wc !== wc || (m.frame && frame && m.frame !== frame)) return;
      hooks.mediaFrame(buf, wc, backdropMode);
    };
    const willDownload = (item, wc) => { if (headless) holdDownload(item, wc); else download(item, wc); };
    const drift = async (req) => {
      const u = new URL(req.url);
      if (pages && pages.PAGES.includes(u.host)) {       // Surf's own pages: never inside another page (a web page framing one couldn't read it, but it could trick a click on it)
        if (u.pathname.startsWith('/api/')) return pages.api(req, u);
        try {
          const r = await pages.page(PAGES_FILE, hooks.prefs?.()?.iconPack);
          r.headers.set('X-Frame-Options', 'DENY');
          return r;
        } catch { return new Response('', { status: 404 }); }
      }
      if (u.host !== 'home') return new Response('', { status: 404 });
      if (u.pathname.startsWith('/api/')) return home.api(req);
      if (u.pathname === '/go') {
        const q = address(u.searchParams.get('q')), to = q && !isInternal(q) ? q : HOME;       // (the start page's search box doesn't lead to Surf's own pages)
        return new Response(`<!DOCTYPE html><meta charset="utf-8"><script>location.replace(${JSON.stringify(to).replace(/</g, '\\u003c')})</script>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      try { return await home.page(HOME_FILE, hooks.prefs?.()?.iconPack); } catch { return new Response('', { status: 404 }); }
    };
    browsers.set(ses, { scriptlets, gain, note: headless ? (_wc, what) => { if (hooks.note) hooks.note(what); } : null, video, media, mediaFrame, menuPick,
      full: (wc, yes) => { const t = tabs.find((x) => x.wc === wc); if (t) setFull(t, yes); }, willDownload, drift });
    if (!initSessions.has(ses)) {
      initSessions.add(ses);
      ses.registerPreloadScript({ type: 'frame', id: 'drift-scriptlets', filePath: path.join(__dirname, 'surf-scriptlets.js') });
      // In every page and frame: password boxes can't be turned into plain text, so nobody watching can read a password (see surf-guard.js)
      ses.registerPreloadScript({ type: 'frame', id: 'drift-password-guard', filePath: path.join(__dirname, 'surf-guard.js') });
      ses.registerPreloadScript({ type: 'frame', id: 'drift-select', filePath: path.join(__dirname, 'surf-select.js') });       // (does nothing outside offscreen pages)
      ses.registerPreloadScript({ type: 'frame', id: 'drift-menu', filePath: path.join(__dirname, 'surf-menu.js') });       // the right-click menu (see "the right-click menu")
      ses.registerPreloadScript({ type: 'frame', id: 'drift-autoscroll', filePath: path.join(__dirname, 'surf-autoscroll.js') });       // scrolling with the middle button
      // The volume mixer's Surf level, in every page and frame (see surf-volume.js): asked for as each one starts, and sent on when it changes
      ses.registerPreloadScript({ type: 'frame', id: 'drift-volume', filePath: path.join(__dirname, 'surf-volume.js') });
      // A video playing in a page, and its frames coming late (see surf-frames.js): Drift's other screens then go easier on the GPU
      if (!headless) ses.registerPreloadScript({ type: 'frame', id: 'drift-frames', filePath: path.join(__dirname, 'surf-frames.js') });
      if (headless) {
        // The hub's browser: no file pickers or page dialogs (they'd open on this PC's screen, where nobody else can answer them),
        // and a note the first time someone types into a password box (see surf-hub-guard.js)
        ses.registerPreloadScript({ type: 'frame', id: 'drift-hub-guard', filePath: path.join(__dirname, 'surf-hub-guard.js') });
      }
      const s = ses;
      s.on('will-download', (_e, item, wc) => { const b = browsers.get(s); if (b && b.willDownload) b.willDownload(item, wc); });
      // The start page, and its search box: drift://home/go?q=… goes on to the address (or the Google search) it stands for,
      // replacing itself so Back returns to the start page.
      s.protocol.handle('drift', (req) => { const b = browsers.get(s); return b && b.drift ? b.drift(req) : new Response('', { status: 404 }); });
    }
    if (headless) lanReady();
    return ses;
  }
  // ---- downloads ----
  // This PC's own browser: straight into this PC's Downloads folder, with no Save As box (it would open behind Drift's full-screen window).
  const freeName = (dir, name) => {
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length) || 'download';
    let file = path.join(dir, name);
    for (let n = 1; fs.existsSync(file) && n < 1000; n++) file = path.join(dir, `${stem} (${n})${ext}`);       // never over a file already there
    return file;
  };
  const downloadsDir = () => (pages ? pages.downloadsDir() : (() => { try { return app.getPath('downloads'); } catch { return app.getPath('home'); } })());
  // Each download is kept in a list, as a browser's are: the Surf bar's downloads button shows the latest with their progress, and
  // drift://downloads all of them. They go to the folder picked in drift://settings (the Downloads folder unless another was
  // picked), or, with "Ask where to save each file" on, wherever the Save As box says: it opens over Drift's window, as its child,
  // so it can't come up behind it.
  // The list is kept between runs (the files' records, not the files: those stay where they are, whatever is done to the list).
  const DL_KEEP = 100;
  const dls = [];       // newest first: { id, name, file, url, site, total, got, state, at, end, speed, gone, item }
  let dlNext = 1, dlLoaded = false, dlSaveTimer = null, dlTick = null, dlDone = 0, dlPop = 0;
  const dlFile = () => path.join(app.getPath('userData'), `surf-downloads-${PART.replace(/[^a-z0-9_-]+/gi, '_')}.json`);
  function dlLoad() {
    if (dlLoaded || headless) return;
    dlLoaded = true;
    try {
      const list = JSON.parse(fs.readFileSync(dlFile(), 'utf8'));
      for (const d of Array.isArray(list) ? list.slice(0, DL_KEEP) : []) {
        if (!d || typeof d !== 'object' || !d.file) continue;
        const st = d.state === 'completed' || d.state === 'cancelled' ? d.state : 'interrupted';       // (one still going when Drift closed didn't finish)
        dls.push({ id: dlNext++, name: String(d.name || path.basename(d.file)), file: String(d.file), url: String(d.url || ''), site: String(d.site || ''),
          total: +d.total || 0, got: st === 'completed' ? +d.total || +d.got || 0 : +d.got || 0, state: st, at: +d.at || 0, end: +d.end || 0, speed: 0, item: null });
      }
    } catch { /* none yet */ }
  }
  function dlSave() {
    clearTimeout(dlSaveTimer);
    dlSaveTimer = setTimeout(() => {
      const list = dls.map(({ name, file, url, site: s, total, got, state, at, end }) => ({ name, file, url, site: s, total, got, state, at, end }));
      fs.promises.writeFile(dlFile(), JSON.stringify(list)).catch(() => {});
    }, 1000);
  }
  const dlActive = (d) => d.state === 'progressing' || d.state === 'paused';
  // While anything is downloading, the bar is told how it's going once a second (not on every 'updated', which comes far more often)
  function dlTicking() {
    if (dlTick || !dls.some(dlActive)) return;
    dlTick = setInterval(() => { hooks.changed(); if (!dls.some(dlActive)) { clearInterval(dlTick); dlTick = null; } }, 1000);
  }
  function download(item, wc) {
    dlLoad();
    const name = path.basename(item.getFilename() || 'download').replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').slice(0, 180) || 'download';
    let file;
    if (pages && pages.settings().dlAsk) {
      const host = holderNow(), w = (wc && !wc.isDestroyed() && BrowserWindow.fromWebContents(wc)) || (host && !host.isDestroyed() && BrowserWindow.fromWebContents(host)) || null;
      const parent = w && w.isVisible() ? w : (host && !host.isDestroyed() ? BrowserWindow.fromWebContents(host) : null);
      const opts = { title: 'Save as', defaultPath: path.join(downloadsDir(), name) };
      const ext = path.extname(name).slice(1);
      if (ext) opts.filters = [{ name: ext.toUpperCase() + ' file', extensions: [ext] }, { name: 'All files', extensions: ['*'] }];
      const r = parent ? dialog.showSaveDialogSync(parent, opts) : dialog.showSaveDialogSync(opts);
      if (!r) { item.cancel(); return; }
      file = r;
    } else file = freeName(downloadsDir(), name);
    item.setSavePath(file);
    const d = { id: dlNext++, name: path.basename(file), file, url: item.getURL(), site: site(item.getURL()), total: Math.max(0, item.getTotalBytes() || 0), got: 0,
      state: 'progressing', at: Date.now(), end: 0, speed: 0, gone: false, item };
    dls.unshift(d);
    for (let i = dls.length - 1; dls.length > DL_KEEP && i >= 0; i--) if (!dlActive(dls[i])) dls.splice(i, 1);
    if (!pages || pages.settings().dlPop) dlPop++;       // the bar comes down with its downloads open (see info().dl.pop)
    else hooks.say(`Downloading ${d.name}…`);
    item.on('updated', (_e, st) => {
      d.got = item.getReceivedBytes(); d.total = Math.max(0, item.getTotalBytes() || 0);
      d.speed = typeof item.getCurrentBytesPerSecond === 'function' ? item.getCurrentBytesPerSecond() : 0;
      d.state = item.isPaused() ? 'paused' : st === 'interrupted' ? 'paused' : 'progressing';       // (interrupted but resumable: it can be resumed, as paused)
    });
    item.once('done', (_e, st) => {
      d.item = null; d.end = Date.now(); d.speed = 0;
      d.state = st === 'completed' ? 'completed' : st === 'cancelled' ? 'cancelled' : 'interrupted';
      if (st === 'completed') { d.got = d.total = Math.max(d.total, item.getReceivedBytes()); dlDone++; hooks.say(`Downloaded ${d.name}`); }
      else if (st === 'interrupted') hooks.say(`The download of ${d.name} failed.`);
      dlSave(); hooks.changed();
    });
    dlSave(); dlTicking(); hooks.changed();
  }
  const dlView = (d) => ({ id: d.id, name: d.name, site: d.site, total: d.total, got: d.got, state: d.state, at: d.at, speed: Math.round(d.speed || 0), gone: !!d.gone });
  // drift://downloads: all of them, with whether each finished file is still there (existence cached 15 s so polling doesn't stat 100 files every second)
  const dlExistCache = new Map();       // file -> { ok, at }
  const dlExists = (f) => {
    const now = Date.now(), c = dlExistCache.get(f);
    if (c && now - c.at < 15000) return c.ok;
    const ok = fs.existsSync(f);
    dlExistCache.set(f, { ok, at: now });
    if (dlExistCache.size > 200) dlExistCache.delete(dlExistCache.keys().next().value);
    return ok;
  };
  function dlList() {
    dlLoad();
    return dls.map((d) => ({ ...dlView(d), url: d.url, file: d.file, gone: d.state === 'completed' && (d.gone = !dlExists(d.file)) }));
  }
  // Something done with a download, from the bar or drift://downloads: open, show (in its folder), pause, resume, cancel, retry,
  // remove (from the list), copy (its address), clear (every finished one; `since`: only those started since then), seen (the
  // bar's list was opened: its "done" dot goes)
  function dlAct(id, op, since) {
    dlLoad();
    if (op === 'seen') { if (dlDone) { dlDone = 0; hooks.changed(); } return { ok: true }; }
    if (op === 'clear') {
      for (let i = dls.length - 1; i >= 0; i--) if (!dlActive(dls[i]) && (!since || dls[i].at >= since)) dls.splice(i, 1);
      dlDone = 0; dlSave(); hooks.changed(); return { ok: true };
    }
    if (op === 'folder') { shell.openPath(downloadsDir()).catch(() => {}); return { ok: true }; }
    const d = dls.find((x) => x.id === id);
    if (!d) return { error: 'That download isn\'t in the list any more.' };
    const it = d.item;
    switch (op) {
      case 'pause': if (it && !it.isPaused()) { it.pause(); d.state = 'paused'; } break;
      case 'resume': if (it && it.canResume()) { it.resume(); d.state = 'progressing'; } else if (!it) return dlAct(id, 'retry'); break;
      case 'cancel': if (it) it.cancel(); break;
      case 'retry': {
        if (!isWeb(d.url)) return { error: 'That download can\'t be started again.' };
        if (it) it.cancel();
        dls.splice(dls.indexOf(d), 1);
        sess().downloadURL(d.url);
        break;
      }
      case 'remove': if (it) it.cancel(); dls.splice(dls.indexOf(d), 1); break;
      case 'copy': if (d.url) clipboard.writeText(d.url); break;
      case 'open': case 'show': {
        if (d.state !== 'completed') return { error: 'It hasn\'t finished downloading.' };
        const ok = fs.existsSync(d.file);
        dlExistCache.set(d.file, { ok, at: Date.now() });
        if (!ok) { d.gone = true; hooks.changed(); return { error: `${d.name} has been moved or deleted.` }; }
        if (op === 'show') shell.showItemInFolder(d.file);
        else openDownload(d.file).catch((err) => hooks.say(`${d.name} couldn't be opened: ${err.message}`));
        break;
      }
      default: return { error: 'unknown' };
    }
    dlSave(); hooks.changed();
    return { ok: true };
  }
  async function openDownload(file) {
    if (hooks.canPlayDownload?.(file)) {
      const screenKey = key, parent = hooks.win(screenKey);
      if (!parent) return;
      parent.webContents.focus();
      const choice = await hooks.choosePlayer(parent.webContents, path.basename(file));
      if (parent.isDestroyed() || choice === 'cancel') return;
      if (!fs.existsSync(file)) throw new Error('The file has been moved or deleted.');
      if (choice === 'drift') return hooks.playDownload(file, screenKey, parent.webContents);
      if (choice !== 'windows') return;
    }
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  }
  // The bar's summary: the latest few, how many are going, how far along they are together, and the finished ones not yet looked at
  function dlSummary() {
    if (headless) return null;
    dlLoad();
    if (!dls.length) return null;
    const going = dls.filter(dlActive), sized = going.filter((d) => d.total > 0);
    const got = sized.reduce((a, d) => a + d.got, 0), total = sized.reduce((a, d) => a + d.total, 0);
    return { list: dls.slice(0, 6).map(dlView), going: going.length, pct: total ? got / total : going.length ? -1 : 1, done: dlDone, pop: dlPop, more: dls.length > 6 };
  }
  // drift://settings → Downloads → Change: a folder picker over Drift
  async function pickFolder(start) {
    const host = holderNow(), parent = host && !host.isDestroyed() ? BrowserWindow.fromWebContents(host) : null;
    const opts = { title: 'Where downloads go', defaultPath: start, properties: ['openDirectory', 'createDirectory'] };
    const r = await (parent ? dialog.showOpenDialog(parent, opts) : dialog.showOpenDialog(opts));
    return !r.canceled && r.filePaths && r.filePaths[0] ? r.filePaths[0] : '';
  }
  // drift://settings → Clear browsing data: sites' cookies and storage (sign-ins), and the cache
  async function clearSite(what) {
    const s = sess();
    const jobs = [];
    if (what.cookies) jobs.push(s.clearStorageData(), s.clearAuthCache());
    if (what.cache) jobs.push(s.clearCache(), s.clearHostResolverCache());
    await Promise.all(jobs);
    if (what.cookies) await s.cookies.flushStore().catch(() => {});
  }
  // The hub's browser (docs/plans/streams.md §6): someone else chose this file, and it would land on this PC. It goes into a
  // holding folder, never the Downloads folder, until the host says Save; then, once complete, it moves into Downloads.
  // Refused (or not answered), it's cancelled and whatever arrived is deleted. (Pausing a download in will-download doesn't
  // stop its bytes arriving, spike S4 found, so "held" means held in the holding folder.) Drift never opens one.
  const touchedBy = new WeakMap();       // page -> { who, at }: whose input last reached it (input())
  let heldSeq = 0;
  function holdDownload(item, wc) {
    const name = path.basename(item.getFilename() || 'download').replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').slice(0, 120) || 'download';
    const t = wc && touchedBy.get(wc), who = t && Date.now() - t.at < 5000 ? t.who : '';
    const id = ++heldSeq;
    let dir = '';
    try { dir = hooks.holdDir(); fs.mkdirSync(dir, { recursive: true }); } catch { item.cancel(); return; }
    const tmp = path.join(dir, `${run}-${id}-${name}`);
    item.setSavePath(tmp);
    let answer = '', ended = '';
    const gone = () => fs.promises.unlink(tmp).catch(() => {});
    const finish = () => {
      if (ended !== 'completed') { hooks.say(`The download of ${name} failed.`); gone(); return; }
      const file = freeName(downloadsDir(), name);
      fs.promises.rename(tmp, file).catch(() => fs.promises.copyFile(tmp, file).then(gone))
        .then(() => hooks.say(`Downloaded ${path.basename(file)} to your Downloads folder.`), () => { hooks.say(`${name} couldn't be put in your Downloads folder.`); gone(); });
    };
    item.once('done', (_d, state) => { ended = state; if (answer === 'save') finish(); else if (answer === 'refuse' || state !== 'completed') gone(); });
    const d = { id, name, size: Math.max(0, item.getTotalBytes() || 0), site: site(item.getURL()), who,
      save: () => { if (answer) return; answer = 'save'; if (ended) finish(); },
      refuse: () => { if (answer) return; answer = 'refuse'; if (!ended) item.cancel(); else gone(); } };
    if (!hooks.held || hooks.held(d) === false) d.refuse();
  }
  // ---- the hub's browser can't reach this PC's own network (surf-lan.js): every request goes through a small proxy in this
  // process that checks the address it really connects to ----
  let lan = null, lanSet = null;
  function lanReady() {
    if (!headless) return Promise.resolve();
    if (!lanSet) {
      lan = createLanGuard({ allowed: () => (hooks.allowLan ? hooks.allowLan() : []), refused: (host) => hooks.say(`The Surf stream can't open ${host}: it's on this PC's own network.`) });
      lanSet = lan.port.then((p) => sess().setProxy({ proxyRules: `http=127.0.0.1:${p};https=127.0.0.1:${p};ws=127.0.0.1:${p};wss=127.0.0.1:${p}`, proxyBypassRules: '<-loopback>' }));
    }
    return lanSet;
  }
  // ---- the volume mixer's Surf level (0..1): the pages' sound is scaled by it, from inside them (Electron has no volume for a page) ----
  // hooks.gain(tabId) may answer per tab (the hub's: a tab being captured plays at full level for its watchers); 0 for a page of no tab
  const tabIdOf = (wc) => { const t = tabs.find((x) => live(x) && x.wc === wc); return t ? t.id : 0; };
  const gain = (wc) => { const g = +hooks.gain(wc ? tabIdOf(wc) : 0); return isFinite(g) ? Math.max(0, Math.min(1, g)) : 1; };
  let gainTimer = null;
  function gainNow() {
    gainTimer = null;
    const pages = new Set(tabs.filter(live).map((t) => t.wc));
    for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && wc.session === ses && wc.getType() !== 'backgroundPage') pages.add(wc);       // (sign-in pop-ups too)
    for (const wc of pages) {
      const g = gain(wc);
      let frames = [];
      try { frames = wc.mainFrame.framesInSubtree; } catch { /* going */ }
      for (const f of frames) { try { f.send('surf-gain', g); } catch { /* a frame on its way out */ } }
    }
  }
  function gainChanged() { if (!gainTimer) gainTimer = setTimeout(gainNow, 40); }
  // Every Drift window may hold the browser. What a page is allowed is decided here, not by the window.
  function host(hostWc) {
    learnIdent(hostWc, tellIdent);
    if (headless) return;       // (never a <webview>: always offscreen)
    hostWc.on('will-attach-webview', (e, prefs, params) => {
      if (!on || params.partition !== PART) { e.preventDefault(); return; }
      delete prefs.preloadURL; delete prefs.preload;
      // Extension toolbar popups (<webview src="chrome-extension://<id>/<popup.html>">) attach directly without becoming a browser tab
      if (extMgr && extMgr.isPopupUrl(params.src)) {
        Object.assign(prefs, { nodeIntegration: false, contextIsolation: true, sandbox: true });
        return;
      }
      // nodeIntegrationInSubFrames only lets the password guard run inside frames too (a sign-in box is often in one): pages still get no Node
      Object.assign(prefs, { nodeIntegration: false, nodeIntegrationInSubFrames: true, contextIsolation: true, sandbox: true, backgroundThrottling: false });
      params.src = 'about:blank';
    });
    hostWc.on('did-attach-webview', (_e, page) => {
      learnIdent(hostWc, tellIdent);
      if (extMgr && extMgr.isAllowedExtUrl(page.getURL())) {
        page.setWindowOpenHandler(({ url }) => {
          if (isWeb(url) || extMgr.isAllowedExtUrl(url)) { newTab(url, false); up(); }
          return { action: 'deny' };
        });
        page.on('will-navigate', (e, u) => {
          if (!extMgr.isAllowedExtUrl(u)) {
            e.preventDefault();
            if (isWeb(u)) { newTab(u, false); up(); }
          }
        });
        return;
      }
      const id = page.id;
      fresh.set(id, { page, hostWc }); page.once('destroyed', () => fresh.delete(id));
      page.setWindowOpenHandler(() => ({ action: 'deny' }));
      page.on('will-navigate', (e, u) => { if (!navOk(page, u)) e.preventDefault(); });
    });
  }
  // A tab's icon, for its place in the bar: fetched through the page's own session (its proxy and network guard apply) and made a
  // small PNG, so Drift's windows show it without loading anything from the site (their CSP allows data: pictures only), and the
  // hub's watchers get it in the stream's state. Pictures nativeImage can't read (SVG icons) leave the tab its letter.
  async function favicon(t, page, urls) {
    const list = (urls || []).filter((u) => isWeb(u)).sort((a, b) => /\.svg(\?|$)/i.test(a) - /\.svg(\?|$)/i.test(b));
    for (const u of list.slice(0, 3)) {
      try {
        const r = await page.session.fetch(u, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 512 * 1024) continue;
        let img = nativeImage.createFromBuffer(buf);
        if (img.isEmpty()) continue;
        if (img.getSize().width > 32) img = img.resize({ width: 32, height: 32, quality: 'best' });
        const png = img.toPNG();
        if (png.length > 8192 || t.wc !== page) return;
        const icon = 'data:image/png;base64,' + png.toString('base64');
        if (icon !== t.icon) { t.icon = icon; hooks.changed(); }
        return;
      } catch { /* the next one, if there is one */ }
    }
  }
  // The window says which tab a page it made is for.
  function attached(hostWc, tabId, wcId, tries = 10) {
    const f = fresh.get(wcId), t = tabs.find((x) => x.id === tabId);
    if (!on || !t) return;
    if (!f) { if (tries) setTimeout(() => attached(hostWc, tabId, wcId, tries - 1), 100); return; }       // main hasn't heard of the page yet
    if (f.hostWc !== hostWc) return;
    fresh.delete(wcId);
    bind(t, f.page, hostWc);
  }
  function bind(t, page, hostWc) {
    t.wc = page; t.full = false; t.ready = false; t.target = ''; t.loadError = ''; holder = hostWc;
    const mine = () => t.wc === page;
    page.setAudioMuted(tabMuted(t));
    if (headless) {
      page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');       // a page's own WebRTC goes through the proxy too, so it can't reach this PC's network either
      page.on('will-prevent-unload', (e) => e.preventDefault());       // "Leave this site?" would be a box on this PC's screen: just leave
    }
    // a link that asks for a new tab gets one; a small window a page opens (sign in with Shop, Google, PayPal…) opens as one
    watchInput(page);
    page.setWindowOpenHandler((d) => opened(d, page, hostWc, mine, t));
    page.on('did-create-window', (w) => popup(w, page, hostWc, mine, t));
    const ready = () => { if (!mine() || t.ready || !okPage(page.getURL())) return; t.ready = true; restream(t); };       // its first real page is in
    const moved = () => {
      if (!mine()) return;
      const u = page.getURL();
      if (okPage(u)) { if (u !== t.url) { home.visit(u); if (pages) pages.visit(u, page.getTitle()); } t.url = u; }       // (the history: drift://history)
      ready(); hooks.changed();
    };
    page.on('did-navigate', moved);
    if (!headless) watchGoogleRejection(page, hostWc, () => mine() && on && !parked && cur() === t);
    page.on('did-fail-load', (_e, code, _description, url, main) => {
      // Cancelled navigations (including downloads) and embedded frames don't replace the page.
      if (!mine() || headless || !main || code === -3 || !isWeb(url)) return;
      t.url = url; t.title = ''; t.icon = '';
      t.loadError = code === -106 ? 'You’re offline. Reconnect and reload this page.'
        : code === -105 ? 'Can’t find this site. Check the address or your connection.'
        : 'This page couldn’t load. Check the address or try reloading.';
      hooks.changed();
    });
    page.on('did-start-loading', () => { if (mine() && !t.loading) { t.loading = true; hooks.changed(); } });       // the tab's spinner and the bar's stop button
    page.on('did-stop-loading', () => { if (!mine()) return; const was = t.loading; t.loading = false; if (!t.ready) ready(); if (was || !t.ready) hooks.changed(); });
    page.on('did-start-navigation', (e, u, inPage, main) => {       // another site: its icon, not the last one's
      const d = e && e.url !== undefined ? { u: e.url, inPage: e.isSameDocument, main: e.isMainFrame } : { u, inPage, main };
      if (mine() && d.main && !d.inPage) {
        if (t.media) { t.media = null; notifyMedia(); }
        if (t.loadError) { t.loadError = ''; hooks.changed(); }
        if (t.target) { t.target = ''; targetOut(t); }
        if (t.icon && site(d.u) !== site(t.url)) { t.icon = ''; hooks.changed(); }
      }
    });
    page.on('update-target-url', (_e, url) => {
      if (!mine()) return;
      const u = String(url || '').slice(0, 1000);
      if (u === t.target) return;
      t.target = u; targetOut(t);
    });
    page.on('page-favicon-updated', (_e, urls) => { if (mine()) favicon(t, page, urls); });
    page.on('did-navigate-in-page', (_e, _u, main) => { if (main) moved(); });
    page.on('page-title-updated', (_e, title) => { if (!mine()) return; t.title = String(title || '').slice(0, 200); if (pages) pages.titled(t.url, t.title); if (t.media && !t.media.hasMeta && t.title) { t.media.title = t.title; notifyMedia(); } hooks.changed(); });
    page.on('found-in-page', (_e, r) => { if (mine() && finding && finding.wc === page && r && r.finalUpdate) { finding.n = r.activeMatchOrdinal || 0; finding.of = r.matches || 0; hooks.changed(); } });       // (Ctrl+F: find())
    page.on('did-start-navigation', (e, _u, inPage, main) => { if ((e && e.isMainFrame !== undefined ? e.isMainFrame && !e.isSameDocument : main && !inPage) && finding && finding.wc === page) findStop(); });
    page.on('enter-html-full-screen', () => { if (mine()) setFull(t, true); });
    page.on('leave-html-full-screen', () => { if (mine()) setFull(t, false); if (hostWc) hooks.unfull(hostWc); });
    page.on('audio-state-changed', () => { if (mine()) { painting(); hooks.changed(); } });       // the visuals listen to the PC's sound while a page plays some (see info().audible), and audible background tabs stay unthrottled
    page.on('zoom-changed', (_e, dir) => { if (mine()) zoomPage(page, dir === 'in' ? 1 : -1); });       // Ctrl + the mouse wheel
    page.on('context-menu', (_e, p) => { if (mine()) menuOpen(page, p); });       // a right-click the page left alone (see "the right-click menu")
    page.on('did-start-navigation', (e, _u, inPage, main) => { if ((e && e.isMainFrame !== undefined ? e.isMainFrame && !e.isSameDocument : main && !inPage)) { menus.delete(page); if (mine() && t.full) setFull(t, false); } });
    // The browser's shortcuts. They have to be caught here: a key the page leaves alone goes on to the Drift window around it,
    // whose menu shortcuts would reload Drift itself (Ctrl+R), close it (Ctrl+W) or zoom Drift instead of the page.
    page.on('before-input-event', (e, k) => {
      if (k.type !== 'keyDown') return;
      if (k.key === 'Escape' && menus.has(page)) { e.preventDefault(); menuClose(page); return; }       // Esc closes the right-click menu first
      if (k.key === 'Escape' && t.full && !k.alt && !k.control && !k.meta && !picking(page)) { e.preventDefault(); unfullTab(t); return; }       // Esc leaves the page's full screen first (Electron doesn't bind Esc to HTML full screen)
      if (k.key === 'Escape' && !t.full && !k.alt && !k.control && !picking(page)) { e.preventDefault(); if (hooks.escape) hooks.escape(); return; }       // ...then asks for Drift's controls
      if (k.key === 'F11' && !k.alt && !k.control && !k.meta) { e.preventDefault(); if (hooks.f11) hooks.f11(hostWc); return; }       // F11 still toggles Drift's windowed full screen while a page has focus
      const s = mine() && surfKey(k.key, MODS.filter((n) => k[n]));
      if (!s) return;
      e.preventDefault();
      if (s.do === 'url') toBar(hostWc);
      else if (s.do === 'shader') { if (!headless && hostWc && !hostWc.isDestroyed()) { hostWc.focus(); hostWc.send('cmd', { type: 'web-shader' }); } }
      else if (s.do === 'find' || s.do === 'find-next' || s.do === 'find-prev') { if (!headless && hostWc && !hostWc.isDestroyed()) hostWc.send('cmd', { type: 'web-find', dir: s.do === 'find-prev' ? 'prev' : s.do === 'find-next' ? 'next' : '' }); }
      else act(s, undefined, viewFor(t));       // (Ctrl+F: the find box, in the window the page is in)
    });
    page.on('destroyed', () => {       // its tab was closed, or the monitors changed under it
      if (!mine()) return;
      const wasFull = t.full;
      if (t.media) { t.media = null; notifyMedia(); }
      t.wc = null; t.full = false; t.ready = false; t.loading = false;
      if (!t.pending) t.pending = t.url;       // if it is still wanted, it loads again where it turns up next
      restream(t);
      if (wasFull && hooks.onFull) hooks.onFull(false, [], t.id);
      hooks.changed();
    });
    // a tab brought back from last time: its page mustn't start playing by itself (it was paused when Drift closed, as far as anyone knows)
    page.on('dom-ready', () => { if (mine() && t.hold && isWeb(page.getURL())) { t.hold = false; page.executeJavaScript(HOLD).catch(() => {}); } });
    restream(t);
    go(t);
    if (!gpu) painting();
    hooks.changed();
  }
  // What a page (or one of its pop-ups) gets when it opens a window. Sign-in buttons open a small window and wait for it to
  // report back through window.opener: refused, the button just spins. Such a window opens over Drift, on this PC only (friends
  // don't see it, which also keeps what is typed in it to the host), and closes with the tab it came from.
  // Only right after someone clicked or pressed a key in the page: windows that open by themselves are pop-up adverts.
  const touched = new WeakMap();
  const watchInput = (wc) => wc.on('input-event', (_e, i) => { if (/^(mouseDown|mouseUp|keyDown|rawKeyDown|char|touchStart|gestureTap)$/.test(i.type)) touched.set(wc, Date.now()); });
  // (a new tab opens for the view that asked for it: the one whose input last reached the page, viewFor)
  function opened({ url: u, disposition }, page, hostWc, mine, t) {
    if (!mine() || !isWeb(u)) return { action: 'deny' };
    const v = viewFor(t);
    if (disposition === 'foreground-tab' || disposition === 'background-tab') { setImmediate(() => newTab(u, disposition === 'background-tab', v)); return { action: 'deny' }; }
    // The hub's browser opens no windows: one would open on this PC's screen only, where nobody else can see or use it (§8)
    if (headless) { if (Date.now() - (touched.get(page) || 0) < 5000) setImmediate(() => newTab(u, false, v)); return { action: 'deny' }; }
    if (disposition !== 'new-window' || !(Date.now() - (touched.get(page) || 0) < 5000)) return { action: 'deny' };
    const parent = BrowserWindow.fromWebContents(hostWc);
    return { action: 'allow', overrideBrowserWindowOptions: {
      parent: parent || undefined, autoHideMenuBar: true, backgroundColor: '#ffffff', show: true, minimizable: false,
      webPreferences: { nodeIntegration: false, nodeIntegrationInSubFrames: true, contextIsolation: true, sandbox: true, offscreen: false },       // as the page itself (the password guard runs in it too), but on screen
    } };
  }
  // Google may refuse embedded browsers. Restart at a clean site origin in
  // the system browser, without carrying over OAuth state or callback URLs.
  function watchGoogleRejection(wc, owner, active, opener) {
    let offered = false, site = '';
    function remember(url) {
      if (!URL.canParse(url)) return;
      const u = new URL(url);
      if (u.protocol === 'https:' && u.hostname !== 'accounts.google.com') site = u.origin;
    }
    if (opener) remember(opener.getURL());
    async function check() {
      if (offered || wc.isDestroyed() || owner.isDestroyed()) return;
      const url = wc.getURL();
      if (!/^https:\/\/accounts\.google\.com\//i.test(url)) { remember(url); return; }
      const path = new URL(url).pathname;
      if (!/\/(?:deniedsigninrejected|rejected|disallowed_useragent)(?:\/|$)/i.test(path)) return;
      const parent = BrowserWindow.fromWebContents(owner);
      if (!parent || !parent.isFocused() || !active()) return;
      offered = true;
      const target = site || 'https://accounts.google.com';
      const { response } = await dialog.showMessageBox(parent, {
        type: 'info', title: 'Google sign-in', message: 'Google blocked sign-in in Drift.',
        detail: 'Open ' + target + ' in your default browser and sign in there. Your session will stay in that browser.',
        buttons: ['Open in default browser', 'Cancel'], defaultId: 1, cancelId: 1,
      });
      if (response === 0) await shell.openExternal(target + '/').catch(() =>
        dialog.showErrorBox('Google sign-in', 'Could not open your default browser. Visit ' + target + ' there.'));
    }
    wc.on('did-navigate', check);
    wc.on('did-navigate-in-page', (_event, _url, main) => { if (main) check(); });
    wc.on('did-finish-load', check);
  }
  function popup(w, page, hostWc, mine, t) {
    const wc = w.webContents, parent = BrowserWindow.fromWebContents(hostWc);
    w.setMenuBarVisibility(false);
    if (parent && parent.isAlwaysOnTop()) w.setAlwaysOnTop(true, 'screen-saver');       // above Drift, when Drift stays above everything
    watchInput(wc);
    watchGoogleRejection(wc, wc, mine, page);
    wc.setWindowOpenHandler((d) => opened(d, wc, hostWc, () => mine() && !wc.isDestroyed(), t));
    wc.on('did-create-window', (c) => popup(c, page, hostWc, mine, t));
    wc.on('will-navigate', (e, u) => { if (!isPage(u) || isInternal(u)) e.preventDefault(); });
    const gone = () => { if (!w.isDestroyed()) w.close(); };
    page.once('destroyed', gone);
    w.once('closed', () => { if (!page.isDestroyed()) page.removeListener('destroyed', gone); });
  }
  // Ctrl+L: the keys go to the Surf bar's address box, in the Drift window `hostWc` the page is in
  function toBar(hostWc) { if (!hostWc || hostWc.isDestroyed()) return; hostWc.focus(); hostWc.send('cmd', { type: 'web-url' }); }
  // Ctrl+plus, Ctrl+minus, Ctrl+0: the page in front a step bigger, smaller, or back to its own size. As in Chrome, it sticks to
  // the site (other tabs on it follow).
  function zoom(dir, v) { if (alive(v)) zoomPage(cur(v).wc, dir); }
  function zoomPage(wc, dir) {
    const f = wc.getZoomFactor();
    const to = !dir ? 1 : dir > 0 ? ZOOMS.find((z) => z > f + 0.01) || ZOOMS[ZOOMS.length - 1] : [...ZOOMS].reverse().find((z) => z < f - 0.01) || ZOOMS[0];
    wc.setZoomFactor(to);
    hooks.say(`Zoom ${Math.round(to * 100)}%`);
    hooks.changed();       // (the address bar shows the zoom while it isn't 100%)
  }
  // A tab's page starts blank and then loads what it's for (see host()): that blank start isn't somewhere Back goes
  const canBack = (h) => { if (!h.canGoBack()) return false; const e = h.getEntryAtIndex(h.getActiveIndex() - 1); return !(e && /^about:blank\b/i.test(e.url)); };
  function nav(dir, v) { if (!alive(v)) return; const h = cur(v).wc.navigationHistory; if (dir < 0) { if (canBack(h)) h.goBack(); } else if (h.canGoForward()) h.goForward(); }
  function navHistory(v) {
    v = usable(v);
    if (!alive(v)) return { active: -1, entries: [] };
    const h = cur(v).wc.navigationHistory, active = h.getActiveIndex(), all = h.getAllEntries();
    const entries = [];
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      if (!e || /^about:blank\b/i.test(e.url || '')) continue;
      entries.push({ index: i, url: e.url, title: e.title || site(e.url) || e.url });
    }
    return { active, entries };
  }
  function navTo(index, newTabFlag, v) {
    if (!alive(v)) return;
    const h = cur(v).wc.navigationHistory, i = index | 0, e = i >= 0 && i < h.length() ? h.getEntryAtIndex(i) : null;
    if (!e || /^about:blank\b/i.test(e.url || '')) return;
    if (newTabFlag) { if (okPage(e.url)) newTab(e.url, true, v); return; }
    h.goToIndex(i);
  }
  // Link hover preview (update-target-url): sent to whichever Drift window(s) currently show tab `t`
  function targetOut(t) {
    if (headless) return;
    const msg = { type: 'web-target', url: t ? t.target || '' : '' };
    if (gpu) {
      for (const wc of drawing(t)) if (!wc.isDestroyed()) wc.send('cmd', msg);
    } else if (!parked && cur() === t) {
      const hw = holderNow();
      if (hw && !hw.isDestroyed()) hw.send('cmd', msg);
    }
  }

  // ---- Surf's extensions (in this window's session only) ----
  const exts = () => sess().extensions || sess();       // (session.extensions came in Electron 36; before, the session itself)
  // (the same extension loaded into both browsers' sessions has the same id: this one's background page is the one in its session)
  const bgOf = (id) => webContents.getAllWebContents().find((wc) => !wc.isDestroyed() && wc.session === ses && wc.getURL().startsWith(`chrome-extension://${id}/`));
  // The background page of extension `id`, once `test` (run there) says it has started
  async function started(id, test) {
    for (let i = 0; i < 300; i++) {
      const bg = bgOf(id);
      if (bg && await bg.executeJavaScript(test).catch(() => false)) return bg;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`the extension ${id} didn't start`);
  }
  // Drift's own (surf-net/), which adds the Sec-CH-UA headers, saying what navigator.userAgentData says (see learnIdent())
  let netExt = null;
  function netReady() {
    if (!netExt) {
      const dir = path.join(__dirname, 'surf-net');
      const cur = exts().getAllExtensions().find((x) => path.resolve(x.path) === path.resolve(dir));
      netExt = (cur ? Promise.resolve(cur) : exts().loadExtension(dir))
        .then((e) => started(e.id, "typeof setIdent === 'function'"))
        .then((bg) => { tellIdent(bg); return bg; });
    }
    return netExt;
  }
  function tellIdent(bg) {
    if (!bg) { if (netExt) netExt.then(tellIdent, () => {}); return; }
    if (!bg.isDestroyed()) bg.executeJavaScript(`setIdent(${JSON.stringify(ident)})`).catch(() => {});
  }

  // ---- advert blocking: uBlock Origin itself, as an extension (see surf-ublock.js) ----
  let loading = null, blocking = false;       // loading: resolves to { id, bg } once uBO is loaded and ready to filter
  const scCache = new Map();                  // hostname -> scriptlets code (cleared when blocking or filters change)
  function loadUbo() {
    if (!loading) loading = (async () => {
      const dir = await ublock.prepare(hooks.ublockDir());
      const e = exts().getAllExtensions().find((x) => path.resolve(x.path) === path.resolve(dir)) || await exts().loadExtension(dir);
      return { id: e.id, bg: await started(e.id, '!!(self.µBlock && self.µBlock.readyToFilter)') };
    })().catch((e) => { loading = null; throw e; });
    return loading;
  }
  // Turns blocking on or off to match the setting. Resolves once it is in place.
  // Once loaded, uBO stays loaded: Electron crashed closing an offscreen page after an extension had been taken out of the
  // session and put back. Off is uBO's own off switch instead: every page a "trusted site" (TRUST_ALL), only in memory, so
  // uBO's own settings are as they were. Nothing is blocked, hidden or run in a trusted page, and no scriptlets are handed out.
  const TRUST_ALL = '/^(?:https?|wss?):/';
  async function block() {
    const want = !!hooks.blockAds();
    blocking = want;
    scCache.clear();
    if (!want && !loading) return;       // never loaded: nothing to switch off
    try {
      const { bg } = await loadUbo();
      if (blocking !== want) return;       // changed again meanwhile: that call sees to it
      await bg.executeJavaScript(`(() => {
        const t = self.µBlock.trustedSites, d = ${JSON.stringify(TRUST_ALL)}, rest = t.toLines().filter((x) => x !== d);
        t.fromLines(${want} ? rest : [...rest, d]);
        self.driftScriptletsReset();
      })()`);
    } catch (e) {
      if (!want || blocking !== want) return;
      blocking = false;
      console.error('advert blocker:', e && e.message);
      hooks.say('Adverts can\'t be blocked right now: the advert blocker couldn\'t be downloaded.');
    }
  }
  // ---- copy-protected video ----
  // Drift runs on castLabs' Electron, which can play video protected with Widevine (Netflix, Disney+, Prime Video, Spotify…).
  // Widevine itself is downloaded by Chromium the first time (a few MB, a second or two) and kept, and updated, after that.
  // On the stock Electron (`components` missing) protected video just doesn't play, as before.
  let wv = null;
  function widevine() {
    if (!wv) {
      const { components } = require('electron');
      wv = components && components.whenReady ? components.whenReady().then(() => true, () => false) : Promise.resolve(false);
    }
    return wv;
  }
  // ---- user-installed browser extensions (host Surf only, never hub Surf) ----
  let userExts = null;
  function userExtsReady() {
    if (!extMgr) return Promise.resolve();
    if (!userExts) userExts = extMgr.loadAll(sess()).catch((e) => { console.error('[surf-extensions]', e && e.message); });
    return userExts;
  }
  // Loads what a tab is waiting to show, once its page is there, the extensions and blocking are in place and Widevine is ready.
  function go(t) {
    if (!live(t) || !t.pending) return;
    const page = t.wc, my = ++t.seq;
    const ready = Promise.all([block(), widevine(), netReady().catch(() => {}), userExtsReady().catch(() => {})]);
    Promise.race([ready, new Promise((r) => setTimeout(r, 15000))]).then(() => lanReady()).then(() => {       // (the first time, uBlock Origin is downloaded: ~6 MB; the proxy is never skipped)
      if (my !== t.seq || t.wc !== page || page.isDestroyed() || !t.pending) return;
      const u = t.pending; t.pending = '';
      page.loadURL(u).catch(() => {});
    });
  }
  // The setting changed: apply it and show the pages again.
  function blockChanged() {
    if (!!hooks.blockAds() === blocking || !ses) return;
    block().then(() => { for (const t of tabs) if (live(t) && isWeb(t.url)) t.wc.reload(); });       // (the start page has no adverts)
  }
  // uBlock Origin's element picker, in the tab in front: the page dims, and what is clicked (an advert, or a box a site lays
  // over its video so it can't be clicked) is hidden on that site from then on, as a filter of uBO's own ("My filters").
  // Electron's tab ids are the pages' webContents ids. The host's only: friends can't add filters (main.js doesn't pass it on).
  // (while it is up, Esc is the picker's, to leave it, not Drift's)
  const picking = (wc) => { try { return wc.mainFrame.framesInSubtree.some((f) => /^chrome-extension:\/\/[^/]+\/web_accessible_resources\/epicker-ui\.html/.test(f.url)); } catch { return false; } };
  async function pick(v) {
    const t = cur(v);
    if (out || !live(t) || !isWeb(t.url)) return { error: 'Open a web page first, then pick what to block on it.' };
    if (!blocking) return { error: 'Turn on Block adverts in Surf\'s settings (⋮ menu) to block things on pages.' };
    try {
      const { bg } = await loadUbo();
      scCache.clear();       // element picker may add a filter that changes scriptlets
      await bg.executeJavaScript(`(() => { const µb = self.µBlock; µb.epickerArgs.mouse = false; µb.elementPickerExec(${t.wc.id}, 0); })()`);
      if (live(t)) t.wc.focus();       // (the picker takes clicks and Esc from the page)
      return { ok: true };
    } catch (e) {
      console.error('element picker:', e && e.message);
      return { error: 'The element picker couldn\'t start on this page.' };
    }
  }
  // Lets go of the pages (the browser moved, or closed). The tabs remember where they were, and load again when they are next shown.
  function unplace() {
    endOut(true); parked = false;
    for (const t of tabs) {
      if (!t.pending) t.pending = t.url || HOME;
      const wasFull = t.full;
      drop(t); t.full = false; t.ready = false; t.sid = ''; t.out = null; t.drawn = null; t.to = []; t.fps = 0; t.vidAt = 0;
      if (wasFull && hooks.onFull) hooks.onFull(false, [], t.id);
      if (t.next) { t.next.release(); t.next = null; }
    }
    holder = null; outSid = ''; fresh.clear(); gpu = false;
  }
  function pickMedia() {
    if (headless) return null;
    let best = null, bestRank = -1, bestAt = -1;
    for (const t of tabs) {
      const m = live(t) && t.media;
      if (!m || !m.title) continue;
      const rank = m.playing ? (!m.muted ? 3 : 2) : 1;
      if (rank > bestRank || (rank === bestRank && m.playAt > bestAt)) { best = m; bestRank = rank; bestAt = m.playAt; }
    }
    return best;
  }
  let backdropWant = false, backdropTarget = null, backdropMode = false;
  function syncBackdrop() {
    if (headless) return;
    const m = backdropWant ? pickMedia() : null;
    const t = m && (m.playing || backdropWant !== 'backdrop') ? byId(m.tab) : null;
    const next = live(t) ? (m.frame && !m.frame.isDestroyed() ? m.frame : t.wc) : null;
    if (next === backdropTarget && backdropWant === backdropMode) return;
    if (backdropTarget) { try { if (!backdropTarget.isDestroyed()) backdropTarget.send('surf-media-backdrop', false); } catch {} }
    backdropTarget = next;
    backdropMode = backdropWant;
    if (backdropTarget) { try { if (!backdropTarget.isDestroyed()) backdropTarget.send('surf-media-backdrop', backdropMode); } catch { backdropTarget = null; } }
  }
  function setMediaBackdrop(on, palette = false, strained = false) {
    if (headless) return;
    backdropWant = on ? 'backdrop' : palette ? (strained ? 'palette-slow' : 'palette') : false;
    syncBackdrop();
  }
  function notifyMedia() {
    if (headless || !hooks.media) return;
    const m = pickMedia();
    syncBackdrop();
    hooks.media(m ? { tab: m.tab, wcId: byId(m.tab).wc.id, title: m.title, artist: m.artist, album: m.album, site: m.site, arts: m.arts, playing: m.playing, can: m.can, dur: m.dur, pos: m.pos, at: m.at, playAt: m.playAt } : null);
  }
  function mediaDo(action, value) {
    const m = pickMedia();
    if (!m) return false;
    const t = byId(m.tab);
    if (!live(t)) return false;
    try {
      const target = m.frame && !m.frame.isDestroyed() ? m.frame : t.wc;
      target.send('surf-media-do', { action, value });
      return true;
    } catch { return false; }
  }
  // A tab lets go of its page. An offscreen page is ours to close; a <webview> goes when the window takes it away.
  function drop(t) {
    if (t.media) { t.media = null; notifyMedia(); }
    const wc = t.wc; t.wc = null;
    if (wc && !wc.isDestroyed() && wc.drift) {
      const w = BrowserWindow.fromWebContents(wc);
      if (!w || w.isDestroyed()) return;
      // The page goes first, then its window: Electron crashed destroying the window of a page still showing YouTube while
      // uBlock Origin was in the session (an offscreen window only; a <webview> was fine).
      const end = () => { if (!w.isDestroyed()) w.destroy(); };
      wc.loadURL('about:blank').then(() => setTimeout(end, 200), end);
      setTimeout(end, 2000);
    }
  }
  // Shows the browser on monitor `k` (or where it last was). On a different monitor from now, the pages load again there.
  function show(k) {
    if (headless) { start(); local = true; if (k || !key) key = hooks.screen(k || key); painting(); hooks.changed(); return; }       // the host's Surf tab shows the hub's browser
    if (!tabs.length) return;
    sess();
    const there = hooks.screen(k || key);
    if (on && parked && there === hooks.screen(key)) { parked = false; for (const t of tabs) restream(t); restream(); painting(); hooks.changed(); return; }       // its pages are still there: just shown again
    if (on && there === hooks.screen(key)) return;
    const was = cur();       // (the tab in front comes along to the monitor it moves to)
    unplace(); on = true; key = there; gen++;
    if (was) views.set(key, was.id);
    if (hooks.gpu() && hooks.win(key)) { gpu = true; for (const t of tabs) offscreen(t); }
    hooks.changed();
  }
  // Drawn offscreen, the pages belong to no window: monitor `k` (one already showing Surf) becomes the Surf monitor, with nothing
  // loaded again (the Surf monitor put Surf away while another still shows it). False when that can't be done that way.
  function rekey(k) {
    if (headless || !on || !gpu || parked || !hooks.win(k)) return false;
    const there = hooks.screen(k);
    if (there !== key) { key = there; holder = null; painting(); hooks.changed(); }
    return true;
  }
  // The setting changed while the browser is up: put it up again the other way (its pages load again).
  function gpuChanged() {
    if (headless || !on || gpu === !!hooks.gpu()) return;
    if (parked) { on = false; unplace(); hooks.changed(); return; }       // put away: it goes up the new way when next shown
    const k = key; on = false; show(k);
  }
  // Out of sight, its pages kept loaded (a video playing in one goes on playing, as in a background tab). Friends stop seeing it.
  function hide() {
    if (headless) { if (!local) return; local = false; if (hooks.onFull) hooks.onFull(false, [hooks.screen(key)], 0); painting(); hooks.changed(); return; }       // the host looks away: the hub's members still have it
    if (!on || parked) return;
    endOut(true); parked = true;
    for (const t of tabs) {
      if (t.full) { unfullTab(t); t.full = false; if (hooks.onFull) hooks.onFull(false, [], t.id); }
      t.sid = ''; t.drawn = null; t.to = [];
      if (t.target) { t.target = ''; targetOut(t); }
      if (t.next) { t.next.release(); t.next = null; }
      if (live(t)) {
        if (t.wc.drift) t.wc.stopPainting();
        const throt = !t.wc.isCurrentlyAudible();
        if (t.throttled !== throt) { t.throttled = throt; try { t.wc.setBackgroundThrottling(throt); } catch {} }
      }
    }
    hooks.changed();
  }
  function close() { if (!on && !tabs.length) return; on = false; local = false; unplace(); tabs.length = 0; views.clear(); notifyMedia(); hooks.changed(); }
  // The hub's browser: its pages, offscreen, running whether or not this PC shows them. Starts on Drift's start page.
  function start() {
    if (!headless) return;
    if (!tabs.length) newTab(HOME);
    if (on) return;
    sess(); on = true; gpu = true; gen++;
    for (const t of tabs) offscreen(t);
    painting(); hooks.changed();
  }
  const up = (k) => (headless ? start() : show(k));       // what a command that opens a page does with the browser itself

  // A tab waiting to load `u` (hold: brought back from last time, so it mustn't start playing by itself). sid names its stream;
  // out and next are its frames on their way to the windows (hand); drawn, the windows it was last drawn for (painting).
  const makeTab = (u, hold, pinned) => ({ id: nextId++, wc: null, url: '', title: '', pending: u, full: false, ready: false, seq: 0, sid: '', out: null, next: null, drawn: null, to: [], fps: 0, vidAt: 0, hold: !!hold, pinned: !!pinned, muted: false, target: '' });
  // A new tab, next to view `v`'s (after pinned tabs), comes to the front for `v` alone (behind: it stays where it is)
  function newTab(u, behind, v) {
    if (tabs.length >= MAX_TABS) { hooks.say(`${MAX_TABS} tabs is the most Drift keeps open. Close one first.`); return; }
    const t = makeTab(u || HOME);
    const from = cur(v), pc = tabs.filter((x) => x.pinned).length;
    const at = from ? Math.max(pc, tabs.indexOf(from) + 1) : tabs.length;
    tabs.splice(at, 0, t);       // next to the one it came from (never inside pinned tabs)
    if (!behind || !from) { if (!from) views.set(dflt(), t.id); views.set(norm(v), t.id); }
    if (on && gpu) offscreen(t);
    painting(); hooks.changed();
  }
  function pinTab(id) {
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const t = tabs[i];
    t.pinned = !t.pinned;
    tabs.splice(i, 1);
    const at = tabs.filter((x) => x.pinned).length;
    tabs.splice(at, 0, t);
    hooks.changed();
  }
  function muteTab(id) {
    const t = byId(id);
    if (!t) return;
    t.muted = !t.muted;
    if (live(t)) t.wc.setAudioMuted(tabMuted(t));
    hooks.changed();
  }
  function moveTab(id, to) {
    const from = tabs.findIndex((t) => t.id === id);
    if (from < 0) return;
    const t = tabs[from], pc = tabs.filter((x) => x.pinned).length;
    const lo = t.pinned ? 0 : pc, hi = t.pinned ? Math.max(0, pc - 1) : tabs.length - 1;
    const idx = Math.max(lo, Math.min(hi, to | 0));
    if (idx === from) return;
    tabs.splice(from, 1);
    tabs.splice(idx, 0, t);
    hooks.changed();
  }
  // ---- kept between runs: the open tabs, the one in front, the monitor, pinned tabs, and each other monitor's tab ----
  const saved = (any) => {
    if (!(any || headless ? tabs.length : on && !parked && tabs.length)) return null;
    const kept = tabs.filter((t) => okPage(t.url || t.pending || HOME));
    const s = { urls: kept.map((t) => t.url || t.pending || HOME), active: Math.max(0, kept.indexOf(cur())), key };
    const pinned = kept.map((t, i) => (t.pinned ? i : -1)).filter((i) => i >= 0);
    if (pinned.length) s.pinned = pinned;
    if (!headless) { s.views = {}; for (const [v, id] of views) { const i = kept.findIndex((t) => t.id === id); if (v && v !== key && i >= 0) s.views[v] = i; } }
    return s;
  };
  function restore(s) {
    const urls = (Array.isArray(s.urls) ? s.urls : []).map(String).filter(okPage).slice(0, MAX_TABS);
    if (!urls.length || tabs.length) return;
    const pins = new Set(Array.isArray(s.pinned) ? s.pinned.map(Number) : []);
    urls.forEach((u, i) => tabs.push(makeTab(u, isWeb(u), pins.has(i))));
    tabs.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    const at = (i) => tabs[Math.min(Math.max(0, i | 0), tabs.length - 1)].id;
    views.clear(); views.set(dflt(), at(s.active));
    up(String(s.key || ''));
    if (!headless && s.views && typeof s.views === 'object') for (const [v, i] of Object.entries(s.views)) if (/^d\d+$/.test(v) && v !== key) views.set(v, at(i));
    painting(); hooks.changed();
  }
  function select(id, v) {
    const t = byId(id);
    v = norm(v);
    if (!t || (views.get(v) === id && cur(v) === t)) return;
    const was = cur(v);
    if (finding && was && finding.wc === was.wc) findStop(true);
    if (was && was !== t) leftPage(was, v);
    views.set(v, id); painting(); hooks.changed();
    targetOut(t);
    const h = live(t) ? hoverOf(t.wc) : null;       // this monitor's windows take the new page's pointer
    if (h) for (const [wc, vv] of viewers) if (vv === v && !wc.isDestroyed()) wc.send('cmd', { type: 'web-cursor', c: hereCursor(h) });
  }
  const pushClosed = (t) => {
    const u = t.url || t.pending;
    if (okPage(u) && !isHome(u)) { closed.push({ u, t: label(t) }); if (closed.length > 20) closed.shift(); }
  };
  // Closing a tab moves every view on it to the tab next to it (hooks.closed tells the hub's members who closed it)
  function closeTab(id, by) {
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    if (tabs.length === 1) { if (!headless) { close(); return; } newTab(HOME); }       // the last tab takes the browser with it (the hub's goes back to its start page: it's everyone's)
    const t = byId(id), moved = viewsOn(t), name = label(t), at = tabs.indexOf(t);
    const wasFull = t.full; t.full = false;
    tabs.splice(at, 1); drop(t);
    if (wasFull && hooks.onFull) hooks.onFull(false, [], t.id);
    if (t.next) { t.next.release(); t.next = null; }
    pushClosed(t);
    const next = tabs[Math.min(at, tabs.length - 1)];
    for (const v of moved) views.set(v, next.id);
    if (hooks.closed && moved.length) hooks.closed(moved, by === undefined ? '' : String(by), name);
    painting(); hooks.changed(); targetOut(next);
  }
  function closeMany(id, mode, by) {
    const keep = byId(id), at = tabs.indexOf(keep);
    if (!keep || at < 0) return;
    const dropList = tabs.filter((x, i) => !x.pinned && (mode === 'right' ? i > at : x !== keep));
    if (!dropList.length) return;
    for (const t of dropList) {
      const moved = viewsOn(t), name = label(t);
      const wasFull = t.full; t.full = false;
      tabs.splice(tabs.indexOf(t), 1); drop(t);
      if (wasFull && hooks.onFull) hooks.onFull(false, [], t.id);
      if (t.next) { t.next.release(); t.next = null; }
      pushClosed(t);
      for (const v of moved) views.set(v, keep.id);
      if (hooks.closed && moved.length) hooks.closed(moved, by === undefined ? '' : String(by), name);
    }
    painting(); hooks.changed(); targetOut(keep);
  }
  // A view that's gone (a member who left): it's forgotten
  function unview(v) { v = String(v); if (v !== dflt() && views.delete(v)) { painting(); hooks.changed(); } }
  // Every other monitor back on the Surf monitor's tab (Mirror turned on: they start where it is)
  function gather() { if (headless) return; const t = cur(); views.clear(); if (t) views.set(dflt(), t.id); painting(); hooks.changed(); }
  // What was typed, as an address: an address as it is, anything else as a search, with the engine picked in drift://settings
  // (the hub's browser: Google). Surf's own pages can be typed too, as drift://settings (or chrome://settings, from habit).
  const searchFor = (q) => (pages ? pages.searchUrl(q) : 'https://www.google.com/search?q=' + encodeURIComponent(String(q || '').trim().slice(0, 2000)));
  function address(text) {
    let t = String(text || '').trim().slice(0, 2000);
    if (!t) return HOME;
    if (!headless && isSource(t)) return t;
    const own = /^(?:drift|chrome|edge|about):\/*([a-z]+)\/?$/i.exec(t);
    if (own && !headless) { const n = own[1].toLowerCase(); if (n === 'home' || n === 'newtab' || n === 'blank') return HOME; if (pages.PAGES.includes(n)) return `drift://${n}/`; }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = /^[^\s/]+\.[^\s/.]{2,}(\/\S*)?$/.test(t) || /^localhost(:\d+)?(\/\S*)?$/i.test(t) ? 'https://' + t : searchFor(t);
    try { const u = new URL(t); return isWeb(u.href) ? u.href : ''; } catch { return ''; }
  }
  // One of Surf's own pages: the tab already showing it comes to the front, or a new one opens on it
  function openPage(name, k, v) {
    if (headless || !pages.PAGES.includes(name)) return { error: 'That\'s only in your own Surf, not the room\'s.' };
    const u = `drift://${name}/`, had = tabs.find((x) => internalName(x.url || x.pending) === name);
    if (had) select(had.id, v); else newTab(u, false, v);
    up(k);
    return { ok: true };
  }
  // ---- Ctrl+F: finding text in the page in front (the find box is the window's, renderer/app.js) ----
  let finding = null;       // { wc, q, mc, n, of }: n is the match picked, of how many
  function find(m, v) {
    if (headless) return { error: 'Find isn\'t on the room\'s Surf stream.' };
    if (m.stop) { findStop(); return { ok: true }; }
    if (!alive(v)) return { ok: true };
    const wc = cur(v).wc, q = String(m.text || '').slice(0, 300), mc = !!m.matchCase;
    if (!q) { findStop(true); finding = { wc, q: '', mc, n: 0, of: 0 }; hooks.changed(); return { ok: true }; }
    const again = !!finding && finding.wc === wc && finding.q === q && finding.mc === mc;
    if (!again) finding = { wc, q, mc, n: 0, of: 0 };
    wc.findInPage(q, { forward: m.dir !== 'prev', findNext: !again, matchCase: mc });
    return { ok: true };
  }
  function findStop(quiet) {
    if (!finding) return;
    const wc = finding.wc; finding = null;
    if (wc && !wc.isDestroyed()) wc.stopFindInPage('keepSelection');
    if (!quiet) hooks.changed();
  }
  // Ctrl+D, or the star in the address bar: the page in front bookmarked, or its bookmark taken away
  function bookmark(v) {
    const t = cur(v);
    if (headless || !t || !isWeb(t.url)) return { error: 'Only web pages can be bookmarked.' };
    const on = pages.toggleMark(t.url, t.title, t.icon);
    hooks.say(on ? 'Bookmarked. See them all in drift://bookmarks' : 'Bookmark removed');
    return { ok: true };
  }
  // Ctrl+S: save the web page in front to disk
  function savePage(v) {
    const t = cur(v);
    if (headless || !live(t) || !isWeb(t.url)) return { error: 'Only web pages can be saved.' };
    const host = holderNow(), parent = host && !host.isDestroyed() ? BrowserWindow.fromWebContents(host) : null;
    const stem = (label(t) || 'page').replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').slice(0, 120) || 'page';
    const opts = { title: 'Save page as', defaultPath: path.join(downloadsDir(), stem + '.html'),
      filters: [{ name: 'Webpage, Complete', extensions: ['html', 'htm'] }, { name: 'Webpage, HTML Only', extensions: ['html'] }] };
    (parent ? dialog.showSaveDialog(parent, opts) : dialog.showSaveDialog(opts)).then((r) => {
      if (r.canceled || !r.filePath || !live(t)) return;
      const mode = r.filterIndex === 1 ? 'HTMLOnly' : 'HTMLComplete';
      return t.wc.savePage(r.filePath, mode).then(() => hooks.say(`Saved ${path.basename(r.filePath)}`));
    }).catch(() => hooks.say('That page couldn\'t be saved.'));
    return { ok: true };
  }
  // Clear cookies & storage for the current site's origin only
  function clearCurrentSite(v) {
    const t = cur(v);
    if (headless || !t || !isWeb(t.url)) return { error: 'Open a web page first.' };
    let origin = '', h = '';
    try { const u = new URL(t.url); origin = u.origin; h = u.hostname.replace(/^www\./, ''); } catch { return { error: 'Not a web page.' }; }
    sess().clearStorageData({ origin }).then(() => sess().cookies.flushStore().catch(() => {})).then(() => {
      if (live(t)) t.wc.reload();
      hooks.say(`Cleared site data for ${h || origin}`);
    }).catch(() => hooks.say('Site data couldn\'t be cleared.'));
    return { ok: true };
  }
  // Something done with the browser's own controls or shortcuts, here or (m.do only) by a friend: go, new, tab, close, back, fwd,
  // reload, home, and (from the shortcuts) reopen, hard (reload, past the cache), step (`n` tabs along), nth (the `n`th tab) and zoom.
  // `k` is the monitor to show the browser on if it isn't showing. `v` is the view it was done in (a monitor, or a person in the
  // hub's browser): the tab it acts on is that view's, and a tab it picks or opens comes to the front there alone. (A monitor not
  // showing Surf acts for the Surf monitor.)
  const shows = (v) => v === key || [...viewers.values()].includes(v);
  function setFull(t, yes) {
    const f = !!yes;
    if (!t || t.full === f) return;
    t.full = f;
    fitTab(t, headless);
    hooks.changed();
    if (hooks.onFull) {
      const ks = headless ? (on && local && cur(dflt()) === t ? [hooks.screen(key)] : [])
        : gpu ? shownOn(t) : (cur() === t && on && !parked ? [hooks.screen(key)] : []);
      const pref = live(t) ? lastBy.get(t.wc) : '';
      const targets = headless ? (pref && hooks.me && pref === hooks.me() ? ks : (!pref ? ks : []))
        : (pref && ks.includes(pref) ? [pref] : ks);
      hooks.onFull(f, targets, t.id);
    }
  }
  function unfullTab(t) {
    if (!live(t) || !t.full) return false;
    t.wc.executeJavaScript('(() => { try { const p = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen ? document.webkitExitFullscreen() : null; if (p && p.catch) p.catch(() => {}); } catch {} })()').catch(() => {});
    return true;
  }
  function act(m, k, v) {
    v = usable(v);
    if (given(v)) pin(v);
    const t = cur(v);
    if (live(t) && given(v)) lastBy.set(t.wc, norm(v));
    if (m.do === 'go' || m.do === 'home') {
      const u = m.do === 'home' ? HOME : address(m.text);
      if (!u) return { error: 'That doesn\'t look like a web address.' };
      if (!t || m.newTab) newTab(u, !!m.behind, v); else { t.pending = u; go(t); }
      up(k);
    } else if (m.do === 'new') { newTab(HOME, false, v); up(k); }
    else if (m.do === 'tab') select(+m.id, v);
    else if (m.do === 'close') closeTab(+m.id || (t ? t.id : 0), v);
    else if (m.do === 'close-others') closeMany(+m.id || (t ? t.id : 0), 'others', v);
    else if (m.do === 'close-right') closeMany(+m.id || (t ? t.id : 0), 'right', v);
    else if (m.do === 'dup') { const s = (+m.id ? byId(+m.id) : t); if (s) { newTab(s.url || s.pending || HOME, false, v); up(k); } }
    else if (m.do === 'pin') pinTab(+m.id || (t ? t.id : 0));
    else if (m.do === 'mute') muteTab(+m.id || (t ? t.id : 0));
    else if (m.do === 'move-tab') moveTab(+m.id, +m.to);
    else if (m.do === 'back') nav(-1, v);
    else if (m.do === 'fwd') nav(1, v);
    else if (m.do === 'nav-to') navTo(+m.index, !!m.newTab, v);
    else if (m.do === 'reload') { const x = (+m.id ? byId(+m.id) : t); if (live(x)) x.wc.reload(); }
    else if (m.do === 'stop') { const x = (+m.id ? byId(+m.id) : t); if (live(x)) x.wc.stop(); }
    else if (m.do === 'hard') { const x = (+m.id ? byId(+m.id) : t); if (live(x)) x.wc.reloadIgnoringCache(); }
    else if (m.do === 'reopen') {
      const idx = typeof m.index === 'number' && m.index >= 0 ? closed.length - 1 - m.index : closed.length - 1;
      const item = idx >= 0 && idx < closed.length ? closed.splice(idx, 1)[0] : null;
      if (item && item.u) { newTab(item.u, false, v); up(k); }
    }
    else if (m.do === 'step') { const i = tabs.indexOf(t), n = Math.sign(+m.n || 0); if (n && i >= 0) select(tabs[(i + n + tabs.length) % tabs.length].id, v); }
    else if (m.do === 'nth') { const n = +m.n | 0, x = n === 9 ? tabs[tabs.length - 1] : tabs[n - 1]; if (x) select(x.id, v); }
    else if (m.do === 'zoom') zoom(Math.sign(+m.n || 0), v);
    else if (m.do === 'unfull') unfullTab(t);
    else if (m.do === 'history' || m.do === 'downloads' || m.do === 'bookmarks' || m.do === 'extensions' || m.do === 'settings') return openPage(m.do, k, v);
    else if (m.do === 'ext-open') return openExtPage(String(m.url || ''), k, v);
    else if (m.do === 'bookmark') return bookmark(v);
    else if (m.do === 'bm-bar') { if (headless) return { error: 'Bookmarks bar is in your own Surf only.' }; pages.toggleBmBar(); resized(); return { ok: true }; }
    else if (m.do === 'bm-del') { if (!headless && m.id) pages.removeMarkById(+m.id); return { ok: true }; }
    else if (m.do === 'print') { if (headless || !live(t)) return { error: 'Nothing to print.' }; t.wc.print(); return { ok: true }; }
    else if (m.do === 'save-page') return savePage(v);
    else if (m.do === 'source') { if (headless || !t || !isWeb(t.url)) return { error: 'Only web pages have source to view.' }; newTab('view-source:' + t.url, false, v); up(k); return { ok: true }; }
    else if (m.do === 'devtools') { if (headless || !live(t)) return { error: 'Developer tools are in your own Surf only.' }; if (t.wc.isDevToolsOpened()) t.wc.closeDevTools(); else t.wc.openDevTools({ mode: 'detach' }); return { ok: true }; }
    else if (m.do === 'clear-site') return clearCurrentSite(v);
    else if (m.do === 'find') return find(m, v);
    else if (m.do === 'dl') return dlAct(+m.id || 0, String(m.op || ''));
    return { ok: true };
  }

  // ---- sharing ----
  const PAGE_TITLES = { downloads: 'Downloads', history: 'History', bookmarks: 'Bookmarks', extensions: 'Extensions', settings: 'Settings' };
  const label = (t) => t.title || (isHome(t.url || t.pending) ? 'New tab' : isSource(t.url || t.pending) ? 'Source: ' + site((t.url || t.pending).slice(12)) : PAGE_TITLES[internalName(t.url || t.pending)] || site(t.url || t.pending)) || 'New tab';
  // each tab in the bar: its name, its site's icon, whether it's loading, pinned, muted or playing sound, and whether it's the start page
  const tabView = (x) => {
    const u = x.url || x.pending || '', r = { id: x.id, title: label(x) };
    if (isHome(u)) r.home = true; else if (isInternal(u)) r.page = internalName(u); else if (x.icon) r.icon = x.icon;
    if (x.loading && live(x)) r.loading = true;
    if (live(x) && x.wc.isCurrentlyAudible()) r.audible = true;
    if (x.muted) r.muted = true;
    if (x.pinned) r.pinned = true;
    // the views on it: the monitors showing it (main.js numbers them), or the people on it (main.js keeps those watching: faces)
    r.here = headless ? viewsOn(x) : !gpu ? (cur() === x && on && !parked ? [key] : []) : viewsOn(x).filter(shows);
    return r;
  };
  const hist = (d, v) => { if (!alive(v)) return false; const h = cur(v).wc.navigationHistory; return d < 0 ? canBack(h) : h.canGoForward(); };
  // The browser as view `v` sees it: the same tabs for everyone, with its own tab in front and its own Back and Forward
  const view = (v) => { const t = cur(v) || {}; return { sid: sidOf(t), out: out ? out.name : '', url: out ? '' : t.url || t.pending || '', title: out ? out.title || out.name : t.title || '', tabs: tabs.map(tabView), active: t.id || 0, back: hist(-1, v), fwd: hist(1, v), full: !out && !!t.full }; };
  // What friends are told about the browser: the Surf monitor's view. The picture and sound of its tab reach them as a stream, named by `sid`.
  const shared = () => (on && !parked && (alive() || (out && out.id)) && sidOf(cur()) ? view() : null);
  // The Drift window holding the browser now. Pages drawn offscreen outlive the windows: when main makes its windows again (a monitor
  // turned on or off, the window mode left for full screen) the pages stay, still holding the window they were made in, which is gone,
  // and every move, click and key for them was dropped (holder.isDestroyed()). They follow the window on their screen now instead.
  // (A <webview> goes with its window, and is made again in the new one: bind gives it its new holder.)
  function holderNow() {
    if (!headless && on && gpu && (!holder || holder.isDestroyed())) { const hw = hooks.win(key); if (hw && !hw.isDestroyed()) holder = hw.webContents; }
    return holder;
  }
  // The frame whose picture and sound `hostWc` (the Drift window holding the browser) may capture to send to friends.
  const frame = (hostWc) => (!headless && !out && !parked && alive() && holderNow() === hostWc ? cur().wc.mainFrame : null);
  // The hub's browser: the frame of tab `id` (the default view's without one), for the Surf stream's capture (main.js answers its
  // getDisplayMedia with it: the stream window says which tab it wants first)
  const captureFrame = (id) => { const t = id ? byId(+id) : cur(); return headless && on && live(t) && t.ready ? t.wc.mainFrame : null; };
  // ...or, while the page is open in the PC's own browser, that browser's window (a desktop capture source id)
  const source = (hostWc) => (out && out.id && holderNow() === hostWc ? out.id : null);
  // Plays back what a friend did over their picture of the page, or (local) what this PC did over a picture of it on one of its
  // monitors. Positions are fractions of the page's width and height.
  // `who`: whose input it is (the hub's browser remembers, to name who started a download); `from`: where on this PC it came from
  // (handed back to hooks.chat); `v`: the view it came from (a monitor; in the hub's browser, `who`). It reaches that view's tab only.
  function input(e, local, who, from, v) {
    if (headless && !given(v) && who) v = String(who);
    if (out || !alive(v) || !e || typeof e !== 'object') return;       // friends can't click in the PC's own browser
    const hold = headless ? holder : holderNow();
    if (!headless && (parked || !hold || hold.isDestroyed())) return;
    if (given(v)) pin(v);
    const wc = cur(v).wc, win = BrowserWindow.fromWebContents(wc.drift ? wc : hold);
    const mouse = e.k === 'move' || e.k === 'down' || e.k === 'up' || e.k === 'wheel';
    const took = mouse ? takeHover(wc, who ? String(who) : local ? 'here' : 'friend', !!local, e) : false;
    if (took === null) return;       // someone else has the hover: their pointer still shows, the page doesn't follow it
    if (e.k !== 'move') lastBy.set(wc, norm(v));
    if (who && e.k !== 'move') touchedBy.set(wc, { who: String(who), at: Date.now() });
    if (headless && e.k !== 'move' && e.k !== 'wheel') { touched.set(wc, Date.now()); lastHand = !!local; }
    if (!win) return;
    const [w, h] = wc.drift ? win.getContentSize() : pageDips(v);       // the page's own size, which may be bigger than its monitor (see pageSize)
    const x = Math.round(unit(e.x) * w), y = Math.round(unit(e.y) * h);
    const modifiers = (Array.isArray(e.m) ? e.m : []).filter((m) => MODS.includes(m));
    const send = (ev) => (wc.drift ? route(wc, ev) : wc.sendInputEvent(ev));       // offscreen: to the frame under the point (surf-route.js)
    try {
      if (took && e.k !== 'move') send({ type: 'mouseMove', x, y, modifiers });       // the hover changed hands with a click or a scroll: it comes over first, so the page is under them as it lands
      if (took) cursorOut(wc);
      if (e.k === 'move') send({ type: 'mouseMove', x, y, modifiers: [...modifiers, ...HELD.filter((_n, i) => e.bt & (1 << i))] });       // held buttons make it a drag
      else if (e.k === 'down' || e.k === 'up') {
        if (e.b === 3 || e.b === 4) { if (e.k === 'down') nav(e.b === 3 ? -1 : 1, v); return; }       // the mouse's side buttons
        if (!BUTTONS[e.b]) return;
        if (e.b === 2) menuBy.set(wc, { who: who ? String(who) : '', local: !!local, at: Date.now(), view: norm(v) });       // whose right-click the page's menu will be for
        if (e.k === 'down' && wc.drift && !win.isDestroyed()) win.focusOnWebView();       // offscreen: Blink only paints the text caret while the view is focused
        send({ type: e.k === 'down' ? 'mouseDown' : 'mouseUp', x, y, button: BUTTONS[e.b], clickCount: Math.max(1, Math.min(3, e.n | 0)), modifiers });
      } else if (e.k === 'wheel') {
        const lim = (n) => Math.max(-3000, Math.min(3000, Math.round(+n || 0)));
        send({ type: 'mouseWheel', x, y, deltaX: -lim(e.dx), deltaY: -lim(e.dy), canScroll: true, modifiers });
      } else if (e.k === 'key') {
        const k = String(e.key || ''), ch = [...k].length === 1, code = KEYS[k] || (ch || /^F([1-9]|1[0-2])$/.test(k) ? k : '');
        const cmd = modifiers.includes('control') || modifiers.includes('meta');
        const s = surfKey(k, modifiers);       // the browser's shortcuts, for friends too (they can use the bar's buttons anyway)
        if (s) {
          const ownOnly = ['history', 'downloads', 'bookmarks', 'settings', 'bookmark', 'bm-bar', 'print', 'save-page', 'source', 'devtools', 'clear-site', 'find', 'find-next', 'find-prev'].includes(s.do);
          if (e.d && s.do !== 'url' && s.do !== 'find' && s.do !== 'find-next' && s.do !== 'find-prev' && (local || !ownOnly)) act(s, undefined, v);
          return;
        }       // (Ctrl+L and Ctrl+F are for the bar of the screen they were pressed on: the window sees to those)
        if (k === 'Escape' && menus.has(wc)) { if (e.d) menuClose(wc); return; }       // Esc closes the right-click menu, whoever's it is
        if (!code || k === 'Escape' || (!local && cmd && /^v$/i.test(k))) return;       // Esc is for Drift's controls; a friend pasting would hand over this PC's clipboard
        if (k === 'Enter' && !modifiers.length && hooks.chatOk && hooks.chatOk(who ? String(who) : '')) { enter(wc, !!e.d, who ? String(who) : '', from); return; }
        send({ type: e.d ? 'keyDown' : 'keyUp', keyCode: code, modifiers });       // (in order after the clicks still on their way)
        if (e.d && !cmd && !modifiers.includes('alt') && (ch || k === 'Enter')) send({ type: 'char', keyCode: k === 'Enter' ? '\r' : k, modifiers });       // what the key types
      }
    } catch { /* not something the page can be sent */ }
  }
  // ---- Enter: the page's, or the hub chat's ----
  // Enter opens the hub chat's quick box everywhere in Drift (renderer/chat.js), Surf included, unless the page is taking it, as it
  // would in any browser: a text box, a list or anything inside a frame is selected, or something reached with the keyboard (a
  // link or a button tabbed to). The page is asked as the key comes, in a world of Drift's own (it shares the page's elements but
  // not its scripts, so the page can't answer for itself). A page that doesn't answer in time keeps its Enter.
  // hooks.chatOk(who) says whether `who` ('' this PC) has a chat to write in; hooks.chat(who, from) opens their box.
  const TYPING = `(() => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    if (!a || a === document.body || a === document.documentElement) return false;
    if (/^(IFRAME|FRAME|EMBED|OBJECT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable) return true;
    if (a.tagName === 'INPUT' && !/^(checkbox|radio|range|color|file|button|submit|reset|image)$/i.test(a.type)) return true;
    if (/^(textbox|searchbox|combobox|spinbutton)$/i.test(a.getAttribute('role') || '')) return true;
    return a.matches(':focus-visible');
  })()`;
  const typing = (wc) => Promise.race([
    wc.executeJavaScriptInIsolatedWorld(1071, [{ code: TYPING }]).then((v) => v !== false, () => true),
    new Promise((ok) => setTimeout(() => ok(true), 400)),
  ]);
  // One Enter at a time for each person: where its press went ('wait' while the page is asked, 'page' or 'chat'), so a key held
  // down repeats where it went, and its release follows it (a release that comes while the page is being asked waits for the answer).
  // One that opened the chat is forgotten at once: its release lands in the chat's box, not here. (A release that never comes, the
  // picture having lost the keyboard, is forgotten too: a press long after the last one is a new one.)
  const enters = new Map();       // who ('' this PC) -> { wc, to, up, at }
  function enter(wc, down, who, from) {
    const put = (ev) => (wc.drift ? route(wc, ev) : wc.sendInputEvent(ev));       // (offscreen: to the frame last clicked in, surf-route.js)
    const send = (d) => { if (wc.isDestroyed()) return; try { put({ type: d ? 'keyDown' : 'keyUp', keyCode: 'Enter' }); if (d) put({ type: 'char', keyCode: '\r' }); } catch { /* gone */ } };
    const was = enters.get(who), now = Date.now();
    if (!down) {
      if (!was) return;
      if (was.to === 'wait') { was.up = true; return; }
      enters.delete(who);
      if (was.wc === wc) send(false);
      return;
    }
    if (was && was.wc === wc && now - was.at < 800) { was.at = now; if (was.to === 'page') send(true); return; }       // held down: it repeats in the page (still being asked: dropped)
    const me = { wc, to: 'wait', up: false, at: now };
    enters.set(who, me);
    typing(wc).then((yes) => {
      if (enters.get(who) !== me) return;
      if (yes) { me.to = 'page'; send(true); if (me.up) { enters.delete(who); send(false); } return; }
      enters.delete(who);
      if (hooks.chat) hooks.chat(who, from);
    });
  }
  // ---- the hover: one page, one mouse, several people ----
  // A page has only one mouse. Played back as they came, everyone's moves made the hover jump between them whenever two people
  // moved at once: menus opening and shutting, links lighting up under nobody's pointer, and the pointer the page asked for (a hand
  // over a link) shown to someone whose mouse was somewhere else. So the hover is one person's at a time. A click, a scroll or
  // a drag takes it at once; anyone else's moves take it once its holder has been still for HOVER_HOLD (or has let go of a drag:
  // HOVER_DRAG, in case the release never comes). Everyone's pointer is drawn either way (main.js ptrSet).
  const HOVER_HOLD = 600, HOVER_DRAG = 8000;
  // (one hover for each page: people on different tabs never wait for each other)
  const hovers = new WeakMap();       // page -> { who, here, at, held, cursor, told }
  const hoverOf = (wc) => { let h = wc && hovers.get(wc); if (!h && wc) hovers.set(wc, h = { who: '', here: false, at: 0, held: false, cursor: '', told: '' }); return h || { who: '', here: false, cursor: '' }; };
  // Returns null when the move is someone else's to make, true when the hover has just changed hands, false otherwise.
  function takeHover(wc, by, here, e) {
    const hover = hoverOf(wc), now = Date.now(), theirs = hover.who === by;
    const free = !hover.who || now - hover.at > (hover.held ? HOVER_DRAG : HOVER_HOLD);
    if (e.k === 'move' && !theirs && !free) return null;
    hover.at = now;
    if (e.k === 'down') hover.held = true; else if (e.k === 'up') hover.held = false; else if (e.k === 'move') hover.held = !!((e.bt | 0) & 7);
    if (theirs) return false;
    hover.who = by; hover.here = here;
    return true;
  }

  // ---- the right-click menu ----
  // What a browser's right-click menu has, for what was clicked: a link, a picture, a video, a text box, selected text, or the page
  // itself. surf-menu.js draws it inside the page (so it's in the picture friends see, and their pointers can use it) and says what
  // was picked. A page with a menu of its own (a game, a document editor) keeps it: the event only comes when the page leaves the
  // click alone.
  // It's for whoever right-clicked (`menuBy`, from input(); a click straight on a <webview> is this PC's). Copying for a friend goes
  // to their clipboard, not this PC's (hooks.clip, when there is one; without it they get no Copy), and a friend can't paste this
  // PC's clipboard, as with Ctrl+V.
  const menuBy = new WeakMap();       // page -> { who, local, at, view }: the last right-click played back into it
  const menus = new WeakMap();       // page -> { token, p, by, ids }: the menu open in it
  const shorten = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  function menuOpen(page, p) {
    if (!p || page.isDestroyed()) return;
    const mb = menuBy.get(page), t = tabs.find((x) => x.wc === page);
    const by = mb && Date.now() - mb.at < 1500 ? mb : { who: '', local: true, view: viewFor(t) };
    menuBy.delete(page);
    const friend = !by.local, clipOk = !friend || (!!by.who && !!hooks.clip);
    const items = [], add = (id, label, key, off) => items.push({ id, label, key: key || '', off: !!off });
    const sep = () => { if (items.length && !items[items.length - 1].sep) items.push({ sep: true }); };
    const link = isWeb(p.linkURL) ? p.linkURL : '', src = isWeb(p.srcURL) ? p.srcURL : '', ef = p.editFlags || {};
    const sel = String(p.selectionText || '').trim(), media = p.mediaType === 'video' || p.mediaType === 'audio' ? p.mediaType : '';
    const sugg = p.isEditable && p.misspelledWord && Array.isArray(p.dictionarySuggestions) ? p.dictionarySuggestions.slice(0, 4) : [];
    sugg.forEach((w, i) => items.push({ id: 'sp' + i, label: w, bold: true }));
    if (p.isEditable && p.misspelledWord && !sugg.length) add('', 'No spelling suggestions', '', true);
    if (p.isEditable && p.misspelledWord && !friend && !headless) add('sp-add', 'Add to dictionary');
    sep();
    if (link) { add('link-tab', 'Open link in new tab'); if (!friend) add('link-save', 'Save link as…'); if (clipOk) add('link-copy', 'Copy link address'); sep(); }
    if (p.mediaType === 'image' && src) {
      add('img-tab', 'Open image in new tab'); add('img-save', 'Save image');
      if (!friend) add('img-copy', 'Copy image');
      if (clipOk) add('img-url', 'Copy image address');
      sep();
    } else if (media && src) { add('media-tab', `Open ${media} in new tab`); if (clipOk) add('media-url', `Copy ${media} address`); sep(); }
    if (p.isEditable) {
      add('undo', 'Undo', 'Ctrl+Z', !ef.canUndo); add('redo', 'Redo', 'Ctrl+Y', !ef.canRedo); sep();
      if (clipOk) { add('cut', 'Cut', 'Ctrl+X', !ef.canCut || (friend && !sel)); add('copy', 'Copy', 'Ctrl+C', !ef.canCopy || (friend && !sel)); }
      if (!friend) { add('paste', 'Paste', 'Ctrl+V', !ef.canPaste); add('paste-plain', 'Paste as plain text', 'Ctrl+Shift+V', !ef.canPaste); }
      add('delete', 'Delete', 'Del', !ef.canDelete); sep();
      add('all', 'Select all', 'Ctrl+A', ef.canSelectAll === false);
    } else if (sel) {
      if (clipOk) add('copy', 'Copy', 'Ctrl+C');
      add('search', `Search ${pages ? pages.engine().name : 'Google'} for “${shorten(sel, 32)}”`);
    }
    if (!link && !src && !p.isEditable && !sel) {
      const h = page.navigationHistory, u = page.getURL();
      add('back', 'Back', 'Alt+←', !canBack(h)); add('fwd', 'Forward', 'Alt+→', !h.canGoForward()); add('reload', 'Reload', 'Ctrl+R'); sep();
      if (!friend && !headless && isWeb(u)) {
        add('bookmark', pages.marked(u) ? 'Remove bookmark' : 'Bookmark this page', 'Ctrl+D');
        add('save-page', 'Save page as…', 'Ctrl+S');
        add('print', 'Print…', 'Ctrl+P');
        sep();
      }
      if (clipOk && isWeb(u)) add('page-copy', 'Copy page address');
      add('all', 'Select all', 'Ctrl+A');
      if (!friend && !headless) {
        sep();
        if (isWeb(u)) add('view-source', 'View page source', 'Ctrl+U');
        add('inspect', 'Inspect', 'F12');
      }
    }
    while (items.length && items[items.length - 1].sep) items.pop();
    if (!items.length) return;
    const token = crypto.randomBytes(8).toString('hex');
    menus.set(page, { token, p, by, items, ids: new Set(items.filter((x) => x.id).map((x) => x.id)) });
    const z = page.getZoomFactor() || 1, accent = hooks.accent ? (hooks.accent() || {}).a : '';
    try { page.mainFrame.send('surf-menu', { token, x: Math.round(p.x / z), y: Math.round(p.y / z), items, accent }); } catch { menus.delete(page); }
  }
  function menuClose(page) {
    if (!menus.delete(page) || page.isDestroyed()) return;
    try { page.mainFrame.send('surf-menu', null); } catch { /* going */ }
  }
  function menuPick(page, token, id) {
    const m = menus.get(page);
    if (!m || m.token !== token) return;
    menus.delete(page);
    if (!id || !m.ids.has(id) || page.isDestroyed()) return;       // (closed with nothing picked)
    const { p, by } = m, friend = !by.local;
    const clip = (s) => {
      s = String(s || '').slice(0, 20000);
      if (!s) return;
      if (!friend) clipboard.writeText(s);
      else if (by.who && hooks.clip) hooks.clip(by.who, s);
    };
    if (headless) { touched.set(page, Date.now()); lastHand = !friend; if (by.who) touchedBy.set(page, { who: by.who, at: Date.now() }); }       // (as a click of theirs: a download it starts is theirs)
    const open = (u) => { if (isWeb(u)) newTab(u, true, by.view); };
    // Editing commands go to the page's focused frame, and a page drawn offscreen is never focused by the PC (its window is never
    // shown): it's given the focus first, or Undo, Cut, Paste and the rest do nothing. (Copy takes the selection as the menu saw it.)
    if (/^(undo|redo|cut|paste|paste-plain|delete|all)$/.test(id) && page.drift && !page.isFocused()) page.focus();
    try {
      if (/^sp\d$/.test(id)) { const w = (p.dictionarySuggestions || [])[+id.slice(2)]; if (w) page.replaceMisspelling(String(w)); return; }
      switch (id) {
        case 'sp-add': if (!friend && !headless && p.misspelledWord) page.session.addWordToSpellCheckerDictionary(String(p.misspelledWord)); break;
        case 'link-tab': open(p.linkURL); break;
        case 'link-save': if (!friend && isWeb(p.linkURL)) page.downloadURL(p.linkURL); break;
        case 'link-copy': clip(p.linkURL); break;
        case 'img-tab': case 'media-tab': open(p.srcURL); break;
        case 'img-save': if (isWeb(p.srcURL)) page.downloadURL(p.srcURL); break;
        case 'img-copy': page.copyImageAt(p.x, p.y); break;
        case 'img-url': case 'media-url': clip(p.srcURL); break;
        case 'undo': page.undo(); break;
        case 'redo': page.redo(); break;
        case 'cut': clip(p.selectionText); page.delete(); break;
        case 'copy': clip(p.selectionText); break;
        case 'paste': if (!friend) page.paste(); break;
        case 'paste-plain': if (!friend) page.pasteAndMatchStyle(); break;
        case 'delete': page.delete(); break;
        case 'all': page.selectAll(); break;
        case 'search': newTab(searchFor(String(p.selectionText || '').trim().slice(0, 500)), false, by.view); break;
        case 'back': if (canBack(page.navigationHistory)) page.navigationHistory.goBack(); break;
        case 'fwd': if (page.navigationHistory.canGoForward()) page.navigationHistory.goForward(); break;
        case 'reload': page.reload(); break;
        case 'bookmark': if (!friend && !headless) bookmark(by.view); break;
        case 'save-page': if (!friend && !headless) savePage(by.view); break;
        case 'print': if (!friend && !headless) page.print(); break;
        case 'view-source': if (!friend && !headless && isWeb(page.getURL())) newTab('view-source:' + page.getURL(), false, by.view); break;
        case 'inspect': if (!friend && !headless) { page.openDevTools({ mode: 'detach' }); page.inspectElement(p.x, p.y); } break;
        case 'page-copy': clip(page.getURL()); break;
      }
    } catch { /* the page went while it was open */ }
  }

  // Forgets everything sites have kept in Surf: sign-ins, cookies, site storage, the cache and the tabs' history. The browser closes
  // first, so no open page writes any of it back.
  async function forget() {
    close();
    const s = sess();
    await Promise.all([s.clearStorageData(), s.clearCache(), s.clearAuthCache(), s.clearHostResolverCache()]);
    await s.cookies.flushStore().catch(() => {});
    home.forget();       // and what was browsed (the start page's own layout stays)
    if (pages) { pages.forget(); dlAct(0, 'clear'); }       // ...the history, and the downloads list (the files themselves stay; the bookmarks and settings too)
  }

  // ---- the page in the PC's own browser ----
  // Opens the page in front in this PC's default browser, over the Surf monitor. While that window is open, friends see it in
  // place of Surf's page (and hear the PC's sound), and Surf's own tab keeps quiet. Closing the window brings Surf back.
  async function goOutside(v) {
    if (headless || !on || parked || !alive(v)) return;
    if (out) { hooks.say(`The page is already open in ${out.name}. Close its window to come back to Surf.`); return; }
    if (taking) { await taking; if (out || !on || parked || !alive(v)) return; }       // (a window opened now would join the copy reading the sign-ins)
    const t = cur(v), url = isWeb(t.url) ? t.url : '';
    const me = out = { name: outside.name() || 'your browser', id: '', title: '', stop: () => {} };
    hooks.changed();
    try {
      const o = await outside.open(url, hooks.bounds(key), hooks.profile(), (w) => {
        if (out !== me) return;
        if (!w) { if (!me.id) hooks.say(`${me.name} didn't open a window.`); endOut(); if (me.id) takeSignins(me.name); return; }
        const first = !me.id;
        me.id = w.id; me.title = w.title;
        if (first) {
          if (live(t)) t.wc.setAudioMuted(true);       // one soundtrack: the one in the browser
          hooks.away(true); restream();
          hooks.say(`Opened in ${me.name}. Friends see its window but can't click in it. Close it to come back to Surf, signed in to what you signed in to there.`);
        }
        hooks.changed();
      });
      me.name = o.name; me.stop = o.stop;
      if (out !== me) o.stop();
    } catch { if (out === me) { out = null; hooks.changed(); } hooks.say('No browser was found to open the page in.'); }
  }
  // The browser's window was closed: the sign-ins made there come to Surf. Its cookies are copied into Surf's own (over Surf's, for
  // the same names), and the pages in Surf load again with them. (Sign-ins a site keeps in its page storage instead don't come.)
  let taking = null;
  function takeSignins(name) {
    if (taking) return taking;
    return (taking = (async () => {
      const list = await outside.cookies(hooks.profile());
      const s = sess(), same = { Strict: 'strict', Lax: 'lax', None: 'no_restriction' };
      let n = 0;
      await Promise.all(list.map(async (c) => {
        if (c.partitionKey) return;       // (one kept for a site inside another site's page: Electron can't set those)
        const d = { url: `${c.secure ? 'https' : 'http'}://${c.domain.replace(/^\./, '')}${c.path || '/'}`, name: c.name, value: c.value,
          path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly, sameSite: same[c.sameSite] || 'unspecified' };
        if (c.domain.startsWith('.')) d.domain = c.domain;       // (without one it's the host's alone, as it was)
        if (!c.session && c.expires > 0) d.expirationDate = c.expires;
        try { await s.cookies.set(d); n++; } catch {}
      }));
      if (!n) return;
      await s.cookies.flushStore().catch(() => {});
      for (const t of tabs) if (live(t) && isWeb(t.url)) t.wc.reload();
      hooks.say(`Your sign-ins from ${name} are in Surf now.`);
    })().catch(() => {}).finally(() => { taking = null; }));
  }
  // Surf takes over again: the window was closed, or the browser left the screen (then the window is left as it is)
  function endOut(quiet) {
    if (!out) return;
    const was = out; out = null; was.stop();
    for (const t of tabs) if (live(t)) t.wc.setAudioMuted(tabMuted(t));
    if (was.id) hooks.away(false);
    if (!quiet) { restream(); hooks.changed(); }
  }

  // (parked: the monitor whose window keeps the hidden pages)
  // `v`: the view asking (a monitor; a person in the hub's browser), whose own tab is the one in front
  const info = (v) => (headless ? { open: on && local, has: tabs.length > 0, key: on && local ? hooks.screen(key) : '', parked: '', gen, gpu: on, page: roomSize(cur(v)?.full), ext: '', hub: true,
    audible: on && tabs.some((t) => live(t) && t.wc.isCurrentlyAudible()), ...view(v) } : { open: on && !parked, has: tabs.length > 0, key: on && !parked ? hooks.screen(key) : '', parked: on && parked ? hooks.screen(key) : '', gen, gpu: on && gpu, page: on ? hooks.pageSize(hooks.screen(key), undefined, !!(cur(v) && cur(v).full && !out)) : null, ext: outside.name(), audible: on && tabs.some((t) => live(t) && t.wc.isCurrentlyAudible()), ...view(v), ...ownView(v) });
  // What only the PC's own bar shows (never sent to friends: not in view()): whether the page is bookmarked, its zoom, the
  // downloads, Ctrl+F's matches, bookmarks bar, recently closed tabs and the search engine's name (the address box's hint)
  function ownView(v) {
    const t = cur(v), z = live(t) && !out ? Math.round(t.wc.getZoomFactor() * 100) : 100, bmOn = !!pages.settings().bmBar;
    const loadError = live(t) && !out ? t.loadError : '';
    return { loadError, star: !!t && isWeb(t.url) && pages.marked(t.url), canStar: !!t && isWeb(t.url) && !out, canPage: !!t && isWeb(t.url) && !out && !loadError,
      muted: !!(t && t.muted), zoom: z, dl: dlSummary(), bmBar: bmOn, bookmarks: bmOn ? pages.listMarks(40) : [],
      closed: closed.slice(-6).reverse(),
      exts: extMgr ? extMgr.toolbarList() : [],
      find: finding && finding.wc === (t && t.wc) ? { q: finding.q, n: finding.n, of: finding.of } : null, engine: pages.engine().name };
  }
  // The hub's pages are silent on this PC unless the host is in the hub (muted(tabId) says, for each tab): a capture has their sound either way
  const hubMuted = (t) => !!process.env.DRIFT_MUTE || (!!hooks.muted && !!hooks.muted(t.id));
  const tabMuted = (t) => (headless ? hubMuted(t) || !!(t && t.muted) : !!process.env.DRIFT_MUTE || !!out || !!(t && t.muted));
  function audioChanged() { if (headless) for (const t of tabs) if (live(t)) t.wc.setAudioMuted(tabMuted(t)); }
  // The page's size in its own units (CSS pixels): drawn at pageSize's pixels, at the scale of the Surf monitor
  // The room captures the page alone. Everyone draws the bar above it, except on HTML fullscreen tabs.
  function roomSize(full) { return { w: SIZE.w, h: SIZE.h - (full ? 0 : hooks.barHeight?.() || 0) }; }
  function dips(scale, full) { if (headless) { const px = roomSize(full); return [px.w, px.h]; } const px = hooks.pageSize(key, undefined, !!full); if (px) return [Math.round(px.w / scale), Math.round(px.h / scale)]; const hw = hooks.win(key); return hw ? hw.getContentSize() : [1280, 720]; }
  function pageDips(v) { const d = (!headless && hooks.display(key)) || {}, t = cur(v); return dips(d.scaleFactor || 1, !!(t && t.full && !out)); }
  // Mirroring started or stopped, or a window changed size: an offscreen page takes its new size (painting() fits each tab shown to
  // the monitors showing it; a <webview> is sized by its window, from info().page)
  function resized() {
    if (headless) for (const t of tabs) fitTab(t, true);
    if (headless || !on || !gpu) { hooks.changed(); return; }
    painting(); hooks.changed();
  }
  if (!headless) setTimeout(() => outside.detect().then((b) => { if (b) hooks.changed(); }), 3000);       // the Surf bar's button names it
  // ---- drawing offscreen (see the top) ----
  // A tab's page as a hidden offscreen window, the size of the Surf monitor's Drift window and drawn at its scale and refresh rate.
  // The hub's browser draws at SIZE (1080p) at scale 1 and 30 frames a second, the same for everyone watching, wherever this PC shows it.
  function offscreen(t) {
    const hw = headless ? null : hooks.win(key);
    if ((!headless && (!hw || hw.isDestroyed())) || live(t)) return;
    const shown = headless ? [] : shownOn(t);
    const showKey = shown.includes(key) ? key : (shown[0] || key);
    const d = headless ? { scaleFactor: 1, displayFrequency: 30 } : hooks.display(showKey) || {};
    const scale = headless ? 1 : (d.scaleFactor || 1);
    t.scale = scale;
    const [w, h] = tabDips(t), at = hw ? hw.getBounds() : screen.getPrimaryDisplay().bounds;
    // Over the Surf monitor, and on top, though never shown: a box the page asks for (alert(), confirm(), "leave this site?") is
    // a window of its own over this one. Otherwise it came up behind Drift's window, which stays above everything, while the page
    // waited for it to be answered: nothing could be clicked or typed in the page again. Where the page opens a pop-up goes by
    // where it is, too.
    const win = new BrowserWindow({ show: false, x: at.x, y: at.y, width: w, height: h, useContentSize: true, frame: false, skipTaskbar: true,
      webPreferences: { partition: PART, offscreen: { useSharedTexture: true, deviceScaleFactor: scale },
        nodeIntegration: false, nodeIntegrationInSubFrames: true, contextIsolation: true, sandbox: true, backgroundThrottling: false,
        additionalArguments: ['--drift-offscreen'] } });       // (surf-select.js looks for it)
    if (!headless) win.setAlwaysOnTop(true, 'screen-saver');       // (the hub's pages have no boxes to show: surf-hub-guard.js)
    win.setFullScreenable(false);       // a page going full screen fills its own picture, not a hidden window
    const page = win.webContents;
    page.drift = true;
    watch(page);       // its frames from other sites, for input to reach them (surf-route.js)
    const initFps = tabFps(t, 1);
    t.fps = initFps;
    page.setFrameRate(initFps);
    page.stopPainting();       // stay paused until painting() sees a live viewer for this tab
    page.on('will-navigate', (e, u) => { if (!navOk(page, u)) e.preventDefault(); });
    page.on('paint', (e) => { const tex = e.texture; if (tex) paint(t, page, tex); });
    page.on('cursor-changed', (_e, type) => { if (t.wc === page) cursor(page, type); });
    bind(t, page, hw ? hw.webContents : null);
    // Windows makes a new window as big as a whole monitor a little narrower than asked (1920 wide came out 1872), which put bars
    // beside the page on 16:9 monitors. Sized again once it exists, it takes the size asked for.
    const fit = () => { if (t.wc === page) fitTab(t, true); };
    fit(); page.once('did-finish-load', fit);
    // An offscreen window is never shown, so Blink never sees it as focused and won't paint the text caret (or active selection)
    // unless its view is focused explicitly — and re-focused after cross-origin navigations swap the view.
    const focusView = () => { if (t.wc === page && !win.isDestroyed()) win.focusOnWebView(); };
    focusView(); page.on('did-navigate', focusView); page.on('dom-ready', focusView);
    t.drawn = null;       // (a new page: drawn afresh for whoever shows it)
    painting();
  }
  // The monitors showing tab `t` (this PC's own browser drawn offscreen): the windows drawing it, and the Surf monitor while it's
  // the tab in front there
  function shownOn(t) {
    const ks = new Set();
    if (!headless && on && !parked && cur() === t) ks.add(key);
    for (const [wc, v] of viewers) if (!wc.isDestroyed() && cur(v) === t) ks.add(v);
    return [...ks];
  }
  // Each tab is sized for the monitors showing it (pageSize, stretched toward their shapes as mirroring does); one shown nowhere
  // keeps the size it had. A tab moving between monitors takes its new size without loading again.
  function tabDips(t, ks) {
    if (headless) return dips(1, t.full);
    const shown = ks || shownOn(t), full = !!(t && t.full && !out);
    const showKey = shown.includes(key) ? key : (shown[0] || key);
    const s = (t && t.scale) || (hooks.display(showKey) || {}).scaleFactor || 1;
    const px = shown.length ? hooks.pageSize(showKey, shown, full) : null;
    return px ? [Math.round(px.w / s), Math.round(px.h / s)] : dips(s, full);
  }
  // `any`: a page just made, sized whether or not anyone shows it yet (the hub's always at SIZE)
  function fitTab(t, any, ks) {
    if (!live(t) || !t.wc.drift) return;
    const shown = ks || (!any && !headless ? shownOn(t) : null);
    if (!any && (headless || !shown.length)) return;
    const pw = BrowserWindow.fromWebContents(t.wc);
    if (!pw || pw.isDestroyed()) return;
    const [tw, th] = tabDips(t, shown), [cw, ch] = pw.getContentSize();
    if (cw !== tw || ch !== th) pw.setContentSize(tw, th);
  }
  // Windows currently covered by another app or minimised (main.js coverSet): excluded from offscreen painting and texture sends.
  const covered = new WeakSet();
  function setCovered(wc, yes) {
    if (!wc) return;
    const had = covered.has(wc), onNow = !!yes;
    if (onNow) covered.add(wc); else covered.delete(wc);
    if (had !== onNow) painting();
  }
  // Frame rate for offscreen tab `t`: matches the fastest monitor actually viewing *this* tab (capped at 120 fps so
  // 144-240Hz monitors don't flood shared-texture IPC/GPU transfers). Tabs playing video cap at 60 fps (matching video
  // cadence and preventing strain oscillation back and forth to high refresh rates); when multiple tabs paint at once
  // or under GPU strain, all tabs cap at 60 fps and non-video tabs step down to 30 fps.
  function tabFps(t, activeCount, ks) {
    if (headless) return 30;
    const shown = ks || shownOn(t);
    let hz = 0;
    for (const k of shown) { const fd = hooks.display(k); hz = Math.max(hz, Math.round((fd && fd.displayFrequency) || 60)); }
    if (!hz) { const fd = hooks.display(key); hz = Math.round((fd && fd.displayFrequency) || 60); }
    let fps = Math.max(30, Math.min(120, hz || 60));
    const playingVid = !!(t.vidAt && Date.now() - t.vidAt < 5000);
    const strain = hooks.strain ? hooks.strain() : 0;
    if (playingVid || activeCount > 1 || strain > 0) fps = Math.min(fps, 60);
    if (activeCount > 1 && strain > 0 && !playingVid) fps = Math.min(fps, 30);
    return fps;
  }
  // Only the tabs someone is looking at draw (each once, however many windows show it). This PC's own browser always draws the
  // Surf monitor's tab (friends' capture, the content palette) unless that window is covered and not sharing. The hub's browser
  // draws only while a window of this PC shows it: its captures pull frames by themselves, spike S1 found, and a tab nobody watches
  // and no window shows draws nothing.
  // A tab is given a fresh frame (repaint) only when it starts drawing or a window starts showing it: another monitor changing
  // tab leaves the others' pages alone. (t.drawn: the windows it was last drawn for; null while it isn't drawing.)
  function painting() {
    if (!gpu) {
      // Even in <webview> mode, throttle hidden/covered background tabs that aren't playing audio
      if (on && !headless) {
        const shown = new Set();
        const hw = !parked ? hooks.win(key) : null;
        const hostCovered = !!(hw && !hw.isDestroyed() && hw.webContents && !hw.webContents.isDestroyed() && covered.has(hw.webContents));
        if (!parked && (!hostCovered || (hooks.sharing && hooks.sharing()))) shown.add(cur());
        for (const t of tabs) if (live(t)) {
          const throt = !shown.has(t) && !t.wc.isCurrentlyAudible();
          if (t.throttled !== throt) { t.throttled = throt; try { t.wc.setBackgroundThrottling(throt); } catch {} }
        }
      }
      return;
    }
    const want = new Set();
    const hw = !headless && !parked ? hooks.win(key) : null;
    const hostCovered = !!(hw && !hw.isDestroyed() && hw.webContents && !hw.webContents.isDestroyed() && covered.has(hw.webContents));
    if (!headless && !parked && (!hostCovered || (hooks.sharing && hooks.sharing()))) want.add(cur());
    for (const [wc, v] of viewers) if (!wc.isDestroyed() && !covered.has(wc)) want.add(cur(v));
    let activeCount = 0;
    for (const t of tabs) if (live(t) && t.wc.drift && want.has(t)) activeCount++;
    for (const t of tabs) if (live(t) && t.wc.drift) {
      if (!want.has(t)) {
        if (t.drawn || t.wc.isPainting()) t.wc.stopPainting();
        t.drawn = null; t.to = [];
        if (t.next) { t.next.release(); t.next = null; }
        // Throttle hidden/covered/parked offscreen tabs unless playing audio or watched in the hub's Surf stream
        const throt = !t.wc.isCurrentlyAudible() && !(headless && t.sid);
        if (t.throttled !== throt) { t.throttled = throt; try { t.wc.setBackgroundThrottling(throt); } catch {} }
        continue;
      }
      if (t.throttled) { t.throttled = false; try { t.wc.setBackgroundThrottling(false); } catch {} }
      const ks = headless ? null : shownOn(t);
      fitTab(t, false, ks);
      const fps = tabFps(t, activeCount, ks);
      if (t.fps !== fps) { t.fps = fps; t.wc.setFrameRate(fps); }
      const to = drawing(t);
      t.to = to;
      const now = new Set(to.map((wc) => wc.id)), gained = !t.drawn || [...now].some((id) => !t.drawn.has(id));
      t.drawn = now;
      if (gained) repaint(t.wc);
    }
  }
  // A new frame now, even of a page that is standing still. (invalidate() isn't enough: on a still page its paint comes without a
  // texture. Stopping and starting painting again gives a whole new frame.)
  function repaint(page) { page.stopPainting(); page.startPainting(); }
  // The non-covered windows drawing tab `t`
  const drawing = (t) => { const list = []; for (const [wc, v] of viewers) if (!wc.isDestroyed() && !covered.has(wc) && cur(v) === t) list.push(wc); return list; };
  // Each frame goes to every window drawing its tab, one at a time: a frame that comes while the last is still on its way waits,
  // and is replaced by any newer one. (Each tab keeps its own: t.out, t.next.)
  function paint(t, page, tex) {
    if (t.wc !== page || tex.textureInfo.widgetType !== 'frame') { tex.release(); return; }
    if (t.out) { if (t.next) t.next.release(); t.next = tex; return; }
    hand(t, tex);
  }
  function hand(t, tex) {
    const to = live(t) && t.to ? t.to.filter((v) => !v.isDestroyed()) : [];
    if (!to.length) { tex.release(); return; }
    let imp;
    try { imp = sharedTexture.importSharedTexture({ textureInfo: tex.textureInfo, allReferencesReleased: () => tex.release() }); } catch { tex.release(); return; }
    const mine = t.out = Promise.all(to.map((v) => sharedTexture.sendSharedTexture({ frame: v.mainFrame, importedSharedTexture: imp }, { channel: 'surf' }).catch(() => {})))
      .then(() => {
        imp.release();
        if (t.out !== mine) return;
        t.out = null;
        const n = t.next; t.next = null;
        if (n) hand(t, n);
      });
  }
  // A Drift window starts (or stops) drawing a page: the page of its monitor's view `v` (in the hub's browser, always the host's).
  // A monitor that starts showing Surf starts on the Surf monitor's tab. It gets a frame straight away.
  function viewer(wc, yes, v) {
    if (!yes) { covered.delete(wc); if (viewers.delete(wc)) { painting(); hooks.changed(); } return; }
    v = headless ? dflt() : String(!given(v) || v === '' ? key : v);
    if (!viewers.has(wc)) wc.once('destroyed', () => viewer(wc, false));
    pin(v);
    viewers.set(wc, v);
    painting(); hooks.changed();
    const t = cur(v), h = live(t) ? hoverOf(t.wc) : null;
    if (h && h.cursor && !wc.isDestroyed()) wc.send('cmd', { type: 'web-cursor', c: hereCursor(h) });
  }
  // The pointer the page wants (a hand over a link, a bar over text…), as CSS names it. It's for whoever has the page's hover: this
  // PC's windows on that tab show it while the hover is this PC's (or nobody's yet), the plain arrow otherwise; a member with it is
  // told (hooks.cursor), and one who had it before gets the plain arrow back.
  const CURSORS = { pointer: 'default', hand: 'pointer', nodrop: 'no-drop', 'm-panning': 'all-scroll', custom: 'default' };
  const hereCursor = (h) => (!h.who || h.here ? h.cursor || 'default' : 'default');
  function cursor(wc, type) {
    const h = hoverOf(wc), c = CURSORS[type] || (/^[a-z-]+$/.test(type) && !/panning/.test(type) ? type : 'default');
    if (c === h.cursor) return;
    h.cursor = c;
    cursorOut(wc);
  }
  function cursorOut(wc) {
    const h = hoverOf(wc), t = tabs.find((x) => x.wc === wc);
    if (t) for (const v of drawing(t)) v.send('cmd', { type: 'web-cursor', c: hereCursor(h) });
    if (!hooks.cursor) return;
    const who = h.who && !h.here ? h.who : '';
    if (h.told && h.told !== who) hooks.cursor(h.told, 'default');
    if (who) hooks.cursor(who, h.cursor || 'default');
    h.told = who;
  }
  // Someone left a page for another tab: its hover is free, and their pointer is the plain arrow until the new page says otherwise
  function leftPage(t, v) {
    if (!live(t)) return;
    const h = hoverOf(t.wc);
    if (h.who && h.who === v) { h.who = ''; h.held = false; }
    if (h.told && h.told === v) { h.told = ''; if (hooks.cursor) hooks.cursor(v, 'default'); }
  }
  // The views, and each tab's stream (the hub's Surf stream: who is on which tab, and the name of each tab's picture)
  const sids = () => Object.fromEntries(tabs.map((t) => [t.id, t.sid || '']));

  // Omnibox suggestions: matching other open tabs ("Switch to tab"), Surf internal pages (drift://…), and bookmarks + history
  function suggest(text, v) {
    if (!pages) return [];
    const q = String(text || '').trim().toLowerCase();
    if (!q) return [];
    const active = cur(usable(v)), seen = new Set(), out = [];
    for (const x of tabs) {
      if (x === active || out.length >= 2) continue;
      const u = x.url || x.pending || '', t = label(x);
      if (!isWeb(u)) continue;
      if (t.toLowerCase().includes(q) || u.toLowerCase().includes(q)) {
        seen.add(u);
        out.push({ u, t, tab: x.id, mark: pages.marked(u) });
      }
    }
    if (q.startsWith('drift:') || pages.PAGES.some((p) => p.startsWith(q))) {
      for (const p of pages.PAGES) {
        const u = `drift://${p}/`;
        if ((u.includes(q) || p.startsWith(q)) && !seen.has(u) && out.length < 7) {
          seen.add(u);
          out.push({ u, t: PAGE_TITLES[p] || p, page: p });
        }
      }
    }
    for (const r of pages.suggest(text)) {
      if (seen.has(r.u) || out.length >= 7) continue;
      seen.add(r.u);
      out.push(r);
    }
    return out;
  }
  const bmBarOn = () => !!(pages && pages.settings().bmBar);

  return { home, suggest, searchFor, host, attached, act, pick, show, hide, close, shared, mediaDo, setMediaBackdrop,
    nav: (d, v) => nav(d, usable(v)), navHistory, bmBarOn,
    frame, source, input, info, blockChanged, forget, outside: goOutside, saved, restore, viewer, gpuChanged, resized, gainChanged, setCovered, refreshRate: painting,
    pin, unview, gather, shows, rekey, sids, tabOf: (v) => { const t = cur(v); return t ? t.id : 0; },
    menuNow: (v) => { const m = alive(v) && menus.get(cur(v).wc); return m ? m.items : null; } /* the right-click menu open in a view's tab (tests) */,
    start, captureFrame, audioChanged, openKey: () => (headless ? (on && local ? hooks.screen(key) : '') : (on && !parked ? hooks.screen(key) : '')), isGpu: () => !!(on && (headless || gpu)), isOpen: () => !!(headless ? (on && local) : (on && !parked)), hasTabs: () => tabs.length > 0, pageWc: (v) => (on && !out && alive(v) ? cur(v).wc : null) /* a view's tab: main.js contentTick pictures it */, hover: (v) => (alive(v) ? hoverOf(cur(v).wc).who : ''), running: () => on, stop: () => { close(); if (home && home.close) home.close(); if (lan) lan.close(); } };
};
