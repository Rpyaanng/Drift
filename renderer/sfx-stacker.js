/* Drift — Stacker's sounds (renderer/stacker.js), built from sfx.js's instruments (K), all synthesized on C and G and short:
     stStart   a go paid for: chips, then the tower's lights blinking on (a quick climb of soft mallets C5 G5 C6)
     stDrop    a row landing square on the one below: a solid wooden block and a bright bell (C6) over it
     stCut     a row landing with a piece cut off: the block, a short noise snip and the bell a fifth lower (G5)
     stMiss    a row missing the stack (the go is over): a low thud and the tables' soft "wah-wahh"
     stLine    the prize line reached (row 8): a bell pair ringing out and a swelling chord: Cash out or play on?
     stOn      Play on chosen: a heartbeat under a rising pad, short (the climb to the top begins)
     stCash    cashing out at the line: chips sliding over, a little run up
     stTop     the top row: the scene token. A horn, a bell run up to C7, the tables' win with hands
   main.js plays them from what changes between two views of your own seat (its GM_SOUNDS): see the list in the report. */
(window.driftSfxMore = window.driftSfxMore || []).push((K) => {
  const { N, E5, voice, noise, mallet, bell, chord, chips, slide, block, celebrate, deflate, rise, suspense, horn } = K;
  return {
    sounds: {
      stStart: (a, d, t) => { chips(a, d, t, 4, 0.7); [N.C5, N.G5, N.C6].forEach((f, i) => mallet(a, d, t + 0.16 + i * 0.06, f, 0.24, 0.35, 5000)); },
      stDrop: (a, d, t) => { block(a, d, t, N.C5 / 2, 0.5); bell(a, d, t + 0.01, N.C6, 0.16, 0.4); },
      stCut: (a, d, t) => {
        block(a, d, t, N.C5 / 2, 0.45);
        noise(a, d, t + 0.02, { f: 4200, q: 2, dur: 0.06, level: 0.18 });       // (the snip)
        bell(a, d, t + 0.02, N.G5, 0.14, 0.35);
      },
      stMiss: (a, d, t) => {
        voice(a, d, t, { f: 110, f2: 55, glide: 0.18, dur: 0.28, level: 0.45, atk: 0.002 });
        noise(a, d, t, { f: 500, q: 0.7, dur: 0.18, level: 0.25 });
        deflate(a, d, t + 0.18, 0.7, 0.3);
      },
      stLine: (a, d, t) => {
        bell(a, d, t, N.G5, 0.22, 0.8); bell(a, d, t + 0.09, N.C6, 0.22, 1.0);
        chord(a, d, t + 0.05, [N.C4, N.G4, N.C5, E5], 0.8, 0.05);
      },
      stOn: (a, d, t) => { suspense(a, d, t, 1.1, 0.3); rise(a, d, t, 0.9, 0.35); },
      stCash: (a, d, t) => { slide(a, d, t, 0.9); [N.C5, E5, N.G5, N.C6].forEach((f, i) => mallet(a, d, t + 0.32 + i * 0.06, f, 0.26, 0.35, 5500)); },
      stTop: (a, d, t) => {
        horn(a, d, t, 0.45, 0.1);
        [N.C5, E5, N.G5, N.C6, E5 * 2, N.G6, N.C7].forEach((f, i) => bell(a, d, t + 0.3 + i * 0.06, f, 0.26 - i * 0.02, 0.9));
        celebrate(a, d, t + 0.75, 1.6, 0.55);
      },
    },
    levels: { stStart: 1.3, stDrop: 1.4, stCut: 1.4, stMiss: 1.5, stLine: 1.4, stOn: 1.5, stCash: 1.4, stTop: 1.3 },
  };
});
