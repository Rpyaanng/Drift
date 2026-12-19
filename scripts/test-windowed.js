// Windowed mode, multi-window/multi-monitor, Media fullscreen & Surf video fullscreen (main.js DRIFT_TESTWIN):
//   node scripts/test-windowed.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');

const dir = path.join(os.tmpdir(), 'drift-win-test'), shots = path.join(dir, 'shots-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile-' + Date.now()), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTWIN: '1' };
delete env.ELECTRON_RUN_AS_NODE;

const EXPECT = 10;
const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] win /.test(l)) { console.log(l.trim()); lines.push(l.trim()); } });
p.stderr.on('data', (d) => { const s = String(d); if (/ReferenceError|TypeError|SyntaxError/.test(s)) console.error(s.trim()); });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 120000);
p.on('exit', () => {
  clearTimeout(t);
  const checks = lines.filter((l) => /^\[test\] win check [a-z0-9-]+: (true|false)$/.test(l));
  const bad = checks.filter((l) => l.endsWith(': false'));
  const ok = !bad.length && checks.length === EXPECT;
  console.log(ok ? 'PASS' : `FAIL (${bad.length} failed, ${checks.length} of ${EXPECT} checks ran; log: ${shots}\\log.txt)`);
  process.exitCode = ok ? 0 : 1;
});
