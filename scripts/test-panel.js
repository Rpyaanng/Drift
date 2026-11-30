// The panel's page easing from one height to the next (main.js DRIFT_TESTPANEL, renderer/panel-motion.js): opening, another tab
// and closing each ease between the right heights at a bounded pace, and a right-click menu grows out of the pointer's corner.
//   node scripts/test-panel.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');       // (in plain Node this is the path to Electron itself)

const dir = path.join(os.tmpdir(), 'drift-panel-test'), shots = path.join(dir, 'shots-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTPANEL: '1' };
delete env.ELECTRON_RUN_AS_NODE;

const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] panel/.test(l)) { console.log(l); lines.push(l); } });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 60000);
p.on('exit', () => {
  clearTimeout(t);
  const checks = lines.filter((l) => /^\[test\] panel check [a-z]+:[a-z]+: (true|false)/.test(l.trim()));
  const ok = checks.length === 7 && checks.every((l) => l.trim().endsWith(': true'));
  console.log(ok ? 'PASS' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
});
