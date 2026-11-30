// Surf drawn on the graphics card (offscreen): the mouse and keys reach embeds from other sites, such as a video player in an
// <iframe>, and an embed inside one (main.js DRIFT_TESTEMBED, surf-route.js). Electron's offscreen input reaches a page's top
// frame only; without surf-route.js every check but "top:click" fails.
//   node scripts/test-embed.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');       // (in plain Node this is the path to Electron itself)

const dir = path.join(os.tmpdir(), 'drift-embed-test'), shots = path.join(dir, 'shots-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTEMBED: '1' };
delete env.ELECTRON_RUN_AS_NODE;

const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] embed/.test(l)) { console.log(l); lines.push(l); } });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 90000);
p.on('exit', () => {
  clearTimeout(t);
  const checks = lines.filter((l) => /^\[test\] embed [a-z]+:[^ ]*: (true|false)$/.test(l));
  const ok = checks.length === 5 && checks.every((l) => l.endsWith(': true'));
  console.log(ok ? 'PASS' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
});
