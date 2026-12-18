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
  window.appUI.openTab('media');
  const done = () => !!$('#vgrid [data-i="159"] .th i')?.textContent;
  await waitFor(done);
  const saved = () => $('#vgrid [data-i="1"] .pg').style.getPropertyValue('--p');
  const cold = saved();
  let writes = 0;
  const style = CSSStyleDeclaration.prototype, set = style.setProperty;
  style.setProperty = function (name, ...args) {
    if (name === '--p') writes++;
    return set.call(this, name, ...args);
  };
  const times = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    $('#vfolders .vf').click();
    await waitFor(done);
    times.push(Math.round(performance.now() - start));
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
  return { cold, warm, reopenMs: times, reopenWrites, tabWrites: writes, tileChanges, dashGlDraws, resumeGlDraws, thumbSwitchMs,
    ok: cold === '50.0%' && warm === cold && reopenWrites <= 320 && writes === 0 && tileChanges === 0 && dashGlDraws === 0 && resumeGlDraws > 0 };
};

if (require.main === module) {
  const fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'drift-library-'));
  const media = path.join(dir, 'media'), clip = path.join(media, 'Clip 1.mp4');
  fs.mkdirSync(media);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=64x36:r=5:d=2', '-c:v', 'libx264', clip], { windowsHide: true });
  for (let i = 2; i <= 160; i++) fs.copyFileSync(clip, path.join(media, 'Clip ' + i + '.mp4'));
  const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'profile'), DRIFT_SHOTS: path.join(dir, 'shots'),
    DRIFT_TESTLIBPERF: media, DRIFT_HIDDEN: '1', DRIFT_MUTE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), [path.join(__dirname, '..')], { env, timeout: 40000, encoding: 'utf8' });
  const line = result.stdout?.split('\n').find((s) => s.includes('[library]'));
  console.log(line || result.error || result.stderr);
  process.exitCode = result.status || !line ? 1 : 0;
}
