// Test all 13 Drift game UIs across multiple display resolutions and DPI scalings.
// Usage:
//   node scripts/test-game-ui.js
//   node scripts/test-game-ui.js --sync
//   node scripts/test-game-ui.js --autoplay --profile=1080p-100,1080p-150,small-win
//   node scripts/test-game-ui.js --game=blackjack,poker --profile=1080p-150,portrait-100
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const GAMES = [
  { id: 'blackjack', root: '#bjTable' },
  { id: 'roulette', root: '#rlTable' },
  { id: 'poker', root: '#pkTable' },
  { id: 'sketch', root: '#skTable' },
  { id: 'pachinko', root: '#paTable' },
  { id: 'crane', root: '#crTable' },
  { id: 'pusher', root: '#cpTable' },
  { id: 'stacker', root: '#stTable' },
  { id: 'scratch', root: '#scTable' },
  { id: 'derby', root: '#dyTable' },
  { id: 'mines', root: '#mnTable' },
  { id: 'pulse', root: '#plTable' },
  { id: 'slots', root: '#slTable' },
];

// Physical resolution + display scaling -> effective CSS viewport (width x height) and devicePixelRatio
const PROFILES = [
  { name: '1080p-100', label: '1920x1080 @ 100%', width: 1920, height: 1080, dpr: 1 },
  { name: '1080p-125', label: '1920x1080 @ 125%', width: 1536, height: 864, dpr: 1.25 },
  { name: '1080p-150', label: '1920x1080 @ 150%', width: 1280, height: 720, dpr: 1.5 },
  { name: '768p-100', label: '1366x768 @ 100%', width: 1366, height: 768, dpr: 1 },
  { name: '768p-125', label: '1366x768 @ 125%', width: 1093, height: 614, dpr: 1.25 },
  { name: '1440p-100', label: '2560x1440 @ 100%', width: 2560, height: 1440, dpr: 1 },
  { name: '4k-150', label: '3840x2160 @ 150%', width: 2560, height: 1440, dpr: 1.5 },
  { name: '4k-200', label: '3840x2160 @ 200%', width: 1920, height: 1080, dpr: 2 },
  { name: 'ultrawide-100', label: '2560x1080 @ 100%', width: 2560, height: 1080, dpr: 1 },
  { name: 'portrait-100', label: '1080x1920 @ 100%', width: 1080, height: 1920, dpr: 1 },
  { name: 'small-win', label: '1024x640 @ 100%', width: 1024, height: 640, dpr: 1 },
];

// Runs inside the renderer page via pageRun(wc, auditGameUI, rootSel, gameId)
function auditGameUI(rootSel, gameId) {
  const root = document.querySelector(rootSel);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = window.devicePixelRatio;
  const issues = [];

  if (!root) {
    return { vw, vh, dpr, issues: [{ kind: 'missing-root', msg: `Root ${rootSel} not found` }] };
  }

  const rootStyle = getComputedStyle(root);
  const rootRect = root.getBoundingClientRect();
  if (rootStyle.display === 'none' || rootStyle.visibility === 'hidden' || rootRect.width < 10 || rootRect.height < 10) {
    return { vw, vh, dpr, issues: [{ kind: 'not-visible', msg: `Root ${rootSel} is not visible (${Math.round(rootRect.width)}x${Math.round(rootRect.height)})` }] };
  }

  const desc = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (el.className && typeof el.className === 'string') {
      const cls = el.className.trim().split(/\s+/).slice(0, 2).join('.');
      if (cls) s += '.' + cls;
    }
    const txt = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (txt) s += `("${txt}")`;
    return s;
  };

  const isVisible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0.5 || r.height <= 0.5) return false;
    return true;
  };

  // Check if an element is inside an intentionally scrollable container
  const insideScroller = (el) => {
    let p = el.parentElement;
    while (p && p !== root && p !== document.body) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll)/.test(cs.overflowX + ' ' + cs.overflowY)) return true;
      p = p.parentElement;
    }
    return false;
  };

  const TOL = 2; // 2px subpixel tolerance

  // 1. Check canvases
  const canvases = [...root.querySelectorAll('canvas')].filter(isVisible);
  for (const cv of canvases) {
    const r = cv.getBoundingClientRect();
    if (cv.width === 0 || cv.height === 0) {
      issues.push({ kind: 'canvas-zero', el: desc(cv), msg: `Canvas backing store is ${cv.width}x${cv.height}` });
    } else if (!cv.classList.contains('thumb') && (r.width < 40 || r.height < 40)) {
      issues.push({ kind: 'canvas-tiny', el: desc(cv), msg: `Canvas rect is tiny (${Math.round(r.width)}x${Math.round(r.height)})` });
    }
    if (!insideScroller(cv) && (r.left < -TOL || r.top < -TOL || r.right > vw + TOL || r.bottom > vh + TOL)) {
      issues.push({
        kind: 'canvas-clipped',
        el: desc(cv),
        msg: `Canvas extends outside viewport: [${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}] vs ${vw}x${vh}`,
      });
    }
  }

  // 2. Check interactive controls (buttons, inputs, selects)
  // If a full-screen in-game modal (e.g. Pulse's start menu) is open, only audit controls inside it
  const activeModal = [...root.querySelectorAll('.plMenu.on, dialog[open]')].find(isVisible) || null;
  const controlScope = activeModal || root;
  const controls = [...controlScope.querySelectorAll('button, input, select, textarea, [role="button"]')].filter((el) => {
    if (el.disabled && getComputedStyle(el).opacity === '0') return false;
    return isVisible(el);
  });

  const controlRects = [];
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const inScroll = insideScroller(el);

    // Off-screen / clipped by viewport
    if (!inScroll && (r.left < -TOL || r.top < -TOL || r.right > vw + TOL || r.bottom > vh + TOL)) {
      issues.push({
        kind: 'control-offscreen',
        el: desc(el),
        msg: `Control outside viewport: [${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}] vs ${vw}x${vh}`,
      });
    }

    // Too small to click
    if (r.width < 16 || r.height < 16) {
      issues.push({
        kind: 'control-tiny',
        el: desc(el),
        msg: `Control very small: ${Math.round(r.width)}x${Math.round(r.height)}`,
      });
    }

    // Text clipped inside button
    if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 3 && cs.textOverflow !== 'ellipsis') {
      issues.push({
        kind: 'control-text-clip',
        el: desc(el),
        msg: `Button text overflows (${el.scrollWidth}px > ${el.clientWidth}px)`,
      });
    }

    // Occlusion check (center point hit-test)
    if (!root.inert && !inScroll && r.left >= 0 && r.top >= 0 && r.right <= vw && r.bottom <= vh && cs.pointerEvents !== 'none') {
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
        issues.push({
          kind: 'control-occluded',
          el: desc(el),
          msg: `Control center occluded by ${desc(hit)}`,
        });
      }
    }

    controlRects.push({ el, r, inScroll });
  }

  // 4. Pairwise overlap between interactive controls
  for (let i = 0; i < controlRects.length; i++) {
    for (let j = i + 1; j < controlRects.length; j++) {
      const a = controlRects[i];
      const b = controlRects[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (a.inScroll || b.inScroll) continue;
      const ix = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
      const iy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
      const area = ix * iy;
      if (area <= 0) continue;
      const minArea = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
      if (minArea > 0 && area / minArea > 0.25) {
        issues.push({
          kind: 'control-overlap',
          el: `${desc(a.el)} <-> ${desc(b.el)}`,
          msg: `Controls overlap by ${Math.round((area / minArea) * 100)}%`,
        });
      }
    }
  }

  // Deduplicate noisy identical issues and cap per-profile list
  const seen = new Set();
  const deduped = [];
  for (const it of issues) {
    const k = `${it.kind}|${it.el || ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(it);
  }

  return { vw, vh, dpr, controls: controls.length, canvases: canvases.length, issues: deduped };
}

// Runs inside main.js when DRIFT_TESTGAMEUI=1
exports.run = async function run({ visWins, pageRun, patch, gm, bjAt, sfxSent }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 12000) => {
    for (let t = 0; t < ms; t += 200) {
      if (await fn()) return true;
      await wait(200);
    }
    return !!(await fn());
  };

  const gameFilter = process.env.DRIFT_TESTGAMEUI_GAMES
    ? new Set(process.env.DRIFT_TESTGAMEUI_GAMES.split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  const profileFilter = process.env.DRIFT_TESTGAMEUI_PROFILES
    ? new Set(process.env.DRIFT_TESTGAMEUI_PROFILES.split(',').map((s) => s.trim()).filter(Boolean))
    : null;

  const gamesToRun = gameFilter ? GAMES.filter((g) => gameFilter.has(g.id)) : GAMES;
  const profilesToRun = profileFilter ? PROFILES.filter((p) => profileFilter.has(p.name)) : PROFILES;

  // Turn off animations/transitions and hide the settings panel on every window
  patch({ music: { source: 'off' }, share: { internet: false, cursor: false }, autoCycle: 0, sfx: { on: false, table: false } });
  await wait(400);
  await Promise.all(visWins.map((v) => pageRun(v.win.webContents, () => {
    if (!document.querySelector('#gameUiTestStill')) {
      const s = document.createElement('style');
      s.id = 'gameUiTestStill';
      s.textContent = '*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important}.ptr.self{display:none!important}';
      document.head.append(s);
    }
    const panel = document.querySelector('#panel');
    if (panel) panel.classList.remove('show', 'open');
  }).catch(() => {})));

  const findGameWin = async (rootSel) => {
    for (const v of visWins) {
      if (v.win.isDestroyed()) continue;
      const ok = await pageRun(v.win.webContents, (sel) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return getComputedStyle(el).display !== 'none' && r.width > 50 && r.height > 50;
      }, rootSel).catch(() => false);
      if (ok) return v;
    }
    return null;
  };

  const report = { ok: true, totalIssues: 0, games: {} };

  if (process.env.DRIFT_TESTGAMEUI_SYNC) {
    const all = (fn, ...args) => Promise.all(visWins.map(x => pageRun(x.win.webContents, fn, ...args)));
    await all(() => {
      window.seenGames = {};
      window.drift.on('cmd', c => {
        if (c.pulseDisplay?.pose) window.lastPulse = c.pulseDisplay;
        if (!c.demo || (!c.v && !c.won)) return;
        const key = c.g || 'slots';
        const seen = window.seenGames[key] ||= [];
        seen.push(JSON.stringify(c.v || c.won));
        if (seen.length > 6) seen.shift();
      });
    });
    const record = (game, ok, msg) => {
      const issues = report.games[game] ||= { sync: { issues: [] } };
      if (ok) return;
      report.ok = false;
      report.totalIssues++;
      issues.sync.issues.push({ kind: 'sync', msg });
    };
    patch({ gameAutoplay: true, mode: 'span', sfx: { table: true } });
    for (const game of gamesToRun) {
      sfxSent.length = 0;
      patch({ scene: game.id });
      const ready = await until(async () => {
        const data = await all((sel, id) => {
          const root = document.querySelector(sel);
          const live = id === 'slots' ? root.querySelector('.slStage.on') : root.classList.contains('live');
          return root.inert && live ? window.seenGames[id] || [] : [];
        }, game.root, game.id);
        return data.length > 1 && data[0].some(value => data.every(rows => rows.includes(value)));
      }, 6500);
      record(game.id, ready, 'No shared view across active monitors');
      const prefix = { blackjack: 'bj', roulette: 'rl', poker: 'pk', sketch: 'sk', pachinko: 'pa', crane: 'cr',
        pusher: 'cp', stacker: 'st', scratch: 'sc', derby: 'dy', mines: 'mn', pulse: 'pl', slots: 'sl' };
      record(game.id, await until(() => sfxSent.some(n => n.startsWith(prefix[game.id])), 6500), 'Missing game audio');
      if (game.id === 'slots') {
        record(game.id, sfxSent.filter(n => n === 'slReels').length === 1, 'Expected a single reel cue');
        const reels = await all(() => [...document.querySelectorAll('.slFace')].map(card => card.dataset.id).join(','));
        record(game.id, reels.every(r => r && r === reels[0]), 'Reel order differs');
        const [a, b] = visWins;
        patch({ mode: 'mix', perDisplay: { [a.key]: 'slots', [b.key]: 'mines' } });
        const second = b.win.webContents;
        record(game.id, await until(() => pageRun(second, () => !!document.querySelector('#mnTable.on.live'))), 'Mix switch failed');
        patch({ perDisplay: { [b.key]: 'slots' } });
        record(game.id, await until(() => pageRun(second, expected => {
          const faces = [...document.querySelectorAll('#slTable.on .slFace')];
          return faces.some(f => f.classList.contains('win')) && faces.map(f => f.dataset.id).join(',') === expected;
        }, reels[0]), 4000), 'Rejoining display missed the active spin');
        patch({ mode: 'mirror', scene: 'slots' });
        record(game.id, await until(async () => {
          const names = await all(() => document.querySelector('#slTable.on .slStage.show .slBName')?.textContent);
          return names.every(n => n && n === names[0]);
        }), 'Mirrored results differ');
        record(game.id, sfxSent.filter(n => n === 'slReels').length === 1, 'Rejoin duplicated sound');
      }
    }
    patch({ scene: 'scratch', mode: 'mirror', sfx: { table: false } });
    await wait(600);
    sfxSent.length = 0;
    await wait(1600);
    record('scratch', !sfxSent.some(n => n.startsWith('sc')), 'Game sounds switch ignored');
    patch({ sfx: { table: true } });
    record('scratch', await until(() => sfxSent.some(n => n.startsWith('sc')), 3000), 'Unmute failed');
    patch({ gameAutoplay: false, mode: 'mirror' });
    for (const game of gamesToRun) {
      patch({ scene: game.id });
      const manual = await until(async () => (await all(sel => {
        const root = document.querySelector(sel);
        return root.classList.contains('on') && !root.inert && !!root.children.length;
      }, game.root)).every(Boolean), 5000);
      record(game.id, manual, 'Manual game missing on a display');
      if (game.id !== 'pulse' || !manual) continue;
      const pulse = gm.pulse;
      await pageRun(visWins[0].win.webContents, () => window.drift.cmd({ type: 'game', g: 'pulse', op: 'move', m: { do: 'start', key: 'solo' } }));
      record('pulse', await until(() => pulse.last?.v.phase === 'playing'), 'Manual round did not start');
      await wait(500);
      const next = visWins.find(w => w.key !== pulse.driver);
      await pageRun(next.win.webContents, () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
      });
      record('pulse', await until(async () => (await all(() => window.lastPulse?.driver)).every(k => k === next.key), 3000), 'Control did not follow the second monitor');
    }
    patch({ scene: 'aurora' });
    return report;
  }

  const demo = !!process.env.DRIFT_TESTGAMEUI_AUTOPLAY;
  if (demo) {
    // Verify idle attract mode starts automatically without any toggle, and wakes on table click.
    patch({ scene: 'blackjack' });
    let bjWin = null;
    await until(async () => !!(bjWin = await findGameWin('#bjTable')), 10000);
    const bjWc = (bjWin || visWins[0]).win.webContents;
    const autoStarted = await until(() => pageRun(bjWc, () => {
      const root = document.querySelector('#bjTable');
      return root.inert && !document.querySelector('#playGame').hidden && root.classList.contains('live');
    }), 8000);
    const wokeByTableClick = autoStarted && await pageRun(bjWc, () => {
      const felt = document.querySelector('#bjTable .bjFelt');
      const r = felt.getBoundingClientRect();
      document.body.dispatchEvent(new MouseEvent('mousedown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
      return true;
    }) && await until(() => pageRun(bjWc, () => !document.querySelector('#bjTable').inert && document.querySelector('#playGame').hidden), 4000);
    if (!autoStarted || !wokeByTableClick) {
      report.games._idleAttract = { idle: { issues: [{ kind: 'idle', msg: !autoStarted ? 'Idle attract mode did not start automatically' : 'Clicking table did not wake from autoplay' }] } };
      report.ok = false;
      report.totalIssues++;
    }
    patch({ gameAutoplay: true });
  }
  for (const game of gamesToRun) {
    patch({ scene: game.id });
    let activeWin = null;
    await until(async () => !!(activeWin = await findGameWin(game.root)), 10000);
    const wc = (activeWin || visWins[0]).win.webContents;
    await wait(350);

    const gameRes = {};
    if (demo) {
      const ready = await until(() => pageRun(wc, sel => {
        const root = document.querySelector(sel);
        return root.inert && !document.querySelector('#playGame').hidden &&
          (sel === '#slTable' ? !!root.querySelector('.slStage.on') : root.classList.contains('live'));
      }, game.root), 5000);
      if (!ready || gm[game.id]?.screens.size || bjAt()) {
        gameRes.autoplay = { issues: [{ kind: 'demo', msg: 'Missing demo view or connected to a live table' }] };
        report.ok = false;
        report.totalIssues++;
      }
    }
    for (const prof of profilesToRun) {
      wc.enableDeviceEmulation({
        screenPosition: 'desktop',
        screenSize: { width: prof.width, height: prof.height },
        viewPosition: { x: 0, y: 0 },
        deviceScaleFactor: prof.dpr,
        viewSize: { width: prof.width, height: prof.height },
        scale: 1,
      });
      await pageRun(wc, () => { window.dispatchEvent(new Event('resize')); });
      await wait(250);

      const res = await pageRun(wc, auditGameUI, game.root, game.id);
      gameRes[prof.name] = res;
      if (res.issues.length > 0) {
        report.ok = false;
        report.totalIssues += res.issues.length;
      }
    }
    wc.disableDeviceEmulation();
    if (demo) {
      if (game.id === 'slots') {
        const stage = cls => pageRun(wc, c => !!document.querySelector('#slTable .slStage.' + c), cls);
        if (!await until(() => stage('end'), 18000) || !await until(() => stage('clear'), 13000)) {
          gameRes.repeat = { issues: [{ kind: 'demo', msg: 'Slots did not repeat' }] };
          report.ok = false;
          report.totalIssues++;
        }
      }
      const accessible = await pageRun(wc, () => {
        document.body.classList.remove('idle');
        const button = document.querySelector('#playGame');
        const r = button.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        button.click();
        return hit === button;
      });
      const manual = await until(async () => {
        const playing = await pageRun(wc, sel => !document.querySelector(sel).inert && document.querySelector('#playGame').hidden, game.root);
        return playing && (game.id === 'slots' || (game.id === 'blackjack' ? bjAt() : gm[game.id].screens.size));
      }, 4000);
      if (!manual || !accessible) {
        gameRes.manual = { issues: [{ kind: 'manual', msg: 'Unable to resume play' }] };
        report.ok = false;
        report.totalIssues++;
      }
      patch({ gameAutoplay: true });
      await until(() => pageRun(wc, sel => document.querySelector(sel).inert, game.root));
    }
    report.games[game.id] = gameRes;
  }

  return report;
};

// CLI entrypoint: node scripts/test-game-ui.js
if (require.main === module) {
  const electron = require('electron');
  const ROOT = path.resolve(__dirname, '..');
  const args = process.argv.slice(2);
  let gamesArg = '';
  let profilesArg = '';
  for (const a of args) {
    if (a.startsWith('--game=')) gamesArg = a.slice(7);
    if (a.startsWith('--profile=')) profilesArg = a.slice(10);
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-gameui-test-'));
  const env = {
    ...process.env,
    DRIFT_USERDATA: path.join(work, 'user'),
    DRIFT_SHOTS: path.join(work, 'shots'),
    DRIFT_ONLY: 'aurora',
    DRIFT_SHOTWAIT: '300',
    DRIFT_HIDDEN: '1',
    DRIFT_MUTE: '1',
    DRIFT_BJ_FAST: '1',
    DRIFT_TESTGAMEUI: '1',
  };
  if (args.includes('--sync')) {
    env.DRIFT_TESTGAMEUI_SYNC = '1';
    env.DRIFT_FAKE_DISPLAYS = '2';
  }
  if (args.includes('--autoplay')) {
    env.DRIFT_TESTGAMEUI_AUTOPLAY = '1';
    env.DRIFT_GAME_IDLE_MS = '1500';
  }
  if (gamesArg) env.DRIFT_TESTGAMEUI_GAMES = gamesArg;
  if (profilesArg) env.DRIFT_TESTGAMEUI_PROFILES = profilesArg;
  delete env.ELECTRON_RUN_AS_NODE;

  let jsonLine = null;
  const p = spawn(electron, [ROOT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  p.stdout.on('data', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (line.startsWith('[game-ui] ')) {
        jsonLine = line.slice('[game-ui] '.length).trim();
      }
    }
  });
  p.stderr.on('data', (chunk) => { stderr += String(chunk); });

  const timer = setTimeout(() => {
    try { p.kill(); } catch { /* ignore */ }
    console.error('FAIL: timed out waiting for game UI test');
    process.exit(1);
  }, 240000);

  p.on('exit', (code) => {
    clearTimeout(timer);
    if (!jsonLine) {
      console.error(`FAIL: Drift exited (${code}) without producing [game-ui] output.`);
      if (stderr) console.error(stderr.slice(-1000));
      process.exit(1);
    }
    const report = JSON.parse(jsonLine);
    const profMap = Object.fromEntries(PROFILES.map((pr) => [pr.name, pr.label]));
    let badGames = 0;

    for (const [gameId, profs] of Object.entries(report.games)) {
      const badProfs = Object.entries(profs).filter(([, r]) => r.issues.length > 0);
      if (args.includes('--sync') && !badProfs.length) { console.log('ok   ' + gameId + ' (monitor sync and audio)'); continue; }
      if (badProfs.length === 0) {
        console.log(`ok   ${gameId} (${Object.keys(profs).length} display profiles clean)`);
      } else {
        badGames++;
        console.log(`FAIL ${gameId} (${badProfs.length}/${Object.keys(profs).length} profiles have issues):`);
        for (const [pName, r] of badProfs) {
          console.log(`     [${pName} | ${profMap[pName] || pName} -> ${r.vw}x${r.vh} @${r.dpr}x] (${r.issues.length} issues)`);
          for (const it of r.issues.slice(0, 6)) {
            console.log(`       - ${it.kind}${it.el ? ' ' + it.el : ''}: ${it.msg}`);
          }
          if (r.issues.length > 6) console.log(`       ... and ${r.issues.length - 6} more`);
        }
      }
    }

    const outPath = path.join(work, 'report.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`\nSummary: ${badGames} game(s) with UI issues, ${report.totalIssues} total issues. Full report: ${outPath}`);
    process.exit(report.ok ? 0 : 1);
  });
}
