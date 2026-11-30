// uBlock Origin's element picker in Surf (main.js DRIFT_TESTPICK): a box laid over a "video" on a local page is picked, a
// filter made in the picker's own window, and the box is hidden, and stays hidden after a reload. The profile (and uBO in it)
// is kept in %TEMP%/drift-pick-test, so only the first run downloads uBO (needs the internet then).
//   node scripts/test-pick.js [--gpu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');       // (in plain Node this is the path to Electron itself)

const dir = path.join(os.tmpdir(), 'drift-pick-test'), shots = path.join(dir, 'shots-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTPICK: '1' };
if (process.argv.includes('--gpu')) env.DRIFT_TESTGPU = '1';       // Surf drawn on the graphics card (offscreen pages)
delete env.ELECTRON_RUN_AS_NODE;

const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] pick/.test(l)) { console.log(l); lines.push(l); } });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 120000);
p.on('exit', () => {
  clearTimeout(t);
  const ok = lines.some((l) => l.includes('box shown true')) && lines.some((l) => l.includes('covers the page: true'))
    && lines.some((l) => l.includes('id fixed: true')) && lines.some((l) => l.includes('pick box shown after: false'))
    && lines.some((l) => l.includes('after Esc false')) && lines.some((l) => l.includes('after reload: false'));
  console.log(ok ? 'PASS' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
});
