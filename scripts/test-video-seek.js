// Skipping and scrubbing across two screens, first directly and then through ffmpeg.
//   node scripts/test-video-seek.js    (needs ffmpeg on PATH)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-seek-'));
const clip = path.join(dir, 'clip.mp4'), shots = path.join(dir, 'shots');
console.log('running in ' + dir);
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=24:d=45', '-f', 'lavfi', '-i', 'sine=duration=45',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '96', '-c:a', 'aac', clip], { windowsHide: true });
const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '200',
  DRIFT_HIDDEN: '1', DRIFT_MUTE: '1', DRIFT_FAKE_DISPLAYS: '2', DRIFT_TESTSEEK: clip };
delete env.ELECTRON_RUN_AS_NODE;
const p = spawnSync(require('electron'), [path.resolve(__dirname, '..')], { env, stdio: 'ignore', timeout: 35000 });
if (p.error) throw p.error;
const result = JSON.parse(fs.readFileSync(path.join(shots, 'seek.json'), 'utf8'));
console.log(result);
if (p.status || result.error || Object.values(result).includes(false)) process.exitCode = 1;
