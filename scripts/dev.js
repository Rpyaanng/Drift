#!/usr/bin/env node
// Dev runner for Drift:
// - Renderer CSS changes hot-swap in place with zero reload (handled inside main.js when DRIFT_HOT=1).
// - Renderer HTML/JS changes reload only the affected Electron window(s) in place.
// - Main-process, preload, and main-shared JS changes run `node --check` first, then cleanly restart Electron.
// Type `r` + Enter to force a manual restart; close Drift (or press Ctrl+C) to exit.

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const electronExe = require('electron');
const extraArgs = process.argv.slice(2);

// Renderer files that main.js also require()s: editing these needs a full Electron restart.
const SHARED_RENDERER = new Set(['music-loop.js', 'holidays.js']);

let child = null;
let restarting = false;
let shuttingDown = false;
let pendingReason = '';
let restartTimer = null;

function syntaxOk(filePath) {
  const r = spawnSync(process.execPath, ['--check', filePath], { encoding: 'utf8' });
  if (r.status === 0) return true;
  console.error(`[dev] syntax error in ${path.relative(root, filePath)} — skipping restart:\n${(r.stderr || '').trim()}`);
  return false;
}

function launch() {
  restarting = false;
  console.log('[dev] starting Drift (hot reload enabled — type "r" + Enter to restart)');
  const env = { ...process.env, DRIFT_HOT: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(electronExe, ['.', ...extraArgs], {
    cwd: root,
    stdio: ['pipe', 'inherit', 'inherit'],
    env,
  });
  child.on('exit', (code, signal) => {
    child = null;
    if (shuttingDown) {
      process.exit(0);
      return;
    }
    if (restarting) {
      launch();
      return;
    }
    console.log(`[dev] Drift exited (${(signal || code) ?? 0})`);
    cleanup();
    process.exit(code || 0);
  });
}

function requestRestart(reason) {
  if (shuttingDown) return;
  if (!child) { launch(); return; }
  if (restarting) { pendingReason = reason; return; }
  restarting = true;
  console.log(`[dev] restarting Drift (${reason})...`);
  const proc = child;
  try {
    if (proc.stdin && !proc.stdin.destroyed) proc.stdin.write('quit\n');
  } catch { /* ignore */ }
  const killTimer = setTimeout(() => {
    if (child === proc) {
      try { proc.kill(); } catch { /* gone */ }
    }
  }, 3000);
  proc.once('exit', () => {
    clearTimeout(killTimer);
    if (pendingReason && !shuttingDown) {
      const next = pendingReason;
      pendingReason = '';
      setTimeout(() => requestRestart(next), 150);
    }
  });
}

function scheduleRestart(filePath) {
  if (shuttingDown) return;
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (!fs.existsSync(filePath)) return;
    if (filePath.endsWith('.js') && !syntaxOk(filePath)) return;
    requestRestart(path.relative(root, filePath).replace(/\\/g, '/'));
  }, 200);
}

const watchers = [];
function watchMain() {
  // Watch root directory (non-recursive) for main.js, preload.js, hub.js, web.js, game engines, etc.
  watchers.push(fs.watch(root, (_ev, filename) => {
    if (!filename) return;
    const name = String(filename);
    if (!name.endsWith('.js')) return;
    scheduleRestart(path.join(root, name));
  }));
  // Watch the two renderer/ files that main.js also require()s.
  const rendDir = path.join(root, 'renderer');
  watchers.push(fs.watch(rendDir, (_ev, filename) => {
    if (!filename) return;
    const name = String(filename).replace(/\\/g, '/');
    if (SHARED_RENDERER.has(name)) scheduleRestart(path.join(rendDir, name));
  }));
}

function cleanup() {
  clearTimeout(restartTimer);
  for (const w of watchers) { try { w.close(); } catch { /* gone */ } }
  watchers.length = 0;
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  cleanup();
  if (!child) { process.exit(0); return; }
  const proc = child;
  try {
    if (proc.stdin && !proc.stdin.destroyed) proc.stdin.write('quit\n');
  } catch { /* ignore */ }
  setTimeout(() => {
    try { proc.kill(); } catch { /* gone */ }
    process.exit(0);
  }, 2500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (process.stdin.isTTY) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    const cmd = chunk.trim().toLowerCase();
    if (cmd === 'r' || cmd === 'rs') requestRestart('manual');
  });
}

watchMain();
launch();
