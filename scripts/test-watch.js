// node scripts/test-watch.js — two isolated Electron profiles and a local clip.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

exports.exercise = async ({ p2p, patch, setVideos, shareName, wait, snap, read }) => {
  const dir = process.env.DRIFT_TESTWATCH, role = process.env.DRIFT_ROLE, host = role === 'Host';
  const file = name => path.join(dir, name);
  const check = async (label, fn) => {
    for (let i = 0; i < 150; i++) {
      if (await fn()) { console.log(role, label); return; }
      await wait(100);
    }
    throw Error(role + ' timed out on ' + label + ' ' + await read(() => document.querySelector('#watchRows').innerText));
  };
  const barrier = async name => {
    fs.writeFileSync(file(role + name), 'ok');
    await check(name, () => fs.existsSync(file((host ? 'Guest' : 'Host') + name)));
  };
  patch({ music: { source: 'off' }, share: { name: role, control: true, internet: false, wait: true } });
  if (host) {
    setVideos([file('clip.mp4')]);
    await p2p.share({ local: true, wait: true, name: shareName() });
    fs.writeFileSync(file('invite'), p2p.info().code);
  } else {
    await check('invite', () => fs.existsSync(file('invite')));
    await p2p.join(fs.readFileSync(file('invite'), 'utf8'), shareName());
  }
  const synced = () => read(() => document.querySelector('#watchSync').textContent === '2/2 in sync');
  await check('aligned', synced);
  await read(() => document.querySelector('#watchSync').click());
  await check('viewer list', () => read(() => document.querySelectorAll('#watchList:popover-open .watchRow').length === 2));
  await read(() => document.querySelector('#watchList').hidePopover());
  await barrier('playing');
  if (!host) await read(() => { Object.defineProperty(document.querySelector('#v'), 'readyState', { configurable: true, value: 2 }); });
  await check('named hold', () => read(() => {
    const el = document.querySelector('#watchWait');
    return el.offsetWidth > 0 && getComputedStyle(el).display === 'flex' && el.textContent.includes('Waiting for Guest') && document.querySelector('#v').paused;
  }));
  if (host) { await wait(900); await snap('buffer'); }
  await barrier('waiting');
  if (!host) await read(() => delete document.querySelector('#v').readyState);
  await check('resumed', async () => await synced() && await read(() => document.querySelector('#watchWait').hidden && !document.querySelector('#v').paused));
  for (const actor of ['Guest', 'Host']) {
    await barrier(actor + ' ready');
    if (role === actor) patch({ video: { paused: true } });
    await check(actor + ' pause', async () => (await read(() => document.querySelector('#toast.on')?.textContent)) === actor + ' paused the video');
    if (host && actor === 'Guest') {
      // Hidden Electron windows can return the previous frame on the first capture.
      await snap('pause-start');
      await wait(1000);
      await snap('pause');
      console.log('Pause screenshots:', file('shots-Host'));
    }
    await barrier(actor + ' notified');
    if (role === actor) patch({ video: { paused: false } });
    await check('playing', () => read(() => !document.querySelector('#v').paused));
  }
  if (host) patch({ share: { wait: false } });
  await barrier('waiting disabled');
  if (!host) await read(() => { Object.defineProperty(document.querySelector('#v'), 'readyState', { configurable: true, value: 2 }); });
  await check('buffering without stopping', () => read(() =>
    document.querySelector('#watchRows .watchRow[data-status="Buffering"] b')?.textContent === 'Guest' &&
    document.querySelector('#watchWait').hidden && !document.querySelector('#v').paused));
  await barrier('done');
};

if (require.main === module) {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-watch-'));
  console.log(dir);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x233042:s=640x360:d=90', '-c:v', 'libx264', path.join(dir, 'clip.mp4')]);
  for (const role of ['Host', 'Guest']) {
    const env = { ...process.env, DRIFT_TESTWATCH: dir, DRIFT_ROLE: role, DRIFT_SHARE_LOCAL: '1', DRIFT_ONLY: 'aurora',
      DRIFT_SHOTWAIT: '100', DRIFT_SHOTS: path.join(dir, 'shots-' + role), DRIFT_USERDATA: path.join(dir, role), DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [path.resolve(__dirname, '..')], { env, stdio: 'inherit', windowsHide: true, timeout: 90000 });
    child.on('exit', code => { if (code !== 0) process.exitCode = 1; });
  }
}
