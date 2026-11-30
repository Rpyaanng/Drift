// Your own Surf with a tab of its own on each monitor, drawn offscreen (docs/plans/surf-tabs-per-person.md; main.js DRIFT_TESTVIEWS,
// web.js "views"), on two pretend monitors: Surf chosen on monitor 2 shows it there on the same tab, monitor 2 opens another
// tab while monitor 1 keeps its own, each bar and each window shows its own tab, a click and typing on each reach that monitor's
// page alone, two monitors on one tab draw that page once (the other doesn't draw), closing a tab moves the monitor on it, and
// putting Surf away on monitor 1 leaves it on monitor 2 without loading anything again.
//   node scripts/test-surf-views.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');       // (in plain Node this is the path to Electron itself)

const dir = path.join(os.tmpdir(), 'drift-views-test'), shots = path.join(dir, 'shots-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_FAKE_DISPLAYS: '2', DRIFT_TESTVIEWS: '1' };
delete env.ELECTRON_RUN_AS_NODE;

const EXPECT = 16;      // the checks main.js makes when everything runs
const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] views/.test(l)) { console.log(l.trim()); lines.push(l.trim()); } });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 120000);
p.on('exit', () => {
  clearTimeout(t);
  const bad = lines.filter((l) => /: false$/.test(l));
  const ok = !bad.length && lines.length === EXPECT;
  console.log(ok ? 'PASS' : `FAIL (${bad.length} failed, ${lines.length} of ${EXPECT} checks ran; log: ${shots}\\log.txt)`);
  process.exitCode = ok ? 0 : 1;
});
