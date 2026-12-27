/* Drift — the coin pusher's sounds (renderer/pusher.js), built from sfx.js's instruments (K), all synthesized on C and G and short:
     cpDrop        your coin let go: a bright metal clink and a little rattle as it drops
     cpStar        a new rail target lights up
     cpMeteor      a rushing drop and a thump on the lower shelf
     cpPay         chips over the lip paid to you: a short spill of chips into the tray and a soft mallet
     cpGold        a gold chip over the lip paid to you: the spill, a bell pair up (G5, C6) and a sparkle
     cpTokenIn     the prize box drops onto the shelf: a quick rise, a heavy thud as it lands, a two-bell chime (C6, G6), for
                   everyone at the machine
     cpTokenLost   the prize box went into a gutter (it's too wide to, so only if the shelf changes): the soft "wah-wahh"
     cpToken       you won the prize box and its scene token: a horn, a bell run up to C7, a held chord swelling
     cpTokenOther  someone else at the machine won it: hands and a short brass chord
   main.js plays them from what changes between two views (its GM_SOUNDS): your seat's `dropped` going up, your seat's `won`
   going up (cpGold when it's gone up by the gold pay or more in one go), the view's token.placed, token.lost and token.won
   going up (cpToken when the view's `tokens` went up too, else cpTokenOther). */
(window.driftSfxMore = window.driftSfxMore || []).push((K) => {
  const { N, E5, voice, noise, mallet, bell, chord, chips, chipAt, applause, deflate, rise, horn } = K;
  return {
    sounds: {
      cpStar: (a, d, t) => {
        chipAt(a, d, t, 0.8, 3200);
        bell(a, d, t + 0.03, N.C6, 0.23, 0.55);
        bell(a, d, t + 0.11, N.G6, 0.17, 0.44);
      },
      cpMeteor: (a, d, t) => {
        noise(a, d, t, { f: 1600, q: 0.7, dur: 0.49, level: 0.18, atk: 0.39 });
        voice(a, d, t + 0.48, { f: 145, f2: 42, glide: 0.14, dur: 0.28, level: 0.4, atk: 0.002 });
        chips(a, d, t + 0.5, 8, 0.8);
      },
      cpDrop: (a, d, t) => {
        voice(a, d, t, { f: N.C6, dur: 0.18, level: 0.16, atk: 0.001, partials: [[2.76, 0.4, 0.3], [5.4, 0.15, 0.12]] });       // the clink
        for (let i = 0; i < 3; i++) chipAt(a, d, t + 0.32 + i * 0.05, 0.7 - i * 0.15, 3200 + i * 300);       // landing, a rattle
      },
      cpPay: (a, d, t) => { chips(a, d, t, 5, 0.8); mallet(a, d, t + 0.08, N.G5, 0.18, 0.35, 5000); },
      cpGold: (a, d, t) => {
        chips(a, d, t, 7, 0.9);
        bell(a, d, t + 0.1, N.G5, 0.22, 0.6); bell(a, d, t + 0.18, N.C6, 0.22, 0.8);
        noise(a, d, t + 0.14, { f: 9000, q: 0.8, dur: 0.3, level: 0.05, atk: 0.04 });       // (a sparkle over it)
      },
      cpTokenIn: (a, d, t) => {
        rise(a, d, t, 0.5, 0.3);
        voice(a, d, t + 0.78, { f: 95, f2: 50, glide: 0.12, dur: 0.22, level: 0.4, atk: 0.002 });       // (lands: renderer/pusher.js draws it falling 0.8 s)
        noise(a, d, t + 0.78, { f: 380, q: 0.7, dur: 0.16, level: 0.3 });
        chips(a, d, t + 0.82, 4, 0.5);       // (the chips it lands among, jostled)
        bell(a, d, t + 0.9, N.C6, 0.2, 0.7); bell(a, d, t + 0.98, N.G6, 0.18, 0.9);
      },
      cpTokenLost: (a, d, t) => { noise(a, d, t, { f: 500, q: 0.7, dur: 0.18, level: 0.25 }); deflate(a, d, t + 0.1, 0.7, 0.35); },
      cpToken: (a, d, t) => {
        horn(a, d, t, 0.45, 0.1);
        [N.C5, E5, N.G5, N.C6, E5 * 2, N.G6, N.C7].forEach((f, i) => bell(a, d, t + 0.12 + i * 0.06, f, 0.22 - i * 0.015, 0.7));
        chips(a, d, t + 0.2, 8, 0.7);
        chord(a, d, t + 0.6, [N.C4, N.G4, N.C5, E5, N.G5], 1.1, 0.04, { vib: 0.006 });
      },
      cpTokenOther: (a, d, t) => { applause(a, d, t, 1.2, 0.35); chord(a, d, t + 0.05, [N.C4, N.G4, N.C5], 0.6, 0.03); },
    },
    levels: { cpStar: 1.3, cpMeteor: 1.3, cpDrop: 1.3, cpPay: 1.3, cpGold: 1.4, cpTokenIn: 1.3, cpTokenLost: 1.6, cpToken: 1.4, cpTokenOther: 1.3 },
  };
});
