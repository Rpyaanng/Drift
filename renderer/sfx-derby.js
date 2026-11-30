/* Drift — Cat Derby's sounds (renderer/derby.js), built from sfx.js's instruments (K), all synthesized on C and G and short:
     dyOff      they're off: a bugle call to the gate (our own, on C and G) while the cats are held, then the starting pistol
                as the gates spring (the screen opens them gate + lag = 1.65 s after the race starts), and paws getting away
     dyStretch  the run for home: a swell climbing under a quickening patter (the field bunching for the line)
     dyLine     the winner over the line: a camera's shutter and a bright bell (any finish you watched)
     dyPhoto    a photo finish: a held breath while the close-up runs in slow motion, then the shutter and the flash as the
                photo is taken (1.4 s in, renderer/derby.js CU.slow), and a chord left hanging (instead of dyLine)
     dyDead     a dead heat: the same held breath and shutter, then two bells struck together and a chord that settles both ways
     dyWin      your race came good: the tables' win (brass, sparkle, hands)
     dyLose     your race didn't: the tables' soft "wah-wahh" (a shrug, not a joke)
     dyToken    the scene token, all five called: a horn, a bell run up to C7, a held chord swelling
   And one loop (sfx.js LOOPS), the race's music while they run:
     dyRun      a gallop: a plucked bass on C and G, clip-clop woodblocks before each beat, ticking hats and a pizzicato tune.
                lvl 2 (the run for home) is quicker, the tune an octave up with brass stabs, a snare and a roll into each phrase.
   main.js plays them from what changes between two views (its GM_SOUNDS, GM_LOOPS): phase betting → racing, stretch turning
   true, phase racing → done (a photo, a dead heat or neither), your seat's net once done (after the close-up on a photo),
   the view's tokens going up; dyRun while the phase is racing and the gates are open on the screen. */
(window.driftSfxMore = window.driftSfxMore || []).push((K) => {
  const { N, E5, G3, voice, noise, mallet, bell, brass, chord, block, celebrate, deflate, rise, suspense, horn } = K;
  const C2 = 65.41, G2 = 98.0, C3 = 130.81, E6 = E5 * 2;
  const paws = (a, d, t, len, level, from = 0.13, to = 0.07) => {       // soft pads on turf: a low thud and a brush of noise, quickening
    for (let x = 0, gap = from; x < len; x += gap, gap = Math.max(to, gap * 0.94)) {
      voice(a, d, t + x, { f: 110 + Math.random() * 30, f2: 70, glide: 0.04, dur: 0.06, level: level * (0.6 + 0.4 * Math.random()), atk: 0.002 });
      noise(a, d, t + x, { f: 700 + Math.random() * 400, q: 1.4, dur: 0.04, level: level * 0.5 });
    }
  };
  const shutter = (a, d, t, level) => { noise(a, d, t, { f: 3800, q: 3, dur: 0.02, level }); noise(a, d, t + 0.045, { f: 2400, q: 3, dur: 0.03, level: level * 0.8 }); };
  // the starting pistol: a crack (broad noise, very fast), a thump under it, and its echo off the stands
  const pistol = (a, d, t, level) => {
    noise(a, d, t, { f: 2600, q: 0.35, dur: 0.05, level, atk: 0.0005 });
    noise(a, d, t, { f: 6500, q: 0.5, dur: 0.025, level: level * 0.6, atk: 0.0005 });
    voice(a, d, t, { f: 150, f2: 45, glide: 0.09, dur: 0.16, level: level * 0.4, atk: 0.001 });
    noise(a, d, t + 0.09, { f: 900, q: 0.5, dur: 0.55, level: level * 0.14, atk: 0.02 });
    noise(a, d, t + 0.32, { f: 700, q: 0.5, dur: 0.4, level: level * 0.06, atk: 0.03 });
  };
  // the call to the gate: a bugle's few notes (our own figure: G up to C, a turn on E, home on G and C)
  const BUGLE = [[N.G4, 0, 0.12], [N.C5, 0.14, 0.12], [E5, 0.28, 0.12], [N.G5, 0.42, 0.26], [E5, 0.72, 0.1], [N.G5, 0.84, 0.1], [N.C6, 0.98, 0.38]];
  const bugle = (a, d, t, level) => { for (const [f, at, dur] of BUGLE) brass(a, d, t + at, f, dur, level, { bright: 2600 }); };
  const held = (a, d, t) => {       // the close-up in slow motion: a held breath (renderer/derby.js CU.slow = 1.4 s), then the photo
    suspense(a, d, t, 1.3, 0.3);
    voice(a, d, t + 0.7, { f: 2600, f2: 5200, glide: 0.6, dur: 0.7, level: 0.03, atk: 0.05 });       // (the flash charging)
    shutter(a, d, t + 1.4, 0.55); shutter(a, d, t + 1.52, 0.4);
  };

  // ---- dyRun: the race's music, a beat a step ----
  // the tune, an eighth note at a time over four bars (0 a rest), on C, D, E and G
  const TUNE = [
    N.G4, 0, N.C5, 0, E5, N.D5, N.C5, 0,
    N.G4, 0, N.C5, 0, N.D5, 0, E5, 0,
    N.G5, 0, E5, 0, N.D5, N.C5, N.D5, 0,
    E5, N.D5, N.C5, 0, N.G4, 0, N.C5, 0,
  ];
  const ROOT = [C2, C2, G2, C2];       // the bass under each bar
  function run(a, d, t, n, lvl) {
    const hot = lvl >= 2, beat = hot ? 0.3 : 0.38, bar = Math.floor(n / 4) % 4, b = n % 4, root = ROOT[bar];
    // the bass: the root on the beat, its fifth on the off-beat
    voice(a, d, t, { f: root, dur: 0.24, level: 0.2, cut: 900, atk: 0.003, partials: [[2, 0.35, 0.3], [3, 0.1, 0.2]] });
    voice(a, d, t + beat / 2, { f: root * 1.5, dur: 0.16, level: 0.12, cut: 900, atk: 0.003, partials: [[2, 0.3, 0.3]] });
    // the gallop: two quick clops leading into the next beat
    block(a, d, t + beat * 0.62, 760, 0.09); block(a, d, t + beat * 0.8, 980, 0.11);
    // hats on the eighths, the off-beat a little brighter
    noise(a, d, t, { f: 8500, q: 1.2, dur: 0.025, level: 0.03 });
    noise(a, d, t + beat / 2, { f: 9500, q: 1.2, dur: 0.035, level: 0.045 });
    // the tune: two eighths a beat
    for (let k = 0; k < 2; k++) {
      const f = TUNE[(bar * 8 + b * 2 + k) % TUNE.length]; if (!f) continue;
      const at = t + k * beat / 2;
      mallet(a, d, at, hot ? f * 2 : f, 0.075, 0.22, 5200);
      if (hot) mallet(a, d, at, f, 0.04, 0.2, 3000);
    }
    if (hot) {
      if (b === 0) chord(a, d, t, [N.C4 * (root === G2 ? 1.5 : 1), N.G4 * (root === G2 ? 1.5 : 1)], 0.12, 0.028, { bright: 2200 });       // a stab on each bar
      if (b === 1 || b === 3) { noise(a, d, t, { f: 1900, q: 0.7, dur: 0.12, level: 0.07 }); voice(a, d, t, { f: 190, f2: 150, glide: 0.06, dur: 0.1, level: 0.04, atk: 0.001 }); }
      if (bar === 3 && b === 3) for (let x = 0; x < beat; x += beat / 6) noise(a, d, t + x, { f: 1900 + x * 800, q: 0.8, dur: 0.05, level: 0.03 + 0.08 * x / beat });       // a roll into the next phrase
    }
    return beat;
  }

  return {
    sounds: {
      dyOff: (a, d, t) => {
        bugle(a, d, t, 0.05);
        const go = t + 1.62;       // (the gates open on the screen 1.65 s after the race starts: derby.js RACE.gate + RACE.lag)
        pistol(a, d, go, 0.55);
        block(a, d, go + 0.02, 900, 0.35); noise(a, d, go + 0.02, { f: 500, q: 0.8, dur: 0.12, level: 0.25 });       // the gates springing
        paws(a, d, go + 0.1, 1.1, 0.16);
      },
      dyStretch: (a, d, t) => { rise(a, d, t, 1.6, 0.4); paws(a, d, t, 1.6, 0.14, 0.1, 0.055); mallet(a, d, t + 1.4, N.G5, 0.22, 0.4, 5000); },
      dyLine: (a, d, t) => { shutter(a, d, t, 0.45); bell(a, d, t + 0.05, N.G5, 0.22, 0.6); bell(a, d, t + 0.12, N.C6, 0.2, 0.8); },
      dyPhoto: (a, d, t) => {
        held(a, d, t);
        bell(a, d, t + 1.5, N.C6, 0.2, 0.8);
        chord(a, d, t + 1.6, [N.C4, N.G4, N.C5], 0.9, 0.035, { vib: 0.004 });
      },
      dyDead: (a, d, t) => {
        held(a, d, t);
        bell(a, d, t + 1.5, N.G5, 0.2, 1); bell(a, d, t + 1.5, N.C6, 0.2, 1);       // (both at once: neither in front)
        chord(a, d, t + 1.62, [G3, N.C4, N.G4, E5], 0.7, 0.03);
        chord(a, d, t + 2.1, [N.C4, N.G4, N.C5, E5], 0.9, 0.035, { vib: 0.004 });
      },
      dyWin: (a, d, t) => celebrate(a, d, t, 1.3, 0.5),
      dyLose: (a, d, t) => deflate(a, d, t, 0.75, 0.32),
      dyToken: (a, d, t) => {
        horn(a, d, t, 0.45, 0.1);
        [N.C5, E5, N.G5, N.C6, E6, N.G6, N.C7].forEach((f, i) => bell(a, d, t + 0.12 + i * 0.06, f, 0.22 - i * 0.015, 0.7));
        rise(a, d, t + 0.1, 0.9, 0.5);
        chord(a, d, t + 0.6, [N.C4, N.G4, N.C5, E5, N.G5], 1.1, 0.04, { vib: 0.006 });
      },
    },
    loops: { dyRun: run },
    levels: { dyOff: 1.3, dyStretch: 1.2, dyLine: 1.3, dyPhoto: 1.3, dyDead: 1.3, dyWin: 1.4, dyLose: 1.4, dyToken: 1.4, dyRun: 1.0 },
  };
});
