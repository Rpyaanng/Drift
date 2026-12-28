// Drift — in every page and frame of the PC's own Surf (registered by web.js): says when a video in it is playing, and when its
// frames come late. Every Drift window draws through Chromium's one GPU process, a page's video included, so a busy screen on
// another monitor can keep it waiting for its frames. While one plays the cats nap (app.js tickOverlays), and while its frames
// come late the other screens' scenes draw fewer frames a second (main.js sceneFps), as for a video of Drift's own (app.js onVideoFrame). Late is a frame skipped or shown late, or none at all for two seconds while there's
// plenty downloaded to show (the video starved outright: then there are no frames to find late).
// It runs in the frame's isolated world, so the page's own scripts can't see or change it.
(() => {
  const { ipcRenderer, webFrame } = require('electron');
  const seen = new WeakSet(), vids = new Set();       // { ref: a WeakRef to one of the page's videos, n: its frames shown since the last look }
  let late = 0, cleanAt = performance.now();
  let lastVid = null, mediaSent = false, mediaTimer = null, mediaSeq = 0;
  let backdropOn = false, backdropTimer = null, snapCan = null, snapCtx = null, snapTainted = new WeakSet();
  let snapBusy = false, snapGeneration = 0, lastSnap = null;
  const SNAP_W = 48, SNAP_H = 27;

  // Main-world bridge: reads navigator.mediaSession.metadata (set in the page's world) and captures
  // nexttrack/previoustrack action handlers so Drift's Media tab can display and control Surf videos.
  const K = '__driftMedia' + Math.random().toString(36).slice(2);
  const PAGE = `((K) => {
    const h = new Map();
    const ms = navigator.mediaSession;
    if (ms && typeof ms.setActionHandler === 'function') {
      const orig = ms.setActionHandler.bind(ms);
      ms.setActionHandler = function (a, fn) {
        if (fn) h.set(a, fn); else h.delete(a);
        return orig(a, fn);
      };
    }
    const pickArts = (list) => {
      if (!Array.isArray(list) || !list.length) return [];
      const items = [];
      for (const x of list) {
        if (!x || typeof x.src !== 'string' || !x.src) continue;
        let a = 0;
        const m = /^(\\d+)x(\\d+)/i.exec(String(x.sizes || ''));
        if (m) a = (+m[1] || 0) * (+m[2] || 0);
        try { items.push({ url: new URL(x.src, location.href).href, a }); } catch {}
      }
      items.sort((p, q) => q.a - p.a);
      const out = [];
      for (const it of items) if (!out.includes(it.url)) out.push(it.url);
      return out.slice(0, 6);
    };
    Object.defineProperty(window, K, { value: {
      meta() {
        const md = ms && ms.metadata;
        const actions = (h.has('previoustrack') ? 'b' : '') + (h.has('nexttrack') ? 'n' : '');
        return {
          title: md && md.title ? String(md.title) : '',
          artist: md && md.artist ? String(md.artist) : '',
          album: md && md.album ? String(md.album) : '',
          arts: md ? pickArts(md.artwork) : [],
          actions,
        };
      },
      act(name) {
        const fn = h.get(name);
        if (typeof fn !== 'function') return false;
        try { fn({ action: name }); return true; } catch { return false; }
      },
    } });
  })(${JSON.stringify(K)})`;
  webFrame.executeJavaScript(PAGE).catch(() => {});

  const absUrl = (u) => { try { return u ? new URL(u, location.href).href : ''; } catch { return ''; } };
  const ytInfo = (u) => {
    try {
      const p = new URL(u), host = p.hostname.toLowerCase(), h = host.replace(/^www\.|^m\.|^music\./i, '');
      const music = host === 'music.youtube.com';
      if (h === 'youtu.be') { const id = p.pathname.slice(1).split('/')[0]; return /^[A-Za-z0-9_-]{11}$/.test(id) ? { id, music } : null; }
      if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
        const v = p.searchParams.get('v');
        if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return { id: v, music };
        const m = /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(p.pathname);
        if (m) return { id: m[1], music };
      }
    } catch {}
    return null;
  };
  const readMeta = () => webFrame.executeJavaScript(`window[${JSON.stringify(K)}] ? window[${JSON.stringify(K)}].meta() : null`).catch(() => null);
  const videoOk = (v, hasMeta) => {
    if (!v || !v.isConnected || !v.videoWidth || !v.getClientRects().length) return false;
    if (v.duration > 0 && v.duration < 5) return false;
    if (v.muted && v.loop && !hasMeta) return false;
    return true;
  };
  function activeVideo(hasMeta) {
    let best = null, bestScore = -1;
    for (const rec of vids) {
      const v = rec.ref.deref();
      if (!v || !v.isConnected) { vids.delete(rec); continue; }
      if (!videoOk(v, hasMeta) || v.paused || v.ended) continue;
      const r = v.getBoundingClientRect();
      const score = (!v.muted && v.volume > 0 ? 1e9 : 0) + (r.width * r.height);
      if (score > bestScore) { bestScore = score; best = v; }
    }
    if (best) { lastVid = new WeakRef(best); return best; }
    const prev = lastVid && lastVid.deref();
    if (prev && videoOk(prev, hasMeta)) return prev;
    lastVid = null;
    return null;
  }
  async function sendMedia() {
    const seq = ++mediaSeq;
    const ms = (await readMeta()) || {};
    if (seq !== mediaSeq) return;
    const hasMeta = !!(ms.title || ms.artist);
    const v = activeVideo(hasMeta);
    if (!v) {
      stopBackdrop();
      if (mediaSent) {
        mediaSent = false;
        try { ipcRenderer.send('surf-media', { gone: true }); } catch {}
      }
      return;
    }
    const ogTitle = () => { const el = document.querySelector('meta[property="og:title"]'); return el ? String(el.getAttribute('content') || '').trim() : ''; };
    const ogImage = () => { const el = document.querySelector('meta[property="og:image"], meta[name="twitter:image"]'); return el ? absUrl(el.getAttribute('content') || '') : ''; };
    const title = String(ms.title || document.title || ogTitle() || '').trim();
    const artist = String(ms.artist || '').trim();
    const album = String(ms.album || '').trim();
    const arts = [];
    const addArt = (u) => { if (u && !arts.includes(u) && arts.length < 8) arts.push(u); };
    const yt = ytInfo(location.href);
    const msArts = Array.isArray(ms.arts) ? ms.arts : [];
    if (yt && !yt.music) {
      addArt(`https://i.ytimg.com/vi/${yt.id}/maxresdefault.jpg`);
      for (const u of msArts) addArt(u);
      addArt(`https://i.ytimg.com/vi/${yt.id}/mqdefault.jpg`);
      addArt(`https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`);
    } else {
      for (const u of msArts) addArt(u);
      if (yt) {
        addArt(`https://i.ytimg.com/vi/${yt.id}/maxresdefault.jpg`);
        addArt(`https://i.ytimg.com/vi/${yt.id}/mqdefault.jpg`);
        addArt(`https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`);
      }
    }
    if (v.poster) addArt(absUrl(v.poster));
    if (!yt && window === window.top) addArt(ogImage());
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 1000) : 0;
    const pos = Math.round(Math.max(0, v.currentTime || 0) * 1000);
    const playing = !v.paused && !v.ended;
    const can = 'p' + (dur > 0 ? 's' : '') + (ms.actions || '');
    mediaSent = true;
    try {
      ipcRenderer.send('surf-media', { title, artist, album, arts, playing, muted: !!(v.muted || v.volume === 0), dur, pos, can, hasMeta });
    } catch { /* the page is on its way out */ }
  }
  function scheduleMedia() {
    if (mediaTimer) return;
    mediaTimer = setTimeout(() => { mediaTimer = null; sendMedia(); }, 60);
  }
  function stopBackdrop() {
    snapGeneration++;
    lastSnap = null;
    if (backdropTimer) { clearInterval(backdropTimer); backdropTimer = null; }
  }
  async function snapBackdrop() {
    if (!backdropOn || snapBusy) return;
    let v = lastVid && lastVid.deref();
    if (!v || !v.isConnected || v.paused || v.ended || v.readyState < 2 || !v.videoWidth) v = activeVideo(true);
    if (!v || v.ended || v.seeking || v.readyState < 2 || !v.videoWidth || snapTainted.has(v)) return;
    const time = v.currentTime, src = v.currentSrc, generation = snapGeneration;
    if (v.paused && lastSnap?.ref.deref() === v && lastSnap.src === src && lastSnap.time === time) return;
    snapBusy = true;
    let bitmap;
    try {
      if (!snapCan) {
        snapCan = document.createElement('canvas');
        snapCan.width = SNAP_W; snapCan.height = SNAP_H;
        snapCtx = snapCan.getContext('2d', { willReadFrequently: true });
      }
      // Resize before the CPU readback; never queue work behind a slow frame.
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(v, { resizeWidth: SNAP_W, resizeHeight: SNAP_H, resizeQuality: 'low' });
      }
      if (!backdropOn || generation !== snapGeneration || v.currentSrc !== src ||
          !v.isConnected || v.seeking || (v.paused && v.currentTime !== time)) return;
      snapCtx.drawImage(bitmap || v, 0, 0, SNAP_W, SNAP_H);
      const px = snapCtx.getImageData(0, 0, SNAP_W, SNAP_H).data;
      ipcRenderer.send('surf-media-frame', new Uint8Array(px.buffer, px.byteOffset, px.byteLength));
      lastSnap = { ref: new WeakRef(v), time, src };
    } catch (err) {
      if (err.name === 'SecurityError') {
        snapTainted.add(v);       // cross-origin video without CORS: main samples the page instead
        snapCan = snapCtx = null;
      }
    } finally {
      bitmap?.close();
      snapBusy = false;
    }
  }
  function setBackdrop(mode) {
    backdropOn = !!mode;
    if (!backdropOn) { stopBackdrop(); return; }
    if (!backdropTimer) {
      snapBackdrop();
      backdropTimer = setInterval(snapBackdrop, mode === 'backdrop' ? 140 : mode === 'palette-slow' ? 500 : 250);
    }
  }
  ipcRenderer.on('surf-media-backdrop', (_e, on) => setBackdrop(on));
  ipcRenderer.on('surf-media-do', (_e, cmd) => {
    if (!cmd || typeof cmd !== 'object') return;
    const v = activeVideo(true);
    if (cmd.action === 'toggle') {
      if (!v) return;
      if (v.paused || v.ended) v.play().catch(() => {}); else v.pause();
      scheduleMedia();
    } else if (cmd.action === 'seek') {
      if (!v || !Number.isFinite(v.duration) || !(v.duration > 0)) return;
      v.currentTime = Math.max(0, Math.min(v.duration, (+cmd.value || 0) / 1000));
      scheduleMedia();
    } else if (cmd.action === 'next' || cmd.action === 'prev') {
      const act = cmd.action === 'next' ? 'nexttrack' : 'previoustrack';
      webFrame.executeJavaScript(`window[${JSON.stringify(K)}] && window[${JSON.stringify(K)}].act(${JSON.stringify(act)})`).catch(() => {});
      setTimeout(scheduleMedia, 350);
    }
  });

  function watch(v) {
    if (seen.has(v) || typeof v.requestVideoFrameCallback !== 'function') return;
    const rec = { ref: new WeakRef(v), n: 0 };
    seen.add(v); vids.add(rec);
    v.addEventListener('seeked', () => { if (v.paused && lastVid?.deref() === v) snapBackdrop(); });
    let prev = null, dur = 1;
    for (const ev of ['pause', 'play', 'seeking', 'seeked', 'emptied', 'ratechange']) v.addEventListener(ev, () => { prev = null; });
    for (const ev of ['play', 'pause', 'ended', 'seeked', 'durationchange', 'loadedmetadata', 'emptied', 'volumechange']) v.addEventListener(ev, scheduleMedia);
    const on = (now, md) => {
      v.requestVideoFrameCallback(on);
      rec.n++;
      if (!prev) { prev = { t: now, m: md.mediaTime }; return; }
      const media = md.mediaTime - prev.m, wall = (now - prev.t) / 1000;
      prev = { t: now, m: md.mediaTime };
      if (!(media > 0) || media > 0.5 || wall > 1) return;         // a jump, a loop or a stall that isn't the GPU's doing
      dur = Math.min(dur * 1.01, media);                           // about one frame of this video
      if (media > dur * 1.6 || wall * (v.playbackRate || 1) > media * 1.8 + 0.02) late++;
    };
    v.requestVideoFrameCallback(on);
  }
  const ahead = (v) => { for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.2 && v.buffered.end(i) >= v.currentTime) return v.buffered.end(i) - v.currentTime; return 0; };
  // A video is picked up when it starts playing ('play' doesn't bubble, but a listener on the document catching it on the way
  // down sees it; this runs before the page's own scripts). The look every 2 s runs only while there's one to look at, rather than
  // in every frame of every tab, ads included, for as long as it's open.
  let timer = null;
  document.addEventListener('play', (e) => {
    if (!(e.target instanceof HTMLVideoElement)) return;
    watch(e.target);
    scheduleMedia();
    if (!timer && vids.size) timer = setInterval(look, 2000);
  }, true);
  function look() {
    let playing = false;
    for (const rec of vids) {
      const v = rec.ref.deref();
      if (!v || !v.isConnected) { vids.delete(rec); continue; }
      const frames = rec.n; rec.n = 0;
      if (v.paused || v.ended || !v.videoWidth || !v.getClientRects().length) continue;       // (a sound on its own, or not on the page)
      playing = true;
      if (!frames && ahead(v) > 1) late += 3;       // meant to be playing, plenty downloaded, and not a frame shown
    }
    if (!vids.size || !playing) { clearInterval(timer); timer = null; }       // all gone or paused: wait for the next 'play'
    if (!playing) { late = 0; cleanAt = performance.now(); scheduleMedia(); return; }
    const now = performance.now(), n = late; late = 0;
    let more;
    if (n >= 3) { more = true; cleanAt = now; } else if (n) cleanAt = now;
    else if (now - cleanAt > 10000) { more = false; cleanAt = now; }       // smooth for a while: the others can try more
    try { ipcRenderer.send('surf-video', { playing: true, more }); } catch { /* the page is on its way out */ }
    sendMedia();
  }
})();
