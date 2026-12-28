'use strict';

// Shared by the main process (BGRA captures) and renderers (RGBA canvas pixels).
(() => {
  const hex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const distance = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  const light = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  function extract(data, width, height, { bgra = false, hud = false, video = false, previous = null } = {}) {
    if (!data || width < 1 || height < 1 || data.length < width * height * 4) return null;
    // Bin by RGB, then count nearby shades together so a gradient crossing a bin
    // boundary can compete with flat UI elements. Saturation never multiplies area.
    const bins = new Map();
    const peaks = new Float32Array(256);
    let sum = 0, weight = 0;
    // Allow compression noise and a few subtitle/logo pixels in matching bars.
    // Keep at least half of each axis so a dark scene can't crop itself away.
    const blackLine = (start, step, count) => {
      let exceptions = 0;
      for (let j = 0; j < count; j++) {
        const i = (start + j * step) * 4;
        const max = Math.max(data[i], data[i + 1], data[i + 2]);
        const min = Math.min(data[i], data[i + 1], data[i + 2]);
        if ((max > 22 || max - min > 8) && ++exceptions > count * .16) return false;
      }
      return true;
    };
    let top = 0, left = 0;
    if (video) {
      while (top < Math.floor(height / 4) && blackLine(top * width, 1, width) && blackLine((height - top - 1) * width, 1, width)) top++;
      while (left < Math.floor(width / 4) && blackLine(left, width, height) && blackLine(width - left - 1, width, height)) left++;
    }
    const visitPixels = visit => {
      for (let y = top; y < height - top; y++) {
        for (let x = left; x < width - left; x++) {
          const i = (y * width + x) * 4;
          const r = data[i + (bgra ? 2 : 0)], g = data[i + 1], b = data[i + (bgra ? 0 : 2)];
          const edge = hud && (x < width * .1 || x >= width * .9 || y < height * .1 || y >= height * .85);
          const w = (bgra ? 1 : data[i + 3] / 255) * (edge ? .55 : 1);
          if (!w) continue;
          visit(r, g, b, w);
        }
      }
    };
    visitPixels((r, g, b, w) => {
      peaks[Math.max(r, g, b)] += w;
      sum += (.2126 * r + .7152 * g + .0722 * b) * w;
      weight += w;
    });
    if (!weight) return null;
    // A dark background often occupies one bin while the subject spans many.
    // Find a representative peak before clustering. Ignore isolated bright pixels
    // and use the strongest channel so saturated blue counts as visible.
    const peakAt = fraction => {
      let remaining = weight * fraction;
      for (let v = 255; v > 0; v--) if ((remaining -= peaks[v]) <= 0) return v;
      return 0;
    };
    const peak = Math.max(peakAt(.15), Math.min(48, peakAt(.06)));
    const floor = peak >= 20 ? peak * .68 : 0;
    visitPixels((r, g, b, w) => {
      if (Math.max(r, g, b) < floor) return;
      const key = (r >> 5) * 256 + (g >> 5) * 16 + (b >> 5);
      let bin = bins.get(key);
      if (!bin) bins.set(key, bin = { w: 0, rgb: [0, 0, 0] });
      bin.w += w;
      bin.rgb[0] += r * w; bin.rgb[1] += g * w; bin.rgb[2] += b * w;
    });
    for (const bin of bins.values()) bin.rgb = bin.rgb.map(v => v / bin.w);
    const offsets = [-1, 0, 1];
    let main = null;
    for (const [key, bin] of bins) {
      let support = 0;
      const rgb = [0, 0, 0];
      for (const dr of offsets) for (const dg of offsets) for (const db of offsets) {
        const other = bins.get(key + dr * 256 + dg * 16 + db);
        if (!other) continue;
        const w = other.w * Math.max(0, 1 - distance(bin.rgb, other.rgb) / 56);
        support += w;
        for (let j = 0; j < 3; j++) rgb[j] += other.rgb[j] * w;
      }
      // Give dim footage headroom for the scene's own shading. Scale all
      // channels together, leaving midtones, bright colors and true black alone.
      const strongest = Math.max(...rgb) / support;
      const gain = video || hud ? Math.min(2.5, Math.max(1, Math.sqrt(128 / Math.max(1, strongest)))) : 1;
      bin.color = rgb.map(v => v / support * gain);
      // Reduce the influence of black letterboxing without discarding dark scenes.
      bin.score = support * (Math.max(...bin.color) < 9 ? .35 : 1);
      if (!main || bin.score > main.score) main = bin;
    }
    // If two regions trade a few pixels, keep the existing dominant region.
    // A cut has no matching region and takes effect on the very next sample.
    if (previous?.pal) {
      const prior = previous.pal[2].slice(1).match(/../g).map(v => parseInt(v, 16));
      const threshold = main.score * .90;
      let nearest = 24;
      for (const bin of bins.values()) {
        if (bin.score < threshold) continue;
        const delta = distance(prior, bin.color);
        if (delta < nearest) { main = bin; nearest = delta; }
      }
    }
    const body = main.color;
    let accent = null;
    for (const bin of bins.values()) {
      if (bin.score < weight * .06 || distance(body, bin.color) < 55) continue;
      if (!accent || bin.score > accent.score) accent = bin;
    }
    // Keep the main stop literal. Derive shadows and highlights without rotating hue.
    // Most scene pixels use the first two stops. Let both follow the source
    // exposure instead of capping even a white frame at 26 and 86.
    const shade = scale => body.map(v => v * scale);
    const high = accent ? accent.color : body;
    const target = Math.min(.68, light(high) + .36);
    const lift = Math.max(.18, (target - light(high)) / Math.max(.01, 1 - light(high)));
    return { pal: [shade(.42), shade(.79), body, high.map(v => v + (255 - v) * lift)].map(hex),
      luma: Math.round(sum / (255 * weight) * 100) / 100 };
  }

  function duration(previous, next, surfVideo = false) {
    const cut = !previous || distance(previous[2], next[2]) > .26;
    if (surfVideo) return cut ? 100 : 180;
    return cut ? 240 : 650;
  }
  function ease(elapsed, ms) {
    const t = Math.min(1, Math.max(0, elapsed / ms));
    return t * t * (3 - 2 * t);
  }
  function brightness(luma, audio, beat, reactivity, scene) {
    if (luma == null) return 1;
    const level = audio[0] * .55 + audio[1] * .30 + audio[2] * .15;
    // The palette already carries exposure. Compensate for scene shading and
    // shader roll-off without attenuating dark frames or saturated blues twice.
    // Nebula additionally multiplies its palette by cloud density and dust.
    const base = (1.28 + .10 * luma) * (scene === 'nebula' ? 1.65 : 1);
    return base + (reactivity > 0 ? Math.min(.65, level * .42 + (beat || 0) * reactivity * .28) : 0);
  }

  // Only the renderer owning the decoder can sample it. Refresh paused frames
  // occasionally so the main process doesn't expire their palette.
  function sampleVideo(video, source, send) {
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 18;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let busy = false, last = null;
    setInterval(async () => {
      const name = source();
      if (name == null) {
        if (last) send({ type: 'content-pic-in', kind: 'video', clear: true });
        last = null;
        return;
      }
      if (busy || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      const time = video.currentTime, url = video.currentSrc, now = performance.now();
      if (video.paused && last && last.url === url && last.time === time && now - last.at < 5000) return;
      busy = true;
      let bmp;
      try {
        if (typeof createImageBitmap === 'function') bmp = await createImageBitmap(video, { resizeWidth: 32, resizeHeight: 18, resizeQuality: 'low' });
        if (source() !== name || video.currentSrc !== url) return;
        ctx.drawImage(bmp || video, 0, 0, 32, 18);
        const rgba = new Uint8Array(ctx.getImageData(0, 0, 32, 18).data.buffer);
        send({ type: 'content-pic-in', kind: 'video', w: 32, h: 18, rgba, name });
        last = { time, url, at: now };
      } catch { /* unready or inaccessible frame */ }
      finally { if (bmp) bmp.close(); busy = false; }
    }, 1000);
  }
  const colors = { extract, duration, ease, brightness, sampleVideo };
  if (typeof module !== 'undefined') module.exports = colors;
  else window.DriftColors = colors;
})();
