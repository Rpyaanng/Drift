// Drift — compatibility shim injected into user-loaded extensions in Surf (see surf-extensions.js).
// Electron implements a subset of chrome.* APIs (runtime, storage, webRequest, basic tabs, scripting).
// Many Chrome Web Store extensions touch action/browserAction, contextMenus, windows, webNavigation,
// commands, notifications, sidePanel, or tabs.insertCSS at startup and throw if those objects are missing.
// This shim fills in safe no-ops and lightweight polyfills (e.g. webNavigation from webRequest,
// tabs.insertCSS/removeCSS via adoptedStyleSheets) without touching APIs Electron already implements.
(() => {
  if (typeof globalThis === 'undefined' || globalThis.__driftExtShim) return;
  globalThis.__driftExtShim = true;
  const real = globalThis.chrome;
  if (!real) return;

  const event = () => {
    const fns = new Set();
    return {
      addListener: (f) => { if (typeof f === 'function') fns.add(f); },
      removeListener: (f) => fns.delete(f),
      hasListener: (f) => fns.has(f),
      hasListeners: () => fns.size > 0,
      fire: (...a) => { for (const f of fns) try { f(...a); } catch (e) { console.error('[drift-ext-shim]', e); } },
    };
  };
  const noop = (...a) => {
    const cb = a.find((x) => typeof x === 'function');
    if (cb) try { cb(); } catch { /* ignore */ }
    return Promise.resolve();
  };
  const stub = (base = {}) => new Proxy(base, {
    get: (t, k) => (k in t ? t[k] : typeof k !== 'string' ? undefined : /^on[A-Z]/.test(k) ? (t[k] = event()) : noop),
  });
  const setting = () => ({
    get: (_d, cb) => { const r = { value: true, levelOfControl: 'not_controllable' }; if (cb) cb(r); return Promise.resolve(r); },
    set: noop, clear: noop, onChange: event(),
  });

  // ---- webNavigation (synthesised from webRequest when available) ----
  const frames = new Map();
  const nav = stub({
    getFrame: (d, cb) => {
      const f = (d && frames.get(d.tabId)?.get(d.frameId)) || null;
      if (cb) cb(f);
      return Promise.resolve(f);
    },
    getAllFrames: (d, cb) => {
      const m = d && frames.get(d.tabId), a = m ? [...m.values()] : [];
      if (cb) cb(a);
      return Promise.resolve(a);
    },
  });
  try {
    if (real.webRequest && real.webRequest.onBeforeRequest && real.webRequest.onResponseStarted) {
      const FRAMES = { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame'] };
      real.webRequest.onBeforeRequest.addListener((d) => {
        if (d.tabId < 0) return;
        nav.onBeforeNavigate.fire({ tabId: d.tabId, frameId: d.frameId, parentFrameId: d.parentFrameId, url: d.url, timeStamp: d.timeStamp || Date.now() });
      }, FRAMES);
      real.webRequest.onResponseStarted.addListener((d) => {
        if (d.tabId < 0) return;
        let m = frames.get(d.tabId);
        if (!m || d.type === 'main_frame') frames.set(d.tabId, (m = new Map()));
        m.set(d.frameId, { frameId: d.frameId, parentFrameId: d.parentFrameId, url: d.url, errorOccurred: false });
        const c = { tabId: d.tabId, frameId: d.frameId, parentFrameId: d.parentFrameId, url: d.url, timeStamp: d.timeStamp || Date.now(), transitionType: 'link', transitionQualifiers: [] };
        nav.onCommitted.fire(c);
        setTimeout(() => { nav.onDOMContentLoaded.fire(c); nav.onCompleted.fire(c); }, 0);
      }, FRAMES);
      if (real.tabs && real.tabs.onRemoved) real.tabs.onRemoved.addListener((id) => frames.delete(id));
    }
  } catch { /* webRequest permission not declared */ }

  // ---- tabs.insertCSS / removeCSS fallback ----
  const hashCss = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return `${s.length}:${h >>> 0}`; };
  const sheetFn = (css, key, on) => {
    const m = self.__driftExtSheets || (self.__driftExtSheets = new Map()), had = m.get(key);
    if (on && !had) { const s = new CSSStyleSheet(); s.replaceSync(css); m.set(key, s); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; }
    else if (!on && had) { m.delete(key); document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== had); }
  };
  const SHEET_SRC = sheetFn.toString();
  const makeCss = (on) => (tabId, d, cb) => {
    if (typeof tabId === 'object' && tabId !== null) { cb = d; d = tabId; tabId = undefined; }
    const text = String((d && d.code) || ''), key = hashCss(text);
    const code = `(${SHEET_SRC})(${JSON.stringify(text)}, ${JSON.stringify(key)}, ${on})`;
    if (real.tabs && typeof real.tabs.executeScript === 'function') {
      const o = { code, runAt: 'document_start', matchAboutBlank: !!(d && d.matchAboutBlank) };
      if (d && d.allFrames) o.allFrames = true; else if (d && typeof d.frameId === 'number') o.frameId = d.frameId;
      return real.tabs.executeScript(tabId, o, () => { void (real.runtime && real.runtime.lastError); if (cb) cb(); });
    }
    if (cb) cb();
    return Promise.resolve();
  };
  const tabsMore = { insertCSS: makeCss(true), removeCSS: makeCss(false) };

  const missing = {
    action: stub(),
    browserAction: stub(),
    pageAction: stub(),
    contextMenus: stub(),
    commands: stub({ getAll: (cb) => { if (cb) cb([]); return Promise.resolve([]); } }),
    notifications: stub(),
    sidePanel: stub(),
    offscreen: stub({ hasDocument: (cb) => { if (cb) cb(false); return Promise.resolve(false); } }),
    webNavigation: nav,
    windows: stub({
      get: (_i, o, cb) => { const f = typeof o === 'function' ? o : cb; if (f) f(null); return Promise.resolve(null); },
      getCurrent: (o, cb) => { const f = typeof o === 'function' ? o : cb; if (f) f(null); return Promise.resolve(null); },
      getLastFocused: (o, cb) => { const f = typeof o === 'function' ? o : cb; if (f) f(null); return Promise.resolve(null); },
      getAll: (o, cb) => { const f = typeof o === 'function' ? o : cb; if (f) f([]); return Promise.resolve([]); },
      create: (_o, cb) => { if (cb) cb(null); return Promise.resolve(null); },
      update: (_i, _o, cb) => { if (cb) cb(null); return Promise.resolve(null); },
      WINDOW_ID_CURRENT: -2,
      WINDOW_ID_NONE: -1,
    }),
    privacy: {
      network: { networkPredictionEnabled: setting(), webRTCIPHandlingPolicy: setting() },
      websites: { hyperlinkAuditingEnabled: setting() },
    },
    fontSettings: stub({ getFontList: (cb) => { if (cb) cb([]); return Promise.resolve([]); } }),
    permissions: stub({
      contains: (_p, cb) => { if (cb) cb(true); return Promise.resolve(true); },
      request: (_p, cb) => { if (cb) cb(true); return Promise.resolve(true); },
      getAll: (cb) => { const r = { permissions: [], origins: [] }; if (cb) cb(r); return Promise.resolve(r); },
    }),
  };

  const filled = new Map();
  globalThis.driftChrome = new Proxy({}, {
    get: (_t, k) => {
      const v = real[k];
      if (v === undefined) return missing[k];
      if (typeof v !== 'object' || v === null || k === 'runtime' || k === 'storage' || k === 'webRequest') return v;
      if (!filled.has(k)) {
        const more = k === 'tabs' ? tabsMore : {};
        filled.set(k, new Proxy(v, {
          get: (t, m) => (more[m] || (t[m] !== undefined ? t[m] : typeof m !== 'string' ? undefined : /^on[A-Z]/.test(m) ? event() : noop)),
        }));
      }
      return filled.get(k);
    },
  });

  // Also patch globalThis.chrome properties when configurable (e.g. inside MV3 service workers or extension pages)
  for (const [k, v] of Object.entries(missing)) {
    try {
      if (real[k] === undefined) Object.defineProperty(real, k, { value: v, configurable: true, enumerable: true });
    } catch { /* Electron's chrome getter may regenerate on read; driftChrome handles that */ }
  }
  if (typeof globalThis.browser === 'undefined') {
    try { globalThis.browser = globalThis.driftChrome; } catch { /* ignore */ }
  }
})();
