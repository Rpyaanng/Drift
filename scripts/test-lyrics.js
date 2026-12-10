// The Media screen's lyrics (main.js findLyrics, renderer/app.js mbLyrics), in one real copy of Drift, with a stand-in for LRCLIB
// (DRIFT_LRCLIB) so it doesn't hang on the real one, on three monitors side by side (DRIFT_FAKE_DISPLAYS). In Mix, on the middle
// one: a song with lyrics timed word by word gets an arrow at the left to them; there, the line being sung is lit and held 40% of
// the way down, its words fill in as they're sung, and a click on a line plays the song from there. Of two versions, the one as
// long as the song is picked. A song with none has no arrow, and from the lyrics it stays there and says so. Then Span: Media
// goes up on all three, the lyrics for good on the left one. The songs are made with ffmpeg (on PATH, or DRIFT_FFMPEG).
//   timeout 150 node scripts/test-lyrics.js            (KEEP=1 keeps the folder)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const electron = require('electron');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };

// LRCLIB's "lyricsfile": lines, each with its words (a line without them is timed as a whole). Times in ms.
const yaml = (lines) => ['version: "1.0"', 'metadata:', '  title: Lyric Test', 'lines:', ...lines.flatMap(([t, e, text, words]) => [
  `- text: "${text}"`, `  start_ms: ${t}`, `  end_ms: ${e}`, ...(words ? ['  words:', ...words.flatMap(([wt, w]) => [`  - text: '${w}'`, `    start_ms: ${wt}`])] : []),
])].join('\n');
const RIGHT = [
  [4500, 5800, 'First line here', [[4500, 'First '], [5000, 'line '], [5400, 'here']]],
  [6000, 7800, 'Second line now', [[6000, 'Second '], [6600, 'line '], [7200, 'now']]],
  [8000, 10800, 'Third line sings', [[8000, 'Third '], [8900, 'line '], [9800, 'sings']]],
  [11000, 13800, 'Fourth and last', null],
  [14000, 16800, 'Fifth goes on', [[14000, 'Fifth '], [15000, 'goes '], [16000, 'on']]],
  [17000, 20000, 'Sixth and done', [[17000, 'Sixth '], [18000, 'and '], [19000, 'done']]],
];
const WRONG = RIGHT.map(([t, e, , w]) => [t, e, 'Wrong version line', w && w.map(([wt]) => [wt, 'Wrong '])]);
const rec = (id, duration, lines) => ({ id, trackName: 'Lyric Test', artistName: 'The Testers', albumName: 'Tests', duration, instrumental: false, hasWordSync: true,
  plainLyrics: lines.map((l) => l[2]).join('\n'), syncedLyrics: '', lyricsfile: yaml(lines) });

(async () => {
  const FF = process.env.DRIFT_FFMPEG || 'ffmpeg';
  if (spawnSync(FF, ['-version']).status !== 0) { console.log('skipped: no ffmpeg to make the test songs with'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-lyrics-')), lib = path.join(dir, 'music');
  fs.mkdirSync(lib, { recursive: true });
  const ff = (...a) => { const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { cwd: lib }); if (r.status !== 0) throw new Error(`ffmpeg ${a.join(' ')}: ${r.stderr}`); };
  ff('-f', 'lavfi', '-i', 'sine=f=220:d=30', '-c:a', 'libmp3lame', '-metadata', 'title=Lyric Test', '-metadata', 'artist=The Testers', 'timed.mp3');
  ff('-f', 'lavfi', '-i', 'sine=f=330:d=30', '-c:a', 'libmp3lame', '-metadata', 'title=Nothing Here', '-metadata', 'artist=The Testers', 'none.mp3');

  const asked = [];
  const server = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    asked.push(u.pathname + u.search);
    const hit = u.pathname === '/api/search' && u.searchParams.get('track_name') === 'Lyric Test' && u.searchParams.get('artist_name') === 'The Testers';
    r.writeHead(200, { 'Content-Type': 'application/json' });
    r.end(JSON.stringify(hit ? [rec(1, 90, WRONG), rec(2, 30, RIGHT)] : []));
  });
  await new Promise((res) => server.listen(0, '127.0.0.1', res));

  const shots = path.join(dir, 'shots');
  const env = { ...process.env, DRIFT_USERDATA: path.join(dir, 'host'), DRIFT_SHOTS: shots, DRIFT_ONLY: 'aurora', DRIFT_SHOTWAIT: '300', DRIFT_HIDDEN: '1', DRIFT_MUTE: '1',
    DRIFT_FAKE_DISPLAYS: '3', DRIFT_TESTLYRICS: lib, DRIFT_LRCLIB: `http://127.0.0.1:${server.address().port}/api/` };
  delete env.ELECTRON_RUN_AS_NODE;
  const code = await new Promise((resolve) => {
    const p = spawn(electron, [ROOT], { env, stdio: 'ignore' });
    const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } resolve('timed out'); }, 120000);
    p.on('exit', (c) => { clearTimeout(t); resolve(c); });
  });
  server.close();
  let R = {};
  try { R = JSON.parse(fs.readFileSync(path.join(shots, 'lyrics.json'), 'utf8')); } catch { ok(false, `Drift wrote what it saw (exit ${code})`); }
  if (R.error) ok(false, 'no error in the app: ' + R.error);
  console.log('asked the stand-in: ' + asked.join(', '));
  ok(R.tagged && R.playing, 'the tagged song plays');
  ok(R.arrow && R.scene, 'its lyrics come, with an arrow at the left to them that pans the camera there, and one at the right back');
  const s = R.start || {};
  ok(s.lines === 7 && !s.plain && /Each word/.test(s.note), `all six lines are there, after a mark for the intro, timed word by word (${JSON.stringify(s)})`);
  ok(s.now === 0 && s.nowText === '• • •', `before the first line, the intro mark is lit (${s.now}: ${s.nowText})`);
  ok(s.seek, 'the lines can be clicked to play from (Drift\'s own song)');
  ok(R.seeked, 'clicking the third line plays the song from it (8 s)');
  const a = R.third || {};
  ok(a.now === 3 && a.nowText === 'Third line sings' && a.past === 3, `...and it's the line lit, those before it gone by (at ${(+R.thirdAt).toFixed(2)} s: ${JSON.stringify(a)})`);
  ok(Math.abs(a.mid - 0.4) < 0.03, `...held 40% of the way down the lyrics (${a.mid})`);
  const f = parseFloat(a.fill);
  ok(/^(Third|line) $/.test(a.word) && f > 0 && f <= 100 && a.sung === (a.word === 'Third ' ? 0 : 1), `...a word filling in as it's sung, those before it sung (${a.word}: ${a.fill}, ${a.sung} sung; a hidden window draws only ${R.framesIn2s} frames in 2 s)`);
  const b = R.thirdLater || {};
  ok(b.now === 3 && b.sung >= 1 && /line|sings/.test(b.word), `a moment later, the next word is being sung and the first has been (${JSON.stringify(b)})`);
  const c = R.fourth || {};
  ok(c.now === 4 && c.nowText === 'Fourth and last' && c.sung === 0 && !c.word, `at 11 s the fourth line is lit, as a whole (it isn't timed word by word) (at ${(+R.fourthAt).toFixed(2)} s: ${JSON.stringify(c)})`);
  ok(!/Wrong/.test(JSON.stringify([s, a, b, c])), 'of two versions, the one as long as the song is the one shown');
  ok(R.back, 'the arrow at the right goes back to the song');
  ok(R.none && (R.noneLook || {}).lyr && (R.noneLook || {}).lines === 0, `a song with none, put on while reading: the lyrics stay up and say there are none (${JSON.stringify(R.noneLook)})`);
  const n = R.noneBack || {};
  ok(!n.lyr && n.left === '', `...and back at the song, there's no arrow to them (${JSON.stringify(n)})`);
  const [sl, sm, sr] = R.span || [];
  ok(R.spanAllUp, 'into Span, Media\'s screen goes up on all three monitors');
  ok(R.spanLeftLyrics && sl && sl.lines === 7 && !sl.left && !sl.right && !sl.down && R.spanLeftStays, `...the monitor left of the middle one holds the lyrics, with no arrows away from them (${JSON.stringify(sl)})`);
  ok(sm && sm.scene === 'song' && !sm.left, `...the middle one has the song, and no arrow to the lyrics (they're on their own monitor) (${JSON.stringify(sm)})`);
  ok(sr && !sr.left && !sr.right && !sr.down, `...the one to its right keeps to the singer's scene (with no page on them, the song), no arrows (${JSON.stringify(sr)})`);
  const [ml, mm] = R.mix || [];
  ok(R.mixArrow && mm && mm.left === 'Lyrics' && ml && ml.right === 'The song', `back in Mix, each monitor pans on its own again (${JSON.stringify([ml && [ml.scene, ml.right], mm && [mm.scene, mm.left]])})`);
  if (!process.env.KEEP) fs.rmSync(dir, { recursive: true, force: true }); else console.log('kept: ' + dir);
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
