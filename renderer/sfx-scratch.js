/* Drift — Scratch cards' sounds (renderer/scratch.js), added to sfx.js's set (loaded before it in audio.html). Built from its
   instruments, on C and G like the rest, all short. main.js plays them from what changes between two views of the table:
   scBuy    your card bought (a new card number, nothing revealed yet)
   scReveal one of your panels revealed (fewer left, the card not settled yet)
   scPair   a reveal that makes two alike on your card, with panels still to go (the tease)
   scWin    your card settles with a prize under 2,500 (a bell, a note, a wave, a star)
   scBig    your card settles with 2,500 or more (moon, cat, seven)
   scToken  your card settles on three tokens (the tokens count goes up): instead of scWin/scBig
   scLose   your card settles with nothing
   scOther  someone else's win comes into the feed (a new first row that isn't yours) */
(window.driftSfxMore = window.driftSfxMore || []).push((K) => {
  const { N, E5, voice, noise, mallet, bell, chord, chips, celebrate, deflate } = K;
  return {
    sounds: {
      // a ticket torn off the roll and slapped down, the chips paid for it
      scBuy: (a, d, t) => { noise(a, d, t, { f: 2600, q: 0.7, dur: 0.09, level: 0.45, atk: 0.02 }); noise(a, d, t + 0.08, { f: 700, q: 1.2, dur: 0.05, level: 0.6 });
        chips(a, d, t + 0.12, 3, 0.6); mallet(a, d, t + 0.2, N.C5, 0.28, 0.3, 4500); mallet(a, d, t + 0.27, N.G5, 0.24, 0.3, 4500); },
      // the last of a panel's foil scraped off, and what's under it: a little wooden knock
      scReveal: (a, d, t) => { noise(a, d, t, { f: 3400, q: 1.6, dur: 0.11, level: 0.3, atk: 0.03 }); mallet(a, d, t + 0.07, N.G5, 0.3, 0.22, 5000); },
      // two alike: a glass note asking a question (up a fifth, left hanging)
      scPair: (a, d, t) => { noise(a, d, t, { f: 3400, q: 1.6, dur: 0.1, level: 0.25, atk: 0.03 }); bell(a, d, t + 0.06, N.C6, 0.16, 0.5); bell(a, d, t + 0.16, N.G6, 0.14, 0.7); },
      // a win: bells climbing and chips paid out
      scWin: (a, d, t) => { [N.C6, E5 * 2, N.G6, N.C7].forEach((f, i) => bell(a, d, t + i * 0.07, f, 0.2, 0.5)); chips(a, d, t + 0.3, 5, 0.6); },
      // a big one: the tables' celebration, shorter
      scBig: (a, d, t) => { [N.C6, E5 * 2, N.G6, N.C7].forEach((f, i) => bell(a, d, t + i * 0.07, f, 0.22, 0.55)); celebrate(a, d, t + 0.15, 1.0, 0.45); },
      // three tokens: a brass chord swelling up into a shower of bells, all over in about a second and a half
      scToken: (a, d, t) => {
        chord(a, d, t, [N.G4 / 2, N.D4, N.G4], 0.18, 0.05);
        chord(a, d, t + 0.2, [N.C4, N.G4, N.C5, E5, N.G5], 1.0, 0.05, { vib: 0.006 });
        [N.C6, E5 * 2, N.G6, N.C7, E5 * 4, N.G6 * 2].forEach((f, i) => bell(a, d, t + 0.25 + i * 0.06, f, 0.2 - i * 0.015, 0.8));
        noise(a, d, t + 0.25, { f: 8000, q: 0.6, dur: 1.0, level: 0.1, atk: 0.15 });
        chips(a, d, t + 0.6, 8, 0.6);
      },
      // nothing: a soft shrug, quieter than the tables' loss (it's only one card)
      scLose: (a, d, t) => deflate(a, d, t, 0.55, 0.28),
      // someone else's win: a light clink from across the table
      scOther: (a, d, t) => { bell(a, d, t, N.G6, 0.07, 0.5); bell(a, d, t + 0.06, N.C7, 0.06, 0.5); voice(a, d, t, { f: N.C6, dur: 0.12, level: 0.03, atk: 0.002 }); },
    },
    // set against the tables' (peaks at volume 1, measured with an OfflineAudioContext): a card bought and a panel like a
    // chip (~.2), the tease a little over, a win ~.38, a big one and a token ~.45 (like rlWin), nothing ~.25, others' news ~.15
    levels: { scBuy: 1.35 /* .22 */, scReveal: 1.4 /* .21 */, scPair: 2.2 /* .22 */, scWin: 2.2 /* .38 */, scBig: 2.2 /* .45 */, scToken: 2.05 /* .45 */, scLose: 2.9 /* .25 */, scOther: 2.6 /* .15 */ },
  };
});
