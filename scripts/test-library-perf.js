// node scripts/test-library-perf.js (ffmpeg on PATH). Count work, independent of GPU and disk speed.
exports.measure = async function measure() {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const waitFor = async (fn) => {
    const end = performance.now() + 20000;
    while (!fn()) {
      if (performance.now() > end) throw Error('Timed out waiting for ' + fn);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  await waitFor(() => $('#dashboardMode').checked || !$('#dashHome').hidden);
  const startOpen = performance.now();
  window.appUI.openTab('media');
  // A cache miss can now finish after the last tile.
  const done = () => !!$('#vcrumb b') && !!$('#vgrid [data-i]') && !$('#vgrid [data-i] .th i:empty');
  await waitFor(done);
  const coldMs = Math.round(performance.now() - startOpen);
  const clips = $$('#vgrid [data-i]').length;
  const saved = () => $('#vgrid [data-i="1"] .pg').style.getPropertyValue('--p');
  const cold = saved();
  let writes = 0;
  const style = CSSStyleDeclaration.prototype, set = style.setProperty;
  style.setProperty = function (name, ...args) {
    if (name === '--p') writes++;
    return set.call(this, name, ...args);
  };
  const times = [], frameCopies = [];
  const ctx = CanvasRenderingContext2D.prototype, draw = ctx.drawImage;
  let copies = 0;
  function countDraw(source, ...args) {
    if (source instanceof HTMLVideoElement && this.canvas.width === 320 && this.canvas.height === 180) copies++;
    return draw.call(this, source, ...args);
  }
  ctx.drawImage = countDraw;
  try {
    for (let i = 0; i < 5; i++) {
      copies = 0;
      const start = performance.now();
      $('#vfolders .vf').click();
      await waitFor(done);
      times.push(Math.round(performance.now() - start));
      frameCopies.push(copies);
    }
  } finally {
    ctx.drawImage = draw;
  }
  const reopenWrites = writes / times.length;
  writes = 0;
  const tiles = new MutationObserver(() => {});
  tiles.observe($('#tiles'), { attributes: true, subtree: true, attributeFilter: ['title', 'aria-pressed', 'aria-checked'] });
  for (let i = 0; i < 10; i++) window.appUI.setTab(i % 2 ? 'media' : 'settings');
  const tileChanges = tiles.takeRecords().length;
  tiles.disconnect();
  style.setProperty = set;
  const warm = saved();
  let returnCopies;
  if (clips === 201) {
    // Leave a mixed folder as soon as its grid appears, while its first grab is pending.
    const grid = $('#vgrid');
    const leave = new MutationObserver(() => {
      if (!grid.querySelector('[data-t]')) return;
      leave.disconnect();
      $('#vfolders .vf').click();
    });
    leave.observe(grid, { childList: true });
    $('#vgrid [data-dir]').click();
    await waitFor(() => $('#vgrid [data-dir]') && done());
    if (saved() !== cold || $$('#vgrid [data-i]').length !== clips) throw Error('Folder changed during navigation');
    $('#vgrid [data-dir]').click();
    await waitFor(() => done() && $('#vgrid [data-t] .th i')?.textContent);
    if ($('#vgrid [data-t] .nm').textContent !== 'Test tone') throw Error('Missing audio title');
    // Returning from another folder must use the bounded cache. The mixed
    // folder displaced two more entries, leaving three videos to decode.
    copies = 0;
    ctx.drawImage = countDraw;
    try {
      $('#vfolders .vf').click();
      await waitFor(done);
      returnCopies = copies;
      if (returnCopies < 3 || returnCopies > 12 || saved() !== cold) throw Error('Unexpected cache work on return: ' + copies);
    } finally { ctx.drawImage = draw; }
  }
  // Measure wasted WebGL draws while full-screen opaque Dashboard page covers a live scene
  window.appUI.openTab('scenes');
  window.appUI.openTab('settings');
  const nextFrames = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
  await nextFrames(2);
  const glProto = WebGLRenderingContext.prototype, glDraw = glProto.drawArrays;
  let dashGlDraws = 0;
  glProto.drawArrays = function (...args) {
    if (this.canvas && this.canvas.id === 'c') dashGlDraws++;
    return glDraw.apply(this, args);
  };
  await nextFrames(5);
  glProto.drawArrays = glDraw;
  // Measure Scenes "All" thumbnail redraw time on palette switch
  window.appUI.openTab('scenes');
  $('#scCats [data-g="all"]').click();
  await waitFor(() => $$('#tiles .tile[data-id]:not(.game)').every((el) => el.dataset.thumb));
  const sw1 = $('.sw[data-id="sunset"]'), sw2 = $('.sw[data-id="ocean"]');
  const beforeThumb = $('#tiles .tile[data-id]:not(.game)').dataset.thumb;
  const tThumb = performance.now();
  (beforeThumb ? sw1 : sw2).click();
  await waitFor(() => {
    const first = $('#tiles .tile[data-id]:not(.game)').dataset.thumb;
    return first && first !== beforeThumb && $$('#tiles .tile[data-id]:not(.game)').every((el) => el.dataset.thumb === first);
  });
  const thumbSwitchMs = Math.round(performance.now() - tThumb);
  // Also verify WebGL resumes immediately after closing the dashboard panel
  window.appUI.closePanel();
  let resumeGlDraws = 0;
  glProto.drawArrays = function (...args) {
    if (this.canvas && this.canvas.id === 'c') resumeGlDraws++;
    return glDraw.apply(this, args);
  };
  await nextFrames(4);
  glProto.drawArrays = glDraw;
  return { clips, coldMs, cold, warm, reopenMs: times, frameCopies, returnCopies, reopenWrites, tabWrites: writes, tileChanges, dashGlDraws, resumeGlDraws, thumbSwitchMs,
    ok: frameCopies.every(n => n === 0)
      && cold === '50.0%' && warm === cold && reopenWrites <= 320 && writes === 0 && tileChanges === 0 && dashGlDraws === 0 && resumeGlDraws > 0 };
};

if (require.main === module) {
  // Pass 200 or 201 to exercise the thumbnail cache boundary.
  const clips = Number(process.argv[2] ?? 160);
  if (![160, 200, 201].includes(clips)) throw Error('Expected 160, 200 or 201 clips');
  const fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-library-'));
  const media = path.join(dir, 'media'), clip = path.join(media, 'Clip 1.mp4');
  fs.mkdirSync(media);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=64x36:r=5:d=2', '-c:v', 'libx264', clip], { windowsHide: true });
  for (let i = 2; i <= clips; i++) fs.copyFileSync(clip, path.join(media, 'Clip ' + i + '.mp4'));
  if (clips === 201) {
    const mixed = path.join(media, 'Mixed');
    fs.mkdirSync(mixed);
    fs.copyFileSync(clip, path.join(mixed, 'video.mp4'));
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=2', '-metadata', 'title=Test tone', path.join(mixed, 'audio.wav')], { windowsHide: true });
  }
  const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: path.join(dir, 'shots'),
    DRIFT_TESTLIBPERF: media, DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), [path.join(__dirname, '..')], { env, timeout: 60000, encoding: 'utf8' });
  const line = result.stdout?.split('\n').find((s) => s.includes('[library]'));
  console.log(line || result.error || result.stderr);
  process.exitCode = result.status !== 0 || !line || JSON.parse(line.split('[library] ')[1]).clips !== clips ? 1 : 0;
}
