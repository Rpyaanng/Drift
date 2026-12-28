#!/usr/bin/env node
// Builds an unpacked Windows x64 dev copy of Drift into dev-build/Drift-win32-x64/.
// Unpacked (no asar) so every source file can be inspected directly.
// Run manually with `npm run dev-build`, or automatically by the git post-commit hook.

const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');
const { packager } = require('@electron/packager');

const root = path.resolve(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const outDir = path.join(root, 'dev-build');
// ffmpeg.exe is too big for git: keep a copy in vendor/ (ignored), or point FFMPEG_EXE at one.
const ffmpegExe = [process.env.FFMPEG_EXE, path.join(root, 'vendor', 'ffmpeg.exe'), '/home/claude/ff/ffmpeg.exe']
  .filter(Boolean).find((f) => fs.existsSync(f)) || path.join(root, 'vendor', 'ffmpeg.exe');

function gitInfo() {
  try {
    const hash = execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() !== '';
    return hash + (dirty ? ' (uncommitted changes)' : '');
  } catch {
    return 'not a git checkout';
  }
}

// Netflix and some other services only send their video to a browser whose files carry a VMP signature, made by castLabs'
// free EVS service (one-time setup: `pip install --upgrade castlabs-evs`, then `python -m castlabs_evs.account signup`).
// It must come after any other signing of the files. Without EVS the build still works, and still plays most protected
// video; those services just refuse it. stdin is closed so an expired sign-in fails rather than waiting for a password.
function vmpSign(appDir) {
  const py = process.env.PYTHON || 'python';
  const r = spawnSync(py, ['-m', 'castlabs_evs.vmp', 'sign-pkg', appDir], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000, encoding: 'utf8' });
  if (r.status === 0) { console.log('VMP-signed with castLabs EVS'); return; }
  const why = /No module named/.test(r.stderr || '') || r.error ? 'castLabs EVS isn\'t installed' : (r.stderr || r.stdout || '').trim().split('\n').pop();
  console.warn(`warning: not VMP-signed (${why}); Netflix and the like won't play in this build. See vmpSign() in scripts/dev-build.js.`);
}

(async () => {
  const started = Date.now();
  const extraResource = fs.existsSync(ffmpegExe) ? [ffmpegExe] : [];
  if (!extraResource.length) {
    console.warn(`warning: ffmpeg.exe not found at ${ffmpegExe}; video audio conversion will be unavailable in this build`);
  }

  const paths = await packager({
    dir: root,
    name: 'Drift',
    platform: 'win32',
    arch: 'x64',
    out: outDir,
    overwrite: true,
    prune: true,
    asar: false,
    icon: path.join(root, 'icon.ico'),
    // castLabs' Electron (with Widevine, for copy-protected video in Surf): its builds come from castLabs, not from Electron's own releases
    download: { mirrorOptions: { mirror: 'https://github.com/castlabs/electron-releases/releases/download/' } },
    appVersion: pkg.version,
    extraResource,
    ignore: [
      /^\/dev-build(\/|$)/,
      /^\/\.venv(\/|$)/,
      /^\/scripts(\/|$)/,
      /^\/\.githooks(\/|$)/,
      /^\/\.github(\/|$)/,
      /^\/\.git(\/|$)/,
      /^\/vendor(\/|$)/,
      /^\/spikes(\/|$)/,
      /^\/rust-poc(\/|$)/,
      /^\/docs(\/|$)/,
      /^\/[^/]+\.zip$/,       // a release's download, zipped beside the code: not part of the app (it once went in, doubling the download)
      /^\/notes\.md$/,       // and its description (scripts/release-notes.js)
    ],
    quiet: true,
  });

  const appDir = paths[0];
  fs.writeFileSync(
    path.join(appDir, 'BUILD-INFO.txt'),
    `Drift dev build\nbuilt: ${new Date().toISOString()}\ncommit: ${gitInfo()}\n`
  );
  vmpSign(appDir);
  console.log(`dev build ready in ${((Date.now() - started) / 1000).toFixed(1)}s: ${appDir}`);
})().catch((err) => {
  console.error('dev build failed:', err.message || err);
  process.exit(1);
});
