/* Drift — audio engine (runs in one hidden window so sound never doubles across monitors) */
(async () => {
  const api = window.drift;
  let { state: S, houseScore } = await api.init();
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
  const ambFxIn = G(1), ambToneLp = ctx.createBiquadFilter(), ambToneLow = ctx.createBiquadFilter(), ambToneAir = ctx.createBiquadFilter(), ambFxDry = G(1), ambFxOut = G(1);
  ambToneLp.type = 'lowpass'; ambToneLp.frequency.value = 20000; ambToneLp.Q.value = 0.7;
  ambToneLow.type = 'lowshelf'; ambToneLow.frequency.value = 260; ambToneLow.gain.value = 0;
  ambToneAir.type = 'highshelf'; ambToneAir.frequency.value = 1200; ambToneAir.gain.value = 0;
  ambFxIn.connect(ambToneLp); ambToneLp.connect(ambToneLow); ambToneLow.connect(ambToneAir); ambToneAir.connect(ambFxDry); ambFxDry.connect(ambFxOut);
  const mediaToneLp = ctx.createBiquadFilter(), mediaToneLow = ctx.createBiquadFilter(), mediaToneAir = ctx.createBiquadFilter(), mediaFxDry = G(1), mediaFxOut = G(1);
  mediaToneLp.type = 'lowpass'; mediaToneLp.frequency.value = 20000; mediaToneLp.Q.value = 0.7;
  mediaToneLow.type = 'lowshelf'; mediaToneLow.frequency.value = 260; mediaToneLow.gain.value = 0;
  mediaToneAir.type = 'highshelf'; mediaToneAir.frequency.value = 1200; mediaToneAir.gain.value = 0;
  fileBus.connect(mediaToneLp); mediaToneLp.connect(mediaToneLow); mediaToneLow.connect(mediaToneAir); mediaToneAir.connect(mediaFxDry); mediaFxDry.connect(mediaFxOut);
  musicBus.connect(master); natureBus.connect(natLvl); natLvl.connect(master); ambLvl.connect(musicBus); mediaFxOut.connect(mediaLvl); mediaLvl.connect(musicBus);
  let ambFxWired = false, scoreActive = false, scoreTail = null;
  function syncAmbFxWire() {
    const need = genWired || ambFileWired || !!loopFx || scoreActive || scoreTail;
    if (need && !ambFxWired) { ambFxOut.connect(ambLvl); ambFxOut.connect(shareBus); ambFxWired = true; }
    else if (!need && ambFxWired) { ambFxOut.disconnect(); ambFxWired = false; }
  }
  const mix = () => S.mixer || {};
  const moodOf = () => {
    const m = (S.music && S.music.mood) || {};
    const cl = (v, d) => (isFinite(+v) ? Math.max(0, Math.min(1, +v)) : d);
    return { warmth: cl(m.warmth, 0.5), space: cl(m.space, 0.5), pace: cl(m.pace, 0.5), drift: cl(m.drift, 0), applyToMedia: !!m.applyToMedia };
  };
  const paceScale = () => { const p = moodOf().pace; return p <= 0.5 ? 1 + (0.5 - p) * 2.4 : 1 - (p - 0.5) * 1.3; };
  let lastPace = 0.5;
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

  // Lazy reverb + tape drift nodes for Ambient & Media music shaping (unplugged at idle)
  let ambSpaceRev = null, ambSpaceSend = null, ambSpaceOut = null, mediaRev = null, mediaRevSend = null, mediaRevOut = null;
  let driftBuilt = false, driftVinylSrc = null, driftAmbVinyl = null, driftMediaVinyl = null;
  let ambWowDelay = null, mediaWowDelay = null, driftWowDepth = null, driftFlutDepth = null, driftAmbWet = null, driftAmbDry = null, driftMediaWet = null, driftMediaDry = null;
  function ensureAmbSpaceRev() {
    if (ambSpaceRev) return;
    ensureReverb();
    ambSpaceRev = ctx.createConvolver(); ambSpaceRev.buffer = reverb.buffer;
    ambSpaceSend = G(0); ambSpaceOut = G(1.0);
    ambToneAir.connect(ambSpaceSend); ambSpaceSend.connect(ambSpaceRev); ambSpaceRev.connect(ambSpaceOut); ambSpaceOut.connect(ambFxOut);
  }
  function ensureMediaRev() {
    if (mediaRev) return;
    ensureReverb();
    mediaRev = ctx.createConvolver(); mediaRev.buffer = reverb.buffer;
    mediaRevSend = G(0); mediaRevOut = G(1.0);
    mediaToneAir.connect(mediaRevSend); mediaRevSend.connect(mediaRev); mediaRev.connect(mediaRevOut); mediaRevOut.connect(mediaFxOut);
  }
  function ensureDriftNodes() {
    if (driftBuilt) return;
    driftBuilt = true;
    // Two-LFO analog tape wow (0.58 Hz) + flutter (3.6 Hz) on BOTH ambient and media buses
    const wowLfo = ctx.createOscillator(), flutLfo = ctx.createOscillator();
    wowLfo.frequency.value = 0.58; flutLfo.frequency.value = 3.6;
    driftWowDepth = G(0); driftFlutDepth = G(0);
    wowLfo.connect(driftWowDepth); flutLfo.connect(driftFlutDepth);
    wowLfo.start(); flutLfo.start();

    ambWowDelay = ctx.createDelay(0.1); ambWowDelay.delayTime.value = 0.018;
    driftWowDepth.connect(ambWowDelay.delayTime); driftFlutDepth.connect(ambWowDelay.delayTime);
    driftAmbWet = G(0); driftAmbDry = G(1);
    ambFxDry.disconnect();
    ambFxDry.connect(driftAmbDry); driftAmbDry.connect(ambFxOut);
    ambFxDry.connect(ambWowDelay); ambWowDelay.connect(driftAmbWet); driftAmbWet.connect(ambFxOut);

    mediaWowDelay = ctx.createDelay(0.1); mediaWowDelay.delayTime.value = 0.018;
    driftWowDepth.connect(mediaWowDelay.delayTime); driftFlutDepth.connect(mediaWowDelay.delayTime);
    driftMediaWet = G(0); driftMediaDry = G(1);
    mediaFxDry.disconnect();
    mediaFxDry.connect(driftMediaDry); driftMediaDry.connect(mediaFxOut);
    mediaFxDry.connect(mediaWowDelay); mediaWowDelay.connect(driftMediaWet); driftMediaWet.connect(mediaFxOut);

    // Audible warm vinyl crackle bed (reusing getVinylBuffer)
    driftVinylSrc = ctx.createBufferSource(); driftVinylSrc.buffer = getVinylBuffer(); driftVinylSrc.loop = true; driftVinylSrc.start();
    const vLp = ctx.createBiquadFilter(); vLp.type = 'lowpass'; vLp.frequency.value = 5600;
    const vHp = ctx.createBiquadFilter(); vHp.type = 'highpass'; vHp.frequency.value = 240;
    driftAmbVinyl = G(0); driftMediaVinyl = G(0);
    driftVinylSrc.connect(vHp); vHp.connect(vLp);
    vLp.connect(driftAmbVinyl); driftAmbVinyl.connect(ambFxOut);
    vLp.connect(driftMediaVinyl); driftMediaVinyl.connect(mediaFxOut);
  }
  function applyTone(lp, low, air, warmth, t) {
    const lpFreq = warmth < 0.5 ? 240 * Math.pow(14000 / 240, Math.pow(warmth / 0.5, 1.35)) : 20000;
    const lowDb = warmth < 0.5 ? (0.5 - warmth) * 10 : 0;
    const airDb = warmth > 0.5 ? (warmth - 0.5) * 22 : 0;
    setTarget(lp.frequency, lpFreq, t, 0.06);
    setTarget(low.gain, lowDb, t, 0.06);
    setTarget(air.gain, airDb, t, 0.06);
  }
  function applyMood() {
    const md = moodOf(), t = T();
    const ambRunning = genOn || ambFileOn || !!loopFx;
    applyTone(ambToneLp, ambToneLow, ambToneAir, md.warmth, t);
    setTarget(revOut.gain, md.space <= 0.5 ? (md.space / 0.5) * 0.55 : 0.55 + ((md.space - 0.5) / 0.5) * 1.4, t, 0.1);
    setTarget(echoFb.gain, md.space <= 0.5 ? (md.space / 0.5) * 0.42 : 0.42 + ((md.space - 0.5) / 0.5) * 0.36, t, 0.1);
    const extraAmbSpace = md.space > 0.52 ? (md.space - 0.52) / 0.48 : 0;
    if (extraAmbSpace > 0.01 && ambRunning) ensureAmbSpaceRev();
    if (ambSpaceSend) setTarget(ambSpaceSend.gain, ambRunning ? extraAmbSpace * 1.5 : 0, t, 0.1);
    setTarget(ambFxDry.gain, 1 - extraAmbSpace * 0.38, t, 0.1);

    if (md.pace > lastPace + 0.02 && genOn) nextNote = Math.min(nextNote, t + 0.2);
    lastPace = md.pace;

    const mediaOn = md.applyToMedia && S.music.source === 'files' && S.music.playing && !theirs();
    applyTone(mediaToneLp, mediaToneLow, mediaToneAir, md.applyToMedia ? md.warmth : 0.5, t);
    const extraMediaSpace = md.applyToMedia && md.space > 0.52 ? (md.space - 0.52) / 0.48 : 0;
    if (extraMediaSpace > 0.01 && mediaOn) ensureMediaRev();
    if (mediaRevSend) setTarget(mediaRevSend.gain, mediaOn ? extraMediaSpace * 1.6 : 0, t, 0.1);
    setTarget(mediaFxDry.gain, mediaOn ? 1 - extraMediaSpace * 0.42 : 1, t, 0.1);
    if (md.applyToMedia) {
      const rate = md.pace <= 0.5 ? 0.75 + (md.pace / 0.5) * 0.25 : 1 + ((md.pace - 0.5) / 0.5) * 0.20;
      if (Math.abs(player.playbackRate - rate) > 0.002) player.playbackRate = rate;
      const keepPitch = rate >= 0.96;
      if (player.preservesPitch !== keepPitch) player.preservesPitch = keepPitch;
    } else {
      if (player.playbackRate !== 1) player.playbackRate = 1;
      if (!player.preservesPitch) player.preservesPitch = true;
    }

    const wantAmbDrift = md.drift > 0.01 && ambRunning;
    const wantMediaDrift = md.drift > 0.01 && mediaOn;
    if (wantAmbDrift || wantMediaDrift) ensureDriftNodes();
    if (driftBuilt) {
      const activeDrift = wantAmbDrift || wantMediaDrift ? md.drift : 0;
      setTarget(driftWowDepth.gain, activeDrift * 0.0055, t, 0.12);
      setTarget(driftFlutDepth.gain, activeDrift * 0.0012, t, 0.12);
      setTarget(driftAmbWet.gain, wantAmbDrift ? Math.min(1, md.drift * 1.5) : 0, t, 0.12);
      setTarget(driftAmbDry.gain, wantAmbDrift ? Math.max(0.05, 1 - md.drift * 0.95) : 1, t, 0.12);
      setTarget(driftMediaWet.gain, wantMediaDrift ? Math.min(1, md.drift * 1.5) : 0, t, 0.12);
      setTarget(driftMediaDry.gain, wantMediaDrift ? Math.max(0.05, 1 - md.drift * 0.95) : 1, t, 0.12);
      setTarget(driftAmbVinyl.gain, wantAmbDrift ? md.drift * 0.28 : 0, t, 0.15);
      setTarget(driftMediaVinyl.gain, wantMediaDrift ? md.drift * 0.28 : 0, t, 0.15);
    }
  }

  // ---------- generative music ----------
  const PRESETS = {
    pads:  { root: 48, scale: [0, 2, 4, 7, 9, 11],    wave: 'triangle', atk: 3.5, rel: 7,  gap: [2.2, 5.0], octs: [0, 1, 1, 2], cutoff: 1500, bell: 0.16, level: 0.085, drone: 0.05,  moves: [0, 5, -3, 7] },
    space: { root: 36, scale: [0, 3, 5, 7, 10],       wave: 'sine',     atk: 7,   rel: 11, gap: [3.5, 7.5], octs: [0, 1, 2],    cutoff: 900,  bell: 0.05, level: 0.12,  drone: 0.11,  moves: [0, -2, 3, 5] },
    bells: { root: 60, scale: [0, 2, 4, 7, 9],        wave: 'sine',     atk: 2.5, rel: 6,  gap: [1.1, 3.4], octs: [0, 0, 1],    cutoff: 2600, bell: 0.82, level: 0.06,  drone: 0.035, moves: [0, 5, 7, -5] },
    dawn:  { root: 53, scale: [0, 2, 4, 6, 7, 9, 11], wave: 'sawtooth', atk: 3,   rel: 6,  gap: [1.8, 4.2], octs: [0, 1, 1, 2], cutoff: 1100, bell: 0.32, level: 0.045, drone: 0.04,  moves: [0, 2, 7, -5] },
    dusk:       { root: 48, scale: [0, 2, 4, 7, 9, 11],    wave: 'triangle', atk: 4.5, rel: 8,  gap: [1.4, 2.8], octs: [0, 1],       cutoff: 1200, bell: 0,    level: 0.065, drone: 0.042, moves: [0, -3, -7, -5], custom: 'dusk' },
  };
  // Velvet Dusk: a composed 4-chord ambient cycle in C/Am (all sharing C and G with Drift's UI chimes),
  // pairing intimate felt-piano motifs with breathing analog tape swells and high harmonic shimmer.
  const DUSK_CHORDS = [
    { move: 0,  pad: [48, 55], melody: [60, 62, 64, 67, 71, 74, 76], shimmer: 79 }, // Cmaj9
    { move: -3, pad: [45, 52], melody: [57, 60, 62, 64, 67, 71, 72], shimmer: 76 }, // Am9
    { move: -7, pad: [41, 48], melody: [53, 57, 60, 62, 64, 67, 72], shimmer: 76 }, // Fmaj9
    { move: -5, pad: [43, 50], melody: [55, 60, 62, 64, 67, 69, 74], shimmer: 79 }, // G6sus4
  ];
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let nextNote = 0, nextChord = 0, chord = 0, lastDeg = 0;
  let duskIdx = 0, duskStep = 3, duskPhraseLeft = 4;

  function padNote(P, midi) {
    const t = T(), f = hz(midi), hold = rand(1.5, 4);
    const env = G(0), lp = ctx.createBiquadFilter();
    const bright = moodOf().warmth > 0.5 ? 1 + (moodOf().warmth - 0.5) * 3.2 : 1;
    lp.type = 'lowpass'; lp.frequency.value = Math.min(12000, P.cutoff * bright * rand(0.7, 1.3)); lp.Q.value = 0.4;
    lp.frequency.setTargetAtTime(Math.min(10000, P.cutoff * bright * 0.5), t + P.atk, P.rel);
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
  function feltNote(midi, vel = 1) {
    const t = T(), f = hz(midi), env = G(0), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(Math.min(2600, f * 4.5), t);
    lp.frequency.setTargetAtTime(Math.max(420, f * 1.35), t + 0.03, 1.5);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.09 * vel, t + 0.022);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 4.9);
    const drift = rand(-4, 4), driftEnd = drift + rand(-4, 4);
    const o1 = ctx.createOscillator(), g1 = G(1);
    o1.type = 'sine'; o1.frequency.value = f; o1.detune.setValueAtTime(drift, t); o1.detune.linearRampToValueAtTime(driftEnd, t + 4.8);
    o1.connect(g1); g1.connect(lp); o1.start(t); o1.stop(t + 5.0);
    const o2 = ctx.createOscillator(), g2 = G(0.18);
    o2.type = 'triangle'; o2.frequency.value = f * 2; o2.detune.setValueAtTime(drift + 3, t); o2.detune.linearRampToValueAtTime(driftEnd + 3, t + 4.8);
    o2.connect(g2); g2.connect(lp); o2.start(t); o2.stop(t + 5.0);
    const o3 = ctx.createOscillator(), g3 = G(0);
    o3.type = 'sine'; o3.frequency.value = f * 3.005;
    g3.gain.setValueAtTime(0.055 * vel, t); g3.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o3.connect(g3); g3.connect(lp); o3.start(t); o3.stop(t + 0.45);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.6, Math.min(0.6, ((midi - 65) / 22) + rand(-0.18, 0.18)));
    const echoSend = G(0.38);
    lp.connect(env); env.connect(pan); pan.connect(genBus); pan.connect(revIn); pan.connect(echoSend); echoSend.connect(echoIn);
    setTimeout(() => { pan.disconnect(); echoSend.disconnect(); }, 5800);
  }
  function velvetPad(midi, hold = 3.2) {
    const t = T(), f = hz(midi), atk = 4.4, rel = 7.6, end = t + atk + hold + rel * 2;
    const env = G(0), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.45;
    lp.frequency.setValueAtTime(260, t);
    lp.frequency.linearRampToValueAtTime(940 * rand(0.85, 1.15), t + atk);
    lp.frequency.setTargetAtTime(300, t + atk + hold * 0.5, rel * 0.7);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.046, t + atk);
    env.gain.setTargetAtTime(0, t + atk + hold, rel / 3);
    for (const det of [-9, 9]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = det + rand(-2, 2);
      o.connect(lp); o.start(t); o.stop(end);
    }
    const sub = ctx.createOscillator(), sg = G(0.32);
    sub.type = 'sine'; sub.frequency.value = f * 0.5;
    sub.connect(sg); sg.connect(lp); sub.start(t); sub.stop(end);
    const pan = ctx.createStereoPanner(); pan.pan.value = rand(-0.65, 0.65);
    lp.connect(env); env.connect(pan); pan.connect(genBus); pan.connect(revIn);
    setTimeout(() => pan.disconnect(), (end - t + 1) * 1000);
  }
  function shimmerNote(midi) {
    const t = T(), f = hz(midi), atk = 2.8, rel = 6.5, end = t + atk + 1.5 + rel * 2;
    const env = G(0), pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.7, 0.7);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.022, t + atk);
    env.gain.setTargetAtTime(0, t + atk + 1.2, rel / 3);
    [[1, 1], [1.5, 0.18]].forEach(([mul, amp]) => {
      const o = ctx.createOscillator(), g = G(amp); o.type = 'sine'; o.frequency.value = f * mul;
      o.connect(g); g.connect(env); o.start(t); o.stop(end);
    });
    const dry = G(0.25);
    env.connect(pan); pan.connect(dry); dry.connect(genBus); pan.connect(revIn); pan.connect(echoIn);
    setTimeout(() => { pan.disconnect(); dry.disconnect(); }, (end - t + 1) * 1000);
  }
  function playDuskChord(P, glide) {
    const C = DUSK_CHORDS[duskIdx];
    chord = C.move;
    tuneDrone(P, glide);
    velvetPad(C.pad[0], rand(2.5, 4.2));
    setTimeout(() => { if (genOn && curPreset === 'dusk') velvetPad(C.pad[1], rand(2.5, 4.0)); }, 650);
    if (Math.random() < 0.65) setTimeout(() => { if (genOn && curPreset === 'dusk') shimmerNote(C.shimmer); }, 1800);
  }
  function tickDusk(P, t) {
    const ps = paceScale();
    if (t >= nextChord) {
      if (S.music && S.music.autoRotate === 'end' && --genChordsLeft <= 0) {
        notifyAmbientClipEnded(S.music.preset);
        return;
      }
      duskIdx = Math.random() < 0.84 ? (duskIdx + 1) % DUSK_CHORDS.length : (duskIdx + DUSK_CHORDS.length - 1) % DUSK_CHORDS.length;
      nextChord = t + rand(19, 27) * ps;
      playDuskChord(P, 3.2);
    }
    if (t >= nextNote) {
      const C = DUSK_CHORDS[duskIdx], mel = C.melody;
      duskStep = Math.max(0, Math.min(mel.length - 1, duskStep + pick([-2, -1, -1, 0, 1, 1, 2])));
      const midi = mel[duskStep];
      const vel = duskPhraseLeft >= 3 ? rand(0.85, 1.0) : rand(0.62, 0.85);
      feltNote(midi, vel);
      // occasional soft harmonic echo note a step or two away for felt-piano intimacy
      if (Math.random() < 0.22) {
        const hi = mel[Math.min(mel.length - 1, Math.max(0, duskStep + pick([-2, 2])))];
        setTimeout(() => { if (genOn && curPreset === 'dusk') feltNote(hi, vel * 0.65); }, rand(380, 720));
      }
      if (--duskPhraseLeft <= 0) {
        duskPhraseLeft = 3 + Math.floor(Math.random() * 3);
        nextNote = t + rand(3.4, 5.8) * ps;
      } else {
        nextNote = t + rand(0.95, 2.35) * ps;
      }
    }
  }
  // ---------- Music maker synth voices ----------
  function routeVoice(node, source, dest, room, delay = 0) {
    node.connect(dest || genBus);
    const sends = [];
    if (!dest) {
      const send = G(room);
      node.connect(send); send.connect(revIn); sends.push(send);
      if (delay) {
        const tap = G(delay);
        node.connect(tap); tap.connect(echoIn); sends.push(tap);
      }
    }
    source.onended = () => { node.disconnect(); for (const send of sends) send.disconnect(); };
  }
  function lobbyEP(midi, t, dur, vel = 0.8, dest, spread = 1) {
    const f = hz(midi), env = G(0), lp = ctx.createBiquadFilter(), end = t + dur + 1.4;
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(Math.min(2600, f * 4.5), t);
    lp.frequency.setTargetAtTime(Math.max(460, f * 1.5), t + 0.05, 0.8);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.036 * vel, t + 0.022);
    env.gain.setTargetAtTime(0.015 * vel, t + 0.14, 0.85);
    env.gain.setTargetAtTime(0.0001, t + dur, 0.42);
    const o1 = ctx.createOscillator(), g1 = G(1);
    o1.type = 'sine'; o1.frequency.value = f; o1.detune.value = rand(-2, 2) * spread;
    o1.connect(g1); g1.connect(lp); o1.start(t); o1.stop(end);
    // soft warm Rhodes bell-tine overtone
    const o2 = ctx.createOscillator(), g2 = G(0);
    o2.type = 'sine'; o2.frequency.value = f * 2;
    g2.gain.setValueAtTime(0.18 * vel, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o2.connect(g2); g2.connect(lp); o2.start(t); o2.stop(t + 0.58);
    const pan = ctx.createStereoPanner();
    pan.pan.value = dest ? (midi - 72) / 32 : Math.max(-0.45, Math.min(0.45, (midi - 62) / 24 + rand(-0.06, 0.06)));
    lp.connect(env); env.connect(pan);
    routeVoice(pan, o1, dest, 0.52);
  }
  function lobbyLead(midi, t, dur, vel = 0.82, dest) {
    const f = hz(midi), env = G(0), lp = ctx.createBiquadFilter(), end = t + dur + 1.2;
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(Math.min(4800, f * 6.0), t);
    lp.frequency.setTargetAtTime(Math.max(1600, f * 2.4), t + 0.06, 0.75);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.084 * vel, t + 0.015);
    env.gain.setTargetAtTime(0.034 * vel, t + 0.14, 0.55);
    env.gain.setTargetAtTime(0.0001, t + dur, 0.35);
    // singing glassy bell-keys tone: pure sine body + warm octave bell + gentle 3rd shimmer
    const o1 = ctx.createOscillator(), g1 = G(1);
    o1.type = 'sine'; o1.frequency.value = f;
    o1.connect(g1); g1.connect(lp); o1.start(t); o1.stop(end);
    const o2 = ctx.createOscillator(), g2 = G(0);
    o2.type = 'sine'; o2.frequency.value = f * 2;
    g2.gain.setValueAtTime(0.24 * vel, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    o2.connect(g2); g2.connect(lp); o2.start(t); o2.stop(t + 0.78);
    const o3 = ctx.createOscillator(), g3 = G(0);
    o3.type = 'sine'; o3.frequency.value = f * 3;
    g3.gain.setValueAtTime(0.075 * vel, t); g3.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o3.connect(g3); g3.connect(lp); o3.start(t); o3.stop(t + 0.38);
    const pan = ctx.createStereoPanner();
    pan.pan.value = dest ? 0.4 * Math.sin(t * 0.21) : Math.max(-0.4, Math.min(0.4, (midi - 74) / 20));
    lp.connect(env); env.connect(pan);
    routeVoice(pan, o1, dest, 0.58, 0.22);
  }
  function lobbyBass(midi, t, dur, vel = 0.8, dest) {
    const f = hz(midi), env = G(0), lp = ctx.createBiquadFilter(), end = t + dur + 0.6;
    lp.type = 'lowpass'; lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(320, t);
    lp.frequency.setTargetAtTime(160, t + 0.08, 0.5);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.056 * vel, t + 0.04);
    if (!dest || dur > 0.2) env.gain.setTargetAtTime(0.030 * vel, t + 0.2, 0.8);
    env.gain.setTargetAtTime(0.0001, t + dur, 0.18);
    const o1 = ctx.createOscillator(), g1 = G(1);
    o1.type = 'sine'; o1.frequency.value = f;
    o1.connect(g1); g1.connect(lp); o1.start(t); o1.stop(end);
    const o2 = ctx.createOscillator(), g2 = G(0.14);
    o2.type = 'triangle'; o2.frequency.value = f * 2;
    o2.connect(g2); g2.connect(lp); o2.start(t); o2.stop(end);
    lp.connect(env);
    routeVoice(env, o1, dest, 0.14);
  }
  function lobbyPad(midi, t, dest, hold = 1.6, level = 0.019, spread = 1) {
    const f = hz(midi), atk = dest ? 0.23 : 1.4, rel = dest ? 1.15 : 2.0, end = t + atk + hold + rel * 2;
    const env = G(0), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.45;
    lp.frequency.setValueAtTime(340, t);
    lp.frequency.linearRampToValueAtTime(920, t + atk);
    lp.frequency.setTargetAtTime(380, t + atk + hold * 0.5, rel * 0.7);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(level, t + atk);
    env.gain.setTargetAtTime(0.0001, t + atk + hold, rel / 3);
    let mainOsc = null;
    for (const det of [-5, 5]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = det * spread;
      o.connect(lp); o.start(t); o.stop(end);
      if (!mainOsc) mainOsc = o;
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.5, 0.5);
    lp.connect(env); env.connect(pan);
    routeVoice(pan, mainOsc, dest, 0.85);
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
  // custom ambient audio player: dual-deck seamless crossfade engine (supports single-file seamless looping & multi-file playlists)
  const ambFileBus = G(0);
  function makeAmbDeck() {
    const el = new Audio();
    const gain = G(0);
    ctx.createMediaElementSource(el).connect(gain);
    gain.connect(ambFileBus);
    return { el, gain, path: '', url: '', seq: 0 };
  }
  const ambDecks = [makeAmbDeck(), makeAmbDeck()];
  let ambCurDeck = 0, ambFileOn = false, ambFileWired = false, ambFileCut = null, ambFileFailed = new Set(), ambCrossfading = false, ambXfadeTimer = null;
  function clearDeck(d) {
    d.seq++;
    d.el.pause(); d.el.removeAttribute('src'); d.el.load();
    if (d.url) { URL.revokeObjectURL(d.url); d.url = ''; }
    d.path = '';
    d.gain.gain.cancelScheduledValues(T());
    d.gain.gain.value = 0;
  }
  function clearAmbientFiles() {
    clearTimeout(ambXfadeTimer); ambXfadeTimer = null; ambCrossfading = false;
    clearDeck(ambDecks[0]); clearDeck(ambDecks[1]);
  }
  async function loadDeck(d, p) {
    const seq = ++d.seq;
    d.path = p;
    try {
      const { data, mime } = await api.readFile(p);
      if (seq !== d.seq) return false;
      if (d.url) URL.revokeObjectURL(d.url);
      d.url = URL.createObjectURL(new Blob([data], { type: mime }));
      d.el.src = d.url;
      d.el.loop = false;
      d.el.currentTime = 0;
      return true;
    } catch (e) {
      if (seq === d.seq && e.name !== 'AbortError') { ambFileFailed.add(p); clearDeck(d); console.log('custom ambient file failed: ' + e.message); }
      return false;
    }
  }
  function nextAmbientIdx() {
    const files = (S.music && Array.isArray(S.music.ambientFiles) && S.music.ambientFiles.length) ? S.music.ambientFiles : (S.music && S.music.ambientFile ? [S.music.ambientFile] : []);
    if (files.length <= 1) return 0;
    const curIdx = Math.max(0, Math.min(files.length - 1, S.music.ambientIndex | 0));
    if (S.music.ambientShuffle) {
      let pickIdx = curIdx;
      for (let i = 0; i < 6 && pickIdx === curIdx; i++) pickIdx = Math.floor(Math.random() * files.length);
      return pickIdx;
    }
    return (curIdx + 1) % files.length;
  }
  function equalPowerCurve(inCurve, steps = 32) {
    const arr = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const u = i / (steps - 1);
      arr[i] = inCurve ? Math.sin(u * Math.PI * 0.5) : Math.cos(u * Math.PI * 0.5);
    }
    return arr;
  }
  const ambCurveIn = equalPowerCurve(true), ambCurveOut = equalPowerCurve(false);
  async function crossfadeToAmbient(path, fadeSec, nextIdx = -1) {
    if (!ambFileOn || !path || ambFileFailed.has(path)) return;
    ambCrossfading = true;
    clearTimeout(ambXfadeTimer); ambXfadeTimer = null;
    const outDeck = ambDecks[ambCurDeck];
    const inIdx = 1 - ambCurDeck;
    const inDeck = ambDecks[inIdx];
    let ok = false;
    if (inDeck.path === path && inDeck.url) {
      inDeck.el.currentTime = 0;
      ok = true;
    } else {
      ok = await loadDeck(inDeck, path);
    }
    if (!ok || !ambFileOn) { ambCrossfading = false; return; }
    const t = T(), dur = Math.max(0.05, fadeSec);
    inDeck.gain.gain.cancelScheduledValues(t);
    outDeck.gain.gain.cancelScheduledValues(t);
    if (dur <= 0.12) {
      outDeck.gain.gain.setValueAtTime(0, t);
      inDeck.gain.gain.setValueAtTime(1, t);
    } else {
      outDeck.gain.gain.setValueCurveAtTime(ambCurveOut, t, dur);
      inDeck.gain.gain.setValueCurveAtTime(ambCurveIn, t, dur);
    }
    inDeck.el.play().catch(() => {});
    ambCurDeck = inIdx;
    if (nextIdx >= 0 && nextIdx !== (S.music.ambientIndex | 0)) {
      api.cmd({ type: 'ambient-track-index', index: nextIdx });
    }
    ambXfadeTimer = setTimeout(() => {
      ambXfadeTimer = null;
      ambCrossfading = false;
      if (outDeck !== ambDecks[ambCurDeck]) {
        outDeck.el.pause();
        outDeck.el.currentTime = 0;
      }
    }, Math.round(dur * 1000) + 120);
  }
  for (let i = 0; i < 2; i++) {
    const deck = ambDecks[i];
    deck.el.addEventListener('error', () => {
      if (deck.el.src && deck.el.error) { ambFileFailed.add(deck.path); clearDeck(deck); }
    });
    deck.el.addEventListener('ended', () => {
      if (!ambFileOn || ambDecks[ambCurDeck] !== deck || ambCrossfading) return;
      if (S.music && S.music.autoRotate === 'end') {
        notifyAmbientClipEnded('custom');
        return;
      }
      const files = (S.music && Array.isArray(S.music.ambientFiles) && S.music.ambientFiles.length) ? S.music.ambientFiles : (S.music && S.music.ambientFile ? [S.music.ambientFile] : []);
      if (!files.length) return;
      const ni = nextAmbientIdx();
      crossfadeToAmbient(files[ni], 0.08, ni);
    });
  }
  function tickAmbientCrossfade() {
    if (!ambFileOn || ambCrossfading) return;
    const deck = ambDecks[ambCurDeck];
    if (!deck || deck.el.paused || !isFinite(deck.el.duration) || deck.el.duration <= 1) return;
    const reqFade = isFinite(+S.music.ambientCrossfade) ? Math.max(0, Math.min(8, +S.music.ambientCrossfade)) : 4;
    if (reqFade <= 0.1) return;
    const fade = Math.min(reqFade, deck.el.duration * 0.25);
    const rem = deck.el.duration - deck.el.currentTime;
    if (rem > 0 && rem <= fade) {
      if (S.music && S.music.autoRotate === 'end') {
        notifyAmbientClipEnded('custom');
        return;
      }
      const files = (S.music && Array.isArray(S.music.ambientFiles) && S.music.ambientFiles.length) ? S.music.ambientFiles : (S.music && S.music.ambientFile ? [S.music.ambientFile] : []);
      if (!files.length) return;
      const ni = nextAmbientIdx();
      crossfadeToAmbient(files[ni], fade, ni);
    }
  }
  function syncAmbientFile(want) {
    const p = (S.music && S.music.ambientFile) || '';
    const on = !!(want && p && !ambFileFailed.has(p));
    if (!p && (ambDecks[0].path || ambDecks[1].path)) clearAmbientFiles();
    if (on) {
      clearTimeout(ambFileCut); ambFileCut = null;
      if (!ambFileWired) { ambFileBus.connect(ambFxIn); ambFileWired = true; syncAmbFxWire(); }
      const cur = ambDecks[ambCurDeck];
      if (cur.path !== p && !ambCrossfading) {
        if (!cur.path) {
          loadDeck(cur, p).then((ok) => {
            if (ok && ambFileOn && ambDecks[ambCurDeck] === cur) {
              cur.gain.gain.setValueAtTime(1, T());
              cur.el.play().catch(() => {});
            }
          });
        } else {
          crossfadeToAmbient(p, 0.85);
        }
      } else if (cur.el.paused && cur.el.src && !ambCrossfading) {
        cur.gain.gain.setValueAtTime(1, T());
        cur.el.play().catch(() => {});
      }
    } else if (ambFileWired && !ambFileCut) {
      ambFileCut = setTimeout(() => {
        ambFileCut = null;
        if (!ambFileOn && ambFileWired) {
          ambDecks[0].el.pause(); ambDecks[1].el.pause();
          ambFileBus.disconnect(ambFxIn); ambFileWired = false; syncAmbFxWire();
          maybeSuspend();
        }
      }, 1500);
    }
    if (on !== ambFileOn) {
      ambFileOn = on;
      ambFileBus.gain.setTargetAtTime(on ? 1 : 0, T(), on ? 0.4 : 0.35);
    }
  }

  // Only user-entered notes are scheduled. Keep the tails across the loop boundary,
  // but fade and detach the entire graph when another source takes over.
  let loopFx = null, loopClock = null;
  // A pitched carrier through three moving formants. Each grid cell stores its own vowel.
  const robotFormants = [[800, 1200, 2650], [460, 860, 2450], [320, 2240, 3100]];
  function robotNote(vowel, pitch, t, duration, level, dest) {
    const f = hz(pitch - 12), end = t + duration + 0.58;
    const carrier = ctx.createOscillator(), body = ctx.createOscillator(), env = G(0);
    carrier.type = 'sawtooth';
    carrier.frequency.value = body.frequency.value = f;
    body.connect(G(0.34)).connect(env);
    robotFormants[vowel].forEach((center, i) => {
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = [3.4, 5, 7][i];
      band.frequency.setValueAtTime(center * (i === 1 ? 1.22 : 0.75), t);
      band.frequency.exponentialRampToValueAtTime(center, t + Math.min(0.105, duration * 0.55));
      band.frequency.setTargetAtTime(center * 0.82, t + duration, 0.09);
      carrier.connect(band).connect(G([1.55, 1.22, 0.85][i])).connect(env);
    });
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.069 * level, t + 0.019);
    env.gain.setTargetAtTime(0.047 * level, t + 0.07, 0.12);
    env.gain.setTargetAtTime(0, t + duration, 0.085);
    env.connect(dest);
    for (const osc of [carrier, body]) { osc.start(t); osc.stop(end); }
    carrier.onended = () => env.disconnect();
  }
  // Mario Paint-inspired pitched Cat meow: expressive pitch scoop + moving "m-e-o-w" formants.
  function catNote(pitch, t, duration, level, dest, held = false) {
    const f = hz(pitch), hold = Math.min(held ? 16 : 0.65, Math.max(0.18, duration)), end = t + hold + 0.24;
    const osc = ctx.createOscillator(), sub = ctx.createOscillator(), env = G(0);
    osc.type = 'sawtooth'; sub.type = 'triangle';
    for (const o of [osc, sub]) {
      o.frequency.setValueAtTime(f * 0.92, t);
      o.frequency.exponentialRampToValueAtTime(f * 1.04, t + Math.min(0.085, hold * 0.35));
      o.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.18, hold * 0.65));
      o.frequency.exponentialRampToValueAtTime(f * 0.93, t + hold + 0.14);
    }
    const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter();
    f1.type = f2.type = 'bandpass'; f1.Q.value = 4.2; f2.Q.value = 5.5;
    f1.frequency.setValueAtTime(720, t);
    f1.frequency.exponentialRampToValueAtTime(980, t + Math.min(0.09, hold * 0.4));
    f1.frequency.exponentialRampToValueAtTime(480, t + hold + 0.1);
    f2.frequency.setValueAtTime(2350, t);
    f2.frequency.exponentialRampToValueAtTime(1650, t + Math.min(0.12, hold * 0.5));
    f2.frequency.exponentialRampToValueAtTime(980, t + hold + 0.12);
    osc.connect(f1).connect(G(1.35)).connect(env);
    osc.connect(f2).connect(G(1.1)).connect(env);
    sub.connect(G(0.28)).connect(env);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.082 * level, t + 0.025);
    env.gain.setTargetAtTime(0.058 * level, t + 0.08, 0.09);
    env.gain.setTargetAtTime(0, t + hold, 0.055);
    env.connect(dest);
    osc.start(t); sub.start(t); osc.stop(end); sub.stop(end);
    osc.onended = () => env.disconnect();
  }
  // Retro GameBoy / Mario Paint 8-bit chiptune square voice with gentle vibrato.
  function chipNote(pitch, t, duration, level, dest, held = false) {
    const f = hz(pitch), hold = Math.min(held ? 16 : 0.9, Math.max(0.1, duration)), end = t + hold + 0.14;
    const osc = ctx.createOscillator(), vib = ctx.createOscillator(), vibDepth = G(0);
    const lp = ctx.createBiquadFilter(), env = G(0);
    osc.type = 'square';
    osc.frequency.setValueAtTime(f, t);
    vib.frequency.value = 6.2;
    vibDepth.gain.setValueAtTime(0, t);
    vibDepth.gain.linearRampToValueAtTime(f * 0.008, t + Math.min(0.18, hold));
    vib.connect(vibDepth).connect(osc.frequency);
    lp.type = 'lowpass'; lp.frequency.value = 4400;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.056 * level, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.034 * level, t + Math.min(0.09, hold));
    env.gain.setTargetAtTime(0, t + hold, 0.032);
    osc.connect(lp).connect(env).connect(dest);
    osc.start(t); vib.start(t); osc.stop(end); vib.stop(end);
    osc.onended = () => env.disconnect();
  }
  // Plucked acoustic/clean electric guitar: bright pick attack decaying into warm string resonance.
  function guitarNote(pitch, t, duration, level, dest, held = false) {
    const f = hz(pitch - 12), hold = Math.min(held ? 16 : 1.15, Math.max(0.14, duration)), end = t + hold + 0.32;
    const str = ctx.createOscillator(), body = ctx.createOscillator();
    const lp = ctx.createBiquadFilter(), env = G(0);
    str.type = 'sawtooth'; body.type = 'triangle';
    str.frequency.setValueAtTime(f, t);
    body.frequency.setValueAtTime(f * 1.002, t);
    lp.type = 'lowpass'; lp.Q.value = 1.6;
    lp.frequency.setValueAtTime(Math.min(7200, f * 8), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(320, f * 1.85), t + 0.16);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.095 * level, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.044 * level, t + Math.min(0.18, hold));
    env.gain.setTargetAtTime(0, t + hold, 0.075);
    str.connect(lp); body.connect(G(0.45)).connect(lp);
    lp.connect(env).connect(dest);
    str.start(t); body.start(t); str.stop(end); body.stop(end);
    str.onended = () => env.disconnect();
  }
  // Rich acoustic grand piano: crisp hammer strike + warm detuned harmonics + clean damper release.
  function pianoNote(pitch, t, duration, level, dest, held = false) {
    const f = hz(pitch), hold = Math.min(held ? 16 : 1.4, Math.max(0.14, duration)), end = t + hold + 0.34;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o3 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter(), h2 = G(0), env = G(0);
    o1.type = 'triangle'; o2.type = 'sine'; o3.type = 'sawtooth';
    o1.frequency.setValueAtTime(f, t);
    o2.frequency.setValueAtTime(f * 2, t);
    o3.frequency.setValueAtTime(f * 1.0018, t);
    lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(Math.min(9200, f * 9.5), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(420, f * 2.1), t + 0.24);
    h2.gain.setValueAtTime(0.26, t);
    h2.gain.exponentialRampToValueAtTime(0.04, t + 0.22);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.098 * level, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.052 * level, t + Math.min(0.22, hold));
    env.gain.setTargetAtTime(0, t + hold, 0.08);
    o1.connect(lp); o2.connect(h2).connect(lp); o3.connect(G(0.22)).connect(lp);
    lp.connect(env).connect(dest);
    for (const o of [o1, o2, o3]) { o.start(t); o.stop(end); }
    o1.onended = () => env.disconnect();
  }
  // Live SP-404 FX & vinyl turntable performance state (not persisted to settings.json).
  const loopPerf = { djfx: false, vinyl: false, stop: false, crush: false, filter: 0, pitch: 0, drumPunch: 65, drumTune: 0, fxDepth: 75 };
  const loopAutoFx = { djfx: false, vinyl: false, stop: false, crush: false };
  let autoFxTimers = [];
  function clearAutoFx() {
    for (const id of autoFxTimers) clearTimeout(id);
    autoFxTimers = [];
    loopAutoFx.djfx = loopAutoFx.vinyl = loopAutoFx.stop = loopAutoFx.crush = false;
  }
  function scheduleAutoFx(fxChar, when) {
    const applyStepFx = () => {
      if (!loopFx) return;
      const flags = MusicLoop.fxFlags(fxChar);
      if (loopAutoFx.djfx === flags.djfx && loopAutoFx.stop === flags.stop
        && loopAutoFx.crush === flags.crush && loopAutoFx.vinyl === flags.vinyl) return;
      Object.assign(loopAutoFx, flags);
      updateLoopFx(loopFx);
    };
    const delayMs = Math.round((when - T()) * 1000);
    if (delayMs <= 12) applyStepFx();
    else {
      const id = setTimeout(() => {
        autoFxTimers = autoFxTimers.filter(x => x !== id);
        applyStepFx();
      }, delayMs);
      autoFxTimers.push(id);
    }
  }
  function scheduleAutoScratch(scratchChar, when, interval) {
    const kind = MusicLoop.scratchKind(scratchChar);
    if (!kind) return;
    const fire = () => {
      if (!loopFx?.scratchNode) return;
      loopFx.scratchNode.port.postMessage({ type: 'gesture', kind, stepSamples: Math.round(interval * ctx.sampleRate) });
    };
    const delayMs = Math.round((when - T()) * 1000);
    if (delayMs <= 12) fire();
    else {
      const id = setTimeout(() => {
        autoFxTimers = autoFxTimers.filter(x => x !== id);
        fire();
      }, delayMs);
      autoFxTimers.push(id);
    }
  }
  const perfSpeed = () => Math.max(0.7, Math.min(1.3, 1 + loopPerf.pitch / 100));
  const loopEffective = () => loopPerf.pitch ? { ...S.music.loop, bpm: Math.max(24, S.music.loop.bpm * perfSpeed()) } : S.music.loop;
  function loopNote({ voice, row, level, hold, span = 1, attack, fadeAt, octave = 0 }, t, interval, dest) {
    const pitch = MusicLoop.tunedPitch(row, S.music.loop.tune, S.music.loop.scale) + (octave || 0) * 12 + (loopPerf.pitch ? 12 * Math.log2(perfSpeed()) : 0);
    const spread = 1 - S.music.loop.tune / 100;
    const duration = interval * hold;
    const held = span > 1;
    if (attack || fadeAt != null) {
      // Crossfade the dry voice and its sends together. Existing room tails can still decay.
      const fade = G();
      if (attack) {
        fade.gain.setValueAtTime(0, t);
        fade.gain.linearRampToValueAtTime(1, t + attack);
      }
      if (fadeAt != null) {
        fade.gain.setTargetAtTime(0, t + interval * fadeAt, Math.min(0.09, interval * 0.2));
      }
      fade.connect(dest);
      dest = fade;
    }
    if (voice === 1) lobbyEP(pitch, t, duration, level * 1.55, dest, spread);
    if (voice === 2) lobbyLead(pitch, t, duration, level * 0.68, dest);
    if (voice === 3) lobbyBass(pitch - 24, t, duration, level, dest);
    if (voice >= 5 && voice <= 7) robotNote(voice - 5, pitch, t, duration, level, dest);
    if (voice === 8) catNote(pitch, t, duration, level, dest, held);
    if (voice === 9) chipNote(pitch, t, duration, level, dest, held);
    if (voice === 10) guitarNote(pitch, t, duration, level, dest, held);
    if (voice === 11) pianoNote(pitch, t, duration, level, dest, held);
    if (voice === 4) {
      // A bell attack gives way to a soft, detuned layer on the same pitch.
      lobbyLead(pitch, t, duration, level * 0.55, dest);
      lobbyPad(pitch, t, dest, duration, level * 0.011, spread);
    }
  }
  let loopLastStep = -1;
  const transport = MusicLoop.transport((column, t, interval, step, drumChar, fxChar, scratchChar) => {
    if (step === 0 && loopLastStep > 0 && vocal.recState === 'idle' && S.music && S.music.autoRotate === 'end') {
      loopLastStep = 0;
      notifyAmbientClipEnded('loop');
      return;
    }
    loopLastStep = step;
    for (const note of MusicLoop.mixStep(S.music.loop, step)) {
      loopNote(note, t, interval, loopFx.channels[MusicLoop.channel(note.voice)].level);
    }
    if (drumChar && drumChar !== '0') {
      const drumDest = loopFx.channels?.drums?.level || loopFx.input;
      for (const pad of MusicLoop.drumHits(drumChar)) playPad(pad, t, drumDest);
    }
    if (MusicLoop.hasFx(S.music.loop.fx)) scheduleAutoFx(fxChar, t);
    if (scratchChar && scratchChar !== '0') scheduleAutoScratch(scratchChar, t, interval);
    if (vocal.recState === 'armed' && !vocal.countInTimers.length) {
      const totalSteps = S.music.loop.grid.length / MusicLoop.rows;
      if (step === 0) {
        beginVocalCapture(t);
      } else if (step % 2 === 0) {
        const beatsLeft = Math.max(1, Math.ceil((totalSteps - step) / 2));
        vocal.countInBeats = beatsLeft;
        if (beatsLeft <= 4) playCountTick(t, false);
        api.cmd({ type: 'loop-vocal-state', meterOnly: true, recState: 'armed', countInBeats: beatsLeft });
      }
    } else if (step === 0 && vocal.takeBuffer && vocal.recState === 'idle') {
      playVocalTake(t, 0);
    }
  }, (clock) => {
    // Periodic anchors keep long songs in sync across displays.
    loopClock = clock && { step: clock.step, at: Date.now() + (clock.next - T() + (ctx.outputLatency || 0)) * 1000, ms: clock.interval * 1000 };
    api.cmd({ type: 'loop-clock', clock: loopClock });
  });
  // Tap only the maker and its local auditions, independent of PC audio, nature and scene meters.
  let loopMeter = null, meterBins, meterWave, meterEdges, meterQuiet = true;
  function watchLoop(on) {
    if (!!loopMeter === on) return;
    if (on) {
      loopMeter = ctx.createAnalyser();
      loopMeter.fftSize = 2048;
      loopMeter.smoothingTimeConstant = 0.38;
      loopMeter.minDecibels = -85;
      loopMeter.maxDecibels = -32;
      meterBins = new Uint8Array(loopMeter.frequencyBinCount);
      meterWave = new Float32Array(loopMeter.fftSize);
      // Perceptually spaced bands, with enough resolution for low notes.
      meterEdges = Array.from({ length: 65 }, (_, i) => Math.round((i * 24 + 58 * (2 ** (i / 9) - 1)) * loopMeter.fftSize / ctx.sampleRate));
      loopFx?.bus.connect(loopMeter);
      previewFx?.bus.connect(loopMeter);
    } else {
      loopFx?.bus.disconnect(loopMeter);
      previewFx?.bus.disconnect(loopMeter);
      loopMeter = null;
      meterQuiet = true;
    }
  }
  function sendLoopMeter() {
    if (!loopMeter) return;
    const audible = (loopFx || previewFx) && ambGain() > 0 && outLevel() > 0;
    let peak = 0;
    if (audible) {
      loopMeter.getFloatTimeDomainData(meterWave);
      for (const sample of meterWave) peak = Math.max(peak, Math.abs(sample));
    }
    if (peak < 0.00015) {
      if (!meterQuiet) api.cmd({ type: 'loop-meter', peak: 0 });
      meterQuiet = true;
      return;
    }
    meterQuiet = false;
    loopMeter.getByteFrequencyData(meterBins);
    const bands = new Uint8Array(64), wave = new Int8Array(128);
    for (let i = 0; i < bands.length; i++) {
      for (let j = meterEdges[i]; j < Math.max(meterEdges[i] + 1, meterEdges[i + 1]); j++) bands[i] = Math.max(bands[i], meterBins[j]);
    }
    // Align on a rising zero crossing so sustained notes look steady in the scope.
    let start = 1;
    while (start < 1024 && !(meterWave[start - 1] <= 0 && meterWave[start] > 0)) start++;
    const scale = 127 / Math.max(0.028, peak);
    for (let i = 0; i < wave.length; i++) wave[i] = Math.round(meterWave[start + i * 4] * scale);
    api.cmd({ type: 'loop-meter', peak: Math.min(1, peak * 16), bands, wave });
  }
  // Leave normal levels linear. Round off unusually loud peaks after the room and echoes.
  const loopCurve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    return Math.abs(x) <= 0.1 ? x : Math.sign(x) * (0.1 + 0.1 * Math.tanh((Math.abs(x) - 0.1) / 0.1));
  });
  // SP-404 12-bit lo-fi crunch curve tuned to the post-guard operating range (±0.20)
  // so bit-stepped grit and warm saturation are unmistakably audible at unity perceived loudness.
  function makeCrushCurve(depth = 0.75) {
    const d = Math.max(0.15, Math.min(1, depth));
    const steps = Math.round(22 - d * 12); // 10..20 steps across the active bus headroom
    const drive = 1.45 + d * 1.35;
    const blend = 0.55 + d * 0.35;
    const ref = 0.2;
    return Float32Array.from({ length: 4097 }, (_, i) => {
      const x = i / 2048 - 1;
      const u = Math.max(-1.25, Math.min(1.25, x / ref));
      const sat = Math.tanh((u + 0.06 * u * u) * drive);
      const q = Math.round(sat * steps) / steps;
      const shaped = q * blend + sat * (1 - blend);
      return shaped * (ref * 1.04);
    });
  }
  let crushCurveDepth = 0.75;
  let crushCurve = makeCrushCurve(crushCurveDepth);
  // Reusable quadratic Doppler spin-down curve (speed decelerates smoothly 1 -> 0).
  function makeStopCurve(startDelay, duration, steps = 64) {
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const u = i / (steps - 1);
      curve[i] = Math.min(1.35, startDelay + 0.5 * duration * u * u);
    }
    return curve;
  }
  let vinylBuf = null;
  function getVinylBuffer() {
    if (vinylBuf) return vinylBuf;
    const len = Math.floor(ctx.sampleRate * 4);
    vinylBuf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = vinylBuf.getChannelData(ch);
      let lp = 0, prev = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lp = lp * 0.84 + white * 0.16;
        // High-passed crisp dust ticks + occasional warm surface pops + gentle groove hiss
        const hp = white - prev * 0.72;
        prev = white;
        const pop = Math.random() < 0.0007 ? (Math.random() * 2 - 1) * 0.95 : 0;
        const tick = Math.random() < 0.0042 ? hp * (0.28 + Math.random() * 0.32) : 0;
        data[i] = lp * 0.085 + hp * 0.022 + pop + tick;
      }
    }
    return vinylBuf;
  }
  function updateLoopFx(fx) {
    const { smartMix, space } = S.music.loop;
    const t = T();
    const punch = Math.max(0, Math.min(1, (loopPerf.drumPunch ?? 65) / 100));
    const fxDepth = Math.max(0, Math.min(1, (loopPerf.fxDepth ?? 75) / 100));
    if (fx.channels) {
      const tracks = S.music.loop.tracks, gains = MusicLoop.trackGains(tracks);
      for (const id of MusicLoop.allTracks) {
        const ch = fx.channels[id];
        if (!ch) continue;
        const tr = tracks[id] || { pan: 0, space: 100 };
        const drumBoost = id === 'drums' ? (0.95 + punch * 0.35) : 1;
        setTarget(ch.level.gain, gains[id] * drumBoost, t, 0.012);
        setTarget(ch.balance.pan, tr.pan / 100, t, 0.012);
        // Keep 404 drums tighter and more upfront in the room so transients stay punchy.
        const roomScale = id === 'drums' ? 0.26 : 1;
        setTarget(ch.send.gain, ((tr.space ?? 100) / 100) * roomScale, t, 0.025);
      }
    }
    if (fx.drumLow && fx.drumSnap) {
      setTarget(fx.drumLow.gain, 1.2 + punch * 3.8, t, 0.025);
      setTarget(fx.drumSnap.gain, 0.8 + punch * 3.6, t, 0.025);
    }
    if (fx.smartMix !== smartMix) {
      fx.guard.curve = smartMix ? loopCurve : null;
      fx.smartMix = smartMix;
    }
    setTarget(fx.wet.gain, space / 75, t, 0.1);
    // SP-404 & DJ Mixer FX (combine live performance controls with any recorded 404 FX)
    const fxCrush = loopPerf.crush || (fx === loopFx && loopAutoFx.crush);
    const fxVinyl = loopPerf.vinyl || (fx === loopFx && loopAutoFx.vinyl);
    const fxDjfx = loopPerf.djfx || (fx === loopFx && loopAutoFx.djfx);
    const fxStop = loopPerf.stop || (fx === loopFx && loopAutoFx.stop);
    if (Math.abs(fxDepth - crushCurveDepth) > 0.03) {
      crushCurveDepth = fxDepth;
      crushCurve = makeCrushCurve(fxDepth);
      if (fx.crushState) fx.crush.curve = crushCurve;
    }
    if (fx.crushState !== fxCrush) {
      fx.crush.curve = fxCrush ? crushCurve : null;
      fx.crushState = fxCrush;
    }
    const crushCutoff = 3400 - fxDepth * 1350; // ~2050..3400 Hz classic SP-404 lo-fi DAC tone
    fx.crushTone.frequency.setTargetAtTime(fxCrush ? crushCutoff : 18000, t, 0.028);
    fx.crushTone.Q.setTargetAtTime(fxCrush ? (1.1 + fxDepth * 1.1) : 0.7, t, 0.028);
    // Bipolar DJ filter (-100 = deep lowpass, 0 = flat, +100 = crisp highpass)
    const fVal = loopPerf.filter;
    if (fVal < -2) {
      const norm = (-fVal) / 100;
      fx.djFilter.type = 'lowpass';
      fx.djFilter.Q.setTargetAtTime(1.4 + norm * 3.6, t, 0.025);
      fx.djFilter.frequency.setTargetAtTime(14000 * Math.pow(130 / 14000, norm), t, 0.025);
    } else if (fVal > 2) {
      const norm = fVal / 100;
      fx.djFilter.type = 'highpass';
      fx.djFilter.Q.setTargetAtTime(1.4 + norm * 3.4, t, 0.025);
      fx.djFilter.frequency.setTargetAtTime(50 * Math.pow(4800 / 50, norm), t, 0.025);
    } else {
      fx.djFilter.type = 'peaking';
      fx.djFilter.gain.setTargetAtTime(0, t, 0.025);
      fx.djFilter.frequency.setTargetAtTime(1000, t, 0.025);
    }
    // Vinyl Sim: warm SP-404 low-mid body + high-shelf rolloff + analog wow/flutter + crisp crackle
    const vinylScale = 0.45 + fxDepth * 0.75;
    fx.vinylTone.gain.setTargetAtTime(fxVinyl ? -6.5 * vinylScale : 0, t, 0.05);
    if (fx.vinylBody) fx.vinylBody.gain.setTargetAtTime(fxVinyl ? 2.6 * vinylScale : 0, t, 0.05);
    fx.wobbleDepth.gain.setTargetAtTime(fxVinyl ? 0.0032 * vinylScale : 0, t, 0.06);
    fx.vinylGain.gain.setTargetAtTime(fxVinyl ? 0.145 * vinylScale : 0, t, 0.06);
    // DJFX Looper: beat-synced freeze-slice stutter repeat (gate closes input so slice repeats cleanly)
    const effBpm = Math.max(24, S.music.loop.bpm * perfSpeed());
    const stepSec = 30 / effBpm;
    const subdiv = fxDepth >= 0.5 ? 3 : 2;
    const beatSlice = Math.max(0.048, Math.min(0.155, stepSec / subdiv));
    if (!fxDjfx) fx.stutterDelay.delayTime.setTargetAtTime(beatSlice, t, 0.015);
    if (fx.djfxState !== fxDjfx) {
      fx.djfxState = fxDjfx;
      if (fxDjfx) {
        fx.stutterDelay.delayTime.cancelScheduledValues(t);
        fx.stutterDelay.delayTime.setValueAtTime(beatSlice, t);
        fx.djIn.gain.setTargetAtTime(0, t, 0.004);
        fx.djDry.gain.setTargetAtTime(0, t, 0.006);
        fx.djWet.gain.setTargetAtTime(1.06, t, 0.006);
        fx.stutterFb.gain.setTargetAtTime(0.985, t, 0.004);
      } else {
        fx.djIn.gain.setTargetAtTime(1, t, 0.008);
        fx.djDry.gain.setTargetAtTime(1, t, 0.008);
        fx.djWet.gain.setTargetAtTime(0, t, 0.008);
        fx.stutterFb.gain.setTargetAtTime(0, t, 0.006);
      }
    }
    // Tape Stop: authentic quadratic Doppler turntable spin-down brake (smooth 1x -> 0x pitch drop)
    if (fx.stopState !== fxStop) {
      fx.stopState = fxStop;
      fx.timeDelay.delayTime.cancelScheduledValues(t);
      fx.stopGain.gain.cancelScheduledValues(t);
      if (fxStop) {
        const startDelay = Math.max(0.014, Math.min(0.1, fx.timeDelay.delayTime.value));
        const dur = Math.max(0.26, Math.min(0.56, stepSec * (1.28 - fxDepth * 0.25)));
        fx.timeDelay.delayTime.setValueCurveAtTime(makeStopCurve(startDelay, dur), t, dur);
        fx.stopGain.gain.setValueAtTime(Math.max(0.01, fx.stopGain.gain.value), t);
        fx.stopGain.gain.setValueAtTime(Math.max(0.01, fx.stopGain.gain.value), t + dur * 0.58);
        fx.stopGain.gain.linearRampToValueAtTime(0.005, t + dur);
      } else {
        // Brief dip hides the delay-line reset so playback snaps cleanly back onto the beat.
        fx.stopGain.gain.setValueAtTime(0.005, t);
        fx.timeDelay.delayTime.setValueAtTime(0.014, t + 0.006);
        fx.stopGain.gain.linearRampToValueAtTime(1, t + 0.028);
      }
    }
  }
  let scratchWorkletReady = false, scratchWorkletLoading = null;
  function attachScratchNode(fx) {
    if (!scratchWorkletReady || !fx || fx.scratchNode || fx.disposed) return;
    try {
      const node = new AudioWorkletNode(ctx, 'scratch-processor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      fx.stopGain.disconnect(fx.bus);
      fx.stopGain.connect(node);
      node.connect(fx.bus);
      fx.scratchNode = node;
    } catch {}
  }
  function ensureScratchWorklet() {
    if (scratchWorkletReady || scratchWorkletLoading || !ctx.audioWorklet) return;
    scratchWorkletLoading = ctx.audioWorklet.addModule('scratch-worklet.js').then(() => {
      scratchWorkletReady = true;
      if (loopFx && !loopFx.scratchNode) attachScratchNode(loopFx);
    }).catch(() => {});
  }
  function createLoopFx(output) {
    ensureReverb();
    const input = G(), dryBus = G(), wetSend = G(), wet = G(S.music.loop.space / 75), bus = G(), room = ctx.createConvolver();
    room.buffer = reverb.buffer;
    input.connect(dryBus);
    input.connect(wetSend);
    const channels = {};
    const tracks = S.music.loop.tracks, gains = MusicLoop.trackGains(tracks);
    // Dedicated punch & transient presence EQ on the 404 drum channel so kicks, snares, hats & claps cut cleanly.
    const drumLow = ctx.createBiquadFilter();
    drumLow.type = 'lowshelf'; drumLow.frequency.value = 115; drumLow.gain.value = 3.5;
    const drumSnap = ctx.createBiquadFilter();
    drumSnap.type = 'peaking'; drumSnap.frequency.value = 3200; drumSnap.Q.value = 0.9; drumSnap.gain.value = 3.0;
    for (const id of MusicLoop.allTracks) {
      const tr = tracks[id] || { pan: 0, space: 100 };
      const roomScale = id === 'drums' ? 0.26 : 1;
      const level = G(gains[id]), balance = ctx.createStereoPanner(), send = G(((tr.space ?? 100) / 100) * roomScale);
      balance.pan.value = tr.pan / 100;
      if (id === 'drums') {
        level.connect(drumLow).connect(drumSnap).connect(balance);
      } else {
        level.connect(balance);
      }
      balance.connect(dryBus);
      balance.connect(send).connect(wetSend);
      channels[id] = { level, balance, send };
    }
    // Create crush before guard so test instrumentation inspecting the last WaveShaper sees guard.
    const crush = ctx.createWaveShaper();
    crush.oversample = '2x';
    const crushTone = ctx.createBiquadFilter();
    crushTone.type = 'lowpass'; crushTone.frequency.value = 18000; crushTone.Q.value = 0.7;
    const guard = ctx.createWaveShaper();
    const djFilter = ctx.createBiquadFilter();
    djFilter.type = 'peaking'; djFilter.frequency.value = 1000; djFilter.gain.value = 0;
    const vinylBody = ctx.createBiquadFilter();
    vinylBody.type = 'peaking'; vinylBody.frequency.value = 260; vinylBody.Q.value = 0.8; vinylBody.gain.value = 0;
    const vinylTone = ctx.createBiquadFilter();
    vinylTone.type = 'highshelf'; vinylTone.frequency.value = 2800; vinylTone.gain.value = 0;
    const djIn = G(1), djDry = G(1), djWet = G(0), stutterDelay = ctx.createDelay(1), stutterFb = G(0);
    const stutterHp = ctx.createBiquadFilter();
    stutterHp.type = 'highpass'; stutterHp.frequency.value = 110;
    stutterDelay.delayTime.value = 0.1;
    const timeDelay = ctx.createDelay(1.5), stopGain = G(1);
    timeDelay.delayTime.value = 0.014;
    const wobbleOsc = ctx.createOscillator(), wobbleDepth = G(0);
    wobbleOsc.frequency.value = 0.62;
    wobbleOsc.connect(wobbleDepth).connect(timeDelay.delayTime);
    wobbleOsc.start();
    const vinylSrc = ctx.createBufferSource(), vinylGain = G(0);
    vinylSrc.buffer = getVinylBuffer();
    vinylSrc.loop = true;
    vinylSrc.connect(vinylGain).connect(bus);
    vinylSrc.start();
    dryBus.connect(guard); wetSend.connect(room); room.connect(wet); wet.connect(guard);
    guard.connect(djFilter);
    djFilter.connect(vinylBody);
    vinylBody.connect(vinylTone);
    vinylTone.connect(crush);
    crush.connect(crushTone);
    crushTone.connect(djDry); djDry.connect(timeDelay);
    crushTone.connect(djIn); djIn.connect(stutterDelay); stutterDelay.connect(stutterHp); stutterHp.connect(stutterFb); stutterFb.connect(stutterDelay);
    stutterDelay.connect(djWet); djWet.connect(timeDelay);
    timeDelay.connect(stopGain); stopGain.connect(bus);
    // Two quiet, dark reflections on opposite sides of the room. No feedback path.
    const lowpass = ctx.createBiquadFilter();
    lowpass.frequency.value = 1600;
    wetSend.connect(lowpass);
    for (const [time, side, level] of [[0.31, -0.68, 0.16], [0.53, 0.68, 0.1]]) {
      const delay = ctx.createDelay(), pan = ctx.createStereoPanner();
      delay.delayTime.value = time; pan.pan.value = side;
      lowpass.connect(delay).connect(pan).connect(G(level)).connect(wet);
    }
    bus.connect(output);
    if (loopMeter) bus.connect(loopMeter);
    const cleanup = () => {
      fx.disposed = true;
      try { wobbleOsc.stop(); vinylSrc.stop(); } catch {}
      try { fx.scratchNode?.disconnect(); } catch {}
      try { bus.disconnect(); } catch {}
    };
    const fx = { input, dryBus, wetSend, channels, drumLow, drumSnap, wet, bus, guard, crush, crushTone, djFilter, vinylBody, vinylTone,
      djIn, djDry, djWet, stutterDelay, stutterFb, timeDelay, stopGain, wobbleDepth, vinylGain, scratchNode: null, disposed: false, cleanup };
    return fx;
  }
  function syncLoop(on) {
    if (!on) {
      loopLastStep = -1;
      clearAutoFx();
      stopVocalTake();
      if (loopFx) {
        transport.stop();
        const fx = loopFx;
        fx.bus.gain.setTargetAtTime(0, T(), 0.085);
        setTimeout(() => { fx.cleanup(); syncAmbFxWire(); }, 600);
        loopFx = null;
      }
      if (vocal.micOn) routeVocalTo(ensureActiveLoopFx());
      else vocal.routedFx = null;
      return;
    }
    if (!loopFx) {
      loopFx = createLoopFx(ambFxIn);
      syncAmbFxWire();
      ensureScratchWorklet();
      if (scratchWorkletReady) attachScratchNode(loopFx);
    }
    routeVocalTo(loopFx);
    updateLoopFx(loopFx);
    if (ctx.state === 'running') transport.tick(loopEffective(), T());
  }
  function applyLoopPerf(patch) {
    if ('djfx' in patch) loopPerf.djfx = !!patch.djfx;
    if ('vinyl' in patch) loopPerf.vinyl = !!patch.vinyl;
    if ('stop' in patch) loopPerf.stop = !!patch.stop;
    if ('crush' in patch) loopPerf.crush = !!patch.crush;
    if ('filter' in patch && Number.isFinite(+patch.filter)) loopPerf.filter = Math.max(-100, Math.min(100, +patch.filter));
    if ('pitch' in patch && Number.isFinite(+patch.pitch)) loopPerf.pitch = Math.max(-25, Math.min(25, +patch.pitch));
    if ('drumPunch' in patch && Number.isFinite(+patch.drumPunch)) loopPerf.drumPunch = Math.max(0, Math.min(100, +patch.drumPunch));
    if ('drumTune' in patch && Number.isFinite(+patch.drumTune)) loopPerf.drumTune = Math.max(-6, Math.min(6, +patch.drumTune));
    if ('fxDepth' in patch && Number.isFinite(+patch.fxDepth)) loopPerf.fxDepth = Math.max(0, Math.min(100, +patch.fxDepth));
    if (loopFx) updateLoopFx(loopFx);
    if (previewFx) updateLoopFx(previewFx);
  }
  function ensureActiveLoopFx() {
    if (ctx.state === 'suspended') ctx.resume();
    if (loopFx) return loopFx;
    if (!previewFx) {
      previewFx = createLoopFx(preview);
      ensureScratchWorklet();
    }
    updateLoopFx(previewFx);
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      previewFx?.cleanup();
      previewFx = null;
      maybeSuspend();
    }, 6000);
    clearTimeout(suspTimer);
    return previewFx;
  }
  // SP-404 synthesized drum one-shots (kick, snare, hat, clap) routed through the tight 404 drum channel & FX bus.
  function playPad(pad, when = null, destNode = null) {
    if (!destNode && (!ambGain() || !outLevel())) return;
    let dest = destNode;
    if (!dest) {
      const fx = ensureActiveLoopFx();
      const drumCh = fx.channels?.drums;
      // Route live auditions through the drum EQ channel when unmuted, or directly into drumLow so pads always audition cleanly.
      dest = drumCh && drumCh.level.gain.value > 0.01 ? drumCh.level : (fx.drumLow || fx.dryBus || fx.input);
    }
    const t = when ?? T();
    const punch = Math.max(0, Math.min(1, (loopPerf.drumPunch ?? 65) / 100));
    const tune = Math.pow(2, ((loopPerf.drumTune ?? 0) + (loopPerf.pitch ? 12 * Math.log2(perfSpeed()) * 0.5 : 0)) / 12);
    if (pad === 'kick') {
      // 1. Deep punchy sub sweep (fast chest drop -> warm fundamental tail)
      const sub = ctx.createOscillator(), subEnv = G(0);
      sub.type = 'sine';
      sub.frequency.setValueAtTime(175 * tune, t);
      sub.frequency.exponentialRampToValueAtTime(52 * tune, t + 0.042);
      sub.frequency.exponentialRampToValueAtTime(40 * tune, t + 0.24);
      subEnv.gain.setValueAtTime(0.001, t);
      subEnv.gain.linearRampToValueAtTime(0.32 + punch * 0.1, t + 0.003);
      subEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.27);
      sub.connect(subEnv).connect(dest);
      sub.start(t); sub.stop(t + 0.29);
      // 2. Warm mid-bass triangle body so the kick translates clearly on laptop speakers & headphones
      const body = ctx.createOscillator(), bodyLp = ctx.createBiquadFilter(), bodyEnv = G(0);
      body.type = 'triangle';
      body.frequency.setValueAtTime(118 * tune, t);
      body.frequency.exponentialRampToValueAtTime(56 * tune, t + 0.058);
      bodyLp.type = 'lowpass'; bodyLp.frequency.value = 340 * tune;
      bodyEnv.gain.setValueAtTime(0.001, t);
      bodyEnv.gain.linearRampToValueAtTime(0.11 + punch * 0.07, t + 0.003);
      bodyEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.09);
      body.connect(bodyLp).connect(bodyEnv).connect(dest);
      body.start(t); body.stop(t + 0.11);
      // 3. Crisp beater click transient to cut through dense chords
      const clk = ctx.createBufferSource(), clkBp = ctx.createBiquadFilter(), clkEnv = G(0);
      clk.buffer = getWhite();
      clkBp.type = 'bandpass'; clkBp.frequency.value = 2100 * tune; clkBp.Q.value = 1.4;
      clkEnv.gain.setValueAtTime(0.001, t);
      clkEnv.gain.linearRampToValueAtTime(0.09 + punch * 0.12, t + 0.0015);
      clkEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.015);
      clk.connect(clkBp).connect(clkEnv).connect(dest);
      clk.start(t, Math.random() * 3, 0.025);
      sub.onended = () => { subEnv.disconnect(); bodyEnv.disconnect(); clkEnv.disconnect(); };
    } else if (pad === 'snare') {
      // 1. Full-bandwidth white noise snare wires (clean highpass + presence peak + top tame)
      const n = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), pk = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), nEnv = G(0);
      n.buffer = getWhite();
      hp.type = 'highpass'; hp.frequency.value = 950 * tune;
      pk.type = 'peaking'; pk.frequency.value = 2650 * tune; pk.Q.value = 1.1; pk.gain.value = 4.5;
      lp.type = 'lowpass'; lp.frequency.value = 10500;
      nEnv.gain.setValueAtTime(0.001, t);
      nEnv.gain.linearRampToValueAtTime(0.2 + punch * 0.09, t + 0.002);
      nEnv.gain.exponentialRampToValueAtTime(0.032, t + 0.055);
      nEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.185);
      n.connect(hp).connect(pk).connect(lp).connect(nEnv).connect(dest);
      n.start(t, Math.random() * 3, 0.21);
      // 2. Woody drum shell tone (triangle + sine fundamental)
      const body = ctx.createOscillator(), bEnv = G(0);
      body.type = 'triangle';
      body.frequency.setValueAtTime(245 * tune, t);
      body.frequency.exponentialRampToValueAtTime(162 * tune, t + 0.038);
      bEnv.gain.setValueAtTime(0.001, t);
      bEnv.gain.linearRampToValueAtTime(0.21 + punch * 0.06, t + 0.002);
      bEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.105);
      body.connect(bEnv).connect(dest);
      body.start(t); body.stop(t + 0.12);
      // 3. Sharp stick crack transient
      const snap = ctx.createBufferSource(), snapBp = ctx.createBiquadFilter(), snapEnv = G(0);
      snap.buffer = getWhite();
      snapBp.type = 'bandpass'; snapBp.frequency.value = 3900 * tune; snapBp.Q.value = 1.7;
      snapEnv.gain.setValueAtTime(0.001, t);
      snapEnv.gain.linearRampToValueAtTime(0.1 + punch * 0.08, t + 0.0015);
      snapEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.012);
      snap.connect(snapBp).connect(snapEnv).connect(dest);
      snap.start(t, Math.random() * 3, 0.02);
      n.onended = () => { nEnv.disconnect(); bEnv.disconnect(); snapEnv.disconnect(); };
    } else if (pad === 'hat') {
      // 1. Crisp shimmering noise sizzle with tiny natural micro-variation so 8th-note runs groove organically
      const jitter = 0.96 + Math.random() * 0.08;
      const n = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), pk = ctx.createBiquadFilter(), env = G(0);
      n.buffer = getWhite();
      hp.type = 'highpass'; hp.frequency.value = 7200 * tune * jitter; hp.Q.value = 0.85;
      pk.type = 'peaking'; pk.frequency.value = 10200 * jitter; pk.Q.value = 1.3; pk.gain.value = 3.5;
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.15 + punch * 0.06, t + 0.0015);
      env.gain.exponentialRampToValueAtTime(0.0008, t + 0.056);
      n.connect(hp).connect(pk).connect(env).connect(dest);
      n.start(t, Math.random() * 3, 0.08);
      // 2. Classic metallic 808/404 cymbal partials for authentic hardware hi-hat bite
      const mBp = ctx.createBiquadFilter(), mEnv = G(0);
      mBp.type = 'bandpass'; mBp.frequency.value = 8400 * tune * jitter; mBp.Q.value = 2.0;
      mEnv.gain.setValueAtTime(0.001, t);
      mEnv.gain.linearRampToValueAtTime(0.036 + punch * 0.02, t + 0.0015);
      mEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.042);
      mBp.connect(mEnv).connect(dest);
      for (const freq of [3120, 4490, 6210]) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.value = freq * tune * jitter;
        osc.connect(mBp);
        osc.start(t); osc.stop(t + 0.05);
      }
      n.onended = () => { env.disconnect(); mEnv.disconnect(); };
    } else if (pad === 'clap') {
      // Classic 4-tap layered handclap flam with woody palm body + crisp upper slap air
      const offsets = [0, 0.009, 0.019, 0.03];
      for (let i = 0; i < offsets.length; i++) {
        const offset = offsets[i], isTail = i === offsets.length - 1;
        const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), env = G(0);
        n.buffer = getWhite();
        bp.type = 'bandpass'; bp.frequency.value = (isTail ? 1320 : 1550) * tune; bp.Q.value = isTail ? 1.35 : 1.85;
        env.gain.setValueAtTime(0.001, t + offset);
        env.gain.linearRampToValueAtTime((isTail ? 0.22 : 0.17) + punch * 0.07, t + offset + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0008, t + offset + (isTail ? 0.19 : 0.022));
        n.connect(bp).connect(env).connect(dest);
        n.start(t + offset, Math.random() * 3, isTail ? 0.22 : 0.035);
        n.onended = () => env.disconnect();
      }
      const air = ctx.createBufferSource(), airBp = ctx.createBiquadFilter(), airEnv = G(0);
      air.buffer = getWhite();
      airBp.type = 'bandpass'; airBp.frequency.value = 3100 * tune; airBp.Q.value = 1.3;
      airEnv.gain.setValueAtTime(0.001, t + 0.028);
      airEnv.gain.linearRampToValueAtTime(0.08 + punch * 0.05, t + 0.03);
      airEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
      air.connect(airBp).connect(airEnv).connect(dest);
      air.start(t + 0.028, Math.random() * 3, 0.16);
      air.onended = () => airEnv.disconnect();
    }
  }
  // Interactive vinyl turntable scratch & spin-back voice
  let scratchVoice = null, scratchIdle = null;
  function stopScratch() {
    clearTimeout(scratchIdle);
    if (!scratchVoice) return;
    const sv = scratchVoice; scratchVoice = null;
    const t = T();
    sv.env.gain.setTargetAtTime(0, t, 0.02);
    setTimeout(() => { try { sv.osc.stop(); sv.noise.stop(); sv.env.disconnect(); } catch {} }, 120);
    if (loopFx && !loopPerf.stop) loopFx.timeDelay.delayTime.setTargetAtTime(0.014, t, 0.04);
  }
  function scratchVinyl({ velocity = 0, active = false, spinback = false, gesture = '' }) {
    if (!ambGain() || !outLevel()) return;
    if (loopFx) ensureScratchWorklet();
    const kind = spinback ? 'spinback' : gesture;
    if (loopFx?.scratchNode) {
      stopScratch();
      if (kind) {
        const stepSec = 30 / Math.max(24, S.music.loop.bpm * perfSpeed());
        loopFx.scratchNode.port.postMessage({ type: 'gesture', kind, stepSamples: Math.round(stepSec * ctx.sampleRate) });
      } else {
        loopFx.scratchNode.port.postMessage({ type: 'manual', active, velocity: velocity * 3.4 });
      }
      return;
    }
    const fx = ensureActiveLoopFx();
    const t = T();
    if (kind) {
      const osc = ctx.createOscillator(), noise = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), env = G(0);
      osc.type = 'sawtooth';
      noise.buffer = getWhite();
      const dur = kind === 'spinback' ? 0.42 : 0.26;
      osc.frequency.setValueAtTime(kind === 'chirp' ? 320 : 210, t);
      osc.frequency.exponentialRampToValueAtTime(kind === 'rev' ? 115 : 1380, t + dur * 0.42);
      osc.frequency.exponentialRampToValueAtTime(92, t + dur);
      bp.type = 'bandpass'; bp.Q.value = 3.0;
      bp.frequency.setValueAtTime(680, t);
      bp.frequency.exponentialRampToValueAtTime(2800, t + dur * 0.45);
      bp.frequency.exponentialRampToValueAtTime(340, t + dur);
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.14, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.02);
      osc.connect(bp); noise.connect(G(0.35)).connect(bp);
      bp.connect(env).connect(fx.dryBus || fx.input);
      osc.start(t); noise.start(t, Math.random() * 3, dur + 0.05); osc.stop(t + dur + 0.04);
      osc.onended = () => env.disconnect();
      return;
    }
    if (!active) { stopScratch(); return; }
    const speed = Math.min(1, Math.abs(velocity));
    if (!scratchVoice) {
      const osc = ctx.createOscillator(), noise = ctx.createBufferSource();
      const bp = ctx.createBiquadFilter(), env = G(0);
      osc.type = 'sawtooth'; osc.frequency.value = 220;
      noise.buffer = getVinylBuffer(); noise.loop = true;
      bp.type = 'bandpass'; bp.Q.value = 3.6; bp.frequency.value = 900;
      osc.connect(bp); noise.connect(G(0.8)).connect(bp);
      bp.connect(env).connect(fx.input);
      osc.start(t); noise.start(t);
      scratchVoice = { osc, noise, bp, env };
    }
    const dir = velocity >= 0 ? 1 : -1;
    scratchVoice.osc.frequency.setTargetAtTime(110 + speed * 520 * (dir > 0 ? 1 : 0.85), t, 0.015);
    scratchVoice.bp.frequency.setTargetAtTime(480 + speed * 2100, t, 0.015);
    scratchVoice.env.gain.setTargetAtTime(speed > 0.02 ? 0.03 + speed * 0.095 : 0.004, t, 0.015);
    if (loopFx && !loopPerf.stop) {
      loopFx.timeDelay.delayTime.setTargetAtTime(0.014 + speed * 0.045, t, 0.02);
    }
    clearTimeout(scratchIdle);
    scratchIdle = setTimeout(stopScratch, 150);
  }
  // Local editing feedback never goes into a shared stream or starts background playback.
  const preview = G(0);
  preview.connect(comp);
  let previewTimer, previewFx;
  const heldPreviews = new Map();
  // ---------- Vocal Autotune Track (live microphone + single-note autotune + loop-synced recording) ----------
  const vocal = {
    micOn: false,
    opening: false,
    recording: false,
    recState: 'idle', // 'idle' | 'armed' | 'recording'
    countInBeats: 0,
    countInTimers: [],
    recProgress: 0,
    recLivePeaks: [],
    justSaved: false,
    monitor: true,
    bypass: false,
    targetMidi: 60, // C4
    micGain: 150,   // 25..400% mic input boost before compressor/autotune
    strength: 100,
    speed: 15,
    mix: 100,
    error: '',
    stream: null,
    src: null,
    preComp: null,
    preGain: null,
    node: null,
    monitorOut: G(0.68),
    takeOut: G(0.88),
    routedFx: null,
    takeBuffer: null,
    takeSrc: null,
    takeBpm: 54,
    takeBars: 2,
    peaks: [],
    spectro: null,
    recChunks: [],
    recSamples: 0,
    recMaxSamples: 0,
    recStartOffset: 0,
    recLoopSamples: 0,
    recBpm: 54,
    recBars: 2,
    workletReady: false,
    workletLoading: null,
  };
  function routeVocalTo(fx) {
    if (!fx || fx.disposed || !fx.channels?.vocal?.level) return;
    if (vocal.routedFx === fx) return;
    try { vocal.monitorOut.disconnect(); } catch {}
    try { vocal.takeOut.disconnect(); } catch {}
    vocal.monitorOut.connect(fx.channels.vocal.level);
    vocal.takeOut.connect(fx.channels.vocal.level);
    vocal.routedFx = fx;
  }
  function pushVocalState(extra = {}) {
    api.cmd({
      type: 'loop-vocal-state',
      micOn: vocal.micOn,
      recording: vocal.recording,
      recState: vocal.recState,
      countInBeats: vocal.countInBeats,
      recProgress: vocal.recProgress,
      recLivePeaks: vocal.recLivePeaks,
      justSaved: vocal.justSaved,
      monitor: vocal.monitor,
      bypass: vocal.bypass,
      targetMidi: vocal.targetMidi,
      micGain: vocal.micGain,
      strength: vocal.strength,
      speed: vocal.speed,
      mix: vocal.mix,
      hasTake: !!vocal.takeBuffer,
      takeBars: vocal.takeBars,
      peaks: vocal.peaks,
      spectro: vocal.spectro,
      error: vocal.error,
      ...extra,
    });
  }
  function syncVocalParams() {
    const t = T();
    vocal.monitorOut.gain.setTargetAtTime(vocal.monitor ? 0.68 : 0, t, 0.015);
    if (vocal.preGain) vocal.preGain.gain.setTargetAtTime(vocal.micGain / 100, t, 0.015);
    if (vocal.node) {
      vocal.node.port.postMessage({
        type: 'params',
        targetMidi: vocal.targetMidi,
        strength: vocal.strength / 100,
        speed: vocal.speed / 100,
        mix: vocal.mix / 100,
        bypass: vocal.bypass,
      });
    }
  }
  async function ensureAutotuneWorklet() {
    if (vocal.workletReady) return;
    if (!vocal.workletLoading) {
      vocal.workletLoading = ctx.audioWorklet.addModule('autotune-worklet.js').then(() => {
        vocal.workletReady = true;
      }, (e) => {
        vocal.workletLoading = null;
        throw e;
      });
    }
    await vocal.workletLoading;
  }
  async function pickVocalMicId(want) {
    if (!want || (!want.id && !want.label)) return '';
    const all = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput');
    const found = all.find((x) => want.id && x.deviceId === want.id) || all.find((x) => want.label && x.label === want.label);
    return found ? found.deviceId : '';
  }
  function stopVocalTake() {
    if (vocal.takeSrc) {
      try { vocal.takeSrc.stop(); } catch {}
      try { vocal.takeSrc.disconnect(); } catch {}
      vocal.takeSrc = null;
    }
  }
  function playVocalTake(when, offsetSec = 0) {
    stopVocalTake();
    if (!vocal.takeBuffer || !loopFx || vocal.recording) return;
    routeVocalTo(loopFx);
    const src = ctx.createBufferSource();
    src.buffer = vocal.takeBuffer;
    const rate = Math.max(0.5, Math.min(2.0, (S.music.loop.bpm / (vocal.takeBpm || S.music.loop.bpm)) * perfSpeed()));
    src.playbackRate.setValueAtTime(rate, when);
    src.connect(vocal.takeOut);
    const clampedOff = Math.max(0, Math.min(Math.max(0, vocal.takeBuffer.duration - 0.02), offsetSec));
    try { src.start(when, clampedOff); } catch {}
    vocal.takeSrc = src;
    src.onended = () => { if (vocal.takeSrc === src) vocal.takeSrc = null; };
  }
  function computeVocalSpectrogram(samples, sr, cols = 96, bands = 24, minHz = 80, maxHz = 4800) {
    const fftSize = 1024;
    const half = fftSize >> 1;
    const re = new Float32Array(fftSize);
    const im = new Float32Array(fftSize);
    const win = new Float32Array(fftSize);
    for (let i = 0; i < fftSize; i++) win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    const binHz = sr / fftSize;
    const edges = new Int32Array(bands + 1);
    for (let b = 0; b <= bands; b++) {
      const f = minHz * Math.pow(maxHz / minHz, b / bands);
      edges[b] = Math.max(1, Math.min(half - 1, Math.round(f / binHz)));
    }
    for (let b = 1; b <= bands; b++) if (edges[b] <= edges[b - 1]) edges[b] = Math.min(half - 1, edges[b - 1] + 1);
    const out = new Array(cols * bands);
    const len = samples.length;
    for (let c = 0; c < cols; c++) {
      const center = Math.floor(((c + 0.5) * len) / cols);
      const start = center - half;
      for (let i = 0; i < fftSize; i++) {
        const idx = start + i;
        re[i] = idx >= 0 && idx < len ? samples[idx] * win[i] : 0;
        im[i] = 0;
      }
      // Bit-reversal permutation
      for (let i = 1, j = 0; i < fftSize; i++) {
        let bit = half;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { const tmp = re[i]; re[i] = re[j]; re[j] = tmp; }
      }
      // In-place radix-2 Cooley-Tukey FFT
      for (let size = 2; size <= fftSize; size <<= 1) {
        const halfSize = size >> 1;
        const step = (-2 * Math.PI) / size;
        const wReStep = Math.cos(step), wImStep = Math.sin(step);
        for (let i = 0; i < fftSize; i += size) {
          let wRe = 1, wIm = 0;
          for (let j = 0; j < halfSize; j++) {
            const k = i + j, l = k + halfSize;
            const tRe = wRe * re[l] - wIm * im[l];
            const tIm = wRe * im[l] + wIm * re[l];
            re[l] = re[k] - tRe; im[l] = im[k] - tIm;
            re[k] += tRe; im[k] += tIm;
            const nextRe = wRe * wReStep - wIm * wImStep;
            wIm = wRe * wImStep + wIm * wReStep;
            wRe = nextRe;
          }
        }
      }
      const base = c * bands;
      for (let b = 0; b < bands; b++) {
        let peak = 0;
        const lo = edges[b], hi = Math.max(lo + 1, edges[b + 1]);
        for (let k = lo; k < hi; k++) {
          const mag = Math.hypot(re[k], im[k]) / (fftSize * 0.25);
          if (mag > peak) peak = mag;
        }
        const db = 20 * Math.log10(peak + 1e-6);
        const norm = Math.max(0, Math.min(1, (db + 58) / 54));
        out[base + b] = Math.round(norm * 255);
      }
    }
    return { cols, bands, minHz, maxHz, data: out };
  }
  function finalizeVocalRecording() {
    if (!vocal.recording && !vocal.recChunks.length) return;
    vocal.recording = false;
    const totalIn = vocal.recChunks.reduce((acc, c) => acc + c.length, 0);
    if (totalIn < Math.round(ctx.sampleRate * 0.08)) {
      vocal.recChunks = [];
      vocal.recSamples = 0;
      pushVocalState();
      return;
    }
    const loopSamples = Math.max(totalIn, vocal.recLoopSamples || totalIn);
    const buf = ctx.createBuffer(1, loopSamples, ctx.sampleRate);
    const dst = buf.getChannelData(0);
    const startOff = vocal.recStartOffset % loopSamples;
    let written = 0;
    for (const chunk of vocal.recChunks) {
      for (let i = 0; i < chunk.length && written < loopSamples; i++, written++) {
        dst[(startOff + written) % loopSamples] = chunk[i];
      }
    }
    // Gentle 8 ms fade-in/out at loop boundaries to avoid clicks
    const fade = Math.min(Math.round(ctx.sampleRate * 0.008), Math.floor(loopSamples / 8));
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      dst[i] *= g;
      dst[loopSamples - 1 - i] *= g;
    }
    // Compute 96 waveform peaks for UI visualization
    const numPeaks = 96;
    const stride = Math.max(1, Math.floor(loopSamples / numPeaks));
    const peaks = [];
    for (let p = 0; p < numPeaks; p++) {
      let mx = 0;
      const base = p * stride;
      const end = Math.min(loopSamples, base + stride);
      for (let i = base; i < end; i++) {
        const v = Math.abs(dst[i]);
        if (v > mx) mx = v;
      }
      peaks.push(Math.min(100, Math.round(mx * 160)));
    }
    vocal.takeBuffer = buf;
    vocal.takeBpm = vocal.recBpm;
    vocal.takeBars = vocal.recBars;
    vocal.peaks = peaks;
    vocal.spectro = computeVocalSpectrogram(dst, ctx.sampleRate);
    vocal.recChunks = [];
    vocal.recSamples = 0;
    vocal.recState = 'idle';
    vocal.countInBeats = 0;
    vocal.recProgress = 0;
    vocal.recLivePeaks = [];
    vocal.justSaved = true;
    pushVocalState();
    vocal.justSaved = false;
    tickMusic();
  }
  async function startVocalMic() {
    if (vocal.micOn || vocal.opening) return true;
    vocal.opening = true;
    vocal.error = '';
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      clearTimeout(suspTimer); suspTimer = null;
      await ensureAutotuneWorklet();
      const devId = await pickVocalMicId(S.voiceMic);
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: devId ? { exact: devId } : undefined,
            echoCancellation: true,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
        });
      } catch {
        // Fallback to system default mic if saved device is unavailable
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        });
      }
      const src = ctx.createMediaStreamSource(stream);
      const preGain = G(vocal.micGain / 100);
      const preComp = ctx.createDynamicsCompressor();
      preComp.threshold.value = -14;
      preComp.knee.value = 12;
      preComp.ratio.value = 4;
      preComp.attack.value = 0.006;
      preComp.release.value = 0.14;
      const node = new AudioWorkletNode(ctx, 'autotune-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      node.port.onmessage = ({ data }) => {
        if (!data) return;
        if (data.type === 'meter') {
          api.cmd({
            type: 'loop-vocal-state',
            meterOnly: true,
            level: data.level,
            detectedHz: data.detectedHz,
            detectedMidi: data.detectedMidi,
            targetMidi: data.targetMidi,
            targetHz: data.targetHz,
            voiced: data.voiced,
            shiftCents: data.shiftCents,
          });
        } else if (data.type === 'rec-chunk' && data.samples) {
          vocal.recChunks.push(data.samples);
          const prevSamples = vocal.recSamples;
          vocal.recSamples += data.samples.length;
          if (vocal.recMaxSamples > 0) {
            let chunkPeak = 0;
            for (let i = 0; i < data.samples.length; i++) {
              const a = Math.abs(data.samples[i]);
              if (a > chunkPeak) chunkPeak = a;
            }
            const pct = Math.min(100, Math.round(chunkPeak * 180));
            const b0 = Math.min(95, Math.floor((prevSamples / vocal.recMaxSamples) * 96));
            const b1 = Math.min(95, Math.floor((vocal.recSamples / vocal.recMaxSamples) * 96));
            for (let b = b0; b <= b1; b++) {
              vocal.recLivePeaks[b] = Math.max(vocal.recLivePeaks[b] || 0, pct);
            }
            vocal.recProgress = Math.min(1, vocal.recSamples / vocal.recMaxSamples);
            api.cmd({
              type: 'loop-vocal-state',
              meterOnly: true,
              recState: vocal.recState,
              recProgress: vocal.recProgress,
              recLivePeaks: vocal.recLivePeaks,
            });
          }
          if (vocal.recording && vocal.recMaxSamples > 0 && vocal.recSamples >= vocal.recMaxSamples) {
            stopVocalRecord();
          }
        } else if (data.type === 'rec-done') {
          finalizeVocalRecording();
        }
      };
      src.connect(preGain).connect(preComp).connect(node).connect(vocal.monitorOut);
      vocal.stream = stream;
      vocal.src = src;
      vocal.preComp = preComp;
      vocal.preGain = preGain;
      vocal.node = node;
      vocal.micOn = true;
      vocal.opening = false;
      const fx = ensureActiveLoopFx();
      routeVocalTo(fx);
      syncVocalParams();
      pushVocalState();
      return true;
    } catch (e) {
      vocal.opening = false;
      vocal.micOn = false;
      vocal.error = e?.message || 'Could not open microphone';
      pushVocalState();
      return false;
    }
  }
  function stopVocalMic() {
    if (vocal.recState !== 'idle') stopVocalRecord();
    vocal.micOn = false;
    vocal.opening = false;
    if (vocal.stream) {
      for (const track of vocal.stream.getTracks()) track.stop();
      vocal.stream = null;
    }
    try { vocal.src?.disconnect(); } catch {}
    try { vocal.preComp?.disconnect(); } catch {}
    try { vocal.preGain?.disconnect(); } catch {}
    try { vocal.node?.disconnect(); } catch {}
    vocal.src = vocal.preComp = vocal.preGain = vocal.node = null;
    pushVocalState({ level: 0, detectedHz: 0, detectedMidi: 0, voiced: false, shiftCents: 0 });
    schedulePreviewCleanup();
    maybeSuspend();
  }
  function clearCountInTimers() {
    for (const id of vocal.countInTimers) clearTimeout(id);
    vocal.countInTimers = [];
  }
  function playCountTick(when, accent = false) {
    if (!ambGain() || !outLevel()) return;
    const t = Math.max(T(), when);
    const osc = ctx.createOscillator(), env = G(0);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1180 : 780, t);
    osc.connect(env).connect(preview);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(accent ? 0.16 : 0.1, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0008, t + 0.045);
    osc.start(t);
    osc.stop(t + 0.055);
  }
  function beginVocalCapture(when = T()) {
    clearCountInTimers();
    stopVocalTake();
    const steps = S.music.loop.grid.length / MusicLoop.rows;
    const stepSec = 30 / Math.max(24, S.music.loop.bpm * perfSpeed());
    const loopSec = steps * stepSec;
    const loopSamples = Math.max(Math.round(ctx.sampleRate * 0.5), Math.round(loopSec * ctx.sampleRate));
    vocal.recChunks = [];
    vocal.recSamples = 0;
    vocal.recLoopSamples = loopSamples;
    vocal.recMaxSamples = loopSamples;
    vocal.recStartOffset = 0;
    vocal.recBpm = S.music.loop.bpm;
    vocal.recBars = Math.round(S.music.loop.grid.length / MusicLoop.barSize);
    vocal.recProgress = 0;
    vocal.recLivePeaks = new Array(96).fill(0);
    vocal.countInBeats = 0;
    vocal.recording = true;
    vocal.recState = 'recording';
    playCountTick(when, true);
    vocal.node?.port.postMessage({ type: 'record', on: true });
    pushVocalState();
  }
  function cancelVocalArm() {
    clearCountInTimers();
    vocal.recState = 'idle';
    vocal.countInBeats = 0;
    vocal.recProgress = 0;
    vocal.recLivePeaks = [];
    pushVocalState();
  }
  async function startVocalRecord() {
    if (vocal.recState !== 'idle') return;
    if (!vocal.micOn) {
      const ok = await startVocalMic();
      if (!ok) return;
    }
    const steps = S.music.loop.grid.length / MusicLoop.rows;
    const stepSec = 30 / Math.max(24, S.music.loop.bpm * perfSpeed());
    const beatMs = stepSec * 2 * 1000;
    // If loop is already playing, wait cleanly for Bar 1 (step 0) so the recording aligns effortlessly.
    if (loopFx && loopClock) {
      const elapsedSec = Math.max(0, (Date.now() - loopClock.at) / 1000);
      const curStep = (loopClock.step + elapsedSec / stepSec) % steps;
      const remSteps = (steps - curStep) % steps;
      if (remSteps < 0.35 || curStep < 0.25) {
        beginVocalCapture(T());
        return;
      }
      vocal.recState = 'armed';
      vocal.countInBeats = Math.max(1, Math.ceil(remSteps / 2));
      vocal.recProgress = 0;
      vocal.recLivePeaks = [];
      pushVocalState();
      return;
    }
    // Loop is stopped: give a crisp 4-beat count-in at the current BPM, then punch in on Bar 1.
    clearCountInTimers();
    vocal.recState = 'armed';
    vocal.countInBeats = 4;
    vocal.recProgress = 0;
    vocal.recLivePeaks = [];
    playCountTick(T(), false);
    pushVocalState();
    for (let b = 1; b <= 4; b++) {
      const id = setTimeout(() => {
        if (vocal.recState !== 'armed') return;
        if (b < 4) {
          vocal.countInBeats = 4 - b;
          playCountTick(T(), false);
          api.cmd({ type: 'loop-vocal-state', meterOnly: true, recState: 'armed', countInBeats: vocal.countInBeats });
        } else {
          beginVocalCapture(T());
        }
      }, Math.round(b * beatMs));
      vocal.countInTimers.push(id);
    }
  }
  function stopVocalRecord() {
    if (vocal.recState === 'armed') { cancelVocalArm(); return; }
    if (!vocal.recording) return;
    vocal.recording = false;
    vocal.recState = 'idle';
    if (vocal.node) vocal.node.port.postMessage({ type: 'record', on: false });
    else finalizeVocalRecording();
    pushVocalState();
  }
  function auditionVocalTarget() {
    if (!ambGain() || !outLevel()) return;
    if (ctx.state === 'suspended') ctx.resume();
    clearTimeout(suspTimer); suspTimer = null;
    const t = T();
    const freq = hz(vocal.targetMidi);
    const osc1 = ctx.createOscillator(), osc2 = ctx.createOscillator(), env = G(0);
    osc1.type = 'sine'; osc1.frequency.setValueAtTime(freq, t);
    osc2.type = 'triangle'; osc2.frequency.setValueAtTime(freq, t);
    const g2 = G(0.28);
    osc1.connect(env); osc2.connect(g2).connect(env);
    env.connect(preview);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.18, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0008, t + 0.48);
    osc1.start(t); osc2.start(t);
    osc1.stop(t + 0.52); osc2.stop(t + 0.52);
  }
  function handleVocalCmd(c) {
    if (c.action === 'sync') { pushVocalState(); return; }
    if (c.action === 'audition') { auditionVocalTarget(); return; }
    if (c.action === 'mic') {
      if (c.on) startVocalMic();
      else stopVocalMic();
      return;
    }
    if (c.action === 'record') {
      if (c.on) startVocalRecord();
      else stopVocalRecord();
      return;
    }
    if (c.action === 'clear') {
      stopVocalTake();
      vocal.takeBuffer = null;
      vocal.peaks = [];
      vocal.spectro = null;
      pushVocalState();
      return;
    }
    if (Number.isFinite(c.targetMidi)) vocal.targetMidi = Math.max(36, Math.min(84, Math.round(c.targetMidi)));
    if (Number.isFinite(c.micGain)) vocal.micGain = Math.max(25, Math.min(400, Math.round(c.micGain)));
    if (Number.isFinite(c.strength)) vocal.strength = Math.max(0, Math.min(100, Math.round(c.strength)));
    if (Number.isFinite(c.speed)) vocal.speed = Math.max(0, Math.min(100, Math.round(c.speed)));
    if (Number.isFinite(c.mix)) vocal.mix = Math.max(0, Math.min(100, Math.round(c.mix)));
    if (typeof c.monitor === 'boolean') vocal.monitor = c.monitor;
    if (typeof c.bypass === 'boolean') vocal.bypass = c.bypass;
    syncVocalParams();
    pushVocalState();
  }

  function schedulePreviewCleanup() {
    clearTimeout(previewTimer);
    if (heldPreviews.size > 0 || vocal.micOn) return;
    previewTimer = setTimeout(() => {
      if (heldPreviews.size > 0 || vocal.micOn) return;
      previewFx?.cleanup();
      previewFx = null;
      maybeSuspend();
    }, 6000);
  }
  function releasePreviewKey(key) {
    const entry = heldPreviews.get(key);
    if (!entry) return;
    heldPreviews.delete(key);
    clearTimeout(entry.timer);
    const t = T();
    entry.gate.gain.cancelScheduledValues(t);
    entry.gate.gain.setValueAtTime(entry.gate.gain.value, t);
    entry.gate.gain.setTargetAtTime(0, t, 0.045);
    setTimeout(() => { try { entry.gate.disconnect(); } catch {} }, 320);
    schedulePreviewCleanup();
  }
  function releaseAllPreviews() {
    for (const key of [...heldPreviews.keys()]) releasePreviewKey(key);
  }
  function previewNote({ voice, row, hold = false, release = false, releaseAll = false, key = null }) {
    if (releaseAll) { releaseAllPreviews(); return; }
    if (release) { releasePreviewKey(key ?? row); return; }
    if (!Number.isInteger(row) || row < 0 || row >= MusicLoop.rows || !Number.isInteger(voice) || !MusicLoop.voices[voice] || !ambGain() || !outLevel()) return;
    if (ctx.state === 'suspended') ctx.resume();
    if (!previewFx) previewFx = createLoopFx(preview);
    updateLoopFx(previewFx);
    const column = MusicLoop.voiceChar(voice).padStart(row + 1, '0').padEnd(MusicLoop.rows, '0');
    const [note] = MusicLoop.mixNotes(S.music.loop, column);
    note.level *= 0.9;
    if (hold) {
      const holdKey = key ?? row;
      releasePreviewKey(holdKey);
      const gate = G(1);
      gate.connect(previewFx.input);
      note.span = 32;
      note.hold = 12;
      loopNote(note, T(), 1, gate);
      const timer = setTimeout(() => releasePreviewKey(holdKey), 12000);
      heldPreviews.set(holdKey, { gate, timer });
      clearTimeout(previewTimer);
    } else {
      loopNote(note, T(), 30 / S.music.loop.bpm, previewFx.input);
      schedulePreviewCleanup();
    }
    clearTimeout(suspTimer);
  }

  let genOn = false, curPreset = null, genWired = false, genCut = null, curHush = false, genChordsLeft = 2, ambEndSentAt = 0;
  function notifyAmbientClipEnded(preset) {
    if (!S.music || S.music.autoRotate !== 'end' || S.music.preset !== preset) return;
    const now = Date.now();
    if (now - ambEndSentAt < 1200) return;
    ambEndSentAt = now;
    api.cmd({ type: 'ambient-clip-ended', preset });
  }
  genBus.disconnect();
  const score = window.createHouseMusic(ctx, ambFxIn, active => {
    if (scoreActive === active) return;
    scoreActive = active;
    clearTimeout(scoreTail);
    // Keep the output connected for the band's release when changing sources.
    scoreTail = active ? null : setTimeout(() => {
      scoreTail = null;
      syncAmbFxWire();
    }, 550);
    syncAmbFxWire();
  });
  window.houseBeat = score.beat;
  window.onRaceMusicChange = tickMusic;
  function tickMusic() {
    const P = PRESETS[S.music.preset] || PRESETS.pads;
    const silentAmb = curHush || (ambGain() === 0 && pcs.size === 0);
    const playing = S.music.playing && S.music.source === 'generative' && !theirs() && !silentAmb;
    // Let the original gallop take the table until the race loop ends.
    score(playing && !S.sfx.houseMuted && !window.driftSfx?.raceActive?.() ? houseScore : null);
    const ambActive = playing && !houseScore;
    const useCustom = S.music.preset === 'custom' && !!S.music.ambientFile && !ambFileFailed.has(S.music.ambientFile);
    syncAmbientFile(ambActive && useCustom);
    const useLoop = S.music.preset === 'loop';
    syncLoop(ambActive && useLoop && (MusicLoop.hasNotes(S.music.loop.grid, S.music.loop.drums, S.music.loop.layers) || !!vocal.takeBuffer || vocal.recState !== 'idle'));
    const on = ambActive && !useCustom && !useLoop;
    // Off, once it has faded and the reverb has rung out, the whole generative branch (drone, 5 s reverb, echo) is unplugged:
    // Chromium only works out nodes something is listening to, and otherwise they ran, silent, all day
    if (on) {
      ensureReverb();
      clearTimeout(genCut); genCut = null;
      if (!genWired) { genBus.connect(ambFxIn); genWired = true; syncAmbFxWire(); }
    } else if (genWired && !genCut) genCut = setTimeout(() => { genCut = null; if (!genOn && genWired) { genBus.disconnect(); genWired = false; syncAmbFxWire(); maybeSuspend(); } }, 12000);
    if (on !== genOn || curPreset !== S.music.preset) {
      const switching = on && genOn && curPreset && curPreset !== S.music.preset;
      const started = on && (curPreset !== S.music.preset || !genOn);
      genOn = on; curPreset = S.music.preset;
      if (started) {
        genChordsLeft = P.custom === 'dusk' ? 4 : 2;
        if (P.custom === 'dusk') { duskIdx = 0; duskStep = 3; duskPhraseLeft = 4; nextChord = T() + rand(19, 27) * paceScale(); nextNote = T() + 0.9; playDuskChord(P, 0.9); }
        else { chord = 0; nextChord = T() + rand(35, 60) * paceScale(); nextNote = T() + 0.3; tuneDrone(P, switching ? 2.2 : 0.8); }
      }
      if (switching) {
        // Gentle dip-and-swell so reverb tails from the previous preset crossfade smoothly into the new one
        genBus.gain.setTargetAtTime(0.42, T(), 0.25);
        setTimeout(() => { if (genOn) genBus.gain.setTargetAtTime(1, T(), 0.75); }, 320);
      } else {
        genBus.gain.setTargetAtTime(on ? 1 : 0, T(), on ? 0.6 : houseScore ? .12 : 1.2);
      }
    }
    if (!on) return;
    const t = T();
    if (P.custom === 'dusk') { tickDusk(P, t); return; }
    if (t >= nextChord) {
      if (S.music && S.music.autoRotate === 'end' && --genChordsLeft <= 0) {
        notifyAmbientClipEnded(S.music.preset);
        return;
      }
      chord = pick(P.moves); nextChord = t + rand(35, 65) * paceScale(); tuneDrone(P, 3);
    }
    if (t >= nextNote) {
      // wander by small steps so melodies feel connected rather than random
      lastDeg = Math.max(0, Math.min(P.scale.length - 1, lastDeg + pick([-2, -1, -1, 1, 1, 2, 3])));
      const midi = P.root + chord + P.scale[lastDeg] + 12 * pick(P.octs);
      if (Math.random() < P.bell) bellNote(P, midi); else padNote(P, midi);
      if (Math.random() < 0.3) padNote(P, P.root + chord + pick([0, 7]) + (P.root < 45 ? 12 : 0));   // anchor tone
      nextNote = t + rand(P.gap[0], P.gap[1]) * paceScale();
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
  const shareBus = G(0); mediaFxOut.connect(shareBus);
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
  let fading = false, ambFading = false, suspTimer = null;
  const anyNatureOn = () => Object.keys(N).some((k) => (S.music.nature[k] || 0) > 0.01);
  const audioNeeded = () => {
    const m = S.music;
    const filesPlaying = m.source === 'files' && m.playing && m.playlist.length > 0 && !theirs() && !curHush;
    const genPlaying = m.source === 'generative' && m.playing && !theirs() && !curHush && (ambGain() > 0 || pcs.size > 0);
    const natPlaying = m.playing && ambGain() > 0 && outLevel() > 0 && anyNatureOn();
    return filesPlaying || genPlaying || natPlaying || hearPC() || !!pcAnalyser || !!pcBusy || !!gsrc || gWant || pcs.size > 0 || vocal.micOn || vocal.recState !== 'idle';
  };
  function maybeSuspend() {
    clearTimeout(suspTimer); suspTimer = null;
    if (audioNeeded() || previewFx || genWired || ambFileWired || Object.values(natWired).some(Boolean)) return;
    if (ctx.state === 'running') {
      suspTimer = setTimeout(() => {
        suspTimer = null;
        if (!audioNeeded() && !genWired && !ambFileWired && !Object.values(natWired).some(Boolean) && ctx.state === 'running') ctx.suspend().catch(() => {});
      }, 2500);
    }
  }
  function apply() {
    const m = S.music, t = T();
    const videoSound = !!S.videoLeader && !S.video.paused;   // the video's own soundtrack takes over from the music (while it plays: a paused video left on one monitor in Mix shouldn't silence it)
    // Settings' "Pause ambient music for other media" (on unless turned off): the generated music waits while a video, a Surf
    // page, Spotify, or another music app plays sound. Off, it carries on underneath. Music from the library always gives way to a video.
    const yieldMode = S.ambientYield || (S.ambientYields === false ? 'off' : 'pause');
    const other = videoSound || !!(S.web || {}).audible || !!S.extMedia;
    const ducking = m.source === 'generative' && yieldMode === 'duck' && other && !theirs();
    curHush = m.source === 'off' || theirs() || (m.source === 'files' ? videoSound : yieldMode === 'pause' && other);
    if (!m.playing || !S.ambientFadeAt) ambFading = false;
    if (audioNeeded()) { clearTimeout(suspTimer); suspTimer = null; if (ctx.state === 'suspended') ctx.resume(); }
    if (!fading) setTarget(master.gain, m.playing ? 1 : 0, t, 0.35);
    setTarget(out.gain, outLevel(), t, 0.05);
    setTarget(preview.gain, ambGain(), t, 0.02);
    if (previewFx) updateLoopFx(previewFx);
    syncShare(curHush);
    setTarget(musicBus.gain, curHush ? 0 : ducking ? 0.30 : 1.4, t, other ? 0.45 : 0.6);
    if (!ambFading) {
      const natVol = isFinite(+m.natureVolume) ? Math.max(0, Math.min(1, +m.natureVolume)) : 1;
      setTarget(ambLvl.gain, ambGain(), t, 0.08);
      setTarget(natLvl.gain, Math.min(1.6, ambGain() / 0.36) * natVol * natVol, t, 0.08);
    }
    setTarget(mediaLvl.gain, mediaGain(), t, 0.08);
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
    applyMood();
    maybeSuspend();
    syncTick();
  }
  api.on('state', (ns) => { S = ns; apply(); });
  api.on('cmd', (c) => {
    if (c.type === 'house-score') {
      houseScore = c.cue;
      tickMusic();
      if (houseScore?.id) houseScore = { ...houseScore, result: '', id: 0 };
      return;
    }
    if (c.type === 'loop-preview') previewNote(c);
    else if (c.type === 'loop-vocal') handleVocalCmd(c);
    else if (c.type === 'loop-fx') applyLoopPerf(c);
    else if (c.type === 'loop-pad') playPad(c.pad);
    else if (c.type === 'loop-scratch') scratchVinyl(c);
    else if (c.type === 'loop-cue') {
      syncLoop(false);
      transport.cue(c.step);
      if (vocal.takeBuffer && !vocal.recording && c.step > 0) {
        const stepSec = 30 / Math.max(24, S.music.loop.bpm * perfSpeed());
        setTimeout(() => { if (loopFx && vocal.takeBuffer && !vocal.recording) playVocalTake(T(), c.step * stepSec); }, 40);
      }
    }
    else if (c.type === 'loop-watch') watchLoop(c.on);
    else if (c.type === 'loop-sync') api.cmd({ type: 'loop-clock', clock: loopClock });
    else if (c.type === 'next') step(1);
    else if (c.type === 'prev') { if (player.currentTime > 4) player.currentTime = 0; else step(-1); }
    else if (c.type === 'play-index') playIndex(c.index);
    else if (c.type === 'music-seek') { if (isFinite(player.duration)) player.currentTime = Math.max(0, Math.min(player.duration - 0.1, +c.pos || 0)); }
    else if (c.type === 'rtc') { if (c.d && typeof c.d === 'object') (c.from ? rtcHost(c.from, c.d) : rtcGuest(c.d)).catch((e) => console.log('music stream set-up: ' + e.message)); }
    else if (c.type === 'fadeout') { fading = true; master.gain.cancelScheduledValues(T()); master.gain.setTargetAtTime(0, T(), 2.2); }
    else if (c.type === 'ambient-fadeout') {
      ambFading = true;
      const t = T();
      ambLvl.gain.cancelScheduledValues(t); ambLvl.gain.setTargetAtTime(0, t, 2.8);
      natLvl.gain.cancelScheduledValues(t); natLvl.gain.setTargetAtTime(0, t, 2.8);
    }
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
    if (++n % 6 === 0) { tickMusic(); tickAmbientCrossfade(); }
    else if (loopFx) transport.tick(loopEffective(), T());
    if (loopMeter && n % 2 === 0) sendLoopMeter();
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
