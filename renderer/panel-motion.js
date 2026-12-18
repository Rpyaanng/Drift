// Drift — the panel's page grows and shrinks to fit, rather than jumping: opening and closing it, another tab, another view in a
// tab (Scenes / Colour & motion / Sound, a Settings category, Hub's options) or a part of a page shown or hidden.
//
// The page (#content) sits in #contentClip. When something in the panel changes its class or `hidden`, the clip is eased from the
// height it had to the height the page has now. It's quick: the pace is set by the distance, between MIN_MS and MAX_MS (closing,
// CLOSE_MS at most), so the panel keeps up with clicks rather than making them wait. Content that changes on its own (a chat
// message, a list filling in) isn't eased: the page just fits it, as before.
// Smoothness: a change that doesn't move the target (a tile lit, a button marked) leaves a running ease alone; only a new target
// takes over, from the height it's at. And the panel coming into view already open doesn't grow as well: its fade is enough.
(() => {
  const panel = document.getElementById('panel'), clip = document.getElementById('contentClip'), page = document.getElementById('content');
  if (!panel || !clip || !page || !window.MutationObserver || !window.ResizeObserver) return;
  const MIN_MS = 110, MAX_MS = 200, CLOSE_MS = 150, BASE_MS = 90, MS_PER_PX = .22;
  const EASE = 'cubic-bezier(.25, .8, .25, 1)';       // (style.css --ease)
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const SKIP = /^(BUTTON|INPUT|SELECT|OPTION|SPAN|B|I|EM|KBD|OUTPUT|IMG|SVG|CANVAS|LABEL|VIDEO|PATH)$/i;       // (their classes are states: lit, on, active)

  // (heights are the clip's own, its rule under the page included; 0 while closed)
  let fits = clip.offsetHeight;       // the height when nothing is easing: what the clip was before a change
  let run = null, target = 0, wasShown = panel.classList.contains('show');

  const going = () => run && run.playState === 'running';
  function stop() {
    if (run) { run.cancel(); run = null; }
    delete clip.dataset.shut;
  }
  function ease() {
    const shown = panel.classList.contains('show'), open = panel.classList.contains('open');
    const appeared = shown && !wasShown; wasShown = shown;
    if (!shown || panel.classList.contains('dashboardMode')) { stop(); fits = target = 0; return; }
    // where it's going, read without stopping a running ease (the page's own height doesn't change while the clip eases)
    const to = open ? page.offsetHeight + (parseFloat(getComputedStyle(clip).borderBottomWidth) || 0) : 0;
    if (going() && Math.abs(to - target) < 2) return;       // (same place: let it carry on)
    const from = going() ? clip.getBoundingClientRect().height : fits;
    stop();
    fits = target = to;
    if (appeared || still.matches || Math.abs(to - from) < 2) return;
    if (!open) clip.dataset.shut = '';       // (the page stays up while it closes: style.css)
    const ms = Math.round(Math.min(open ? MAX_MS : CLOSE_MS, Math.max(MIN_MS, BASE_MS + Math.abs(to - from) * MS_PER_PX)));
    const a = run = clip.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: ms, easing: EASE });
    a.finished.then(() => { if (run !== a) return; run = null; delete clip.dataset.shut; fits = clip.offsetHeight; }, () => {});       // (a promise, not the finish event: that waits for a frame, which a hidden window may not draw)
  }

  new MutationObserver((recs) => {
    if (recs.some((r) => r.target === panel || r.attributeName === 'hidden' || !SKIP.test(r.target.tagName))) ease();
  }).observe(panel, { attributes: true, attributeFilter: ['class', 'hidden'], subtree: true });
  new ResizeObserver(() => { if (!run) fits = clip.offsetHeight; }).observe(page);
})();
