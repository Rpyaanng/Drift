// Drift — Browser extension manager for Surf (host browser `persist:web` only; never loaded into the hub's shared browser).
// Supports a hybrid model:
//   - Curated picks ("Recommended for Surf"): one-click install from the Chrome Web Store for high-value media/browsing extensions.
//   - Bring-your-own extensions: install from a Chrome Web Store URL / 32-char ID, a .crx / .zip archive, or an unpacked folder.
//
// Extensions are extracted into `userData/surf-extensions/<id>/` with their manifest `key` preserved (so Electron gives them the
// exact Chrome extension ID and keeps their storage across updates), and a lightweight compatibility shim (`surf-ext-shim.js`) is
// injected into their background page or service worker so missing Electron chrome.* APIs don't crash them on startup.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { promisify } = require('util');
const { net, nativeImage } = require('electron');

const inflateRawAsync = promisify(zlib.inflateRaw);
const SHIM_FILE = path.join(__dirname, 'surf-ext-shim.js');
const SHIM_REV = 1;

// Curated extensions tested / recommended for Surf's media & browsing focus.
const CURATED = [
  {
    id: 'mnjggcdmjocbbbhaepdhchncahnbgone',
    name: 'SponsorBlock for YouTube',
    desc: 'Automatically skip sponsors, intros, outros, and reminders in YouTube videos.',
    tag: 'YouTube',
  },
  {
    id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
    name: 'Dark Reader',
    desc: 'Dark mode for every website with adjustable brightness, contrast, and per-site toggles.',
    tag: 'Appearance',
  },
  {
    id: 'gebbhagfogifgggkldgodflihgfeippi',
    name: 'Return YouTube Dislike',
    desc: 'Restores the dislike count on YouTube videos.',
    tag: 'YouTube',
  },
  {
    id: 'ammjkodgmmoknidbanneddgankgfejfh',
    name: '7TV',
    desc: 'Custom emotes, nametags, and chat enhancements for Twitch and Kick.',
    tag: 'Twitch',
  },
  {
    id: 'jinjaccalgkegednnccohejagnlnfdag',
    name: 'Violentmonkey',
    desc: 'Open-source userscript manager to run custom scripts on websites.',
    tag: 'Scripts',
  },
];

// Chrome extension IDs are 32 lowercase characters in [a-p] (base16 shifted to 'a'..'p').
const EXT_ID_RE = /^[a-p]{32}$/;

function parseStoreInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (EXT_ID_RE.test(s.toLowerCase())) return s.toLowerCase();
  // Match Chrome Web Store URLs:
  //   https://chromewebstore.google.com/detail/<slug>/<id>
  //   https://chrome.google.com/webstore/detail/<slug>/<id>
  const m = s.match(/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)\/detail\/(?:[^/?#]+\/)?([a-p]{32})(?:[/?#]|$)/i);
  if (m) return m[1].toLowerCase();
  // Fallback: any 32-char a-p token in a path segment
  const seg = s.match(/(?:^|\/)([a-p]{32})(?:[/?#]|$)/i);
  return seg ? seg[1].toLowerCase() : '';
}

// Derive a Chrome extension ID from a DER-encoded SubjectPublicKeyInfo buffer (first 16 bytes of SHA-256, nibbles mapped to 'a'..'p').
function idFromPublicKey(derBuf) {
  const hash = crypto.createHash('sha256').update(derBuf).digest();
  let out = '';
  for (let i = 0; i < 16; i++) {
    out += String.fromCharCode(97 + ((hash[i] >> 4) & 0x0f));
    out += String.fromCharCode(97 + (hash[i] & 0x0f));
  }
  return out;
}

// Parse a CRX2 or CRX3 buffer, returning { zip: Buffer, keyBase64: string, id: string }.
// CRX3 format: 'Cr24' (4B) | version=3 (u32le) | header_len (u32le) | CrxFileHeader protobuf (header_len B) | ZIP payload
// Inside CrxFileHeader: field 2 (sha256_with_rsa, wire type 2) -> AsymmetricKeyProof: field 1 = public_key (DER SPKI).
function parseCrx(buf) {
  if (buf.length < 16 || buf.toString('ascii', 0, 4) !== 'Cr24') {
    // Plain ZIP?
    if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return { zip: buf, keyBase64: '', id: '' };
    throw new Error('Not a valid CRX or ZIP extension file.');
  }
  const version = buf.readUInt32LE(4);
  if (version === 2) {
    const pubLen = buf.readUInt32LE(8), sigLen = buf.readUInt32LE(12);
    const pubKey = buf.subarray(16, 16 + pubLen);
    const zipStart = 16 + pubLen + sigLen;
    if (zipStart >= buf.length) throw new Error('Damaged CRX2 file.');
    return { zip: buf.subarray(zipStart), keyBase64: pubKey.toString('base64'), id: idFromPublicKey(pubKey) };
  }
  if (version === 3) {
    const headerLen = buf.readUInt32LE(8);
    const zipStart = 12 + headerLen;
    if (zipStart >= buf.length) throw new Error('Damaged CRX3 file.');
    const header = buf.subarray(12, zipStart);
    const pubKey = extractCrx3PublicKey(header);
    return {
      zip: buf.subarray(zipStart),
      keyBase64: pubKey ? pubKey.toString('base64') : '',
      id: pubKey ? idFromPublicKey(pubKey) : '',
    };
  }
  throw new Error(`Unsupported CRX version ${version}.`);
}

// Minimal protobuf reader to extract the RSA public key (field 2 -> sub-field 1) from CrxFileHeader.
function readVarint(buf, pos) {
  let val = 0, shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++];
    val += (b & 0x7f) * (2 ** shift);
    if ((b & 0x80) === 0) return [val, pos];
    shift += 7;
    if (shift > 49) throw new Error('Malformed protobuf varint');
  }
  throw new Error('Truncated protobuf varint');
}

function extractCrx3PublicKey(header) {
  try {
    let pos = 0;
    while (pos < header.length) {
      const [tag, p1] = readVarint(header, pos);
      pos = p1;
      const field = tag >> 3, wire = tag & 7;
      if (wire === 0) { [, pos] = readVarint(header, pos); }
      else if (wire === 1) { pos += 8; }
      else if (wire === 5) { pos += 4; }
      else if (wire === 2) {
        const [len, p2] = readVarint(header, pos);
        const end = p2 + len;
        if (field === 2 && end <= header.length) {
          // AsymmetricKeyProof: look for field 1 (public_key)
          let sp = p2;
          while (sp < end) {
            const [stag, sp1] = readVarint(header, sp);
            sp = sp1;
            const sfield = stag >> 3, swire = stag & 7;
            if (swire === 2) {
              const [slen, sp2] = readVarint(header, sp);
              if (sfield === 1 && sp2 + slen <= end) return header.subarray(sp2, sp2 + slen);
              sp = sp2 + slen;
            } else if (swire === 0) { [, sp] = readVarint(header, sp); }
            else if (swire === 1) { sp += 8; }
            else if (swire === 5) { sp += 4; }
            else break;
          }
        }
        pos = end;
      } else break;
    }
  } catch { /* fall back to manifest key or generated key */ }
  return null;
}

// Unzip a buffer into { relativePath: Buffer } (stored or deflated, safe against zip-slip).
async function unzip(buf) {
  let end = buf.length - 22;
  const minEnd = Math.max(0, buf.length - 65557);
  while (end >= minEnd && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < minEnd || buf.readUInt32LE(end) !== 0x06054b50) throw new Error('Not a valid ZIP archive.');
  const count = buf.readUInt16LE(end + 10);
  const out = {}, entries = [];
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged ZIP archive.');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const noteLen = buf.readUInt16LE(p + 32);
    const at = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + noteLen;
    if (!name || name.endsWith('/')) continue;
    const data = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.subarray(data, data + compSize);
    if (method === 0) out[name] = raw;
    else if (method === 8) entries.push({ name, raw });
    else throw new Error(`ZIP entry ${name}: unsupported compression (${method})`);
  }
  let idx = 0;
  const worker = async () => {
    while (idx < entries.length) {
      const e = entries[idx++];
      out[e.name] = await inflateRawAsync(e.raw);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, entries.length) }, worker));
  return out;
}

// Strip a single common root folder if the zip wrapped everything inside e.g. "my-ext/manifest.json".
function normalizeZipRoot(files) {
  if (files['manifest.json']) return files;
  const keys = Object.keys(files);
  const mfKey = keys.find((k) => k.endsWith('/manifest.json') && k.split('/').length === 2);
  if (!mfKey) return files;
  const prefix = mfKey.slice(0, -'manifest.json'.length);
  const out = {};
  for (const [k, v] of Object.entries(files)) {
    if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
  }
  return out;
}

// Resolve __MSG_foo__ placeholders in manifest strings using default_locale or en messages.json.
function resolveManifestString(val, dir, mf) {
  const s = String(val || '').trim();
  const m = s.match(/^__MSG_([A-Za-z0-9_@]+)__$/);
  if (!m) return s;
  const key = m[1];
  const locales = [mf.default_locale, 'en', 'en_US'].filter(Boolean);
  for (const loc of locales) {
    try {
      const p = path.join(dir, '_locales', loc, 'messages.json');
      const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
      const msgs = JSON.parse(raw);
      const hit = msgs[key] || Object.entries(msgs).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
      if (hit && hit.message) return String(hit.message).trim();
    } catch { /* try next locale */ }
  }
  return s;
}

// Pick the best icon from manifest.json and convert to a small PNG data URI (matches Drift's strict CSP `img-src data:`).
function readManifestIcon(dir, mf) {
  const action = mf.action || mf.browser_action || {};
  const sets = [mf.icons, typeof action.default_icon === 'object' ? action.default_icon : null].filter(Boolean);
  const candidates = [];
  for (const obj of sets) {
    for (const [sz, rel] of Object.entries(obj)) {
      if (typeof rel === 'string') candidates.push({ sz: parseInt(sz, 10) || 0, rel });
    }
  }
  if (typeof action.default_icon === 'string') candidates.push({ sz: 32, rel: action.default_icon });
  // Prefer 48/64/32/128 PNG over SVG
  candidates.sort((a, b) => {
    const aSvg = /\.svg$/i.test(a.rel) ? 1 : 0, bSvg = /\.svg$/i.test(b.rel) ? 1 : 0;
    if (aSvg !== bSvg) return aSvg - bSvg;
    return Math.abs(a.sz - 48) - Math.abs(b.sz - 48);
  });
  for (const c of candidates) {
    try {
      const full = path.resolve(dir, c.rel.replace(/^\/+/, ''));
      if (!full.startsWith(path.resolve(dir) + path.sep)) continue;
      const buf = fs.readFileSync(full);
      if (buf.length > 512 * 1024) continue;
      let img = nativeImage.createFromBuffer(buf);
      if (img.isEmpty()) continue;
      if (img.getSize().width > 48) img = img.resize({ width: 48, height: 48, quality: 'best' });
      const png = img.toPNG();
      if (png.length <= 16384) return 'data:image/png;base64,' + png.toString('base64');
    } catch { /* try next */ }
  }
  return '';
}

function readMeta(dir, fallbackId) {
  const mfPath = path.join(dir, 'manifest.json');
  const raw = fs.readFileSync(mfPath, 'utf8').replace(/^\uFEFF/, '');
  const mf = JSON.parse(raw);
  const action = mf.action || mf.browser_action || {};
  const popup = typeof action.default_popup === 'string' ? action.default_popup.replace(/^\/+/, '') : '';
  const options = typeof mf.options_page === 'string' ? mf.options_page.replace(/^\/+/, '')
    : (mf.options_ui && typeof mf.options_ui.page === 'string' ? mf.options_ui.page.replace(/^\/+/, '') : '');
  let id = fallbackId || '';
  if (!id && mf.key) {
    try { id = idFromPublicKey(Buffer.from(mf.key, 'base64')); } catch { /* ignore */ }
  }
  return {
    id,
    name: resolveManifestString(mf.name, dir, mf) || id || 'Extension',
    version: String(mf.version || ''),
    desc: resolveManifestString(mf.description, dir, mf),
    mv: Number(mf.manifest_version) || 2,
    popup,
    options,
    icon: readManifestIcon(dir, mf),
  };
}

// Copy an unpacked directory recursively into `dst`, skipping .git and huge junk.
async function copyDir(src, dst) {
  await fs.promises.mkdir(dst, { recursive: true });
  const entries = await fs.promises.readdir(src, { withFileTypes: true });
  for (const e of entries) {
    if (e.name === '.git' || e.name === '_metadata') continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) await copyDir(s, d);
    else if (e.isFile()) await fs.promises.copyFile(s, d);
  }
}

// Inject surf-ext-shim.js into an unpacked extension folder so missing chrome.* APIs don't crash it on load.
async function applyCompatShim(dir, keyBase64) {
  const mfPath = path.join(dir, 'manifest.json');
  const raw = (await fs.promises.readFile(mfPath, 'utf8')).replace(/^\uFEFF/, '');
  const mf = JSON.parse(raw);
  let mfChanged = false;

  // Preserve/assign a manifest key so Electron always derives the same stable extension ID (and keeps storage).
  if (!mf.key) {
    if (keyBase64) {
      mf.key = keyBase64;
    } else {
      const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      mf.key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    }
    mfChanged = true;
  }

  // Copy shim into the extension directory
  const shimName = '__drift_ext_shim.js';
  await fs.promises.copyFile(SHIM_FILE, path.join(dir, shimName));

  // MV2 background scripts / page
  if (mf.background) {
    if (Array.isArray(mf.background.scripts) && !mf.background.scripts.includes(shimName)) {
      mf.background.scripts = [shimName, ...mf.background.scripts];
      mfChanged = true;
    } else if (typeof mf.background.page === 'string') {
      const bgFile = path.resolve(dir, mf.background.page.replace(/^\/+/, ''));
      if (bgFile.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(bgFile)) {
        const html = await fs.promises.readFile(bgFile, 'utf8');
        if (!html.includes(shimName)) {
          const tag = `<script src="/${shimName}"></script>`;
          const patched = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + '\n' + tag) : tag + '\n' + html;
          await fs.promises.writeFile(bgFile, patched, 'utf8');
        }
      }
    } else if (typeof mf.background.service_worker === 'string') {
      // MV3 service worker: prepend importScripts or ES import depending on background.type
      const swFile = path.resolve(dir, mf.background.service_worker.replace(/^\/+/, ''));
      if (swFile.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(swFile)) {
        const js = await fs.promises.readFile(swFile, 'utf8');
        if (!js.includes(shimName)) {
          const prefix = mf.background.type === 'module'
            ? `import '/${shimName}';\n`
            : `try { importScripts('/${shimName}'); } catch (e) {}\n`;
          await fs.promises.writeFile(swFile, prefix + js, 'utf8');
        }
      }
    }
  }

  // Also inject into popup / options HTML pages if present so they don't crash on chrome.windows / chrome.action calls
  const htmlPages = [
    mf.action && mf.action.default_popup,
    mf.browser_action && mf.browser_action.default_popup,
    mf.options_page,
    mf.options_ui && mf.options_ui.page,
  ].filter((x) => typeof x === 'string' && x.trim());
  for (const rel of new Set(htmlPages)) {
    const file = path.resolve(dir, rel.replace(/^\/+/, ''));
    if (!file.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(file)) continue;
    try {
      const html = await fs.promises.readFile(file, 'utf8');
      if (!html.includes(shimName)) {
        const tag = `<script src="/${shimName}"></script>`;
        const patched = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + '\n' + tag) : tag + '\n' + html;
        await fs.promises.writeFile(file, patched, 'utf8');
      }
    } catch { /* ignore unreadable page */ }
  }

  if (mfChanged) {
    await fs.promises.writeFile(mfPath, JSON.stringify(mf, null, 2), 'utf8');
  }
  await fs.promises.writeFile(path.join(dir, '.drift-ext-ready'), `rev=${SHIM_REV}\n`, 'utf8');
  return idFromPublicKey(Buffer.from(mf.key, 'base64'));
}

// Create an extension manager bound to `rootDir` (typically `path.join(app.getPath('userData'), 'surf-extensions')`).
function createExtensionManager(rootDir, hooks = {}) {
  const regPath = () => path.join(rootDir, 'registry.json');
  let reg = null;
  const loaded = new Map(); // id -> { id, path, name, version, popup, options, icon }
  let needsRestart = false;

  function loadReg() {
    if (reg) return reg;
    try {
      const data = JSON.parse(fs.readFileSync(regPath(), 'utf8'));
      if (data && Array.isArray(data.list)) { reg = data; return reg; }
    } catch { /* fresh */ }
    reg = { list: [] };
    return reg;
  }

  function saveReg() {
    if (!reg) return;
    fs.mkdirSync(rootDir, { recursive: true });
    const f = regPath(), tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(reg, null, 2), 'utf8');
    fs.renameSync(tmp, f);
  }

  function extDir(id) {
    return path.join(rootDir, id);
  }

  // Load all enabled user extensions into Electron session `ses`.
  async function loadAll(ses) {
    if (!ses) return;
    const api = ses.extensions || ses;
    const data = loadReg();
    let changed = false;
    for (const item of data.list) {
      if (!item.enabled) continue;
      const dir = extDir(item.id);
      if (!fs.existsSync(path.join(dir, 'manifest.json'))) continue;
      try {
        const existing = api.getAllExtensions().find((x) => x.id === item.id || path.resolve(x.path) === path.resolve(dir));
        const ext = existing || await api.loadExtension(dir, { allowFileAccess: false });
        const meta = readMeta(dir, ext.id);
        item.name = meta.name;
        item.version = meta.version;
        item.desc = meta.desc;
        item.mv = meta.mv;
        item.popup = meta.popup;
        item.options = meta.options;
        item.icon = meta.icon;
        loaded.set(ext.id, { ...meta, id: ext.id, path: dir });
        changed = true;
      } catch (e) {
        console.error(`[surf-extensions] failed to load ${item.name || item.id}:`, e && e.message);
        item.error = String((e && e.message) || e);
        changed = true;
      }
    }
    if (changed) saveReg();
  }

  // Install from a parsed ZIP map `{ relPath: Buffer }` + optional `keyBase64` + `source` metadata.
  async function installFromFiles(files, { keyBase64 = '', source = 'local', storeId = '', ses = null } = {}) {
    files = normalizeZipRoot(files);
    if (!files['manifest.json']) throw new Error('No manifest.json found in extension.');
    await fs.promises.mkdir(rootDir, { recursive: true });
    const tmp = path.join(rootDir, `.tmp-${process.pid}-${Date.now()}`);
    await fs.promises.rm(tmp, { recursive: true, force: true });
    try {
      for (const [rel, buf] of Object.entries(files)) {
        const clean = rel.replace(/^\/+/, '');
        if (!clean || clean.includes('..')) continue;
        const to = path.resolve(tmp, clean);
        if (!to.startsWith(path.resolve(tmp) + path.sep)) continue;
        await fs.promises.mkdir(path.dirname(to), { recursive: true });
        await fs.promises.writeFile(to, buf);
      }
      const id = await applyCompatShim(tmp, keyBase64);
      const finalDir = extDir(id);
      // If replacing an existing copy, remove old files first
      await fs.promises.rm(finalDir, { recursive: true, force: true });
      await fs.promises.rename(tmp, finalDir);
      return await registerInstalled(id, finalDir, { source, storeId: storeId || id, ses });
    } catch (e) {
      await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  // Install from an unpacked local folder (copied into userData so we can safely shim it without mutating the source).
  async function installFromFolder(folderPath, ses) {
    const src = path.resolve(String(folderPath || ''));
    if (!fs.existsSync(path.join(src, 'manifest.json'))) {
      throw new Error('That folder does not contain a manifest.json file.');
    }
    await fs.promises.mkdir(rootDir, { recursive: true });
    const tmp = path.join(rootDir, `.tmp-${process.pid}-${Date.now()}`);
    await fs.promises.rm(tmp, { recursive: true, force: true });
    try {
      await copyDir(src, tmp);
      const id = await applyCompatShim(tmp, '');
      const finalDir = extDir(id);
      await fs.promises.rm(finalDir, { recursive: true, force: true });
      await fs.promises.rename(tmp, finalDir);
      return await registerInstalled(id, finalDir, { source: 'folder', storeId: '', ses });
    } catch (e) {
      await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  // Install from a local .crx or .zip file.
  async function installFromArchive(filePath, ses) {
    const buf = await fs.promises.readFile(path.resolve(String(filePath || '')));
    const parsed = parseCrx(buf);
    const files = await unzip(parsed.zip);
    return await installFromFiles(files, { keyBase64: parsed.keyBase64, source: 'file', storeId: parsed.id, ses });
  }

  // Download & install from the Chrome Web Store by URL or 32-char extension ID.
  async function installFromStore(input, ses) {
    const id = parseStoreInput(input);
    if (!id) throw new Error('Enter a Chrome Web Store URL or 32-letter extension ID.');
    const chromeVer = String(process.versions.chrome || '134.0.0.0');
    const url = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${encodeURIComponent(chromeVer)}&acceptformat=crx2,crx3&x=id%3D${id}%26uc`;
    const res = await net.fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Chrome Web Store download failed (HTTP ${res.status}).`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64) throw new Error('Chrome Web Store returned an empty package (the extension may not be available for this Chromium version).');
    const parsed = parseCrx(buf);
    const files = await unzip(parsed.zip);
    return await installFromFiles(files, { keyBase64: parsed.keyBase64, source: 'store', storeId: id, ses });
  }

  async function registerInstalled(id, dir, { source, storeId, ses }) {
    const meta = readMeta(dir, id);
    const data = loadReg();
    const prev = data.list.find((x) => x.id === id);
    const entry = {
      id,
      name: meta.name,
      version: meta.version,
      desc: meta.desc,
      mv: meta.mv,
      popup: meta.popup,
      options: meta.options,
      icon: meta.icon,
      enabled: true,
      source,
      storeId: storeId || (prev && prev.storeId) || '',
      installedAt: (prev && prev.installedAt) || Date.now(),
      error: '',
    };
    if (prev) Object.assign(prev, entry);
    else data.list.push(entry);

    // Load immediately into the active session if available and not already loaded
    if (ses) {
      try {
        const api = ses.extensions || ses;
        const existing = api.getAllExtensions().find((x) => x.id === id);
        if (existing) {
          needsRestart = true; // Updated in-place: restart Surf to pick up new files safely
        } else {
          const ext = await api.loadExtension(dir, { allowFileAccess: false });
          loaded.set(ext.id, { ...meta, id: ext.id, path: dir });
        }
      } catch (e) {
        entry.error = String((e && e.message) || e);
      }
    }
    saveReg();
    if (hooks.changed) hooks.changed();
    return entry;
  }

  async function setEnabled(id, on, ses) {
    const data = loadReg();
    const item = data.list.find((x) => x.id === id);
    if (!item) throw new Error('Extension not found.');
    item.enabled = !!on;
    item.error = '';
    if (on) {
      if (ses && !loaded.has(id)) {
        const dir = extDir(id);
        if (fs.existsSync(path.join(dir, 'manifest.json'))) {
          try {
            const api = ses.extensions || ses;
            const ext = await api.loadExtension(dir, { allowFileAccess: false });
            const meta = readMeta(dir, ext.id);
            loaded.set(ext.id, { ...meta, id: ext.id, path: dir });
          } catch (e) {
            item.error = String((e && e.message) || e);
          }
        }
      }
    } else if (loaded.has(id)) {
      // Avoid calling removeExtension() while offscreen pages may be open (Electron crash hazard noted in web.js)
      needsRestart = true;
    }
    saveReg();
    if (hooks.changed) hooks.changed();
    return { ok: true, needsRestart };
  }

  async function remove(id) {
    const data = loadReg();
    const idx = data.list.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('Extension not found.');
    data.list.splice(idx, 1);
    if (loaded.has(id)) {
      needsRestart = true;
    } else {
      await fs.promises.rm(extDir(id), { recursive: true, force: true }).catch(() => {});
    }
    saveReg();
    if (hooks.changed) hooks.changed();
    return { ok: true, needsRestart };
  }

  // Clean up directories for removed extensions on next startup (before loadAll).
  function pruneRemoved() {
    const data = loadReg();
    const keep = new Set(data.list.map((x) => x.id));
    try {
      for (const name of fs.readdirSync(rootDir)) {
        if (name === 'registry.json' || name.startsWith('.tmp-')) continue;
        if (!keep.has(name)) fs.rmSync(path.join(rootDir, name), { recursive: true, force: true });
      }
    } catch { /* rootDir may not exist yet */ }
  }

  function list() {
    const data = loadReg();
    return data.list.map((x) => ({
      id: x.id,
      name: x.name,
      version: x.version,
      desc: x.desc,
      mv: x.mv,
      icon: x.icon || '',
      enabled: !!x.enabled,
      loaded: loaded.has(x.id),
      source: x.source || 'local',
      popupUrl: x.popup ? `chrome-extension://${x.id}/${x.popup}` : '',
      optionsUrl: x.options ? `chrome-extension://${x.id}/${x.options}` : '',
      error: x.error || '',
    }));
  }

  // Compact summary for the Surf toolbar (`web.info().exts`): only loaded & enabled extensions.
  function toolbarList() {
    return list().filter((x) => x.enabled && x.loaded).map((x) => ({
      id: x.id,
      name: x.name,
      icon: x.icon,
      popupUrl: x.popupUrl,
      optionsUrl: x.optionsUrl,
    }));
  }

  // Check if a `chrome-extension://` URL belongs to a currently loaded user extension.
  function isAllowedExtUrl(u) {
    const m = String(u || '').match(/^chrome-extension:\/\/([a-p]{32})\//i);
    if (!m) return false;
    return loaded.has(m[1].toLowerCase());
  }

  // Check if a URL is an exact loaded extension popup URL (for <webview> popover attachment).
  function isPopupUrl(u) {
    const s = String(u || '');
    for (const x of loaded.values()) {
      if (x.popup && s === `chrome-extension://${x.id}/${x.popup}`) return true;
    }
    return false;
  }

  function state() {
    const installed = new Set(loadReg().list.map((x) => x.id));
    return {
      list: list(),
      curated: CURATED.map((c) => ({ ...c, installed: installed.has(c.id) })),
      needsRestart,
    };
  }

  return {
    pruneRemoved,
    loadAll,
    installFromStore,
    installFromFolder,
    installFromArchive,
    setEnabled,
    remove,
    list,
    toolbarList,
    isAllowedExtUrl,
    isPopupUrl,
    state,
    CURATED,
  };
}

module.exports = {
  createExtensionManager,
  parseStoreInput,
  parseCrx,
  unzip,
  idFromPublicKey,
  CURATED,
};
