// Unit tests for surf-extensions.js (CRX3 parsing, URL/ID parsing, MV2/MV3 shim injection, lifecycle, URL guards).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

// Stub 'electron' so this test runs cleanly under plain Node without launching Electron
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      net: { fetch: async () => { throw new Error('unexpected network call in unit test'); } },
      nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
    };
  }
  return origLoad.apply(this, arguments);
};

const { createExtensionManager, parseStoreInput, parseCrx, idFromPublicKey, CURATED } = require('../surf-extensions');
const renderIcons = require('../renderer/icons');

// Minimal protobuf varint encoder for synthetic CRX3 test
function encVarint(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
}
function encLenDelim(field, payload) {
  return Buffer.concat([encVarint((field << 3) | 2), encVarint(payload.length), payload]);
}

async function run() {
  // 1. Store URL & ID parsing
  const sbId = 'mnjggcdmjocbbbhaepdhchncahnbgone';
  assert.strictEqual(parseStoreInput(sbId), sbId);
  assert.strictEqual(parseStoreInput(`https://chromewebstore.google.com/detail/sponsorblock-for-youtube/${sbId}`), sbId);
  assert.strictEqual(parseStoreInput(`https://chromewebstore.google.com/detail/${sbId}?hl=en`), sbId);
  assert.strictEqual(parseStoreInput(`https://chrome.google.com/webstore/detail/sponsorblock/${sbId}`), sbId);
  assert.strictEqual(parseStoreInput('not-an-id'), '');
  assert.ok(CURATED.length >= 5, 'curated list has picks');

  // 2. CRX3 header + protobuf public key extraction
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const expectedId = idFromPublicKey(der);
  assert.match(expectedId, /^[a-p]{32}$/);
  const keyProof = encLenDelim(1, der);
  const crxHeader = encLenDelim(2, keyProof);
  const fakeZip = Buffer.from('PK\x03\x04dummy-zip-payload', 'binary');
  const crx3 = Buffer.alloc(12 + crxHeader.length + fakeZip.length);
  crx3.write('Cr24', 0, 'ascii');
  crx3.writeUInt32LE(3, 4);
  crx3.writeUInt32LE(crxHeader.length, 8);
  crxHeader.copy(crx3, 12);
  fakeZip.copy(crx3, 12 + crxHeader.length);

  const parsed = parseCrx(crx3);
  assert.strictEqual(parsed.id, expectedId);
  assert.strictEqual(parsed.keyBase64, der.toString('base64'));
  assert.deepStrictEqual(parsed.zip, fakeZip);

  // 3. Extension manager lifecycle + MV3 & MV2 compat shim injection
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-ext-test-'));
  try {
    const storeDir = path.join(tmpRoot, 'store');
    const mv3Src = path.join(tmpRoot, 'mv3-src');
    fs.mkdirSync(mv3Src, { recursive: true });
    fs.writeFileSync(path.join(mv3Src, 'manifest.json'), JSON.stringify({
      manifest_version: 3,
      name: 'Test MV3 Ext',
      version: '1.2.3',
      description: 'A test MV3 extension',
      background: { service_worker: 'sw.js' },
      action: { default_popup: 'popup.html' },
      options_ui: { page: 'options.html' },
    }));
    fs.writeFileSync(path.join(mv3Src, 'sw.js'), 'console.log("sw");\n');
    fs.writeFileSync(path.join(mv3Src, 'popup.html'), '<html><head><title>Pop</title></head><body>Hi</body></html>');
    fs.writeFileSync(path.join(mv3Src, 'options.html'), '<html><head><title>Opt</title></head><body>Opts</body></html>');

    const loadedExts = [];
    const mockSes = {
      extensions: {
        getAllExtensions: () => loadedExts,
        loadExtension: async (dir) => {
          const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
          const id = idFromPublicKey(Buffer.from(mf.key, 'base64'));
          const ext = { id, path: dir, name: mf.name };
          loadedExts.push(ext);
          return ext;
        },
      },
    };

    const mgr = createExtensionManager(storeDir);
    const installed = await mgr.installFromFolder(mv3Src, mockSes);
    assert.match(installed.id, /^[a-p]{32}$/);
    assert.strictEqual(installed.name, 'Test MV3 Ext');
    assert.strictEqual(installed.mv, 3);

    // Check shim injection into installed copy (and source folder untouched)
    const instDir = path.join(storeDir, installed.id);
    assert.ok(fs.existsSync(path.join(instDir, '__drift_ext_shim.js')));
    assert.ok(fs.readFileSync(path.join(instDir, 'sw.js'), 'utf8').includes('__drift_ext_shim.js'));
    assert.ok(fs.readFileSync(path.join(instDir, 'popup.html'), 'utf8').includes('__drift_ext_shim.js'));
    assert.ok(fs.readFileSync(path.join(instDir, 'options.html'), 'utf8').includes('__drift_ext_shim.js'));
    assert.ok(!fs.readFileSync(path.join(mv3Src, 'sw.js'), 'utf8').includes('__drift_ext_shim.js'), 'source folder untouched');

    // URL guards & toolbar list
    assert.strictEqual(mgr.isAllowedExtUrl(`chrome-extension://${installed.id}/options.html`), true);
    assert.strictEqual(mgr.isAllowedExtUrl(`chrome-extension://${'a'.repeat(32)}/options.html`), false);
    assert.strictEqual(mgr.isPopupUrl(`chrome-extension://${installed.id}/popup.html`), true);
    assert.strictEqual(mgr.isPopupUrl(`chrome-extension://${installed.id}/options.html`), false);
    assert.strictEqual(mgr.toolbarList().length, 1);

    // MV2 background scripts array injection
    const mv2Src = path.join(tmpRoot, 'mv2-src');
    fs.mkdirSync(mv2Src, { recursive: true });
    fs.writeFileSync(path.join(mv2Src, 'manifest.json'), JSON.stringify({
      manifest_version: 2,
      name: 'Test MV2 Ext',
      version: '0.5.0',
      background: { scripts: ['bg.js'] },
    }));
    fs.writeFileSync(path.join(mv2Src, 'bg.js'), 'console.log("bg");\n');
    const mv2 = await mgr.installFromFolder(mv2Src, mockSes);
    const mv2Mf = JSON.parse(fs.readFileSync(path.join(storeDir, mv2.id, 'manifest.json'), 'utf8'));
    assert.strictEqual(mv2Mf.background.scripts[0], '__drift_ext_shim.js');

    // Disable & remove lifecycle (needsRestart safety)
    const dis = await mgr.setEnabled(installed.id, false, mockSes);
    assert.strictEqual(dis.needsRestart, true);
    assert.strictEqual(mgr.toolbarList().length, 1); // only mv2 remains enabled+loaded

    const rm = await mgr.remove(mv2.id);
    assert.strictEqual(rm.needsRestart, true);
    // Simulate next startup pruneRemoved
    const mgr2 = createExtensionManager(storeDir);
    mgr2.pruneRemoved();
    assert.ok(!fs.existsSync(path.join(storeDir, mv2.id)), 'removed ext pruned on next start');
    assert.ok(fs.existsSync(path.join(storeDir, installed.id)), 'disabled ext kept on disk');

    // 4. Icon rendering check for surf-pages.html
    const pagesHtml = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'surf-pages.html'), 'utf8');
    const rendered = renderIcons(pagesHtml, 'fluent');
    assert.ok(!rendered.includes('__DRIFT_ICON_puzzle__'), 'puzzle icon token replaced');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log('All surf-extensions tests passed!');
}

run().catch((e) => { console.error(e); process.exit(1); });
