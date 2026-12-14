// The scenes' pictures (renderer/scene-pics.js, main.js DRIFT_TESTTHUMBS): the picker's tiles and Scene Slots' reels filled
// for the palette that's on, the pictures loading, and all of them redone for another palette. Their colours against the live
// scenes are checked by scripts/scene-pics.js.
//   timeout 90 node scripts/test-thumbs.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const electron = require('electron');       // (in plain Node this is the path to Electron itself)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-thumbs-'));
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: path.join(dir, 'shots'), DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_TESTTHUMBS: '1' };
delete env.ELECTRON_RUN_AS_NODE;

const p = spawn(electron, [path.join(__dirname, '..')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [];
p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (/^\[test\] thumbs/.test(l)) { console.log(l); lines.push(l); } });
const t = setTimeout(() => { console.log('timed out'); try { p.kill(); } catch { /* gone */ } }, 80000);
p.on('exit', () => {
  clearTimeout(t);
  const all = (l) => { const m = l.match(/(\d+)\/(\d+) tiles, (\d+)\/(\d+) reel/); return !!m && m[1] === m[2] && +m[2] > 30 && m[3] === m[4] && +m[4] > 0; };
  const ok = lines.some((l) => l.includes('thumbs first:') && all(l)) && lines.some((l) => /picture: 256x144, (\d+\.\d) bright/.test(l) && +l.match(/(\d+\.\d) bright/)[1] > 3)
    && lines.some((l) => l.includes('palette change: redrawn true') && all(l))
    && lines.some((l) => /cycle: (\d+) sets/.test(l) && +l.match(/cycle: (\d+) sets/)[1] >= 3 && all(l) && l.includes('same canvas true')
      && /the tables' (\d+)/.test(l) && +l.match(/the tables' (\d+)/)[1] >= 3)
    && lines.some((l) => /thumbs games: 12\/12 game tiles \((\w+) \1 0\)/.test(l))
    && lines.some((l) => l.includes('thumbs games custom: 12/12 game tiles (ember ember 0)'))
    && lines.some((l) => /all summed in (\d+) ms/.test(l) && +l.match(/all summed in (\d+) ms/)[1] < 500 && l.includes('off its sum by 0/255'));
  console.log(ok ? 'PASS' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
});
