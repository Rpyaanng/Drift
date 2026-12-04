// Drift — the Sec-CH-UA headers every Chrome sends, added to Surf's requests.
// Electron never sends them (it has no client hints at all), while the page's own navigator.userAgentData still answers.
// Sites' bot checks see the mismatch and ask for captcha after captcha, so the headers are added here, saying exactly what
// navigator.userAgentData says. The detailed ones (full version, platform version, architecture…) go only to a site that
// asked for them with Accept-CH, as Chrome does.
// This is an extension, not session.webRequest in web.js, because Electron gives a session's requests either to
// session.webRequest or to its extensions, never both: one listener there and the advert blocker (uBlock Origin, also an
// extension) would see nothing.

// What the browser says it is: navigator.userAgentData's high-entropy values, handed over by web.js (setIdent) as soon as it
// knows them. Until then, the basic headers say what web.js guessed, and the detailed ones aren't sent.
let ident = null, baseHeaders = null, highHeaders = null;

const sfStr = (s) => `"${String(s == null ? '' : s).replace(/[\\"]/g, '\\$&')}"`;       // a structured-header string, as Chrome writes it
const sfList = (bs) => (Array.isArray(bs) ? bs : []).map((b) => `${sfStr(b.brand)};v=${sfStr(b.version)}`).join(', ');
const sfBool = (b) => (b ? '?1' : '?0');
// the detailed hints a site can ask for with Accept-CH: header → [navigator.userAgentData field, how it is written]
const HIGH = {
  'sec-ch-ua-full-version-list': ['fullVersionList', sfList],
  'sec-ch-ua-full-version': ['uaFullVersion', sfStr],
  'sec-ch-ua-platform-version': ['platformVersion', sfStr],
  'sec-ch-ua-arch': ['architecture', sfStr],
  'sec-ch-ua-bitness': ['bitness', sfStr],
  'sec-ch-ua-wow64': ['wow64', sfBool],
  'sec-ch-ua-model': ['model', sfStr],
  'sec-ch-ua-form-factors': ['formFactors', (f) => [].concat(f).map(sfStr).join(', ')],
};
// Precompute header strings once when ident arrives so onBeforeSendHeaders does zero string building per request.
self.setIdent = (v) => {
  if (!v || !Array.isArray(v.brands)) return;
  ident = v;
  baseHeaders = [
    ['sec-ch-ua', sfList(v.brands)],
    ['sec-ch-ua-mobile', sfBool(v.mobile)],
    ['sec-ch-ua-platform', sfStr(v.platform)],
  ];
  highHeaders = null;
  if (v.known) {
    const m = Object.create(null);
    for (const [k, [field, write]] of Object.entries(HIGH)) if (v[field] !== undefined) m[k] = write(v[field]);
    highHeaders = m;
  }
};
const asked = new Map();       // origin → array of detailed header names it asked for with Accept-CH

const URLS = ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'];       // (Chrome sends them only to secure origins)
const originOf = (u) => {
  const i = u.indexOf('://');
  if (i < 0) return '';
  const j = u.indexOf('/', i + 3);
  return (j < 0 ? u : u.slice(0, j)).toLowerCase();
};

chrome.webRequest.onBeforeSendHeaders.addListener((d) => {
  if (!baseHeaders) return;
  const h = d.requestHeaders;
  let hasUa = false, hasMob = false, hasPlat = false;
  const want = highHeaders && asked.size ? asked.get(originOf(d.url)) : null;
  let has = null;
  if (want) {
    has = new Set();
    for (let i = 0; i < h.length; i++) has.add(h[i].name.toLowerCase());
  } else {
    for (let i = 0; i < h.length; i++) {
      const n = h[i].name;
      if (n.length >= 9 && (n[0] === 's' || n[0] === 'S')) {
        const l = n.toLowerCase();
        if (l === 'sec-ch-ua') hasUa = true;
        else if (l === 'sec-ch-ua-mobile') hasMob = true;
        else if (l === 'sec-ch-ua-platform') hasPlat = true;
      }
    }
  }
  let changed = false;
  if (want) {
    for (let i = 0; i < baseHeaders.length; i++) { const [name, value] = baseHeaders[i]; if (!has.has(name)) { h.push({ name, value }); changed = true; } }
    for (let i = 0; i < want.length; i++) { const name = want[i], value = highHeaders[name]; if (value !== undefined && !has.has(name)) { h.push({ name, value }); changed = true; } }
  } else {
    if (!hasUa) { h.push({ name: baseHeaders[0][0], value: baseHeaders[0][1] }); changed = true; }
    if (!hasMob) { h.push({ name: baseHeaders[1][0], value: baseHeaders[1][1] }); changed = true; }
    if (!hasPlat) { h.push({ name: baseHeaders[2][0], value: baseHeaders[2][1] }); changed = true; }
  }
  if (changed) return { requestHeaders: h };
}, { urls: URLS }, ['blocking', 'requestHeaders', 'extraHeaders']);

chrome.webRequest.onResponseStarted.addListener((d) => {
  if (d.type !== 'main_frame') return;       // as in Chrome: a page itself asks, for its own origin
  const v = (d.responseHeaders || []).find((x) => x.name.toLowerCase() === 'accept-ch');
  if (!v) return;
  const o = originOf(d.url);
  if (!o) return;
  const want = [...new Set(String(v.value || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => HIGH[s]))];
  asked.delete(o);
  if (want.length) { asked.set(o, want); if (asked.size > 500) asked.delete(asked.keys().next().value); }
}, { urls: URLS, types: ['main_frame'] }, ['responseHeaders', 'extraHeaders']);
