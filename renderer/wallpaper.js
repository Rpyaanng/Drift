/* Drift — Wallpaper Maker Studio UI (mounts inside #wpStudio) */
(() => {
  const DEFAULTS = {
    fit: 'cover', zoom: 1, panX: 0, panY: 0, drift: 0.15,
    rain: 0, particles: 'off', particleAmt: 0.5, ripple: 0, rays: 0, aurora: 0,
    bloom: 0, blur: 0, chroma: 0, crt: 0, glitch: 0, pixel: 0, vignette: 0.2, grain: 0,
    tint: 0, sat: 1, contrast: 1, exposure: 1, temp: 0, hue: 0,
    layers: [],
  };

  // Curated one-click effect presets (preserve the user's chosen images & layer transforms)
  const PRESETS = [
    { id: 'clean', name: 'Clean', v: {
      drift: 0, rain: 0, particles: 'off', particleAmt: 0.5, ripple: 0, rays: 0, aurora: 0,
      bloom: 0, blur: 0, chroma: 0, crt: 0, glitch: 0, pixel: 0, vignette: 0, grain: 0,
      tint: 0, sat: 1, contrast: 1, exposure: 1, temp: 0, hue: 0,
    } },
    { id: 'rainy', name: 'Rainy', v: {
      drift: 0.12, rain: 0.78, particles: 'off', particleAmt: 0.5, ripple: 0, rays: 0, aurora: 0,
      bloom: 0.22, blur: 0.16, chroma: 0, crt: 0, glitch: 0, pixel: 0, vignette: 0.42, grain: 0.14,
      tint: 0.12, sat: 0.92, contrast: 1.06, exposure: 0.94, temp: -0.22, hue: 0,
    } },
    { id: 'dreamy', name: 'Dreamy', v: {
      drift: 0.28, rain: 0, particles: 'dust', particleAmt: 0.65, ripple: 0, rays: 0.52, aurora: 0.16,
      bloom: 0.55, blur: 0.08, chroma: 0.08, crt: 0, glitch: 0, pixel: 0, vignette: 0.28, grain: 0.12,
      tint: 0.14, sat: 1.12, contrast: 0.98, exposure: 1.04, temp: 0.18, hue: 0,
    } },
    { id: 'vhs', name: 'Cyber VHS', v: {
      drift: 0.08, rain: 0, particles: 'off', particleAmt: 0.5, ripple: 0, rays: 0, aurora: 0.18,
      bloom: 0.35, blur: 0, chroma: 0.48, crt: 0.68, glitch: 0.52, pixel: 0, vignette: 0.45, grain: 0.32,
      tint: 0.25, sat: 1.22, contrast: 1.14, exposure: 1.0, temp: -0.1, hue: 0,
    } },
    { id: 'embers', name: 'Embers', v: {
      drift: 0.22, rain: 0, particles: 'embers', particleAmt: 0.72, ripple: 0.08, rays: 0.2, aurora: 0,
      bloom: 0.48, blur: 0, chroma: 0, crt: 0, glitch: 0, pixel: 0, vignette: 0.52, grain: 0.2,
      tint: 0.12, sat: 1.15, contrast: 1.12, exposure: 0.96, temp: 0.42, hue: 0,
    } },
    { id: 'snow', name: 'Snowfall', v: {
      drift: 0.18, rain: 0, particles: 'snow', particleAmt: 0.75, ripple: 0, rays: 0.22, aurora: 0.22,
      bloom: 0.32, blur: 0.1, chroma: 0, crt: 0, glitch: 0, pixel: 0, vignette: 0.34, grain: 0.08,
      tint: 0.18, sat: 0.88, contrast: 1.02, exposure: 1.02, temp: -0.35, hue: 0,
    } },
    { id: 'palette', name: 'Palette Art', v: {
      drift: 0.24, rain: 0, particles: 'stars', particleAmt: 0.58, ripple: 0, rays: 0.35, aurora: 0.42,
      bloom: 0.42, blur: 0, chroma: 0.12, crt: 0, glitch: 0, pixel: 0, vignette: 0.32, grain: 0.16,
      tint: 0.72, sat: 1.16, contrast: 1.08, exposure: 1.02, temp: 0, hue: 0,
    } },
    { id: 'liquid', name: 'Liquid', v: {
      drift: 0.3, rain: 0, particles: 'dust', particleAmt: 0.45, ripple: 0.62, rays: 0.28, aurora: 0.48,
      bloom: 0.46, blur: 0.06, chroma: 0.26, crt: 0, glitch: 0, pixel: 0, vignette: 0.25, grain: 0,
      tint: 0.2, sat: 1.2, contrast: 1.04, exposure: 1.02, temp: 0, hue: 0,
    } },
  ];

  const PCT = (v) => Math.round(v * 100) + '%';
  const PCT_OFF = (v) => (v < 0.005 ? 'Off' : Math.round(v * 100) + '%');
  const SIGNED_PCT = (v) => (Math.abs(v) < 0.005 ? '0%' : (v > 0 ? '+' : '') + Math.round(v * 100) + '%');
  const DEG = (v) => (Math.abs(v) < 0.003 ? '0°' : (v > 0 ? '+' : '') + Math.round(v * 360) + '°');
  const LAYER_DEG = (v) => (Math.abs(v) < 0.5 ? '0°' : (v > 0 ? '+' : '') + Math.round(v) + '°');

  const SLIDERS = {
    motion: [
      { key: 'rain', label: 'Raindrops on glass', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'particleAmt', label: 'Particle amount', min: 0, max: 1, step: 0.01, fmt: PCT, when: (w) => w.particles !== 'off' },
      { key: 'ripple', label: 'Water ripple', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'rays', label: 'Light rays', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'aurora', label: 'Aurora veil', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'drift', label: 'Slow drift & parallax', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
    ],
    style: [
      { key: 'bloom', label: 'Bloom glow', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'blur', label: 'Frosted blur', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'chroma', label: 'RGB split', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'crt', label: 'CRT scanlines', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'glitch', label: 'VHS glitch', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'pixel', label: 'Pixelate', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'grain', label: 'Film grain', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
    ],
    color: [
      { key: 'zoom', label: 'Canvas zoom', min: 0.5, max: 2.5, step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
      { key: 'panX', label: 'Canvas shift X', min: -0.5, max: 0.5, step: 0.01, fmt: SIGNED_PCT },
      { key: 'panY', label: 'Canvas shift Y', min: -0.5, max: 0.5, step: 0.01, fmt: SIGNED_PCT },
      { sep: true, heading: 'Color grading' },
      { key: 'tint', label: 'Drift palette tint', min: 0, max: 1, step: 0.01, fmt: PCT_OFF },
      { key: 'sat', label: 'Saturation', min: 0, max: 2, step: 0.02, fmt: PCT },
      { key: 'contrast', label: 'Contrast', min: 0.5, max: 1.8, step: 0.02, fmt: PCT },
      { key: 'exposure', label: 'Exposure', min: 0.3, max: 1.6, step: 0.02, fmt: PCT },
      { key: 'temp', label: 'Warmth', min: -1, max: 1, step: 0.02, fmt: SIGNED_PCT },
      { key: 'hue', label: 'Hue shift', min: -0.5, max: 0.5, step: 0.005, fmt: DEG },
    ],
  };

  const LAYER_SLIDERS = [
    { key: 'scale', label: 'Size', min: 0.08, max: 3.5, step: 0.01, def: 0.55, fmt: PCT },
    { key: 'rot', label: 'Rotation', min: -180, max: 180, step: 1, def: 0, fmt: LAYER_DEG },
    { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.01, def: 1, fmt: PCT },
    { key: 'radius', label: 'Rounded corners', min: 0, max: 0.5, step: 0.01, def: 0, fmt: PCT_OFF },
    { key: 'x', label: 'Position X', min: -1, max: 1, step: 0.005, def: 0, fmt: SIGNED_PCT },
    { key: 'y', label: 'Position Y', min: -1, max: 1, step: 0.005, def: 0, fmt: SIGNED_PCT },
  ];

  const BLENDS = [
    ['source-over', 'Normal'],
    ['screen', 'Screen'],
    ['multiply', 'Multiply'],
    ['overlay', 'Overlay'],
    ['lighten', 'Lighten'],
  ];

  let root = null, opts = null, active = false, open = false, subTab = 'layers';
  let curWp = { ...DEFAULTS, image: '', imageRev: 0, layers: [] };
  let mediaMap = {};       // file -> { url, name, w, h }
  let selectedId = '';
  let dragDepth = 0, emptyDismissed = false, hovering = false;
  let interact = null;     // active on-canvas drag/scale/rotate state
  let localLayers = null;  // working copy during live drag for 60 fps updates
  let patchTimer = 0;

  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const getLayers = () => localLayers || curWp.layers || [];
  const getSelected = () => getLayers().find((l) => l.id === selectedId) || null;

  function setSliderFill(el) {
    const mn = +el.min || 0, mx = +el.max || 1, v = +el.value;
    el.style.setProperty('--fill', Math.max(0, Math.min(100, ((v - mn) / Math.max(mx - mn, 1e-6)) * 100)) + '%');
  }

  function sliderHtml(s, attr = 'data-wp', prefix = 'wp') {
    if (s.sep) return `<div class="wpDivider"></div><div class="wpSubHead"><span>${s.heading}</span></div>`;
    return `<div class="wpCtrl" data-ctrl="${prefix}-${s.key}">
      <div class="wpCtrlHead"><label for="${prefix}-${s.key}">${s.label}</label><output id="${prefix}o-${s.key}"></output></div>
      <input type="range" id="${prefix}-${s.key}" ${attr}="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" title="Double-click to reset">
    </div>`;
  }

  // Exact screen-space bounding box of a layer (matching app.js compositor + shaders.js zoom/pan)
  function layerBox(l) {
    const vw = Math.max(1, window.innerWidth), vh = Math.max(1, window.innerHeight);
    const canAsp = vw / vh;
    const m = mediaMap[l.file];
    const imgAsp = m && m.w && m.h ? m.w / m.h : canAsp;
    let fw, fh;
    if ((l.fit || 'contain') === 'cover') {
      fw = imgAsp > canAsp ? imgAsp / canAsp : 1;
      fh = imgAsp > canAsp ? 1 : canAsp / imgAsp;
    } else {
      fw = imgAsp > canAsp ? 1 : imgAsp / canAsp;
      fh = imgAsp > canAsp ? canAsp / imgAsp : 1;
    }
    const zoom = Math.max(0.2, curWp.zoom ?? 1);
    const panX = curWp.panX ?? 0, panY = curWp.panY ?? 0;
    const sc = Number.isFinite(+l.scale) ? +l.scale : 1;
    return {
      cx: (0.5 + ((+l.x || 0) + panX) * zoom) * vw,
      cy: (0.5 + ((+l.y || 0) - panY) * zoom) * vh,
      w: Math.max(18, fw * sc * zoom * vw),
      h: Math.max(18, fh * sc * zoom * vh),
      rot: +l.rot || 0,
      zoom,
    };
  }

  function hitTestLayers(px, py) {
    const layers = getLayers();
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (!l || l.visible === false) continue;
      const b = layerBox(l);
      const dx = px - b.cx, dy = py - b.cy;
      const rad = (-b.rot * Math.PI) / 180;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return l;
    }
    return null;
  }

  function commitLayers(nextLayers, immediate = true) {
    const clean = nextLayers.map((l) => ({ ...l }));
    curWp = { ...curWp, layers: clean, image: clean.length ? clean[0].file : '' };
    if (opts.onPreviewLayers) opts.onPreviewLayers(clean, immediate);
    if (immediate) {
      clearTimeout(patchTimer);
      patchTimer = 0;
      localLayers = null;
      opts.patch({ wallpaper: { layers: clean } });
    } else {
      localLayers = clean;
      if (!patchTimer) {
        patchTimer = setTimeout(() => {
          patchTimer = 0;
          if (localLayers) opts.patch({ wallpaper: { layers: localLayers.map((l) => ({ ...l })) } });
        }, 45);
      }
    }
    renderGizmo();
  }

  function updateSelected(fn, immediate = true) {
    const layers = getLayers().map((l) => ({ ...l }));
    const idx = layers.findIndex((l) => l.id === selectedId);
    if (idx < 0) return;
    fn(layers[idx], idx, layers);
    commitLayers(layers, immediate);
    if (immediate) render(); else renderLayerInspector();
  }

  function build() {
    root.innerHTML = `
      <div class="wpStage" id="wpStage">
        <div class="wpGuide v" id="wpGuideX" hidden></div>
        <div class="wpGuide h" id="wpGuideY" hidden></div>
        <div class="wpGizmo" id="wpGizmo" hidden>
          <div class="wpGizmoRotLine"></div>
          <button class="wpHandle rot" data-h="rot" title="Drag to rotate (Shift snaps 15°)" aria-label="Rotate image"></button>
          <button class="wpHandle nw" data-h="nw" title="Drag to resize" aria-label="Resize top-left"></button>
          <button class="wpHandle ne" data-h="ne" title="Drag to resize" aria-label="Resize top-right"></button>
          <button class="wpHandle sw" data-h="sw" title="Drag to resize" aria-label="Resize bottom-left"></button>
          <button class="wpHandle se" data-h="se" title="Drag to resize" aria-label="Resize bottom-right"></button>
        </div>
        <div class="wpQuickBar" id="wpQuickBar" hidden>
          <button data-qa="up" title="Bring forward (])">↑</button>
          <button data-qa="down" title="Send backward ([)">↓</button>
          <button data-qa="flip" title="Flip horizontal">⇄</button>
          <button data-qa="dup" title="Duplicate layer">⧉</button>
          <button data-qa="fit" title="Fit to screen">⤢</button>
          <button data-qa="del" class="danger" title="Remove image (Del)">✕</button>
        </div>
      </div>

      <div class="wpFab">
        <button class="wpPill" id="wpOpenBtn" title="Customize wallpaper, images, and effects">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.8L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.7z"/><path d="M19 15l.9 2.3 2.3.9-2.3.9L19 21.4l-.9-2.3-2.3-.9 2.3-.9z"/></svg>
          <span id="wpFabLabel">Edit Wallpaper</span>
        </button>
        <button class="wpPill iconOnly" id="wpFabExport" title="Save wallpaper as PNG" aria-label="Save wallpaper as PNG" hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M8 11l4 4 4-4M5 19h14"/></svg>
        </button>
      </div>

      <div class="wpEmpty" id="wpEmpty" hidden>
        <div class="wpEmptyIco" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>
        </div>
        <h2>Wallpaper Maker</h2>
        <p>Import one or multiple images, arrange and layer them freely on screen, and add real-time rain, particles, bloom, CRT, light rays, and color grading.</p>
        <div class="wpEmptyActs">
          <button class="btn primary" id="wpEmptyPick">Add images…</button>
          <button class="btn ghost" id="wpEmptyFx">Customize effects</button>
        </div>
        <div class="wpEmptyHint">Drag &amp; drop one or more images anytime, or press <kbd>Ctrl</kbd>+<kbd>V</kbd> to paste</div>
      </div>

      <div class="wpDrop" aria-hidden="true">
        <div class="wpDropBox">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>
          Drop image(s) to add to wallpaper
          <span>PNG, JPG, WebP, GIF, BMP, or AVIF — multiple files supported</span>
        </div>
      </div>

      <aside class="wpDrawer" id="wpDrawer" role="region" aria-label="Wallpaper Maker controls">
        <div class="wpHead">
          <span class="wpTitle">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.8L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.7z"/></svg>
            Wallpaper Maker
          </span>
          <button class="wpClose" id="wpCloseBtn" title="Close (Esc)" aria-label="Close Wallpaper Maker">✕</button>
        </div>

        <div class="wpImgCard">
          <div class="wpThumb" id="wpThumb">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>
          </div>
          <div class="wpImgMeta">
            <div class="wpImgName" id="wpImgName">Studio backdrop</div>
            <div class="wpImgBtns">
              <button class="btn primary" id="wpPickBtn">+ Add images…</button>
              <button class="btn" id="wpExportBtn" title="Save current wallpaper with effects as a PNG image">Export PNG</button>
              <button class="btn ghost" id="wpClearBtn" title="Remove all images and return to studio backdrop" hidden>Clear all</button>
            </div>
          </div>
        </div>

        <div class="wpPresetsWrap">
          <div class="wpLabelRow"><span>Presets</span></div>
          <div class="wpPresets" id="wpPresets">
            ${PRESETS.map((p) => `<button class="wpPre" data-pre="${p.id}">${p.name}</button>`).join('')}
          </div>
        </div>

        <div class="wpTabs">
          <div class="seg" id="wpTabs" role="tablist" aria-label="Wallpaper controls">
            <button data-t="layers" role="tab">Layers</button>
            <button data-t="motion" role="tab">Motion</button>
            <button data-t="style" role="tab">Style</button>
            <button data-t="color" role="tab">Color</button>
          </div>
        </div>

        <div class="wpBody">
          <div class="wpPane" data-p="layers">
            <div class="wpLayersEmpty" id="wpLayersEmpty">
              <p>No images yet. Click <b>+ Add images…</b>, drop multiple files, or paste with <kbd>Ctrl+V</kbd>.</p>
            </div>
            <div class="wpLayerList" id="wpLayerList"></div>
            <div class="wpLayerInsp" id="wpLayerInsp" hidden>
              <div class="wpDivider"></div>
              <div class="wpSubHead">
                <span>Selected image</span>
                <button class="wpLinkBtn" id="wpLayerReset">Reset transform</button>
              </div>
              <div class="wpQuickActs" id="wpLayerActs">
                <button data-la="fill" title="Fill whole screen">Fill</button>
                <button data-la="fit" title="Fit inside screen">Fit</button>
                <button data-la="center" title="Center image">Center</button>
                <button data-la="flipX" title="Flip horizontally">Flip H</button>
                <button data-la="flipY" title="Flip vertically">Flip V</button>
              </div>
              ${LAYER_SLIDERS.map((s) => sliderHtml(s, 'data-ly', 'ly')).join('')}
              <div class="wpSegRow">
                <label>Blend mode</label>
                <div class="wpPills" id="wpBlend">
                  ${BLENDS.map(([v, lbl]) => `<button data-val="${v}">${lbl}</button>`).join('')}
                </div>
              </div>
              <p class="wpHintNote">Drag images directly on screen to move, drag corners to resize, or scroll to scale. Shift snaps rotation.</p>
            </div>
          </div>

          <div class="wpPane" data-p="motion">
            <div class="wpSegRow">
              <label>Particles</label>
              <div class="wpPills" id="wpParticles">
                <button data-val="off">Off</button>
                <button data-val="dust">Dust</button>
                <button data-val="snow">Snow</button>
                <button data-val="embers">Embers</button>
                <button data-val="stars">Stars</button>
              </div>
            </div>
            ${SLIDERS.motion.map((s) => sliderHtml(s)).join('')}
          </div>

          <div class="wpPane" data-p="style">
            ${SLIDERS.style.map((s) => sliderHtml(s)).join('')}
          </div>

          <div class="wpPane" data-p="color">
            <div class="wpSubHead">
              <span>Canvas framing</span>
              <button class="wpLinkBtn" id="wpCenterBtn" hidden>Reset framing</button>
            </div>
            ${SLIDERS.color.map((s) => sliderHtml(s)).join('')}
          </div>
        </div>

        <div class="wpFoot">
          <span class="wpFootTip">Drop or Ctrl+V images anytime</span>
          <button class="btn ghost" id="wpResetBtn">Reset effects</button>
        </div>
      </aside>
    `;

    const q = (s) => root.querySelector(s);
    const qa = (s) => [...root.querySelectorAll(s)];

    const setOpen = (v) => {
      open = !!v;
      root.classList.toggle('open', open);
      if (open) emptyDismissed = true;
      if (!open) {
        interact = null;
        if (localLayers && opts.onPreviewLayers) { localLayers = null; opts.onPreviewLayers(null); }
      }
      if (opts.onOpenChange) opts.onOpenChange(open);
      render();
    };

    const pick = async () => {
      const r = await opts.api.pickWallpaper();
      if (r && r.ok) {
        if (r.added && r.added.length) selectedId = r.added[r.added.length - 1];
        subTab = 'layers';
        renderTabs();
        opts.toast(r.count > 1 ? `Added ${r.count} images` : ('Added: ' + r.name), 2200);
        setOpen(true);
      } else if (r && r.error) {
        opts.toast(r.error, 3400);
      }
    };

    const doExport = async () => {
      if (!opts.onExport) return;
      const r = await opts.onExport();
      if (r && r.ok) opts.toast('Saved ' + r.name, 2600);
      else if (r && r.error) opts.toast(r.error, 3400);
    };

    const moveLayer = (id, dir) => {
      const layers = getLayers().map((l) => ({ ...l }));
      const idx = layers.findIndex((l) => l.id === id);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= layers.length) return;
      const [item] = layers.splice(idx, 1);
      layers.splice(to, 0, item);
      commitLayers(layers, true);
      render();
    };

    const duplicateLayer = (id) => {
      const layers = getLayers().map((l) => ({ ...l }));
      if (layers.length >= 24) { opts.toast('Maximum of 24 image layers reached.', 2600); return; }
      const idx = layers.findIndex((l) => l.id === id);
      if (idx < 0) return;
      const copy = {
        ...layers[idx],
        id: 'l_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        x: clamp((layers[idx].x || 0) + 0.04, -1.2, 1.2),
        y: clamp((layers[idx].y || 0) + 0.04, -1.2, 1.2),
      };
      layers.splice(idx + 1, 0, copy);
      selectedId = copy.id;
      commitLayers(layers, true);
      render();
    };

    const deleteLayer = (id) => {
      const layers = getLayers().filter((l) => l.id !== id);
      if (selectedId === id) selectedId = layers.length ? layers[layers.length - 1].id : '';
      commitLayers(layers, true);
      render();
    };

    q('#wpOpenBtn').addEventListener('click', () => setOpen(true));
    q('#wpFabExport').addEventListener('click', doExport);
    q('#wpCloseBtn').addEventListener('click', () => setOpen(false));
    q('#wpEmptyPick').addEventListener('click', pick);
    q('#wpEmptyFx').addEventListener('click', () => { subTab = 'motion'; renderTabs(); setOpen(true); });
    q('#wpPickBtn').addEventListener('click', pick);
    q('#wpExportBtn').addEventListener('click', doExport);
    q('#wpClearBtn').addEventListener('click', () => {
      selectedId = '';
      localLayers = null;
      opts.patch({ wallpaper: { image: '', layers: [] } });
      opts.toast('Returned to studio backdrop', 2000);
    });
    q('#wpResetBtn').addEventListener('click', () => {
      opts.patch({ wallpaper: { ...PRESETS[0].v, drift: DEFAULTS.drift, vignette: DEFAULTS.vignette } });
      opts.toast('Effects reset', 1600);
    });
    q('#wpCenterBtn').addEventListener('click', () => {
      opts.patch({ wallpaper: { fit: 'cover', zoom: 1, panX: 0, panY: 0 } });
    });

    q('#wpPresets').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-pre]');
      if (!b) return;
      const pre = PRESETS.find((x) => x.id === b.dataset.pre);
      if (pre) opts.patch({ wallpaper: { ...pre.v } });
    });

    q('#wpTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-t]');
      if (!b) return;
      subTab = b.dataset.t;
      renderTabs();
    });

    q('#wpParticles').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-val]');
      if (b) opts.patch({ wallpaper: { particles: b.dataset.val } });
    });

    q('#wpBlend').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-val]');
      if (b) updateSelected((l) => { l.blend = b.dataset.val; }, true);
    });

    q('#wpLayerReset').addEventListener('click', () => {
      updateSelected((l, idx) => {
        l.x = 0; l.y = 0; l.rot = 0; l.opacity = 1; l.flipX = false; l.flipY = false; l.radius = 0; l.blend = 'source-over';
        l.fit = idx === 0 ? 'cover' : 'contain';
        l.scale = idx === 0 ? 1 : 0.55;
      }, true);
    });

    q('#wpLayerActs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-la]');
      if (!b) return;
      const act = b.dataset.la;
      updateSelected((l) => {
        if (act === 'fill') { l.fit = 'cover'; l.scale = 1; l.x = 0; l.y = 0; l.rot = 0; }
        else if (act === 'fit') { l.fit = 'contain'; l.scale = 1; l.x = 0; l.y = 0; l.rot = 0; }
        else if (act === 'center') { l.x = 0; l.y = 0; }
        else if (act === 'flipX') { l.flipX = !l.flipX; }
        else if (act === 'flipY') { l.flipY = !l.flipY; }
      }, true);
    });

    q('#wpLayerList').addEventListener('click', (e) => {
      const row = e.target.closest('.wpLayerRow');
      if (!row) return;
      const id = row.dataset.id;
      const act = e.target.closest('button[data-act]')?.dataset.act;
      if (act === 'vis') {
        const layers = getLayers().map((l) => (l.id === id ? { ...l, visible: l.visible === false } : { ...l }));
        commitLayers(layers, true);
        render();
      } else if (act === 'up') moveLayer(id, 1);
      else if (act === 'down') moveLayer(id, -1);
      else if (act === 'dup') duplicateLayer(id);
      else if (act === 'del') deleteLayer(id);
      else { selectedId = id; render(); }
    });

    q('#wpQuickBar').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-qa]');
      if (!b || !selectedId) return;
      e.stopPropagation();
      const a = b.dataset.qa;
      if (a === 'up') moveLayer(selectedId, 1);
      else if (a === 'down') moveLayer(selectedId, -1);
      else if (a === 'flip') updateSelected((l) => { l.flipX = !l.flipX; }, true);
      else if (a === 'dup') duplicateLayer(selectedId);
      else if (a === 'fit') updateSelected((l) => { l.fit = 'contain'; l.scale = 1; l.x = 0; l.y = 0; l.rot = 0; }, true);
      else if (a === 'del') deleteLayer(selectedId);
    });

    for (const el of qa('input[data-wp]')) {
      const key = el.dataset.wp;
      el.addEventListener('input', () => {
        setSliderFill(el);
        const val = +el.value;
        curWp[key] = val;
        updateSliderOutput(key, val);
        opts.patch({ wallpaper: { [key]: val } });
        if (key === 'zoom' || key === 'panX' || key === 'panY') renderGizmo();
      });
      el.addEventListener('dblclick', () => {
        const def = DEFAULTS[key];
        el.value = String(def);
        setSliderFill(el);
        opts.patch({ wallpaper: { [key]: def } });
      });
      el.addEventListener('keydown', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.stopPropagation();
      });
    }

    for (const el of qa('input[data-ly]')) {
      const key = el.dataset.ly;
      const meta = LAYER_SLIDERS.find((s) => s.key === key);
      el.addEventListener('input', () => {
        setSliderFill(el);
        const val = +el.value;
        updateSelected((l) => { l[key] = val; }, false);
      });
      el.addEventListener('change', () => {
        const val = +el.value;
        updateSelected((l) => { l[key] = val; }, true);
      });
      el.addEventListener('dblclick', () => {
        if (!meta) return;
        el.value = String(meta.def);
        setSliderFill(el);
        updateSelected((l) => { l[key] = meta.def; }, true);
      });
      el.addEventListener('keydown', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.stopPropagation();
      });
    }

    // ---------- Direct on-canvas manipulation (drag, resize corners, rotate handle, wheel scale) ----------
    const stageEl = q('#wpStage');
    const guideX = q('#wpGuideX'), guideY = q('#wpGuideY');
    const hideGuides = () => { guideX.hidden = true; guideY.hidden = true; };

    stageEl.addEventListener('pointerdown', (e) => {
      if (!active || !open || e.button !== 0) return;
      if (e.target.closest('#wpQuickBar')) return;
      const handle = e.target.closest('.wpHandle')?.dataset.h;
      if (handle && selectedId) {
        const sel = getSelected();
        if (!sel) return;
        e.preventDefault(); e.stopPropagation();
        const b = layerBox(sel);
        const startDist = Math.max(12, Math.hypot(e.clientX - b.cx, e.clientY - b.cy));
        const startAng = Math.atan2(e.clientY - b.cy, e.clientX - b.cx);
        interact = {
          mode: handle === 'rot' ? 'rot' : 'scale',
          id: sel.id,
          cx: b.cx, cy: b.cy,
          startScale: sel.scale ?? 1,
          startRot: sel.rot || 0,
          startDist, startAng,
        };
        stageEl.setPointerCapture(e.pointerId);
        return;
      }
      const hit = hitTestLayers(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault(); e.stopPropagation();
        if (selectedId !== hit.id) { selectedId = hit.id; render(); }
        const b = layerBox(hit);
        interact = {
          mode: 'move',
          id: hit.id,
          startX: e.clientX, startY: e.clientY,
          origX: hit.x || 0, origY: hit.y || 0,
          zoom: b.zoom,
        };
        stageEl.setPointerCapture(e.pointerId);
      } else {
        selectedId = '';
        render();
      }
    });

    stageEl.addEventListener('pointermove', (e) => {
      if (!interact) return;
      e.preventDefault();
      const vw = Math.max(1, window.innerWidth), vh = Math.max(1, window.innerHeight);
      if (interact.mode === 'move') {
        const dx = (e.clientX - interact.startX) / (vw * interact.zoom);
        const dy = (e.clientY - interact.startY) / (vh * interact.zoom);
        let nx = clamp(interact.origX + dx, -1.4, 1.4);
        let ny = clamp(interact.origY + dy, -1.4, 1.4);
        const snapX = !e.altKey && Math.abs(nx) < 0.015;
        const snapY = !e.altKey && Math.abs(ny) < 0.015;
        if (snapX) nx = 0;
        if (snapY) ny = 0;
        guideX.hidden = !snapX;
        guideY.hidden = !snapY;
        updateSelected((l) => { l.x = +nx.toFixed(4); l.y = +ny.toFixed(4); }, false);
      } else if (interact.mode === 'scale') {
        const dist = Math.max(8, Math.hypot(e.clientX - interact.cx, e.clientY - interact.cy));
        const ns = clamp(interact.startScale * (dist / interact.startDist), 0.06, 5.5);
        updateSelected((l) => { l.scale = +ns.toFixed(3); }, false);
      } else if (interact.mode === 'rot') {
        const ang = Math.atan2(e.clientY - interact.cy, e.clientX - interact.cx);
        let deg = interact.startRot + ((ang - interact.startAng) * 180) / Math.PI;
        deg = ((((deg + 180) % 360) + 360) % 360) - 180;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        else if (Math.abs(deg) < 2.5) deg = 0;
        updateSelected((l) => { l.rot = Math.round(deg); }, false);
      }
    });

    const endInteract = () => {
      if (!interact) return;
      interact = null;
      hideGuides();
      if (localLayers) {
        const final = localLayers.map((l) => ({ ...l }));
        commitLayers(final, true);
        render();
      }
    };
    stageEl.addEventListener('pointerup', endInteract);
    stageEl.addEventListener('pointercancel', endInteract);
    stageEl.addEventListener('lostpointercapture', endInteract);

    stageEl.addEventListener('wheel', (e) => {
      if (!active || !open || !selectedId) return;
      e.preventDefault();
      if (e.shiftKey) {
        const step = e.deltaY < 0 ? 5 : -5;
        updateSelected((l) => {
          let deg = (l.rot || 0) + step;
          if (deg > 180) deg -= 360;
          if (deg < -180) deg += 360;
          l.rot = Math.round(deg);
        }, true);
      } else {
        const factor = e.deltaY < 0 ? 1.07 : 1 / 1.07;
        updateSelected((l) => { l.scale = +clamp((l.scale ?? 1) * factor, 0.06, 5.5).toFixed(3); }, true);
      }
    }, { passive: false });

    // Keyboard nudging & layer management while editing
    window.addEventListener('keydown', (e) => {
      if (!active || !open || !selectedId) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const step = e.shiftKey ? 0.05 : 0.01;
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); updateSelected((l) => { l.x = +clamp((l.x || 0) - step, -1.4, 1.4).toFixed(4); }, true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); updateSelected((l) => { l.x = +clamp((l.x || 0) + step, -1.4, 1.4).toFixed(4); }, true); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); updateSelected((l) => { l.y = +clamp((l.y || 0) - step, -1.4, 1.4).toFixed(4); }, true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); updateSelected((l) => { l.y = +clamp((l.y || 0) + step, -1.4, 1.4).toFixed(4); }, true); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); deleteLayer(selectedId); }
      else if (e.key === ']') { e.preventDefault(); e.stopImmediatePropagation(); moveLayer(selectedId, 1); }
      else if (e.key === '[') { e.preventDefault(); e.stopImmediatePropagation(); moveLayer(selectedId, -1); }
    }, true);

    window.addEventListener('resize', () => { if (active && open) renderGizmo(); }, { passive: true });

    const drawer = q('#wpDrawer');
    drawer.addEventListener('mouseenter', () => { hovering = true; });
    drawer.addEventListener('mouseleave', () => { hovering = false; });

    // Drag-and-drop one or multiple image files anywhere onto the screen while on Wallpaper Maker
    const isFileDrag = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!active || !isFileDrag(e)) return;
      e.preventDefault();
      dragDepth++;
      root.classList.add('dragging');
    });
    window.addEventListener('dragover', (e) => {
      if (!active || !isFileDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (e) => {
      if (!active || !isFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) root.classList.remove('dragging');
    });
    window.addEventListener('drop', async (e) => {
      if (!active || !isFileDrag(e)) return;
      e.preventDefault();
      dragDepth = 0;
      root.classList.remove('dragging');
      const files = Array.from(e.dataTransfer.files || []).filter((f) => /^image\//i.test(f.type) || /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(f.name));
      if (!files.length) { opts.toast('Drop image files (PNG, JPG, WebP, GIF, BMP, or AVIF)', 3000); return; }
      const withPath = [], withoutPath = [];
      for (const f of files) {
        const p = opts.api.pathOf ? opts.api.pathOf(f) : '';
        if (p) withPath.push(p); else withoutPath.push(f);
      }
      let totalAdded = 0, lastAddedId = '', lastName = '', lastErr = '';
      if (withPath.length) {
        const r = opts.api.addWallpaperFiles ? await opts.api.addWallpaperFiles(withPath) : await opts.api.setWallpaperFile(withPath[0]);
        if (r && r.ok) {
          totalAdded += r.count || 1;
          lastName = r.name || '';
          if (r.added && r.added.length) lastAddedId = r.added[r.added.length - 1];
        } else if (r && r.error) lastErr = r.error;
      }
      for (const f of withoutPath) {
        const buf = await f.arrayBuffer();
        const ext = (f.name.match(/\.([a-z0-9]+)$/i) || ['', 'png'])[1];
        const r = await opts.api.setWallpaperData(new Uint8Array(buf), ext);
        if (r && r.ok) {
          totalAdded++;
          lastName = r.name || f.name;
          if (r.added && r.added.length) lastAddedId = r.added[r.added.length - 1];
        } else if (r && r.error) lastErr = r.error;
      }
      if (totalAdded > 0) {
        if (lastAddedId) selectedId = lastAddedId;
        subTab = 'layers';
        renderTabs();
        opts.toast(totalAdded > 1 ? `Added ${totalAdded} images` : ('Added: ' + lastName), 2200);
        setOpen(true);
      } else if (lastErr) {
        opts.toast(lastErr, 3400);
      }
    });

    // Ctrl+V paste image from clipboard as a new layer while on Wallpaper Maker
    window.addEventListener('paste', async (e) => {
      if (!active) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
      const imgItem = items.find((it) => /^image\//i.test(it.type));
      if (!imgItem) return;
      e.preventDefault();
      const blob = imgItem.getAsFile();
      if (!blob) return;
      const ext = (imgItem.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      const buf = await blob.arrayBuffer();
      const r = await opts.api.setWallpaperData(new Uint8Array(buf), ext);
      if (r && r.ok) {
        if (r.added && r.added.length) selectedId = r.added[r.added.length - 1];
        subTab = 'layers';
        renderTabs();
        opts.toast('Image pasted as new layer', 2200);
        setOpen(true);
      } else if (r && r.error) opts.toast(r.error, 3400);
    });

    renderTabs();
  }

  function renderTabs() {
    if (!root) return;
    for (const b of root.querySelectorAll('#wpTabs button')) {
      const on = b.dataset.t === subTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    }
    for (const p of root.querySelectorAll('.wpPane')) p.classList.toggle('on', p.dataset.p === subTab);
  }

  function findSliderMeta(key) {
    for (const list of Object.values(SLIDERS)) for (const s of list) if (s.key === key) return s;
    return null;
  }

  function updateSliderOutput(key, val) {
    const s = findSliderMeta(key);
    if (!s || !root) return;
    const out = root.querySelector('#wpo-' + key);
    if (out) out.textContent = s.fmt(val);
    const ctrl = root.querySelector(`[data-ctrl="wp-${key}"]`);
    if (ctrl) {
      const isLit = Math.abs(val - DEFAULTS[key]) > 0.004 && !(key === 'vignette' && val < 0.005);
      ctrl.classList.toggle('lit', isLit);
    }
  }

  function presetMatches(w, pv) {
    for (const [k, v] of Object.entries(pv)) {
      if (typeof v === 'number') { if (Math.abs((w[k] ?? DEFAULTS[k]) - v) > 0.025) return false; }
      else if (w[k] !== v) return false;
    }
    return true;
  }

  function renderGizmo() {
    if (!root) return;
    const stageEl = root.querySelector('#wpStage');
    const gizmo = root.querySelector('#wpGizmo');
    const qbar = root.querySelector('#wpQuickBar');
    const layers = getLayers();
    const showStage = active && open && layers.length > 0;
    stageEl.classList.toggle('on', showStage);
    const sel = showStage ? getSelected() : null;
    if (!sel || sel.visible === false) {
      gizmo.hidden = true;
      qbar.hidden = true;
      return;
    }
    const b = layerBox(sel);
    gizmo.hidden = false;
    gizmo.style.left = b.cx + 'px';
    gizmo.style.top = b.cy + 'px';
    gizmo.style.width = b.w + 'px';
    gizmo.style.height = b.h + 'px';
    gizmo.style.transform = `translate(-50%, -50%) rotate(${b.rot}deg)`;

    const idx = layers.findIndex((l) => l.id === sel.id);
    qbar.hidden = false;
    const drawerLeft = window.innerWidth - Math.min(344, window.innerWidth - 32) - 28;
    const barX = clamp(b.cx, 130, Math.max(130, drawerLeft - 120));
    const belowY = b.cy + b.h / 2 + 16;
    const barY = belowY < window.innerHeight - 54 ? belowY : Math.max(58, b.cy - b.h / 2 - 48);
    qbar.style.left = barX + 'px';
    qbar.style.top = barY + 'px';
    const upBtn = qbar.querySelector('[data-qa="up"]');
    const dnBtn = qbar.querySelector('[data-qa="down"]');
    if (upBtn) upBtn.disabled = idx >= layers.length - 1;
    if (dnBtn) dnBtn.disabled = idx <= 0;
  }

  function renderLayerInspector() {
    if (!root) return;
    const insp = root.querySelector('#wpLayerInsp');
    const sel = getSelected();
    if (!insp) return;
    insp.hidden = !sel;
    if (!sel) return;
    for (const s of LAYER_SLIDERS) {
      const el = root.querySelector('#ly-' + s.key);
      const out = root.querySelector('#lyo-' + s.key);
      const val = sel[s.key] !== undefined ? +sel[s.key] : s.def;
      if (el && document.activeElement !== el) {
        el.value = String(val);
        setSliderFill(el);
      }
      if (out) out.textContent = s.fmt(val);
    }
    for (const b of root.querySelectorAll('#wpBlend button')) {
      b.classList.toggle('active', b.dataset.val === (sel.blend || 'source-over'));
    }
    const flipXBtn = root.querySelector('#wpLayerActs [data-la="flipX"]');
    const flipYBtn = root.querySelector('#wpLayerActs [data-la="flipY"]');
    if (flipXBtn) flipXBtn.classList.toggle('active', !!sel.flipX);
    if (flipYBtn) flipYBtn.classList.toggle('active', !!sel.flipY);
  }

  function render() {
    if (!root) return;
    const w = curWp;
    const layers = getLayers();
    const hasImg = layers.length > 0;
    if (hasImg && selectedId && !layers.some((l) => l.id === selectedId)) {
      selectedId = layers[layers.length - 1].id;
    }

    root.classList.toggle('on', active);
    root.classList.toggle('open', active && open);

    const empty = root.querySelector('#wpEmpty');
    if (empty) empty.hidden = !active || hasImg || open || emptyDismissed;

    const fabLabel = root.querySelector('#wpFabLabel');
    if (fabLabel) fabLabel.textContent = hasImg ? 'Edit Wallpaper' : 'Add Images';
    const fabExp = root.querySelector('#wpFabExport');
    if (fabExp) fabExp.hidden = !hasImg;

    const sel = getSelected() || (hasImg ? layers[layers.length - 1] : null);
    const nameEl = root.querySelector('#wpImgName');
    if (nameEl) {
      if (!hasImg) nameEl.textContent = 'Studio backdrop';
      else if (layers.length === 1) nameEl.textContent = layers[0].name || 'Custom image';
      else nameEl.textContent = `${layers.length} images · ${(sel && sel.name) || ''}`;
    }
    const clearBtn = root.querySelector('#wpClearBtn');
    if (clearBtn) clearBtn.hidden = !hasImg;

    const thumbEl = root.querySelector('#wpThumb');
    const previewMedia = sel && mediaMap[sel.file];
    if (thumbEl) {
      if (previewMedia && previewMedia.url) {
        if (!thumbEl.firstElementChild || thumbEl.firstElementChild.tagName !== 'IMG' || thumbEl.firstElementChild.src !== previewMedia.url) {
          thumbEl.innerHTML = `<img src="${esc(previewMedia.url)}" alt="">`;
        }
      } else if (!thumbEl.querySelector('svg')) {
        thumbEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>';
      }
    }

    // Layer list (topmost first)
    const emptyLayers = root.querySelector('#wpLayersEmpty');
    const listEl = root.querySelector('#wpLayerList');
    if (emptyLayers) emptyLayers.hidden = hasImg;
    if (listEl) {
      const display = [...layers].reverse();
      listEl.innerHTML = display.map((l, revIdx) => {
        const realIdx = layers.length - 1 - revIdx;
        const m = mediaMap[l.file];
        const isSel = l.id === selectedId;
        const hiddenCls = l.visible === false ? ' muted' : '';
        return `<div class="wpLayerRow${isSel ? ' sel' : ''}${hiddenCls}" data-id="${esc(l.id)}">
          <div class="wpLayerThumb">${m && m.url ? `<img src="${esc(m.url)}" alt="">` : ''}</div>
          <div class="wpLayerInfo">
            <span class="wpLayerName">${esc(l.name || 'Image')}</span>
            <span class="wpLayerSub">${Math.round((l.scale ?? 1) * 100)}%${l.rot ? ` · ${Math.round(l.rot)}°` : ''}${l.visible === false ? ' · Hidden' : ''}</span>
          </div>
          <div class="wpLayerBtns">
            <button data-act="vis" title="${l.visible === false ? 'Show layer' : 'Hide layer'}">${l.visible === false ? '○' : '●'}</button>
            <button data-act="up" title="Bring forward" ${realIdx >= layers.length - 1 ? 'disabled' : ''}>↑</button>
            <button data-act="down" title="Send backward" ${realIdx <= 0 ? 'disabled' : ''}>↓</button>
            <button data-act="dup" title="Duplicate">⧉</button>
            <button data-act="del" class="danger" title="Remove">✕</button>
          </div>
        </div>`;
      }).join('');
    }
    renderLayerInspector();
    renderGizmo();

    for (const b of root.querySelectorAll('#wpPresets .wpPre')) {
      const pre = PRESETS.find((x) => x.id === b.dataset.pre);
      b.classList.toggle('active', !!(pre && presetMatches(w, pre.v)));
    }
    for (const b of root.querySelectorAll('#wpParticles button')) b.classList.toggle('active', b.dataset.val === w.particles);

    const moved = Math.abs((w.zoom ?? 1) - 1) > 0.01 || Math.abs(w.panX || 0) > 0.005 || Math.abs(w.panY || 0) > 0.005;
    const ctrBtn = root.querySelector('#wpCenterBtn');
    if (ctrBtn) ctrBtn.hidden = !moved;

    for (const list of Object.values(SLIDERS)) {
      for (const s of list) {
        if (s.sep) continue;
        const ctrl = root.querySelector(`[data-ctrl="wp-${s.key}"]`);
        if (ctrl && s.when) ctrl.hidden = !s.when(w);
        const el = root.querySelector('#wp-' + s.key);
        const val = w[s.key] !== undefined ? w[s.key] : DEFAULTS[s.key];
        if (el && document.activeElement !== el) {
          el.value = String(val);
          setSliderFill(el);
        }
        updateSliderOutput(s.key, val);
      }
    }
  }

  window.WallpaperStudio = {
    DEFAULTS,
    init(el, o) {
      root = el;
      opts = o;
      build();
    },
    sync(state, isActive) {
      const wasActive = active;
      active = !!isActive;
      const incoming = { ...DEFAULTS, ...(state && state.wallpaper ? state.wallpaper : {}) };
      if (!interact) curWp = incoming;
      else curWp = { ...incoming, layers: localLayers || incoming.layers };
      const layers = curWp.layers || [];
      if (layers.length && !selectedId) selectedId = layers[layers.length - 1].id;
      if (!active && open) {
        open = false;
        interact = null;
        if (localLayers && opts && opts.onPreviewLayers) { localLayers = null; opts.onPreviewLayers(null); }
        if (opts && opts.onOpenChange) opts.onOpenChange(false);
      }
      if (active && !wasActive && !layers.length) emptyDismissed = false;
      render();
    },
    setLayerMedia(map) {
      mediaMap = map || {};
      render();
    },
    setPreview(url, name) {
      // legacy compat shim
      if (curWp.image && url) mediaMap[curWp.image] = { url, name, w: 16, h: 9 };
      render();
    },
    open() {
      if (!active) return;
      open = true;
      emptyDismissed = true;
      if (opts && opts.onOpenChange) opts.onOpenChange(true);
      render();
    },
    close() {
      if (!open) return;
      open = false;
      interact = null;
      if (localLayers && opts && opts.onPreviewLayers) { localLayers = null; opts.onPreviewLayers(null); }
      if (opts && opts.onOpenChange) opts.onOpenChange(false);
      render();
    },
    toggle() {
      if (open) this.close(); else this.open();
    },
    isOpen: () => active && open,
    isHovering: () => active && hovering,
  };
})();
