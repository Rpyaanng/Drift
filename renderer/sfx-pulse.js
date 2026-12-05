/* Drift — Pulse's hub sounds (renderer/pulse.js, docs/plans/pulse.md), synthesized on C & G with richer theatrical punch:
     plStart   match countdown / launch: shimmering harmonic chord + rising arpeggio
     plDrop    chord locked onto your grid: tight warm percussive block + bright harmonic overtone
     plBeat    on-beat Beat Sync drop: sparkling fifth chime + warm lift
     plSweep   Pulse Wave detonating primed clusters: luminous bell chord
     plChain   multi-cluster / cascade / Nova blast: euphoric ascending pentatonic cascade + brass swell
     plAttack  incoming Static warning: urgent sub pulse + laser zap
     plCounter counter-cancelled incoming Static: crisp rising shield deflection chime
     plSurge   Harmonic Surge activated: massive rising synth swell + open chord
     plKo      knocked out: dramatic downward pitch dive + filter sweep
     plWin     match victory / Scene Token: celebratory fanfare + bell cascade + applause */
(window.driftSfxMore = window.driftSfxMore || []).push((K) => {
  const { N, E5, voice, noise, mallet, bell, brass, chord, block, celebrate, deflate, rise, horn } = K;
  return {
    sounds: {
      plStart: (a, d, t) => {
        chord(a, d, t, [N.C4, N.G4, N.C5, E5], 0.8, 0.06);
        [N.C5, N.G5, N.C6, N.G6].forEach((f, i) => bell(a, d, t + 0.05 + i * 0.065, f, 0.22 - i * 0.02, 0.55));
      },
      plDrop: (a, d, t) => {
        block(a, d, t, N.C4, 0.36);
        mallet(a, d, t + 0.008, N.G4, 0.16, 0.2, 4800);
      },
      plBeat: (a, d, t) => {
        mallet(a, d, t, N.C5, 0.22, 0.28, 6500);
        bell(a, d, t + 0.02, N.G5, 0.18, 0.42);
      },
      plSweep: (a, d, t) => {
        bell(a, d, t, N.G5, 0.22, 0.62);
        bell(a, d, t + 0.05, N.C6, 0.24, 0.78);
        chord(a, d, t + 0.03, [N.C4, N.G4, N.C5], 0.45, 0.04);
      },
      plChain: (a, d, t) => {
        [N.C5, N.D5, E5, N.G5, N.C6, N.G6].forEach((f, i) => bell(a, d, t + i * 0.042, f, 0.24 - i * 0.018, 0.85));
        brass(a, d, t + 0.04, N.C4, 0.48, 0.09, { bright: 3800 });
      },
      plAttack: (a, d, t) => {
        voice(a, d, t, { f: 220, f2: 92, glide: 0.18, dur: 0.26, level: 0.42, atk: 0.003, type: 'sawtooth', cut: 1800, cut2: 400 });
        noise(a, d, t + 0.01, { f: 3400, q: 2.5, dur: 0.12, level: 0.16 });
      },
      plCounter: (a, d, t) => {
        [N.G5, N.C6, N.G6].forEach((f, i) => bell(a, d, t + i * 0.04, f, 0.22, 0.55));
        noise(a, d, t, { f: 5200, q: 1.8, dur: 0.08, level: 0.12 });
      },
      plSurge: (a, d, t) => {
        rise(a, d, t, 0.85, 0.38);
        chord(a, d, t + 0.08, [N.C4, N.G4, N.C5, E5, N.G5], 1.25, 0.075);
        brass(a, d, t + 0.12, N.G4, 0.75, 0.08, { bright: 4400 });
        bell(a, d, t + 0.2, N.C6, 0.26, 1.1);
      },
      plKo: (a, d, t) => {
        voice(a, d, t, { f: 164, f2: 52, glide: 0.32, dur: 0.48, level: 0.44, atk: 0.004, type: 'sawtooth', cut: 1400, cut2: 240 });
        deflate(a, d, t + 0.14, 0.72, 0.28);
      },
      plWin: (a, d, t) => {
        horn(a, d, t, 0.48, 0.11);
        [N.C5, E5, N.G5, N.C6, E5 * 2, N.G6, N.C7].forEach((f, i) => bell(a, d, t + 0.2 + i * 0.06, f, 0.25 - i * 0.02, 1.05));
        celebrate(a, d, t + 0.65, 1.6, 0.55);
      },
    },
    levels: {
      plStart: 1.3,
      plDrop: 0.95,
      plBeat: 1.25,
      plSweep: 1.3,
      plChain: 1.4,
      plAttack: 1.35,
      plCounter: 1.35,
      plSurge: 1.45,
      plKo: 1.4,
      plWin: 1.35,
    },
  };
});
