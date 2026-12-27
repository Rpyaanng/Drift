// Surf as a browser (main.js DRIFT_TESTBROWSER): the history and its suggestions, a bookmark and the star, Ctrl+F, a web page
// kept out of Surf's own pages, a download into the list (and the folder), and drift://downloads, history, bookmarks and
// settings showing what they should. Runs in a fresh profile in %TEMP%/drift-browser-test; downloads go into it too.
//   node scripts/test-browser.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');       // (in plain Node this is the path to Electron itself)

const dir = path.join(os.tmpdir(), 'drift-browser-test'), profile = path.join(dir, 'profile-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, DRIFT_USERDATA: profile, DRIFT_SHOTS: path.join(dir, 'shots'), DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTBROWSER: '1' };
delete env.ELECTRON_RUN_AS_NODE;

const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] browser/.test(l)) { console.log(l); lines.push(l); } });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 150000);
p.on('exit', () => {
  clearTimeout(t);
  const has = (s) => lines.some((l) => l.includes(s));
  const checks = ['history:kept true', 'bookmark:star true suggest-mark true', 'find:next true', 'find:stopped true', 'guard:web-to-settings blocked true',
    'download:done true', 'size-ok true', 'popped true', 'unseen true', 'download:seen true', 'page:downloads true', 'page:history true',
    'download:popup-choice true', 'download:page-choice true',
    'page:bookmarks typed true', 'page:settings true', 'settings:engine true', 'settings:look true', 'page:reused true', '"dl":true', '"star":true',
    'bmbar:shown true', 'tab:mute true', 'tab:pin true', 'tab:dup true', 'nav:hist true', 'tab:source true', 'tab:closed-list true', 'suggest:drift true', 'bar:pin true', 'bar:pin-full true', 'bar:pin-esc true', 'tab:close-others true'];
  const failed = checks.filter((c) => !has(c));
  if (!lines.some((l) => /find:matches \{"q":"needle","n":1,"of":3\}/.test(l))) failed.push('find:matches 1 of 3');
  if (has('failed:')) failed.push('an exception');
  console.log(failed.length ? 'FAIL: ' + failed.join(', ') : 'PASS');
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* in use */ }
  process.exitCode = failed.length ? 1 : 0;
});
