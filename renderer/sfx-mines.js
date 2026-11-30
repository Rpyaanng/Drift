/* Drift — Mines' sounds (renderer/mines.js), built from sfx.js's instruments (K), all synthesized on C and G and short:
     mnStart   your stake goes down and a fresh grid is laid: chips, a soft rising pair of mallets
     mnGem     a safe tile: a glassy two-note clink (C6 then G6)
     mnGemHi   a safe tile once you're past 5×: the clink an octave up with a sparkle over it (the climb getting giddy)
     mnBoom    a mine: a low thump and a crackle of noise, then the tables' soft "wah-wahh" (a shrug, not a joke)
     mnCash    a cash-out: chips sliding over, and a bright little run up
     mnBig     a cash-out at 10× or more: the tables' win (brass, sparkle, hands)
     mnToken   the scene token: a horn, a bell run up to C7, a held chord swelling
   main.js plays them from what changes between two views of your own seat (its GM_SOUNDS): a new game started, a pick
   added, the game's state turning to boom / cashed / clear, the view's tokens going up. */
(window.driftSfxMore = window.driftSfxMore || []).push((K) => {
  const { N, E5, voice, noise, mallet, bell, chord, chips, slide, celebrate, deflate, rise, horn } = K;
  return {
    sounds: {
      mnStart: (a, d, t) => { chips(a, d, t, 4, 0.7); mallet(a, d, t + 0.14, N.C5, 0.28, 0.35, 5000); mallet(a, d, t + 0.22, N.G5, 0.24, 0.4, 5000); },
      mnGem: (a, d, t) => { bell(a, d, t, N.C6, 0.22, 0.45); bell(a, d, t + 0.06, N.G6, 0.18, 0.55); },
      mnGemHi: (a, d, t) => {
        bell(a, d, t, N.G6, 0.2, 0.45); bell(a, d, t + 0.05, N.C7, 0.18, 0.6);
        noise(a, d, t + 0.03, { f: 9000, q: 0.8, dur: 0.25, level: 0.05, atk: 0.04 });       // (a sparkle over it)
      },
      mnBoom: (a, d, t) => {
        voice(a, d, t, { f: 90, f2: 38, glide: 0.25, dur: 0.35, level: 0.5, atk: 0.002 });       // the thump
        noise(a, d, t, { f: 700, q: 0.5, dur: 0.4, level: 0.6, atk: 0.002 });       // the blast
        for (let i = 0; i < 6; i++) noise(a, d, t + 0.05 + i * 0.045 + Math.random() * 0.02, { f: 2500 + Math.random() * 2500, q: 3, dur: 0.02, level: 0.2 * (1 - i / 7) });       // crackle
        deflate(a, d, t + 0.32, 0.7, 0.3);
      },
      mnCash: (a, d, t) => { slide(a, d, t, 0.9); [N.C5, E5, N.G5, N.C6].forEach((f, i) => mallet(a, d, t + 0.32 + i * 0.06, f, 0.26, 0.35, 5500)); },
      mnBig: (a, d, t) => { slide(a, d, t, 0.9); celebrate(a, d, t + 0.25, 1.2, 0.5); },
      mnToken: (a, d, t) => {
        horn(a, d, t, 0.45, 0.1);
        [N.C5, E5, N.G5, N.C6, E5 * 2, N.G6, N.C7].forEach((f, i) => bell(a, d, t + 0.12 + i * 0.06, f, 0.22 - i * 0.015, 0.7));
        rise(a, d, t + 0.1, 0.9, 0.5);
        chord(a, d, t + 0.6, [N.C4, N.G4, N.C5, E5, N.G5], 1.1, 0.04, { vib: 0.006 });
      },
    },
    levels: { mnStart: 1.3, mnGem: 1.2, mnGemHi: 1.2, mnBoom: 1.6, mnCash: 1.4, mnBig: 1.4, mnToken: 1.4 },
  };
});
