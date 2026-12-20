/* Drift — audio engine (runs in one hidden window so sound never doubles across monitors) */
(async () => {
  const api = window.drift;
  let S = (await api.init()).state;
  const ctx = new AudioContext({ latencyHint: 'playback' });
  const T = () => ctx.currentTime;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };

  // ---------- graph ----------
  const master = G(0), comp = ctx.createDynamicsCompressor(), analyser = ctx.createAnalyser();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.02; comp.release.value = 0.4;
  analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.75;
  // out: the volume mixer's master, after the analyser so the visuals still have the music to follow
  const out = ctx.createGain();
  const outLevel = () => { const x = S.mixer || {}; return x.mute ? 0 : (isFinite(x.master) ? x.master : 1); };
  out.gain.value = outLevel();
  master.connect(comp); comp.connect(analyser); analyser.connect(out); out.connect(ctx.destination);
  const musicBus = G(0), natureBus = G(1), genBus = G(0), fileBus = G(1);
  // the volume mixer's two levels: Ambient (the generated music and the nature sounds: music.volume) and Media (music from the
  // Media tab, with the videos: video.volume)
  const ambLvl = G(0), natLvl = G(1), mediaLvl = G(0);
  musicBus.connect(master); natureBus.connect(natLvl); natLvl.connect(master); genBus.connect(ambLvl); ambLvl.connect(musicBus); fileBus.connect(mediaLvl); mediaLvl.connect(musicBus);
  const mix = () => S.mixer || {};
  const ambGain = () => (mix().ambientMute ? 0 : S.music.volume * S.music.volume);
  const mediaGain = () => (mix().mediaMute ? 0 : S.video.volume * S.video.volume);

  // reverb (generated impulse response, built lazily on first generative music use) + echo for bells
  const reverb = ctx.createConvolver();
  let reverbReady = false;
  function ensureReverb() {
    if (reverbReady) return;
    reverbReady = true;
    const len = Math.floor(ctx.sampleRate * 5), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    reverb.buffer = ir;
  }
  const revIn = G(1), revOut = G(0.55); revIn.connect(reverb); reverb.connect(revOut); revOut.connect(genBus);
  const echo = ctx.createDelay(2), echoFb = G(0.42), echoIn = G(1);
  echo.delayTime.value = 0.52; echoIn.connect(echo); echo.connect(echoFb); echoFb.connect(echo); echo.connect(revIn); echo.connect(genBus);

  // ---------- generative music ----------
  const PRESETS = {
    pads:  { root: 48, scale: [0, 2, 4, 7, 9, 11],    wave: 'triangle', atk: 3.5, rel: 7,  gap: [2.2, 5.0], octs: [0, 1, 1, 2], cutoff: 1500, bell: 0.16, level: 0.085, drone: 0.05,  moves: [0, 5, -3, 7] },
    space: { root: 36, scale: [0, 3, 5, 7, 10],       wave: 'sine',     atk: 7,   rel: 11, gap: [3.5, 7.5], octs: [0, 1, 2],    cutoff: 900,  bell: 0.05, level: 0.12,  drone: 0.11,  moves: [0, -2, 3, 5] },
    bells: { root: 60, scale: [0, 2, 4, 7, 9],        wave: 'sine',     atk: 2.5, rel: 6,  gap: [1.1, 3.4], octs: [0, 0, 1],    cutoff: 2600, bell: 0.82, level: 0.06,  drone: 0.035, moves: [0, 5, 7, -5] },
    dawn:  { root: 53, scale: [0, 2, 4, 6, 7, 9, 11], wave: 'sawtooth', atk: 3,   rel: 6,  gap: [1.8, 4.2], octs: [0, 1, 1, 2], cutoff: 1100, bell: 0.32, level: 0.045, drone: 0.04,  moves: [0, 2, 7, -5] },
  };
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let nextNote = 0, nextChord = 0, chord = 0, lastDeg = 0;

  function padNote(P, midi) {
    const t = T(), f = hz(midi), hold = rand(1.5, 4);
    const env = G(0), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = P.cutoff * rand(0.7, 1.3); lp.Q.value = 0.4;
    lp.frequency.setTargetAtTime(P.cutoff * 0.5, t + P.atk, P.rel);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(P.level, t + P.atk);
    env.gain.setTargetAtTime(0, t + P.atk + hold, P.rel / 3);
    const end = t + P.atk + hold + P.rel * 2;
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = P.wave; o.frequency.value = f; o.detune.value = det + rand(-2, 2);
      o.connect(lp); o.start(t); o.stop(end);
    }
    const pan = ctx.createStereoPanner(); pan.pan.value = rand(-0.6, 0.6);
    lp.connect(env); env.connect(pan); pan.connect(genBus); pan.connect(revIn);
    setTimeout(() => { pan.disconnect(); }, (end - t + 1) * 1000);
  }
  function bellNote(P, midi) {
    const t = T(), f = hz(midi + 12), env = G(0), pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.7, 0.7);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(P.level * 1.6, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 5.5);
    [[1, 1], [2.0, 0.28], [3.01, 0.09]].forEach(([mul, amp]) => {
      const o = ctx.createOscillator(), g = G(amp); o.type = 'sine'; o.frequency.value = f * mul;
      o.connect(g); g.connect(env); o.start(t); o.stop(t + 5.6);
    });
    env.connect(pan); pan.connect(genBus); pan.connect(echoIn); pan.connect(revIn);
    setTimeout(() => pan.disconnect(), 12000);
  }

  // drone: root + fifth + sub, always running, level follows preset
  const droneGain = G(0), droneLp = ctx.createBiquadFilter(); droneLp.type = 'lowpass'; droneLp.frequency.value = 420;
  const dr = [0, 7, -12].map((_, i) => { const o = ctx.createOscillator(); o.type = i === 1 ? 'sine' : 'triangle'; const g = G([0.6, 0.3, 0.5][i]); o.connect(g); g.connect(droneLp); o.start(); return o; });
  droneLp.connect(droneGain); droneGain.connect(genBus); droneGain.connect(revIn);
  { const l = ctx.createOscillator(), lg = G(120); l.frequency.value = 0.045; l.connect(lg); lg.connect(droneLp.frequency); l.start(); }
  function tuneDrone(P, glide) {
    const r = P.root + chord - 12;
    [0, 7, -12].forEach((iv, i) => dr[i].frequency.setTargetAtTime(hz(r + iv), T(), glide));
    droneGain.gain.setTargetAtTime(P.drone, T(), 2.5);
  }

  // watching with a friend who has music on: theirs plays here in place of ours
  const theirs = () => !!S.p2p && S.p2p.role === 'guest' && !!S.p2p.music;
  let genOn = false, curPreset = null, genWired = false, genCut = null, curHush = false;
  genBus.disconnect();
  function tickMusic() {
    const P = PRESETS[S.music.preset] || PRESETS.pads;
    const silentAmb = curHush || (ambGain() === 0 && pcs.size === 0);
    const on = S.music.playing && S.music.source === 'generative' && !theirs() && !silentAmb;
    // Off, once it has faded and the reverb has rung out, the whole generative branch (drone, 5 s reverb, echo) is unplugged:
    // Chromium only works out nodes something is listening to, and otherwise they ran, silent, all day
    if (on) {
      ensureReverb();
      clearTimeout(genCut); genCut = null;
      if (!genWired) { genBus.connect(ambLvl); genBus.connect(shareBus); genWired = true; }
    } else if (genWired && !genCut) genCut = setTimeout(() => { genCut = null; if (!genOn && genWired) { genBus.disconnect(); genWired = false; maybeSuspend(); } }, 12000);
    if (on !== genOn || curPreset !== S.music.preset) {
      if (on && (curPreset !== S.music.preset || !genOn)) { chord = 0; nextChord = T() + rand(35, 60); nextNote = T() + 0.3; tuneDrone(P, 0.8); }
      genOn = on; curPreset = S.music.preset;
      genBus.gain.setTargetAtTime(on ? 1 : 0, T(), on ? 0.6 : 1.2);
    }
    if (!on) return;
    const t = T();
    if (t >= nextChord) { chord = pick(P.moves); nextChord = t + rand(35, 65); tuneDrone(P, 3); }
    if (t >= nextNote) {
      // wander by small steps so melodies feel connected rather than random
      lastDeg = Math.max(0, Math.min(P.scale.length - 1, lastDeg + pick([-2, -1, -1, 1, 1, 2, 3])));
      const midi = P.root + chord + P.scale[lastDeg] + 12 * pick(P.octs);
      if (Math.random() < P.bell) bellNote(P, midi); else padNote(P, midi);
      if (Math.random() < 0.3) padNote(P, P.root + chord + pick([0, 7]) + (P.root < 45 ? 12 : 0));   // anchor tone
      nextNote = t + rand(P.gap[0], P.gap[1]);
    }
  }

  // ---------- nature sounds (built lazily and unplugged when silent so Chromium computes zero DSP at idle) ----------
  function noiseBuf(kind, secs) {
    const len = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') d[i] = w; else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      }
      if (kind !== 'white') { const n = 2000; for (let i = 0; i < n; i++) { const k = i / n; d[len - n + i] = d[len - n + i] * (1 - k) + d[i] * k; } }  // seamless loop
    }
    return b;
  }
  let white = null, brown = null;
  const getWhite = () => white || (white = noiseBuf('white', 4));
  const getBrown = () => brown || (brown = noiseBuf('brown', 7));
  const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 2); return s; };
  const filt = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const lfo = (rate, depth, target) => { const o = ctx.createOscillator(), g = G(depth); o.frequency.value = rate; o.connect(g); g.connect(target); o.start(); };
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
  const N = { rain: G(0), waves: G(0), wind: G(0), fire: G(0) };
  const natBuilt = { rain: false, waves: false, wind: false, fire: true };
  const natWired = { rain: false, waves: false, wind: false, fire: false };
  const natCut = { rain: null, waves: null, wind: null, fire: null };
  function ensureNature(k) {
    if (natBuilt[k]) return;
    natBuilt[k] = true;
    if (k === 'rain') {
      chain(src(getWhite()), filt('highpass', 1300), filt('lowpass', 7500), G(0.16), N.rain);
      chain(src(getBrown()), filt('lowpass', 320), G(0.35), N.rain);
    } else if (k === 'waves') {
      const lp = filt('lowpass', 520), sw = G(0.5); chain(src(getBrown()), lp, sw, G(1.1), N.waves); lfo(0.105, 330, lp.frequency); lfo(0.105, 0.38, sw.gain);
      const foam = G(0.035); chain(src(getWhite()), filt('highpass', 2800), foam, N.waves); lfo(0.105, 0.03, foam.gain);
    } else if (k === 'wind') {
      const bp = filt('bandpass', 520, 0.9), sw = G(0.5); chain(src(getWhite()), bp, sw, G(0.55), N.wind); lfo(0.07, 240, bp.frequency); lfo(0.19, 110, bp.frequency); lfo(0.05, 0.3, sw.gain);
    }
  }
  function syncNatureBranches() {
    const canHear = S.music.playing && ambGain() > 0 && outLevel() > 0;
    for (const k of Object.keys(N)) {
      const on = canHear && (S.music.nature[k] || 0) > 0.01;
      if (on) {
        ensureNature(k);
        clearTimeout(natCut[k]); natCut[k] = null;
        if (!natWired[k]) { N[k].connect(natureBus); natWired[k] = true; }
      } else if (natWired[k] && !natCut[k]) {
        natCut[k] = setTimeout(() => {
          natCut[k] = null;
          if (!(S.music.playing && ambGain() > 0 && outLevel() > 0 && (S.music.nature[k] || 0) > 0.01) && natWired[k]) {
            N[k].disconnect(); natWired[k] = false; maybeSuspend();
          }
        }, 1200);
      }
    }
  }
  // Fire: crackles and pops only. (A bed of filtered noise under them reads as wind: a hiss as trees rustling, a low one as a
  // wind shaft.) Each crackle is a tiny resonant tick that rises in under a millisecond and dies away (a hard on/off burst of
  // noise clicks like a glitch), placed one by one at random moments rather than in clumps, and sometimes trailing a few smaller sizzles.
  let flare = 0.6, nextFlare = 0, crackAt = 0;
  function crackle(t, size, low) {
    const s = ctx.createBufferSource(), bp = filt('bandpass', low ? rand(500, 1100) : rand(1400, 5200), low ? rand(1, 2) : rand(1.5, 5));
    const g = G(0), pan = ctx.createStereoPanner(), tau = low ? rand(0.018, 0.04) : rand(0.0025, 0.012) * (0.6 + size);
    pan.pan.value = rand(-0.55, 0.55);
    const peak = (low ? 1.6 : 0.9) * size;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.0006); g.gain.setTargetAtTime(0, t + 0.0006, tau);
    s.buffer = getWhite(); s.connect(bp); bp.connect(g); g.connect(pan); pan.connect(N.fire);
    s.start(t, Math.random() * 3.5, tau * 9 + 0.002);
    s.onended = () => pan.disconnect();
  }
  // Called every tick: lays down the fire's crackles up to a little ahead of now, on the audio clock.
  function tickFire() {
    if (!natWired.fire || !(S.music.nature.fire > 0.01 && S.music.playing && ambGain() > 0)) { crackAt = 0; return; }
    const now = T(), ahead = now + 0.25;
    if (now >= nextFlare) { flare = Math.min(1, Math.max(0.25, flare + rand(-0.35, 0.35))); nextFlare = now + rand(0.25, 0.9); }   // the flames flare and settle: busier crackling, not a louder roar
    if (crackAt < now) crackAt = now + rand(0, 0.1);
    while (crackAt < ahead) {
      const r = Math.random(), size = 0.08 + 0.92 * Math.pow(Math.random(), 3.5);   // mostly small ticks, now and then a sharp one
      if (r < 0.01) {                                            // a pop (one every 15 s or so): a knot of sap bursting, then a scatter of sparks
        crackle(crackAt, 0.5 + Math.random() * 0.4, true);
        for (let i = 0, k = 3 + Math.floor(rand(0, 6)); i < k; i++) crackle(crackAt + rand(0.006, 0.22), 0.06 + Math.random() * 0.25, false);
      } else {
        crackle(crackAt, size, false);
        if (r < 0.25) for (let i = 0, k = 1 + Math.floor(rand(0, 4)); i < k; i++) crackle(crackAt + rand(0.01, 0.12), size * rand(0.2, 0.6), false);
      }
      crackAt += -Math.log(1 - Math.random()) / (2.5 + 7 * flare);   // random gaps (2.5–9.5 a second, more when the fire flares)
    }
  }

  // ---------- your own files ----------
  const player = document.getElementById('player');
  ctx.createMediaElementSource(player).connect(fileBus);
  let cur = -1, curPath = '', url = '', loadSeq = 0, errors = 0;
  const title = (p) => p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  // what's playing, for the panel, the Media screen and friends listening: the song's own title and artist from its tags
  // (main.js song-tags), the file's name until they're read or when it has none
  let curTags = null;
  function clearTrack() {
    loadSeq++;       // ignore late file reads, tags and play() replies after eject or failure
    player.pause(); player.removeAttribute('src'); player.load();
    if (url) URL.revokeObjectURL(url);
    url = ''; cur = -1; curPath = ''; curTags = null; errors = 0;
  }
  const sayNow = () => api.now({ title: (curTags && curTags.title) || title(curPath), artist: (curTags && curTags.artist) || '', index: cur });
  async function playIndex(i) {
    const pl = S.music.playlist; if (!pl.length) return;
    i = ((i % pl.length) + pl.length) % pl.length;
    const seq = ++loadSeq, p = pl[i];
    cur = i; curPath = p; curTags = null; sayNow();
    api.songTags(p).then((t) => { if (seq === loadSeq && t && (t.title || t.artist)) { curTags = t; sayNow(); } }).catch(() => {});
    try {
      const { data, mime } = await api.readFile(p);
      if (seq !== loadSeq) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([data], { type: mime }));
      player.src = url;
      if (S.music.playing && S.music.source === 'files') await player.play();
    } catch (e) { if (seq === loadSeq && e.name !== 'AbortError') skipBroken(); }
  }
  function skipBroken() {
    // A decode failure can both reject play() and fire error. Retire this source once.
    if (++errors < S.music.playlist.length) {
      player.removeAttribute('src'); player.load();
      playIndex(cur + 1); return;
    }
    clearTrack();
    if (S.music.source === 'files') api.patch({ music: { playing: false } });
    api.now({ title: 'Couldn’t play this music', index: -1, failed: true });
  }
  function step(dir) {
    const n = S.music.playlist.length; if (!n) return;
    if (S.music.shuffle && n > 1 && dir > 0) { let j; do { j = Math.floor(Math.random() * n); } while (j === cur); playIndex(j); }
    else playIndex(cur + dir);
  }
  player.addEventListener('ended', () => step(1));
  player.addEventListener('playing', () => { errors = 0; });
  player.addEventListener('error', () => { if (player.src && player.error) skipBroken(); });
  // the panel's progress bar: where the song is, twice a second (and right away when it changes)
  let lastPos = '', posTimer = 0;
  const sendPos = () => {
    const d = S.music.source === 'files' && isFinite(player.duration) ? player.duration : 0;
    const p = { type: 'music-pos', t: d ? player.currentTime : 0, d, path: d ? curPath : '' };
    const k = `${p.t.toFixed(1)}|${p.d}|${p.path}`;
    if (k !== lastPos) { lastPos = k; api.cmd(p); }
  };
  const syncPosTimer = () => {
    const on = S.music.source === 'files' && !player.paused;
    if (on && !posTimer) posTimer = setInterval(sendPos, 500);
    else if (!on && posTimer) { clearInterval(posTimer); posTimer = 0; }
  };
  ['loadedmetadata', 'seeked', 'emptied'].forEach((ev) => player.addEventListener(ev, sendPos));
  ['play', 'pause', 'ended', 'emptied'].forEach((ev) => player.addEventListener(ev, syncPosTimer));

  // ---------- Spotify, or a video with its sound on: listen to what the PC is playing so the visuals can react
  // (analysis only, never recorded or replayed). A video's soundtrack plays in the window showing it, not through this window's
  // own sound graph, so the PC's sound is the only place the visuals can hear it. ----------
  // A page in Surf (Spotify's web player, YouTube…) plays in its own tab, so it is the same: only the PC's sound has it.
  const hearPC = () => S.needAudioLevels !== false && (!!(S.spotify || {}).lead || !!S.extMedia || (!!S.videoLeader && !S.video.paused) || !!(S.web || {}).audible);
  let pcStream = null, pcSrc = null, pcAnalyser = null, pcBusy = false, pcFailed = false, pcAgain = false;
  function dropPC() {
    if (pcQuietTimer) { clearInterval(pcQuietTimer); pcQuietTimer = 0; }
    if (pcSrc) { pcSrc.disconnect(); pcSrc = null; }
    if (pcStream) { const st = pcStream; pcStream = null; st.getTracks().forEach((t) => t.stop()); }
    pcAnalyser = null;
  }
  async function listenToPC(on) {
    if (!on) { pcFailed = false; dropPC(); return; }
    if (pcBusy) { pcAgain = true; return; }       // a restart asked for mid set-up runs once this one is done
    if (pcStream || pcFailed) return;
    pcBusy = true;
    try {
      const st = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      st.getVideoTracks().forEach((t) => t.stop());
      if (!st.getAudioTracks().length) throw new Error('no system audio');
      if (!hearPC() || pcAgain) { st.getTracks().forEach((t) => t.stop()); }
      else {
        pcStream = st; pcLastStart = Date.now(); pcAnalyser = ctx.createAnalyser(); pcAnalyser.fftSize = 2048; pcAnalyser.smoothingTimeConstant = 0.75;
        pcSrc = ctx.createMediaStreamSource(st); pcSrc.connect(pcAnalyser);
        if (!pcQuietTimer) pcQuietTimer = setInterval(checkPcQuiet, 1000);
        // the capture ends when Windows' sound output goes away (headphones unplugged, a new default device…): start a new one
        for (const t of st.getAudioTracks()) t.addEventListener('ended', () => { if (pcStream === st) restartPC('capture ended'); });
      }
    } catch (e) { pcFailed = true; console.log('system audio not available: ' + e.message); }
    pcBusy = false;
    if (pcAgain) { pcAgain = false; pcFailed = false; listenToPC(hearPC()); }
  }
  // The PC's sound is heard from whichever output was the default when listening began. When the default changes, that
  // capture keeps going but goes quiet (or ends), and the visuals stop moving, so listen again on the new one.
  let pcLastStart = 0;
  function restartPC(why) {
    if (!hearPC()) return;
    console.log('listening to the PC again: ' + why);
    pcLastStart = Date.now(); pcFailed = false; dropPC(); listenToPC(true);
  }
  let devTimer = 0;
  navigator.mediaDevices.addEventListener('devicechange', () => {       // they come in bursts while Windows settles on the new device
    clearTimeout(devTimer); devTimer = setTimeout(() => restartPC('sound devices changed'), 800);
  });
  // backstop for a change that doesn't announce itself: a capture giving exact digital silence for a while is started again
  // (real music is never exactly zero; a paused song is, which just costs a quiet restart now and then)
  const pcBins = new Uint8Array(1024);
  let pcQuietSince = 0, pcQuietTimer = 0;
  function checkPcQuiet() {
    if (!pcAnalyser || pcBusy) { pcQuietSince = 0; return; }
    pcAnalyser.getByteFrequencyData(pcBins);
    if (pcBins.some((v) => v > 0)) { pcQuietSince = 0; return; }
    const now = Date.now();
    if (!pcQuietSince) pcQuietSince = now;
    else if (now - pcQuietSince > 8000 && now - pcLastStart > 20000) { pcQuietSince = 0; restartPC('capture went silent'); }
  }

  // ---------- watch together: this PC's music goes to friends, or a friend's music plays here ----------
  // Ambient and My music are sent as one live stream (WebRTC, straight between the PCs), so everyone hears the same moment
  // of it. Main passes the set-up messages along, over the watch-together connection. Spotify isn't ours to send.
  const rtcConf = (stun) => ({ iceServers: stun ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] });
  const stereo = (sdp) => sdp.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1;maxaveragebitrate=192000');       // it is music, not a phone call
  const signal = (d, to) => api.cmd({ type: 'rtc', to, d: { ...d, ch: 'music' } });
  // -- sharing: the music before this PC's own volume, so friends set theirs --
  const shareBus = G(0); fileBus.connect(shareBus);
  const pcs = new Map();
  let tap = null;
  function dropPeer(id) { const pc = pcs.get(id); if (pc) { pcs.delete(id); pc.close(); } maybeSuspend(); }
  async function rtcHost(id, d) {
    if (d.type === 'bye') { dropPeer(id); return; }
    if (d.type === 'want') {
      dropPeer(id);
      if (S.p2p.role !== 'host') return;
      if (ctx.state === 'suspended') ctx.resume();
      if (!tap) { tap = ctx.createMediaStreamDestination(); shareBus.connect(tap); }
      const stun = !!S.share.internet, pc = new RTCPeerConnection(rtcConf(stun));
      pcs.set(id, pc); pc.early = [];
      for (const t of tap.stream.getTracks()) pc.addTrack(t, tap.stream);
      pc.onicecandidate = (e) => { if (e.candidate) signal({ type: 'ice', c: e.candidate.toJSON() }, id); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && pcs.get(id) === pc) dropPeer(id); };       // they ask again
      const offer = await pc.createOffer();
      await pc.setLocalDescription({ type: 'offer', sdp: stereo(offer.sdp) });
      if (pcs.get(id) === pc) signal({ type: 'offer', sdp: pc.localDescription.sdp, stun }, id);
      return;
    }
    const pc = pcs.get(id);
    if (!pc) return;
    if (d.type === 'answer') { await pc.setRemoteDescription({ type: 'answer', sdp: String(d.sdp) }); for (const c of pc.early.splice(0)) pc.addIceCandidate(c).catch(() => {}); }
    else if (d.type === 'ice' && d.c) { if (pc.remoteDescription) await pc.addIceCandidate(d.c); else pc.early.push(d.c); }
  }
  // -- listening: their stream joins our sound after the music volume, so the visuals move to it too --
  const remoteBus = G(0); remoteBus.connect(comp);
  const remoteEl = new Audio(); remoteEl.muted = true;       // Chromium only runs a stream from another PC while an element plays it
  let gpc = null, gsrc = null, gWant = false, gAsked = 0, gGood = 0;
  function hangUp() { if (gpc) { const pc = gpc; gpc = null; pc.close(); } if (gsrc) { gsrc.disconnect(); gsrc = null; } remoteEl.srcObject = null; }
  function ask() { hangUp(); gAsked = Date.now(); signal({ type: 'want' }); }
  async function rtcGuest(d) {
    if (!gWant) return;
    if (d.type === 'offer') {
      hangUp();
      if (ctx.state === 'suspended') ctx.resume();
      const pc = gpc = new RTCPeerConnection(rtcConf(!!d.stun));
      pc.ontrack = (e) => {
        if (gpc !== pc || gsrc) return;
        remoteEl.srcObject = e.streams[0]; remoteEl.play().catch(() => {});
        gsrc = ctx.createMediaStreamSource(e.streams[0]); gsrc.connect(remoteBus);
      };
      pc.onicecandidate = (e) => { if (e.candidate) signal({ type: 'ice', c: e.candidate.toJSON() }); };
      pc.setRemoteDescription({ type: 'offer', sdp: String(d.sdp) }).catch(() => {});       // candidates that follow wait their turn behind this
      const ans = await pc.createAnswer();
      await pc.setLocalDescription({ type: 'answer', sdp: stereo(ans.sdp) });
      if (gpc === pc) signal({ type: 'answer', sdp: pc.localDescription.sdp });
    } else if (d.type === 'ice' && d.c && gpc) await gpc.addIceCandidate(d.c);
  }
  let gWatchTimer = 0;
  const syncGWatch = () => {
    if (gWant && !gWatchTimer) gWatchTimer = setInterval(() => {       // no sound for a while (the route failed, their Drift restarted…): ask again
      if (!gWant) return;
      const now = Date.now();
      if (gpc && gpc.connectionState === 'connected') gGood = now; else if (now - Math.max(gAsked, gGood) > 6000) ask();
    }, 2000);
    else if (!gWant && gWatchTimer) { clearInterval(gWatchTimer); gWatchTimer = 0; }
  };
  const lastTargets = new WeakMap();
  const setTarget = (param, val, t, tc) => {
    const prev = lastTargets.get(param);
    if (prev !== undefined && Math.abs(prev - val) < 1e-6) return;
    lastTargets.set(param, val);
    param.setTargetAtTime(val, t, tc);
  };
  function syncShare(hush) {
    const m = S.music, p = S.p2p || {}, t = T(), videoSound = !!S.videoLeader && !S.video.paused;
    if (p.role !== 'host') for (const id of [...pcs.keys()]) dropPeer(id);
    setTarget(shareBus.gain, m.playing && (m.source === 'files' || m.source === 'generative') && !hush ? 1 : 0, t, m.playing ? 0.1 : 0.35);       // when the music gives way here, it does for friends too
    const want = theirs() && p.status === 'connected';
    if (want && !gWant) { gWant = true; syncGWatch(); ask(); } else if (!want && gWant) { gWant = false; syncGWatch(); hangUp(); }
    setTarget(remoteBus.gain, theirs() && !videoSound ? (S.p2p.music.src === 'files' ? mediaGain() : ambGain()) * 1.4 : 0, t, 0.08);       // their music, at the level of its kind here
  }

  // ---------- apply state ----------
  let fading = false, suspTimer = null;
  const anyNatureOn = () => Object.keys(N).some((k) => (S.music.nature[k] || 0) > 0.01);
  const audioNeeded = () => {
    const m = S.music;
    const filesPlaying = m.source === 'files' && m.playing && m.playlist.length > 0 && !theirs() && !curHush;
    const genPlaying = m.source === 'generative' && m.playing && !theirs() && !curHush && (ambGain() > 0 || pcs.size > 0);
    const natPlaying = m.playing && ambGain() > 0 && outLevel() > 0 && anyNatureOn();
    return filesPlaying || genPlaying || natPlaying || hearPC() || !!pcAnalyser || !!pcBusy || !!gsrc || gWant || pcs.size > 0;
  };
  function maybeSuspend() {
    clearTimeout(suspTimer); suspTimer = null;
    if (audioNeeded() || genWired || Object.values(natWired).some(Boolean)) return;
    if (ctx.state === 'running') {
      suspTimer = setTimeout(() => {
        suspTimer = null;
        if (!audioNeeded() && !genWired && !Object.values(natWired).some(Boolean) && ctx.state === 'running') ctx.suspend().catch(() => {});
      }, 2500);
    }
  }
  function apply() {
    const m = S.music, t = T();
    const videoSound = !!S.videoLeader && !S.video.paused;   // the video's own soundtrack takes over from the music (while it plays: a paused video left on one monitor in Mix shouldn't silence it)
    // Settings' "Pause ambient music for other media" (on unless turned off): the generated music waits while a video, a Surf
    // page, Spotify, or another music app plays sound. Off, it carries on underneath. Music from the library always gives way to a video.
    const yieldAmb = S.ambientYields !== false, other = videoSound || !!(S.web || {}).audible || !!S.extMedia;
    curHush = m.source === 'off' || theirs() || (m.source === 'files' ? videoSound : yieldAmb && other);
    if (audioNeeded()) { clearTimeout(suspTimer); suspTimer = null; if (ctx.state === 'suspended') ctx.resume(); }
    if (!fading) setTarget(master.gain, m.playing ? 1 : 0, t, 0.35);
    setTarget(out.gain, outLevel(), t, 0.05);
    syncShare(curHush);
    setTarget(musicBus.gain, curHush ? 0 : 1.4, t, other ? 0.5 : 0.08);
    setTarget(ambLvl.gain, ambGain(), t, 0.08); setTarget(mediaLvl.gain, mediaGain(), t, 0.08);
    setTarget(natLvl.gain, Math.min(1.6, ambGain() / 0.36), t, 0.08);       // the nature sounds as they always were at the usual Ambient level (60%)
    for (const k of Object.keys(N)) setTarget(N[k].gain, Math.pow(m.nature[k] || 0, 1.6), t, 0.1);
    syncNatureBranches();
    // files
    const wantFiles = m.source === 'files' && m.playing && m.playlist.length > 0 && !theirs();
    if (curPath && !m.playlist.includes(curPath)) { clearTrack(); api.now({ title: '', index: -1 }); }
    else if (curPath) { const i = m.playlist.indexOf(curPath); if (i !== cur) { cur = i; sayNow(); } }
    if (wantFiles) { if (!curPath) playIndex(0); else if (player.paused && player.src) player.play().catch(() => {}); }
    else if (!player.paused) player.pause();
    syncPosTimer();
    listenToPC(hearPC());
    tickMusic();
    maybeSuspend();
    syncTick();
  }
  api.on('state', (ns) => { S = ns; apply(); });
  api.on('cmd', (c) => {
    if (c.type === 'next') step(1);
    else if (c.type === 'prev') { if (player.currentTime > 4) player.currentTime = 0; else step(-1); }
    else if (c.type === 'play-index') playIndex(c.index);
    else if (c.type === 'music-seek') { if (isFinite(player.duration)) player.currentTime = Math.max(0, Math.min(player.duration - 0.1, +c.pos || 0)); }
    else if (c.type === 'rtc') { if (c.d && typeof c.d === 'object') (c.from ? rtcHost(c.from, c.d) : rtcGuest(c.d)).catch((e) => console.log('music stream set-up: ' + e.message)); }
    else if (c.type === 'fadeout') { fading = true; master.gain.cancelScheduledValues(T()); master.gain.setTargetAtTime(0, T(), 2.2); }
  });

  // ---------- clock: scheduling + levels for audio-reactive visuals ----------
  const bins = new Uint8Array(analyser.frequencyBinCount);
  const binHz = ctx.sampleRate / analyser.fftSize;
  const band = (lo, hi) => { let s = 0, a = Math.max(1, Math.round(lo / binHz)), b = Math.round(hi / binHz); for (let i = a; i <= b; i++) s += bins[i]; return Math.min(1, (s / (b - a + 1) / 255) * 1.6); };
  let n = 0, silent = true; const slow = [0, 0, 0];
  // 64 log-spaced bands (30 Hz .. 14 kHz) with slow auto-gain so quiet ambient music still moves the visuals
  const NB = 64, edges = Array.from({ length: NB + 1 }, (_, i) => Math.max(1, Math.round((30 * Math.pow(14000 / 30, i / NB)) / binHz)));
  for (let i = 1; i <= NB; i++) if (edges[i] <= edges[i - 1]) edges[i] = edges[i - 1] + 1;
  let gpeak = 0.3; const slowB = new Float32Array(NB), vals = new Float32Array(NB), specOut = new Array(NB).fill(0), waveOut = new Array(NB).fill(128);
  const td = new Uint8Array(analyser.fftSize);
  let bassAvg = 0, prevBass = 0, lastBeat = 0, aclock = 0, lastTick = performance.now(), wGain = 1;
  const beatTimes = [0, 0, 0, 0], lOut = [0, 0, 0];
  let tickTimer = 0;
  function tick() {
    if (ctx.state !== 'running') { silent = true; syncTick(); return; }
    if (++n % 6 === 0) tickMusic();
    if (n % 3 === 0) tickFire();
    if (S.needAudioLevels === false) { silent = true; return; }
    const an = pcAnalyser || analyser;
    an.getByteFrequencyData(bins);
    const r0 = band(30, 250), r1 = band(250, 2000), r2 = band(2000, 9000);
    const quiet = r0 + r1 + r2 < 0.001;
    if (quiet && silent) return;
    // emphasise movement over steady level, so drones don't pin the visuals at full brightness
    slow[0] += (r0 - slow[0]) * 0.02; lOut[0] = Math.max(0, Math.min(1, (r0 - 0.8 * slow[0]) * 2.6));
    slow[1] += (r1 - slow[1]) * 0.02; lOut[1] = Math.max(0, Math.min(1, (r1 - 0.8 * slow[1]) * 2.6));
    slow[2] += (r2 - slow[2]) * 0.02; lOut[2] = Math.max(0, Math.min(1, (r2 - 0.8 * slow[2]) * 2.6));
    const now = performance.now(), dt = Math.min(0.2, (now - lastTick) / 1000); lastTick = now;
    let vmax = 0;
    for (let b = 0; b < NB; b++) {
      let s = 0; const lo = edges[b], hi = Math.min(bins.length - 1, edges[b + 1]);
      for (let i = lo; i < hi; i++) s += bins[i];
      const v = quiet ? 0 : s / Math.max(1, hi - lo) / 255;
      vals[b] = v;
      if (v > vmax) vmax = v;
    }
    gpeak = Math.max(vmax, gpeak * 0.998, 0.25);
    for (let b = 0; b < NB; b++) {
      const v = vals[b] / gpeak, tr = Math.max(0, v - slowB[b]) * 2.5;
      slowB[b] += (v - slowB[b]) * 0.05;
      specOut[b] = Math.round(Math.min(1, Math.pow(v, 1.8) * 0.7 + tr * 0.5) * 255);
    }
    an.getByteTimeDomainData(td);
    let mx = 1; for (let i = 0; i < td.length; i += 8) { const d = Math.abs(td[i] - 128); if (d > mx) mx = d; }
    wGain += (Math.min(5, 90 / mx) - wGain) * 0.1;
    for (let i = 0; i < NB; i++) { let s = 0; for (let j = 0; j < 8; j++) s += td[i * 16 + j] - 128; waveOut[i] = quiet ? 128 : Math.round(Math.max(0, Math.min(255, 128 + (s / 8) * wGain))); }
    // beats: a sudden jump in bass compared with its recent average
    let bs = 0; const b0 = Math.max(1, Math.round(35 / binHz)), b1 = Math.round(160 / binHz);
    for (let i = b0; i <= b1; i++) bs += bins[i];
    const bass = bs / (b1 - b0 + 1) / 255, rise = bass - prevBass; prevBass = bass;   // unclipped: kicks show as a sharp rise
    if (!quiet && rise > 0.045 && bass > bassAvg + 0.06 && now - lastBeat > 280) { lastBeat = now; beatTimes.unshift(Date.now()); beatTimes.length = 4; }
    bassAvg += (bass - bassAvg) * 0.04;
    aclock += dt * lOut[0] * S.reactivity * 1.6;
    api.levels({ l: lOut, s: specOut, w: waveOut, b: beatTimes, a: aclock });
    silent = quiet;
  }
  function syncTick() {
    const on = ctx.state === 'running';
    if (on && !tickTimer) { lastTick = performance.now(); tickTimer = setInterval(tick, 33); }
    else if (!on && tickTimer) { clearInterval(tickTimer); tickTimer = 0; silent = true; }
  }
  ctx.addEventListener('statechange', syncTick);

  apply();
})();
