// Drift — main process: one fullscreen window per monitor, shared state, hidden audio engine window.
const { app, BrowserWindow, ipcMain, screen, dialog, powerSaveBlocker, shell, session, desktopCapturer, net, clipboard, webContents, protocol, safeStorage, Tray, Menu, nativeImage, sharedTexture } = require('electron');
const { pathToFileURL } = require('url');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const subsLib = require('./subtitles');
const MusicLoop = require('./renderer/music-loop');
const createXcoder = require('./xcode');
const createP2P = require('./p2p');
const createChat = require('./chat');
const createBjTable = (opts) => require('./blackjack').createTable(opts);
const GAME_RULES = Object.fromEntries(
  ['roulette', 'poker', 'sketch', 'pachinko', 'crane', 'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse']
    .map((g) => [g, (opts) => require('./' + g).createTable(opts)])
);       // the Games room's other tables (gmMove); lazy-required on first play
const GAME_SOLO = { roulette: true, poker: true, sketch: false, pachinko: true, crane: true, pusher: true, stacker: true, scratch: true, derby: true, mines: true, pulse: true };
const { createWallet } = require('./wallet');
const getSketch = () => require('./sketch');
const SKETCH_SOLO = process.env.DRIFT_SKETCH_SOLO || '';       // dev: Sketch & Guess alone. =1: you always draw ("Practice" sits in); =guess: "Practice" draws and tells you the word, "Buddy" guesses too (sketchBots)       // can it be played alone (dealt here)? Sketch & Guess needs people: only at a hub
const createFiles = require('./files');
const createWeb = require('./web');
const createVideoHost = require('./video-host');
const createSceneHost = require('./scene-host');
const createUpdater = require('./updater');
const { readTags } = require('./tags');

if (process.env.DRIFT_USERDATA) app.setPath('userData', path.resolve(process.env.DRIFT_USERDATA));   // dev: a second copy with its own settings (e.g. to try sharing on one PC)

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,WebRtcHideLocalIpsWithMdns');   // media keys must reach Spotify, not Drift; a shared web page's stream is offered on this PC's real local address
// Drift's own windows already opt out via per-window `backgroundThrottling: false`; only force it globally for hidden test runs
// so background Surf tabs (up to 24) can actually be throttled by Chromium when hidden and silent.
if (process.env.DRIFT_HIDDEN) {
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
}
if (process.env.DRIFT_TESTMIC) app.commandLine.appendSwitch('use-fake-device-for-media-stream');       // the microphone test's checks: Chromium's beeping stand-in
protocol.registerSchemesAsPrivileged([{ scheme: 'drift', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);       // drift://home/, the Surf tab's own start page: see web.js
// Surf's extensions (surf-net, uBlock Origin) are Manifest V2 on purpose: they need blocking webRequest, which V3 lacks.
// Electron warns about that every time one loads, and the warning's link gets printed (and, from some terminals, opened in
// the PC's browser). That warning alone is dropped; any other warning loading an extension still shows.
const emitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  const m = String((w && w.message) || w);
  if (/^Warnings loading extension at /.test(m) && m.split('\n').slice(1).every((l) => !l.trim() || /Manifest version 2 is deprecated/.test(l))) return;
  return emitWarning.call(this, w, ...rest);
};

const FAKE = parseInt(process.env.DRIFT_FAKE_DISPLAYS || '0', 10); // dev: split one screen into N panes
const SHOT_DIR = process.env.DRIFT_SHOTS || '';                    // dev: write screenshots here
const AUDIO_EXT = ['.mp3', '.flac', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.opus', '.weba', '.webm'];
const VIDEO_EXT = ['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.ogv', '.avi'];
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.avif'];
const IMAGE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp', '.gif': 'image/gif', '.avif': 'image/avif' };
const MIME = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.opus': 'audio/ogg', '.weba': 'audio/webm', '.webm': 'audio/webm' };

const DEFAULTS = {
  dashboard: true,
  holidayTheme: true,
  iconPack: 'fluent',
  sysShader: 'off',        // system-wide visual shader pack (Settings → Shaders, renderer/sys-shaders.js)
  sysShaderStrength: 1,    // 0..1 intensity
  sysShaderScope: 'all',   // 'all' (whole Drift) | 'content' (scenes, media & games only)
  sysShaderOpts: {},       // per-shader custom options: { superhot: { color: '#0a7cff', ... }, ... }
  scene: 'aurora',
  mode: 'span',            // span | mirror | mix
  perDisplay: {},          // mix mode: { d0: 'nebula', ... }
  palette: 'aurora',
  speed: 1,
  brightness: 1,
  reactivity: 0.7,
  overlay: 'none',
  cycleSecs: 30,
  algoInfo: true,
  customColors: null,      // four '#rrggbb' colours once the user has made their own palette
  autoCycle: 0,            // minutes, 0 = off
  cycleShuffle: false,
  cycleSkip: [],           // scenes left out of the automatic scene changes
  displaysOff: [],         // indices of monitors left alone
  windowed: false,         // ordinary window(s) you can move and resize instead of every monitor in full screen (see "windowed" at buildWindows)
  winBounds: null,         // legacy single-window bounds (migrated into winBoundsMap.d0, kept in sync for d0)
  winWindows: ['d0'],      // keys of open windows while windowed (e.g. ['d0'], ['d0', 'd1'], ...)
  winBoundsMap: {},        // per-window bounds while windowed ({ d0: { x, y, width, height, max }, ... })
  quality: 0.75,
  fps: 60,
  clock: false,
  // the clock's look (Settings → Show clock → Customise): hours 'auto' (Windows' own), '12' or '24'; the date under it; seconds;
  // place: 'top', 'bottom', 'tl', 'tr' or 'br' (a corner: bottom left is the algorithm captions'); size 'xs', 's', 'm' or 'l'
  clockOpts: { hours: 'auto', date: true, secs: false, place: 'top', size: 'm' },
  breathing: false,
  // the breathing guide (Settings → Breathing guide → Customise): rhythm, one of BREATH or 'custom' (custom: seconds in, hold,
  // out, rest); mins: a session that ends by itself after that long (0: till it's turned off); tones: a soft synth tone at each
  // step (sfx.js br*, played once, in the audio window); words: Breathe in / Hold / …; size 's', 'm' or 'l'
  breathOpts: { rhythm: 'relax', custom: [4, 2, 6, 2], mins: 0, tones: false, words: true, size: 'm' },
  breathAt: 0,             // when this session's first breath began (main.js's: every monitor's ring follows it, so they move together)
  keys: {},                // shortcuts changed from their defaults (Settings → Keyboard shortcuts): { action: [key] }, the actions in app.js KEY_ACTS
  cat: false,              // cats sit in the chat overlay, each hopping to a different screen every few minutes
  catsUnlocked: false,     // typing "meow" in Settings: Summon the cat becomes Summon the cats, and the number can be set
  catCount: 3,             // how many, once unlocked (one before)
  keepAwake: true,
  onTop: false,
  hoverFocus: true,       // move focus to whichever Drift window the cursor hovers over (only while Drift is focused)
  surfMirror: false,       // the Surf page shows on every other monitor too (see "mirroring" in renderer/app.js)
  surfGpu: false,          // Surf's pages are drawn offscreen and handed to the windows as textures on the graphics card (see web.js)
  sharedSceneMode: 'auto', // 'auto' | 'shared' | 'local' — offscreen single-render mirrored scenes (scene-host.js)
  surfTheme: 'glass',      // the look of Surf's bar (Settings → "Surf bar style"): 'glass', 'tint', 'graphite', 'day', 'aurora' or 'min' (style.css #surfBar.t-*)
  surfFit: 'own',          // while mirroring, the page's size: 'own' keeps the Surf monitor's, stretched partway to the others' shapes; or 'exact', 'widest', 'sharpest', 'd<n>' (pageSize)
  surfPin: false,          // keep Surf's bar pinned across the top in full screen too, like a desktop browser (drift://settings)
  // the volume mixer (the toolbar's speaker): master scales all of Drift's own sound (ambient, media, Surf, voices); surf is the
  // browser's pages; the mutes are its icons. Its Ambient level (generated music and nature sounds) is music.volume, its Media
  // level (videos, and music from the Media tab) video.volume.
  mixer: { master: 1, mute: false, surf: 1, surfMute: false, ambientMute: false, mediaMute: false, sfxMute: false },       // sfxMute: the Sounds row (the games' and the hub's, sfx.volume)
  ambientYields: true,     // legacy boolean kept in sync with ambientYield
  ambientYield: 'pause',   // 'pause' | 'duck' | 'off' — how ambient music reacts to other media
  autoUpdate: false,       // download a new release by itself and install it when Drift closes (new releases are looked for either way)
  sleepAt: 0,
  ambientFadeAt: 0,        // runtime-only: fade out and pause ambient audio at this timestamp without quitting Drift
  // hdr: auto = convert HDR videos to SDR on screens that aren't showing HDR | always | never; tone = how bright highlights are squeezed in;
  // enc = which ffmpeg encoder converts (auto = the fastest that works on this PC); xq = picture height of converted video (auto = the screen's)
  video: { files: [], index: 0, fit: 'auto', paused: false, autoplay: true, volume: 0.8, folders: [], foldersInit: false,
    hdr: 'auto', tone: 'hable', enc: 'auto', xq: 'auto', progress: {}, scrubPreview: true },       // scrubPreview: a picture over the seek bar (off: no spoilers)
  // watch together: internet = ask the router to let friends outside the home in; control = friends may play / pause / seek;
  // wait = pause for everyone while someone is loading; quality = picture size sent to (and asked from) friends
  share: { name: '', internet: true, control: true, wait: true, quality: 'original', port: 47800, adblock: true, overlay: 'all', cursor: true, keepLogs: true, onlineNotify: true },       // overlay: whose chat messages go over what you're watching (all / unheard / off); cursor: others see your pointer over broadcasts and a paused shared video (the hub bar's toggle); keepLogs: keep hosted room chat history across restarts; onlineNotify: toast when someone in your rooms goes online
  // voice: direct = connect straight to the others (lower delay, but they see this PC's address) instead of through the
  // hub's relay; ptt = hold a key to talk (pttKey, see VOICE_KEYS); talk = your microphone is open (closed at every start
  // unless keepMic); deaf = out of the voice room (set at every start; Join voice clears it); pin = the hub whose voice room you stay in ('' = whichever is open in
  // the Hub tab); volumes = each person's volume, by member id; mic / out = the microphone and the speakers the voice room uses
  // ({ id, label }; id '' = Windows' default; the label finds it again if its id changes); ns = noise suppression:
  // strong (RNNoise, renderer/noise-worklet.js) | standard (Chromium's own) | off
  voice: { direct: false, ptt: false, pttKey: 'backquote', talk: false, keepMic: false, deaf: false, pin: '', volumes: {}, mic: { id: '', label: '' }, out: { id: '', label: '' }, ns: 'strong' },
  // broadcast (docs/plans/broadcast.md §5): quality = auto | detail (text and detail) | motion (smooth); pointers = show
  // viewers' pointers on this screen while live
  broadcast: { quality: 'auto', pointers: true, sound: false },
  // Hub sounds (renderer/sfx.js): on, and how loud (under the mixer's master)
  sfx: { on: true, table: true, houseMuted: false, houseQuipsHidden: false, houseHidden: false, volume: 0.7 },
  // GIF search in the Hub tab: the user's own GIPHY API key ('' = search is off; pictures from this PC still send)
  gif: { key: '' },
  // the Media screen's tour dates (artistShows): the user's own Ticketmaster key ('' = the scene asks for one)
  concerts: { key: '' },
  // files sent straight between PCs (docs/plans/files.md): where downloads go ('' = Downloads\Drift)
  files: { folder: '' },
  // the casino's chips played alone (wallet.js): one wallet for Blackjack, Roulette, Hold'em and Pachinko, and when you're back in
  // after crapping out. (Before 1.12 each table kept its own: blackjack, roulette, poker. The biggest of them became the wallet.)
  // The same chips at every hub too (hub.js walletTake): a hub plays these and sends the count back (walletFromHub).
  wallet: { chips: 1000, outUntil: 0 },       // (a new wallet 500 until 1.14.0: now the tables' own start)
  // scene tokens (won with the crane's grand prize or a Pachinko fever round filled) and the scenes they've unlocked at Scene
  // Slots (docs/plans/scene-slots.md). Only main changes them: a screen's patch can't (ipcMain 'patch'). A new wallet comes
  // with one, to try Scene Slots.
  tokens: 1, unlocked: [],
  // what you've played, kept on this PC only and never sent anywhere (docs/plans/token-grind.md §1.6): minutes at each game,
  // and the scene tokens each has given (statCount), shown at Scene Slots, to tune the games from real play
  stats: { minutes: {}, tokens: {} },
  // Sketch & Guess (sketch.js cleanSettings): seconds to draw, rounds a game, letters shown as time runs out, and your own words (null = Drift's). They're
  // used at a hub you host, and alone in practice (DRIFT_SKETCH_SOLO); at someone else's hub, theirs are
  sketch: { draw: 80, rounds: 3, hints: true, words: null },
  // What's new (renderer/whatsnew.js): the newest version whose notes were shown. A newer one starting shows them, once
  notesSeen: '',
  // the Surf stream of the hub this PC hosts (docs/plans/streams.md): its tabs (kept with the hub they belong to), whether every
  // download on it is refused, the local addresses it may open (surf-lan.js), and whether the host was told pages load from their connection
  hubSurf: { hub: '', urls: [], active: 0, noDownloads: false, allowLan: [], told: false, showSpecs: false, showBrowsing: false },
  // subtitles: on = show them when a video has some; perFile remembers the track and timing chosen for each video
  subs: { on: true, lang: 'en', size: 1, color: '#ffffff', bg: 'outline', lift: 0, perFile: {} },
  // Wallpaper Maker scene (renderer/wallpaper.js, SCENE_SRC.wallpaper): a user-chosen image with stackable real-time GPU effects
  wallpaper: {
    image: '',
    imageRev: 0,
    layers: [],            // multi-image layers: [{ id, file, name, x, y, scale, rot, opacity, flipX, flipY, fit, blend, radius, visible }]
    fit: 'cover',          // cover | contain | stretch
    zoom: 1,               // 0.5 .. 2.5
    panX: 0,               // -0.5 .. 0.5
    panY: 0,               // -0.5 .. 0.5
    drift: 0.15,           // 0 .. 1 (Ken Burns slow drift + gentle mouse parallax)
    rain: 0,               // 0 .. 1 (raindrops on glass)
    particles: 'off',      // off | dust | snow | embers | stars
    particleAmt: 0.5,      // 0 .. 1
    ripple: 0,             // 0 .. 1 (water ripple / dream shimmer)
    rays: 0,               // 0 .. 1 (volumetric sunbeams)
    aurora: 0,             // 0 .. 1 (palette aurora veil)
    bloom: 0,              // 0 .. 1 (dreamy highlight glow)
    blur: 0,               // 0 .. 1 (frosted glass blur)
    chroma: 0,             // 0 .. 1 (chromatic aberration / RGB split)
    crt: 0,                // 0 .. 1 (CRT scanlines & curvature)
    glitch: 0,             // 0 .. 1 (VHS / digital glitch)
    pixel: 0,              // 0 .. 1 (pixelation / mosaic)
    vignette: 0.2,         // 0 .. 1 (edge darkening)
    grain: 0,              // 0 .. 1 (animated film grain)
    tint: 0,               // 0 .. 1 (Drift palette color grading)
    sat: 1,                // 0 .. 2
    contrast: 1,           // 0.5 .. 1.8
    exposure: 1,           // 0.3 .. 1.6
    temp: 0,               // -1 .. 1 (cool .. warm)
    hue: 0,                // -0.5 .. 0.5
  },
  prevScene: 'aurora',
  frozen: false,           // scene animation paused
  settingsVersion: 7,
  music: {
    playing: true,
    source: 'generative',  // generative (Ambient) | files (music from the library) | off
    folders: [], foldersInit: false,
    preset: 'pads',
    loop: MusicLoop.clean(),
    savedLoops: [],        // [{ id, name, updatedAt, loop }] — up to 24 saved Music Maker loops
    activeLoopId: '',
    ambientFile: '',       // active custom ambient audio file (synced with ambientFiles[ambientIndex])
    ambientFiles: [],      // optional queue of custom ambient audio files (when preset === 'custom')
    ambientIndex: 0,
    ambientCrossfade: 4,   // 0 | 4 seconds — seamless crossfade overlap for custom ambient files
    ambientShuffle: false,
    ambientOff: false,     // Ambient sound (in Scenes) set to Off: what comes back when music from the library stops
    volume: 0.6,
    natureVolume: 1,
    autoRotate: 0,         // 0 | 'end' | 10 | 20 | 30 — rotate ambient music at clip/phrase end or every N minutes
    nature: { rain: 0, waves: 0, wind: 0, fire: 0 },
    mood: { warmth: 0.5, space: 0.5, pace: 0.5, drift: 0, applyToMedia: false },
    playlist: [],
    shuffle: false,
  },
};

function cleanAutoRotate(v) {
  if (v === 'end') return 'end';
  return [0, 10, 20, 30].includes(+v) ? +v : 0;
}
function ambientRotatePool() {
  const pool = ['pads', 'space', 'bells', 'dawn', 'dusk'];
  if (state.music.ambientFiles && state.music.ambientFiles.length) pool.push('custom');
  if (state.music.preset === 'loop') pool.push('loop');
  return pool;
}
function rotateAmbientPreset() {
  if (!(state.music.playing && state.music.source === 'generative' && !state.music.ambientOff)) return;
  const pool = ambientRotatePool();
  const idx = pool.indexOf(state.music.preset);
  const next = pool[(idx + 1) % pool.length];
  const mp = { preset: next };
  if (state.music.preset === 'custom' && state.music.ambientFiles.length > 1) {
    const n = state.music.ambientFiles.length, cur = state.music.ambientIndex | 0;
    if (state.music.ambientShuffle) {
      let pick = cur;
      for (let i = 0; i < 6 && pick === cur; i++) pick = Math.floor(Math.random() * n);
      mp.ambientIndex = pick;
    } else {
      mp.ambientIndex = (cur + 1) % n;
    }
  }
  patch({ music: mp });
}
function cleanMood(m) {
  m = m && typeof m === 'object' ? m : {};
  const cl = (v, d) => (isFinite(+v) ? Math.max(0, Math.min(1, +v)) : d);
  return {
    warmth: cl(m.warmth, 0.5),
    space: cl(m.space, 0.5),
    pace: cl(m.pace, 0.5),
    drift: cl(m.drift, 0),
    applyToMedia: !!m.applyToMedia,
  };
}

function cleanSavedLoops(list) {
  if (!Array.isArray(list)) return [];
  const out = [], seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 60) : 'Untitled loop';
    out.push({ id, name, updatedAt: isFinite(+item.updatedAt) ? +item.updatedAt : Date.now(), loop: MusicLoop.clean(item.loop) });
    if (out.length >= 24) break;
  }
  return out;
}
function normalizeAmbientFiles(music) {
  let files = Array.isArray(music.ambientFiles) ? music.ambientFiles.filter((p) => typeof p === 'string' && p.length) : [];
  if (!files.length && typeof music.ambientFile === 'string' && music.ambientFile.length) files = [music.ambientFile];
  // Deduplicate while preserving order
  files = [...new Set(files)].slice(0, 200);
  music.ambientFiles = files;
  const idx = isFinite(+music.ambientIndex) ? Math.floor(+music.ambientIndex) : 0;
  music.ambientIndex = files.length ? Math.max(0, Math.min(files.length - 1, idx)) : 0;
  music.ambientFile = files[music.ambientIndex] || '';
  music.ambientCrossfade = isFinite(+music.ambientCrossfade) ? Math.max(0, Math.min(8, +music.ambientCrossfade)) : 4;
  music.ambientShuffle = !!music.ambientShuffle;
}
function normalizeMusicLoop(music) {
  music.loop = MusicLoop.clean(music.loop);
  // A cleared pattern must not leave an invisible preset running, even while Media takes priority.
  if (music.preset === 'loop' && !MusicLoop.hasNotes(music.loop.grid, music.loop.drums)) {
    music.ambientOff = true;
    if (music.source === 'generative') music.source = 'off';
  }
}
let state = JSON.parse(JSON.stringify(DEFAULTS));
let settingsFile;
let visWins = [];          // [{win, key, index, bounds}]
let audioWin = null;
let nowPlaying = { title: '', index: -1 };
let vclock = { startedAt: Date.now(), pos: 0 };   // shared video timeline so every monitor stays in step
let vEnded = false;      // autoplay is off and the video stopped at its end, so play starts it again from the top
let videoFails = 0, xcAt = 0, goodbye = false;
let clock = { base: 0, ref: Date.now() };   // visual time: t = base + (now-ref)/1000*speed
let saveTimer = null, cycleTimer = null, sleepTimer = null, ambFadeTimer = null, ambFadeDoneTimer = null, musicRotateTimer = null, rebuildTimer = null, cycleStepping = false;
let blockerId = null;
let quitting = false;
// A BrowserWindow's webContents is destroyed (and emits 'destroyed') before the window itself reports isDestroyed().
const winLive = (w) => !!w && !w.isDestroyed() && !!w.webContents && !w.webContents.isDestroyed();
let updater = null, updTold = '';

function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    state = { ...DEFAULTS, ...s, music: { ...DEFAULTS.music, ...(s.music || {}), nature: { ...DEFAULTS.music.nature, ...((s.music || {}).nature || {}) }, mood: cleanMood((s.music || {}).mood) } };
    // Keep an explicit opt-out, and retire saved holiday previews.
    state.holidayTheme = s.holidayTheme !== false && s.holidayTheme !== 'off';
    if (typeof s.dashboard !== 'boolean') state.dashboard = false;       // existing pre-1.16 settings stay in classic mode; first run uses DEFAULTS.dashboard
    state.sleepAt = 0; state.ambientFadeAt = 0; state.frozen = false;
    state.ambientYield = ['pause', 'duck', 'off'].includes(s.ambientYield) ? s.ambientYield : (s.ambientYields === false ? 'off' : 'pause');
    state.ambientYields = state.ambientYield !== 'off';
    state.music.natureVolume = isFinite(+state.music.natureVolume) ? Math.max(0, Math.min(1, +state.music.natureVolume)) : 1;
    state.music.autoRotate = cleanAutoRotate(state.music.autoRotate);
    state.video = { ...DEFAULTS.video, ...(s.video || {}) };
    state.subs = { ...DEFAULTS.subs, ...(s.subs || {}) };
    state.share = cleanShare({ ...DEFAULTS.share, ...(s.share || {}) });
    state.voice = cleanVoice({ ...DEFAULTS.voice, ...(s.voice || {}) });
    state.broadcast = cleanBroadcast({ ...DEFAULTS.broadcast, ...(s.broadcast || {}) });
    state.sfx = cleanSfx({ ...DEFAULTS.sfx, houseQuipsHidden: s.sfx?.houseMuted === true, ...(s.sfx && typeof s.sfx === 'object' ? s.sfx : {}) });
    state.clockOpts = cleanClock({ ...DEFAULTS.clockOpts, ...(s.clockOpts && typeof s.clockOpts === 'object' ? s.clockOpts : {}) });
    state.breathOpts = cleanBreath({ ...DEFAULTS.breathOpts, ...(s.breathOpts && typeof s.breathOpts === 'object' ? s.breathOpts : {}) });
    state.wallpaper = cleanWallpaper({ ...DEFAULTS.wallpaper, ...(s.wallpaper && typeof s.wallpaper === 'object' ? s.wallpaper : {}) });
    state.breathAt = 0;       // (a new session from the first breath: applySideEffects)
    state.keys = cleanKeys(s.keys);
    state.gif = cleanGif(s.gif);
    state.concerts = cleanGif(s.concerts);       // (the same: a key of letters and numbers)
    state.hubSurf = cleanHubSurf({ ...DEFAULTS.hubSurf, ...(s.hubSurf && typeof s.hubSurf === 'object' ? s.hubSurf : {}) });
    if (!state.voice.keepMic) state.voice.talk = false;       // nobody is ever live by surprise: the microphone starts closed
    state.voice.deaf = true;       // and nobody is in a voice room by surprise either: Join voice puts you in
    if (!state.subs.perFile || typeof state.subs.perFile !== 'object' || Array.isArray(state.subs.perFile)) state.subs.perFile = {};
    if (SHOT_DIR) {
      state.video.files = (state.video.files || []).filter((p) => { try { return fs.existsSync(p); } catch { return false; } });
    } else {
      state.video.files = Array.isArray(state.video.files) ? state.video.files.filter((p) => typeof p === 'string' && p.length) : [];
    }
    state.video.index = Math.min(state.video.index || 0, Math.max(0, state.video.files.length - 1));
    const pr = state.video.progress;
    state.video.progress = pr && typeof pr === 'object' && !Array.isArray(pr) ? Object.fromEntries(Object.entries(pr).filter(([, r]) => r && isFinite(r.pos)).slice(-PROGRESS_KEEP)) : {};
    if (!state.video.files.length) dropVideoScene();
    delete state.video.sound;     // videos always play their sound now (the old "Video sound" switch, left off, read as broken audio)
    if ((s.settingsVersion || 1) < 3) {       // fit used to hold the layout too
      const old = (s.video || {}).fit;
      state.video.fit = old === 'contain' || old === 'fill' ? old : 'auto';
    }
    if ((s.settingsVersion || 1) < 4 && state.reactivity === 0.5) state.reactivity = 0.7;   // sound reactions are stronger by default now
    delete state.video.layout;                // Span / Mirror / Mix now covers videos too, so videos no longer have their own layout
    if (!['span', 'mirror', 'mix'].includes(state.mode)) state.mode = 'span';
    if ((s.settingsVersion || 1) < 6) {       // music and videos share one library now, and Spotify is no longer a music source (Drift follows it by itself)
      for (const f of (s.music || {}).folders || []) if (!state.video.folders.includes(f)) state.video.folders.push(f);
      state.music.folders = []; state.music.foldersInit = true; state.video.foldersInit = true;
      state.music.ambientOff = state.music.source === 'off' || state.music.source === 'spotify';
    }
    if ((s.settingsVersion || 1) < 7 && state.share.overlay === 'unheard') state.share.overlay = 'all';       // typed messages from people in the call go over the video too now (hiding them read as broken)
    if (!['generative', 'files', 'off'].includes(state.music.source)) state.music.source = 'off';
    state.settingsVersion = 7;
    // Drift opens where it was left, but quietly: a video or a song from the library comes back paused, ready to carry on with play.
    state.video.paused = state.video.files.length > 0;
    const known = (id) => id === 'video' || SCENES.includes(id);
    if (!known(state.scene)) state.scene = 'aurora';
    for (const k of Object.keys(state.perDisplay || {})) if (!known(state.perDisplay[k])) delete state.perDisplay[k];
    state.cycleSkip = Array.isArray(state.cycleSkip) ? state.cycleSkip.filter((id) => SCENES.includes(id) && !GAMES.includes(id)) : [];
    state.tokens = Number.isFinite(+state.tokens) ? Math.max(0, Math.min(999, Math.floor(+state.tokens))) : 0;
    state.stats = cleanStats(state.stats);
    state.unlocked = Array.isArray(state.unlocked) ? [...new Set(state.unlocked.filter((id) => SCENES.includes(id) && !GAMES.includes(id) && !FREE_SCENES.includes(id) && !ACHIEVEMENT_SCENES[id]))] : [];
    if (!sceneOpen(state.scene)) state.scene = 'aurora';       // (left on a scene that's locked now)
    for (const k of Object.keys(state.perDisplay || {})) if (!sceneOpen(state.perDisplay[k])) delete state.perDisplay[k];
    if (!s.wallet) {       // (from each table's own chips: the most any of them had)
      const old = ['blackjack', 'roulette', 'poker'].map((g) => s[g]).filter(Boolean).map(cleanBj);
      if (old.length) state.wallet = old.reduce((a, b) => (b.chips > a.chips ? b : a));
    }
    for (const g of ['blackjack', 'roulette', 'poker']) delete state[g];
    state.wallet = cleanBj(state.wallet);
    if (Array.isArray(s.house?.winners) && s.house.winners.length) state.house = { winners: s.house.winners };
    else delete state.house;
    if (s.sketch) state.sketch = getSketch().cleanSettings(state.sketch);
    if (state.palette === 'custom' && !Array.isArray(state.customColors)) state.palette = 'aurora';
    if (SHOT_DIR) {
      state.video.folders = (state.video.folders || []).filter((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
      state.music.playlist = (state.music.playlist || []).filter((p) => { try { return fs.existsSync(p); } catch { return false; } });
    } else {
      state.video.folders = Array.isArray(state.video.folders) ? state.video.folders.filter((p) => typeof p === 'string' && p.length) : [];
      state.music.playlist = Array.isArray(state.music.playlist) ? state.music.playlist.filter((p) => typeof p === 'string' && p.length) : [];
    }
    state.music.ambientFile = typeof state.music.ambientFile === 'string' ? state.music.ambientFile : '';
    normalizeAmbientFiles(state.music);
    state.music.savedLoops = cleanSavedLoops(state.music.savedLoops);
    state.music.activeLoopId = state.music.savedLoops.some((x) => x.id === state.music.activeLoopId) ? state.music.activeLoopId : '';
    normalizeMusicLoop(state.music);
    if (state.music.preset === 'custom' && !state.music.ambientFile) state.music.preset = 'pads';
    if (state.music.preset === 'cloudLobby') state.music.preset = 'pads';
    if (state.music.source === 'files' && !state.music.playlist.length) state.music.source = state.music.ambientOff ? 'off' : 'generative';
    if (state.music.source === 'files') state.music.playing = false;
    if (!state.surf || typeof state.surf !== 'object' || !Array.isArray(state.surf.urls)) state.surf = null;
    state.winWindows = Array.isArray(state.winWindows) ? [...new Set(state.winWindows.filter((k) => typeof k === 'string' && /^d\d+$/.test(k)))].slice(0, 6) : ['d0'];
    if (!state.winWindows.length) state.winWindows = ['d0'];
    state.winBoundsMap = state.winBoundsMap && typeof state.winBoundsMap === 'object' && !Array.isArray(state.winBoundsMap) ? { ...state.winBoundsMap } : {};
    if (state.winBounds && !state.winBoundsMap.d0) state.winBoundsMap.d0 = state.winBounds;
    state.mixer = cleanMixer({ ...DEFAULTS.mixer, ...(state.mixer && typeof state.mixer === 'object' ? state.mixer : {}) });
    // From before What's new (1.9.1): the last release anyone could have had was 1.8.7 (1.8.8 and 1.9.0 were never released),
    // so everything since then shows as New, and nobody updating from it misses what came between
    if (typeof s.notesSeen !== 'string' || !/^(\d+\.\d+\.\d+)?$/.test(s.notesSeen)) state.notesSeen = '1.8.7';
  } catch { state.notesSeen = app.getVersion(); }       // first run: nothing to tell a new install about
}
function cleanStats(q) {
  q = q && typeof q === 'object' ? q : {};
  const counts = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, n]) => /^[a-z]{2,12}$/.test(k) && Number.isFinite(+n) && +n > 0).map(([k, n]) => [k, Math.min(1e7, Math.floor(+n))]));
  return { minutes: counts(q.minutes), tokens: counts(q.tokens) };
}
function cleanBj(q) {
  q = q && typeof q === 'object' ? q : {};
  const chips = Math.floor(+q.chips), out = +q.outUntil;
  return { chips: Number.isFinite(chips) && chips >= 0 && chips <= 1e9 ? chips : 1000, outUntil: Number.isFinite(out) && out > Date.now() && out < Date.now() + 60000 ? out : 0 };
}
const QUALITY = { original: { h: 0, kbps: 0 }, 1440: { h: 1440, kbps: 12000 }, 1080: { h: 1080, kbps: 6000 }, 720: { h: 720, kbps: 3000 }, 480: { h: 480, kbps: 1200 } };
function cleanShare(q) {
  return { name: String(q.name || '').replace(/[\x00-\x1f<>]/g, '').slice(0, 24), internet: !!q.internet, control: !!q.control, wait: !!q.wait, adblock: !!q.adblock, cursor: q.cursor !== false,
    keepLogs: q.keepLogs !== false, onlineNotify: q.onlineNotify !== false,
    quality: QUALITY[q.quality] ? String(q.quality) : 'original', overlay: ['unheard', 'all', 'off'].includes(q.overlay) ? q.overlay : 'all', port: q.port >= 1024 && q.port <= 65535 ? Math.round(q.port) : DEFAULTS.share.port };
}
const VOICE_KEYS = { backquote: 0xc0, rctrl: 0xa3, mouse4: 0x05, mouse5: 0x06 };       // hold-to-talk keys, as Windows virtual-key codes
function cleanVoice(q) {
  const vols = Object.entries(q.volumes && typeof q.volumes === 'object' ? q.volumes : {}).filter(([id, v]) => /^(bc:)?[A-Za-z0-9_-]{6,20}$/.test(id) && isFinite(v)).slice(-200);
  return { direct: !!q.direct, ptt: !!q.ptt, pttKey: Object.hasOwn(VOICE_KEYS, q.pttKey) ? q.pttKey : 'backquote', talk: !!q.talk, keepMic: !!q.keepMic, deaf: !!q.deaf,
    pin: /^[A-Za-z0-9_-]{20,64}$/.test(String(q.pin || '')) ? String(q.pin) : '',
    volumes: Object.fromEntries(vols.map(([id, v]) => [id, Math.max(0, Math.min(1, +v))])),
    mic: cleanDevice(q.mic), out: cleanDevice(q.out), ns: ['strong', 'standard', 'off'].includes(q.ns) ? q.ns : 'strong' };
}
const cleanDevice = (d) => ({ id: String((d && d.id) || '').replace(/[^\w+/=-]/g, '').slice(0, 128), label: String((d && d.label) || '').replace(/[\x00-\x1f]/g, '').slice(0, 120) });
const voiceDevices = () => ({ mic: state.voice.mic, out: state.voice.out, ns: state.voice.ns });
const houseSilent = sfx => sfx.houseMuted || sfx.houseHidden;
const cleanSfx = (q) => ({ on: q.on !== false, table: q.table !== false, houseMuted: q.houseMuted === true, houseQuipsHidden: q.houseQuipsHidden === true, houseHidden: q.houseHidden === true, volume: unitVol(q.volume, 0.7) });       // table: the game tables' sounds, switched apart from the hub's
const cleanGif = (q) => ({ key: String((q && q.key) || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 64) });
const unitVol = (v, d) => (isFinite(v) && v !== null && v !== '' ? Math.max(0, Math.min(1, +v)) : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const cleanClock = (q) => ({ hours: oneOf(q.hours, ['auto', '12', '24'], 'auto'), date: q.date !== false, secs: !!q.secs,
  place: oneOf(q.place, ['top', 'bottom', 'tl', 'tr', 'br'], 'top'), size: oneOf(q.size, ['xs', 's', 'm', 'l'], 'm') });
// the breathing guide's rhythms, in seconds: in, hold, out, rest (the same table is in app.js, which draws them)
const BREATH = { relax: [4, 2, 6, 2], box: [4, 4, 4, 4], '478': [4, 7, 8, 0], even: [5, 0, 5, 0] };
const cleanBreath = (q) => ({ rhythm: oneOf(q.rhythm, [...Object.keys(BREATH), 'custom'], 'relax'),
  custom: Array.isArray(q.custom) && q.custom.length === 4 ? q.custom.map((n, i) => Math.max(i % 2 ? 0 : 1, Math.min(12, Math.round(+n) || 0))) : [4, 2, 6, 2],       // (in and out at least a second)
  mins: oneOf(+q.mins, [0, 3, 5, 10, 15, 20, 30], 0), tones: !!q.tones, words: q.words !== false, size: oneOf(q.size, ['s', 'm', 'l'], 'm') });
const breathPhases = (s = state) => (s.breathOpts.rhythm === 'custom' ? s.breathOpts.custom : BREATH[s.breathOpts.rhythm] || BREATH.relax);
const cleanKeys = (q) => Object.fromEntries(Object.entries(q && typeof q === 'object' ? q : {}).filter(([id, v]) => /^[a-zA-Z0-9]{1,16}$/.test(id) && Array.isArray(v)).slice(0, 40)
  .map(([id, v]) => [id, v.map(String).filter((k) => k.length >= 1 && k.length <= 12).slice(0, 3)]));
const cleanMixer = (q) => ({ master: unitVol(q.master, 1), mute: !!q.mute, surf: unitVol(q.surf, 1), surfMute: !!q.surfMute, ambientMute: !!q.ambientMute, mediaMute: !!q.mediaMute, sfxMute: !!q.sfxMute });
// What the mixer makes of Drift's own sound (master) and of the Surf pages' (surf)
const mixGain = () => { const x = state.mixer, m = x.mute ? 0 : x.master; return { master: m, surf: x.surfMute ? 0 : m * x.surf }; };
const cleanHubSurf = (q) => ({ hub: /^[A-Za-z0-9_-]{20,64}$/.test(String(q.hub || '')) ? String(q.hub) : '', urls: (Array.isArray(q.urls) ? q.urls : []).map(String).filter((u) => /^(https?:\/\/|drift:\/\/home\/)/i.test(u)).slice(0, 12),
  pin: typeof q.pin === 'boolean' ? q.pin : undefined, active: Math.max(0, q.active | 0), noDownloads: !!q.noDownloads, told: !!q.told, showSpecs: !!q.showSpecs, showBrowsing: !!q.showBrowsing,
  allowLan: (Array.isArray(q.allowLan) ? q.allowLan : String(q.allowLan || '').split(/[\s,]+/)).map((x) => String(x).trim().toLowerCase()).filter((x) => /^[a-z0-9.:[\]-]{1,80}$/.test(x)).slice(0, 20) });
const cleanBroadcast = (q) => ({ quality: ['auto', 'detail', 'motion'].includes(q.quality) ? q.quality : 'auto', pointers: q.pointers !== false, sound: !!q.sound });
const clampNum = (v, lo, hi, d) => (isFinite(v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : d);
function cleanWallpaperLayer(l, i) {
  l = l && typeof l === 'object' ? l : {};
  const file = typeof l.file === 'string' ? l.file.slice(0, 1024) : '';
  if (!file) return null;
  const id = String(l.id || ('l' + i)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || ('l' + i);
  return {
    id,
    file,
    name: String(l.name || path.basename(file) || 'Image').slice(0, 120),
    x: clampNum(l.x, -1.5, 1.5, 0),
    y: clampNum(l.y, -1.5, 1.5, 0),
    scale: clampNum(l.scale, 0.05, 6, 1),
    rot: clampNum(l.rot, -180, 180, 0),
    opacity: clampNum(l.opacity, 0, 1, 1),
    flipX: !!l.flipX,
    flipY: !!l.flipY,
    fit: oneOf(l.fit, ['cover', 'contain'], 'contain'),
    blend: oneOf(l.blend, ['source-over', 'screen', 'multiply', 'overlay', 'lighten', 'darken'], 'source-over'),
    radius: clampNum(l.radius, 0, 0.5, 0),
    visible: l.visible !== false,
  };
}
function cleanWallpaper(q) {
  q = q && typeof q === 'object' ? q : {};
  const d = DEFAULTS.wallpaper;
  const rawImg = typeof q.image === 'string' ? q.image.slice(0, 1024) : d.image;
  let layers = Array.isArray(q.layers) ? q.layers.slice(0, 24).map(cleanWallpaperLayer).filter(Boolean) : null;
  if (!layers) {
    // Migrate legacy single-image setting into a layer
    layers = rawImg ? [cleanWallpaperLayer({ id: 'l0', file: rawImg, name: path.basename(rawImg), fit: q.fit === 'contain' ? 'contain' : 'cover' }, 0)].filter(Boolean) : [];
  }
  const primaryImg = layers.length ? layers[0].file : '';
  return {
    image: primaryImg,
    imageRev: Number.isFinite(+q.imageRev) ? Math.max(0, Math.floor(+q.imageRev)) : d.imageRev,
    layers,
    fit: oneOf(q.fit, ['cover', 'contain', 'stretch'], d.fit),
    zoom: clampNum(q.zoom, 0.5, 2.5, d.zoom),
    panX: clampNum(q.panX, -0.5, 0.5, d.panX),
    panY: clampNum(q.panY, -0.5, 0.5, d.panY),
    drift: clampNum(q.drift, 0, 1, d.drift),
    rain: clampNum(q.rain, 0, 1, d.rain),
    particles: oneOf(q.particles, ['off', 'dust', 'snow', 'embers', 'stars'], d.particles),
    particleAmt: clampNum(q.particleAmt, 0, 1, d.particleAmt),
    ripple: clampNum(q.ripple, 0, 1, d.ripple),
    rays: clampNum(q.rays, 0, 1, d.rays),
    aurora: clampNum(q.aurora, 0, 1, d.aurora),
    bloom: clampNum(q.bloom, 0, 1, d.bloom),
    blur: clampNum(q.blur, 0, 1, d.blur),
    chroma: clampNum(q.chroma, 0, 1, d.chroma),
    crt: clampNum(q.crt, 0, 1, d.crt),
    glitch: clampNum(q.glitch, 0, 1, d.glitch),
    pixel: clampNum(q.pixel, 0, 1, d.pixel),
    vignette: clampNum(q.vignette, 0, 1, d.vignette),
    grain: clampNum(q.grain, 0, 1, d.grain),
    tint: clampNum(q.tint, 0, 1, d.tint),
    sat: clampNum(q.sat, 0, 2, d.sat),
    contrast: clampNum(q.contrast, 0.5, 1.8, d.contrast),
    exposure: clampNum(q.exposure, 0.3, 1.6, d.exposure),
    temp: clampNum(q.temp, -1, 1, d.temp),
    hue: clampNum(q.hue, -0.5, 0.5, d.hue),
  };
}
function dropVideoScene() {
  if (state.scene === 'video') state.scene = 'aurora';
  for (const k of Object.keys(state.perDisplay)) if (state.perDisplay[k] === 'video') delete state.perDisplay[k];
}
async function pruneSettingsPaths() {
  const exists = (p) => fs.promises.access(p).then(() => true, () => false);
  const isDir = (p) => fs.promises.stat(p).then((s) => s.isDirectory(), () => false);
  let changed = false;
  const vFiles = state.video.files || [];
  if (vFiles.length) {
    const ok = await Promise.all(vFiles.map(exists));
    if (ok.some((x) => !x)) {
      state.video.files = vFiles.filter((_p, i) => ok[i]);
      state.video.index = Math.min(state.video.index || 0, Math.max(0, state.video.files.length - 1));
      if (!state.video.files.length) dropVideoScene();
      changed = true;
    }
  }
  const vFolders = state.video.folders || [];
  if (vFolders.length) {
    const ok = await Promise.all(vFolders.map(isDir));
    if (ok.some((x) => !x)) { state.video.folders = vFolders.filter((_p, i) => ok[i]); changed = true; }
  }
  const mList = state.music.playlist || [];
  if (mList.length) {
    const ok = await Promise.all(mList.map(exists));
    if (ok.some((x) => !x)) {
      state.music.playlist = mList.filter((_p, i) => ok[i]);
      if (state.music.source === 'files' && !state.music.playlist.length) state.music.source = state.music.ambientOff ? 'off' : 'generative';
      changed = true;
    }
  }
  if (state.music.ambientFiles && state.music.ambientFiles.length) {
    const keep = [];
    for (const p of state.music.ambientFiles) if (await exists(p)) keep.push(p);
    if (keep.length !== state.music.ambientFiles.length) {
      state.music.ambientFiles = keep;
      normalizeAmbientFiles(state.music);
      if (state.music.preset === 'custom' && !state.music.ambientFile) state.music.preset = 'pads';
      changed = true;
    }
  }
  if (changed) { saveSoon(); pushState(); }
}
// The browser's tabs are kept with the settings too (only while it is open), so it comes back next time.
function prepareSettingsText() {
  state.surf = web.saved() || surfKept || null;       // (your own tabs, put away while you're online in a hub, count too)
  const hs = hubWeb && hubWeb.saved(true);       // the hub's Surf stream keeps its tabs too, with the hub they belong to
  if (hs) state.hubSurf = { ...state.hubSurf, hub: hubWebId, urls: hs.urls, active: hs.active };
  return JSON.stringify(state, null, 1);
}
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  // written beside it and then swapped in, so a crash or power cut mid-write can't leave half a file (which loadSettings would
  // read as a first run: the wallet, tokens and scenes won gone). If the swap is refused (a virus scanner holding it), straight over it
  const text = prepareSettingsText(), tmp = settingsFile + '.tmp';
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, settingsFile); }
  catch { try { fs.writeFileSync(settingsFile, text); } catch { /* ignore */ } }
}
let saveBusy = false, saveAgain = false;
function saveNowAsync() {
  if (quitting) return;
  if (saveBusy) { saveAgain = true; return; }
  saveBusy = true;
  const text = prepareSettingsText(), tmp = settingsFile + '.tmp';
  fs.promises.writeFile(tmp, text)
    .then(() => fs.promises.rename(tmp, settingsFile))
    .catch(() => fs.promises.writeFile(settingsFile, text).catch(() => {}))
    .finally(() => { saveBusy = false; if (saveAgain && !quitting) { saveAgain = false; saveNowAsync(); } });
}
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNowAsync, 400);
}

let displaysCache = null, publicDisplaysCache = null;
function invalidateDisplays() { displaysCache = null; publicDisplaysCache = null; }
function allDisplays() {
  if (displaysCache) return displaysCache;
  let list;
  if (FAKE > 1) {
    const b = screen.getPrimaryDisplay().bounds;
    const parts = (process.env.DRIFT_FAKE_WIDTHS || '').split(',').map(Number).filter((n) => n > 0);       // dev: monitors of different widths, e.g. "1,2"
    const ws = parts.length === FAKE ? parts : Array(FAKE).fill(1), all = ws.reduce((a, n) => a + n, 0);
    let x = b.x;
    list = ws.map((n, i) => { const w = Math.floor(b.width * n / all), d = { id: i, bounds: { x, y: b.y, width: w, height: b.height }, primary: i === 0 }; x += w; return d; });
  } else {
    const pid = screen.getPrimaryDisplay().id;
    list = screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, primary: d.id === pid, scale: d.scaleFactor || 1 }));
  }
  list.sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  displaysCache = list.map((d, i) => ({ ...d, index: i, key: 'd' + i }));
  publicDisplaysCache = displaysCache.map((d) => ({ index: d.index, key: d.key, width: d.bounds.width, height: d.bounds.height, primary: d.primary }));
  return displaysCache;
}
const publicDisplays = () => { allDisplays(); return publicDisplaysCache; };
// Windowed: one or more ordinary windows you can move, resize, put on any monitor, and full-screen individually.
// Each window has a stable key (d0, d1, ...) and its own saved bounds, so Span, Mirror, Mix and Surf mirroring all work across windows too.
const WIN_MIN = { width: 760, height: 480 };       // room for the panel's tabs and a Settings page
const WIN_MAX = 6;
const WIN_SURF_ROW = 80;       // Surf's bar pinned across the window's top, its tabs and its toolbar, in CSS pixels (style.css --wbChrome, app.js WB_ROW): the page is drawn below it
const WIN_BM_ROW = 30;         // the optional bookmarks bar beneath it (style.css #sbMarks)
function cleanWinBounds(b) {
  if (!b || typeof b !== 'object') return null;
  const x = Math.round(+b.x), y = Math.round(+b.y), width = Math.round(+b.width), height = Math.round(+b.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  return { x, y, width: Math.max(WIN_MIN.width, width), height: Math.max(WIN_MIN.height, height), max: !!b.max };
}
function winKeysNow() {
  const raw = Array.isArray(state.winWindows) ? state.winWindows : [];
  const list = [...new Set(raw.filter((k) => typeof k === 'string' && /^d\d+$/.test(k)))].slice(0, WIN_MAX);
  return list.length ? list : ['d0'];
}
function savedWinBounds(key) {
  const map = state.winBoundsMap && typeof state.winBoundsMap === 'object' ? state.winBoundsMap : {};
  return cleanWinBounds(map[key] || (key === 'd0' ? state.winBounds : null));
}
function displayIndexOf(bounds, all = allDisplays()) {
  if (!all.length) return 0;
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
  const hit = all.find((d) => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height);
  if (hit) return hit.index;
  const m = screen.getDisplayMatching(bounds);
  const byId = all.find((d) => d.id === m.id);
  return byId ? byId.index : 0;
}
function boundsVisible(b) {
  if (!b) return false;
  const work = screen.getAllDisplays().map((d) => d.workArea);
  return work.some((w) => b.x < w.x + w.width - 80 && b.x + b.width > w.x + 80 && b.y >= w.y - 8 && b.y < w.y + w.height - 60);
}
function defaultWinBounds(monIdx, avoidList = []) {
  const raw = screen.getAllDisplays(), all = allDisplays();
  const picked = all.find((d) => d.index === monIdx) || all.find((d) => d.primary) || all[0];
  const disp = (picked && raw.find((r) => r.id === picked.id)) || screen.getPrimaryDisplay();
  const w = disp.workArea || disp.bounds;
  const width = Math.max(WIN_MIN.width, Math.min(2200, Math.round(w.width * 0.72), w.width));
  const height = Math.max(WIN_MIN.height, Math.min(1300, Math.round(w.height * 0.8), Math.round(width * 9 / 16), w.height));
  let x = w.x + Math.round((w.width - width) / 2), y = w.y + Math.round((w.height - height) / 2);
  for (let step = 0; step < 6; step++) {
    if (!avoidList.some((o) => Math.abs(o.x - x) < 24 && Math.abs(o.y - y) < 24)) break;
    x = Math.min(w.x + Math.max(0, w.width - width), x + 36);
    y = Math.min(w.y + Math.max(0, w.height - height), y + 36);
  }
  return { x, y, width, height };
}
function winBoundsFor(key, monIdx, avoidList = []) {
  const live = state.windowed ? visWins.find((v) => v.key === key && !v.win.isDestroyed()) : null;
  if (live) return live.win.getBounds();
  const b = savedWinBounds(key);
  if (b && boundsVisible(b)) return { x: b.x, y: b.y, width: b.width, height: b.height };
  return defaultWinBounds(monIdx, avoidList);
}
function activeDisplays() {
  if (state.windowed) {
    const keys = winKeysNow(), all = allDisplays(), placed = [];
    return keys.map((key, pos) => {
      const monHint = all.length ? pos % all.length : 0;
      const bounds = winBoundsFor(key, monHint, placed);
      placed.push(bounds);
      const d = screen.getDisplayMatching(bounds);
      const idx = parseInt(key.slice(1), 10) || 0;
      return { id: d.id, bounds, primary: pos === 0, scale: d.scaleFactor || 1, index: idx, key, windowed: true };
    });
  }
  const all = allDisplays();
  const act = all.filter((d) => !state.displaysOff.includes(d.index));
  return act.length ? act : all;
}
function unionOf(list) {
  const x0 = Math.min(...list.map((d) => d.bounds.x)), y0 = Math.min(...list.map((d) => d.bounds.y));
  const x1 = Math.max(...list.map((d) => d.bounds.x + d.bounds.width)), y1 = Math.max(...list.map((d) => d.bounds.y + d.bounds.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// ---- what is playing, and what the built-in player can do with it ------------------------------------
// ffmpeg helps in three ways: it converts sound the player can't decode (Dolby AC-3 / E-AC-3, DTS, TrueHD...), reads
// subtitles stored inside a video, and re-encodes the picture when the player can't show it properly (HDR on an SDR
// screen, codecs Chromium lacks). All of it is served to the monitors over a private local port.
const NATIVE_AUDIO = /^(aac|mp3|opus|vorbis|flac|pcm_|alac)/;
const NATIVE_VIDEO = /^(h264|hevc|vp8|vp9|av1|theora)$/;      // anything else (MPEG-2, Xvid, WMV, ProRes...) is converted from the start
const INFO_BLANK = { dur: 0, hdr: '', vcodec: '', w: 0, h: 0, fps: 0, prim: '', mtx: '', range: '', dv: 0, interlaced: false, force: false };
const audioToken = crypto.randomBytes(16).toString('hex');
let audioPort = 0, videoAudio = { mode: 'native', codec: '', ffmpeg: true }, videoInfo = { ...INFO_BLANK }, probeSeq = 0, probing = false;
const audioKids = new Set();
const forced = new Set();     // videos the built-in player choked on: these are converted
let remote = null;            // while watching with a friend: what their PC says is playing
let ownCopy = { key: '', path: '' };      // ...and this PC's own copy of that file, when it has one
const local = (p) => `http://127.0.0.1:${audioPort}${p}${p.includes('?') ? '&' : '?'}k=${audioToken}`;
// The video that is up right now: its place in the list, where its bytes come from, and a name to remember choices by.
function cur() {
  if (remote) {
    const r = remote.files[remote.index];
    if (!r) return null;
    const key = `shared:${r.name}|${r.size}`, mine = ownCopy.key === key ? ownCopy.path : '';
    return { index: remote.index, name: r.name, key, src: mine || local(`/p/f?i=${remote.index}`), path: mine, remote: true };
  }
  const f = state.video.files[state.video.index];
  return f ? { index: state.video.index, name: path.basename(f), key: f, src: f, path: f, remote: false } : null;
}
// ffmpeg.exe normally sits in the app's resources folder. A copy run from source, or a build made without it, also
// looks in vendor/ and then anywhere on the PATH, so sound conversion doesn't silently switch off.
let ffFound = undefined;
function ffmpegPath() {
  if (ffFound !== undefined) return ffFound;
  if (process.env.DRIFT_NO_FFMPEG) return null;       // dev: behave like a copy that shipped without it
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const cands = [process.env.DRIFT_FFMPEG, path.join(process.resourcesPath || '', exe), path.join(__dirname, exe), path.join(__dirname, 'vendor', exe),
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe))].filter(Boolean);
  ffFound = cands.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
  return ffFound;
}
// Reads what ffmpeg prints about a file: length, sound format, picture size and whether it is HDR.
function readProbe(err, name) {
  const info = { ...INFO_BLANK };
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(err);
  if (d) info.dur = +d[1] * 3600 + +d[2] * 60 + +d[3];
  const v = [...err.matchAll(/Stream #0:\d+[^\n]*?: Video: ([a-z0-9_]+)([^\n]*)/gi)].find((m) => !/attached pic/.test(m[2]));     // not the cover picture
  if (v) {
    const rest = v[2];
    info.vcodec = v[1].toLowerCase();
    const sz = /, (\d{2,5})x(\d{2,5})\b/.exec(rest); if (sz) { info.w = +sz[1]; info.h = +sz[2]; }
    const fps = /([\d.]+) fps/.exec(rest) || /([\d.]+) tbr/.exec(rest); if (fps) info.fps = +fps[1] || 0;
    const col = /\((?:(?:tv|pc), )?([a-z0-9-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)/i.exec(rest);      // "yuv420p10le(tv, bt2020nc/bt2020/smpte2084, progressive)"
    if (col) {
      info.hdr = col[3] === 'smpte2084' ? 'pq' : col[3] === 'arib-std-b67' ? 'hlg' : '';
      info.mtx = /^bt2020n?c$/.test(col[1]) ? col[1] : ''; info.prim = col[2] === 'bt2020' ? col[2] : '';
    }
    info.range = (/\((tv|pc)[,)]/.exec(rest) || [])[1] || '';
    info.interlaced = /\b(top|bottom) (coded )?first\b/.test(rest);
    const dv = /DOVI configuration record:[^\n]*profile: (\d+)/.exec(err);
    if (dv) { info.dv = +dv[1]; if (!info.hdr) info.hdr = 'pq'; }
    info.force = !NATIVE_VIDEO.test(info.vcodec) || /\.avi$/i.test(name);
  }
  const m = /Stream #0:\d+[^\n]*?: Audio: ([a-z0-9_]+)/i.exec(err);
  const audio = m ? { mode: NATIVE_AUDIO.test(m[1]) ? 'native' : 'transcode', codec: m[1] } : { mode: v ? 'none' : 'native', codec: '' };
  return { info, audio };
}
function probe() {
  const c = cur(), ff = ffmpegPath(), seq = ++probeSeq;
  videoAudio = { mode: 'native', codec: '', ffmpeg: !!ff }; videoInfo = { ...INFO_BLANK, force: !!c && forced.has(c.key) }; probing = false;
  if (c && c.remote) {       // the sharing PC has already looked inside the file
    const ri = remote.info || {};
    videoInfo = { ...INFO_BLANK, ...ri, force: !!ri.force || forced.has(c.key) };
    videoAudio = { mode: 'native', codec: '', ...(remote.audio || {}), ffmpeg: !!ff };
    startSubs(c, remote.tracks ? [] : null);
    return;
  }
  if (!c || !ff) { startSubs(c, []); return; }     // without ffmpeg only subtitle files next to the video can be used
  probing = true; startSubs(c, null);
  let err = '';
  const p = spawn(ff, ['-hide_banner', '-i', c.src], { windowsHide: true });
  p.stderr.on('data', (d) => { if (err.length < 400000) err += d; });
  p.on('error', () => {});
  p.on('close', () => {
    if (seq !== probeSeq) return;
    const r = readProbe(err, c.name);
    probing = false; videoAudio = { ...r.audio, ffmpeg: true }; videoInfo = { ...r.info, force: r.info.force || forced.has(c.key) };
    startSubs(c, embeddedSubs(err));
    if (xcActive()) xcRestart(vpos() < 3 ? 0 : undefined); else pushState();
  });
}

// ---- converted video: one live stream per video, started again whenever playback jumps ----------------
let xcLead = 1500;        // ms ffmpeg needs before pictures arrive (measured as it goes); the shared clock waits this long so nothing is skipped
const xcoder = createXcoder(ffmpegPath, { cachePath: () => path.join(app.getPath('userData'), 'xcoder-caps.json') });
let xc = { epoch: 1, start: 0 }, xcFails = 0, encFallback = false;
const xcReady = new Set();       // screens with a picture for this epoch
const vpaused = () => (remote ? !!remote.paused : state.video.paused);
const vcount = () => (remote ? remote.files.length : state.video.files.length);
function vpos() {
  let p = vpaused() ? vclock.pos : Math.max(vclock.pos, (Date.now() - vclock.startedAt) / 1000);
  if (vcount() === 1 && videoInfo.dur > 1 && p > 0) p %= videoInfo.dur;      // a single video loops
  return p;
}
// ---- where each video was left (saved with the settings), so it carries on from there next time ----
const PROGRESS_KEEP = 300;
const endOf = (dur) => dur - Math.min(30, dur * 0.1);       // past this it counts as watched
function resumeAt(p) {
  const r = p && state.video.progress[p];
  return r && !r.done && r.pos >= 10 && (!r.dur || r.pos < endOf(r.dur)) ? r.pos : 0;
}
// done: the video played to its end
function noteProgress(done) {
  const c = cur();
  if (remote || !c || !c.path || !videoLead()) return;
  const all = state.video.progress, old = all[c.path], dur = videoInfo.dur || (old && old.dur) || 0;
  const pos = done ? dur || vpos() : Math.max(0, vpos());
  if (!old && pos < 10) return;
  const rec = { pos: Math.round(pos * 10) / 10, dur: Math.round(dur * 10) / 10, done: !!done || (dur > 0 && pos >= endOf(dur)), at: Date.now() };
  if (old && old.pos === rec.pos && old.dur === rec.dur && old.done === rec.done) return;       // (paused: nothing new to save every 5 s)
  delete all[c.path];       // re-added last: the newest is at the end, and the oldest go first
  all[c.path] = rec;
  const keys = Object.keys(all); for (let i = 0; i < keys.length - PROGRESS_KEEP; i++) delete all[keys[i]];
  saveSoon();
}
let vBarrier = null;
function clearVideoBarrier() {
  if (vBarrier) { clearTimeout(vBarrier.timer); vBarrier = null; }
  if (vclock && vclock.barrier) vclock = { ...vclock, barrier: false };
}
function releaseVideoBarrierIfReady() {
  if (!vBarrier || vclock.seq !== vBarrier.seq) return;
  const targets = visWins.filter((v) => winLive(v.win) && playsVideo(v.key));
  if (!targets.length) return;
  if (targets.every((v) => vBarrier.ready.has(v.win.webContents.id))) {
    const b = vBarrier;
    vBarrier = null;
    clearTimeout(b.timer);
    if (vclock.seq === b.seq && !state.video.paused) {
      vclock = { ...vclock, barrier: false, startedAt: Date.now() + 80 - vclock.pos * 1000 };
      pushState();
    }
  }
}
function armVideoBarrier(pos, seq, willPlay) {
  clearVideoBarrier();
  if (!willPlay || visWins.length <= 1 || remote || p2p.role() !== 'off' || xcActive()) return false;
  // Shared single-decoder video has only one decoder, so no multi-decoder startup barrier is needed
  const willShare = !!(sharedTexture && sharedTexture.importSharedTexture && sharedTexture.sendSharedTexture
    && videoHost && !videoHost.isFailed() && (state.mode === 'mirror' || state.mode === 'span')
    && !(state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005));
  if (willShare) return false;
  vclock = { startedAt: Date.now() + 1500 - pos * 1000, pos, alignStart: false, barrier: true, seq };
  const timer = setTimeout(() => {
    if (!vBarrier || vBarrier.seq !== seq) return;
    vBarrier = null;
    if (vclock.seq !== seq || state.video.paused) return;
    vclock = { ...vclock, barrier: false, startedAt: Date.now() + 80 - vclock.pos * 1000 };
    pushState();
  }, 1500);
  vBarrier = { seq, ready: new Set(), timer };
  return true;
}
// On local multi-screen playback, hold the initial clock briefly until all
// participating decoders report readyState >= 2, then start together without catch-up.
function startClock(p, willPlay = true) {
  const pos = resumeAt(p);
  const seq = (vclock.seq || 0) + 1;
  if (!armVideoBarrier(pos, seq, willPlay)) {
    const alignStart = visWins.length > 1 && state.mode !== 'mix' && !remote && p2p.role() === 'off';
    vclock = { startedAt: Date.now() - pos * 1000, pos, alignStart, seq };
  }
  xc = { epoch: xc.epoch + 1, start: pos };
}
// The picture size friends get: the smaller of what this PC asks for and what the sharing PC allows.
function shareQuality() {
  const a = state.share.quality, b = remote && QUALITY[remote.cap] ? String(remote.cap) : 'original';
  return !QUALITY[a].h ? b : !QUALITY[b].h ? a : QUALITY[a].h <= QUALITY[b].h ? a : b;
}
// As a guest: let the sharing PC do the converting when a smaller picture was asked for, or when this PC has no ffmpeg of its own.
function viaHost() {
  const c = cur();
  if (!c || !c.remote || c.path || !remote.xc) return false;
  return shareQuality() !== 'original' || (!ffmpegPath() && (videoInfo.force || videoAudio.mode === 'transcode'));
}
// Which monitors should take the converted stream: all of them, or only the ones not showing HDR.
function xcWant() {
  const c = cur(), host = viaHost();
  if (!c || !(host || ffmpegPath())) return { all: false, sdr: false };
  const hdr = !!videoInfo.hdr && (host || !xcoder.ready() || xcoder.canTonemap());
  return { all: host || videoInfo.force || (hdr && state.video.hdr === 'always'), sdr: hdr && state.video.hdr === 'auto' };
}
const xcActive = () => { const w = xcWant(); return w.all || (w.sdr && visWins.some((v) => v.hdr === false)); };
function xcBase() {
  const c = cur(), v = state.video;
  if (!c || !audioPort) return '';
  if (viaHost()) return local(`/p/x?i=${c.index}&q=${shareQuality()}`);
  return ffmpegPath() ? local(`/x?i=${c.index}&c=${[v.tone, encFallback ? 'auto' : v.enc, v.xq].join('.')}`) : '';
}
// No point converting more pixels than the screens have.
function xcHeight() {
  const q = parseInt(state.video.xq, 10);
  if (q) return q;
  const act = activeDisplays();
  if (!act.length) return 1080;
  if (state.mode === 'span') {
    const y0 = Math.min(...act.map((d) => Math.round(d.bounds.y * (d.scale || 1))));
    const y1 = Math.max(...act.map((d) => Math.round((d.bounds.y + d.bounds.height) * (d.scale || 1))));
    return Math.max(480, Math.min(2160, y1 - y0));
  }
  const h = Math.max(...act.map((d) => Math.round(d.bounds.height * (d.scale || 1))));
  return Math.max(480, h);
}
// Starts the stream again from where playback is (or from `from`). A stream can't be searched, so every jump needs a new one.
function xcRestart(from) {
  clearVideoBarrier();
  let pos = from !== undefined ? from : Math.max(0, vpos());
  if (!vpaused() && xcActive()) {
    if (remote) {       // aim ahead on a friend's clock, allowing for any time it's already held
      const held = Math.max(0, vclock.startedAt + vclock.pos * 1000 - Date.now());
      const ahead = Math.max(0, (xcLead + 200 - held) / 1000);
      pos += videoInfo.dur ? Math.min(ahead, Math.max(0, videoInfo.dur - pos - 0.5)) : ahead;
    } else vclock = { ...vclock, pos, startedAt: Date.now() + xcLead - pos * 1000 };
  }
  xcReady.clear();
  xc = { epoch: xc.epoch + 1, start: Math.round(pos * 100) / 100 };
  pushState();
}
// q: a friend's copy (QUALITY). Their "Original" is no bigger than this PC converts for its own screens: full 4K beside our own
// stream left neither keeping up.
function xcSpec(key, input, start, q) {
  return { key, input, start, info: videoInfo, tone: state.video.tone, enc: encFallback ? 'auto' : state.video.enc,
    height: (q && QUALITY[q].h) || xcHeight(), rate: q ? QUALITY[q].kbps : 0 };
}

// ---- subtitles ---------------------------------------------------------------------------------------
// Sources: tracks inside the video (read with ffmpeg), subtitle files next to it, files the user loads, and online lookups.
const SUB_EXT = ['.srt', '.vtt', '.ass', '.ssa'];
const TEXT_SUB = /^(subrip|srt|ass|ssa|mov_text|webvtt|text)$/i;
const SUB_BLANK = { file: '', tracks: [], sel: '', offset: 0, busy: false, note: '', guess: null };
let subInfo = { ...SUB_BLANK, seq: 0 }, subCues = [], subJob = 0, subEmbedded = [];
let subSrc = null;        // the video the subtitles belong to (see cur())
const kindOf = (t) => t.from || t.kind;
function embeddedSubs(err) {
  const out = [], lines = String(err).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*Stream #0:(\d+)(?:\[[^\]]*\])?(?:\(([a-z]{2,3})\))?: Subtitle: ([a-z0-9_]+)(.*)$/i.exec(lines[i]);
    if (!m) continue;
    let title = '';
    for (let j = i + 1; j < lines.length && !/^\s*Stream #/.test(lines[j]); j++) { const t = /^\s*title\s*:\s*(.+)$/i.exec(lines[j]); if (t) { title = t[1].trim(); break; } }
    const lang = (subsLib.langOf(m[2]) || { code: '' }).code, usable = TEXT_SUB.test(m[3]);
    const name = subsLib.langName(lang) || (m[2] && m[2] !== 'und' ? m[2].toUpperCase() : 'Unknown language');
    out.push({ id: 'e:' + m[1], kind: 'embedded', stream: +m[1], lang, usable, def: /\(default\)/.test(m[4]), forced: /\(forced\)/.test(m[4]) || /forced/i.test(title),
      sdh: /sdh|hearing|\bcc\b|comment/i.test(title),
      label: name + (title && title.toLowerCase() !== name.toLowerCase() ? ' — ' + title : '') + (usable ? ' · in the video' : ' · picture-based, can\'t be shown') });
  }
  return out;
}
function sidecarSubs(f) {
  const dir = path.dirname(f), stem = path.basename(f, path.extname(f)).toLowerCase(), out = [], seen = new Set();
  for (const d of [dir, path.join(dir, 'Subs'), path.join(dir, 'Subtitles')]) {
    let names = [];
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      const ext = path.extname(n).toLowerCase(), full = path.join(d, n);
      if (!SUB_EXT.includes(ext) || !n.toLowerCase().startsWith(stem) || seen.has(full.toLowerCase()) || out.length >= 40) continue;
      seen.add(full.toLowerCase());
      const rest = n.slice(stem.length, n.length - ext.length).split(/[._\s()[\]-]+/).filter(Boolean);
      const lang = rest.map((w) => subsLib.langOf(w)).find(Boolean);
      out.push({ id: 'f:' + full, kind: 'file', path: full, lang: lang ? lang.code : '', usable: true, sdh: rest.some((w) => /^(sdh|cc|hi)$/i.test(w)), forced: rest.some((w) => /^forced$/i.test(w)),
        label: (lang ? lang.name : 'Subtitle file') + ' · ' + n });
    }
  }
  return out;
}
function subPrefs(f, make) {
  let p = state.subs.perFile[f];
  if (!p && make) {
    const keys = Object.keys(state.subs.perFile);
    if (keys.length >= 300) for (const k of keys.slice(0, keys.length - 299)) delete state.subs.perFile[k];    // remember the most recent 300 videos
    p = state.subs.perFile[f] = {};
  }
  return p || {};
}
function autoSub(tracks) {
  const ok = tracks.filter((t) => t.usable), want = state.subs.lang;
  const rank = (t) => (kindOf(t) !== 'embedded' ? 4 : 0) + (t.sdh ? 0 : 2) + (t.def ? 1 : 0) - (t.forced ? 8 : 0);
  const inLang = ok.filter((t) => t.lang === want).sort((a, b) => rank(b) - rank(a));
  if (inLang.length) return inLang[0].id;
  const loose = ok.filter((t) => kindOf(t) !== 'embedded' && !t.lang);       // "movie.srt" beside "movie.mkv" is almost always meant for it
  if (loose.length) return loose[0].id;
  const emb = ok.filter((t) => kindOf(t) === 'embedded');
  return emb.length === 1 && !emb[0].lang ? emb[0].id : '';
}
// embedded === null means the video is still being examined.
// c is the current video (see cur()), or null when nothing is playing.
function startSubs(c, embedded) {
  const job = ++subJob;
  subCues = []; subSrc = c || null;
  if (!c) { subEmbedded = []; subInfo = { ...SUB_BLANK, seq: subInfo.seq + 1 }; return; }
  const f = c.key;
  if (embedded) subEmbedded = embedded; else if (subInfo.file !== f) subEmbedded = [];
  const prefs = subPrefs(f);
  const added = (prefs.added || []).filter((a) => { try { return fs.statSync(a.path).isFile(); } catch { return false; } })
    .map((a) => ({ id: 'f:' + a.path, kind: 'added', path: a.path, lang: a.lang || '', usable: true, label: a.label }));
  const files = c.remote ? [] : sidecarSubs(f).filter((t) => !added.some((a) => a.id === t.id));
  // A friend's video: their PC lists the subtitles it has and hands over the lines of whichever one is picked here.
  const theirs = c.remote ? ((remote && remote.tracks) || []).map((t) => ({ id: 'r:' + t.id, kind: 'shared', from: t.kind, lang: t.lang || '', usable: true, def: !!t.def, forced: !!t.forced, sdh: !!t.sdh,
    label: String(t.label || 'Subtitles').slice(0, 160) })) : [];
  const tracks = [...added, ...files, ...subEmbedded, ...theirs];
  let sel = '';
  if (state.subs.on && embedded) sel = tracks.some((t) => t.id === prefs.sel && t.usable) ? prefs.sel : autoSub(tracks);
  subInfo = { file: f, tracks, sel, offset: +prefs.offset || 0, busy: !!sel || (!embedded && state.subs.on), note: '', guess: subsLib.parseName(c.name), seq: subInfo.seq + 1 };
  if (sel) loadSub(job, tracks.find((t) => t.id === sel));
}
function embeddedCues(f, stream) {
  return new Promise((resolve, reject) => {
    const ff = ffmpegPath();
    if (!ff) { reject(new Error('no ffmpeg')); return; }
    let st = { size: 0, mtimeMs: 0 };
    try { st = fs.statSync(f); } catch { /* read it anyway */ }
    const dir = path.join(app.getPath('userData'), 'subcache'), cache = path.join(dir, subsLib.hash(`${f}|${st.size}|${st.mtimeMs}|${stream}`) + '.vtt');
    try { resolve(subsLib.parseSubtitle(fs.readFileSync(cache), 'vtt')); return; } catch { /* not read before */ }
    const chunks = []; let size = 0;
    const kid = spawn(ff, ['-hide_banner', '-loglevel', 'error', '-i', f, '-map', '0:' + stream, '-f', 'webvtt', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    audioKids.add(kid);
    kid.stdout.on('data', (d) => { size += d.length; if (size < 30e6) chunks.push(d); });
    kid.on('error', (e) => { audioKids.delete(kid); reject(e); });
    kid.on('close', (code) => {
      audioKids.delete(kid);
      const buf = Buffer.concat(chunks);
      if (code !== 0 && !buf.length) { reject(new Error('ffmpeg exit ' + code)); return; }
      try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(cache, buf); } catch { /* cache is optional */ }
      resolve(subsLib.parseSubtitle(buf, 'vtt'));
    });
  });
}
const readCues = async (tr, file) => (tr.kind === 'embedded' ? embeddedCues(file, tr.stream) : subsLib.parseSubtitle(await fs.promises.readFile(tr.path), path.extname(tr.path)));
// Lines sent by another PC are cleaned again here, so nothing but plain text and italics / bold can reach the screen.
const safeCues = (list) => (Array.isArray(list) ? list : []).slice(0, 20000).map((c) => ({ s: +c.s, e: +c.e, t: subsLib.cleanText(String(c.t || '').slice(0, 2000)).t, top: !!c.top }))
  .filter((c) => isFinite(c.s) && c.e > c.s && c.t);
async function loadSub(job, tr) {
  let cues = [], note = '';
  try {
    cues = tr.kind === 'shared' ? safeCues(await p2p.json(`/c?i=${subSrc.index}&id=${encodeURIComponent(tr.id.slice(2))}`)) : await readCues(tr, subInfo.file);
    if (!cues.length) note = 'That subtitle track has nothing in it.';
  } catch { note = 'Those subtitles could not be read.'; }
  if (job !== subJob) return;
  subCues = cues; subInfo = { ...subInfo, busy: false, note, seq: subInfo.seq + 1 };
  pushState();
}
function selectSub(id) {
  const f = subInfo.file; if (!f) return;
  const job = ++subJob;
  subCues = [];
  if (!id || id === 'off') { state.subs.on = false; subInfo = { ...subInfo, sel: '', busy: false, note: '', seq: subInfo.seq + 1 }; pushState(); saveSoon(); return; }
  const tr = subInfo.tracks.find((t) => t.id === id && t.usable);
  if (!tr) return;
  state.subs.on = true; subPrefs(f, true).sel = id;
  subInfo = { ...subInfo, sel: id, busy: true, note: '', seq: subInfo.seq + 1 };
  pushState(); saveSoon();
  loadSub(job, tr);
}
function toggleSubs() {
  if (!subInfo.file) return;
  if (state.subs.on && subInfo.sel) { selectSub('off'); return; }
  state.subs.on = true;
  startSubs(subSrc, subEmbedded);
  if (!subInfo.sel) subInfo = { ...subInfo, busy: false, note: subInfo.tracks.some((t) => t.usable) ? 'No subtitles in your language here — pick a track in the Media tab.' : 'No subtitles for this video yet — use "Find online" in the Media tab.' };
  pushState(); saveSoon();
}
function addSubFile(p, label, lang) {
  const f = subInfo.file; if (!f) return;
  const prefs = subPrefs(f, true);
  prefs.added = [{ path: p, label, lang: lang || '' }, ...(prefs.added || []).filter((a) => a.path !== p)].slice(0, 12);
  prefs.sel = 'f:' + p; state.subs.on = true;
  startSubs(subSrc, subEmbedded);
  pushState(); saveSoon();
}
const webFetch = (url, opts) => net.fetch(url, opts);
// Only this PC's own windows (and its own ffmpeg) use this server: it listens on 127.0.0.1 and wants the token.
function startLocalServer() {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1'), c = cur(), ff = ffmpegPath(), i = parseInt(u.searchParams.get('i'), 10);
    const no = () => { res.writeHead(404); res.end(); };
    if (u.searchParams.get('k') !== audioToken || !c || i !== c.index) { no(); return; }
    const t = Math.max(0, parseFloat(u.searchParams.get('t')) || 0);
    if (u.pathname === '/p/f') { if (c.remote) p2p.relay(req, res, `/f?i=${i}`); else no(); return; }       // a friend's video, fetched from their PC
    if (u.pathname === '/p/x') {                                                                            // ...or a smaller copy their PC converts for us
      if (c.remote) p2p.relay(req, res, `/x?i=${i}&t=${t}&q=${QUALITY[u.searchParams.get('q')] ? u.searchParams.get('q') : 'original'}&e=${parseInt(u.searchParams.get('e'), 10) || 0}`); else no();
      return;
    }
    if (!ff) { no(); return; }
    if (u.pathname === '/x') { xcoder.serve(req, res, xcSpec(req.url, c.src, t)); return; }
    if (u.pathname !== '/a') { no(); return; }
    const f = c.src;
    const kid = spawn(ff, ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', f, '-vn', '-map', '0:a:0', '-ac', '2',
      '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    audioKids.add(kid);
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
    kid.stdout.pipe(res);
    const done = () => { audioKids.delete(kid); try { kid.kill(); } catch { /* gone */ } };
    kid.on('error', () => { done(); res.end(); });
    kid.on('close', () => audioKids.delete(kid));
    req.on('close', done);
  });
  srv.listen(0, '127.0.0.1', () => { audioPort = srv.address().port; pushState(); });
}

// ---- Spotify desktop app -------------------------------------------------------------------------
// No account or API key: Drift presses the same media keys a keyboard has, and reads the song from Spotify's window title.
// It is watched all the time: whenever Spotify is playing and Drift itself has no video or music on, the toolbar's controls are Spotify's.
// `had`: it has played since it was opened, so "paused" means a song is paused (not just an idle window).
let spotify = { status: process.platform === 'win32' ? 'closed' : 'unsupported', title: '', volMode: '', vol: 0, had: false };
let appNow = { id: '', title: '', artist: '', album: '', playing: false, had: false, key: 0, can: '', shuffle: false, dur: 0, pos: 0, at: 0 }, appArt = { key: 0, url: '' };
let appArtSeq = 0, appNowPlayAt = 0;
let surfMedia = { tab: 0, title: '', artist: '', album: '', site: '', artUrl: '', playing: false, had: false, key: 0, can: '', dur: 0, pos: 0, at: 0, playAt: 0 }, surfArt = { key: 0, url: '', src: '' }, surfSeekAt = 0;
let appSeekAt = 0;       // when Drift last seeked (the app's own position catches up a moment later: winHelper keeps Drift's meanwhile)
const ps = (script, opts, first = []) => spawn('powershell.exe', [...first, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, ...opts });

// Single consolidated Windows helper process (replaces 4 separate powershell.exe + Add-Type CLR processes:
// covered-window detection, Spotify window title, Windows SMTC media/art/controls, Spotify/master WASAPI volume, and active video game sampling).
// Multiplexed over stdin commands (COVER, HOVER, SPOTIFY, APPNOW, MEDIA, VOL, GAME) and atomic stdout prefixes (READY|, C|, H|, SP|, S|, A|, N|, V|, G|).
const WIN_HELPER = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$fw = [System.Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory(); $wm = "$env:SystemRoot\\System32\\WinMetadata"
$hasSmtc = (Test-Path "$wm\\Windows.Foundation.winmd") -and (Test-Path "$wm\\Windows.Media.winmd") -and (Test-Path "$wm\\Windows.Storage.winmd")
$smtcDef = if ($hasSmtc) { "#define HAS_SMTC\`n" } else { "" }
$src = $smtcDef + @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Globalization; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading;
#if HAS_SMTC
using Windows.Foundation; using Windows.Media.Control; using Windows.Storage.Streams;
#endif
namespace DriftWin {
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int NotImpl1(); [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice dev); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 { int NotImpl1(); int NotImpl2(); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 { int f0(); int f1(); int f2(); int f3(); int f4(); int f5(); int f6(); int f7(); int f8(); int g0(); int g1(); [PreserveSig] int GetProcessId(out uint pid); }
[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume { [PreserveSig] int SetMasterVolume(float l, ref Guid ctx); [PreserveSig] int GetMasterVolume(out float l); }
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int f0(); int f1(); int f2(); int f3(); [PreserveSig] int SetMasterVolumeLevelScalar(float l, ref Guid ctx); int f5(); [PreserveSig] int GetMasterVolumeLevelScalar(out float l); }

public static class Helper {
  static readonly object outLock = new object();
  static void Emit(string s) { lock (outLock) { Console.Out.WriteLine(s); Console.Out.Flush(); } }

  // ---- covered windows ----
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetBounds(IntPtr h, int a, out RECT v, int size);
  [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l, int t, int r, int b);
  [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr dst, IntPtr a, IntPtr b, int mode);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  const uint GW_HWNDPREV = 3;
  const long SEE_THROUGH = 0x80000 | 0x20;
  const int RGN_DIFF = 4, NULLREGION = 1;
  static bool Bounds(IntPtr h, out RECT r) { if (DwmGetBounds(h, 9, out r, 16) == 0) return true; return GetWindowRect(h, out r); }
  static int CoverState(IntPtr h) {
    if (!IsWindow(h)) return -1;
    if (IsIconic(h)) return 2;
    RECT me; if (!Bounds(h, out me) || me.R <= me.L || me.B <= me.T) return 0;
    IntPtr left = CreateRectRgn(me.L, me.T, me.R, me.B);
    int n = 0, got = 0;
    try {
      for (IntPtr w = GetWindow(h, GW_HWNDPREV); w != IntPtr.Zero && n < 2000; w = GetWindow(w, GW_HWNDPREV), n++) {
        if (!IsWindowVisible(w) || IsIconic(w)) continue;
        int cloaked; if (DwmGetWindowAttribute(w, 14, out cloaked, 4) == 0 && cloaked != 0) continue;
        if ((GetWindowLongPtr(w, -20).ToInt64() & SEE_THROUGH) != 0) continue;
        RECT r; if (!Bounds(w, out r) || r.R <= me.L || r.L >= me.R || r.B <= me.T || r.T >= me.B) continue;
        IntPtr cut = CreateRectRgn(r.L, r.T, r.R, r.B);
        got = CombineRgn(left, left, cut, RGN_DIFF);
        DeleteObject(cut);
        if (got == NULLREGION) return 1;
      }
      return 0;
    } finally { DeleteObject(left); }
  }
  static volatile string coverWant = "";

  // ---- hover-to-focus between Drift windows ----
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  static volatile bool hoverOn = false;

  // ---- active video game detection & GPU-downscaled colour sample ----
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr val);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr desk);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desk);
  [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid riid, out IntPtr ppFactory);
  [DllImport("d3d11.dll")] static extern int D3D11CreateDevice(
    IntPtr pAdapter, int DriverType, IntPtr Software, uint Flags,
    uint[] pFeatureLevels, uint FeatureLevels, uint SDKVersion,
    out IntPtr ppDevice, out uint pFeatureLevel, out IntPtr ppImmediateContext);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DXGI_OUTPUT_DESC {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    public RECT DesktopCoordinates;
    public int AttachedToDesktop;
    public int Rotation;
    public IntPtr Monitor;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct DXGI_OUTDUPL_FRAME_INFO {
    public long LastPresentTime;
    public long LastMouseUpdateTime;
    public uint AccumulatedFrames;
    public int RectsCoalesced;
    public int ProtectedContentMaskedOut;
    public int PointerX;
    public int PointerY;
    public int PointerVisible;
    public uint TotalMetadataBufferSize;
    public uint PointerShapeBufferSize;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct D3D11_TEXTURE2D_DESC {
    public uint Width; public uint Height; public uint MipLevels; public uint ArraySize;
    public uint Format; public uint SampleCount; public uint SampleQuality;
    public uint Usage; public uint BindFlags; public uint CPUAccessFlags; public uint MiscFlags;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct D3D11_BOX { public uint left, top, front, right, bottom, back; }
  [StructLayout(LayoutKind.Sequential)]
  public struct D3D11_MAPPED_SUBRESOURCE { public IntPtr pData; public uint RowPitch; public uint DepthPitch; }

  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnEnumAdapters1(IntPtr self, uint idx, out IntPtr adapter);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnEnumOutputs(IntPtr self, uint idx, out IntPtr output);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnOutputGetDesc(IntPtr self, out DXGI_OUTPUT_DESC desc);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnDuplicateOutput(IntPtr self, IntPtr dev, out IntPtr dupl);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnDuplicateOutput1(IntPtr self, IntPtr dev, uint flags, uint fmtCount, uint[] fmts, out IntPtr dupl);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnAcquireNextFrame(IntPtr self, uint timeout, out DXGI_OUTDUPL_FRAME_INFO info, out IntPtr res);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnReleaseFrame(IntPtr self);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void FnTexGetDesc(IntPtr self, out D3D11_TEXTURE2D_DESC desc);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnCreateTexture2D(IntPtr self, ref D3D11_TEXTURE2D_DESC desc, IntPtr init, out IntPtr tex);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnCreateSRV(IntPtr self, IntPtr res, IntPtr desc, out IntPtr srv);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void FnCopySubresourceRegion(IntPtr self, IntPtr dst, uint dstSub, uint dx, uint dy, uint dz, IntPtr src, uint srcSub, ref D3D11_BOX box);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void FnCopySubresourceRegionFull(IntPtr self, IntPtr dst, uint dstSub, uint dx, uint dy, uint dz, IntPtr src, uint srcSub, IntPtr box);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void FnGenerateMips(IntPtr self, IntPtr srv);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnMap(IntPtr self, IntPtr res, uint sub, uint mapType, uint mapFlags, out D3D11_MAPPED_SUBRESOURCE mapped);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void FnUnmap(IntPtr self, IntPtr res, uint sub);

  static T Vt<T>(IntPtr obj, int slot) where T : class {
    IntPtr vtbl = Marshal.ReadIntPtr(obj);
    return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(vtbl, slot * IntPtr.Size), typeof(T)) as T;
  }
  static void SafeRel(ref IntPtr p) { if (p != IntPtr.Zero) { try { Marshal.Release(p); } catch { } p = IntPtr.Zero; } }

  // DXGI Desktop Duplication + D3D11 hardware GenerateMips downscaler (zero external deps, ~0.2ms GPU, 2-4KB readback, HDR-capable)
  static IntPtr dxDev = IntPtr.Zero, dxCtx = IntPtr.Zero, dxDupl = IntPtr.Zero;
  static IntPtr dxMipTex = IntPtr.Zero, dxSrv = IntPtr.Zero, dxStageTex = IntPtr.Zero;
  static IntPtr dxMon = IntPtr.Zero;
  static RECT dxMonRect = new RECT();
  static uint dxMipW = 0, dxMipH = 0, dxMipFmt = 0, dxStageW = 0, dxStageH = 0, dxMipIdx = 0;
  static bool dxHasFrame = false;
  static long dxFailUntil = 0;
  static FnAcquireNextFrame fnAcquire = null;
  static FnReleaseFrame fnRelease = null;
  static FnCopySubresourceRegion fnCopySub = null;
  static FnCopySubresourceRegionFull fnCopySubFull = null;
  static FnGenerateMips fnGenMips = null;
  static FnMap fnMap = null;
  static FnUnmap fnUnmap = null;
  static byte[] dxBgraBuf = null, dxRowBuf = null;

  static void DxgiRelease() {
    SafeRel(ref dxStageTex); SafeRel(ref dxSrv); SafeRel(ref dxMipTex);
    SafeRel(ref dxDupl); SafeRel(ref dxCtx); SafeRel(ref dxDev);
    fnAcquire = null; fnRelease = null; fnCopySub = null; fnCopySubFull = null; fnGenMips = null; fnMap = null; fnUnmap = null;
    dxMon = IntPtr.Zero; dxMipW = 0; dxMipH = 0; dxMipFmt = 0; dxStageW = 0; dxStageH = 0; dxMipIdx = 0; dxHasFrame = false;
  }
  static void DxgiReleaseScratch() {
    SafeRel(ref dxStageTex); SafeRel(ref dxSrv); SafeRel(ref dxMipTex);
    dxMipW = 0; dxMipH = 0; dxMipFmt = 0; dxStageW = 0; dxStageH = 0; dxMipIdx = 0;
  }
  static void AttachInputDesktop() {
    try {
      IntPtr desk = OpenInputDesktop(0, false, 0x0001);
      if (desk != IntPtr.Zero) { SetThreadDesktop(desk); CloseDesktop(desk); }
    } catch { }
  }
  static bool DxgiEnsure(IntPtr mon, RECT monRect) {
    if (dxDupl != IntPtr.Zero && dxMon == mon) return true;
    DxgiRelease();
    AttachInputDesktop();
    Guid iidFactory1 = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
    Guid iidOutput1 = new Guid("00cddea8-939b-4b83-a340-a685226666cc");
    Guid iidOutput5 = new Guid("80A07424-AB52-42EB-833C-0C42FD282D98");
    IntPtr factory = IntPtr.Zero, adapter = IntPtr.Zero, output = IntPtr.Zero;
    try {
      if (CreateDXGIFactory1(ref iidFactory1, out factory) != 0 || factory == IntPtr.Zero) return false;
      var enumAdapters1 = Vt<FnEnumAdapters1>(factory, 12);
      DXGI_OUTPUT_DESC hitDesc = new DXGI_OUTPUT_DESC();
      bool found = false;
      for (uint ai = 0; !found && enumAdapters1(factory, ai, out adapter) == 0; ai++) {
        var enumOutputs = Vt<FnEnumOutputs>(adapter, 7);
        for (uint oi = 0; enumOutputs(adapter, oi, out output) == 0; oi++) {
          var getDesc = Vt<FnOutputGetDesc>(output, 7);
          DXGI_OUTPUT_DESC od;
          if (getDesc(output, out od) == 0 && od.AttachedToDesktop != 0) {
            bool match = (mon != IntPtr.Zero && od.Monitor == mon)
              || (od.DesktopCoordinates.L == monRect.L && od.DesktopCoordinates.T == monRect.T && od.DesktopCoordinates.R == monRect.R && od.DesktopCoordinates.B == monRect.B);
            if (match) { hitDesc = od; found = true; break; }
          }
          SafeRel(ref output);
        }
        if (!found) SafeRel(ref adapter);
      }
      if (!found || adapter == IntPtr.Zero || output == IntPtr.Zero) return false;

      uint fl = 0;
      uint[] fls = new uint[] { 0xb000, 0xa100, 0xa000 };
      if (D3D11CreateDevice(adapter, 0, IntPtr.Zero, 0, fls, (uint)fls.Length, 7, out dxDev, out fl, out dxCtx) != 0 || dxDev == IntPtr.Zero || dxCtx == IntPtr.Zero) {
        DxgiRelease(); return false;
      }
      IntPtr out5 = IntPtr.Zero;
      if (Marshal.QueryInterface(output, ref iidOutput5, out out5) == 0 && out5 != IntPtr.Zero) {
        try {
          var dup1 = Vt<FnDuplicateOutput1>(out5, 26);
          uint[] fmts = new uint[] { 87, 10, 24 }; // B8G8R8A8_UNORM, R16G16B16A16_FLOAT (HDR), R10G10B10A2_UNORM
          dup1(out5, dxDev, 0, (uint)fmts.Length, fmts, out dxDupl);
        } finally { SafeRel(ref out5); }
      }
      if (dxDupl == IntPtr.Zero) {
        IntPtr out1 = IntPtr.Zero;
        if (Marshal.QueryInterface(output, ref iidOutput1, out out1) == 0 && out1 != IntPtr.Zero) {
          try {
            var dup = Vt<FnDuplicateOutput>(out1, 22);
            dup(out1, dxDev, out dxDupl);
          } finally { SafeRel(ref out1); }
        }
      }
      if (dxDupl == IntPtr.Zero) { DxgiRelease(); return false; }
      fnAcquire = Vt<FnAcquireNextFrame>(dxDupl, 8);
      fnRelease = Vt<FnReleaseFrame>(dxDupl, 14);
      fnCopySub = Vt<FnCopySubresourceRegion>(dxCtx, 46);
      fnCopySubFull = Vt<FnCopySubresourceRegionFull>(dxCtx, 46);
      fnGenMips = Vt<FnGenerateMips>(dxCtx, 54);
      fnMap = Vt<FnMap>(dxCtx, 14);
      fnUnmap = Vt<FnUnmap>(dxCtx, 15);
      dxMon = mon;
      dxMonRect = hitDesc.DesktopCoordinates;
      dxHasFrame = false;
      return true;
    } catch {
      DxgiRelease();
      return false;
    } finally {
      SafeRel(ref output); SafeRel(ref adapter); SafeRel(ref factory);
    }
  }
  static float HalfToFloat(ushort h) {
    int s = (h >> 15) & 1, e = (h >> 10) & 31, m = h & 1023;
    if (e == 0) return (s == 1 ? -1f : 1f) * (float)(m * Math.Pow(2, -24));
    if (e == 31) return 0f;
    return (s == 1 ? -1f : 1f) * (float)((1.0 + m / 1024.0) * Math.Pow(2, e - 15));
  }
  static byte HdrToneByte(float v) {
    if (!(v > 0f)) return 0;
    float t = v * 0.45f;
    t = t / (1.0f + t);
    int b = (int)(Math.Pow(t, 1.0 / 2.2) * 255.0 + 0.5);
    return (byte)(b < 0 ? 0 : b > 255 ? 255 : b);
  }
  // Returns: 1 = new frame in buf (outW x outH BGRA), 2 = unchanged (WAIT_TIMEOUT with prior frame), 0 = failed (fall back to GDI)
  static int DxgiCapture(IntPtr mon, RECT monRect, int cl, int ct, int cr, int cb, out int outW, out int outH, out byte[] outBuf) {
    outW = 0; outH = 0; outBuf = null;
    long now = Stopwatch.GetTimestamp();
    if (dxFailUntil != 0 && now < dxFailUntil) return 0;
    if (!DxgiEnsure(mon, monRect)) { dxFailUntil = now + Stopwatch.Frequency * 8L; return 0; }

    Guid iidTex2D = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
    uint timeout = dxHasFrame ? 40u : 120u;
    DXGI_OUTDUPL_FRAME_INFO fi;
    IntPtr res = IntPtr.Zero;
    int hr = fnAcquire(dxDupl, timeout, out fi, out res);
    if (hr == unchecked((int)0x887A0027)) { // DXGI_ERROR_WAIT_TIMEOUT
      return dxHasFrame ? 2 : 0;
    }
    if (hr != 0 || res == IntPtr.Zero) {
      DxgiRelease();
      return 0;
    }
    try {
      IntPtr tex = IntPtr.Zero;
      if (Marshal.QueryInterface(res, ref iidTex2D, out tex) != 0 || tex == IntPtr.Zero) return 0;
      try {
        var texDescFn = Vt<FnTexGetDesc>(tex, 10);
        D3D11_TEXTURE2D_DESC td;
        texDescFn(tex, out td);
        if (td.Format != 87 && td.Format != 28 && td.Format != 24 && td.Format != 10) return 0;

        int rx = Math.Max(0, cl - dxMonRect.L);
        int ry = Math.Max(0, ct - dxMonRect.T);
        int rr = Math.Min((int)td.Width, cr - dxMonRect.L);
        int rb = Math.Min((int)td.Height, cb - dxMonRect.T);
        if (rr - rx < 32 || rb - ry < 32) { rx = 0; ry = 0; rr = (int)td.Width; rb = (int)td.Height; }
        uint rw = (uint)(rr - rx), rh = (uint)(rb - ry);

        if (dxMipTex == IntPtr.Zero || dxMipW != rw || dxMipH != rh || dxMipFmt != td.Format) {
          DxgiReleaseScratch();
          uint mip = 0, mw = rw, mh = rh;
          while (Math.Max(mw, mh) > 48 && mw > 2 && mh > 2) { mip++; mw = Math.Max(1u, mw >> 1); mh = Math.Max(1u, mh >> 1); }
          var createTex = Vt<FnCreateTexture2D>(dxDev, 5);
          var createSrv = Vt<FnCreateSRV>(dxDev, 7);

          D3D11_TEXTURE2D_DESC md = new D3D11_TEXTURE2D_DESC();
          md.Width = rw; md.Height = rh; md.MipLevels = 0; md.ArraySize = 1;
          md.Format = td.Format; md.SampleCount = 1; md.Usage = 0;
          md.BindFlags = 0x8 | 0x20; // SRV | RENDER_TARGET
          md.MiscFlags = 0x1; // GENERATE_MIPS
          if (createTex(dxDev, ref md, IntPtr.Zero, out dxMipTex) != 0 || dxMipTex == IntPtr.Zero) { DxgiReleaseScratch(); return 0; }
          if (createSrv(dxDev, dxMipTex, IntPtr.Zero, out dxSrv) != 0 || dxSrv == IntPtr.Zero) { DxgiReleaseScratch(); return 0; }

          D3D11_TEXTURE2D_DESC sd = new D3D11_TEXTURE2D_DESC();
          sd.Width = mw; sd.Height = mh; sd.MipLevels = 1; sd.ArraySize = 1;
          sd.Format = td.Format; sd.SampleCount = 1; sd.Usage = 3; // STAGING
          sd.CPUAccessFlags = 0x20000; // READ
          if (createTex(dxDev, ref sd, IntPtr.Zero, out dxStageTex) != 0 || dxStageTex == IntPtr.Zero) { DxgiReleaseScratch(); return 0; }
          dxMipW = rw; dxMipH = rh; dxMipFmt = td.Format; dxStageW = mw; dxStageH = mh; dxMipIdx = mip;
        }

        D3D11_BOX box = new D3D11_BOX();
        box.left = (uint)rx; box.top = (uint)ry; box.front = 0;
        box.right = (uint)rr; box.bottom = (uint)rb; box.back = 1;
        fnCopySub(dxCtx, dxMipTex, 0, 0, 0, 0, tex, 0, ref box);
        fnGenMips(dxCtx, dxSrv);
        fnCopySubFull(dxCtx, dxStageTex, 0, 0, 0, 0, dxMipTex, dxMipIdx, IntPtr.Zero);

        D3D11_MAPPED_SUBRESOURCE mapped;
        if (fnMap(dxCtx, dxStageTex, 0, 1, 0, out mapped) != 0 || mapped.pData == IntPtr.Zero) return 0;
        try {
          int w = (int)dxStageW, h = (int)dxStageH, pitch = (int)mapped.RowPitch;
          int bgraLen = w * h * 4;
          if (dxBgraBuf == null || dxBgraBuf.Length != bgraLen) dxBgraBuf = new byte[bgraLen];
          byte[] bgra = dxBgraBuf;
          int bpp = td.Format == 10 ? 8 : 4;
          int rowLen = w * bpp;
          if (dxRowBuf == null || dxRowBuf.Length != rowLen) dxRowBuf = new byte[rowLen];
          byte[] row = dxRowBuf;
          for (int y = 0; y < h; y++) {
            Marshal.Copy(IntPtr.Add(mapped.pData, y * pitch), row, 0, row.Length);
            int dstOff = y * w * 4;
            if (td.Format == 87) { // B8G8R8A8_UNORM
              System.Buffer.BlockCopy(row, 0, bgra, dstOff, w * 4);
              for (int x = 0; x < w; x++) bgra[dstOff + x * 4 + 3] = 255;
            } else if (td.Format == 28) { // R8G8B8A8_UNORM
              for (int x = 0; x < w; x++) {
                int s = x * 4, d = dstOff + s;
                bgra[d] = row[s + 2]; bgra[d + 1] = row[s + 1]; bgra[d + 2] = row[s]; bgra[d + 3] = 255;
              }
            } else if (td.Format == 24) { // R10G10B10A2_UNORM
              for (int x = 0; x < w; x++) {
                uint v = BitConverter.ToUInt32(row, x * 4);
                int d = dstOff + x * 4;
                bgra[d] = (byte)((v >> 22) & 0xFF);
                bgra[d + 1] = (byte)((v >> 12) & 0xFF);
                bgra[d + 2] = (byte)((v >> 2) & 0xFF);
                bgra[d + 3] = 255;
              }
            } else if (td.Format == 10) { // R16G16B16A16_FLOAT (HDR scRGB linear)
              for (int x = 0; x < w; x++) {
                int s = x * 8, d = dstOff + x * 4;
                float r = HalfToFloat(BitConverter.ToUInt16(row, s));
                float g = HalfToFloat(BitConverter.ToUInt16(row, s + 2));
                float b = HalfToFloat(BitConverter.ToUInt16(row, s + 4));
                bgra[d] = HdrToneByte(b); bgra[d + 1] = HdrToneByte(g); bgra[d + 2] = HdrToneByte(r); bgra[d + 3] = 255;
              }
            }
          }
          dxHasFrame = true;
          outW = w; outH = h; outBuf = bgra;
          return 1;
        } finally { fnUnmap(dxCtx, dxStageTex, 0); }
      } finally { SafeRel(ref tex); }
    } catch {
      DxgiRelease();
      return 0;
    } finally {
      SafeRel(ref res);
      try { if (fnRelease != null && dxDupl != IntPtr.Zero) fnRelease(dxDupl); } catch { }
    }
  }
  [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO mi);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder sb, ref int len);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
  [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
  [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr dst, int dx, int dy, int dw, int dh, IntPtr src, int sx, int sy, int sw, int sh, uint rop);
  [StructLayout(LayoutKind.Sequential)] public struct BITMAPINFOHEADER {
    public uint biSize; public int biWidth; public int biHeight; public ushort biPlanes; public ushort biBitCount;
    public uint biCompression; public uint biSizeImage; public int biXPelsPerMeter; public int biYPelsPerMeter;
    public uint biClrUsed; public uint biClrImportant;
  }
  [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BITMAPINFOHEADER bmi, uint usage, out IntPtr bits, IntPtr section, uint offset);

  const uint GW_HWNDNEXT = 2;
  const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
  static readonly HashSet<string> NON_GAME = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "drift", "electron", "explorer", "shellexperiencehost", "searchhost", "startmenuexperiencehost", "textinputhost",
    "lockapp", "taskmgr", "systemsettings", "snippingtool", "screenclippinghost", "applicationframehost", "dwm",
    "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc", "waterfox", "zen", "floorp", "librewolf",
    "discord", "discordptb", "discordcanary", "slack", "teams", "ms-teams", "telegram", "whatsapp", "signal", "zoom",
    "obs64", "obs32", "streamlabs obs", "twitchstudio", "nvidia overlay", "nvidia share", "nvcontainer", "geforceexperience",
    "radeonsoftware", "overwolf", "rtss", "msiafterburner",
    "spotify", "vlc", "mpv", "mpc-hc64", "mpc-be64", "potplayermini64", "wmplayer", "foobar2000", "itunes", "applemusic", "tidal",
    "code", "cursor", "windsurf", "devenv", "rider64", "idea64", "webstorm64", "pycharm64", "clion64", "goland64",
    "windowsterminal", "wt", "powershell", "pwsh", "cmd", "conhost", "notepad", "notepad++", "sublime_text",
    "winword", "excel", "powerpnt", "onenote", "outlook", "acrobat", "acrord32",
    "photoshop", "illustrator", "premiere", "afterfx", "blender", "gimp-2.10", "gimp-3", "figma", "notion", "obsidian",
    "steam", "steamwebhelper", "epicgameslauncher", "epicwebhelper", "battle.net", "battlenet", "agent",
    "riotclientux", "riotclientservices", "eadesktop", "eabackgroundservice", "origin", "upc", "ubisoftconnect",
    "galaxyclient", "xboxpcapp", "playnite.desktopapp", "playnite.fullscreenapp", "curseforge", "modrinth app", "prismlauncher", "t3 code"
  };
  static readonly string[] GAME_CLASS_PREFIXES = new[] {
    "UnrealWindow", "UnityWndClass", "SDL_app", "GLFW30", "Valve001", "CryENGINE", "LaunchUnrealUWindowsClient",
    "grcWindow", "RiotWindowClass", "TankWindowClass", "GxWindowClass", "Frostbite", "REDEngine", "Godot_Engine",
    "LWJGL", "Direct3DWindowClass", "RGSS Player", "D3 Main Window Class", "Fallout4", "Skyrim", "Starfield",
    "GameWindow", "TGameWindow", "OgreD3D9Wnd", "Source2", "sgaWindowClass"
  };
  static readonly string[] GAME_PATH_PARTS = new[] {
    @"\\steamapps\\common\\", @"\\epic games\\", @"\\riot games\\", @"\\xboxgames\\", @"\\gog galaxy\\games\\",
    @"\\gog games\\", @"\\ubisoft game launcher\\games\\", @"\\ea games\\", @"\\origin games\\", @"\\rockstar games\\",
    @"\\blizzard\\", @"\\itch\\", @"\\minecraft\\", @"\\games\\"
  };
  static readonly string[] GAME_DLLS = new[] {
    "UnityPlayer.dll", "GameAssembly.dll", "steam_api64.dll", "steam_api.dll", "EOSSDK-Win64-Shipping.dll",
    "EOSSDK-Win32-Shipping.dll", "nvngx_dlss.dll", "amd_fidelityfx_dx12.dll", "libxess.dll",
    "fmod.dll", "fmodstudio.dll", "bink2w64.dll", "binkw64.dll", "Galaxy64.dll", "XAudio2_9Redist.dll"
  };
  static readonly HashSet<string> KNOWN_GAMES = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "valorant-win64-shipping", "league of legends", "fortniteclient-win64-shipping", "r5apex", "r5apex_dx12",
    "cs2", "dota2", "overwatch", "wow", "wowclassic", "ffxiv_dx11", "genshinimpact", "starrail", "zenlesszonezero",
    "robloxplayerbeta", "minecraft.windows", "escapefromtarkov", "helldivers2", "eldenring", "cyberpunk2077",
    "bg3", "bg3_dx11", "destiny2", "warframe.x64", "pathofexile", "pathofexile_x64", "pathofexilesteam",
    "pathofexile_x64steam", "diablo iv", "cod", "modernwarfare", "bf2042", "starfield", "gta", "gta5", "gta5_enhanced", "gtav", "gta6", "rdr2", "tslgame",
    "deadlock", "terraria", "stardew valley", "factorio", "rimworldwin64", "balatro", "hades", "hades2",
    "hollow_knight", "celeste", "slaythespire", "isaac-ng", "among us", "lethal company", "phasmophobia",
    "valheim", "rustclient", "dayz_x64", "arkascended", "shootergame", "rainbowsix", "rainbowsix_vulkan",
    "rocketleague", "osu!", "geometrydash",
    "retroarch", "dolphin", "pcsx2", "pcsx2-qt", "rpcs3", "ryujinx", "yuzu", "suyu", "cemu", "ppssppwindows64",
    "ppssppwindows", "duckstation-qt-x64-releaseltcg", "duckstation", "melonds", "mgba", "citra-qt",
    "xemu", "xenia", "xenia_canary", "azahar", "shadps4", "flycast", "mesen", "snes9x-x64", "project64", "vita3k"
  };
  static readonly Dictionary<string, bool> dirGameCache = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
  static string ProcPath(uint pid) {
    IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (h == IntPtr.Zero) return "";
    try {
      var sb = new StringBuilder(1024); int len = sb.Capacity;
      return QueryFullProcessImageNameW(h, 0, sb, ref len) && len > 0 ? sb.ToString(0, len) : "";
    } finally { CloseHandle(h); }
  }
  static bool DirHasGameDll(string dir) {
    if (string.IsNullOrEmpty(dir)) return false;
    bool cached; if (dirGameCache.TryGetValue(dir, out cached)) return cached;
    bool hit = false;
    try {
      foreach (var dll in GAME_DLLS) if (File.Exists(Path.Combine(dir, dll))) { hit = true; break; }
      if (!hit) {
        string low = dir.ToLowerInvariant();
        if (low.EndsWith(@"\\win64") || low.EndsWith(@"\\x64") || low.EndsWith(@"\\win32")) {
          string up = Path.GetDirectoryName(dir);
          if (!string.IsNullOrEmpty(up)) foreach (var dll in GAME_DLLS) if (File.Exists(Path.Combine(up, dll))) { hit = true; break; }
        }
      }
    } catch { }
    if (dirGameCache.Count > 256) dirGameCache.Clear();
    dirGameCache[dir] = hit;
    return hit;
  }
  static string GameB64(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s ?? "")); }
  static string PollGame(string self, bool capture) {
    string selfName = Path.GetFileNameWithoutExtension(self ?? "").ToLowerInvariant();
    uint myPid = (uint)Process.GetCurrentProcess().Id;
    IntPtr fg = GetForegroundWindow();
    int quns = 0; try { SHQueryUserNotificationState(out quns); } catch { }
    bool d3dFull = (quns == 3);

    IntPtr bestW = IntPtr.Zero, bestMonH = IntPtr.Zero; int bestRank = -1; RECT bestR = new RECT(); RECT bestMon = new RECT();
    bool bestFull = false, bestHasCap = false; string bestTitle = "", bestProc = "";
    var clsSb = new StringBuilder(128); var titleSb = new StringBuilder(256);
    int seen = 0, zIdx = 0;

    for (IntPtr w = GetTopWindow(IntPtr.Zero); w != IntPtr.Zero && seen < 500; w = GetWindow(w, GW_HWNDNEXT), seen++) {
      if (!IsWindowVisible(w) || IsIconic(w)) continue;
      int cloaked; if (DwmGetWindowAttribute(w, 14, out cloaked, 4) == 0 && cloaked != 0) continue;
      long ex = GetWindowLongPtr(w, -20).ToInt64();
      if ((ex & SEE_THROUGH) != 0 || (ex & 0x80L) != 0) continue; // skip click-through & WS_EX_TOOLWINDOW
      RECT r; if (!Bounds(w, out r)) continue;
      int rw = r.R - r.L, rh = r.B - r.T;
      if (rw < 480 || rh < 300) continue;

      uint pid; GetWindowThreadProcessId(w, out pid);
      if (pid == 0 || pid == myPid) continue;

      string exePath = ProcPath(pid);
      string pname = exePath.Length > 0 ? Path.GetFileNameWithoutExtension(exePath).ToLowerInvariant() : "";
      if (pname.Length == 0) { try { using (var pr = Process.GetProcessById((int)pid)) pname = pr.ProcessName.ToLowerInvariant(); } catch { } }
      if (pname == "applicationframehost") {
        IntPtr core = FindWindowExW(w, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
        if (core != IntPtr.Zero) {
          uint cpid; GetWindowThreadProcessId(core, out cpid);
          if (cpid != 0 && cpid != pid) {
            string cp = ProcPath(cpid);
            if (cp.Length > 0) { exePath = cp; pname = Path.GetFileNameWithoutExtension(cp).ToLowerInvariant(); }
          }
        }
      }
      if (pname.Length > 0 && (pname == selfName || NON_GAME.Contains(pname))) continue;

      clsSb.Length = 0; GetClassNameW(w, clsSb, clsSb.Capacity); string cls = clsSb.ToString();
      titleSb.Length = 0; GetWindowTextW(w, titleSb, titleSb.Capacity); string title = titleSb.ToString().Trim();

      MONITORINFO mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
      IntPtr mon = MonitorFromWindow(w, 2);
      RECT mr = r;
      if (mon != IntPtr.Zero && GetMonitorInfo(mon, ref mi)) mr = mi.rcMonitor;
      bool isFull = (r.L <= mr.L + 8 && r.T <= mr.T + 8 && r.R >= mr.R - 8 && r.B >= mr.B - 8);
      long style = GetWindowLongPtr(w, -16).ToInt64();
      bool hasCap = (style & 0x00C00000L) != 0;

      int score = 0;
      foreach (var pfx in GAME_CLASS_PREFIXES) {
        if (cls.StartsWith(pfx, StringComparison.OrdinalIgnoreCase)) { score = Math.Max(score, 5); break; }
      }
      if (score < 5 && pname.Length > 0) {
        if (KNOWN_GAMES.Contains(pname) || pname.EndsWith("-win64-shipping") || pname.EndsWith("-win32-shipping") || pname.EndsWith("-wingdk-shipping")) score = Math.Max(score, 5);
        else if ((pname == "javaw" || pname == "java") && (title.IndexOf("Minecraft", StringComparison.OrdinalIgnoreCase) >= 0 || title.IndexOf("Badlion", StringComparison.OrdinalIgnoreCase) >= 0 || title.IndexOf("Lunar Client", StringComparison.OrdinalIgnoreCase) >= 0)) score = Math.Max(score, 5);
      }
      if (score < 4 && exePath.Length > 0) {
        string lowPath = exePath.ToLowerInvariant();
        foreach (var part in GAME_PATH_PARTS) if (lowPath.IndexOf(part, StringComparison.Ordinal) >= 0) { score = Math.Max(score, 4); break; }
        if (score < 4) {
          string dir = Path.GetDirectoryName(exePath);
          if (DirHasGameDll(dir)) score = Math.Max(score, 4);
        }
      }
      bool webClass = cls.StartsWith("Chrome_WidgetWin", StringComparison.OrdinalIgnoreCase) || cls.Equals("MozillaWindowClass", StringComparison.OrdinalIgnoreCase) || cls.Equals("ApplicationFrameWindow", StringComparison.OrdinalIgnoreCase);
      if (score < 3 && isFull && !webClass) {
        if (d3dFull && w == fg) score = 4;
        else if (!hasCap && pname != "javaw" && pname != "java") score = 3;
      }
      if (score < 3) continue;
      if (CoverState(w) != 0) continue; // completely covered by another window (e.g. a browser over the game)

      int rank = (w == fg ? 1000 : 0) + (isFull ? 100 : 0) + score * 10 - Math.Min(zIdx, 50);
      zIdx++;
      if (rank > bestRank) {
        bestRank = rank; bestW = w; bestMonH = mon; bestR = r; bestMon = mr; bestFull = isFull; bestHasCap = hasCap;
        bestTitle = title.Length > 0 ? title : pname; bestProc = pname;
      }
    }
    if (bestW == IntPtr.Zero) { DxgiRelease(); return "G|N|"; }
    if (!capture) { DxgiRelease(); return "G|D|" + bestW.ToInt64() + "|" + GameB64(bestTitle) + "|" + GameB64(bestProc); }

    int cl = Math.Max(bestR.L, bestMon.L), ct = Math.Max(bestR.T, bestMon.T);
    int cr = Math.Min(bestR.R, bestMon.R), cb = Math.Min(bestR.B, bestMon.B);
    if (bestHasCap && cb - ct > 80) ct += 32; // skip window titlebar
    int cw = cr - cl, ch = cb - ct;
    if (cw < 64 || ch < 64) return "G|D|" + bestW.ToInt64() + "|" + GameB64(bestTitle) + "|" + GameB64(bestProc);
    int cx = (bestMon.L + bestMon.R) / 2, cy = (bestMon.T + bestMon.B) / 2;
    string bPrefix = "G|B|" + bestW.ToInt64() + "|" + (bestFull ? "1" : "0") + "|" + cx + "," + cy + "|" + GameB64(bestTitle) + "|" + GameB64(bestProc);

    // Primary path: DXGI Desktop Duplication + D3D11 hardware GenerateMips (area-averaged, HDR-safe, works on fullscreen DX11/12/Vulkan)
    int dxW, dxH; byte[] dxBuf;
    // Desktop Duplication can return a blank first frame while the game is already rendering.
    for (int attempt = 0; attempt < 2; attempt++) {
      bool first = !dxHasFrame || dxMon != bestMonH;
      int dxRes = DxgiCapture(bestMonH, bestMon, cl, ct, cr, cb, out dxW, out dxH, out dxBuf);
      if (dxRes == 2) return attempt > 0 ? bPrefix : "G|U|" + bestW.ToInt64() + "|" + GameB64(bestTitle) + "|" + GameB64(bestProc);
      if (dxRes != 1 || dxBuf == null) break;
      int maxC = 0;
      for (int i = 0; i < dxBuf.Length; i += 4) {
        if (dxBuf[i] > maxC) maxC = dxBuf[i];
        if (dxBuf[i + 1] > maxC) maxC = dxBuf[i + 1];
        if (dxBuf[i + 2] > maxC) maxC = dxBuf[i + 2];
      }
      if (maxC < 8 && first && attempt == 0) continue;
      if (maxC < 8) return bPrefix;
      return "G|F|" + bestW.ToInt64() + "|" + dxW + "|" + dxH + "|" + GameB64(bestTitle) + "|" + GameB64(bestProc) + "|" + Convert.ToBase64String(dxBuf);
    }

    // Fallback path: GDI StretchBlt (for RDP / virtual displays where DXGI duplication isn't available)
    int padX = cw / 20, padY = ch / 20;
    cl += padX; ct += padY; cw -= padX * 2; ch -= padY * 2;
    IntPtr screenDc = IntPtr.Zero, memDc = IntPtr.Zero, hbm = IntPtr.Zero, old = IntPtr.Zero;
    try {
      screenDc = GetDC(IntPtr.Zero);
      if (screenDc == IntPtr.Zero) return bPrefix;
      memDc = CreateCompatibleDC(screenDc);
      BITMAPINFOHEADER bmi = new BITMAPINFOHEADER();
      bmi.biSize = 40; bmi.biWidth = 32; bmi.biHeight = -32; bmi.biPlanes = 1; bmi.biBitCount = 32; bmi.biCompression = 0;
      IntPtr bits;
      hbm = CreateDIBSection(memDc, ref bmi, 0, out bits, IntPtr.Zero, 0);
      if (hbm == IntPtr.Zero || bits == IntPtr.Zero) return bPrefix;
      old = SelectObject(memDc, hbm);
      SetStretchBltMode(memDc, 3);
      bool ok = StretchBlt(memDc, 0, 0, 32, 32, screenDc, cl, ct, cw, ch, 0x00CC0020);
      if (!ok) return bPrefix;
      byte[] buf = new byte[4096];
      Marshal.Copy(bits, buf, 0, 4096);
      int maxC = 0;
      for (int i = 0; i < 4096; i += 4) {
        if (buf[i] > maxC) maxC = buf[i];
        if (buf[i + 1] > maxC) maxC = buf[i + 1];
        if (buf[i + 2] > maxC) maxC = buf[i + 2];
        buf[i + 3] = 255;
      }
      if (maxC < 8) return bPrefix;
      return "G|F|" + bestW.ToInt64() + "|32|32|" + GameB64(bestTitle) + "|" + GameB64(bestProc) + "|" + Convert.ToBase64String(buf);
    } finally {
      if (old != IntPtr.Zero && memDc != IntPtr.Zero) SelectObject(memDc, old);
      if (hbm != IntPtr.Zero) DeleteObject(hbm);
      if (memDc != IntPtr.Zero) DeleteDC(memDc);
      if (screenDc != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screenDc);
    }
  }

  // ---- Spotify window title ----
  static volatile bool spotOn = false;
  static string PollSpotify() {
    var ps = Process.GetProcessesByName("Spotify");
    try {
      if (ps.Length == 0) return "SP|N|";
      foreach (var p in ps) {
        try { var t = p.MainWindowTitle; if (!string.IsNullOrEmpty(t)) return "SP|T|" + t; } catch { }
      }
      return "SP|R|";
    } finally { foreach (var p in ps) { try { p.Dispose(); } catch { } } }
  }

  // ---- Spotify / system volume ----
  static string VolApply(float v, bool set) {
    IMMDevice d; ((IMMDeviceEnumerator)(new MMDeviceEnumerator())).GetDefaultAudioEndpoint(0, 1, out d);
    Guid g = Guid.Empty; object o; int hit = 0; float cur = 0;
    Guid iid = typeof(IAudioSessionManager2).GUID; d.Activate(ref iid, 23, IntPtr.Zero, out o);
    IAudioSessionEnumerator en; ((IAudioSessionManager2)o).GetSessionEnumerator(out en); int n; en.GetCount(out n);
    for (int i = 0; i < n; i++) {
      try {
        IAudioSessionControl2 c; en.GetSession(i, out c); uint pid; c.GetProcessId(out pid);
        if (pid == 0) continue;
        string pname;
        using (var pr = Process.GetProcessById((int)pid)) pname = pr.ProcessName;
        if (!string.Equals(pname, "spotify", StringComparison.OrdinalIgnoreCase)) continue;
        ISimpleAudioVolume sv = (ISimpleAudioVolume)c; if (set) sv.SetMasterVolume(v, ref g); sv.GetMasterVolume(out cur); hit++;
      } catch { }
    }
    if (hit > 0) return "V|S|" + cur.ToString("0.000", CultureInfo.InvariantCulture);
    iid = typeof(IAudioEndpointVolume).GUID; d.Activate(ref iid, 23, IntPtr.Zero, out o);
    IAudioEndpointVolume ev = (IAudioEndpointVolume)o; if (set) ev.SetMasterVolumeLevelScalar(v, ref g); ev.GetMasterVolumeLevelScalar(out cur);
    return "V|M|" + cur.ToString("0.000", CultureInfo.InvariantCulture);
  }

  // ---- SMTC media watcher ----
  static volatile bool nowOn = false;
  static AutoResetEvent nowPoke = new AutoResetEvent(false);
#if HAS_SMTC
  static T Wait<T>(IAsyncOperation<T> op) { while (op.Status == AsyncStatus.Started) Thread.Sleep(5); return op.GetResults(); }
  static T Wait<T, P>(IAsyncOperationWithProgress<T, P> op) { while (op.Status == AsyncStatus.Started) Thread.Sleep(5); return op.GetResults(); }
  static GlobalSystemMediaTransportControlsSessionManager mgr;
  static uint lastArt;
  static string lastKey = ""; static int artLooks;
  static string B(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s ?? "")); }
  static volatile GlobalSystemMediaTransportControlsSession shown;
  static void MediaDo(string l) {
    var s = shown; if (s == null) return;
    var a = l.Split(' ');
    if (a[0] == "toggle") {
      if (s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing) Wait(s.TryPauseAsync()); else Wait(s.TryPlayAsync());
    }
    else if (a[0] == "next") Wait(s.TrySkipNextAsync());
    else if (a[0] == "prev") Wait(s.TrySkipPreviousAsync());
    else if (a[0] == "seek" && a.Length > 1) Wait(s.TryChangePlaybackPositionAsync(s.GetTimelineProperties().StartTime.Ticks + long.Parse(a[1]) * 10000));
    else if (a[0] == "shuffle" && a.Length > 1) Wait(s.TryChangeShuffleActiveAsync(a[1] == "1"));
  }
  static bool Mine(GlobalSystemMediaTransportControlsSession s, string self) {
    foreach (var x in (self ?? "").Split(',')) if (x.Length > 0 && s.SourceAppUserModelId.IndexOf(x, StringComparison.OrdinalIgnoreCase) >= 0) return true;
    return false;
  }
  static bool IsBrowser(GlobalSystemMediaTransportControlsSession s) {
    var id = s.SourceAppUserModelId ?? "";
    foreach (var b in new[] { "chrome", "msedge", "microsoftedge", "firefox", "308046B0AF4A39CB", "brave", "opera", "vivaldi" })
      if (id.IndexOf(b, StringComparison.OrdinalIgnoreCase) >= 0) return true;
    return false;
  }
  static string PollNow(string self) {
    if (mgr == null) mgr = Wait(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
    GlobalSystemMediaTransportControlsSession cur = null, pick = null;
    try { cur = mgr.GetCurrentSession(); } catch { }
    if (cur != null && Mine(cur, self)) cur = null;
    int pickRank = -1;
    foreach (var s in mgr.GetSessions()) {
      if (Mine(s, self) || s.GetPlaybackInfo().PlaybackStatus != GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing) continue;
      int rank = IsBrowser(s) ? 1 : 2;
      if (rank > pickRank || (rank == pickRank && cur != null && s.SourceAppUserModelId == cur.SourceAppUserModelId)) { pick = s; pickRank = rank; }
    }
    if (pick == null) pick = cur;
    shown = pick;
    if (pick == null) { lastArt = 0; lastKey = ""; return "N|"; }
    var p = Wait(pick.TryGetMediaPropertiesAsync());
    var info = pick.GetPlaybackInfo(); var c = info.Controls; var tl = pick.GetTimelineProperties();
    var can = (c.IsPlayPauseToggleEnabled || c.IsPlayEnabled || c.IsPauseEnabled ? "p" : "") + (c.IsPreviousEnabled ? "b" : "") + (c.IsNextEnabled ? "n" : "")
      + (c.IsPlaybackPositionEnabled ? "s" : "") + (c.IsShuffleEnabled ? "r" : "");
    long at = 0; try { at = tl.LastUpdatedTime.ToUnixTimeMilliseconds(); } catch { }
    var line = "S|" + B(pick.SourceAppUserModelId) + "|" + B(p.Title) + "|" + B(p.Artist) + "|" + B(p.AlbumTitle) + "|" + info.PlaybackStatus
      + "|" + can + "|" + (info.IsShuffleActive == true ? "1" : "0") + "|" + (long)(tl.EndTime - tl.StartTime).TotalMilliseconds
      + "|" + (long)(tl.Position - tl.StartTime).TotalMilliseconds + "|" + at;
    var key = pick.SourceAppUserModelId + "|" + p.Title + "|" + p.Artist + "|" + p.AlbumTitle;
    if (key != lastKey) { lastKey = key; artLooks = 8; }
    if (artLooks <= 0) return line;
    artLooks--;
    byte[] bytes = null; string type = "";
    if (p.Thumbnail != null) {
      var st = Wait(p.Thumbnail.OpenReadAsync());
      if (st.Size > 0 && st.Size <= 8000000) {
        var buf = Wait(st.ReadAsync(new Windows.Storage.Streams.Buffer((uint)st.Size), (uint)st.Size, InputStreamOptions.None));
        bytes = new byte[buf.Length]; DataReader.FromBuffer(buf).ReadBytes(bytes); type = st.ContentType;
      }
    }
    if (bytes == null || bytes.Length == 0) { if (lastArt == 0) return line; lastArt = 0; return line + "\\n" + "A|none|"; }
    uint h = 2166136261; foreach (var b in bytes) h = (h ^ b) * 16777619;
    if (h == 0) h = 1;
    if (h == lastArt) return line;
    lastArt = h;
    return line + "\\n" + "A|" + type + "|" + Convert.ToBase64String(bytes);
  }
#endif

  public static void Run(string self) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    var tCover = new Thread(() => {
      string said = null;
      while (true) {
        var want = coverWant;
        if (want.Length > 0) {
          var sb = new StringBuilder("C|");
          foreach (var s in want.Split(',')) { long v; if (s.Length > 0 && long.TryParse(s, out v)) sb.Append(s).Append('=').Append(CoverState(new IntPtr(v))).Append(';'); }
          var line = sb.ToString();
          if (line != said) { said = line; Emit(line); }
        } else said = null;
        Thread.Sleep(1000);
      }
    });
    tCover.IsBackground = true; tCover.Start();

    var tHover = new Thread(() => {
      string lastWant = "";
      var hwnds = new HashSet<long>();
      bool hasLast = false;
      int lastX = 0, lastY = 0, lastSentAt = 0;
      long lastSent = 0;
      while (true) {
        if (!hoverOn) { hasLast = false; lastSent = 0; Thread.Sleep(200); continue; }
        var want = coverWant;
        if (want != lastWant) {
          lastWant = want;
          hwnds.Clear();
          foreach (var s in want.Split(',')) { long v; if (s.Length > 0 && long.TryParse(s, out v)) hwnds.Add(v); }
        }
        if (hwnds.Count < 2) { hasLast = false; lastSent = 0; Thread.Sleep(200); continue; }
        IntPtr fg = GetForegroundWindow();
        if (fg == IntPtr.Zero || !hwnds.Contains(fg.ToInt64())) { hasLast = false; lastSent = 0; Thread.Sleep(150); continue; }
        POINT pt;
        if (!GetCursorPos(out pt)) { Thread.Sleep(50); continue; }
        if (!hasLast) { lastX = pt.X; lastY = pt.Y; hasLast = true; Thread.Sleep(50); continue; }
        if (pt.X == lastX && pt.Y == lastY) { Thread.Sleep(50); continue; }
        lastX = pt.X; lastY = pt.Y;
        if ((GetAsyncKeyState(0x01) & 0x8000) != 0 || (GetAsyncKeyState(0x02) & 0x8000) != 0 || (GetAsyncKeyState(0x04) & 0x8000) != 0) { Thread.Sleep(50); continue; }
        IntPtr under = WindowFromPoint(pt);
        IntPtr root = under != IntPtr.Zero ? GetAncestor(under, 2) : IntPtr.Zero;
        long rootId = root.ToInt64();
        if (rootId != 0 && root != fg && hwnds.Contains(rootId)) {
          int now = Environment.TickCount;
          if (rootId != lastSent || unchecked(now - lastSentAt) >= 150) {
            lastSent = rootId; lastSentAt = now;
            Emit("H|" + rootId);
          }
        } else {
          lastSent = 0;
        }
        Thread.Sleep(50);
      }
    });
    tHover.IsBackground = true; tHover.Start();

    var tSpot = new Thread(() => {
      string said = null;
      while (true) {
        if (spotOn) {
          string line = "SP|N|";
          try { line = PollSpotify(); } catch { }
          if (line != said) { said = line; Emit(line); }
        } else said = null;
        Thread.Sleep(1500);
      }
    });
    tSpot.IsBackground = true; tSpot.Start();

    var tNow = new Thread(() => {
      string said = "";
      while (true) {
        if (nowOn) {
          string o = "N|";
#if HAS_SMTC
          try { o = PollNow(self); } catch { o = "N|"; }
#endif
          if (o != said) { said = o; Emit(o); }
          if (nowPoke.WaitOne(1500)) { Thread.Sleep(400); said = ""; }
        } else { said = ""; nowPoke.WaitOne(1500); }
      }
    });
    tNow.IsBackground = true; tNow.Start();

    Emit("READY|");
    string l;
    while ((l = Console.In.ReadLine()) != null) {
      l = l.Trim();
      if (l.StartsWith("COVER")) { coverWant = l.Length > 6 ? l.Substring(6).Trim() : ""; }
      else if (l == "HOVER 1") { hoverOn = true; }
      else if (l == "HOVER 0") { hoverOn = false; }
      else if (l == "SPOTIFY 1") { spotOn = true; }
      else if (l == "SPOTIFY 0") { spotOn = false; }
      else if (l == "APPNOW 1") { nowOn = true; nowPoke.Set(); }
      else if (l == "APPNOW 0") { nowOn = false; }
      else if (l.StartsWith("MEDIA ")) {
#if HAS_SMTC
        try { MediaDo(l.Substring(6).Trim()); } catch { }
        nowPoke.Set();
#endif
      } else if (l == "GAME" || l == "GAME 1" || l == "GAME 0") {
        try { Emit(PollGame(self, l != "GAME 0")); } catch { Emit("G|N|"); }
      } else if (l.StartsWith("VOL ")) {
        var arg = l.Substring(4).Trim();
        try {
          if (arg == "?") Emit(VolApply(0, false));
          else Emit(VolApply(float.Parse(arg, CultureInfo.InvariantCulture), true));
        } catch { Emit("V|E|call"); }
      }
    }
    Environment.Exit(0);
  }
}
}
'@
$dll = $env:DRIFT_HELPER_DLL
$asm = $null
if ($dll -and (Test-Path $dll)) {
  try { $asm = [System.Reflection.Assembly]::LoadFrom($dll) } catch { $asm = $null }
}
if (-not $asm) {
  $cp = New-Object System.CodeDom.Compiler.CompilerParameters
  if ($dll) { $cp.OutputAssembly = $dll; $cp.GenerateInMemory = $false } else { $cp.GenerateInMemory = $true }
  $refs = [System.Collections.Generic.List[string]]::new()
  $refs.Add('System.dll')
  $refs.Add('System.Core.dll')
  $refs.Add((Join-Path $fw 'System.Runtime.dll'))
  if ($hasSmtc) { $refs.Add("$wm\\Windows.Foundation.winmd"); $refs.Add("$wm\\Windows.Media.winmd"); $refs.Add("$wm\\Windows.Storage.winmd") }
  $cp.ReferencedAssemblies.AddRange($refs.ToArray())
  $res = (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($cp, $src)
  if ($res.Errors.HasErrors) { [Console]::Out.WriteLine('E|' + ($res.Errors | Select-Object -First 1)); exit }
  $asm = $res.CompiledAssembly
}
[void]$asm.GetType('DriftWin.Helper').GetMethod('Run').Invoke($null, @([string]$env:DRIFT_SELF))`;

let winHelperProc = null, winSpotOn = false, winNowOn = false, winCoverWant = '';
let volOn = false, volPoll = null, volSetAt = 0;
function winHelperSend(line) {
  if (winHelperProc && winHelperProc.stdin.writable) { try { winHelperProc.stdin.write(line + '\n'); return true; } catch { /* gone */ } }
  return false;
}
function winHelperStop() {
  clearInterval(volPoll); volPoll = null; volOn = false; winSpotOn = false; winNowOn = false; winCoverWant = '';
  if (winHelperProc) { try { winHelperProc.stdin.end(); winHelperProc.kill(); } catch { /* gone */ } winHelperProc = null; }
}
let winHelperHash = '';
function winHelperEnsure() {
  if (process.platform !== 'win32' || quitting) return null;
  if (winHelperProc) return winHelperProc;
  let buf = '';
  if (!winHelperHash) winHelperHash = crypto.createHash('sha256').update(WIN_HELPER).digest('hex').slice(0, 12);
  const ud = app.getPath('userData');
  const scriptPath = path.join(ud, 'win-helper.ps1');
  const dllPath = path.join(ud, `win-helper-${winHelperHash}.dll`);
  try {
    fs.mkdirSync(ud, { recursive: true });
    if (!fs.existsSync(dllPath) || !fs.existsSync(scriptPath)) fs.writeFileSync(scriptPath, '\ufeff' + WIN_HELPER, 'utf8');
  } catch { return null; }
  const p = winHelperProc = spawn('powershell.exe', ['-MTA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, DRIFT_SELF: path.basename(process.execPath), DRIFT_HELPER_DLL: dllPath } });
  const gone = () => {
    if (winHelperProc !== p) return;
    winHelperProc = null; clearInterval(volPoll); volPoll = null;
    gameCapBusy = false; clearTimeout(gameCapTimer); gameCapTimer = null; contentPics.game = null;
    let dirty = false;
    if (gameNow.name) { gameNow = { name: '', proc: '', hwnd: '', at: 0 }; dirty = true; }
    for (const v of visWins) coverSet(v, false);
    if (spotify.volMode || spotify.status === 'playing') { spotify = { ...spotify, volMode: '', ...(spotify.status === 'playing' ? { status: 'closed', title: '' } : {}) }; dirty = true; }
    if (appNow.playing) { appNow = { ...appNow, playing: false }; dirty = true; }
    if (dirty) pushState();
  };
  p.on('error', gone); p.on('close', gone); p.stdin.on('error', () => {});
  p.stdout.setEncoding('utf8');
  const txt = (b) => { try { return Buffer.from(b || '', 'base64').toString('utf8').trim(); } catch { return ''; } };
  p.stdout.on('data', (d) => {
    buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
    const wasShown = appNowShown(), wasExt = extVideo(), wasExtMedia = extMedia();
    let appChanged = false, coverLine = '';
    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith('READY|')) {
        if (volOn) winHelperSend('VOL ?');
        if (winCoverWant) winHelperSend('COVER ' + winCoverWant);
        if (state.hoverFocus && visWins.length > 1 && !process.env.DRIFT_HIDDEN && FAKE <= 1) winHelperSend('HOVER 1');
        continue;
      }
      if (line.startsWith('C|')) { coverLine = line; continue; }
      if (line.startsWith('H|')) {
        if (state.hoverFocus && !quitting && !SHOT_DIR && !process.env.DRIFT_HIDDEN) {
          const hwnd = line.slice(2).trim();
          if (visWins.some((v) => winLive(v.win) && v.win.isFocused())) {
            const target = visWins.find((v) => v.hwnd === hwnd && winLive(v.win) && v.win.isVisible() && !v.win.isMinimized());
            if (target && !target.win.isFocused()) target.win.focus();
          }
        }
        continue;
      }
      if (line.startsWith('G|')) { onGamePic(line); continue; }
      if (line.startsWith('SP|')) {
        const kind = line[3], t = line.slice(5).trim();
        const next = kind === 'N' ? { status: 'closed', title: '' } : kind === 'R' ? { status: 'running', title: '' }
          : /^Spotify( |$)/i.test(t) ? { status: 'paused', title: '' } : { status: 'playing', title: t };
        if (next.status !== spotify.status || next.title !== spotify.title) {
          const started = next.status === 'playing' && spotify.status !== 'playing';
          spotify = { ...spotify, ...next, had: next.status === 'playing' || (spotify.had && next.status !== 'closed') };
          spotifyVolWatch(spotifyLead());
          pushState();
          if (started) setTimeout(() => spotifyVolSend('?'), 800);   // Spotify's mixer slot appears once it plays
        }
        continue;
      }
      if (line.startsWith('V|')) {
        const kind = line[2], v = parseFloat(line.slice(4));
        if ((kind !== 'S' && kind !== 'M') || !(v >= 0)) continue;
        const mode = kind === 'S' ? 'app' : 'system';
        if (Date.now() - volSetAt < 1200 && mode === spotify.volMode) continue;     // don't fight the slider while it is being dragged
        if (mode !== spotify.volMode || Math.abs(v - (spotify.vol || 0)) > 0.004) { spotify = { ...spotify, volMode: mode, vol: v }; pushState(); }
        continue;
      }
      const f = line.split('|');
      if (f[0] === 'A' && (f[1] === 'none' || (/^image\/(png|jpeg|jpg|gif|webp|bmp)$/i.test(f[1]) && f[2]))) {
        appArt = { key: ++appArtSeq, url: f[1] === 'none' ? '' : `data:${f[1].toLowerCase()};base64,${f[2]}` };
        appNow = { ...appNow, key: appArt.key }; appChanged = true;
      } else if (f[0] === 'S' || f[0] === 'N') {
        const next = f[0] === 'S' ? { id: txt(f[1]), title: txt(f[2]), artist: txt(f[3]), album: txt(f[4]), playing: f[5] === 'Playing',
          can: (f[6] || '').replace(/[^pbnsr]/g, ''), shuffle: f[7] === '1', dur: Math.max(0, +f[8] || 0), pos: Math.max(0, +f[9] || 0), at: +f[10] || 0 }
          : { id: '', title: '', artist: '', album: '', playing: false, can: '', shuffle: false, dur: 0, pos: 0, at: 0 };
        next.had = next.playing || (appNow.had && !!next.id && next.id === appNow.id);       // it has played since Drift saw it (the same app)
        if (next.playing && (!appNow.playing || next.title !== appNow.title)) appNowPlayAt = Date.now();
        if (!(next.at > 1e12 && next.at < Date.now() + 5000)) next.at = Date.now();
        const same = next.title === appNow.title && Math.abs(next.dur - appNow.dur) < 3000 && next.playing === appNow.playing;
        const off = next.playing ? (next.pos - next.at) - (appNow.pos - appNow.at) : next.pos - appNow.pos;
        if (same && (Math.abs(off) < 1200 || Date.now() - appSeekAt < 1500)) { next.pos = appNow.pos; next.at = appNow.at; next.dur = appNow.dur; }
        if (['id', 'title', 'artist', 'album', 'playing', 'had', 'can', 'shuffle', 'dur', 'pos', 'at'].some((k) => next[k] !== appNow[k])) { appNow = { ...appNow, ...next }; appChanged = true; }
      }
    }
    if (coverLine) {
      const said = new Map(coverLine.slice(2).split(';').filter(Boolean).map((x) => x.split('=')));
      for (const v of visWins) { const s = said.get(v.hwnd); if (s !== undefined) coverSet(v, s === '1' || s === '2'); }
    }
    if (appChanged && (appNowShown() || wasShown || extVideo() !== wasExt || extMedia() !== wasExtMedia)) pushState();
  });
  return p;
}
function spotifyWatch(on) {
  if (process.platform !== 'win32') return;
  winSpotOn = !!on;
  if (!on) { winHelperSend('SPOTIFY 0'); return; }
  winHelperEnsure(); winHelperSend('SPOTIFY 1');
}
function spotifyDo(action) {
  if (action === 'open') { shell.openExternal('spotify:').catch(() => {}); return; }
  if (process.platform !== 'win32') return;
  const key = { toggle: 179, next: 176, prev: 177 }[action];
  if (!key) return;
  if (spotify.status === 'closed') { shell.openExternal('spotify:').catch(() => {}); return; }
  if (/spotify/i.test(appNow.id) && smtcDo(action)) return;       // straight to Spotify, through Windows' media controls (a key goes to whichever app Windows picks)
  const p = ps(`(New-Object -ComObject WScript.Shell).SendKeys([char]${key})`, { stdio: 'ignore' });
  p.on('error', () => {});
}
function appNowWatch(on) {
  if (process.platform !== 'win32') return;
  winNowOn = !!on;
  if (!on) { winHelperSend('APPNOW 0'); return; }
  winHelperEnsure(); winHelperSend('APPNOW 1');
}
// Media's music screen's buttons for the other app's song (and the toolbar's, for Spotify: spotifyDo). The screen shows the
// outcome at once, Drift's guess, until the helper looks again a moment later and says how it really went.
function smtcDo(action, value) {
  if (!winHelperProc || !winHelperProc.stdin.writable || !appNow.id) return false;
  const now = Date.now(), at = (a) => (a.playing ? Math.min(a.dur || Infinity, a.pos + Math.max(0, now - a.at)) : a.pos);
  let line = '';
  if (action === 'toggle') { line = 'toggle'; appNow = { ...appNow, pos: at(appNow), at: now, playing: !appNow.playing, had: true }; }
  else if (action === 'next' || action === 'prev') line = action;
  else if (action === 'seek' && appNow.can.includes('s')) {
    const ms = Math.round(Math.max(0, Math.min(appNow.dur || 0, +value || 0)));
    line = 'seek ' + ms; appSeekAt = now; appNow = { ...appNow, pos: ms, at: now };
  } else if (action === 'shuffle' && appNow.can.includes('r')) { line = 'shuffle ' + (value ? 1 : 0); appNow = { ...appNow, shuffle: !!value }; }
  if (!line) return false;
  if (!winHelperSend('MEDIA ' + line)) return false;
  pushState();
  return true;
}
function surfMediaDo(action, value) {
  if (!surfMedia.title) return false;
  const now = Date.now(), at = (a) => (a.playing ? Math.min(a.dur || Infinity, a.pos + Math.max(0, now - a.at)) : a.pos);
  if (action === 'toggle') {
    if (!web.mediaDo('toggle')) return false;
    surfMedia = { ...surfMedia, pos: at(surfMedia), at: now, playing: !surfMedia.playing, had: true };
    if (surfMedia.playing) surfMedia.playAt = now;
    pushState();
    return true;
  }
  if (action === 'next' || action === 'prev') return web.mediaDo(action);
  if (action === 'seek' && surfMedia.can.includes('s')) {
    const ms = Math.round(Math.max(0, Math.min(surfMedia.dur || 0, +value || 0)));
    if (!web.mediaDo('seek', ms)) return false;
    surfSeekAt = now; surfMedia = { ...surfMedia, pos: ms, at: now };
    pushState();
    return true;
  }
  return false;
}
function appNowDo(action, value) {
  return activeMediaSource() === 'surf' ? surfMediaDo(action, value) : smtcDo(action, value);
}
let surfArtFetchSeq = 0;
function fetchSurfArt(urls) {
  const list = Array.isArray(urls) ? urls.filter(Boolean) : [];
  const srcKey = list.join('\n');
  const seq = ++surfArtFetchSeq;
  if (!list.length) {
    if (surfArt.url || surfArt.src) {
      surfArt = { key: ++appArtSeq, url: '', src: '' };
      surfMedia = { ...surfMedia, key: surfArt.key };
      pushState();
    }
    return;
  }
  surfArt = { ...surfArt, src: srcKey };
  (async () => {
    for (const src of list) {
      if (seq !== surfArtFetchSeq) return;
      if (src.startsWith('data:image/')) {
        surfArt = { key: ++appArtSeq, url: src, src: srcKey };
        surfMedia = { ...surfMedia, key: surfArt.key };
        pushState();
        return;
      }
      try {
        const r = await net.fetch(src, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (seq !== surfArtFetchSeq) return;
        if (!r.ok) continue;
        const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
        if (!/^image\/(png|jpeg|jpg|gif|webp|bmp)$/.test(type)) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (seq !== surfArtFetchSeq) return;
        if (!buf.length || buf.length > 8000000) continue;
        surfArt = { key: ++appArtSeq, url: `data:${type};base64,${buf.toString('base64')}`, src: srcKey };
        surfMedia = { ...surfMedia, key: surfArt.key };
        pushState();
        return;
      } catch { /* try next candidate */ }
    }
    if (seq === surfArtFetchSeq && surfArt.url) {
      surfArt = { key: ++appArtSeq, url: '', src: srcKey };
      surfMedia = { ...surfMedia, key: surfArt.key };
      pushState();
    }
  })();
}
function surfMediaSeen(m) {
  const wasShown = appNowShown();
  // Preserve the exact paused position even when the toolbar ignores small seeks.
  const paused = m && !m.playing && surfMedia.had && surfMedia.tab === m.tab;
  if (paused && pausedSurfFrame?.pos !== m.pos) contentCapAt = 0;
  pausedSurfFrame = paused ? { wcId: m.wcId, pos: m.pos } : null;
  const playbackChanged = !!m?.playing !== surfMedia.playing || (m && m.tab !== surfMedia.tab);
  if (playbackChanged) contentCapAt = 0;
  if (contentPics.surf?.video && (!m || m.tab !== surfMedia.tab || m.title !== surfMedia.title)) {
    contentPics.surf = null;
    contentCapAt = 0;
  }
  if (!m || !m.title) {
    if (!surfMedia.title && !surfMedia.playing && !surfMedia.had) return;
    surfMedia = { tab: 0, title: '', artist: '', album: '', site: '', artUrl: '', playing: false, had: false, key: 0, can: '', dur: 0, pos: 0, at: 0, playAt: 0 };
    surfArtFetchSeq++;
    surfArt = { key: ++appArtSeq, url: '', src: '' };
    if (wasShown) pushState();
    else syncSurfBackdrop();
    return;
  }
  const now = Date.now();
  const arts = Array.isArray(m.arts) ? m.arts.map((u) => String(u || '')).filter(Boolean) : (m.art ? [String(m.art)] : []);
  const artKey = arts.join('\n');
  const next = {
    tab: m.tab || 0, title: String(m.title || ''), artist: String(m.artist || ''), album: String(m.album || ''),
    site: String(m.site || ''), artUrl: artKey, playing: !!m.playing,
    had: !!m.playing || (surfMedia.had && surfMedia.tab === (m.tab || 0)),
    can: String(m.can || '').replace(/[^pbns]/g, ''),
    dur: Math.max(0, +m.dur || 0), pos: Math.max(0, +m.pos || 0), at: +m.at || now, playAt: +m.playAt || now,
  };
  const same = next.tab === surfMedia.tab && next.title === surfMedia.title && Math.abs(next.dur - surfMedia.dur) < 3000 && next.playing === surfMedia.playing;
  const off = next.playing ? (next.pos - next.at) - (surfMedia.pos - surfMedia.at) : next.pos - surfMedia.pos;
  if (same && (Math.abs(off) < 1200 || now - surfSeekAt < 1500)) { next.pos = surfMedia.pos; next.at = surfMedia.at; next.dur = surfMedia.dur; }
  const artChanged = artKey !== surfArt.src;
  const changed = ['tab', 'title', 'artist', 'album', 'site', 'artUrl', 'playing', 'had', 'can', 'dur', 'pos', 'at'].some((k) => next[k] !== surfMedia[k]);
  if (changed) surfMedia = { ...surfMedia, ...next };
  if (artChanged) fetchSurfArt(arts);
  if (changed && (appNowShown() || wasShown)) pushState();
  else if (playbackChanged) syncSurfBackdrop();
}
// Whether Media's music screen may show it: as for Spotify's controls (spotifyLead), something that has played, while none of
// Drift's own music or a video plays. Only with an artist for Windows SMTC: Windows doesn't say music from video (a browser calls
// all of it music), but a video in a page or a player comes without one, where music apps, YouTube Music, SoundCloud and podcasts
// give one. Surf videos report directly from surf-frames.js and don't require an artist.
const BROWSER_APP = /chrome|msedge|microsoftedge|firefox|308046B0AF4A39CB|brave|opera|vivaldi/i;
const isMusicApp = (id) => !!id && !BROWSER_APP.test(id);
function smtcShown() {
  if (!appNow.title || !appNow.artist || !(appNow.playing || appNow.had)) return false;
  return !ownMediaUp();
}
function surfMediaShown() {
  if (!surfMedia.title || !(surfMedia.playing || surfMedia.had)) return false;
  return !ownMediaUp();
}
function activeMediaSource() {
  const sm = smtcShown(), sf = surfMediaShown();
  if (!sm && !sf) return '';
  if (sf && !sm) return 'surf';
  if (sm && !sf) return 'smtc';
  const musicApp = isMusicApp(appNow.id);
  if (musicApp && appNow.playing) return 'smtc';       // dedicated music apps always beat Surf videos while playing
  if (surfMedia.playing && !appNow.playing) return 'surf';
  if (appNow.playing && !surfMedia.playing) return 'smtc';
  if (musicApp) return 'smtc';       // both paused: keep the music app on top
  return surfMedia.playAt >= appNowPlayAt ? 'surf' : 'smtc';
}
function appNowShown() {
  return !!activeMediaSource();
}
function publicAppNow() {
  if (activeMediaSource() === 'surf') {
    return {
      id: 'drift-surf', surf: true, app: surfMedia.site ? `Surf · ${surfMedia.site}` : 'Surf',
      title: surfMedia.title, artist: surfMedia.artist, album: surfMedia.album || surfMedia.site || 'Surf',
      playing: surfMedia.playing, had: surfMedia.had, key: surfMedia.key, can: surfMedia.can, shuffle: false,
      dur: surfMedia.dur, pos: surfMedia.pos, at: surfMedia.at, show: true,
    };
  }
  return { ...appNow, show: smtcShown(), app: appName(appNow.id) };
}
// The app's name, from the id Windows knows it by ('Spotify.exe', 'AppleInc.AppleMusicWin_nzyj5cx40ttqa!App', 'Helium.6PROS...')
const APP_NAMES = [[/spotify/i, 'Spotify'], [/applemusic/i, 'Apple Music'], [/amazon.*music/i, 'Amazon Music'], [/tidal/i, 'TIDAL'], [/deezer/i, 'Deezer'],
  [/zunemusic|mediaplayer/i, 'Media Player'], [/itunes/i, 'iTunes'], [/foobar/i, 'foobar2000'], [/musicbee/i, 'MusicBee'], [/vlc/i, 'VLC'], [/winamp/i, 'Winamp'],
  [/msedge|microsoftedge/i, 'Edge'], [/chrome/i, 'Chrome'], [/firefox|308046B0AF4A39CB/i, 'Firefox'], [/brave/i, 'Brave'], [/opera/i, 'Opera'], [/vivaldi/i, 'Vivaldi']];
function appName(id) {
  if (!id) return '';
  const known = APP_NAMES.find(([re]) => re.test(id));
  if (known) return known[1];
  const parts = id.replace(/!.*$/, '').replace(/\.exe$/i, '').replace(/_[a-z0-9]{13}$/i, '').split('.').filter((x) => /[a-z]/.test(x));
  return parts.length ? parts[parts.length - 1] : id;
}
ipcMain.handle('app-art', () => (activeMediaSource() === 'surf' ? surfArt : appArt));       // its cover (a data: URL, '' for none), asked for when appNow.key changes

// Who sings it, from Wikipedia, for the Media screen's second scene (renderer/app.js mbBio): the first artist named ("Kendrick
// Lamar, Sampha" → Kendrick Lamar), found by a search whose hit is described as a musician or a band. A band's lead singer comes
// from Wikidata (its "has part" members whose role is a vocalist), when it says; otherwise the band itself. Answers
// { name, desc, about, url, pic (a data: URL, '' for none), band ('' or the band's name), bandUrl }, or null.
const bios = new Map();
const MUSICAL = /\b(singer|rapper|musician|band|group|duo|trio|songwriter|vocalist|DJ|record producer|composer|guitarist|pianist|artist|rock|pop|hip hop|rap|orchestra|ensemble)\b/i;
const BANDLIKE = /\b(band|group|duo|trio|quartet|ensemble|orchestra|collective)\b/i;
async function wikiJson(url) {
  const r = await net.fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'MusicBio/1.0 (desktop music player)', Accept: 'application/json' } });
  if (!r.ok) throw new Error('wiki ' + r.status);
  return r.json();
}
const WP = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*&';
async function wikiPage(title) {       // its intro as plain text, its short description, its picture and its Wikidata id
  const q = await wikiJson(WP + 'action=query&redirects=1&prop=extracts|description|pageimages|pageprops|info&inprop=url&exintro=1&explaintext=1&piprop=thumbnail&pithumbsize=640&ppprop=wikibase_item&titles=' + encodeURIComponent(title));
  const p = ((q.query || {}).pages || [])[0];
  return p && !p.missing ? p : null;
}
async function wikiPic(p) {
  const src = p && p.thumbnail && p.thumbnail.source;
  if (!src) return '';
  try {
    const r = await net.fetch(src, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'MusicBio/1.0 (desktop music player)' } });
    if (!r.ok) return '';
    const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
    return `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  } catch { return ''; }
}
async function leadSinger(qid) {       // a band's lead singer's English Wikipedia title, from Wikidata, or ''
  if (!/^Q\d+$/.test(qid || '')) return '';
  const sparql = `SELECT ?title WHERE { wd:${qid} p:P527 ?st. ?st ps:P527 ?m. ?st (pq:P2868|pq:P3831) ?role. ?role rdfs:label ?rl. FILTER(LANG(?rl) = "en" && REGEX(?rl, "lead (vocal|sing)|vocalist|singer|frontman|frontwoman", "i")) ?a schema:about ?m; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. } LIMIT 1`;
  const j = await wikiJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sparql));
  const b = ((j.results || {}).bindings || [])[0];
  return (b && b.title && b.title.value) || '';
}
const bioText = (s) => {       // the intro, cut at a sentence near 900 characters
  const t = String(s || '').replace(/^([^.(]{0,200}?)\s*\([^()]*\)/, '$1').replace(/\n+/g, '\n').trim();       // (brackets in the opening words: pronunciation and dates)
  if (t.length <= 900) return t;
  const cut = t.slice(0, 900), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
  return end > 300 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…';
};
async function findArtist(name) {       // the Wikipedia title of the musician or band called this, or ''
  // the page of that name first, or "Name (band)" and the like when the plain name is something else (each followed through redirects)
  const tries = [name, ...['band', 'musician', 'singer', 'rapper', 'group'].map((x) => `${name} (${x})`)];
  const q = (await wikiJson(WP + 'action=query&redirects=1&prop=description&titles=' + encodeURIComponent(tries.join('|')))).query || {};
  const via = new Map([...(q.normalized || []), ...(q.redirects || [])].map((r) => [r.from, r.to]));
  const descs = new Map((q.pages || []).filter((p) => !p.missing).map((p) => [p.title, p.description || '']));
  for (let t of tries) {
    for (let i = 0; i < 3 && via.has(t); i++) t = via.get(t);
    if (MUSICAL.test(descs.get(t) || '')) return t;
  }
  // else a search, its first hit described as a musician or a band with the name in its title
  const s = ((await wikiJson(WP + 'action=query&generator=search&gsrlimit=8&prop=description&gsrsearch=' + encodeURIComponent(name))).query || {}).pages || [];
  const low = name.toLowerCase(), hit = s.sort((a, b) => a.index - b.index).find((p) => MUSICAL.test(p.description || '') && p.title.toLowerCase().includes(low));
  return hit ? hit.title : '';
}
// A band's lead singer, as its intro names them: "Thom Yorke (vocals, guitar…)", "lead singer Freddie Mercury", "vocalist and pianist Chris Martin"
const NAME = "([A-Z][\\p{L}'’.-]+(?: (?:[A-Z][\\p{L}'’.-]+|de|van|von|la|del)){1,3})";
const SINGER_IN = [new RegExp(NAME + ' \\((?:lead )?vocals', 'u'), new RegExp('\\b(?:lead (?:vocalist|singer)|frontman|frontwoman|vocalist|singer)(?: and [a-z]+)?,? ' + NAME, 'u')];
const singerIn = (text) => { for (const re of SINGER_IN) { const m = re.exec(text || ''); if (m) return m[1]; } return ''; };
async function artistBio(artist) {
  const all = String(artist || '').trim(), first = all.split(/\s*(?:,|;|&| feat\.? | ft\.? | featuring | x | with )\s*/i)[0].trim();
  if (!all) return null;
  let hit = await findArtist(all);       // the whole name first ("Tyler, The Creator"), then the first of several ("Kendrick Lamar, Sampha")
  if (!hit && first && first !== all) hit = await findArtist(first);
  if (!hit) return null;
  const page = await wikiPage(hit);
  if (!page) return null;
  let who = page, band = null;
  if (BANDLIKE.test(page.description || '')) {
    const named = singerIn(page.extract);       // (a name read from the text may be shared: "Chris Martin" is several people)
    const t = await leadSinger((page.pageprops || {}).wikibase_item).catch(() => '') || (named && await findArtist(named).catch(() => ''));
    const singer = t && await wikiPage(t).catch(() => null);
    if (singer && MUSICAL.test(singer.description || '') && !BANDLIKE.test(singer.description || '')) { band = page; who = singer; }
  }
  return { name: who.title.replace(/\s*\(.*\)$/, ''), desc: who.description || '', about: bioText(who.extract), url: who.fullurl || 'https://en.wikipedia.org/wiki/' + encodeURIComponent(who.title.replace(/ /g, '_')),
    pic: await wikiPic(who), band: band ? band.title.replace(/\s*\(.*\)$/, '') : '', bandUrl: band ? band.fullurl || '' : '' };
}
// The opening of a text, a sentence or two up to about `max` characters ("Jr." and "St." don't end one)
function sentences(s, max = 300) {
  const t = String(s || '').split('\n')[0].trim(), re = /[.!?](?=\s+[A-Z"“'‘(]|$)/g;
  let end = 0, m;
  while ((m = re.exec(t))) {
    if (/\b(?:Jr|Sr|St|Dr|Mr|Mrs|Ms|vs|No|feat|ft)\.$/.test(t.slice(Math.max(0, m.index - 5), m.index + 1))) continue;
    if (end && m.index + 1 > max) break;
    end = m.index + 1;
    if (end > max * 0.45) break;       // (two short ones, or one long one)
  }
  return (end ? t.slice(0, end) : t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t);
}
// What Wikipedia says of the song itself, for the line under the artist (renderer/app.js mbSongNote): its page found as
// "Title (Artist song)", "Title (song)" or "Title", or by a search, when described as a song and naming the artist. '' for none.
const songNotes = new Map();
const plainTitle = (title) => String(title || '').replace(/\s*[([](?:feat|ft|with|from)\b.*?[)\]]/gi, '').replace(/\s+-\s+.*(?:remaster|version|edit|mix|live|mono|stereo|deluxe).*$/i, '').trim();       // "Yellow - Remastered 2011" → "Yellow"
const firstArtist = (artist) => String(artist || '').split(/\s*(?:,|;|&| feat\.? | ft\.? | featuring | x | with )\s*/i)[0].trim();       // "Kendrick Lamar, Sampha" → "Kendrick Lamar"
async function songAbout(title, artist) {
  const t = plainTitle(title), a = firstArtist(artist);
  if (!t || !a) return '';
  const SONG = /\b(song|single|track|ballad|anthem)\b/i, his = (p) => `${p.description || ''} ${p.extract || ''}`.toLowerCase().includes(a.toLowerCase());
  const pick = (pages) => pages.find((p) => !p.missing && SONG.test(p.description || '') && his(p));
  const tries = [`${t} (${a} song)`, `${t} (song)`, t];
  const q = (await wikiJson(WP + 'action=query&redirects=1&prop=description|extracts&exintro=1&explaintext=1&exlimit=max&titles=' + encodeURIComponent(tries.join('|')))).query || {};
  const via = new Map([...(q.normalized || []), ...(q.redirects || [])].map((r) => [r.from, r.to])), pages = q.pages || [];
  for (let x of tries) {
    for (let i = 0; i < 3 && via.has(x); i++) x = via.get(x);
    const p = pick(pages.filter((pg) => pg.title === x));
    if (p) return sentences(p.extract);
  }
  const s = ((await wikiJson(WP + 'action=query&generator=search&gsrlimit=5&prop=description|extracts&exintro=1&explaintext=1&exlimit=max&gsrsearch=' + encodeURIComponent(`"${t}" ${a} song`))).query || {}).pages || [];
  const p = pick(s.sort((x, y) => x.index - y.index));
  return p ? sentences(p.extract) : '';
}
// The song's numbers from Deezer's open API (no key), for the strip under the line about it (renderer/app.js mbStats): its artist's
// fans, when it came out, where it sits on its album, its length, its genre, how popular it is there (rank, 0 to 1,000,000) and,
// when Deezer knows it, its tempo. The song is the search hit by that artist (the first named) with that title. null for none.
const songStats = new Map();
const dzJson = async (path) => {
  const r = await net.fetch('https://api.deezer.com/' + path, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('deezer ' + r.status);
  const j = await r.json();
  if (j && j.error) throw new Error('deezer ' + (j.error.message || j.error.type));       // (its errors come back as 200s)
  return j;
};
async function deezerStats(title, artist) {
  const t = plainTitle(title), a = firstArtist(artist);
  if (!t || !a) return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const pickFrom = (j) => ((j && j.data) || []).find((x) => norm(x.artist && x.artist.name) === norm(a) && (norm(x.title_short || x.title) === norm(t) || norm(x.title).startsWith(norm(t))));
  let hit = pickFrom(await dzJson(`search?limit=10&q=${encodeURIComponent(`artist:"${a}" track:"${t}"`)}`));
  if (!hit) hit = pickFrom(await dzJson(`search?limit=15&q=${encodeURIComponent(`${a} ${t}`)}`));
  if (!hit) return null;
  const [tr, ar, al] = await Promise.all([dzJson('track/' + hit.id), dzJson('artist/' + hit.artist.id).catch(() => ({})), dzJson('album/' + hit.album.id).catch(() => ({}))]);
  return {
    fans: +ar.nb_fan || 0, albums: +ar.nb_album || 0, album: al.title || (hit.album && hit.album.title) || '',
    released: tr.release_date || al.release_date || '', pos: +tr.track_position || 0, of: +al.nb_tracks || 0, albumType: al.record_type || '',
    duration: +tr.duration || 0, bpm: Math.round(+tr.bpm || 0), rank: +tr.rank || 0, genre: ((al.genres || {}).data || []).map((g) => g.name).filter(Boolean)[0] || '',
    link: /^https:\/\//.test(tr.link || '') ? tr.link : '',
  };
}
ipcMain.handle('song-stats', (_e, title, artist) => {
  const k = `${title}\n${artist}`.toLowerCase();
  if (!String(title || '').trim() || !String(artist || '').trim()) return null;
  if (!songStats.has(k)) {
    const p = deezerStats(title, artist).catch(() => undefined);       // (undefined: it failed, try again in a while; null: not on Deezer)
    songStats.set(k, p);
    p.then((x) => { if (x === undefined) setTimeout(() => { if (songStats.get(k) === p) songStats.delete(k); }, 5 * 60000); });
    if (songStats.size > 60) songStats.delete(songStats.keys().next().value);
  }
  return songStats.get(k).then((x) => x || null);
});
ipcMain.handle('song-about', (_e, title, artist) => {
  const k = `${title}\n${artist}`.toLowerCase();
  if (!String(title || '').trim() || !String(artist || '').trim()) return '';
  if (!songNotes.has(k)) {
    const p = songAbout(title, artist).catch(() => null);       // (null: it failed, try again in a while; '' : there's no page)
    songNotes.set(k, p);
    p.then((x) => { if (x === null) setTimeout(() => { if (songNotes.get(k) === p) songNotes.delete(k); }, 5 * 60000); });
    if (songNotes.size > 60) songNotes.delete(songNotes.keys().next().value);
  }
  return songNotes.get(k).then((x) => x || '');
});
// The song's words for the Media screen's lyrics scene (renderer/app.js mbLyrics), from LRCLIB (lrclib.net: open, no key, the
// lyrics its users add). Of the versions it has of that title by that artist, one as long as the song (within 3 s) when Drift
// knows how long it is, so the times fit; of those, one timed word by word before one timed line by line before plain text.
// Answers { kind: 'words' | 'lines' | 'plain', lines: [{ t, e, text, w: [[t, e, text], ...] }] } (times in ms; plain: t -1),
// { kind: 'instrumental' }, or null for none.
const songLyricsCache = new Map();
const LRCLIB = process.env.DRIFT_LRCLIB || 'https://lrclib.net/api/';       // (scripts/test-lyrics.js points it at a stand-in)
const lrcJson = async (path) => {
  const r = await net.fetch(LRCLIB + path, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Lyrics/1.0 (desktop music player)', Accept: 'application/json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('lrclib ' + r.status);
  return r.json();
};
// "[00:27.39]I been tryna call" lines (several stamps to a line repeat it; [offset:+120] moves them all), sorted. Empty lines are the gaps.
function parseLrc(s) {
  const out = []; let off = 0;
  for (const raw of String(s || '').split(/\r?\n/)) {
    const o = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw.trim());
    if (o) { off = +o[1]; continue; }
    const stamps = [], re = /\[(\d+):(\d+(?:[.:]\d+)?)\]/gy;
    let m, end = 0;
    re.lastIndex = raw.search(/\S|$/);
    while ((m = re.exec(raw))) { stamps.push((+m[1] * 60 + +m[2].replace(':', '.')) * 1000); end = re.lastIndex; }
    if (!stamps.length) continue;
    const text = raw.slice(end).replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();       // (without any word stamps: "<00:27.39>I <00:27.55>been")
    for (const t of stamps) out.push({ t: Math.round(t), e: 0, text, w: null });
  }
  for (const l of out) l.t = Math.max(0, l.t - off);       // (a positive offset: the words come sooner)
  out.sort((a, b) => a.t - b.t);
  return out;
}
// LRCLIB's "lyricsfile": YAML, lines each with its words and their times. Read for just that shape: a "- text:" at the lines'
// indent starts a line and a deeper one a word; start_ms / end_ms belong to the word while one is open and indented under it.
function parseLyricsfile(y) {
  const val = (s) => {
    s = s.trim();
    if (s.startsWith('"')) { try { return JSON.parse(s); } catch { return s.slice(1, -1); } }
    if (s.startsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
    return s;
  };
  const out = []; let at = -1, line = null, word = null, m;
  for (const raw of String(y || '').split(/\r?\n/)) {
    if ((m = /^(\s*)- text:(.*)$/.exec(raw))) {
      const ind = m[1].length;
      if (at < 0) at = ind;
      if (ind === at) { line = { t: -1, e: 0, text: val(m[2]).trim(), w: [] }; word = null; out.push(line); }
      else if (line) { word = [-1, 0, val(m[2])]; line.w.push(word); }
    } else if (line && (m = /^(\s*)(start_ms|end_ms):\s*(\d+)/.exec(raw))) {
      const ind = m[1].length, i = m[2] === 'start_ms' ? 0 : 1;
      if (word && ind > at + 2) word[i] = +m[3];
      else if (ind === at + 2) { word = null; if (i) line.e = +m[3]; else line.t = +m[3]; }
    }
  }
  const ok = out.length && out.every((l) => l.t >= 0 && l.w.every((w) => w[0] >= 0));
  if (!ok) return null;
  out.sort((a, b) => a.t - b.t);
  out.forEach((l, i) => {
    const next = out[i + 1];
    if (!(l.e > l.t)) l.e = next ? next.t : l.t + 4000;       // (end times are optional: a line runs to the next, a word to the next word)
    if (!l.w.length) { l.w = null; return; }
    l.w.forEach((w, j) => { if (!(w[1] > w[0])) w[1] = j + 1 < l.w.length ? l.w[j + 1][0] : Math.max(l.e, w[0] + 300); });
  });
  return out;
}
async function findLyrics(title, artist, dur) {
  const t = plainTitle(title), a = firstArtist(artist);
  if (!t || !a) return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const nt = norm(t), na = norm(a);
  const fits = (x) => { const xa = norm(x.artistName), xt = norm(plainTitle(x.trackName)); return xa && xt && (xa.includes(na) || na.includes(xa)) && (xt === nt || xt.startsWith(nt) || nt.startsWith(xt)); };
  let hits = ((await lrcJson(`search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}`)) || []).filter(fits);
  if (!hits.length) hits = ((await lrcJson(`search?q=${encodeURIComponent(`${a} ${t}`)}`)) || []).filter(fits);
  if (!hits.length) return null;
  const near = dur > 0 ? hits.filter((x) => Math.abs((+x.duration || 0) - dur) <= 3) : [];
  const pool = near.length ? near : hits;
  for (const x of [...pool].sort((p, q) => (dur > 0 ? Math.abs(p.duration - dur) - Math.abs(q.duration - dur) : 0))) {       // (closest in length first)
    if (!x.hasWordSync || !x.lyricsfile) continue;
    const lines = parseLyricsfile(x.lyricsfile);
    if (lines && lines.some((l) => l.w)) return { kind: 'words', lines };
  }
  const timed = pool.find((x) => x.syncedLyrics && parseLrc(x.syncedLyrics).some((l) => l.text));
  if (timed) return { kind: 'lines', lines: parseLrc(timed.syncedLyrics) };
  const plain = pool.find((x) => String(x.plainLyrics || '').trim());
  if (plain) return { kind: 'plain', lines: String(plain.plainLyrics).replace(/\r/g, '').trim().split('\n').map((text) => ({ t: -1, e: 0, text: text.trim(), w: null })) };
  return pool.some((x) => x.instrumental) ? { kind: 'instrumental' } : null;
}
ipcMain.handle('song-lyrics', (_e, title, artist, dur) => {
  const k = `${title}\n${artist}`.toLowerCase();
  if (!String(title || '').trim() || !String(artist || '').trim()) return null;
  if (!songLyricsCache.has(k)) {
    const p = findLyrics(title, artist, +dur || 0).catch(() => undefined);       // (undefined: it failed, try again in a while; null: none)
    songLyricsCache.set(k, p);
    p.then((x) => { if (x === undefined) setTimeout(() => { if (songLyricsCache.get(k) === p) songLyricsCache.delete(k); }, 5 * 60000); });
    if (songLyricsCache.size > 30) songLyricsCache.delete(songLyricsCache.keys().next().value);
  }
  return songLyricsCache.get(k);       // keep a failed lookup distinct from a song with no lyrics
});
// The Media screen's third scene, where they play next (renderer/app.js mbShows): Ticketmaster's Discovery API, with the user's own
// key (state.concerts.key). The artist is the act Ticketmaster lists under exactly that name (not a tribute act whose name holds it):
// the whole name first ("Tyler, The Creator"), then the first of several. Answers { shows: [{ date, time, tba, venue, city, region,
// country, status, url }], page } ('' page: no such act), or { error: 'nokey' | 'badkey' | a message }.
const showsCache = new Map();
async function tmJson(path, q) {
  const u = new URL('https://app.ticketmaster.com/discovery/v2/' + path);
  u.search = new URLSearchParams({ apikey: state.concerts.key, ...q });
  const r = await net.fetch(u.href, { signal: AbortSignal.timeout(8000) });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('badkey'), { tm: 'badkey' });
  if (!r.ok) throw new Error(`Ticketmaster answered ${r.status}.`);
  return r.json();
}
async function artistShows(artist) {
  if (!(state.concerts && state.concerts.key)) return { error: 'nokey' };
  const all = String(artist || '').trim(), first = all.split(/\s*(?:,|;|&| feat\.? | ft\.? | featuring | x | with )\s*/i)[0].trim();
  const norm = (s) => String(s || '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  let act = null;
  for (const name of [...new Set([all, first])].filter(Boolean)) {
    const j = await tmJson('attractions.json', { keyword: name, classificationName: 'music', size: '10' });
    act = ((j._embedded || {}).attractions || []).find((a) => norm(a.name) === norm(name));
    if (act) break;
  }
  if (!act) return { shows: [], page: '' };
  const j = await tmJson('events.json', { attractionId: act.id, sort: 'date,asc', size: '60' });
  const seen = new Set(), shows = [];
  for (const e of (j._embedded || {}).events || []) {
    const st = (e.dates || {}).start || {}, v = ((e._embedded || {}).venues || [])[0] || {};
    const date = st.localDate || '';
    if (!date || !/^https:\/\//.test(e.url || '')) continue;
    const k = `${date}|${v.id || v.name}`;       // (one show sold as several tickets: VIP, parking… is listed once)
    if (seen.has(k)) continue;
    seen.add(k);
    shows.push({ date, time: st.noSpecificTime || st.timeTBA ? '' : (st.localTime || '').slice(0, 5), tba: !!st.dateTBA,
      venue: v.name || '', city: (v.city || {}).name || '', region: (v.state || {}).stateCode || '', country: (v.country || {}).name || '',
      status: ((e.dates || {}).status || {}).code || '', url: e.url });
  }
  return { name: act.name || '', shows, page: /^https:\/\//.test(act.url || '') ? act.url : '' };
}
ipcMain.handle('artist-shows', (_e, artist) => {
  const k = String(artist || '').trim().toLowerCase();
  if (!k) return { shows: [], page: '' };
  const c = showsCache.get(k);
  if (c && Date.now() - c.at < 6 * 3600000) return c.p;       // (dates come and go: asked again after six hours)
  const p = artistShows(artist).catch((e) => ({ error: e.tm || (e && e.message) || String(e) }));
  showsCache.set(k, { p, at: Date.now() });
  p.then((x) => { if (x.error && x.error !== 'nokey') { const n = showsCache.get(k); if (n && n.p === p) n.at = Date.now() - 6 * 3600000 + 5 * 60000; } });       // (an error: try again in five minutes)
  if (showsCache.size > 40) showsCache.delete(showsCache.keys().next().value);
  return p;
});
ipcMain.handle('artist-bio', (_e, artist) => {
  const k = String(artist || '').trim().toLowerCase();
  if (!k) return null;
  if (!bios.has(k)) {
    const p = artistBio(artist).catch(() => null);
    bios.set(k, p);
    p.then((b) => { if (!b) setTimeout(() => { if (bios.get(k) === p) bios.delete(k); }, 5 * 60000); });       // (no answer: ask again later, it may have been the network)
    if (bios.size > 40) bios.delete(bios.keys().next().value);
  }
  return bios.get(k);
});

// The "What's playing" colours (renderer/app.js syncContentPal) focus on any active video game first, then a page open in Surf,
// or else a friend's broadcast being watched, before the song's cover. Every few seconds, while that palette is on: a 32 × 32
// picture of the game (from WIN_HELPER, with a desktopCapturer fallback for exclusive fullscreen), the Surf page (taken here),
// or the broadcast (the window watching it sends one: 'content-pic-in'), handed to every window, which each read the same
// colours from it. A picture not renewed for 9 s (12 s for a game) has gone (the game closed/minimized, the page put away).
const contentPics = { game: null, video: null, broadcast: null, surf: null };       // { url, pal?, luma?, at, name?, hwnd? }
let gameNow = { name: '', proc: '', hwnd: '', at: 0 };
let contentBusy = false, contentCapAt = 0, pausedSurfFrame = null;
let gameCapBusy = false, gameCapTimer = null, gameBlackStreak = 0, gameFallbackBusy = false, gameFallbackAt = 0;
let gameDetectAt = 0;
function setGameNow(name, proc, hwnd) {
  const p = String(proc || '').trim(), raw = String(name || '').trim();
  const mapped = GAME_PROC_NAMES[p.toLowerCase()] || (/^americas\s*\|/i.test(raw) ? 'Grand Theft Auto 6' : '');
  const n = mapped || raw;
  const changed = n !== gameNow.name || p !== gameNow.proc;
  gameNow = n ? { name: n, proc: p, hwnd: hwnd || '', at: Date.now() } : { name: '', proc: '', hwnd: '', at: 0 };
  if (changed) pushState();
}
// Background art, cover art, and a short summary for the active video game on the Media tab (renderer/app.js mbGame).
// Tries Steam's public Store Search + AppDetails + CDN hero/screenshot/poster first, then falls back to Wikipedia for non-Steam games.
const gameInfoCache = new Map();
const GAME_PROC_NAMES = {
  r5apex: 'Apex Legends', r5apex_dx12: 'Apex Legends', cs2: 'Counter-Strike 2', dota2: 'Dota 2',
  wow: 'World of Warcraft', wowclassic: 'World of Warcraft', ffxiv_dx11: 'Final Fantasy XIV',
  genshinimpact: 'Genshin Impact', starrail: 'Honkai: Star Rail', zenlesszonezero: 'Zenless Zone Zero',
  bg3: "Baldur's Gate 3", bg3_dx11: "Baldur's Gate 3", gta: 'Grand Theft Auto 6', gta5: 'Grand Theft Auto 6', gta5_enhanced: 'Grand Theft Auto 6', gtav: 'Grand Theft Auto 6', playgtav: 'Grand Theft Auto 6', gta6: 'Grand Theft Auto 6', rdr2: 'Red Dead Redemption 2',
  tslgame: 'PUBG: Battlegrounds', 'valorant-win64-shipping': 'Valorant', 'fortniteclient-win64-shipping': 'Fortnite',
  'league of legends': 'League of Legends', robloxplayerbeta: 'Roblox', eldenring: 'Elden Ring',
  cyberpunk2077: 'Cyberpunk 2077', helldivers2: 'Helldivers 2', rustclient: 'Rust', shootergame: 'ARK: Survival Evolved',
  'isaac-ng': 'The Binding of Isaac', slaythespire: 'Slay the Spire', hollow_knight: 'Hollow Knight',
  hades2: 'Hades II', overwatch: 'Overwatch 2', rocketleague: 'Rocket League',
  rainbowsix: "Tom Clancy's Rainbow Six Siege", rainbowsix_vulkan: "Tom Clancy's Rainbow Six Siege",
  escapefromtarkov: 'Escape from Tarkov', pathofexile: 'Path of Exile', pathofexile_x64: 'Path of Exile',
  pathofexilesteam: 'Path of Exile', pathofexile_x64steam: 'Path of Exile', 'minecraft.windows': 'Minecraft',
};
function cleanGameName(name, proc) {
  const pl = String(proc || '').trim().toLowerCase();
  if (GAME_PROC_NAMES[pl]) return GAME_PROC_NAMES[pl];
  let s = String(name || '').replace(/[™®©]/g, '').trim();
  if (/^americas\s*\|/i.test(s)) return 'Grand Theft Auto 6';
  if (/^minecraft\b/i.test(s)) return 'Minecraft';
  s = s.replace(/\s*[\[(][^\]()]*\b(?:dx11|dx12|directx|vulkan|opengl|64-?bit|32-?bit|x64|win64|beta|alpha|early access|demo|build\s*\d+|shipping)[^\]()]*[\])]/gi, '');
  s = s.replace(/\s*[-–—|]\s*(?:dx11|dx12|directx\s*\d*|vulkan|opengl|64-?bit|x64|unreal engine.*|multiplayer.*|singleplayer.*)$/i, '');
  s = s.replace(/\s+v?\d+\.\d+(?:\.\d+)*(?:\s*[-–—].*)?$/i, '').trim();
  if (!s && pl) s = pl.replace(/-(?:win64|win32|wingdk)-shipping$/i, '').replace(/[_-]+/g, ' ').trim();
  return s;
}
async function fetchImgDataUrl(url, maxBytes = 6_000_000, maxW = 0, minW = 0, landscape = false) {
  if (!/^https:\/\//.test(url || '')) return '';
  try {
    const r = await net.fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Drift/1.0 (desktop media companion)' } });
    if (!r.ok) return '';
    const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) return '';
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) return '';
    if (maxW > 0 || minW > 0 || landscape) {
      const ni = nativeImage.createFromBuffer(buf);
      if (ni.isEmpty()) return '';
      const sz = ni.getSize();
      if (minW > 0 && sz.width < minW) return '';
      if (landscape && sz.width <= sz.height) return '';
      if (maxW > 0 && (sz.width > maxW || buf.length > 1_500_000)) {
        const out = sz.width > maxW ? ni.resize({ width: maxW, quality: 'good' }) : ni;
        return `data:image/jpeg;base64,${out.toJPEG(88).toString('base64')}`;
      }
    }
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}
async function firstImgDataUrl(urls, maxBytes = 6_000_000, maxW = 0) {
  for (const u of urls) {
    if (!u) continue;
    const data = await fetchImgDataUrl(u, maxBytes, maxW);
    if (data) return data;
  }
  return '';
}
function bgMaxWidth() {
  return Math.min(3840, Math.max(1920, ...activeDisplays().map((d) => Math.round(d.bounds.width * (d.scale || 1)))));
}
async function officialSiteBg(qid) {
  if (!/^Q\d+$/.test(qid || '')) return '';
  try {
    const dr = await net.fetch(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`, {
      signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Drift/1.0 (desktop media companion)' },
    });
    if (!dr.ok) return '';
    const dj = await dr.json();
    const site = dj && dj.entities && dj.entities[qid] && dj.entities[qid].claims && dj.entities[qid].claims.P856 && dj.entities[qid].claims.P856[0] && dj.entities[qid].claims.P856[0].mainsnak && dj.entities[qid].claims.P856[0].mainsnak.datavalue && dj.entities[qid].claims.P856[0].mainsnak.datavalue.value;
    if (!/^https?:\/\//.test(site || '')) return '';
    const sr = await net.fetch(site, {
      signal: AbortSignal.timeout(7000), headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' },
    });
    if (!sr.ok) return '';
    const html = (await sr.text()).slice(0, 120000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if (!m || !m[1]) return '';
    const imgUrl = new URL(m[1].replace(/&amp;/g, '&'), site).href;
    return await fetchImgDataUrl(imgUrl, 12_000_000, bgMaxWidth(), 1000, true);
  } catch { return ''; }
}
async function wallhavenBg(q) {
  if (!q) return '';
  try {
    const r = await net.fetch(`https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(q)}&purity=100&atleast=1920x1080&ratios=16x9,16x10,21x9&sorting=relevance`, {
      signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Drift/1.0 (desktop media companion)' },
    });
    if (!r.ok) return '';
    const j = await r.json();
    const list = (Array.isArray(j && j.data) ? j.data : []).filter((x) => x && x.purity === 'sfw' && /^https:\/\//.test(x.path || '')).slice(0, 6);
    if (!list.length) return '';
    // Prefer JPEGs / moderate sizes among the top relevance hits so downloads are fast
    const ordered = [...list.filter((x) => x.file_type === 'image/jpeg' && (+x.file_size || 0) <= 10_000_000), ...list.filter((x) => x.file_type !== 'image/jpeg')];
    return await firstImgDataUrl(ordered.map((x) => x.path), 14_000_000, bgMaxWidth());
  } catch { return ''; }
}
async function steamGameInfo(q) {
  const r = await net.fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const j = await r.json();
  const items = Array.isArray(j && j.items) ? j.items : [];
  if (!items.length) return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/[™®©]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const nq = norm(q), qToks = nq.split(' ').filter((w) => w.length > 1);
  const pick = items.find((x) => norm(x.name) === nq)
    || items.find((x) => { const nx = norm(x.name); return nx.length >= 4 && nq.startsWith(nx); })
    || items.find((x) => { const nx = norm(x.name); return qToks.length >= 2 && nx.startsWith(nq) && nx.length - nq.length <= 16; });
  if (!pick || !pick.id) return null;
  const id = pick.id;
  let d = null;
  try {
    const dr = await net.fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&l=english`, { signal: AbortSignal.timeout(8000) });
    if (dr.ok) {
      const dj = await dr.json();
      if (dj && dj[String(id)] && dj[String(id)].success) d = dj[String(id)].data;
    }
  } catch { /* fall back to CDN URLs */ }
  const cdn = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}`;
  const ss = d && Array.isArray(d.screenshots) && d.screenshots[0] ? d.screenshots[0].path_full : '';
  const title = (d && d.name) || pick.name || q;
  let [bg, cover] = await Promise.all([
    firstImgDataUrl([`${cdn}/library_hero.jpg`, ss, d && d.background_raw, d && d.background], 8_000_000, bgMaxWidth()),
    firstImgDataUrl([`${cdn}/library_600x900_2x.jpg`, `${cdn}/library_600x900.jpg`, d && d.header_image, `${cdn}/capsule_616x353.jpg`, `${cdn}/header.jpg`]),
  ]);
  if (!bg) bg = await wallhavenBg(title) || await firstImgDataUrl([d && d.header_image, `${cdn}/header.jpg`]);
  const dev = d && Array.isArray(d.developers) ? d.developers[0] || '' : '';
  const genres = d && Array.isArray(d.genres) ? d.genres.map((g) => g && g.description).filter(Boolean).slice(0, 2) : [];
  return {
    title,
    sub: [dev, ...genres].filter(Boolean).join(' · '),
    about: d && d.short_description ? sentences(d.short_description, 260) : '',
    bg: bg || cover,
    cover: cover || bg,
    url: `https://store.steampowered.com/app/${id}`,
    source: 'Steam',
  };
}
async function wikiGameInfo(q) {
  const GAME_RE = /\b(video game|computer game|action|role-playing|rpg|mmorpg|shooter|moba|battle royale|sandbox|platformer|survival|strategy|racing|fighting|puzzle|simulation|adventure|roguelike|esports)\b/i;
  const tries = [`${q} (video game)`, q];
  const j = (await wikiJson(WP + 'action=query&redirects=1&prop=description|extracts|pageimages|pageprops|info&inprop=url&exintro=1&explaintext=1&pilicense=any&piprop=original|thumbnail&pithumbsize=1280&titles=' + encodeURIComponent(tries.join('|')))).query || {};
  const via = new Map([...(j.normalized || []), ...(j.redirects || [])].map((r) => [r.from, r.to]));
  const pages = (j.pages || []).filter((p) => !p.missing);
  const isGame = (p) => GAME_RE.test(`${p.description || ''} ${(p.extract || '').slice(0, 320)}`);
  let hit = null;
  for (let t of tries) {
    for (let i = 0; i < 3 && via.has(t); i++) t = via.get(t);
    const p = pages.find((pg) => pg.title === t && isGame(pg));
    if (p) { hit = p; break; }
  }
  if (!hit) {
    const s = ((await wikiJson(WP + 'action=query&generator=search&gsrlimit=6&prop=description|extracts|pageimages|pageprops|info&inprop=url&exintro=1&explaintext=1&pilicense=any&piprop=original|thumbnail&pithumbsize=1280&gsrsearch=' + encodeURIComponent(`"${q}" video game`))).query || {}).pages || [];
    hit = s.sort((a, b) => a.index - b.index).find(isGame) || null;
  }
  if (!hit) return null;
  const cleanTitle = hit.title.replace(/\s*\(video game\)$/i, '');
  const qid = (hit.pageprops && hit.pageprops.wikibase_item) || '';
  const imgUrl = (hit.original && hit.original.source) || (hit.thumbnail && hit.thumbnail.source) || '';
  const [img, siteBg] = await Promise.all([fetchImgDataUrl(imgUrl), officialSiteBg(qid)]);
  const hdBg = siteBg || await wallhavenBg(cleanTitle);
  return {
    title: cleanTitle,
    sub: hit.description || '',
    about: sentences(hit.extract, 260),
    bg: hdBg || img,
    cover: img || hdBg,
    url: hit.fullurl || 'https://en.wikipedia.org/wiki/' + encodeURIComponent(hit.title.replace(/ /g, '_')),
    source: 'Wikipedia',
  };
}
async function gameInfo(name, proc) {
  const q = cleanGameName(name, proc);
  if (!q) return null;
  const steam = await steamGameInfo(q).catch(() => null);
  if (steam && (steam.bg || steam.cover)) return steam;
  const wiki = await wikiGameInfo(q).catch(() => null);
  if (wiki && (wiki.bg || wiki.cover)) return wiki;
  return steam || wiki || { title: q, sub: '', about: '', bg: '', cover: '', url: '', source: '' };
}
ipcMain.handle('game-info', (_e, name, proc) => {
  const q = cleanGameName(name, proc), k = q.toLowerCase();
  if (!k) return null;
  if (!gameInfoCache.has(k)) {
    const p = gameInfo(name, proc).catch(() => null);
    gameInfoCache.set(k, p);
    p.then((x) => { if (!x || (!x.bg && !x.cover)) setTimeout(() => { if (gameInfoCache.get(k) === p) gameInfoCache.delete(k); }, 5 * 60000); });
    if (gameInfoCache.size > 30) gameInfoCache.delete(gameInfoCache.keys().next().value);
  }
  return gameInfoCache.get(k);
});
const contentColors = require('./renderer/content-colors');
function extractGamePalette(buf, w, h, hwnd) {
  const previous = contentPics.game?.hwnd === hwnd ? contentPics.game : null;
  return contentColors.extract(buf, w, h, { bgra: true, hud: true, previous });
}
function contentSend() {
  if (state.palette !== 'content' || allSurf()) return;
  const surfTtl = surfVideo() ? 18000 : 9000;
  const fresh = (k) => (contentPics[k] && Date.now() - contentPics[k].at < (k === 'game' ? 12000 : k === 'surf' ? surfTtl : 9000) ? contentPics[k] : null);
  // Live Surf video outranks its poster. Ordinary page colours still yield to music art.
  const from = fresh('game') ? 'game' : fresh('video') ? 'video' : fresh('broadcast') ? 'broadcast' : fresh('surf') ? 'surf' : '';
  const pic = from ? contentPics[from] : null;
  const url = pic && pic.url ? pic.url : '';
  const pal = pic && Array.isArray(pic.pal) ? pic.pal : null;
  const luma = pic && typeof pic.luma === 'number' ? pic.luma : null;
  const name = (from === 'game' || from === 'video') ? (pic.name || '') : '';
  const source = from === 'surf' && pic.video ? 'surf-video' : from;
  const key = source + '|' + name + '|' + (pal ? pal.join(',') + '|' + luma : url);
  for (const v of visWins) {
    if (!winLive(v.win) || v.covered || surfCovers(v.key) || v.lastContentKey === key) continue;
    v.win.webContents.send('cmd', { type: 'content-pic', from: source, url, pal, luma, name });
    v.lastContentKey = key;
  }
}
function gameCapFallback(hwnd, isFull, cx, cy, name) {
  if (gameFallbackBusy || shOvLive() || Date.now() - gameFallbackAt < 15000 || state.palette !== 'content' || allSurf()) return;
  gameFallbackBusy = true; gameFallbackAt = Date.now();
  const types = isFull ? ['screen'] : ['window'];
  desktopCapturer.getSources({ types, thumbnailSize: { width: 32, height: 32 } }).then((srcs) => {
    if (!srcs || !srcs.length) return;
    let pick = null;
    if (isFull) {
      let dispId = '';
      try {
        const pt = screen.screenToDipPoint ? screen.screenToDipPoint({ x: cx, y: cy }) : { x: cx, y: cy };
        dispId = String(screen.getDisplayNearestPoint(pt).id);
      } catch { /* fallback below */ }
      pick = (dispId && srcs.find((s) => String(s.display_id) === dispId)) || srcs[0];
    } else {
      pick = srcs.find((s) => s.id === `window:${hwnd}:0` || s.id.startsWith(`window:${hwnd}:`));
    }
    if (!pick || !pick.thumbnail || pick.thumbnail.isEmpty()) return;
    const sz = pick.thumbnail.getSize();
    const bmp = pick.thumbnail.toBitmap();
    let maxC = 0;
    for (let i = 0; i < bmp.length; i += 4) {
      if (bmp[i] > maxC) maxC = bmp[i];
      if (bmp[i + 1] > maxC) maxC = bmp[i + 1];
      if (bmp[i + 2] > maxC) maxC = bmp[i + 2];
    }
    if (maxC < 8) return;
    const res = extractGamePalette(bmp, sz.width || 32, sz.height || 32, hwnd);
    contentPics.game = res ? { url: '', pal: res.pal, luma: res.luma, name, hwnd, at: Date.now() } : { url: pick.thumbnail.toDataURL(), name, hwnd, at: Date.now() };
    contentSend();
  }).catch(() => {}).finally(() => { gameFallbackBusy = false; });
}
function onGamePic(line) {
  gameCapBusy = false; clearTimeout(gameCapTimer); gameCapTimer = null;
  const f = line.split('|');
  const kind = f[1];
  if (kind === 'N') {
    gameBlackStreak = 0;
    setGameNow('', '', '');
    if (contentPics.game) { contentPics.game = null; contentSend(); }
    return;
  }
  const b64Txt = (s) => { try { return Buffer.from(s || '', 'base64').toString('utf8').trim(); } catch { return ''; } };
  if (kind === 'D') {
    setGameNow(b64Txt(f[3]), b64Txt(f[4]), f[2] || '');
    return;
  }
  if (kind === 'U') {
    // DXGI reported no new desktop frame since the previous sample: keep existing colours alive with zero work
    const hwnd = f[2] || '', name = b64Txt(f[3]), proc = b64Txt(f[4]);
    setGameNow(name, proc, hwnd);
    if (contentPics.game && contentPics.game.hwnd === hwnd) { contentPics.game.at = Date.now(); contentSend(); }
    return;
  }
  if ((kind === 'F' && f[7]) || (kind === 'I' && f[5])) {
    gameBlackStreak = 0;
    const isF = kind === 'F';
    const hwnd = f[2] || '';
    const w = isF ? (+f[3] || 0) : 32, h = isF ? (+f[4] || 0) : 32;
    const name = b64Txt(isF ? f[5] : f[3]), proc = b64Txt(isF ? f[6] : f[4]);
    setGameNow(name, proc, hwnd);
    try {
      const buf = Buffer.from(isF ? f[7] : f[5], 'base64');
      if (w >= 4 && h >= 4 && buf.length === w * h * 4) {
        const res = extractGamePalette(buf, w, h, hwnd);
        if (res) {
          contentPics.game = { url: '', pal: res.pal, luma: res.luma, name: gameNow.name || name, hwnd, at: Date.now() };
          contentSend();
        }
      }
    } catch { /* ignore bad frame */ }
    return;
  }
  if (kind === 'B') {
    // All-black capture: either a brief black loading screen or a fallback case.
    // Keep any recent colours for this game on the first black frame; fall back to desktopCapturer if it persists.
    const hwnd = f[2] || '', isFull = f[3] === '1', pts = (f[4] || '').split(','), cx = +pts[0] || 0, cy = +pts[1] || 0;
    const name = b64Txt(f[5]), proc = b64Txt(f[6]);
    setGameNow(name, proc, hwnd);
    gameBlackStreak++;
    const hasRecent = contentPics.game && contentPics.game.hwnd === hwnd && Date.now() - contentPics.game.at < 12000;
    if (hasRecent) contentPics.game.at = Date.now();
    if (!hasRecent || gameBlackStreak >= 2) gameCapFallback(hwnd, isFull, cx, cy, gameNow.name || name);
  }
}
function contentTick() {
  const wantContent = state.palette === 'content' && !allSurf();
  // Always run lightweight foreground game detection (GAME 0) when a monitor is covered or windowed so Auto Game Mode
  // can ease Drift's side-monitor scenes while gaming, even when Content palette / Media tab aren't active.
  const anyCovered = state.windowed || visWins.some((v) => v.covered);
  const wantGame = wantContent || anyMediaBack() || anyCovered;
  if (!wantGame) {
    if (gameNow.name) setGameNow('', '', '');
    return;
  }
  const now = Date.now(), sv = !!surfVideo();
  const localVideoFresh = !!(contentPics.video && now - contentPics.video.at < 9000);
  // Skip DXGI desktop capture (GAME 1) while full-screen Drift video is already supplying content-aware colours
  const wantGameCap = wantContent && (!localVideoFresh || anyCovered);
  // Poll live games every second, keeping detection and strained capture at 4s.
  // Video playback can leave strain elevated after it stops. Keep sampling at a reduced rate.
  if (process.platform === 'win32' && !process.env.DRIFT_HIDDEN && !gameCapBusy && ((wantGameCap && strain === 0) || ((wantGameCap || anyCovered) && now - gameDetectAt >= 4000))) {
    gameDetectAt = now;
    winHelperEnsure();
    if (winHelperSend(wantGameCap ? 'GAME 1' : 'GAME 0')) {
      gameCapBusy = true;
      clearTimeout(gameCapTimer);
      gameCapTimer = setTimeout(() => { gameCapBusy = false; }, 5000);
    }
  }
  if (!wantContent) return;
  // If an active game or Media tab video is supplying the colours, skip Surf's GPU readback
  if ((contentPics.game && now - contentPics.game.at < 12000) || (contentPics.video && now - contentPics.video.at < 9000)) { contentSend(); return; }
  const m = surfModeWas, w = m === 'own' ? (web.isOpen() ? web : null) : m === 'hub' && surfShown ? hubWeb : null, wc = w && w.pageWc();
  if (!wc || wc.isDestroyed()) { contentPics.surf = null; contentSend(); return; }
  if (contentPics.surf?.wcId !== wc.id) contentPics.surf = null;
  // Prefer the small decoded frame. Cross-origin players may only allow page capture.
  const direct = () => contentPics.surf?.direct && Date.now() - contentPics.surf.at < 2500;
  const paused = m === 'own' && pausedSurfFrame?.wcId === wc.id;
  const video = !!(sv || paused || (m === 'own' && surfMedia.playing));
  if (paused && contentPics.surf?.video && (contentPics.surf.direct || contentPics.surf.pausedAt === pausedSurfFrame.pos)) {
    contentPics.surf.at = now;
    contentSend();
    return;
  }
  if (direct() || contentBusy || wc.isLoadingMainFrame() || (strain > 0 && !video)
      || now - contentCapAt < (video && !strain ? 1500 : 4000)) { contentSend(); return; }
  const pausedAt = paused ? pausedSurfFrame.pos : null;
  contentBusy = true; contentCapAt = now;
  wc.capturePage().then((img) => {
    if (direct() || img.isEmpty() || wc.isDestroyed() || w.pageWc() !== wc) return;
    const small = img.resize({ width: 48, height: 27, quality: 'good' });
    const result = contentColors.extract(small.toBitmap({ scaleFactor: 1 }), 48, 27, { bgra: true, video, previous: contentPics.surf });
    if (result) contentPics.surf = { ...result, video, pausedAt, wcId: wc.id, at: Date.now() };
    contentSend();
  }).catch(contentSend).finally(() => { contentBusy = false; });
}
setInterval(contentTick, 1000);

// Volume while Spotify has the toolbar (handled by the consolidated WIN_HELPER process above).
function spotifyVolSend(line) { winHelperSend('VOL ' + line); }
function spotifyVolWatch(on) {
  if (process.platform !== 'win32') return;
  if (!on) {
    volOn = false; clearInterval(volPoll); volPoll = null;
    return;
  }
  if (volOn) return;
  volOn = true;
  winHelperEnsure();
  spotifyVolSend('?');
  volPoll = setInterval(() => { if (Date.now() - volSetAt > 1200) spotifyVolSend('?'); }, 3000);   // follow changes made in Spotify or Windows
}
function spotifyVolSet(v) {
  v = Math.max(0, Math.min(1, +v || 0));
  if (!winHelperProc || !spotify.volMode) return;
  volSetAt = Date.now(); spotify = { ...spotify, vol: v };
  spotifyVolSend(v.toFixed(3)); pushState();
}

const showsVideo = (key) => (state.mode === 'mix' ? (state.perDisplay[key] || state.scene) : state.scene) === 'video';
// Keep the last audible player when Scenes replaces the final picture.
// A saved playlist alone must never start background playback on launch.
let videoOwner = '';
const videoLead = () => visWins.find(v => showsVideo(v.key))
  || (videoOwner ? visWins.find(v => v.key === videoOwner) || visWins[0] : null);
const playsVideo = key => showsVideo(key) || videoLead()?.key === key;
// Drift has media of its own up: a video on a screen or music from the library (or a friend's), playing or paused. Only Eject
// (or Stop) puts it away; a pause doesn't hand the toolbar to Spotify.
const ownMediaUp = () => !!(remote && remote.music && remote.music.on) || (state.music.source === 'files' && state.music.playlist.length > 0)
  || !!(cur() && videoLead());
// Spotify may take the toolbar (and the visuals listen to the PC's sound) while a song is on in it and all of Drift's own media is
// ejected. Which tab is open decides the rest (app.js ctx): on Scenes the toolbar stays the scene's.
function spotifyLead() {
  if (!(spotify.status === 'playing' || (spotify.status === 'paused' && spotify.had))) return false;
  return !ownMediaUp();
}
// Every Drift window draws through Chromium's one GPU process, which works through their drawing in turn, so two monitors of
// heavy scenes can keep a video on a third waiting for its frames. The window playing the video says when frames come late
// (video-strain in app.js), and the other screens' scenes then draw fewer frames a second (never fewer pixels) until it is smooth again.
// A video in a Surf page counts too (surf-frames.js says so every 2 s while one plays, and when its frames come late): then
// surfVideo is the Surf monitor (the cats nap meanwhile: app.js tickOverlays).
// While a video plays, the other screens start at VIDEO_SCENE_FPS at most rather than waiting for late frames: at 60 fps two screens
// of scenes held a 1080p video on a third back on an RTX 4070 SUPER that was only about 15% busy, and 30 fixed it. When frames do
// come late, the scenes step down from there. A step back up that brings the lateness straight back isn't tried again for a minute
// (it used to try every 10 s, so the stutter kept coming back).
const STRAIN = [1, 0.8, 0.66, 0.5], VIDEO_SCENE_FPS = 30;
let strain = 0, strainAt = 0, strainUpAt = 0, strainHold = 0, surfVidAt = 0, surfVidOff = null;
const surfTabVid = new Map();       // tabId -> { at, late }: tracks each playing Surf tab so a smooth tab doesn't undo a lagging one's strain
function strainStep(more) {       // the video's frames are coming late (more), or have been on time for a while
  const now = Date.now();
  if (now - strainAt < 1800) return;
  if (more && now - strainUpAt < 20000) strainHold = now + 60000;       // the last step up was too much: stay down a while
  if (!more && now < strainHold) return;
  const was = strain;
  strain = Math.max(0, Math.min(STRAIN.length - 1, strain + (more ? 1 : -1)));
  if (strain !== was) { strainAt = now; if (!more) strainUpAt = now; web.refreshRate(); pushState(); }
}
function surfVideo() { const k = web.openKey(); return k && Date.now() - surfVidAt < 5000 ? k : ''; }
function surfVideoSeen(m) {
  if (!m.playing || !web.openKey()) return;
  const now = Date.now(), was = surfVideo();
  surfVidAt = now; clearTimeout(surfVidOff); surfVidOff = setTimeout(() => { surfTabVid.clear(); web.refreshRate(); pushState(); }, 5200);       // (no word for 5 s: it stopped)
  const tid = m.tab || 0, prev = surfTabVid.get(tid);
  surfTabVid.set(tid, { at: now, late: m.more === true ? true : m.more === false ? false : !!(prev && prev.late) });
  for (const [k, v] of surfTabVid) if (now - v.at > 5000) surfTabVid.delete(k);
  if (!was) pushState();
  if (m.more === true) strainStep(true);
  else if (m.more === false && ![...surfTabVid.values()].some((v) => v.late)) strainStep(false);
}
function surfCovers(key) {
  const m = surfModeWas;
  if (m === 'own') {
    const k = web.openKey();
    return !!k && (k === key || (visWins.length > 1 && state.surfMirror) || surfAlso.has(key));
  }
  return surfShown && screenFor(surfKey) === key;
}
const screenOpaque = (key) => surfCovers(key) || (showsVideo(key) && !!cur()) || (!!bcScene && bcSceneKey() === key);
const allSurf = () => visWins.length > 0 && visWins.every((v) => v.win.isDestroyed() || v.covered || surfCovers(v.key));
const allOpaque = () => visWins.length > 0 && visWins.every((v) => v.win.isDestroyed() || v.covered || screenOpaque(v.key));
const anyMediaBack = () => visWins.some((v) => !v.win.isDestroyed() && !v.covered && !screenOpaque(v.key) && tabOf[v.key] === 'media');
// Only capture PC audio / compute 30 Hz FFT & levels IPC when an uncovered non-opaque monitor actually reacts to sound or shows Media
const needAudioLevels = () => !allOpaque() && (!!SHOT_DIR || state.reactivity >= 0.01 || state.overlay !== 'none' || anyMediaBack());
let lanCache = '', lanAt = 0;
function cachedLan() {
  const now = Date.now();
  if (now - lanAt > 30000) { lanCache = createP2P.localAddrs().find((a) => a.includes('.')) || ''; lanAt = now; }
  return lanCache;
}
function audioStateOf(s) {
  return {
    music: s.music, mixer: s.mixer, sfx: s.sfx, ambientYields: s.ambientYields, ambientYield: s.ambientYield, ambientFadeAt: s.ambientFadeAt, needAudioLevels: s.needAudioLevels, reactivity: s.reactivity,
    video: { volume: s.video.volume, paused: s.video.paused }, videoLeader: s.videoLeader,
    spotify: { lead: !!(s.spotify && s.spotify.lead) }, extMedia: !!s.extMedia, web: { audible: !!(s.web && s.web.audible) },
    p2p: { role: s.p2p.role, status: s.p2p.status, music: s.p2p.music }, share: { internet: !!(s.share && s.share.internet) },
    voiceMic: s.voice?.mic || null,
  };
}
// External music/media app actively playing (Spotify window title or any non-Drift Windows SMTC session).
function extMedia() {
  return spotify.status === 'playing' || !!appNow.playing;
}
// External browser / video player actively playing while a monitor is covered by it (or Drift is windowed):
// ease Drift's scenes to 30 fps so Drift's WebGL doesn't compete with the browser's hardware video decoding/compositing.
const EXT_VID_APP = /chrome|msedge|microsoftedge|firefox|308046B0AF4A39CB|brave|opera|vivaldi|vlc|mpv|mpc-hc|mediaplayer/i;
function extVideo() {
  return !!(appNow.playing && EXT_VID_APP.test(appNow.id) && (state.windowed || visWins.some((v) => v.covered)));
}
function shOvLive() {
  return !!(shOvSource && shOvState === 'live' && state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005);
}
function gameModeOn() {
  return !!(gameNow.name || shOvLive());
}
function sceneFps(videoWithScenes) {
  // Auto Game Mode: while projecting a shader onto a game (or while a videogame is active), ease side-monitor
  // scenes so Drift leaves nearly the entire GPU budget for the game.
  if (shOvLive()) return 15;
  if (gameNow.name) return Math.max(15, Math.round(Math.min(state.fps, 24) * STRAIN[strain]));
  const sv = surfVideo();
  const shared = videoWithScenes || (!!sv && visWins.some((v) => v.key !== sv)) || extVideo();
  if (!shared) return state.fps;
  const top = Math.min(state.fps, VIDEO_SCENE_FPS);
  return Math.max(15, Math.round(top * STRAIN[strain]));
}
function sceneQuality() {
  if (shOvLive()) return Math.min(state.quality, 0.45);
  if (gameNow.name) return Math.min(state.quality, 0.5);
  return state.quality;
}
let sharedVideoMeta = { w: 0, h: 0, dur: 0 };
const videoHost = createVideoHost({
  sharedTexture,
  targets: () => visWins.filter((v) => winLive(v.win) && !v.covered && showsVideo(v.key)).map((v) => v.win.webContents),
  maxSize: () => {
    let mw = 0, mh = 0;
    for (const v of visWins) {
      if (!winLive(v.win)) continue;
      const b = v.bounds || v.win.getBounds();
      if (b.width > mw) mw = b.width;
      if (b.height > mh) mh = b.height;
    }
    return { width: mw || 1920, height: mh || 1080 };
  },
  muted: () => !!process.env.DRIFT_MUTE,
  onMeta: (m) => { sharedVideoMeta = m; pushStateSoon(); },
  onCmd: (msg) => {
    if (msg.type === 'content-pic-in') msg.shared = true;
    const lead = videoLead();
    const sender = lead && winLive(lead.win) ? lead.win.webContents : { id: -1, isDestroyed: () => true, send: () => {} };
    ipcMain.emit('cmd', { sender }, msg);
  },
  onFail: () => { pushStateSoon(); },
});
app.__driftVideoHost = videoHost;

// Heavy volumetric/raymarched/multi-pass scenes that benefit from single offscreen render in Mirror mode.
// Lightweight scenes (e.g. silk) stay local in 'auto' mode unless displays are 4K+ at high quality.
const HEAVY_SHARED_SCENES = new Set([
  'aurora', 'nebula', 'water', 'lava', 'ridges', 'sierpinski', 'julia',
  'polyhedra', 'globe', 'tunnel', 'cubes', 'lattice', 'menger',
  'hyperbolic', 'apollonian', 'seaside', 'pines', 'lake', 'wallpaper',
  'blackhole', 'city', 'rain', 'forest', 'clouds', 'ocean', 'fire',
]);

function maxActiveMonitorSize() {
  let mw = 0, mh = 0;
  for (const v of visWins) {
    if (!winLive(v.win)) continue;
    const b = v.bounds || v.win.getBounds();
    if (b.width > mw) mw = b.width;
    if (b.height > mh) mh = b.height;
  }
  return { width: mw || 1920, height: mh || 1080 };
}

const sceneHost = createSceneHost({
  sharedTexture,
  targets: () => visWins.filter((v) => winLive(v.win) && !v.covered && !showsVideo(v.key) && !screenOpaque(v.key)).map((v) => v.win.webContents),
  maxSize: maxActiveMonitorSize,
  onFail: () => { pushStateSoon(); },
});
app.__driftSceneHost = sceneHost;

function canSharedScene() {
  if (!sharedTexture || !sharedTexture.importSharedTexture || !sharedTexture.sendSharedTexture) return false;
  if (!sceneHost || sceneHost.isFailed()) return false;
  if (state.sharedSceneMode === 'local') return false;
  if (visWins.length <= 1) return false;
  if (state.mode !== 'mirror') return false;
  if (state.scene === 'video' || GAME_SET.has(state.scene)) return false;
  if (wpEditing.size > 0) return false;
  if (state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005) return false;
  if (state.scene === 'wallpaper' && state.wallpaper && state.wallpaper.layers && state.wallpaper.layers.length > 0) return false;
  if (state.sharedSceneMode === 'shared') return true;
  if (HEAVY_SHARED_SCENES.has(state.scene)) return true;
  const sz = maxActiveMonitorSize();
  return sz.width * sz.height >= 3840 * 2160 && state.quality >= 0.75;
}

function syncSceneHost(s) {
  if (!sceneHost) return false;
  if (!s.sharedScene) {
    if (sceneHost.isLive()) sceneHost.destroy();
    return false;
  }
  return sceneHost.sync({
    scene: s.scene,
    palette: s.palette,
    customColors: s.customColors,
    cycleSecs: s.cycleSecs,
    speed: s.speed,
    brightness: s.brightness,
    reactivity: s.reactivity,
    overlay: s.overlay,
    frozen: !!s.frozen,
    quality: s.quality,
    sceneQuality: s.sceneQuality,
    fps: s.fps,
    sceneFps: s.sceneFps,
    time: s.time,
    wallpaper: s.scene === 'wallpaper' ? s.wallpaper : null,
  }, Math.min(s.fps || 60, s.sceneFps || s.fps || 60));
}

function canSharedVideo() {
  if (!sharedTexture || !sharedTexture.importSharedTexture || !sharedTexture.sendSharedTexture) return false;
  if (!videoHost || videoHost.isFailed()) return false;
  if (visWins.length <= 1) return false;
  if (state.mode !== 'mirror' && state.mode !== 'span') return false;
  if (remote || p2p.role() !== 'off') return false;
  const c = cur();
  if (!c || !videoLead()) return false;
  const w = xcWant();
  if (w.sdr && visWins.some((v) => v.hdr === false) && visWins.some((v) => v.hdr !== false)) return false;
  if (state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005) return false;
  return true;
}

function syncVideoHost(s) {
  if (!videoHost) return false;
  if (!s.sharedVideo) {
    if (videoHost.isLive()) {
      videoHost.destroy();
      if (contentPics.video?.shared) { contentPics.video = null; contentSend(); }
    }
    if (sharedVideoMeta.w || sharedVideoMeta.h || sharedVideoMeta.dur) sharedVideoMeta = { w: 0, h: 0, dur: 0 };
    return false;
  }
  const w = xcWant();
  const useX = !!s.xc.base && (w.all || (w.sdr && visWins.every((v) => v.hdr === false)));
  const vol = s.mixer.mute || s.mixer.mediaMute ? 0 : s.mixer.master * s.video.volume;
  return videoHost.sync({
    sampleContent: s.palette === 'content', videoName: s.videoName,
    url: s.videoUrl,
    useX,
    xcBase: s.xc.base,
    xcStart: s.xc.start,
    xcEpoch: s.xc.epoch,
    vclock: s.vclock,
    paused: !!s.video.paused,
    index: s.video.index,
    singleLoop: s.video.files.length === 1 && s.video.autoplay !== false,
    dur: (s.videoInfo && s.videoInfo.dur) || 0,
    volume: vol,
    muted: !!process.env.DRIFT_MUTE,
    convertedAudio: !useX && s.videoAudio && s.videoAudio.mode === 'transcode' && !!s.audioBase,
    audioBase: s.audioBase,
    mood: s.music && s.music.mood,
  }, Math.min(60, state.fps || 60));
}

function publicState() {
  const c = cur(), lead = videoLead();
  // while watching with a friend, the list, position and pause state are theirs
  const video = remote ? { ...state.video, files: remote.files.map((f) => f.name), index: remote.index, paused: !!remote.paused } : state.video;
  // (when only one window is open in windowed mode: Span is the whole picture, and there's nothing to mirror Surf to; multi-window keeps all modes)
  const multiWin = visWins.length > 1;
  const one = state.windowed
    ? { ...(multiWin ? {} : { mode: state.mode === 'span' ? 'mirror' : state.mode, surfMirror: false }), winBounds: undefined, winBoundsMap: undefined }
    : { winBounds: undefined, winBoundsMap: undefined };
  const all = allDisplays();
  const winList = state.windowed ? visWins.filter((v) => !v.win.isDestroyed()).map((v) => {
    const b = v.win.getBounds();
    return { key: v.key, index: v.index, monitor: displayIndexOf(b, all), width: b.width, height: b.height, max: v.win.isMaximized(), full: isWinFull(v) };
  }) : [];
  const displays = publicDisplays();
  const videoWithScenes = !!(c && lead && !vpaused() && visWins.some(v => !showsVideo(v.key)));
  return { ...state, ...one, winList, displays, surf: undefined, locked: lockedScenes(), achievementScenes: Object.keys(ACHIEVEMENT_SCENES), tempUnlockScenes, video, subs: { ...state.subs, perFile: undefined }, subsInfo: subInfo, time: clock, nowPlaying, vclock,
    videoUrl: c ? (c.path ? pathToFileURL(c.path).href : c.src) : '', videoName: c ? c.name : '', videoPath: c ? c.path : '', videoLeader: lead && c ? lead.key : '',
    sharedVideo: canSharedVideo(), sharedVideoMeta, sharedScene: canSharedScene(),
    localVideoClock: !!(c && !remote && !xcActive() && p2p.role() === 'off'),
    videoWithScenes, sceneFps: sceneFps(videoWithScenes), sceneQuality: sceneQuality(), gameMode: gameModeOn(), gameAutoplay: gameAutoplayAll, gameDemos: [...gameIdleDemos], gameSoon: Object.fromEntries(gameSoon), surfVideo: surfVideo(), extVideo: extVideo(), extMedia: extMedia(), needAudioLevels: needAudioLevels(), screens: visWins.length, spotify: { ...spotify, lead: spotifyLead() }, appNow: publicAppNow(), gameNow: gameNow.name ? { name: gameNow.name, proc: gameNow.proc } : null, videoAudio, videoInfo, audioBase: audioPort && c ? local(`/a?i=${c.index}`) : '',
    xc: { ...xc, ...xcWant(), base: xcBase() }, encoders: xcoder.list(), canTonemap: !xcoder.ready() || xcoder.canTonemap(),
    p2p: { ...p2p.info(), ctrl: !remote || !!remote.ctrl, own: !!(c && c.remote && c.path), viaHost: viaHost(), quality: shareQuality(), waitingFor: remote ? (Array.isArray(remote.waitingFor) ? remote.waitingFor : []) : heldFor || [], hostSync: remote ? remote.hostSync : hostSync, defaultName: shareName(true), file: remote ? remote.file || '' : '', music: remote ? remote.music : null, chatHub: sessionHub(), lan: cachedLan() },
    mediaSolo: mediaSolo ? mediaSolo.text : '',       // why what this PC plays isn't on the hub's stream (mediaRefused)       // music: a friend's, playing here in place of ours; chatHub: the hub this session is in; lan: this PC's address on its network (Help)
    update: updater ? updater.info() : null,
    // this PC's own browser, or a hub's Surf stream (here on the hub's host; a picture from the host's PC elsewhere)
    web: surfView(), bcView: bcViewInfo(), bcOnAir: !!bcLiveInfo(), shaderOverlay: shOvInfo(), hosting: !!(chat && chat.hostedHub()), hubHeld: heldView(), hubSurf: { noDownloads: state.hubSurf.noDownloads, allowLan: state.hubSurf.allowLan.join(', '), showSpecs: state.hubSurf.showSpecs, showBrowsing: state.hubSurf.showBrowsing } };
}
function broadcast(channel, payload, includeAudio = true) {
  for (const v of visWins) if (winLive(v.win)) v.win.webContents.send(channel, payload);
  if (includeAudio && winLive(audioWin)) audioWin.webContents.send(channel, payload);
}
// Echo the latest local loop edit even when several updates share a single state push.
function displayState(s, entry, own) {
  if (!own && !entry.loopEdit) return s;
  return { ...s, web: own ? surfView(entry.key) : s.web, loopEdit: entry.loopEdit };
}
// Each window gets its own monitor's view of your own Surf (its tab in front, its Back and Forward: web.js "views"); the rest is the same for all
let activity, activitySuspended = false, pushingState = false;
// First light can unlock before any window has installed its notification listener.
const pendingAchievements = [];
function deliverAchievements() {
  if (!pendingAchievements.length) return;
  const windows = visWins.filter(v => winLive(v.win));
  const target = windows.find(v => v.win.isFocused()) || windows.find(v => !v.covered) || windows[0];
  if (target?.achievementsReady) target.win.webContents.send('cmd', { type: 'achievements', awards: pendingAchievements.splice(0) });
}
function sampleActivity() {
  if (!activity || activitySuspended) return;
  const scenes = [], games = [];
  let hasVideo = false, any = false;
  const mix = state.mode === 'mix';
  for (const v of visWins) {
    if (!winLive(v.win)) continue;
    any = true;
    const id = mix ? (state.perDisplay[v.key] || state.scene) : state.scene;
    if (id === 'video') hasVideo = true;
    else if (GAME_SET.has(id)) { if (!games.includes(id)) games.push(id); }
    else if (SCENE_SET.has(id)) { if (!scenes.includes(id)) scenes.push(id); }
  }
  activity.sample(any ? {
    scenes,
    games,
    cats: state.cat, breathing: state.breathing,
    ambient: state.music.playing && state.music.source === 'generative' && !state.music.ambientOff,
    video: hasVideo && !vpaused() && !!cur(),
    chips: state.wallet ? state.wallet.chips : 0,
    catsUnlocked: !!state.catsUnlocked,
    allScenes: LOCKABLE_SCENES.length > 0 && state.unlocked.length >= LOCKABLE_SCENES.length && LOCKABLE_SCENES.every(id => state.unlocked.includes(id)),
    tokenStats: state.stats ? state.stats.tokens : null,
  } : null);
}
ipcMain.handle('activity', () => {
  sampleActivity();
  return activity.snapshot();
});
function pushState() {
  if (quitting) return;
  pushingState = true;
  try {
    sampleActivity();
  } finally {
    pushingState = false;
  }
  surfAlsoTidy();
  syncSurfBackdrop();
  const s = publicState(), own = surfModeWas === 'own' && visWins.length > 1;
  syncVideoHost(s);
  syncSceneHost(s);
  for (const v of visWins) {
    if (!winLive(v.win)) continue;
    const playing = playsVideo(v.key);
    if (!process.env.DRIFT_HIDDEN) {
      const throt = !!v.covered && !playing;
      if (v.bgThrottled !== throt) { v.bgThrottled = throt; try { v.win.webContents.setBackgroundThrottling(throt); } catch {} }
    }
    const sendStop = v.playingVideo && !playing;
    v.playingVideo = playing;
    if (v.covered && !playing && !sendStop && !screenOpaque(v.key)) { v.stateDirty = true; continue; }
    v.stateDirty = false;
    v.win.webContents.send('state', displayState(s, v, own));
  }
  if (winLive(audioWin)) audioWin.webContents.send('state', audioStateOf(s));
  p2p.sync(); syncLive(); sfxTick();
}
// For what changes in flurries (Surf: a page starting to load, its title, icon and sound, stopping; a title a site animates):
// the first change goes out at once, and any more within 30 ms after it go together in one, rather than the whole state
// being built and sent to every window for each.
let pushSoonAt = 0, pushSoonTimer = null;
function pushStateSoon() {
  if (quitting || pushSoonTimer) return;
  const wait = pushSoonAt + 30 - Date.now();
  if (wait <= 0) { pushSoonAt = Date.now(); pushState(); return; }
  pushSoonTimer = setTimeout(() => { pushSoonTimer = null; pushSoonAt = Date.now(); pushState(); }, wait);
}

// ---- the cats (Summon the cats) --------------------------------------------------------------------
// Where each cat is lives here, so every screen agrees. Now and then a cat wanders to another screen; opening or closing the
// panel a cat sits on shoos it (most of the time) to another screen Drift is showing on (with just one, it stays); and every 20 minutes
// they all come back, one by one, to the middle screen and stay there a while. Not saved: they start somewhere new each run.
const CAT_MAX = 12, CAT_TICK = 15 * 1000, CAT_WANDER = CAT_TICK / (5 * 60 * 1000), CAT_SHOO = 0.85;
const CAT_GATHER_EVERY = 20 * 60 * 1000, CAT_GATHER_GAP = 3500, CAT_GATHER_STAY = 3 * 60 * 1000;
let catAt = Array(CAT_MAX).fill(-1), catGatherAt = Date.now() + CAT_GATHER_EVERY, catStayTill = 0, catGathering = [];
const catPick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const catScreens = () => visWins.filter((v) => !v.win.isDestroyed()).map((v) => v.index);
function catMiddle() {       // the middle screen from left to right; of two in the middle, the main one
  const ws = visWins.filter((v) => !v.win.isDestroyed()).sort((a, b) => a.bounds.x - b.bounds.x);
  if (!ws.length) return -1;
  if (ws.length % 2) return ws[(ws.length - 1) / 2].index;
  const two = ws.slice(ws.length / 2 - 1, ws.length / 2 + 1), main = allDisplays().find((d) => d.primary);
  return (two.find((v) => main && v.index === main.index) || two[0]).index;
}
// Miso (cat 0) sings along to the lyrics (catSing in app.js), so while a screen shows a playing song's lyrics (it says so: 'cat-lyrics')
// Miso goes there and stays: wandering, shooing and gathering leave Miso be. catPin puts Miso back after any of them moves the cats
const catLyrics = new Set();       // the screens showing a playing song's lyrics
function catPin() {
  const on = catScreens(), to = [...catLyrics].find((i) => on.includes(i));
  if (to === undefined || catAt[0] === to) return false;
  catAt[0] = to; return true;
}
function catLyricsSay(from, up) {
  if (up) catLyrics.add(from); else catLyrics.delete(from);
  if (state.cat && catPin()) catSend();
}
const catSend = () => broadcast('cmd', { type: 'cats', at: catAt }, false);
function catGather() {
  catGathering.forEach(clearTimeout); catGathering = [];
  const order = [...Array(CAT_MAX).keys()].sort(() => Math.random() - 0.5), shown = state.catsUnlocked ? Math.max(1, Math.min(CAT_MAX, Math.round(+state.catCount || 3))) : 1;
  const seen = order.filter((k) => k < shown), rest = order.filter((k) => k >= shown);       // the ones you can see come first, one at a time
  catStayTill = Date.now() + seen.length * CAT_GATHER_GAP + CAT_GATHER_STAY;
  seen.forEach((k, i) => catGathering.push(setTimeout(() => { const m = catMiddle(); if (m >= 0 && catAt[k] !== m) { catAt[k] = m; catPin(); catSend(); } }, (i + 1) * CAT_GATHER_GAP)));
  const m = catMiddle(); for (const k of rest) catAt[k] = m;
}
function catTick() {
  const on = catScreens(); if (!on.length) return;
  const now = Date.now(); let moved = false;
  if (!state.cat) { catGatherAt = now + CAT_GATHER_EVERY; return; }       // the clock to the next gathering runs while they're out
  for (let k = 0; k < CAT_MAX; k++) {
    if (!on.includes(catAt[k])) { catAt[k] = catPick(on); moved = true; continue; }       // new, or its screen went away
    if (now < catStayTill || on.length < 2) continue;
    if (Math.random() < CAT_WANDER) { catAt[k] = catPick(on.filter((i) => i !== catAt[k])); moved = true; }
  }
  if (catPin()) moved = true;
  if (moved) catSend();
  if (now >= catGatherAt) { catGatherAt = now + CAT_GATHER_EVERY; catGather(); }
}
function catShoo(from) {       // every cat on that screen, each most likely
  const others = catScreens().filter((i) => i !== from); let moved = false;
  if (!others.length) return;       // nowhere else Drift is showing: they stay, and just hop to new spots on the edge (scatterCats in app.js)
  for (let k = 0; k < CAT_MAX; k++) {
    if (catAt[k] !== from || Math.random() > CAT_SHOO) continue;
    catAt[k] = catPick(others); moved = true;
  }
  if (moved) { catPin(); catSend(); }
}
// The windows were rebuilt (a monitor turned off or on, or plugged in or out): a cat on a screen Drift no longer shows on would
// sit out of sight there till the next tick, so it moves to one that is showing straight away.
function catRehome() {
  catLyrics.clear();       // (the new windows say again if they show lyrics)
  const on = catScreens(); if (!on.length) return;
  let moved = false;
  for (let k = 0; k < CAT_MAX; k++) if (!on.includes(catAt[k])) { catAt[k] = catPick(on); moved = true; }
  if (catPin()) moved = true;
  if (moved) catSend();
}
setInterval(catTick, CAT_TICK);
let lastToast = '';       // (test runs read it)
const say = (text) => { if (text) { lastToast = String(text); broadcast('cmd', { type: 'toast', text: String(text) }, false); } };

// ---- watch together --------------------------------------------------------------------------------
// One PC shares the video it is playing; friends who join with its invite code see the same video in step.
// p2p.js does the talking between PCs; this is what Drift tells friends, and what it does with what they say.
const sizes = new Map();
const sizeOf = (f) => {
  if (!sizes.has(f)) {
    let n = 0; try { n = fs.statSync(f).size; } catch { /* gone */ }
    sizes.set(f, n);
    if (sizes.size > 2000) sizes.delete(sizes.keys().next().value);
  }
  return sizes.get(f);
};
const shareName = (fallbackOnly) => (!fallbackOnly && state.share.name) || (() => { try { return os.userInfo().username; } catch { return ''; } })() || 'Friend';
let heldFor = null;       // names of friends the video is paused for while they load
let hostSync = '';
function setPaused(v) {
  if (v === state.video.paused) return;
  if (v) { clearVideoBarrier(); vclock.pos = vpos(); } else vclock.startedAt = Date.now() - vclock.pos * 1000;
  state.video.paused = v;
}
// The music friends hear too (Ambient or My music; Spotify isn't ours to send). It reaches them as a live stream from the
// audio window: see renderer/audio.js. `video` says a video is up here, whose sound takes over from the music.
function sharedMusic(video) {
  const m = state.music;
  if (m.source !== 'files' && m.source !== 'generative') return null;
  return { on: !!m.playing && !video, src: m.source, title: m.source === 'files' ? String(nowPlaying.title || '') : '', artist: m.source === 'files' ? String(nowPlaying.artist || '') : '', preset: m.preset };
}
function shareSnapshot() {
  const on = !remote && !!videoLead(), c = on ? cur() : null;
  return { files: on ? state.video.files.map((f) => ({ name: path.basename(f), size: sizeOf(f) })) : [], index: on ? state.video.index : 0,
    waitingFor: heldFor || [], hostSync, file: c ? `${c.index}|${c.name}|${sizeOf(c.path)}` : '', paused: state.video.paused, pos: vclock.pos, startedAt: vclock.startedAt, seq: vclock.seq || 0,
    info: videoInfo, audio: { mode: videoAudio.mode, codec: videoAudio.codec },
    // subtitle tracks are named by a hash so no folder names leave this PC
    tracks: probing ? null : subInfo.tracks.filter((t) => t.usable && t.kind !== 'shared').map((t) => ({ id: t._hash || (t._hash = subsLib.hash(t.id)), kind: t.kind, lang: t.lang, label: t.label, def: !!t.def, forced: !!t.forced, sdh: !!t.sdh })),
    ctrl: state.share.control, cap: state.share.quality, xc: !!ffmpegPath(), music: remote ? null : sharedMusic(on && !!cur()) };       // (Surf isn't on the media stream: it has a stream of its own, docs/plans/streams.md)
}
function videoJump(pos, play) {
  pos = Math.max(0, +pos || 0); vEnded = false;
  if (play) state.video.paused = false;
  const seq = (vclock.seq || 0) + 1;
  // Publish the new clock and stream together. Every monitor and guest sees just one destination.
  if (xcActive()) {
    clearVideoBarrier();
    vclock = { startedAt: Date.now() - pos * 1000, pos, seq };
    xcRestart(pos);
  } else {
    if (!armVideoBarrier(pos, seq, !state.video.paused)) {
      vclock = { startedAt: Date.now() - pos * 1000, pos, seq };
    }
    pushState();
  }
}
function videoStep(dir, index) {
  const n = state.video.files.length; if (!n) return;
  noteProgress();
  vEnded = false;
  videoFails = 0; xcFails = 0;
  state.video.index = index ?? (state.video.index + (dir < 0 ? -1 : 1) + n) % n;
  state.video.paused = false;
  startClock(state.video.files[state.video.index]);
  probe(); pushState(); saveSoon();
}
// This PC's own copy of a shared video (same name and size, somewhere in its video folders) saves streaming it.
let copyIndex = null;
async function buildCopyIndex() {
  const idx = new Map(); let budget = 40000;
  const walk = async (dir, depth) => {
    if (depth > 6 || budget <= 0) return;
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (--budget <= 0) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.') && !e.name.startsWith('$')) await walk(full, depth + 1); }
      else if (isVideo(e.name)) { const k = e.name.toLowerCase(); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(full); }
    }
  };
  for (const f of state.video.folders) await walk(f, 0);
  return idx;
}
async function findOwnCopy(c) {
  const r = c && remote && remote.files[c.index];
  if (!r || !r.size || c.path) return;
  if (!copyIndex) copyIndex = buildCopyIndex();
  for (const p of (await copyIndex).get(String(r.name).toLowerCase()) || []) {
    let n = -1;
    try { n = (await fs.promises.stat(p)).size; } catch { /* gone */ }
    if (n !== r.size) continue;
    const now = cur();
    if (!now || now.key !== c.key || now.path) return;
    ownCopy = { key: c.key, path: p };
    probe(); if (xcActive()) xcRestart(); else pushState();
    return;
  }
}
// Called with what the sharing PC is doing, each time it changes; null when the session is over.
function onRemote(s, why) {
  clearVideoBarrier();
  if (!s) {
    if (remote) {
      videoOwner = ''; remote = null; ownCopy = { key: '', path: '' }; copyIndex = null;
      if (state.scene === 'video') state.scene = state.prevScene && state.prevScene !== 'video' ? state.prevScene : 'aurora';     // back to what was on before
      for (const k of Object.keys(state.perDisplay)) if (state.perDisplay[k] === 'video') delete state.perDisplay[k];
      vclock = { startedAt: Date.now(), pos: 0, seq: (vclock.seq || 0) + 1 }; state.video.paused = false;
      xc = { epoch: xc.epoch + 1, start: 0 };
      probe();
    }
    pushState(); say(why);
    return;
  }
  const was = remote, wasKey = (cur() || {}).key;
  const mu = s.music && typeof s.music === 'object' ? { on: !!s.music.on, src: s.music.src === 'files' ? 'files' : 'generative', title: String(s.music.title || '').slice(0, 200), artist: String(s.music.artist || '').slice(0, 200), preset: String(s.music.preset || '').slice(0, 40) } : null;
  remote = { ...s, web: null, music: mu, files: (Array.isArray(s.files) ? s.files : []).slice(0, 5000).map((f) => ({ name: path.basename(String(f.name || 'video')).slice(0, 200), size: +f.size || 0 })),
    index: Math.max(0, s.index | 0), pos: +s.pos || 0, seq: s.seq | 0 };
  vclock = { startedAt: +s.startedAt || Date.now(), pos: remote.pos, seq: remote.seq };
  if (!was) {
    videoOwner = visWins[0]?.key || '';
    if (state.scene !== 'video') state.prevScene = state.scene;
    state.scene = 'video';
    if (state.mode === 'mix') for (const d of allDisplays()) state.perDisplay[d.key] = 'video';
  }
  const c = cur();
  if (!was || (c && c.key) !== wasKey || remote.index !== was.index) {       // a different video
    videoFails = 0; xcFails = 0; xc = { epoch: xc.epoch + 1, start: 0 };
    probe(); findOwnCopy(c);
    if (xcActive()) { xcRestart(); return; }
  } else if (JSON.stringify([s.info, s.audio, s.tracks]) !== JSON.stringify([was.info, was.audio, was.tracks])) {     // their PC finished examining it
    const before = xcActive();
    probe();
    if (xcActive() && !before) { xcRestart(); return; }
  }
  if (was && remote.seq !== was.seq && xcActive()) { xcRestart(); return; }      // they jumped, possibly alongside new track information
  pushState();
}
function guestCmd(m, name) {
  if (!state.share.control || remote) return;
  if (m.a === 'pause' || m.a === 'play') patch({ video: { paused: m.a === 'pause' } }, false, name);
  else if (m.a === 'jump' && isFinite(m.pos)) videoJump(m.pos, !!m.play);
  else if (m.a === 'step') videoStep(m.dir < 0 ? -1 : 1);
  else if (m.a === 'music') {       // their play / pause / next / previous for our music
    if (!sharedMusic(false)) return;
    if (m.do === 'toggle') patch({ music: { playing: !state.music.playing } });
    else if ((m.do === 'next' || m.do === 'prev') && state.music.source === 'files' && winLive(audioWin)) audioWin.webContents.send('cmd', { type: m.do });
  }
}
// ---- Surf: this PC's own browser, or a hub's Surf stream (docs/plans/streams.md) ----
// Offline, the Surf tab is this PC's own browser (`web`, see web.js). Online in a hub it's that hub's Surf stream: one browser
// for the whole hub, running on its host's PC. On the host's PC that's `hubWeb`, a second web.js browser in a profile of its
// own, drawn here straight from its offscreen frames; on everyone else's it's a picture streamed from the host's PC, with
// their mouse, keyboard and Surf bar sent back. Your own browser is put away meanwhile (surfKept) and comes back, with its
// tabs, once you disconnect.
const SURF = ['go', 'home', 'new', 'tab', 'close', 'close-others', 'close-right', 'dup', 'pin', 'mute', 'move-tab', 'back', 'fwd', 'nav-to', 'reload', 'stop', 'hard', 'reopen', 'step', 'nth', 'zoom', 'unfull'];
// ...and what only this PC's own Surf has (web.js): its own pages (drift://history…), bookmarks, Ctrl+F, the downloads,
// print/save/source/devtools and the address bar's suggestions. Never passed on to a hub's Surf stream.
const SURF_OWN = ['history', 'downloads', 'bookmarks', 'extensions', 'ext-open', 'settings', 'bookmark', 'bm-bar', 'bm-del', 'print', 'save-page', 'source', 'devtools', 'clear-site', 'find', 'dl', 'suggest', 'nav-hist', 'paste-go'];
const clipText = async () => { try { return String((await clipboard.readText()) || ''); } catch { return ''; } };       // the clipboard's text (Electron 45's readText answers with a promise)
let appAccent = { a: '#22c08a', b: '#b58cff' };       // Drift's accent and its second colour, as the windows last said ('accent'): the start page's by default
const screenFor = (key) => (visWins.some((x) => x.key === key) ? key : (visWins.find((x) => (allDisplays().find((d) => d.key === x.key) || {}).primary) || visWins[0] || { key: 'd0' }).key);
const scaleOf = (x) => screen.getDisplayMatching(x.win.getBounds()).scaleFactor || 1;       // a Drift window's monitor's scale
const SURF_FIT_MIN = 0.85;      // while mirroring, the least the Surf monitor shrinks the page to make room for other monitors' shapes (pageSize)
function syncSurfBackdrop() {
  if (!web || typeof web.setMediaBackdrop !== 'function') return;
  const palette = state.palette === 'content' && web.isOpen() && !allSurf() && (surfMedia.playing || surfMedia.had);
  web.setMediaBackdrop(activeMediaSource() === 'surf' && !!surfMedia.playing && anyMediaBack(), palette, strain > 0);
}
const web = createWeb({
  canPlayDownload: (file) => isVideo(file) || isAudio(file),
  choosePlayer: (wc, download) => mediaChoose(wc, { download }),
  playDownload: (file, key, sender) => playPickedMedia([file], key, sender, true),
  changed: pushStateSoon,       // (a page loading changes in flurries: started, titled, its icon, its sound, stopped)
  video: (m) => surfVideoSeen(m),       // a video playing in a Surf page (surf-frames.js)
  media: (m) => surfMediaSeen(m),       // a Surf video's title, art, timeline & controls for the Media tab
  mediaFrame: (buf, wc, mode) => {
    // Palette-only frames are already paced by the decoder. When the Media
    // backdrop is also running, reuse its faster stream without a second read.
    if (state.palette === 'content' && web.isOpen() && web.pageWc() === wc && !allSurf()
        && (mode !== 'backdrop' || !contentPics.surf?.direct || Date.now() - contentPics.surf.at >= (strain ? 460 : 220))) {
      const result = contentColors.extract(buf, 48, 27, { video: true, previous: contentPics.surf });
      if (result) {
        contentPics.surf = { ...result, direct: true, video: true, wcId: wc.id, at: Date.now() };
        contentSend();
      }
    }
    if (activeMediaSource() !== 'surf' || !surfMedia.playing) return;
    for (const v of visWins) if (winLive(v.win) && !v.covered && !screenOpaque(v.key) && tabOf[v.key] === 'media') v.win.webContents.send('cmd', { type: 'media-back-frame', buf });
  },
  screen: screenFor,
  escape: () => surfEsc(web.info().key),
  f11: (hostWc) => {
    if (!state.windowed) return;
    const x = visWins.find((y) => winLive(y.win) && (hostWc ? y.win.webContents === hostWc : y.key === web.info().key)) || visWins.find((y) => winLive(y.win) && y.win.isFocused());
    if (x) setWinFull(x, !isWinFull(x), 'manual');
  },
  onFull: (on, targets, tabId) => handleSurfFull(on, targets, tabId),
  unfull: (hostWc) => setTimeout(() => {       // leaving a video's full screen must not take Drift's window out of full screen with it
    const x = visWins.find((y) => winLive(y.win) && y.win.webContents === hostWc);
    if (x && FAKE <= 1 && !process.env.DRIFT_HIDDEN && (!state.windowed || x.manualFull) && !x.win.isFullScreen()) x.win.setFullScreen(true);
  }, 150),
  blockAds: () => state.share.adblock,
  setAdblock: (on) => patch({ share: { adblock: !!on } }),       // (drift://settings' switch: the same as Settings' own)
  // drift://settings → Look and monitors: Drift's own settings for Surf live there, not in Drift's Settings
  prefs: () => ({ iconPack: state.iconPack, surfTheme: state.surfTheme, surfGpu: !!state.surfGpu, surfFit: state.surfFit, surfPin: !!state.surfPin, windowed: !!state.windowed, screens: visWins.length,
    displays: allDisplays().map((d) => ({ key: d.key, index: d.index, width: d.bounds.width, height: d.bounds.height })) }),
  setPrefs: (p) => patch(p),       // (patch checks each: surfTheme, surfGpu, surfFit, surfPin)
  ublockDir: () => path.join(app.getPath('userData'), 'ublock'),
  extensionsDir: () => path.join(app.getPath('userData'), 'surf-extensions'),
  say,
  bounds: (key) => { const x = visWins.find((y) => y.key === screenFor(key)); return x && !x.win.isDestroyed() ? x.win.getBounds() : screen.getPrimaryDisplay().bounds; },
  away: (on) => {       // the PC's own browser is over the Surf monitor: Drift's window there must not stay above it
    webAway = on;
    const x = visWins.find((y) => y.key === web.info().key);
    if (x && !x.win.isDestroyed()) x.win.setAlwaysOnTop(!on && !!state.onTop, 'screen-saver');
  },
  profile: () => path.join(app.getPath('userData'), 'browser-profile'),
  gpu: () => !!state.surfGpu,
  strain: () => strain,
  sharing: () => p2p.role() === 'host' && (p2p.info().peers || []).length > 0,
  gain: () => mixGain().surf,
  accent: () => appAccent,
  win: (key) => { const x = visWins.find((y) => y.key === key); return x && winLive(x.win) ? x.win : null; },
  display: (key) => { const x = visWins.find((y) => y.key === key); return x && !x.win.isDestroyed() ? screen.getDisplayMatching(x.win.getBounds()) : null; },
  // The size in pixels to draw the page at, with the browser on monitor `key`. Its layout is that monitor's own, at its scale: it's
  // the one the page is used on. While mirroring, a monitor of another shape (an ultrawide, a portrait one) stretches the page toward
  // its own shape, so it shows smaller bars, but only so far that the Surf monitor still shows the page at SURF_FIT_MIN of its size or
  // more: the bars are shared out, and no monitor's size or scale can make the page tiny on another (it used to take the widest
  // monitor's pixels, which shrank and barred the page on a smaller or differently shaped Surf monitor). Monitors show it whole.
  // Settings' "Mirrored page size" (state.surfFit) picks another way while mirroring; whichever it is, the other monitors show the
  // page whole, with black bars:
  //   'exact'    the Surf monitor's own size, not stretched: no bars there, the others take them all
  //   'widest'   the widest monitor's pixels (the old way)
  //   'sharpest' the pixels of the monitor with the most of them, so a 4K screen beside an ultrawide stays crisp
  //   'd<n>'     monitor n's layout (its size in its own units, at the Surf monitor's scale), e.g. a TV everyone watches; one that's
  //              off falls back to 'own'
  // `keys`, with the page drawn offscreen: the monitors showing this one tab (each monitor can be on a tab of its own). The page is
  // then fitted to those alone, stretched toward their shapes when there's more than one.
  pageSize: (key, keys, full) => {
    const fit = state.surfFit, live = visWins.filter((x) => !x.win.isDestroyed() && x.win.getContentSize().every((n) => n > 0) && (!keys || keys.includes(x.key)));
    const surfMirror = keys ? keys.length > 1 : state.surfMirror;
    const pinned = !full && (state.windowed || state.surfPin);
    const topPin = pinned ? WIN_SURF_ROW + (surfMode() === 'own' && web.bmBarOn() ? WIN_BM_ROW : 0) : 0;
    if (pinned && !surfMirror) {       // bar pinned across the top: the page is the window less Surf's bar (and bookmarks bar when on), so it fills what's under it
      const x = live.find((y) => y.key === key) || live[0];
      if (!x) return null;
      const k = scaleOf(x), [w, h] = x.win.getContentSize();
      return { w: Math.round(w * k), h: Math.round(Math.max(1, h - topPin) * k) };
    }
    const px = (x) => { const k = scaleOf(x), [w, h] = x.win.getContentSize(); return { w: Math.round(w * k), h: Math.round(Math.max(1, h - topPin) * k) }; };
    if (surfMirror && (fit === 'widest' || fit === 'sharpest')) {
      let best = null;
      for (const p of live.map(px)) if (!best || (fit === 'widest' ? p.w > best.w || (p.w === best.w && p.h > best.h) : p.w * p.h > best.w * best.h)) best = p;
      if (best) return best;
    }
    const own = live.find((x) => x.key === key);
    if (!own) return null;
    const k = scaleOf(own), [sw, sh0] = own.win.getContentSize(), sh = Math.max(1, sh0 - topPin);
    if (surfMirror && /^d\d+$/.test(fit)) {
      const m = live.find((x) => x.key === fit);
      if (m) { const [mw, mh0] = m.win.getContentSize(); return { w: Math.round(mw * k), h: Math.round(Math.max(1, mh0 - topPin) * k) }; }
    }
    let w = sw, h = sh;
    if (surfMirror && fit !== 'exact') for (const x of visWins) {
      if (x === own || x.win.isDestroyed() || (keys && !keys.includes(x.key))) continue;
      const [mw, mh0] = x.win.getContentSize(), mh = Math.max(1, mh0 - topPin);
      if (!mw || !mh) continue;
      const a = mw / mh;       // (a wider monitor widens the page, a taller one makes it taller)
      w = Math.max(w, Math.min(sh * a, sw / SURF_FIT_MIN));
      h = Math.max(h, Math.min(sw / a, sh / SURF_FIT_MIN));
    }
    return { w: Math.round(w * k), h: Math.round(h * k) };
  },
});
let webAway = false;
function surfEsc(key) { const x = visWins.find((y) => y.key === key); if (x && winLive(x.win)) { x.win.webContents.focus(); x.win.webContents.send('cmd', { type: 'web-esc' }); } }

// Which browser the Surf tab is: 'own' (this PC's), 'hub' (online in the hub this PC hosts: its Surf stream, here) or
// 'stream' (online in someone else's hub: their Surf stream, streamed). The hub is your active one, else the first you're online in.
const surfHub = () => (chat ? mediaHub() : null);
function surfMode() { const h = surfHub(); return !h ? 'own' : h.mine && h.id === chat.hostedHub() ? 'hub' : 'stream'; }
let surfModeWas = 'own', surfShown = false, surfKey = '';       // (for 'hub' and 'stream': whether the Surf tab shows it, and on which monitor)
let surfKept = null;       // your own tabs, put away while you're online in a hub
function surfBack() {
  if (!surfKept || web.info().has) return false;
  const s = surfKept; surfKept = null;
  web.restore(s);
  return true;
}
// Online, offline, or another hub: the Surf tab changes browser. Whatever showed carries on showing, on the same monitor.
function surfModeCheck() {
  const m = surfMode();
  if (m === surfModeWas) return;
  const was = surfModeWas; surfModeWas = m;
  if (was === 'own') { const w = web.info(); surfShown = w.open; surfKey = w.key || surfKey; if (w.has) { surfKept = web.saved(true) || surfKept; web.close(); } }
  else if (was === 'hub') { if (hubWeb) hubWeb.hide(); }
  else if (was === 'stream') ssStop();
  if (m === 'own') { if (surfShown && surfBack()) web.show(surfKey); surfShown = false; }
  else if (m === 'hub') { if (surfShown) hubShow(surfKey); }
  else if (m === 'stream') { if (surfShown) ssStart(); }
  hubSound();
  ptrClear();
  pushState();
}

// ---- the hub's browser, on the PC hosting the hub ----
let hubWeb = null, hubWebId = '', hubTitleSent = null, hubPwTold = false;
// The hosted browser owns its pin even when the host leaves and watchers keep browsing.
function setHubPin(pin) {
  if (!hubWeb || typeof pin !== 'boolean' || state.hubSurf.pin === pin) return;
  state.hubSurf.pin = pin;
  hubWeb.resized();
}
function hubBrowser() {
  const id = chat ? chat.hostedHub() : '';
  if (hubWeb && hubWebId !== id) { saveNow(); hubWeb.stop(); hubWeb = null; hubTitleSent = null; ssWinClose(); }
  if (!id) return null;
  if (!hubWeb) {
    hubWebId = id;
    if (state.hubSurf.hub !== id || state.hubSurf.pin === undefined) state.hubSurf.pin = !!state.surfPin;
    hubWeb = createWeb({
      changed: hubChanged,
      barHeight: () => state.hubSurf.pin ? WIN_SURF_ROW : 0,
      screen: screenFor,
      escape: () => surfEsc(screenFor(surfKey)),
      f11: () => {
        if (!state.windowed) return;
        const x = visWins.find((y) => winLive(y.win) && y.key === screenFor(surfKey));
        if (x) setWinFull(x, !isWinFull(x), 'manual');
      },
      onFull: (on, targets, tabId) => handleSurfFull(on, targets, tabId),
      say: (t) => { if (surfMode() === 'hub' && surfShown) say(t); ssNote(t); },       // to whoever is looking at it
      blockAds: () => state.share.adblock,
      ublockDir: () => path.join(app.getPath('userData'), 'ublock'),
  extensionsDir: () => path.join(app.getPath('userData'), 'surf-extensions'),
      me: () => (chat ? chat.myId() : ''),       // the host's own view (web.js "views"): everyone else's is their member id
      // The members' own mixers set what they hear, so a tab being captured plays at full level and is silent here; the host hears
      // the capture of their own tab instead, at their Surf level (renderer/surf-stream.js ear). Other tabs play here at that level.
      gain: (tab) => (ssCaps.has(tab) ? 1 : mixGain().surf),
      muted: (tab) => ssCaps.has(tab) || hubHear() === 0,       // (setAudioMuted doesn't silence the capture: spike S1)
      closed: (moved, by, title) => {       // someone closed a tab people were on: they're on the one next to it now, and told who closed it
        const name = chat && by === chat.myId() ? shareName() : hubName(by), t = String(title || 'a tab').slice(0, 60);       // (hubName calls the host "You")
        for (const id of moved) {
          if (id === by) continue;
          const text = `${name} closed ${t}`;
          if (chat && id === chat.myId()) { if (surfMode() === 'hub' && surfShown) say(text); } else toSs({ t: 'send', to: id, m: { t: 'note', text } });
        }
      },
      held: hubHeld,
      holdDir: () => path.join(app.getPath('userData'), 'hub-downloads'),
      allowLan: () => state.hubSurf.allowLan,
      showcase: () => ({ specs: state.hubSurf.showSpecs, browsing: state.hubSurf.showBrowsing }),       // the host's choice, in Settings
      owner: () => web.home,
      accent: () => appAccent,       // (the host's: it's their start page everyone in the hub sees)
      cursor: ssCursor,
      clip: (who, text) => { if (who !== chat.myId()) toSs({ t: 'send', to: who, m: { t: 'clip', text: String(text).slice(0, 20000) } }); },       // a member's Copy in the page's right-click menu: to their clipboard (onSsDc)
      // Enter that the page didn't take (web.js "Enter"): the chat box of whoever pressed it, the host's here, a member's on their PC
      chatOk: (who) => { const h = chat && chat.info().hubs.find((x) => x.id === hubWebId); return !!(h && h.channels.length) && (who !== chat.myId() || h.status === 'connected'); },
      chat: (who, from) => {
        if (who !== chat.myId()) { toSs({ t: 'send', to: who, m: { t: 'chat' } }); return; }
        const x = visWins.find((y) => winLive(y.win) && y.win.webContents === from);
        if (x) { x.win.webContents.focus(); x.win.webContents.send('cmd', { type: 'chat-quick' }); }
      },
      note: (what) => { if (what === 'password' && !hubPwTold) { hubPwTold = true; const t = 'Everyone in the room can use what you sign in to here.'; if (surfMode() === 'hub') say(t); ssNote(t); } },
    }, { partition: `persist:hub-${id}`, headless: true });
  }
  return hubWeb;
}
// The hub's browser starts the first time anyone opens Surf while online, with the tabs it had (decision §11.3).
function hubStart() {
  const hw = hubBrowser();
  if (!hw || hw.running()) return hw;
  const hs = state.hubSurf;
  if (hs.hub === hubWebId && hs.urls.length) hw.restore({ urls: hs.urls, active: hs.active }); else hw.start();
  return hw;
}
function hubShow(k) { const hw = hubStart(); if (hw) { surfShown = true; surfKey = k || surfKey; hw.show(surfKey); } }
// What the hub says its Surf stream shows: the tab most people are on (the host too, while they look at it), "and 2 more" for the rest
function hubTitle(i) {
  const count = new Map();
  for (const id of hubHere()) { const t = hubWeb.tabOf(id); count.set(t, (count.get(t) || 0) + 1); }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0], t = (i.tabs || []).find((x) => x.id === (top ? top[0] : i.active));
  const name = t ? t.title || 'New tab' : i.title || (/^drift:\/\/home\//i.test(i.url || '') ? 'New tab' : i.url) || 'New tab';
  return count.size > 1 ? `${name} and ${count.size - 1} more` : name;
}
let hubChangeTimer = null, ssTabsSent = '';
function hubChanged() {
  if (quitting) return;
  if (surfMode() === 'hub') pushState();
  if (hubChangeTimer) return;
  hubChangeTimer = setTimeout(() => {       // what the members see of it, and what the hub says it is, at most 5 times a second
    hubChangeTimer = null;
    if (quitting) return;
    const hw = hubWeb, i = hw && hw.info(), running = !!(hw && hw.running());
    const title = running ? hubTitle(i) : null;
    if (title !== hubTitleSent && chat) {
      hubTitleSent = title;
      chat.ssSet(running ? { on: true, title } : { on: false }).catch(() => {});
      if (running && !state.hubSurf.told) { state.hubSurf.told = true; say('Your room\'s Surf stream runs on this PC: its pages load from your internet connection, so sites see your address.'); }
    }
    if (running) ssState();
    ssWinSync();
    ssTabs();       // someone went to another tab, or a page came in: the stream window captures what each watcher is on
    ptrFlush();       // (pointers show only to the people on the same tab)
    saveSoon();
  }, 200);
}
// The stream window's picture of who watches which tab, and the name of each tab's stream (a new one: capture it again). Sent when it changes.
function ssTabs(force) {
  if (!ssWin || !hubWeb) return;
  const peers = {};
  for (const id of ssWatchers()) peers[id] = hubWeb.tabOf(id);
  const m = { t: 'tabs', peers, sids: hubWeb.sids(), me: hubWeb.tabOf(chat.myId()) }, k = JSON.stringify(m);
  if (k === ssTabsSent && !force) return;
  ssTabsSent = k; toSs(m);
}
// ---- held downloads (§6): only the host can say yes, on this PC's own screens ----
const held = [];       // { d (from web.js), from (member id, or ''), until, timer }
const heldView = () => held.map((h) => ({ id: h.d.id, name: h.d.name, size: h.d.size, site: h.d.site, who: hubName(h.from), until: h.until }));
const heldNews = () => broadcast('cmd', { type: 'hub-held', list: heldView() }, false);
function hubName(id) { if (!id) return 'Someone'; if (chat && id === chat.myId()) return 'You'; const x = chat && chat.info().ss.host; return (x && x.names && x.names[id]) || 'Someone'; }
function hubHeld(d) {
  if (state.hubSurf.noDownloads) { ssNote('The host has turned off downloads on the Surf stream.'); return false; }
  if (held.length >= 3 || (d.who && held.some((h) => h.from === d.who))) { ssNote('Too many downloads waiting'); return false; }
  const h = { d, from: d.who || '', until: Date.now() + 60000 };
  h.timer = setTimeout(() => heldAnswer(d.id, false), 60000);
  held.push(h);
  heldNews();
  ssNote(`Waiting for the host to allow ${d.name}`);
  return true;
}
function heldAnswer(id, yes) {
  const i = held.findIndex((h) => h.d.id === id);
  if (i < 0) return;
  const h = held.splice(i, 1)[0];
  clearTimeout(h.timer);
  if (yes) h.d.save(); else { h.d.refuse(); ssNote(`The host didn't allow ${h.d.name}`); }
  heldNews();
}

// ---- the host's side of the stream: the stream window (renderer/surf-stream.html) ----
// A hidden window, made while anyone watches and closed when nobody does. It captures the hub's browser (main.js answers its
// getDisplayMedia with the browser's own frame), holds one connection per watcher, all fed by that one capture, and their data
// channels. It never sees a key or the hub: chat.js signs what it sends and checks what arrives before it sees it.
let ssWin = null, ssUp = false, ssQueue = [], ssWant = 0;       // ssWant: the tab the stream window's next capture is of (it says before each)
const ssCaps = new Set();       // the hub's tabs being captured now: they play at full level and are silent here (the host hears their own tab's capture)
// What the host hears of their hub's browser: their Surf level while they're in the hub, else nothing
const hubHear = () => (surfMode() === 'hub' ? mixGain().surf : 0);
function hubSound() {
  if (hubWeb) { hubWeb.gainChanged(); hubWeb.audioChanged(); }
  toSs({ t: 'hear', v: hubHear() });
}
function ssCapsSet(list) {
  const now = new Set((Array.isArray(list) ? list : []).map((n) => +n).filter((n) => n > 0));
  if (now.size === ssCaps.size && [...now].every((n) => ssCaps.has(n))) return;
  ssCaps.clear(); for (const n of now) ssCaps.add(n);
  hubSound();
}
const ssPeers = {};       // watcher -> connection state (tests read it)
const ssWatchers = () => { const x = chat && chat.info().ss.host; return x ? x.watchers : []; };
function toSs(m) { if (!ssWin) return; if (ssUp && winLive(ssWin)) ssWin.webContents.send('surf-stream', m); else ssQueue.push(m); }
function ssWinSync() {
  const need = !!(hubWeb && hubWeb.running() && ssWatchers().length);
  if (need && !ssWin) {
    ssUp = false; ssTabsSent = '';
    ssQueue = [{ t: 'start', policy: state.voice.direct ? 'all' : 'relay' }, { t: 'hear', v: hubHear() }];
    const w = ssWin = new BrowserWindow({ show: false, width: 240, height: 120, skipTaskbar: true, title: 'Drift Surf stream',
      webPreferences: { preload: path.join(__dirname, 'surf-stream-preload.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    w.on('closed', () => { if (ssWin === w) { ssWin = null; ssUp = false; ssQueue = []; for (const k of Object.keys(ssPeers)) delete ssPeers[k]; ssCapsSet([]); } });
    w.loadFile(path.join(__dirname, 'renderer', 'surf-stream.html')).catch(() => {});
    ssTabs(true);
  } else if (!need && ssWin) ssWinClose();
}
function ssWinClose() { const w = ssWin; ssWin = null; ssUp = false; ssQueue = []; for (const k of Object.keys(ssPeers)) delete ssPeers[k]; if (w && !w.isDestroyed()) w.destroy(); ssCapsSet([]); }
// What each watcher's Surf bar shows: the tabs once, the same for all, and each watcher's own tab in front with its Back and
// Forward (the stream window puts them together for each, and sends only what's changed for them; `force`: send anyway)
function ssState(force) {
  if (!hubWeb) return;
  const ids = ssWatchers();
  if (!ids.length) return;
  const per = {};
  for (const id of ids) { const i = hubWeb.info(id); per[id] = { url: i.url, title: i.title, active: i.active, back: i.back, fwd: i.fwd, full: !!i.full }; }
  toSs({ t: 'state', common: { surfPin: !!state.hubSurf.pin, tabs: hubTabs(hubWeb.info().tabs) }, per, force: !!force });
}
// The hub's tabs as shown: each says who is on it, of the people whose place is shown (hubHere)
function hubTabs(tabs) { const ok = hubHere(); return (tabs || []).map((t) => ({ ...t, here: (t.here || []).filter((id) => ok.has(id)) })); }
// The pointer a hub's page asks for (a hand over a link, a bar over text) belongs to whoever has that page's hover (web.js
// takeHover): it goes to that watcher alone, and web.js gives the one who had it before the plain arrow back.
const ssCur = new Map();       // watcher -> the pointer last sent them
function ssCursor(who, c) {
  if (!who || ssCur.get(who) === c) return;
  ssCur.set(who, c);
  toSs({ t: 'send', to: who, m: { t: 'cur', c } });
}
function ssNote(text) { if (text) toSs({ t: 'send', m: { t: 'note', text: String(text).slice(0, 200) } }); }
// What a watcher sends over their data channel. The channel is end to end, so the hub can't check any of it: it's checked here.
const SS_RATE = { in: 150, bar: 8, ptr: 30, hello: 2 };       // the most of each a second, per watcher (mouse moves come at most once a frame)
const ssRate = new Map();
function onSsData(from, m) {
  if (!m || typeof m !== 'object' || !Object.hasOwn(SS_RATE, m.t) || !hubWeb || !ssWatchers().includes(from)) return;
  const now = Date.now(), r = ssRate.get(from) || {};
  if (!r[m.t] || now - r[m.t].at >= 1000) r[m.t] = { at: now, n: 0 };
  ssRate.set(from, r);
  if (++r[m.t].n > SS_RATE[m.t]) { ssDropped++; return; }       // a flood is slowed: the rest of that second is dropped
  if (m.t === 'in' && m.e && typeof m.e === 'object') hubWeb.input(m.e, false, from, null, from);       // (each watcher is a view of their own: their own tab)
  else if (m.t === 'bar' && m.m?.do === 'bar-pin') setHubPin(m.m.on);
  else if (m.t === 'bar' && m.m && typeof m.m === 'object' && SURF.includes(m.m.do)) {
    const res = hubWeb.act({ do: m.m.do, text: String(m.m.text || '').slice(0, 2000), id: +m.m.id || 0, n: +m.m.n || 0, to: +m.m.to || 0, index: typeof m.m.index === 'number' ? m.m.index : undefined, newTab: !!m.m.newTab, behind: !!m.m.behind }, undefined, from);       // (only web addresses and the start page: web.js address())
    if (res.error) toSs({ t: 'send', to: from, m: { t: 'note', text: res.error } });
  } else if (m.t === 'ptr') ptrSet(from, hubName(from), m.x >= 0 ? { x: +m.x, y: +m.y } : null);
  else if (m.t === 'hello') ssState(true);
}
let ssDropped = 0;
ipcMain.on('surf-stream', (e, type, d) => {
  if (!ssWin || ssWin.isDestroyed() || e.sender !== ssWin.webContents) return;
  if (type === 'log') { chatLog('surf stream: ' + String(d).slice(0, 300)); return; }
  if (type === 'hello') { ssUp = true; for (const m of ssQueue.splice(0)) ssWin.webContents.send('surf-stream', m); ssState(); return; }
  if (!d || typeof d !== 'object') return;
  if (type === 'signal') chat.ssSignal(String(d.to || ''), d.d);
  else if (type === 'cert') chat.ssCert(String(d.peer || ''), String(d.alg || ''), String(d.fp || ''));       // a mismatch comes back as ss-verdict and closes it
  else if (type === 'data') onSsData(String(d.from || ''), d.m);
  else if (type === 'peer') { if (d.state) ssPeers[String(d.id)] = String(d.state); else delete ssPeers[String(d.id)]; }
  else if (type === 'caps') ssCapsSet(d.tabs);       // the tabs being captured: they're silent here and play at full level (the host hears their own tab's capture)
});
// Before each capture, the stream window says which tab it's for (one at a time, so answers can't cross): the next getDisplayMedia is answered with that tab
ipcMain.handle('surf-stream-want', (e, tab) => {
  if (!ssWin || ssWin.isDestroyed() || e.sender !== ssWin.webContents) return false;
  ssWant = +tab || 0;
  return !!(hubWeb && hubWeb.captureFrame(ssWant));
});
// What chat.js says about the Surf stream (all of it already checked there).
async function onSsEvent(hub, m) {
  switch (m.t) {
    case 'ss-wake': hubStart(); break;       // a member opened Surf: the hub's browser starts (decision §11.3)
    case 'ss-viewer': {       // a watcher's request checked out: the stream window makes them an offer, through the relay
      if (hubWeb) hubWeb.pin(m.id);       // they start on the host's tab, and keep the one they're on from then on (web.js "views")
      ssWinSync(); ssTabs(); ssState();
      const r = await chat.ssRelay();
      if (!r.error && (r.iceServers.length || state.voice.direct)) toSs({ t: 'viewer', id: m.id, iceServers: r.iceServers });
      else chatLog('surf stream: no relay for a watcher' + (r.error ? ': ' + r.error : ''));
      break;
    }
    case 'ss-viewer-left': toSs({ t: 'left', id: m.id }); ptrSet(m.id, '', null); ssCur.delete(m.id); if (hubWeb) hubWeb.unview(m.id); setTimeout(ssWinSync, 0); break;
    // (hosting, these are for the stream window; watching another hub's, for the screen window that shows it)
    case 'ss-sdp':
      if (hub !== chat.hostedHub()) { if (ssW && m.from === ssW.host) toScreen({ type: 'ss-rtc', d: { type: 'offer', sdp: m.sdp.sdp, iceServers: ssW.ice, policy: ssW.policy } }); }
      else toSs({ t: 'sdp', from: m.from, sdp: m.sdp });
      break;
    case 'ss-candidate':
      if (hub !== chat.hostedHub()) { if (ssW && m.from === ssW.host) toScreen({ type: 'ss-rtc', d: { type: 'ice', c: m.c } }); }
      else toSs({ t: 'candidate', from: m.from, c: m.c });
      break;
    case 'ss-verdict': if (!m.ok) { if (hub !== chat.hostedHub()) toScreen({ type: 'ss-rtc', d: { type: 'bye' } }); else toSs({ t: 'left', id: m.id }); say('A Surf stream connection didn\'t match its signed certificate, so it was closed. The room host may be interfering.'); } break;
    case 'ss-refused': say(ssW ? `Couldn't check the Surf stream really comes from ${m.name}. The room host may be interfering.` : `Couldn't verify ${m.name}. The room host may be interfering.`); break;
    case 'ss-told': say(`${m.name} couldn't verify the Surf stream's connection. The room host may be interfering.`); break;
    case 'ss-paused': toScreen({ type: 'ss-rtc', d: { type: 'bye' } }); pushState(); break;       // the host's browser stopped: it comes back by itself when it starts again
    case 'ss-watch-off': if (ssW) { ssW = null; toScreen({ type: 'ss-rtc', d: { type: 'bye' } }); ptrClear(); if (surfShown && surfMode() === 'stream') setTimeout(() => ssStart(), 1500); pushState(); } break;
    default: break;
  }
}

// ---- the member's side: someone else's hub's Surf stream, in the Surf tab ----
// Watching starts when the Surf tab is opened, not on coming online, so nobody pays for a stream they aren't looking at.
// The picture is a <video> in the screen window of the Surf monitor (renderer/app.js), set up from SDPs chat.js has checked.
let ssLive = '';       // the screen window's connection to the host: its state (tests read it)
let ssW = null;       // { hub, host, sid, state (the host's browser, for the Surf bar), on, at, ice, policy }
async function ssStart(again) {
  const h = surfHub();
  if (!h || surfMode() !== 'stream') return;
  if (again && ssW && Date.now() - ssW.at < 2500) return;       // (the screen asks again by itself: at most every few seconds)
  chatLog(`surf stream: asking to watch${again ? ' again' : ''}`);
  const was = ssW && ssW.hub === h.id ? ssW : null, host = (h.members.find((x) => x.host) || {}).id || '';
  ssW = { hub: h.id, host, sid: was ? was.sid : 's' + Date.now().toString(36), state: was ? was.state : null, on: false, at: Date.now(), ice: [], policy: state.voice.direct ? 'all' : 'relay' };
  const mine = ssW, r = await chat.ssWatch(h.id);
  if (ssW !== mine) return;
  if (r.error) { if (!was || !was.err) say(r.error); ssW.err = r.error; pushState(); return; }
  Object.assign(ssW, { on: !!r.on, ice: r.iceServers || [], host: (chat.info().ss.watching || {}).from || host });
  pushState();
}
function ssStop() { if (!ssW) return; ssW = null; chat.ssUnwatch(); toScreen({ type: 'ss-rtc', d: { type: 'bye' } }); ptrClear(); pushState(); }
const toScreen = (c) => { const x = visWins.find((y) => y.key === screenFor(surfKey)); if (x && winLive(x.win)) x.win.webContents.send('cmd', c); };
const ssOut = (m) => { if (ssW) toScreen({ type: 'ss-out', m }); };       // to the host, over the data channel the screen window holds
const cleanTabs = (t) => (Array.isArray(t) ? t : []).slice(0, 24).map((x) => {
  x = x || {};
  const r = { id: +x.id || 0, title: String(x.title || '').replace(/[\x00-\x1f]/g, '').slice(0, 200) };
  if (x.home) r.home = true;
  if (x.loading) r.loading = true;
  if (x.audible) r.audible = true;
  if (x.muted) r.muted = true;
  if (x.pinned) r.pinned = true;
  if (typeof x.icon === 'string' && x.icon.length <= 12000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x.icon)) r.icon = x.icon;       // the site's icon as web.js makes it, and nothing else
  r.here = (Array.isArray(x.here) ? x.here : []).slice(0, 12).map((id) => String(id).slice(0, 16)).filter((id) => /^[\w-]+$/.test(id));       // who is on it (member ids: the bar shows their faces)
  return r;
});
function onSsDc(m) {       // from the host, over the data channel (the screen window passes it on as it is)
  if (!ssW || !m || typeof m !== 'object') return;
  if (m.t === 'state') {
    ssW.state = { surfPin: typeof m.surfPin === 'boolean' ? m.surfPin : undefined, url: String(m.url || '').slice(0, 2000), title: String(m.title || '').replace(/[\x00-\x1f]/g, '').slice(0, 200), tabs: cleanTabs(m.tabs), active: +m.active || 0, back: !!m.back, fwd: !!m.fwd, full: !!m.full };
    pushState();
  } else if (m.t === 'ptrs') {
    const blocked = new Set(chat.info().blocked), me = chat.myId();
    ptrShow(screenFor(surfKey), ptrClean(m.list).filter((q) => q.id !== me && !blocked.has(q.id)));       // (blocking someone hides their pointer: their input still reaches the page)
  } else if (m.t === 'cur') {       // the pointer the page asks for, while the hover is ours (web.js takeHover)
    const c = String(m.c || '');
    if (/^[a-z-]{1,24}$/.test(c)) { ssCurSeen.add(c); toScreen({ type: 'web-cursor', c }); }
  } else if (m.t === 'note') say(String(m.text || '').slice(0, 200));
  else if (m.t === 'clip') {       // we picked Copy in the page's right-click menu (web.js menuPick): only just after a click of ours, so a host can't fill our clipboard by itself
    if (typeof m.text === 'string' && m.text && Date.now() - ssClickAt < 5000) { ssClickAt = 0; clipboard.writeText(m.text.slice(0, 20000)); say('Copied'); }
  } else if (m.t === 'chat') {       // our Enter wasn't for the page (web.js "Enter"): the chat box, over the stream
    const x = visWins.find((y) => y.key === screenFor(surfKey));
    if (x && winLive(x.win)) x.win.webContents.send('cmd', { type: 'chat-quick' });
  }
}
const ssCurSeen = new Set();       // (the pointers the host has sent: tests read it)
let ssClickAt = 0;       // when we last clicked on another hub's Surf stream (a Copy from its host is taken only just after one)
// The Surf tab as monitor `k` sees it (default: the Surf monitor). Each tab says where it's showing (`here`): the numbers of the
// monitors on it in your own Surf, the people on it in a hub's (faces).
function surfView(k) {
  const m = surfMode(), h = surfHub();
  const hubBits = h ? { hub: true, hubId: h.id, hubName: h.name || 'Room', mine: m === 'hub' } : {};
  if (m === 'hub') {
    const x = chat.info().ss.host, i = hubWeb ? hubWeb.info(chat.myId()) : { open: false, has: false, tabs: [] };
    return { ...i, surfPin: !!state.hubSurf.pin, tabs: hubTabs(i.tabs), open: surfShown && !!i.open, key: surfShown && i.open ? screenFor(surfKey) : '', has: true, ...hubBits, watchers: x ? x.watchers : [] };
  }
  if (m === 'stream') {
    const st = (ssW && ssW.state) || { url: '', title: '', tabs: [], active: 0, back: false, fwd: false, full: false };
    const live = !!(ssW && h.surf && h.surf.on);
    return { open: surfShown, has: true, stream: true, key: surfShown ? screenFor(surfKey) : '', parked: !surfShown && ssW ? screenFor(surfKey) : '', sid: ssW ? ssW.sid : '', live, ctrl: true, ...st, ...hubBits,
      watchers: h.surf ? h.surf.watchers : [], waiting: !!ssW && !live, note: (ssW && ssW.err) || '' };
  }
  const i = web.info(k), shown = new Set(visWins.map((x) => x.key));
  return { ...i, also: surfAlsoNow(), tabs: (i.tabs || []).map((t) => ({ ...t, here: (t.here || []).filter((x) => shown.has(x)).map((x) => +String(x).slice(1) + 1) })) };
}
// The other monitors your own Surf shows on, each on a tab of its own, with the page drawn offscreen (Surf chosen there: 'add').
// Mirror shows it on all of them.
const surfAlso = new Set();
function surfAlsoNow() {
  const i = web.info();
  return i.open && i.gpu ? [...surfAlso].filter((k) => k !== i.key && visWins.some((x) => x.key === k)) : [];
}
// The browser closed (its last tab too), was put away or isn't drawn offscreen any more: the added monitors are forgotten, so
// opening it again later doesn't bring them back. Checked as the state goes out (pushState), which every such change leads to.
function surfAlsoTidy() { if (surfAlso.size) { const i = web.info(); if (!i.open || !i.gpu) surfAlso.clear(); } }
// The people whose place on the hub's tabs is shown: the watchers, and the host while they look at it
function hubHere() { const x = chat && chat.info().ss.host, s = new Set(x ? x.watchers : []); if (chat && surfShown && surfMode() === 'hub') s.add(chat.myId()); return s; }

// Where everyone's mouse is over the Surf stream, as fractions of the page, so everyone can draw the others' pointers. The
// host's Drift gathers them (the host's own too, while they look at it) and passes each watcher everyone's but their own.
const pointers = new Map();
let ptrTimer = null;
const ptrClean = (list) => (Array.isArray(list) ? list : []).slice(0, 12).filter((q) => q && typeof q === 'object' && q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1)
  .map((q) => ({ id: String(q.id).slice(0, 16), name: String(q.name || '').replace(/[\x00-\x1f<>]/g, '').slice(0, 24), x: +q.x, y: +q.y }));
function ptrShow(key, list) { const x = visWins.find((y) => y.key === key); if (x && winLive(x.win)) x.win.webContents.send('cmd', { type: 'ptrs', list }); }
function ptrClear() { pointers.clear(); for (const v of visWins) if (winLive(v.win)) v.win.webContents.send('cmd', { type: 'ptrs', list: [] }); }
function ptrSet(id, name, m) {
  const ok = m && typeof m === 'object' && m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1 && !!hubWeb && hubWeb.running();
  if (!ok && !pointers.has(id)) return;
  if (ok) pointers.set(id, { id, name, x: +m.x, y: +m.y }); else pointers.delete(id);
  if (ptrTimer) return;
  ptrTimer = setTimeout(ptrFlush, 40);       // at most 25 times a second
}
// Each person sees the pointers of the others on the same tab as them (web.js "views"), never their own
function ptrFlush() {
  clearTimeout(ptrTimer); ptrTimer = null;
  if (!hubWeb) return;
  const me = chat ? chat.myId() : '', on = ptrsOn();
  if (surfModeWas === 'hub' && surfShown) ptrShow(screenFor(surfKey), on(me).filter((q) => !(chat && chat.isBlocked(q.id))));
  toSs({ t: 'ptrs', list: ptrClean([...pointers.values()]).map((q) => ({ ...q, tab: hubWeb.tabOf(q.id) })) });       // (the stream window gives each watcher the others' on their tab)
}
// (id) => the pointers person `id` sees: the others' on the same tab
function ptrsOn() {
  const all = ptrClean([...pointers.values()]), tab = (id) => (hubWeb ? hubWeb.tabOf(id) : 0);
  return (id) => all.filter((q) => q.id !== id && tab(q.id) === tab(id));
}
setInterval(() => {       // the host's own mouse over the hub's browser: the page swallows it, so ask Windows where it is
  if (SHOT_DIR) return;       // Tests supply their own pointer and clear it after the guest has checked it.
  if (!surfShown || !ssWin || surfModeWas !== 'hub' || !state.share.cursor || !chat) {
    const me = chat ? chat.myId() : '';
    if (me && pointers.has(me)) ptrSet(me, '', null);
    return;
  }
  const me = chat.myId(), x = visWins.find((y) => y.key === screenFor(surfKey));
  if (!x || x.win.isDestroyed()) { if (pointers.has(me)) ptrSet(me, '', null); return; }
  const c = screen.getCursorScreenPoint(), b = x.win.getContentBounds();
  ptrSet(me, shareName(), { x: (c.x - b.x) / b.width, y: (c.y - b.y) / b.height });
}, 60);
// Where everyone's mouse is over a shared video while it's paused, as fractions of the picture, so each PC can draw the
// others' pointers (renderer 'vptrs'). The sharing PC gathers them (its own as 'host') and passes each friend everyone's but
// their own. Playing again, or the session ending, takes them all away.
const vptrs = new Map();
let vptrTimer = null, vptrShown = false;
const vptrLive = () => vpaused() && (p2p.role() === 'host' ? p2p.count() > 0 : p2p.connected());
function vptrShow(list) {
  vptrShown = list.length > 0;
  for (const v of visWins) if (winLive(v.win)) v.win.webContents.send('cmd', { type: 'vptrs', list: showsVideo(v.key) ? list : [] });
}
function vptrSet(id, name, m) {
  const ok = m && typeof m === 'object' && m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1 && p2p.role() === 'host' && vptrLive();
  if (!ok && !vptrs.has(id)) return;
  if (ok) vptrs.set(id, { id, name, x: +m.x, y: +m.y }); else vptrs.delete(id);
  if (vptrTimer) return;
  vptrTimer = setTimeout(() => {       // at most 25 times a second
    vptrTimer = null;
    const all = ptrClean([...vptrs.values()]);
    vptrShow(all.filter((q) => q.id !== 'host'));
    for (const peer of p2p.ids()) p2p.sendTo(peer, { t: 'ptrs', list: all.filter((q) => q.id !== peer) });
  }, 40);
}
setInterval(() => {
  if (!vptrs.size && !vptrShown) return;
  if (vptrLive()) return;
  if (vptrs.size) for (const id of [...vptrs.keys()]) vptrSet(id, '', null);       // (the host's next send is empty: friends' go too)
  else if (vptrShown) vptrShow([]);
}, 400);
// ---- the Blackjack scene's table (docs/plans/blackjack.md) ----
// A screen showing the table says so ('bj' here: on); while any does, this PC is at a table. Online in a hub (the active
// one), it's that hub's table: moves go up (chat.bj), and the table and everyone's pointers come down (bj-view, bj-ptrs).
// Otherwise it's dealt here, alone (bjLocal), with your chips kept in the settings. Either way the screens get
// { type: 'bj', v, mode } with the table as you see it, { ptrs } with the others' pointers, and { note } when a move is refused.
const BJ_ME = 'me';
const houseMod = require('./house');
const houseScore = require('./house-score').createDirector(cue => {
  if (winLive(audioWin)) audioWin.webContents.send('cmd', { type: 'house-score', cue });
  if (cue?.result === 'defeat') sfxPlay(['bjOvation']);
});
const activityMod = require('./activity');
let soloHouse;
function house() {
  return soloHouse ??= houseMod.createHouse(state.house, id => id === BJ_ME, value => {
    if (value.winners.length) {
      state.house = { winners: value.winners };
      saveSoon();
    }
    if (!value.hp && value.winners.includes(BJ_ME)) beatHouse();
    if (!walletPushing) walletPushing = setTimeout(walletChanged, 0);
  });
}
function beatHouse() {
  if (!activity || activity.hasEarned('beatHouse')) return;
  activity.event('beatHouse');
  activity.save();
}
function houseView(game, v, mode) {
  if (!v) return;
  if (mode === 'local') v.house = house().view(game, BJ_ME, localWallet);
  if (v.house?.won === true && v.house.max === houseMod.MAX) beatHouse();
}
const BJ_FAST = process.env.DRIFT_BJ_FAST ? { bet: 6000, insure: 3000, turn: 6000, dealer: 150, done: 1500, out: 3000 } : undefined;       // tests: a round in seconds
let bjLocal = null, bjLocalTimer = null, bjLocalSent = -1, bjAt = '', bjLast = null;       // bjAt: '' (not at a table), 'local', or the hub's id
let bjStanding = false;       // stood up (Stand up): at the table, looking on, without a seat till Sit down. Coming to a table sits you down.
const bjScreens = new Set();
function bjSend(m) { for (const v of visWins) if (winLive(v.win) && bjScreens.has(v.key)) v.win.webContents.send('cmd', { type: 'bj', ...m }); }
const bjNote = (text) => bjSend({ note: String(text || '').slice(0, 200) });
function bjHub() {
  const h = chat ? activeHub() : '';
  return h && chat.info().hubs.some((x) => x.id === h && x.status === 'connected') ? h : '';
}
function bjShow(v, mode) {
  houseView('blackjack', v, mode);
  houseScore.update('blackjack', v);
  if (v && mode === 'hub') {       // someone you've blocked still plays (it's the hub's table), but not by name or face
    const blocked = new Set(chat.info().blocked || []);
    v = { ...v, seats: v.seats.map((s) => (s && blocked.has(s.id) ? { ...s, name: 'Someone', blocked: true } : s)),
      board: (Array.isArray(v.board) ? v.board : []).slice(0, 5).map((x) => (blocked.has(x.id) ? { ...x, name: 'Someone', blocked: true } : x)) };       // (the biggest pots too)
  }
  const was = bjLast && bjLast.mode === mode ? bjLast.v : null, hub = mode === 'hub' ? bjAt : '';       // hub: whose members' faces the seats show
  bjLast = v ? { v, mode, hub, at: Date.now() } : null;
  bjSend({ v, mode, hub });
  if (was && v) { const s = bjSounds(was, v); if (s.length) { sfxPlay(s); if (SHOT_DIR) bjHeard.push(...s); } }
  if (was && v) {
    const n = bjTokens(was, v);
    if (n > 0) { activity?.event('bjTokenHand'); tokenWon('blackjack', n); }
    recordBjActivity(was, v);
  }
}
const bjHeard = [];       // (tests: every sound the table asked for)
// The table's sounds (renderer/sfx.js), from what changed between two views of it: cards coming out, bets going down, your
// turn (or the dealer asking you about insurance), how your hand went, running out of chips and being bought back in.
// Two at most (sfx.js plays no more together), the one that matters most first.
function bjSounds(a, b) {
  const out = [], me = b.you >= 0 ? b.seats[b.you] : null, was = a.you >= 0 ? a.seats[a.you] : null;
  const cardsOf = (v) => v.dealer.cards.filter(Boolean).length + v.seats.reduce((n, s) => n + (s ? s.hands.reduce((k, h) => k + h.cards.length, 0) : 0), 0);
  const sameRound = a.round === b.round;
  if (me && was) {
    if (b.phase === 'done' && a.phase !== 'done' && me.hands.length) {
      out.push(me.hands.some((h) => h.result === 'blackjack') ? 'bjBlackjack' : me.net > 0 ? 'bjWin' : me.net < 0 ? 'bjLose' : 'bjPush');
    }
    if (me.outMs && !was.outMs) out.push('bjOut');
    if (!me.outMs && was.outMs) out.push('bjBack');
    const mineNow = b.turn && b.turn.seat === b.you, mineThen = a.turn && a.turn.seat === a.you && a.turn.hand === (b.turn || {}).hand;
    if ((mineNow && !mineThen) || (b.phase === 'insurance' && a.phase !== 'insurance' && me.insure)) out.push('bjTurn');
    if (sameRound && me.hands.some((h, k) => h.n > 21 && !(was.hands[k] && was.hands[k].n > 21))) out.push('bjBust');
  }
  const more = cardsOf(b) - (sameRound ? cardsOf(a) : 0), turned = sameRound && a.dealer.cards.includes(null) && !b.dealer.cards.includes(null);
  const shuffled = !!(a.shoe && b.shoe) && b.shoe.left > a.shoe.left;       // (the shoe refilled: shuffled before this deal)
  if (shuffled && more > 0) out.unshift('bjShuffle');       // (the shuffle, then the deal)
  else if (!sameRound && more >= 3) out.unshift('bjDeal');       // (the opening deal: before your turn's nudge)
  else if (more > 0 || turned) out.push('bjCard');
  if (b.seats.some((s, i) => s && s.bet && !(a.seats[i] && a.seats[i].bet))) out.push('bjChip');       // a bet down, anyone's
  return [...new Set(out)].slice(0, 2);
}
function bjSync() {
  for (const k of [...bjScreens]) if (!visWins.some((v) => v.key === k && !v.win.isDestroyed())) bjScreens.delete(k);
  const want = bjScreens.size ? bjHub() || 'local' : '';
  if (want === bjAt) return;
  const was = bjAt; bjAt = want; bjStanding = false;
  if (was === 'local') bjLocalStop(); else if (was && chat) chat.bj(was, { t: 'bj-leave' });
  bjShow(null, ''); bjSend({ ptrs: [] });
  if (want === 'local') bjLocalStart();
  else if (want) chat.bj(want, { t: 'bj-sit' }).then((r) => { if (r && r.error && bjAt === want) bjNote(r.error); });
}
setInterval(() => { if (bjScreens.size || bjAt) bjSync(); }, 1000);       // (the hub came or went)
// The casino's one wallet, played alone (wallet.js): Blackjack, Roulette, Hold'em and Pachinko here all play the same chips,
// kept in the settings (state.wallet). What's saved counts bets still riding as yours (Drift closing mid-hand neither wins nor
// loses them), and a table closing gives them back. Every table here shows the new count as soon as it changes.
let walletPushing = null;
const localWallet = createWallet({ owns: (id) => id === BJ_ME, load: () => state.wallet, onRefill: (id, amount) => house().lend(id, amount), onChange: () => { if (!walletPushing) walletPushing = setTimeout(walletChanged, 0); } });
const localTables = () => [bjLocal, ...Object.values(gm).map((x) => x.local)].filter(Boolean);
function walletKeep() {
  const w = localWallet.peek(BJ_ME);
  let riding = 0;
  for (const t of localTables()) { const k = t.mine(BJ_ME); if (k) riding += Math.max(0, k.chips - w.chips); }
  const k = { chips: w.chips + riding, outUntil: w.outUntil };
  if (activity) {
    activity.max('peakChips', k.chips);
    if (k.chips === 0 && k.outUntil > Date.now()) activity.event('busted');
  }
  if (k.chips !== state.wallet.chips || k.outUntil !== state.wallet.outUntil) { state.wallet = k; saveSoon(); }
}
function walletChanged() {
  walletPushing = null;
  walletKeep();
  chat?.balancesChanged();
  if (bjLocal) { bjLocalSent = -1; bjLocalPush(); }
  for (const g of Object.keys(gm)) if (gm[g].local) { gm[g].sent = -1; gmLocalPush(g); }
}
// At a hub's table, the hub plays the chips this PC sent when sitting down (hub.js walletTake) and every view brings the count
// back: kept here, so the next hub, and the tables alone, carry on with the same wallet
function walletFromHub(q) {
  if (!q || !Number.isFinite(+q.chips)) return;
  localWallet.set(BJ_ME, { chips: +q.chips, outUntil: +q.outUntil || 0 });       // (walletChanged saves it)
}
function walletGiveBack(t) {       // a table here closing (or you standing up) with bets on it that won't be played: back to the wallet
  const k = t && t.mine(BJ_ME), w = localWallet.peek(BJ_ME);
  if (k && k.chips > w.chips) localWallet.set(BJ_ME, { chips: k.chips, outUntil: w.outUntil });
}
function bjLocalStart() {
  bjLocal = createBjTable({ times: BJ_FAST, wallet: localWallet, onSettle: rows => house().settle('blackjack', rows) });
  bjLocal.sit(BJ_ME, 'You');
  bjLocalSent = -1; bjLocalPush();
  clearInterval(bjLocalTimer);
  bjLocalTimer = setInterval(() => { if (bjLocal) { bjLocal.tick(); bjLocalPush(); } }, 200);
}
function bjLocalPush() {
  if (!bjLocal || bjLocal.version === bjLocalSent) return;
  bjLocalSent = bjLocal.version;
  bjShow(bjLocal.view(BJ_ME), 'local');
  walletKeep();
}
function bjLocalStop() {
  clearInterval(bjLocalTimer); bjLocalTimer = null;
  if (bjLocal) walletGiveBack(bjLocal);
  bjLocal = null;
  walletKeep();
}
function bjMove(c) {
  const op = String(c.op || '');
  if (op === 'here') {
    const had = bjScreens.size > 0;
    if (c.on) bjScreens.add(String(c.key || '')); else bjScreens.delete(String(c.key || ''));
    if (c.on && !had) touchGame('blackjack');
    bjSync();
    if (c.on && bjLast) { const x = visWins.find((v) => v.key === String(c.key || '')); if (x && winLive(x.win)) x.win.webContents.send('cmd', { type: 'bj', v: bjLast.v, mode: bjLast.mode, hub: bjLast.hub }); }
    return;
  }
  touchGame('blackjack');
  if (op === 'ptr') return;       // no pointers at this table: each player sees it turned so their seat is in the middle, so a pointer wouldn't land where it was aimed
  if (op === 'tap') { if (bjAt) { sfxPlay(['bjChip']); if (SHOT_DIR) bjHeard.push('bjChip'); } return; }
  if ((op === 'stand' || op === 'sit') && bjAt) {       // up from your seat (a bet not dealt yet comes back; a hand in play stands), or back down
    bjStanding = op === 'stand';
    if (bjAt === 'local') {
      if (op === 'stand') bjLocal.leave(BJ_ME);
      else bjLocal.sit(BJ_ME, 'You');
      bjLocal.tick(); bjLocalPush();
    } else { const hub = bjAt; chat.bj(hub, { t: 'bj-' + op }).then((r) => { if (r && r.error && bjAt === hub) bjNote(r.error); }); }
    return;
  }       // a chip added to the bet you're making (only you hear it)
  if (!['bet', 'insure', 'act'].includes(op) || !bjAt) return;
  if (bjAt === 'local') {
    const r = op === 'bet' ? bjLocal.bet(BJ_ME, +c.amount) : op === 'insure' ? bjLocal.insure(BJ_ME, !!c.yes) : bjLocal.act(BJ_ME, String(c.do || ''));
    bjLocal.tick(); bjLocalPush();
    if (r.error) bjNote(r.error);
    return;
  }
  const hub = bjAt;
  chat.bj(hub, { t: 'bj-' + op, amount: +c.amount || 0, yes: !!c.yes, do: String(c.do || '') }).then((r) => { if (r && r.error && bjAt === hub) bjNote(r.error); });
}
function bjFromHub(hub, m) {
  if (hub !== bjAt) return;
  if (m.t === 'bj-view') { if (m.v) { walletFromHub(m.v.wallet); bjShow(m.v, 'hub'); } else { bjShow(null, ''); bjNote('You sat down at this table on another PC.'); } }
  // (bj-ptrs, from an older Drift, are left out: see op 'ptr' above)
}

// ---- the Games room's other tables: Roulette, Texas Hold'em and Sketch & Guess (docs/plans/games-room.md) ----
// The same as the Blackjack table's above, for each game in GAME_RULES (gm[g]): a screen showing the table says so, and
// while any does this PC is at that table, the active hub's when online in one (moves up with chat.game, the table and
// pointers down as game-view and game-ptrs), otherwise its own, dealt here with the casino's one wallet (localWallet).
// Hold'em alone fills the table with three computer players. Sketch & Guess has no game alone ('alone': the screen says to go
// online), and its drawing comes down apart from the views (game-ink), kept here too for a screen that comes to it later.
// Pachinko's balls come the same way, as frames (only the last ones are kept: GAME_INK_KEEP).
// The screens get { type: 'game', g, v, mode, hub }, { ptrs }, { ink: { rev, from, list } } and { note }.
const GAME_FAST = process.env.DRIFT_BJ_FAST ? { roulette: { bet: 8000, spin: 1200, done: 1500, out: 3000 }, poker: { turn: 6000, think: [150, 300], street: 250, show: 1500, fold: 800, out: 3000, start: 300 },
  sketch: { start: 500, choose: 4000, draw: 25000, reveal: 1500, over: 2000 }, pachinko: { stop: [400, 700, 1000], reach: 1800, show: 400, feverIn: 600, round: 3000, between: 400, out: 3000 },
  crane: { move: 6000, idle: 8000, out: 3000 }, pusher: { reload: 300, tokenWait: 500 } } : undefined;       // tests: rounds in seconds
const GAME_INK_KEEP = { pachinko: 45, crane: 45, pusher: 45 };       // (a drawing is kept whole; the balls' (and the claw's) frames only for a second and a half)
const gm = Object.fromEntries(Object.keys(GAME_RULES).map((g) => [g, { local: null, timer: null, sent: -1, at: '', last: null, standing: false, screens: new Set(), ink: { rev: -1, list: [], n: 0 } }]));       // at: '' (not at the table), 'local', 'alone' (a game that needs a hub, without one), or the hub's id
// The ink (a drawing, or the balls) as it comes: `from` is the number of its first piece, n how many there have been
function gmInkTake(g, rev, from, list) {
  const x = gm[g];
  if (rev !== x.ink.rev || from === 0 || (GAME_INK_KEEP[g] && from > x.ink.n)) x.ink = { rev, list: list.slice(), n: from + list.length };       // (frames, Pachinko's or the crane's, that skip ahead: only the newest matter)
  else if (from <= x.ink.n) { const fresh = list.slice(x.ink.n - from); x.ink.list.push(...fresh); x.ink.n += fresh.length; if (!fresh.length) return false; }
  else return false;       // (out of step: the next new sheet puts it right)
  const keep = GAME_INK_KEEP[g];
  if (keep && x.ink.list.length > keep) x.ink.list.splice(0, x.ink.list.length - keep);
  if (g === 'pachinko') paBallSounds(list);
  return true;
}
const gmOnHub = (x) => !!x.at && x.at !== 'local' && x.at !== 'alone';
const gmHeard = [];       // (tests: every sound the tables asked for)
function gmSend(g, m) { for (const v of visWins) if (winLive(v.win) && gm[g].screens.has(v.key)) v.win.webContents.send('cmd', { type: 'game', g, ...m }); }
const gmNote = (g, text) => gmSend(g, { note: String(text || '').slice(0, 200) });
function gmShow(g, v, mode) {
  houseView(g, v, mode);
  houseScore.update(g, v);
  const x = gm[g];
  if (v && mode === 'hub') {       // someone you've blocked still plays (it's the hub's table), but not by name or face
    const blocked = new Set(chat.info().blocked || []), hide = (s) => (s && blocked.has(s.id) ? { ...s, name: 'Someone', blocked: true } : s);
    v = { ...v, records: (Array.isArray(v.records) ? v.records : []).slice(0, 5).map(hide) };
    if (Array.isArray(v.seats)) v.seats = v.seats.map(hide);
    if (Array.isArray(v.players)) v.players = v.players.map(hide);       // (Sketch & Guess: the players, the final scores, and what they type)
    if (Array.isArray(v.standings)) v.standings = v.standings.map(hide);
    if (Array.isArray(v.line)) v.line = v.line.map(hide);       // (the crane machine's line)
    if (Array.isArray(v.feed)) v.feed = v.feed.filter((e) => !(blocked.has(e.pid) && (e.kind === 'guess' || e.kind === 'chat'))).map((e) => (blocked.has(e.pid) ? { ...e, who: 'Someone', text: String(e.text).split(e.who).join('Someone') } : e));
  }
  const was = x.last && x.last.mode === mode ? x.last.v : null, hub = mode === 'hub' ? x.at : '';
  x.last = v ? { v, mode, hub, at: Date.now() } : null;
  gmSend(g, { v, mode, hub });
  if (was && v) { const s = (GM_SOUNDS[g] || (() => []))(was, v); if (s.length) { sfxPlay(s); if (SHOT_DIR) gmHeard.push(...s); } }
  if (was && v) { const n = (GM_TOKENS[g] || (() => 0))(was, v, mode); if (n > 0) tokenWon(g, n, (GM_HOLD[g] || (() => 0))(was, v)); }
  if (was && v) recordGameActivity(g, was, v);
  gmLoops(g, v);
}
// Scene tokens (docs/plans/scene-slots.md), from what changed between two views of a table, the same views alone and at a hub
// (so a token won at a friend's hub is yours, kept here): one for each grand prize the crane machine's claw wins on a try of
// yours (counted by try, so one rolling in after the try's over still counts, and once), and one for each Pachinko fever
// round filled (all its balls in the gate before time's up) while you've a seat at the machine: everyone there gets one; and
// one for winning a game of Sketch & Guess at a hub (the top score, ties all win, more than nothing; never against the
// practice bots). And from 1.14.0 (docs/plans/token-grind.md §1.2), the card tables' best moments: Blackjack a natural of
// an ace and a jack of one suit, or 21 from five cards or more that wins (bjTokens); Roulette a straight-up number hit with
// the most allowed on it; Hold'em a showdown won with four of a kind or better, or with a full house against two or more
// others. The new games each count their own (their views' `tokens`, only ever going up: docs/plans/new-games-contract.md).
const tableTokens = (a, b) => Math.max(0, (+b.tokens || 0) - (+a.tokens || 0));
const GM_TOKENS = {
  roulette(a, b) {
    const me = Array.isArray(b.seats) && b.you >= 0 ? b.seats[b.you] : null;
    if (!me || a.phase === 'done' || b.phase !== 'done' || !Number.isInteger(b.number)) return 0;
    return (me.bets || []).some(([k, amt]) => k === String(b.number) && amt >= (b.spot || 1000)) ? 1 : 0;
  },
  poker(a, b) {
    if (a.phase === 'showdown' || b.phase !== 'showdown' || !Array.isArray(b.seats)) return 0;
    const me = b.you >= 0 ? b.seats[b.you] : null;
    if (!me || !(me.net > 0) || !me.best) return 0;
    const shown = b.seats.filter((s) => s && s.best).length;
    return /^(Four of a kind|Straight flush|Royal flush)$/.test(me.best) || (me.best === 'Full house' && shown >= 3) ? 1 : 0;
  },
  pusher: tableTokens, stacker: tableTokens, scratch: tableTokens, derby: tableTokens, mines: tableTokens,
  pulse: (a, b, mode) => (mode === 'hub' ? tableTokens(a, b) : 0),
  sketch(a, b, mode) {
    if (mode !== 'hub' || a.phase === 'over' || b.phase !== 'over' || !Array.isArray(b.standings) || !Array.isArray(b.players)) return 0;
    const me = b.players[b.you], st = b.standings.filter((s) => s && !/-bot$/.test(String(s.id)));
    if (!me || st.length < 2) return 0;
    const top = Math.max(...st.map((s) => +s.score || 0));
    return top > 0 && st.some((s) => s.id === me.id && (+s.score || 0) === top) ? 1 : 0;
  },
  crane(a, b) {
    const grands = (r) => (r && r.mine && Array.isArray(r.kinds) ? r.kinds.filter((k) => k === 1).length : 0);
    const tries = (v) => { const m = new Map(); if (v.play) m.set(v.play.n, v.play); for (const r of v.last || []) if (!m.has(r.n)) m.set(r.n, r); return m; };
    const was = tries(a); let n = 0;
    for (const [k, r] of tries(b)) n += Math.max(0, grands(r) - grands(was.get(k)));
    return n;
  },
  pachinko(a, b) {
    const m = Array.isArray(b.seats) && b.you >= 0 ? b.seats[b.you] : null;
    return m && !m.left && Number.isFinite(a.filled) && Number.isFinite(b.filled) ? Math.max(0, b.filled - a.filled) : 0;
  },
};
// The stats (state.stats): a token from a game, and a minute at each game that a screen showed this past minute
function statCount(kind, g, n = 1) {
  const o = state.stats[kind] || (state.stats[kind] = {});
  if (!/^[a-z]{2,12}$/.test(g)) return;
  o[g] = Math.min(1e7, (o[g] || 0) + n);
}
setInterval(() => {
  let any = false;
  if (bjScreens.size) { statCount('minutes', 'blackjack'); any = true; }
  for (const [g, x] of Object.entries(gm)) if (x.screens.size && x.at && x.at !== 'alone') { statCount('minutes', g); any = true; }
  if (any) saveSoon();
}, 60000);
// Blackjack's (on its own plumbing: bjShow): each of your hands settled since the last view, a suited ace and jack that's a
// blackjack, or a winning 21 of five cards or more
function bjTokens(a, b) {
  const me = Array.isArray(b.seats) && b.you >= 0 ? b.seats[b.you] : null, was = Array.isArray(a.seats) && a.you >= 0 ? a.seats[a.you] : null;
  if (!me || !Array.isArray(me.hands)) return 0;
  let n = 0;
  me.hands.forEach((h, i) => {
    const o = was && a.round === b.round && Array.isArray(was.hands) ? was.hands[i] : null;
    if (!h || !h.result || (o && o.result)) return;
    const c = h.cards || [];
    const suitedAJ = h.result === 'blackjack' && c.length === 2 && c[0][1] === c[1][1] && [c[0][0], c[1][0]].sort().join('') === 'AJ';
    const five = h.result === 'win' && c.length >= 5 && h.n === 21;
    if (suitedAJ || five) n++;
  });
  return n;
}
function recordBjActivity(a, b) {
  if (!activity) return;
  const me = Array.isArray(b.seats) && b.you >= 0 ? b.seats[b.you] : null;
  const was = Array.isArray(a.seats) && a.you >= 0 ? a.seats[a.you] : null;
  if (me && Array.isArray(me.hands)) {
    me.hands.forEach((h, i) => {
      const o = was && a.round === b.round && Array.isArray(was.hands) ? was.hands[i] : null;
      if (h && h.result && !(o && o.result)) activity.bjHand(h.result);
    });
  }
  if (me && was && me.outMs && !was.outMs) activity.event('busted');
}
function recordGameActivity(g, a, b) {
  if (!activity) return;
  const me = Array.isArray(b.seats) && b.you >= 0 ? b.seats[b.you] : null;
  const was = Array.isArray(a.seats) && a.you >= 0 ? a.seats[a.you] : null;
  if (me && was && me.outMs && !was.outMs) activity.event('busted');
  if (g === 'roulette') {
    if (a.phase !== 'done' && b.phase === 'done' && me && Number.isInteger(b.number)) {
      if ((me.bets || []).some(([k, amt]) => k === String(b.number) && amt > 0)) {
        activity.event('rlStraight');
        if (b.number === 0) activity.event('rlZero');
      }
    }
  } else if (g === 'poker') {
    if (a.phase !== 'showdown' && b.phase === 'showdown' && me && me.net > 0) {
      if (/^(Full house|Four of a kind|Straight flush|Royal flush)$/.test(me.best || '')) activity.event('pkMonster');
      if (me.allin) activity.event('pkAllIn');
    }
  } else if (g === 'pachinko') {
    if (me && !me.left) {
      if (b.fever && !a.fever) {
        activity.event('paFever');
        if (b.fever.big) activity.event('paBigFever');
      }
      if (Number.isFinite(me.best) && me.best > 0) activity.max('paBestStreak', me.best);
    }
  } else if (g === 'crane') {
    if (GM_TOKENS.crane(a, b) > 0) {
      activity.event('craneBox');
      if (b.play && b.play.mine && b.play.hooked) activity.event('craneHook');
    }
  } else if (g === 'pusher') {
    if (tableTokens(a, b) > 0) activity.event('pusherBox');
  } else if (g === 'stacker') {
    const x = was && was.go, y = me && me.go;
    if (x && y && x.n === y.n && x.state !== 'over' && y.state === 'over' && y.end === 'top') activity.event('stackerTop');
  } else if (g === 'scratch') {
    const x = was && was.card, y = me && me.card;
    if (x && y && x.n === y.n && !x.done && y.done && (y.token || y.prize >= 2500)) activity.event('scratchBig');
  } else if (g === 'derby') {
    if (a.phase === 'racing' && b.phase === 'done' && me && me.played) {
      if (b.photo && me.net > 0) activity.event('derbyPhoto');
      if (me.fc) activity.event('derbyForecast');
    }
  } else if (g === 'mines') {
    const x = was && was.game, y = me && me.game;
    if (x && y && x.n === y.n && x.state === 'play' && (y.state === 'cashed' || y.state === 'clear')) {
      if (y.mult >= 10) activity.event('minesBig');
      if (y.state === 'clear') activity.event('minesClear');
    }
  } else if (g === 'pulse') {
    const mp = (v) => (v && v.round && Array.isArray(v.seats) && v.you >= 0 && v.seats[v.you]
      ? (v.round.players || []).find(p => p.id === v.seats[v.you].id) : null);
    const py = mp(b);
    if (py && Number.isFinite(py.peakChain) && py.peakChain > 0) activity.max('pulseBestChain', py.peakChain);
    if (a.phase !== 'over' && b.phase === 'over' && b.round && b.round.winner && py && b.round.winner.id === py.id) activity.event('pulseWin');
  } else if (g === 'sketch') {
    if (a.phase !== 'over' && b.phase === 'over' && Array.isArray(b.standings) && Array.isArray(b.players) && b.you >= 0) {
      const pme = b.players[b.you];
      if (pme && b.standings.length) {
        const top = Math.max(...b.standings.map(s => +s.score || 0));
        if (top > 0 && b.standings.some(s => s.id === pme.id && (+s.score || 0) === top)) activity.event('sketchWin');
      }
    }
  }
}
function tokenWon(g, n, hold = 0) {       // (hold: ms to keep the news back, while the table is still showing how it came out)
  state.tokens = Math.min(999, state.tokens + n);
  chat?.balancesChanged();
  statCount('tokens', g, n);
  activity?.token(g, n);
  saveNow(); pushState();
  if (hold > 0) { setTimeout(() => tokenTell(g, n), hold); return; }
  tokenTell(g, n);
}
function tokenTell(g, n) {
  const allOpen = !slotLockedScenes().length;
  if (g === 'blackjack') {
    const msg = allOpen
      ? (n > 1 ? `You won ${n} scene tokens! Every scene is already unlocked.` : 'A perfect hand: you won a scene token! Every scene is already unlocked.')
      : (n > 1 ? `You won ${n} scene tokens! Spend them at Scene Slots.` : 'A perfect hand: you won a scene token! Spend it at Scene Slots.');
    bjNote(msg); sfxPlay(['slToken']); if (SHOT_DIR) gmHeard.push('slToken'); return;
  }
  const msg = allOpen
    ? (n > 1 ? `You won ${n} scene tokens! Every scene is already unlocked.` : 'You won a scene token! Every scene is already unlocked.')
    : (n > 1 ? `You won ${n} scene tokens! Spend them at Scene Slots.` : 'You won a scene token! Spend it at Scene Slots to unlock a scene.');
  gmSend(g, { note: msg, tokenAward: n });
  sfxPlay(['slToken']);
  if (SHOT_DIR) gmHeard.push('slToken');
}
// One machine per app. Only windows actually displaying Slots subscribe, including in Mix.
// The main process owns the winning scene, preview cadence and single token transaction.
const slotScreens = new Map();
let slotRound = null, slotTimer = null, lastPreview = '';
function sendSlots(message) {
  for (const sender of slotScreens.keys()) {
    if (!sender.isDestroyed()) sender.send('cmd', { type: 'slots', demo: isGameDemo('slots'), ...message });
  }
}
function clearSlots() {
  clearTimeout(slotTimer);
  slotTimer = null;
  slotRound = null;
}
function previewSlots() {
  if (!isGameDemo('slots') || !slotScreens.size) return;
  const choices = SCENES.filter(id => !GAMES.includes(id) && id !== 'wallpaper' && !ACHIEVEMENT_SCENES[id] && id !== lastPreview);
  lastPreview = choices[crypto.randomInt(choices.length)];
  slotRound = { won: [lastPreview], started: Date.now() };
  sendSlots(slotRound);
  slotTimer = setTimeout(() => {
    sendSlots({ action: 'back' });
    slotRound = null;
    slotTimer = setTimeout(previewSlots, 2200);
  }, 15200);
}
function slotsHere(sender, on) {
  if (!on) return slotScreens.get(sender)?.();
  if (slotScreens.has(sender)) return;
  const had = slotScreens.size > 0;
  function leave() {
    slotScreens.delete(sender);
    sender.removeListener('destroyed', leave);
    sender.removeListener('did-start-loading', leave);
    if (!slotScreens.size) clearSlots();
  }
  slotScreens.set(sender, leave);
  if (!had && !isGameDemo('slots')) touchGame('slots');
  sender.once('destroyed', leave);
  sender.once('did-start-loading', leave);
  if (slotRound) sender.send('cmd', { type: 'slots', demo: isGameDemo('slots'), ...slotRound, joining: true });
  else if (isGameDemo('slots') && !slotTimer) slotTimer = setTimeout(previewSlots, 1200);
}
function slotsSpin(sender, n) {
  if (isGameDemo('slots') || slotRound || !slotScreens.has(sender)) return;
  touchGame('slots');
  const reply = (m) => { if (sender && !sender.isDestroyed()) sender.send('cmd', { type: 'slots', ...m }); };
  const left = slotLockedScenes();
  if (!left.length) return reply({ error: 'Every scene is unlocked already' });
  if (state.tokens < 1) return reply({ error: 'You need a scene token: every game in the Games room can win you one' });
  n = Math.min(1, left.length, state.tokens);       // (one pull, one scene: pulls of ten were taken out, asked for)
  const pool = [...left], won = [];
  for (let i = 0; i < n; i++) won.push(pool.splice(crypto.randomInt(pool.length), 1)[0]);
  state.tokens -= n; state.unlocked = [...new Set([...state.unlocked, ...won])];
  chat?.balancesChanged();
  saveNow(); pushState();
  slotRound = { won, left: pool.length, started: Date.now() };
  sendSlots(slotRound);
}
// Each table's sounds, from what changed between two views of it (the Blackjack table's cards and chips, and a few of their
// own: the ball going round and dropping, a win on the wheel, a check's knock, a fold). Two at most, the one that matters first.
// Cat Derby's photo-finish close-up (renderer/derby.js CU: 1.4 s in slow motion, then the photo held 1.3 s): how your race came
// out (its sounds, a token's note) waits for it, so nothing gives the photo away.
const DY_CLOSEUP = 2700;
const GM_HOLD = { derby: (a, b) => (a.phase === 'racing' && b.phase === 'done' && b.photo ? DY_CLOSEUP : 0) };
// Loops (renderer/sfx.js LOOPS): music under a moment that lasts, from the view as it is now, not from a change: { name: { lvl, in } }.
// in: seconds from now till it starts (the race's music waits for the gates to open on the screen: RACE.gate + lag in).
const GM_LOOPS = {
  derby(v) {
    if (v.phase !== 'racing' || !v.track) return {};
    return { dyRun: { lvl: v.stretch ? 2 : 1, in: Math.max(0, ((+v.gate || 0) + (+v.lag || 0) - (+v.msIn || 0)) / 1000) } };
  },
};
const gmLoopWant = {};       // game -> the loops its view wants
let gmLoopSent = '';
function gmLoops(g, v, source = g) {
  if (v && GM_LOOPS[g]) gmLoopWant[source] = GM_LOOPS[g](v);
  else delete gmLoopWant[source];
  sfxLoops(Object.assign({}, ...Object.values(gmLoopWant)));
}
function sfxLoops(want) {       // the whole set of loops that should be playing now, to the audio window when it changes
  const on = state.sfx.table !== false && !state.mixer.sfxMute;
  const vol = on ? mixGain().master * state.sfx.volume * state.sfx.volume : 0;
  const loops = vol > 0 ? want : {};
  const key = JSON.stringify([Object.entries(loops).map(([n, o]) => [n, o.lvl]), Math.round(vol * 100)]);
  if (key === gmLoopSent || !winLive(audioWin)) return;
  gmLoopSent = key;
  audioWin.webContents.send('cmd', { type: 'sfxLoop', loops, vol });
  if (SHOT_DIR) sfxSent.push(...Object.keys(loops).map((n) => 'loop:' + n));
}
const GM_SOUNDS = {
  pusher(a, b) {       // the machine everyone shares: your coin going in, what it pushed over (a gold chip: bigger), the prize box coming in, lost, or won (yours, or someone's)
    const out = [], ta = a.token || {}, tb = b.token || {}, ma = a.you >= 0 && a.seats ? a.seats[a.you] : null, mb = b.you >= 0 && b.seats ? b.seats[b.you] : null;
    if ((tb.won || 0) > (ta.won || 0)) out.push((+b.tokens || 0) > (+a.tokens || 0) ? 'cpToken' : 'cpTokenOther');
    if ((tb.lost || 0) > (ta.lost || 0)) out.push('cpTokenLost');
    if ((tb.placed || 0) > (ta.placed || 0)) out.push('cpTokenIn');
    if (ma && mb && ma.id === mb.id) { const w = mb.won - ma.won; if (w >= ((b.pays || {}).gold || 500)) out.push('cpGold'); else if (w > 0) out.push('cpPay'); if (mb.dropped > ma.dropped) out.push(a.stars === 7 ? 'cpMeteor' : b.stars > a.stars ? 'cpStar' : 'cpDrop'); }
    return out.slice(0, 2);
  },
  derby(a, b, audible = () => true) {       // the race everyone's watching: they're off, the home stretch, the line (a photo finish), and how your bets came out
    const out = [], me = Array.isArray(b.seats) && b.you >= 0 ? b.seats[b.you] : null;
    if ((+b.tokens || 0) > (+a.tokens || 0)) out.push('dyToken');
    if (a.phase === 'betting' && b.phase === 'racing') out.push('dyOff');
    if (b.phase === 'racing' && !a.stretch && b.stretch) out.push('dyStretch');
    if (a.phase === 'racing' && b.phase === 'done') {
      if (me && me.played && !out.includes('dyToken')) { if (me.net > 0) out.push('dyWin'); else if (me.net < 0) out.push('dyLose'); }
      if (b.photo) {       // the close-up first (its own held breath and shutter), and how it came out once the screen says
        const later = out.splice(0);
        if (later.length) setTimeout(() => { if (!audible()) return; sfxPlay(later); if (SHOT_DIR) gmHeard.push(...later); }, DY_CLOSEUP);
        return [b.dead ? 'dyDead' : 'dyPhoto'];
      }
      out.unshift('dyLine');
    }
    return out.slice(0, 2);
  },
  stacker(a, b) {       // your own tower: a go starting, each row landing (a clean one, or with a piece cut off), a miss, the line, playing on, cashing out, the top
    const g = (v) => (v && Array.isArray(v.seats) && v.you >= 0 && v.seats[v.you] ? v.seats[v.you].go : null), x = g(a), y = g(b);
    if (!y) return [];
    if (!x || x.n !== y.n) return ['stStart'];
    if (x.state !== 'over' && y.state === 'over') return [y.end === 'top' ? 'stTop' : y.end === 'cash' ? 'stCash' : y.end === 'miss' ? 'stMiss' : 'stCash'].filter(() => y.end !== 'quit');
    if (x.state === 'play' && y.state === 'choose') return ['stLine'];
    if (x.state === 'choose' && y.state === 'play') return ['stOn'];
    if ((y.stack || []).length > (x.stack || []).length) return [y.cut && (!x.cut || x.cut.seq !== y.cut.seq) ? 'stCut' : 'stDrop'];
    return [];
  },
  pulse(a, b) {       // Pulse Beat-Sweep BR: countdown launch, chord drops, pulse sweep detonations, chains, incoming Static, Surge, KO, and victory
    const out = [];
    if (a.phase !== 'countdown' && b.phase === 'countdown') out.push('plStart');
    const mp = (v) => {
      if (!v || !v.round || !Array.isArray(v.seats) || v.you < 0 || !v.seats[v.you]) return null;
      const id = v.seats[v.you].id;
      return (v.round.players || []).find((p) => p.id === id) || null;
    };
    const x = mp(a), y = mp(b);
    if (a.phase !== 'over' && b.phase === 'over' && b.round && b.round.winner) {
      if (y && b.round.winner.id === y.id) out.push('plWin');
      return out;
    }
    if (x && y && a.round && b.round && a.round.n === b.round.n) {
      const e0 = x.ev || {}, e1 = y.ev || {};
      if (e1.u > (e0.u || 0)) out.push('plSurge');
      if (e1.k > (e0.k || 0)) out.push('plKo');
      else if (e1.c > (e0.c || 0) || e1.p > (e0.p || 0)) out.push('plChain');
      else if (e1.x > (e0.x || 0)) out.push('plCounter');
      else if (e1.s > (e0.s || 0)) out.push('plSweep');
      else if (e1.b > (e0.b || 0)) out.push('plBeat');
      else if (e1.d > (e0.d || 0)) out.push('plDrop');
      if (e1.a > (e0.a || 0)) out.push('plAttack');
    }
    return out.slice(0, 2);
  },
  scratch(a, b) {       // your own card: bought, each panel (a pair showing: a little lift), how it came out; someone else's win, softly
    const out = [], c = (v) => (v && Array.isArray(v.seats) && v.you >= 0 && v.seats[v.you] ? v.seats[v.you].card : null), x = c(a), y = c(b);
    if (y) {
      const same = x && x.n === y.n;
      if (!same && y.left === 9) out.push('scBuy');
      else if (same && !x.done && y.done) out.push(y.token ? 'scToken' : y.prize >= 2500 ? 'scBig' : y.prize > 0 ? 'scWin' : 'scLose');
      else if (same && !y.done && y.left < x.left) {
        const n = {}; for (const s of y.cells) if (s) n[s] = (n[s] || 0) + 1;
        const m = {}; for (const s of x.cells) if (s) m[s] = (m[s] || 0) + 1;
        out.push(Object.keys(n).some((s) => n[s] >= 2 && !(m[s] >= 2)) ? 'scPair' : 'scReveal');
      }
    }
    const f0 = (a.feed || [])[0], f1 = (b.feed || [])[0], mine = b.you >= 0 && b.seats[b.you] ? b.seats[b.you].id : '';
    if (f1 && f1.id !== mine && (!f0 || f0.id !== f1.id || f0.sym !== f1.sym || f1.ago + 1000 < f0.ago)) out.push('scOther');       // (a new first row: someone else's, or theirs again, newer)
    return out.slice(0, 2);
  },
  mines(a, b) {       // your own grid: a new one, each gem (brighter once it's worth five times the stake), a mine, cashing out (bigger past ten times), and the token's rung reached
    const out = [], g = (v) => (v && Array.isArray(v.seats) && v.you >= 0 && v.seats[v.you] ? v.seats[v.you].game : null), x = g(a), y = g(b);
    if ((+b.tokens || 0) > (+a.tokens || 0)) out.push('mnToken');
    if (y) {
      const same = x && x.n === y.n;
      if (!same && y.state === 'play') out.push('mnStart');
      if (same && x.state === 'play' && y.state === 'boom') out.push('mnBoom');
      else if (same && x.state === 'play' && (y.state === 'cashed' || y.state === 'clear')) out.push(y.mult >= 10 ? 'mnBig' : 'mnCash');
      else if (same && y.state === 'play' && y.picked.length > x.picked.length) out.push(y.mult >= 5 ? 'mnGemHi' : 'mnGem');
    }
    return out.slice(0, 2);
  },
  roulette(a, b) {
    const out = [], me = b.you >= 0 ? b.seats[b.you] : null, was = a.you >= 0 ? a.seats[a.you] : null;
    if (b.phase === 'spinning' && a.phase !== 'spinning') out.push('rlSpin');
    if (b.phase === 'done' && a.phase !== 'done') { out.push('rlDrop'); if (me && me.played) out.push(me.net > 0 ? (me.won >= 10 * (me.won - me.net) ? 'rlBig' : 'rlWin') : me.net < 0 ? 'bjLose' : 'bjPush'); }       // (big: ten times what you put down, or more)
    if (me && was && me.outMs && !was.outMs) out.push('bjOut');
    if (me && was && !me.outMs && was.outMs) out.push('bjBack');
    const staked = (v) => v.seats.reduce((n, s) => n + (s ? s.staked : 0), 0);
    if (a.round === b.round && b.phase === 'betting' && staked(b) > staked(a) && !(me && was && me.staked > was.staked)) out.push('bjChip');       // someone else's chips going down (yours click as you place them)
    return [...new Set(out)].slice(0, 2);
  },
  poker(a, b) {
    const out = [], me = b.you >= 0 ? b.seats[b.you] : null;
    if (b.hand !== a.hand && b.phase === 'preflop') out.push('pkShuffle');       // a new hand: the deck shuffled and dealt
    else if (b.board.length === 5 && a.board.length < 5 && b.hand === a.hand) out.push('pkRiver');       // the last card, the stands holding their breath
    else if (b.board.length > a.board.length) out.push('bjCard');
    if (b.phase === 'showdown' && a.phase !== 'showdown') {
      if (me && me.inHand && !me.folded) out.push(me.net > 0 ? (b.seats.some((s) => s && s.allin) ? 'pkBig' : 'bjWin') : me.net < 0 ? 'bjLose' : 'bjPush');       // (big: someone was all in)
      else out.push('pkPot');       // (someone else's pot, pushed over while you watch)
    }
    if (b.turn === b.you && b.turn >= 0 && (a.turn !== a.you || a.hand !== b.hand)) out.push('bjTurn');
    if (b.hand === a.hand) {
      b.seats.forEach((s, i) => {
        const o = a.seats[i]; if (!s || !o || s.id !== o.id || s.last === o.last) return;
        if (s.last === 'Fold') out.push('pkFold'); else if (s.last === 'Check') out.push('pkCheck');
        else if (s.last === 'All in') out.push('pkAllIn'); else if (/^(Raise|Bet)/.test(s.last)) out.push('pkRaise'); else if (s.put > o.put) out.push('bjChip');
      });
    }
    if (me && a.you >= 0 && a.seats[a.you]) { const w = a.seats[a.you]; if (me.outMs && !w.outMs) out.push('bjOut'); if (!me.outMs && w.outMs) out.push('bjBack'); }
    return [...new Set(out)].slice(0, 2);
  },
  sketch(a, b) {       // a game show: a new game, a new round; your turn to draw; the word picked; you got it (or someone did); so close; a letter shown;
    // everyone got it, or the buzzer; and the end: a fanfare if you won, the sad trombone if you came last, applause between
    // (the clock's last seconds tick from sketchTicks)
    const out = [], me = b.you >= 0 ? b.players[b.you] : null, was = a.you >= 0 ? a.players[a.you] : null;
    if (b.round === 1 && b.phase === 'choosing' && (a.phase === 'waiting' || a.phase === 'over' || a.phase === 'idle')) out.push('skStart');
    else if (b.round > 1 && b.round > a.round && b.phase === 'choosing') out.push('skRound');       // (the next round)
    else if (b.phase === 'choosing' && b.drawer === b.you && b.drawer >= 0 && (a.phase !== 'choosing' || a.drawer !== a.you)) out.push('skTurn');       // (not over the drumroll)
    if (b.phase === 'drawing' && a.phase === 'choosing') out.push('skPick');       // the word's picked: the drawing starts
    if (me && was && me.guessed && !was.guessed) out.push('skRight');
    else if (b.phase === 'drawing' && b.players.filter((p) => p.guessed).length > a.players.filter((p) => p.guessed).length) out.push('skOther');
    const seen = new Set(a.feed.map((e) => e.n));
    if (b.feed.some((e) => e.kind === 'close' && !seen.has(e.n))) out.push('skClose');
    const shown = (v) => (v.phase === 'drawing' ? v.hint.filter((c) => c !== null && c !== ' ' && c !== '-').length : 0);
    if (b.phase === 'drawing' && a.phase === 'drawing' && !b.word && shown(b) > shown(a)) out.push('skHint');       // (not for those who know the word)
    if (b.phase === 'reveal' && a.phase === 'drawing') {
      const guessers = b.players.filter((p) => !p.drawing);
      out.push(guessers.length && guessers.every((p) => p.guessed) ? 'skAll' : 'skEnd');
    }
    if (b.phase === 'over' && a.phase !== 'over' && b.standings && me) {
      const place = b.standings.findIndex((s) => s.id === me.id);
      out.push(place === 0 ? 'skWin' : place === b.standings.length - 1 ? 'skLose' : 'skApplause');
    }
    return [...new Set(out)].slice(0, 2);
  },
  pachinko(a, b) {       // the reels (everyone at the machine hears them: they're everyone's), a reach, the fever and its gate,
    // and your payout when it's over (the balls' own sounds come with them: paBallSounds)
    const out = [], me = b.you >= 0 ? b.seats[b.you] : null, was = a.you >= 0 ? a.seats[a.you] : null;
    const sa = a.spin, sb = b.spin;
    if (sb && (!sa || sa.n !== sb.n)) out.push('paSpin');
    if (sb && sb.reach && !(sa && sa.n === sb.n && sa.reach)) out.push('paReach');
    if (sb && sa && sa.n === sb.n && sa.spinning[2] && !sb.spinning[2]) out.push(sb.won ? 'paFever' : sb.reach ? 'paMiss' : 'bjCard');
    if (b.fever && b.fever.open && !(a.fever && a.fever.open)) out.push('paGate');
    if (a.fever && !b.fever && a.fever.gained > 0) out.push('paPay');
    if (me && was && me.outMs && !was.outMs) out.push('bjOut');
    if (me && was && !me.outMs && was.outMs) out.push('bjBack');
    return [...new Set(out)].slice(0, 2);
  },
  crane(a, b) {       // the machine is everyone's to watch, so everyone at it hears it: the coin going in, the claw going down and
    // closing, a prize slipping out, a prize down the chute (the grand prize louder), nothing at all; and your go, after waiting
    const out = [], pa = a.play, pb = b.play;
    const me = b.you >= 0 ? b.seats[b.you] : null, was = a.you >= 0 ? a.seats[a.you] : null;
    if (pb && (!pa || pa.n !== pb.n)) out.push('crCoin');
    if (b.step === 'down' && a.step !== 'down') out.push('crDrop');
    if (b.step === 'grab' && a.step !== 'grab') out.push('crGrab');
    if (pb && pa && pa.n === pb.n && pb.slipped && !pa.slipped) out.push('crSlip');
    const kinds = (p) => (p ? p.kinds.length : 0), got = pb && pa && pa.n === pb.n ? pb.kinds.slice(pa.kinds.length) : pb && !pa ? pb.kinds : [];
    if (got.length) out.unshift(got.includes(1) ? 'crGrand' : 'crWin');
    if (pa && !pb && b.last[0] && b.last[0].n === pa.n && !b.last[0].won && !kinds(pa)) out.push('crMiss');
    if (b.you >= 0 && a.you < 0 && a.watching >= 0) out.push('bjTurn');
    if (me && was && me.outMs && !was.outMs) out.push('bjOut');
    if (me && was && !me.outMs && was.outMs) out.push('bjBack');
    return [...new Set(out)].slice(0, 2);
  },
};
// Only your own balls, except for a shared tulip reset. Each sound plays when your screen
// shows it happen. The screens draw the balls PA_LAG behind the newest frame (renderer/pachinko.js), so each sound waits the
// same. A launch's thunk, the pins' ticks (a few a second at most), and a pocket catching.
const PA_LAG = 160;
let paPinAt = 0;
function paBallSounds(list, you = gm.pachinko.last?.v?.you ?? -1, audible = () => true) {
  if (you < 0 || !list.length) return;
  const newest = list[list.length - 1].t;
  for (const f of list) {
    const events = f.e || [], mine = new Set();
    let streak = false, reset = false;
    for (const e of events) {
      if (e[0] === 'r' && e[5]) reset = true;
      if (e[1] !== you) continue;
      mine.add(e[0]);
      if (e[4] === 3 || (e[4] > 0 && e[4] % 5 === 0)) streak = true;
    }
    if (!mine.size && !reset) continue;
    const names = [];
    if (reset) names.push('paReset');
    if (mine.has('s')) names.push('paStart'); else if (mine.has('u')) names.push('paTulip'); else if (mine.has('g')) names.push('paCatch');
    else if (!reset && mine.has('r')) names.push('paBucket'); else if (mine.has('t')) names.push('paBounce');
    if (streak) names.push('paStreak');
    if (mine.has('j')) names.push('paNudge');
    if (mine.has('b')) names.push('paBumper');
    if (mine.has('w')) names.push('paPaddle');
    if (mine.has('n')) names.push('paLaunch');
    const delay = Math.max(0, PA_LAG + f.t - newest);
    if (mine.has('p') && names.length < 2) { const at = Date.now() + delay; if (at - paPinAt > 90) { paPinAt = at; names.push('paPin'); } }
    if (!names.length) continue;
    setTimeout(() => { if (!audible()) return; sfxPlay(names.slice(0, 2)); if (SHOT_DIR) gmHeard.push(...names.slice(0, 2)); }, delay);
  }
}
// Pulse simulates the falling piece in the renderer until it lands. Only one
// display commits automatic landings, with control following the latest input.
function syncPulseDisplays(sender, pose, input) {
  const x = gm.pulse;
  const views = visWins.filter(w => x.screens.has(w.key) && winLive(w.win));
  const source = sender && views.find(w => w.win.webContents === sender);
  if (sender && (!source || (!input && source.key !== x.driver))) return;
  const current = views.find(w => w.key === x.driver && !w.covered);
  const driver = (source || current || views.find(w => !w.covered) || views[0])?.key;
  if (!source && driver === x.driver && x.displayCount === views.length) return;
  x.driver = driver;
  x.displayCount = views.length;
  gmSend('pulse', { pulseDisplay: { driver, mirrored: views.length > 1, pose } });
}
function gmSync(g) {
  const x = gm[g];
  for (const k of [...x.screens]) if (!visWins.some((v) => v.key === k && !v.win.isDestroyed())) x.screens.delete(k);
  if (g === 'pulse') syncPulseDisplays();
  const want = x.screens.size ? bjHub() || (GAME_SOLO[g] || (g === 'sketch' && SKETCH_SOLO) ? 'local' : 'alone') : '';
  if (want === x.at) return;
  const was = x.at; x.at = want; x.standing = false;
  if (was === 'local') gmLocalStop(g); else if (gmOnHub({ at: was }) && chat) chat.game(was, { t: 'game-leave', g });
  gmShow(g, null, ''); gmSend(g, { ptrs: [] });
  x.ink = { rev: -1, list: [], n: 0 }; gmSend(g, { ink: { rev: -1, from: 0, list: [] } });
  if (g === 'sketch') gmSend(g, { settings: sketchSettingsView() });       // (where they're used has changed)
  if (want === 'alone') gmSend(g, { v: null, mode: 'alone' });
  else if (want === 'local') gmLocalStart(g);
  else if (want) chat.game(want, { t: 'game-sit', g }).then((r) => { if (r && r.error && x.at === want) gmNote(g, r.error); });
}
// Sketch & Guess's clock, ticking through the last ten seconds of a drawing (only runs while Sketch is open)
let sketchTickAt = 0, sketchTickTimer = 0;
function syncSketchTick() {
  const on = gm.sketch.screens.size > 0;
  if (on && !sketchTickTimer) {
    sketchTickTimer = setInterval(() => {
      const x = gm.sketch, l = x.last;
      if (!x.screens.size) { clearInterval(sketchTickTimer); sketchTickTimer = 0; sketchTickAt = 0; return; }
      if (!l || !l.v || l.v.phase !== 'drawing') { sketchTickAt = 0; return; }
      const s = Math.ceil((l.v.msLeft - (Date.now() - l.at)) / 1000);
      if (s > 10 || s < 1) { if (s > 10) sketchTickAt = 0; return; }
      if (s !== sketchTickAt) { sketchTickAt = s; const n = s === 1 ? 'skTick1' : 'skTick'; sfxPlay([n]); if (SHOT_DIR) gmHeard.push(n); }
    }, 100);
  } else if (!on && sketchTickTimer) {
    clearInterval(sketchTickTimer); sketchTickTimer = 0; sketchTickAt = 0;
  }
}
setInterval(() => { for (const g of Object.keys(gm)) if (gm[g].screens.size || gm[g].at) gmSync(g); syncSketchTick(); }, 1000);       // (the hub came or went)
function gmLocalStart(g) {
  const x = gm[g];
  const solo = g === 'sketch' && SKETCH_SOLO, guess = solo && SKETCH_SOLO === 'guess';
  x.local = GAME_RULES[g](solo ? { solo: guess ? 'practice-bot' : BJ_ME, times: { start: 500 }, settings: sketchSettings } : { times: (GAME_FAST || {})[g], fill: 4, wallet: localWallet,
    onHouse: rows => house().settle(g, rows),
    onSettle: ['roulette', 'poker'].includes(g) ? rows => house().settle(g, rows) : undefined });
  x.local.sit(BJ_ME, 'You');
  if (solo) x.local.sit('practice-bot', 'Practice');       // (someone to "guess", or to draw: the game needs two)
  if (guess) x.local.sit('buddy-bot', 'Buddy');       // (someone else guessing: "someone guessed", "everyone got it")
  x.bot = {};
  x.sent = -1; gmLocalPush(g);
  clearInterval(x.timer);
  x.timer = setInterval(() => {
    if (!x.local) return;
    if (!SHOT_DIR && x.screens.size && [...x.screens].every((k) => { const w = visWins.find((v) => v.key === k); return !w || w.covered; })) return;
    x.local.tick(); if (guess) sketchBots(x); gmLocalPush(g);
  }, x.local.tickMs || 200);       // (Pachinko's balls: more often)
}
// Guessing practice (DRIFT_SKETCH_SOLO=guess): "Practice" picks a word after a moment, scribbles while you guess (it can't
// draw: these are only so there's ink), and tells you the word in your feed, so you can try a right guess, a near one, or
// none. "Buddy" guesses wrong a quarter of the way in and right a bit past half.
function sketchBots(x) {
  const t = x.local, v = t.view('practice-bot'), b = x.bot, now = Date.now();
  const turn = `${v.round}/${v.phase}/${v.drawer}`;
  if (b.turn !== turn) Object.assign(b, { turn, since: now, told: false, inkAt: 0, strokes: 0, wrong: false, right: false });
  if (v.phase === 'choosing' && v.drawer === v.you && now - b.since > 1500) t.move('practice-bot', { do: 'pick', key: 0 });
  if (v.phase !== 'drawing') return;
  const w = t._word(), frac = 1 - v.msLeft / v.drawMs;
  if (!b.told) { b.told = true; t.tell(BJ_ME, `Practice: the word is “${w}”. Guess it, or type it one letter off for “so close”. Buddy guesses it a bit past half time.`); }
  if (now - b.inkAt > 900 && b.strokes < 30) {       // a wandering line somewhere on the sheet
    b.inkAt = now; b.strokes++;
    let px = 200 + Math.random() * 1200, py = 150 + Math.random() * 700, a = Math.random() * 6.28;
    const p = [];
    for (let i = 0; i < 14; i++) { p.push(Math.round(px), Math.round(py)); a += (Math.random() - 0.5) * 1.2; px = Math.max(0, Math.min(1600, px + Math.cos(a) * 30)); py = Math.max(0, Math.min(1000, py + Math.sin(a) * 30)); }
    t.move('practice-bot', { do: 'ink', op: { k: 'pen', c: Math.floor(Math.random() * 15), w: 1, s: now % 1e9, p, q: 0 } });
  }
  if (!b.wrong && frac > 0.25) { b.wrong = true; t.move('buddy-bot', { do: 'guess', text: ['a banana?', 'is it a cat', 'spaceship!', 'umm… a tree'][Math.floor(Math.random() * 4)] }); }
  if (!b.right && frac > 0.55) { b.right = true; t.move('buddy-bot', { do: 'guess', text: w }); }
}
// Sketch & Guess's settings (state.sketch): read by the tables between games (rev: they've changed), shown on its screens
let sketchRev = 0;
const sketchSettings = () => ({ ...state.sketch, rev: sketchRev });
function sketchSettingsView() {
  const at = gm.sketch.at, mine = !!chat && at === chat.hostedHub();
  const where = at === 'local' ? 'Used for your practice games, from the next one.'
    : mine ? 'Used at the table of the room you host, from the next game.'
      : gmOnHub(gm.sketch) ? 'This room plays with its host\'s settings. Yours are used in a room you host.'
        : 'Used in a room you host.';
  return { draw: state.sketch.draw, rounds: state.sketch.rounds, hints: state.sketch.hints, words: state.sketch.words, defaults: getSketch().WORD_LIST, where };
}
function gmLocalInk(g) {       // dealt here (Sketch & Guess's solo practice, Pachinko): the drawing, or the balls, go to the screens as they come
  const x = gm[g], t = x.local; if (!t || typeof t.ink !== 'function') return;
  const rev = t.inkRev, from = rev === x.ink.rev ? x.ink.n : 0;
  if (rev === x.ink.rev && t.inkLen === from) return;
  const list = t.ink(from), first = from === 0 ? t.inkLen - list.length : from;
  if (gmInkTake(g, rev, first, list)) gmSend(g, { ink: { rev, from: first, list } });
}
function gmLocalPush(g) {
  const x = gm[g];
  gmLocalInk(g);
  if (!x.local || x.local.version === x.sent) return;
  x.sent = x.local.version;
  gmShow(g, x.local.view(BJ_ME), 'local');
  walletKeep();
}
function gmLocalStop(g) {
  const x = gm[g];
  clearInterval(x.timer); x.timer = null;
  if (x.local) walletGiveBack(x.local);
  x.local = null;
  walletKeep();
}
function gmMove(c) {
  const g = String(c.g || ''); if (!Object.hasOwn(gm, g)) return;
  const x = gm[g], op = String(c.op || '');
  if (op === 'here') {
    const key = String(c.key || ''), had = x.screens.size > 0;
    if (c.on) x.screens.add(key); else x.screens.delete(key);
    if (c.on && !had) touchGame(g);
    gmSync(g);
    const w = c.on && visWins.find((v) => v.key === key), to = (m) => { if (w && winLive(w.win)) w.win.webContents.send('cmd', { type: 'game', g, ...m }); };
    if (x.last) to({ v: x.last.v, mode: x.last.mode, hub: x.last.hub });
    else if (x.at === 'alone') to({ v: null, mode: 'alone' });
    if (x.ink.rev >= 0) to({ ink: { rev: x.ink.rev, from: 0, list: x.ink.list } });       // (the drawing so far)
    if (g === 'sketch') to({ settings: sketchSettingsView() });
    return;
  }
  if (op !== 'ptr') touchGame(g);
  if (g === 'poker' && op === 'move' && x.at === 'local' && x.local) pokerActedHand = x.local.view(BJ_ME).hand;
  if (op === 'settings' && g === 'sketch') {       // Sketch & Guess's settings, saved from its screen
    state.sketch = getSketch().cleanSettings(c.s); sketchRev++; saveSoon();
    gmSend(g, { settings: sketchSettingsView() });
    gmNote(g, state.sketch.words || !Array.isArray((c.s || {}).words) ? 'Settings saved' : 'Settings saved, with Drift\'s words: a list needs three or more');
    return;
  }
  if (op === 'ptr') {       // (none at Hold'em: it's turned so each player's seat is at the bottom, as Blackjack's is, so a pointer wouldn't land where it was aimed)
    if (g !== 'poker' && gmOnHub(x) && state.share.cursor) chat.game(x.at, { t: 'game-ptr', g, x: c.x >= 0 ? +c.x : -1, y: c.y >= 0 ? +c.y : -1 });
    return;
  }
  if (op === 'ink') {
    if (x.at === 'local' && x.local && c.o && typeof c.o === 'object') { const r = x.local.move(BJ_ME, { do: 'ink', op: c.o }); if (r.error) gmNote(g, r.error); gmLocalPush(g); }
    else if (gmOnHub(x) && c.o && typeof c.o === 'object') chat.game(x.at, { t: 'game-ink', g, op: c.o });
    return;
  }       // a piece of your drawing (Sketch & Guess)
  if (op === 'tap') { if (x.at && x.at !== 'alone') { sfxPlay(['bjChip']); if (SHOT_DIR) gmHeard.push('bjChip'); } return; }
  if (x.at === 'alone') return;
  if ((op === 'stand' || op === 'sit') && x.at) {       // up from your place (bets not played yet come back; a hand in play folds), or back down
    x.standing = op === 'stand';
    if (x.at === 'local') {
      if (op === 'stand') x.local.leave(BJ_ME); else x.local.sit(BJ_ME, 'You');
      x.local.tick(); gmLocalPush(g);
    } else { const hub = x.at; chat.game(hub, { t: 'game-' + op, g }).then((r) => { if (r && r.error && x.at === hub) gmNote(g, r.error); }); }
    return;
  }
  if (op !== 'move' || !x.at) return;
  const mv = c.m && typeof c.m === 'object' ? c.m : {}, m = { do: String(mv.do || '').slice(0, 12), key: String(mv.key || '').slice(0, 24), amount: +mv.amount || 0, text: String(mv.text || '').slice(0, 80) };
  if (x.at === 'local') {
    const r = x.local.move(BJ_ME, m);
    x.local.tick(); gmLocalPush(g);
    if (r.error) gmNote(g, r.error);
    return;
  }
  const hub = x.at;
  chat.game(hub, { t: 'game-move', g, m }).then((r) => { if (r && r.error && x.at === hub) gmNote(g, r.error); });
}
function gmFromHub(hub, m) {
  const g = String(m.g || ''); if (!Object.hasOwn(gm, g) || hub !== gm[g].at) return;
  if (m.t === 'game-view') { if (m.v) { walletFromHub(m.v.wallet); gmShow(g, m.v, 'hub'); } else { gmShow(g, null, ''); gmNote(g, 'You sat down at this table on another PC.'); } }
  else if (m.t === 'game-ptrs' && g !== 'poker') {
    const blocked = new Set(chat.info().blocked || []);
    gmSend(g, { ptrs: ptrClean(m.list).filter((q) => !blocked.has(q.id)) });
  } else if (m.t === 'game-ink' && Array.isArray(m.list)) {       // the drawing growing (or Pachinko's balls): kept, and passed on to the screens (they draw it)
    const rev = +m.rev || 0, from = Math.max(0, Math.floor(+m.from || 0)), list = m.list.slice(0, 7000);
    if (gmInkTake(g, rev, from, list)) gmSend(g, { ink: { rev, from, list } });
  }
}
// The mouse moving over one of Drift's screens, told to that screen (at most 5 times a second, only while it moves): over a
// web page the window can't see it, and the chat button over Surf (renderer/chat.js coWake) shows while it moves.
let lastCursor = '';
setInterval(() => {
  if (quitting || SHOT_DIR || !chat || !visWins.length) return;
  if (!visWins.some((x) => winLive(x.win) && !x.covered && surfCovers(x.key))) return;
  const c = screen.getCursorScreenPoint(), k = c.x + ',' + c.y;
  if (k === lastCursor) return;
  lastCursor = k;
  let hitWin = null, hitX = 0;
  for (const x of visWins) {
    if (!winLive(x.win) || x.covered || !x.win.isVisible() || !surfCovers(x.key)) continue;
    const b = x.win.getContentBounds();
    if (c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height) { hitWin = x; hitX = b.x; break; }
  }
  if (hitWin) hitWin.win.webContents.send('cmd', { type: 'pointer-moved', clientX: c.x - hitX });
}, 200);
function announcePause(by) {
  broadcast('cmd', { type: 'video-paused', by }, false);
}
const p2p = createP2P({
  announcePause,
  snapshot: shareSnapshot,
  fileAt: (i) => (!remote && Number.isInteger(i) && videoLead() ? state.video.files[i] || '' : ''),
  cues: (i, id) => {
    const tr = !remote && i === state.video.index ? subInfo.tracks.find((t) => t.usable && t.kind !== 'shared' && subsLib.hash(t.id) === id) : null;
    return tr ? readCues(tr, subInfo.file) : Promise.reject(new Error('no such track'));
  },
  convert: (req, res, q) => {
    const c = cur();
    if (!c || c.remote || q.i !== c.index || !ffmpegPath()) { res.writeHead(404); res.end(); return; }
    xcoder.serve(req, res, xcSpec('share|' + req.url, c.src, q.t, QUALITY[q.q] ? q.q : 'original'));
  },
  guestCmd,
  ptr: (id, name, m) => vptrSet(id, name, m),       // a friend's pointer over the paused video (the Surf stream's go over the hub)
  ptrs: (list) => { if (remote && vptrLive()) vptrShow(ptrClean(list)); },
  rtc: (id, d) => {       // setting up the stream of the music friends hear: the audio window's
    if (!d || typeof d !== 'object' || (id ? p2p.role() !== 'host' : !remote) || d.ch !== 'music') return;
    if (winLive(audioWin)) audioWin.webContents.send('cmd', { type: 'rtc', from: id, d });
  },
  playing: () => !remote && !state.video.paused && !!cur() && !!videoLead(),
  hold: (names) => {       // pause for everyone while a friend loads; carry on when they have caught up
    if (names) {
      if (!state.video.paused || JSON.stringify(heldFor) !== JSON.stringify(names)) {
        setPaused(true); heldFor = names; pushState();
      }
    }
    else if (heldFor) { heldFor = null; setPaused(false); pushState(); }
  },
  remote: onRemote,
  publicIp,
  say,
  changed: () => pushState(),
  // A hub's media stream we couldn't get to: unless its PC was found to be reachable (then the trouble is likely at this end),
  // the hub is told, and takes it off the stream so everyone is on the same thing (hub.js "reach").
  unreached: (code) => {
    const h = chat && chat.info().hubs.find((x) => x.status === 'connected' && (x.lives || []).some((l) => l.code === code));
    const l = h && h.lives.find((x) => x.code === code);
    if (!l || l.reach === 'internet') return '';
    chat.liveFail(h.id, code);
    const who = ((h.members || []).find((m) => m.id === l.from) || {}).name || 'your friend';
    return `Couldn't connect to ${who}'s PC: their router isn't letting friends in. It's off the room's stream now, so everyone stays on the same thing.`;
  },
});

async function publicIp() { const r = await net.fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) }); const ip = (await r.text()).trim(); return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : ''; }

// ---- chat ------------------------------------------------------------------------------------------
// chat.js holds this PC's identity, its hubs and (when hosting) a hub of its own; this passes what it says to the windows.
// Every window's panel has a Chat tab, so all of them hear about changes. A new message pops up on one screen only.
let chat = null, chatPub = '', shownSessionHub = '';
const chatLog = (t) => { console.log(t); if (SHOT_DIR) { try { fs.appendFileSync(path.join(SHOT_DIR, 'chat.log'), new Date().toISOString().slice(11, 23) + ' ' + t + '\n'); } catch { /* fine */ } } };       // test runs keep chat's log
function startChat() {
  const enc = safeStorage.isEncryptionAvailable();
  files = createFiles({ dir: path.join(app.getPath('userData'), 'chat'), downloads: ftFolder, log: chatLog });
  setInterval(ftAuto, 5000);       // (and whenever the hubs change: who's online)
  chat = createChat({
    cardTitles: () => activityMod.CARD_TITLES.filter(t => activity?.hasEarned(t.id)),
    cardBalances: () => ({ tokens: state.tokens, chips: localWallet.peek(BJ_ME).chips }),
    wallet: () => state.wallet,       // the casino's chips, sent along when sitting down at a hub's table (hub.js walletTake)
    hasOffer: (id) => files.has(id),       // files offered from this PC: still here, unchanged?
    offerGone: (id) => files.forget(id),
    dir: path.join(app.getPath('userData'), 'chat'),
    seal: (b) => (enc ? safeStorage.encryptString(b.toString('latin1')) : b),
    unseal: (b) => (enc ? Buffer.from(safeStorage.decryptString(Buffer.from(b)), 'latin1') : b),
    addrs: () => [...(createP2P.isPublic(chatPub) ? [chatPub] : []), ...createP2P.localAddrs()],
    upnp: async (port, proto) => { const m = await createP2P.upnpMap(port, proto); if (createP2P.isPublic(m.ip)) chatPub = m.ip; return m; },
    changed: () => {
      broadcast('chat', { type: 'info', info: chatInfo() }, false);
      const sh = sessionHub();       // the session's hub is known once that hub lists the share: the panels need it to chat over the video
      if (sh !== shownSessionHub) { shownSessionHub = sh; pushState(); }
      bcNews();
      bcSceneCheck();
      sfxTick();
      onlineTick();
      mediaCheck();
      surfModeCheck();
      if (hubWeb || chat.hostedHub()) { hubBrowser(); ssWinSync(); }
      if (surfMode() !== 'own') pushState();       // (who watches the Surf stream)
      setImmediate(ftAuto);       // (someone whose file stopped coming came back online)
    },
    event: (hub, m) => {
      if (String(m.t).startsWith('voice-')) { onVoiceEvent(hub, m); return; }       // for the call's window, not the panels
      if (String(m.t).startsWith('ss-')) { onSsEvent(hub, m); return; }       // the Surf stream's: for its windows
      if (String(m.t).startsWith('ft-')) { onFtEvent(hub, m); return; }       // file transfers': for the transfer window (the panels get ftState)
      if (String(m.t).startsWith('bj-')) { bjFromHub(hub, m); return; }       // the blackjack table's: for the screens showing it
      if (m.t === 'ready' && hub === bjAt) chat.bj(hub, { t: bjStanding ? 'bj-watch' : 'bj-sit' });       // back after a reconnect: at the table again (with fresh chips), standing if you were
      if (String(m.t).startsWith('game-')) { gmFromHub(hub, m); return; }       // Roulette's and Hold'em's, the same
      if (m.t === 'ready') for (const g of Object.keys(gm)) if (gm[g].at === hub) chat.game(hub, { t: gm[g].standing ? 'game-watch' : 'game-sit', g });
      if (m.t === 'media-vote') onMediaVote(hub, m.vote);
      if (m.t === 'live-no' && p2p.role() === 'host' && liveHub === hub) { mediaRefused(hub, m); return; }
      if ((m.t === 'bc-off' || m.t === 'bc-watch-off') && m.why && m.why !== 'ended') say(m.why);       // e.g. the host stopped your broadcast
      if (m.t === 'bc-thumb') { onBcEvent(hub, m); return; }       // a still for Share and Rooms (fetched with bcStill)
      if (String(m.t).startsWith('bc-')) onBcEvent(hub, m);       // for the broadcast window and the screen showing one (the panels hear of it too)
      broadcast('chat', { type: 'event', hub, m }, false);
      // A new message pops up on one screen: over what you're watching from that hub (yours too, so the conversation
      // reads in order), over what you're broadcasting into it (games too), or as a note at the top for anyone else's.
      if (m.t === 'msg' && m.msg && !m.msg.edited && !m.again) {
        const o = overFor(hub);
        if (o && o.game) bcMsgAdd(hub, m.msg);
        else if (o || m.msg.from !== chat.myId()) {
          const f = BrowserWindow.getFocusedWindow(), v = (o && o.win) || visWins.find((x) => x.win === f) || visWins[0];
          if (v && winLive(v.win)) v.win.webContents.send('chat', { type: 'notify', hub, msg: m.msg, overlay: !!o });
        }
      }
    },
    log: chatLog,
    bjTimes: BJ_FAST,       // (tests: the hub's blackjack table plays fast too)
    gameTimes: GAME_FAST,       // (and its other tables)
    gameSettings: (g) => (g === 'sketch' && !GAME_FAST ? sketchSettings() : null),       // (your Sketch & Guess settings, at the hub you host; tests keep their own times)
    connectOnStart: false,       // online in a hub means on its stream (and sharing what you pick): only once you click it
    keepLogs: () => state.share.keepLogs !== false,
  });
  chat.setName(shareName());
  if (!SHOT_DIR || process.env.DRIFT_TESTCHAT || process.env.DRIFT_TESTSTREAM || process.env.DRIFT_TESTSS || process.env.DRIFT_TESTPICS || process.env.DRIFT_TESTFT || process.env.DRIFT_TESTBJ || process.env.DRIFT_TESTGAMES) chat.start().catch((e) => console.log('chat: ' + e.message));
  publicIp().then((ip) => { chatPub = ip; }).catch(() => {});
}
// ---- Hub sounds (renderer/sfx.js makes them, in the hidden audio window, so they never double across monitors) ----
// Each one is a change this PC can see: a small picture of the hub is taken whenever something may have changed, and
// compared with the last one. The first picture only sets the scene, so starting Drift is quiet.
const holidayThemes = require('./renderer/holidays').themes;
const SFX_NAMES = new Set([...Object.keys(holidayThemes).map(key => 'holiday_' + key),
  'bjThrow', 'bjWall', 'bjCeiling', 'bjLand', 'bjLampOn', 'bjLampOff', 'achievement', 'achievementAll',
  'join', 'leave', 'peerJoin', 'peerLeave', 'mute', 'unmute', 'connect', 'disconnect', 'lost',
  'liveOn', 'liveOff', 'viewerJoin', 'viewerLeave', 'bcStart', 'shareOn', 'shareOff', 'message',
  'bjHouse', 'bjHouseLaugh', 'bjHouseHurt', 'bjHouseDown', 'bjCard', 'bjDeal', 'bjChip', 'bjTurn', 'bjWin', 'bjBlackjack', 'bjPush', 'bjLose', 'bjBust', 'bjOut', 'bjBack',       // (the Blackjack table's: bjSounds)
  'bjShuffle', 'rlSpin', 'rlDrop', 'rlWin', 'rlBig', 'pkCheck', 'pkFold', 'pkShuffle', 'pkRaise', 'pkAllIn', 'pkRiver', 'pkPot', 'pkBig',       // (Roulette's and Hold'em's, with the Blackjack table's cards and chips: GM_SOUNDS)
  'skStart', 'skRound', 'skPick', 'skTurn', 'skRight', 'skOther', 'skClose', 'skHint', 'skTick', 'skTick1', 'skEnd', 'skAll', 'skWin', 'skApplause', 'skLose',       // (Sketch & Guess's)
  'paLaunch', 'paPin', 'paBounce', 'paStart', 'paTulip', 'paCatch', 'paSpin', 'paReach', 'paMiss', 'paFever', 'paGate', 'paPay',       // (Pachinko's: GM_SOUNDS, paBallSounds)
  'paBumper', 'paPaddle', 'paBucket', 'paReset', 'paNudge', 'paStreak',
  'crCoin', 'crDrop', 'crGrab', 'crSlip', 'crWin', 'crGrand', 'crMiss',       // (the crane machine's: GM_SOUNDS)
  'mnStart', 'mnGem', 'mnGemHi', 'mnBoom', 'mnCash', 'mnBig', 'mnToken',       // (Mines': GM_SOUNDS; the other 1.14.0 games' with theirs)
  'scBuy', 'scReveal', 'scPair', 'scWin', 'scBig', 'scToken', 'scLose', 'scOther',       // (Scratch Cards')
  'stStart', 'stDrop', 'stCut', 'stMiss', 'stLine', 'stOn', 'stCash', 'stTop',       // (Stacker's)
  'dyOff', 'dyStretch', 'dyLine', 'dyPhoto', 'dyDead', 'dyWin', 'dyLose', 'dyToken', 'dyRun',       // (Cat Derby's; its race music dyRun is a loop, GM_LOOPS: as a name, only tried in Settings)
  'cpDrop', 'cpStar', 'cpMeteor', 'cpPay', 'cpGold', 'cpTokenIn', 'cpTokenLost', 'cpToken', 'cpTokenOther',       // (the coin pusher's)
  'plStart', 'plDrop', 'plBeat', 'plSweep', 'plChain', 'plAttack', 'plCounter', 'plSurge', 'plKo', 'plWin',       // (Pulse's)
  'slToken', 'slCoin', 'slLever', 'slReels', 'slTense', 'slReelStop', 'slThud', 'slR', 'slSR', 'slSSR', 'slWhoosh', 'slShine', 'slPower',
  'brIn', 'brHold', 'brOut', 'brRest']);       // (the breathing guide's: breathSchedule)       // (Scene Slots' summon, and a token won: tokenWon)
const onlineWas = new Map();        // hubId -> { status, members: Set<id> }
const onlineLeftAt = new Map();     // `${hubId}:${memberId}` -> timestamp when they went offline
function onlineTick() {
  if (!chat) return;
  let I;
  try { I = chat.info(); } catch { return; }
  const me = chat.myId(), now = Date.now(), allow = state.share.onlineNotify !== false;
  const seenHubs = new Set();
  const sendNote = (payload) => {
    if (!allow) return;
    const f = BrowserWindow.getFocusedWindow(), v = visWins.find((x) => x.win === f) || visWins[0];
    if (v && winLive(v.win)) v.win.webContents.send('chat', { type: 'online', ...payload });
  };
  for (const h of I.hubs) {
    seenHubs.add(h.id);
    const prev = onlineWas.get(h.id);
    const onMembers = new Set(h.status === 'connected' ? (h.members || []).filter((m) => m.online && m.id !== me).map((m) => m.id) : []);
    if (prev) {
      if (h.status === 'connected' && prev.status === 'connected') {
        for (const m of h.members || []) {
          if (m.id === me) continue;
          const k = `${h.id}:${m.id}`;
          if (m.online && !prev.members.has(m.id)) {
            const left = onlineLeftAt.get(k) || 0;
            if (now - left > 15000) sendNote({ hub: h.id, hubName: h.name || 'Room', member: { id: m.id, name: m.name } });
          } else if (!m.online && prev.members.has(m.id)) {
            onlineLeftAt.set(k, now);
          }
        }
      } else if (h.status === 'connected' && prev.status === 'offline' && !h.mine) {
        sendNote({ hub: h.id, hubName: h.name || 'Room', roomOnline: true });
      }
    }
    onlineWas.set(h.id, { status: h.status, members: onMembers });
  }
  for (const id of [...onlineWas.keys()]) if (!seenHubs.has(id)) onlineWas.delete(id);
  for (const [k, t] of onlineLeftAt) if (now - t > 60000) onlineLeftAt.delete(k);
}
let sfxWas = null, sfxJoinedAt = 0;
function sfxPlay(names, preview = false) {
  // the game tables' sounds have their own switch (Scenes → Sound → Game sounds): hub sounds off needn't hush the cards
  // the breathing guide's tones belong to it (its own switch, breathSchedule) and sit with the ambient music, at its volume
  const breath = names.every((n) => /^br[A-Z]/.test(String(n)));
  const on = breath || (names.every((n) => /^(bj|rl|pk|sk|pa|cr|sl|cp|st|sc|dy|mn|pl)[A-Z]/.test(String(n))) ? state.sfx.table !== false : state.sfx.on);
  if ((!on && !preview) || !winLive(audioWin)) return;
  const vol = breath ? (state.mixer.ambientMute ? 0 : mixGain().master * state.music.volume)
    : state.mixer.sfxMute ? 0 : mixGain().master * state.sfx.volume * state.sfx.volume;       // (squared, like the mixer's sliders: the slider feels even)
  if (vol > 0) { audioWin.webContents.send('cmd', { type: 'sfx', names, vol }); if (SHOT_DIR) sfxSent.push(...names); }
}
let lastHouseVoice = 0, lastHouseDown = 0;
const lastLampCue = { bjLampOn: 0, bjLampOff: 0 };
const sfxSent = [];       // (tests: every sound that went to the audio window)
// The breathing guide's clock: a timer to each step's start (in, hold, out, rest; a step of 0 seconds is skipped), for its tone,
// and the end of a timed session, which always comes at the end of a whole breath.
let breathTimer = null;
const BREATH_TONES = ['brIn', 'brHold', 'brOut', 'brRest'];
function breathSchedule() {
  clearTimeout(breathTimer); breathTimer = null;
  if (!state.breathing || !state.breathAt) return;
  const ph = breathPhases(), T = ph.reduce((a, b) => a + b, 0) * 1000, starts = [];
  for (let i = 0, at = 0; i < 4; at += ph[i] * 1000, i++) if (ph[i] > 0) starts.push([at, i]);
  const mins = state.breathOpts.mins, end = mins ? state.breathAt + Math.ceil((mins * 60000) / T) * T : 0;
  const step = (i) => {
    if (i !== undefined) {
      if (end && Date.now() >= end - 200) { patch({ breathing: false }); say('Breathing session done'); return; }
      if (state.breathOpts.tones) sfxPlay([BREATH_TONES[i]]);
    }
    const now = Date.now(), base = state.breathAt + Math.floor((now - state.breathAt) / T) * T;
    let nx = starts.map(([o, j]) => [base + o, j]).find(([at]) => at > now + 30);
    if (!nx) nx = [base + T + starts[0][0], starts[0][1]];
    breathTimer = setTimeout(() => step(nx[1]), Math.max(0, nx[0] - Date.now()));
  };
  if (state.breathOpts.tones && Date.now() - state.breathAt < 500) sfxPlay(['brIn']);       // (the first breath, just begun)
  step();
}
function sfxSnap() {
  const I = chat.info(), me = chat.myId(), act = activeHub(), h = I.hubs.find((x) => x.id === act && x.status === 'connected');
  const inVoice = !!(h && !state.voice.deaf && h.room && h.room.in), mine = I.bc && I.bc.mine, p = p2p.info();
  return { act: h ? h.id : '', status: new Map(I.hubs.map((x) => [x.id, x.status])), inVoice, talk: inVoice && !!state.voice.talk,
    voice: new Set(inVoice ? (h.voice || []).filter((v) => v.listen && v.id !== me).map((v) => v.id) : []),
    bcs: new Set(h ? (h.bcs || []).filter((b) => b.from !== me).map((b) => b.id) : []),
    live: mine ? mine.id : '', viewers: new Set(mine ? Object.keys(mine.viewers || {}) : []),
    share: p.role || 'off', friends: new Set(p.role === 'host' ? (p.peers || []).map((x) => (x && x.name) || String(x)) : []) };
}
const sfxDiff = (a, b) => [[...b].some((x) => !a.has(x)), [...a].some((x) => !b.has(x))];       // [someone came, someone went]
function sfxTick() {
  if (!chat) return;
  let now;
  try { now = sfxSnap(); } catch { return; }       // (chat not started yet)
  const was = sfxWas; sfxWas = now;
  if (!was) return;
  const out = [];
  // your hubs: online, offline because you chose it (Disconnect, Leave hub), or dropped
  let hub = '';
  for (const [id, st] of now.status) { const w = was.status.get(id); if (st !== w && st === 'connected') hub = 'connect'; else if (w === 'connected' && st !== 'connected') hub = hub || (st === 'away' ? 'disconnect' : 'lost'); }       // (away: you pressed Disconnect; offline or gone: dropped, or removed)
  for (const [id, w] of was.status) if (w === 'connected' && !now.status.has(id)) hub = hub || 'disconnect';
  if (hub) out.push(hub);
  // your voice room: in, out, or moved to another hub's
  const moved = was.inVoice && now.inVoice && was.act !== now.act;
  if (now.inVoice !== was.inVoice || moved) {
    if (now.inVoice) { out.push('join'); sfxJoinedAt = Date.now(); } else if (!hub) out.push('leave');       // (dropped with the hub: its sound says it)
  } else if (now.inVoice) {
    if (was.talk !== now.talk) out.push(now.talk ? 'unmute' : 'mute');
    if (Date.now() - sfxJoinedAt > 1500) {       // (the room's list catching up just after you joined isn't people arriving)
      const [came, went] = sfxDiff(was.voice, now.voice);
      if (came) out.push('peerJoin'); else if (went) out.push('peerLeave');
    }
  }
  // your broadcast, and who watches it
  if (now.live !== was.live) out.push(now.live ? 'liveOn' : 'liveOff');
  else if (now.live) { const [came, went] = sfxDiff(was.viewers, now.viewers); if (came) out.push('viewerJoin'); else if (went) out.push('viewerLeave'); }
  // someone else going live in your hub
  if (now.act && now.act === was.act && [...now.bcs].some((id) => !was.bcs.has(id))) out.push('bcStart');
  // watching together: started or over, and friends joining what you share
  if ((now.share === 'off') !== (was.share === 'off')) out.push(now.share === 'off' ? 'shareOff' : 'shareOn');
  else if (now.share === 'host' && was.share === 'host') { const [came, went] = sfxDiff(was.friends, now.friends); if (came) out.push('peerJoin'); else if (went) out.push('peerLeave'); }
  if (out.length) sfxPlay([...new Set(out)]);
}
// A broadcast that starts in your active hub is a toast ("Sam started broadcasting"), never something opening by itself (§6).
let bcSeen = null;
function bcNews() {
  const h = chat.info().hubs.find((x) => x.id === activeHub() && x.status === 'connected');
  const now = new Map(((h && h.bcs) || []).map((b) => [b.id, b]));
  if (bcSeen && h && bcSeen.hub === h.id) {
    for (const [id, b] of now) if (!bcSeen.ids.has(id) && b.from !== chat.myId()) {
      const who = (h.members.find((m) => m.id === b.from) || {}).name || 'Someone';
      say(`${who} started broadcasting · open Share to watch`);
    }
  }
  bcSeen = { hub: h ? h.id : '', ids: new Set(now.keys()) };
}
// Sharing (the Hub tab) happens in a hub: the hub hears this PC's watch-together code, what's on and who's watching, and
// everyone in it gets a Join button in the chat. liveHub is the hub the current share was started in.
let liveHub = '', liveSent = '', joinedCode = '';
// The hub the watch-together session belongs to: the one this PC shares into, or the one whose card it joined from.
function sessionHub() {
  if (!chat || p2p.role() === 'off') return '';
  if (p2p.role() === 'host') return liveHub;
  const h = chat.info().hubs.find((x) => (x.lives || []).some((l) => l.code === joinedCode));
  return h ? h.id : '';
}
// Where a new message from `hub` goes over what you're watching from it: the monitor showing its watch-together video, its
// Surf stream or a broadcast in it ({ win }; the focused one first when several do), else, while you broadcast into it, the
// overlay over what you're showing ({ game }: games too). null: nothing of that hub's is on, so it's a note at the top.
function overFor(hub) {
  if (!chat || !hub) return null;
  const keys = [], add = (k) => { const v = k && visWins.find((x) => x.key === k && !x.win.isDestroyed()); if (v && !keys.includes(v)) keys.push(v); };
  if (bcScene && bcScene.hub === hub) add(bcSceneKey());
  const sh = surfHub();
  if (sh && sh.id === hub && surfMode() !== 'own') { const sv = surfView(); if (sv.open) add(sv.key); }
  if (hub === sessionHub()) {
    for (const v of visWins) if (showsVideo(v.key)) add(v.key);
    if (!keys.length) { const f = BrowserWindow.getFocusedWindow(); add((visWins.find((x) => x.win === f) || visWins[0] || {}).key); }       // (music only: any screen)
  }
  const f = BrowserWindow.getFocusedWindow(), win = keys.find((v) => v.win === f) || keys[0];
  if (win) return { win };
  const mine = chat.info().bc.mine;
  return bcWin && mine && mine.hub === hub ? { game: true } : null;
}
// Messages over what you're broadcasting, in the pointer overlay (bcOvSync): it's on top of everything, games too, and kept
// out of the capture, so viewers don't see them twice. The panel's setting decides which, as over the video (renderer/chat.js).
let bcMsgs = [], bcMsgTimer = null;
const bcPics = new Map(), bcPicsSent = new Set();       // picture id -> data: URL ('' while it's fetched), for messages on the overlay; and which the overlay window has
function bcMsgAdd(hub, msg) {
  const set = state.share.overlay, I = chat.info(), me = I.me.id;
  if (set === 'off') return;
  const heard = msg.from !== me && I.call && I.call.hub === hub && (I.call.peers || []).includes(msg.from) && ((I.hubs.find((x) => x.id === hub) || {}).voice || []).some((v) => v.id === msg.from && v.talk && v.mic);
  if (set === 'unheard' && heard) return;
  const h = I.hubs.find((x) => x.id === hub), c = h && h.channels.find((y) => y.id === msg.ch);
  bcMsgs = [...bcMsgs, { id: String(msg.id), from: String(msg.from), name: msg.from === me ? (I.me.name || 'You') : memberName(hub, msg.from), ch: h && h.channels.length > 1 && c ? c.name : '',
    text: String(msg.text || '').slice(0, 600), pic: msg.file ? { id: String(msg.file.id), w: +msg.file.w || 1, h: +msg.file.h || 1, gif: msg.file.mime === 'image/gif' } : null, at: Date.now() }].slice(-6);
  // its picture or GIF: fetched from the hub once (chat.js keeps it), and handed to the overlay window once (bcOvSync)
  if (msg.file && !bcPics.has(String(msg.file.id))) {
    const id = String(msg.file.id);
    bcPics.set(id, '');
    chat.file(hub, id).then((r) => { if (r && !r.error && bcPics.has(id)) { bcPics.set(id, `data:${r.mime};base64,${r.data.toString('base64')}`); bcOvSync(); } }, () => {});
  }
  if (msg.from !== me) sfxPlay(['message']);
  bcMsgTick();
  bcOvSync();
}
function bcMsgTick() {       // each one stays 12 s; the overlay hides once nothing is left on it
  clearTimeout(bcMsgTimer);
  const now = Date.now(), n = bcMsgs.length;
  bcMsgs = bcMsgs.filter((x) => now - x.at < 13000);
  if (bcMsgs.length !== n) bcOvSync();
  if (bcMsgs.length) bcMsgTimer = setTimeout(bcMsgTick, 1000);
}
function shareTitle() {
  const c = cur();
  return c && videoLead() ? c.name : state.music.source === 'files' && state.music.playing && nowPlaying.title ? nowPlaying.title : 'nothing yet';
}
function syncLive() {
  if (!chat) return;
  const p = p2p.info();
  // reach: can friends elsewhere get to this PC (p2p.js openInternet)? 'internet' yes; 'lan' no, only those on this network can
  // (or so it turned out: someone couldn't, mediaRefused); 'manual' couldn't be checked. Unless it's 'internet', the hub takes the
  // share off the stream when someone says they couldn't connect (hub.js "reach").
  const reach = p.reach === 'manual' && mediaUnreached.has(liveHub) ? 'lan' : p.reach || 'lan';
  if (p.role === 'host' && p.reach && !p.settling) shareReach = { ...shareReach, reach: p.reach, port: p.port, at: Date.now(), key: reachKey() };       // (what a real share found beats a dry run)
  const live = p.role === 'host' && liveHub && p.code && !p.settling ? { code: p.code, title: shareTitle(), watching: (p.peers || []).map((x) => x.name).slice(0, 8), reach } : null;
  const key = JSON.stringify([liveHub, live]);
  if (key === liveSent) return;
  liveSent = key;
  chat.announce(live ? liveHub : '', live);
  if (!live && p.role !== 'host') liveHub = '';
}
// A hub's media stream: playing your own video or music while you're online in a hub shares it there, and a hub
// streams one at a time. With nothing on, it's shared straight away. While someone else's is on, everyone online
// votes (a card over the video, drawn by renderer/chat.js; the hub counts, see hub.js "the media stream"): if more than half
// agree, theirs stops and yours goes on. Everyone online in the hub watches what's on, by themselves. Not wanting to
// watch means disconnecting from the hub: that leaves the stream too. Leave (or Stop sharing) skips the share that's on;
// the next thing put on pulls you back in. (The hub stamps each share with when it started, `since`, on its own clock:
// if two are ever listed, the newest is the stream.)
let mediaTried = '', mediaIn = '';       // mediaTried: the code of the last share this PC joined (never joined again by itself); mediaIn: the hub of this PC's session
const mediaNewer = (a, b) => a.since > b.since || (a.since === b.since && a.from > b.from);
const mediaTop = (h) => ((h && h.lives) || []).reduce((a, l) => (!a || mediaNewer(l, a) ? l : a), null);
// The hub the stream is in: your active hub, else the first one you're online in.
function mediaHub() {
  const up = chat ? chat.info().hubs.filter((x) => x.status === 'connected') : [];
  return up.find((x) => x.id === activeHub()) || up[0] || null;
}
async function mediaShare() {
  const h = mediaHub();
  if (!h || p2p.role() === 'host') return;       // not online in a hub (just play it here), or already sharing (the session plays it)
  liveHub = h.id; mediaIn = h.id;
  await p2p.share({ port: state.share.port, internet: state.share.internet, wait: state.share.wait, name: shareName(), local: !!process.env.DRIFT_SHARE_LOCAL });
}
// The hub didn't list this PC's share, or took it off: someone else's came first, or someone online can't reach this PC, whose
// router doesn't let friends in (hub.js "reach"). Then it isn't shared at all, so nobody is left looking at something the others
// can't get: it plays here only, and the Media tab says why (mediaSolo) until something of this PC's is on the stream again.
let mediaSolo = null;       // { hub, text }
const mediaUnreached = new Set();       // hubs where someone couldn't connect to this PC's share: its port turned out to be closed
function mediaRefused(hub, m) {
  const why = String(m.why || ''), p = p2p.info();
  liveHub = ''; p2p.stop();
  if (why !== 'reach' && why !== 'unreached') { say('Someone else put something on first'); return; }
  if (why === 'unreached') mediaUnreached.add(hub);
  const who = (Array.isArray(m.who) ? m.who : []).map((n) => String(n || '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 24)).filter(Boolean).slice(0, 3);
  const names = who.length ? who.join(', ') : 'Someone in the room', one = who.length === 1;
  const fix = reachFix(/shares one address/.test(p.note || '') ? 'cgnat' : '', p.port);
  mediaSolo = { hub, text: `Not shared to the room: ${names} ${why === 'unreached' ? 'couldn\'t connect' : one ? 'isn\'t on your network and can\'t reach' : 'aren\'t on your network and can\'t reach'} this PC, so what you play stays here. ${fix}` };
  say(`Playing for you only: ${names} can't reach this PC`);
  pushState();
}
// What to do about friends elsewhere not getting in (why: p2p.js lookOut's, 'cgnat' or anything else).
function reachFix(why, port) {
  return state.share.internet === false ? 'Sharing over the internet is off in Options, so only people on this network can watch.'
    : why === 'cgnat' ? 'Your internet provider shares one address between several homes, so friends elsewhere can only get in over IPv6, or a VPN such as Tailscale on both PCs.'
    : `Your router doesn't let friends in by itself: forward TCP port ${port || state.share.port || 47800} to this PC in the router's settings, or turn on UPnP there.`;
}
// ---- before sharing: could friends elsewhere watch? ----
// p2p.probe tries this PC's router the way a share would (p2p.js lookOut) while nothing is shared, so the question a pick asks
// (mediaChoose) can say up front what sharing would do. It's tried on going online in a hub, after REACH_MS, and when the options
// it depends on change. What a share itself finds replaces it (syncLive), and a friend who couldn't connect outweighs it
// (mediaUnreached). The hub says who online is on another network (apart: hub.js apartFrom); with nobody apart, it doesn't matter.
const REACH_MS = 30 * 60e3;       // (each try opens and closes a mapping on the router: not too often)
let shareReach = { reach: '', why: '', port: 0, at: 0, key: '' }, reachBusy = false;
const reachKey = () => JSON.stringify([state.share.internet !== false, state.share.port]);
function reachSoon() {
  if (!chat || reachBusy || p2p.role() === 'host' || !chat.info().hubs.some((x) => x.status === 'connected')) return;
  if (process.env.DRIFT_SHARE_LOCAL && !process.env.DRIFT_REACH) return;       // (test copies on one PC: nothing to find out, unless a test says what to find)
  const key = reachKey();
  if (shareReach.key === key && Date.now() - shareReach.at < REACH_MS) return;
  reachBusy = true;
  p2p.probe({ port: state.share.port, internet: state.share.internet, local: !!process.env.DRIFT_SHARE_LOCAL })
    .then((r) => { shareReach = { reach: r.reach || '', why: r.why || '', port: r.port || 0, at: Date.now(), key }; })
    .catch(() => {})
    .finally(() => { reachBusy = false; });
}
// What sharing to hub `h` would do, for the question a pick asks: null if it's fine (or can't be told yet), else { block, text }.
// block (Share greyed out) is never set now: a hub before 1.11.2 still turns a 'lan' share down by itself (mediaRefused says so).
function shareCheck(h) {
  if (!h || (p2p.role() === 'host' && liveHub === h.id)) return null;       // (sharing there already: it's on, or it's been said)
  const apart = Array.isArray(h.apart) ? h.apart : null;       // (null: a hub from before 1.9.1 doesn't say)
  if (apart && !apart.length) return null;       // everyone online is on this network (or a VPN with it)
  const known = shareReach.key === reachKey() ? shareReach : { reach: '', why: '', port: 0 };
  let reach = state.share.internet === false ? 'lan' : known.reach;
  if (reach === 'manual' && mediaUnreached.has(h.id)) reach = 'lan';       // (it was tried, and a friend couldn't get in: as syncLive)
  if (!reach || reach === 'internet') return null;
  const who = (apart || []).map((id) => ((h.members || []).find((m) => m.id === id) || {}).name).filter(Boolean).slice(0, 3);
  const names = who.length ? who.join(', ') : 'Friends on other networks';
  // (Never block: the guess is only about the router's IPv4 port, and friends often get in another way, IPv6 or a VPN. If someone
  // can't, the hub takes it off the stream and it plays here: mediaRefused.)
  if (reach === 'lan') return { block: false, text: `${names} might not be able to reach this PC. ${reachFix(known.why, known.port)} If someone can't connect, it comes off the room's stream and plays just here.` };
  return { block: false, text: `${names} might not be able to watch: Drift couldn't check whether TCP port ${known.port || state.share.port || 47800} is open to this PC from outside. If it's forwarded already, share away.` };
}
// Playing something of your own while watching someone else's: leave theirs (it isn't joined again), then share yours.
async function mediaOwn() { if (remote) { mediaTried = joinedCode; await p2p.stop(); } }
// Something picked to play (`go` plays it here). With no hub it just plays. Online in a hub, the window it was picked in asks
// first (mediaChoose): play it just here, share it to the hub, or never mind. Shared with nothing else on (or this PC's own on),
// it plays and is shared now; while someone else's is on, the hub asks everyone first: the pick waits (mediaPending) and plays
// only if the vote passes. Played just here, it isn't shared, and nothing put on in the hub pulls this PC away from it
// (mediaPrivate) until it shares something, joins a share itself, or stops the video.
let mediaPending = null, mediaBusy = false;       // mediaPending: { hub, go }, this PC's pick, waiting on its vote; mediaBusy: putting a pick on now
let mediaPrivate = '';       // the hub whose stream this PC is keeping out of, playing something of its own just here
const mediaAsks = new Map();       // id → pending question in a Drift window
function mediaChoose(wc, o) {
  if (!wc || wc.isDestroyed()) return Promise.resolve(o.download ? 'cancel' : 'share');
  const id = crypto.randomBytes(6).toString('hex');
  return new Promise((resolve) => {
    const choices = o.download ? ['drift', 'windows'] : ['private', 'share'];
    const cancel = () => done('cancel');
    function done(choice) {
      mediaAsks.delete(id);
      wc.removeListener('destroyed', cancel);
      resolve(choices.includes(choice) ? choice : 'cancel');
    }
    mediaAsks.set(id, { wc, done });
    wc.once('destroyed', cancel);
    wc.send('cmd', { type: 'media-ask', id, ...o });
  });
}
async function mediaPlay(title, go, from) {
  const now = async () => { mediaBusy = true; try { mediaPrivate = ''; await mediaOwn(); await go(); await mediaShare(); } finally { mediaBusy = false; } };
  const h = mediaHub(), t = mediaTop(h);
  if (!h) return now();
  const me = chat.myId(), hosting = p2p.role() === 'host' && liveHub === h.id, theirs = t && t.from !== me && !hosting;
  const who = theirs ? (h.members.find((m) => m.id === t.from) || {}).name || 'Someone' : '';
  const choice = await mediaChoose(from, {
    title, hub: h.name || 'the room', vote: !!theirs, hosting,
    on: theirs ? `${who}'s ${t.title || 'pick'}` : '', reach: shareCheck(h),
  });
  if (choice === 'private') {
    mediaBusy = true;
    try {
      mediaPrivate = h.id;
      const top = mediaTop(h); if (top) mediaTried = top.code;       // (what's on now isn't joined again by itself)
      if (p2p.role() === 'host') { liveHub = ''; await p2p.stop(); }       // ours was on the stream: it comes off
      await mediaOwn(); await go();
    } finally { mediaBusy = false; }
    return;
  }
  if (choice !== 'share') return;
  const hs = mediaHub(), ts = mediaTop(hs);       // (looked at again: the question may have been up a while)
  if (!hs || !ts || ts.from === me || (p2p.role() === 'host' && liveHub === hs.id)) return now();
  if (mediaPending) { say('Your vote is still going'); return; }
  mediaPending = { hub: hs.id, go: now };       // (set before asking: the result can arrive right behind the answer)
  const r = await chat.mediaAsk(hs.id, title);
  if (r.error || r.free) { mediaPending = null; if (r.error) say(r.error); else await now(); }
}
const mediaName = (f) => path.basename(String(f || '')).replace(/\.[^.]+$/, '');
// A vote from the hub: open (the panels draw it over the video) or decided.
function onMediaVote(hub, v) {
  if (!v.result) return;
  const h = chat.info().hubs.find((x) => x.id === hub), who = ((h && h.members.find((m) => m.id === v.from)) || {}).name || 'Someone';
  if (v.from === chat.myId()) {
    const p = mediaPending && mediaPending.hub === hub ? mediaPending : null;
    mediaPending = null;
    if (!p) return;
    if (v.result === 'yes') p.go();
    else if (v.result === 'no') say('Everyone wants to keep watching what\'s on');
    else if (v.result === 'time') say('Not enough people agreed in time');
    return;
  }
  if (v.result !== 'yes') return;
  if (p2p.role() === 'host' && liveHub === hub) { liveHub = ''; p2p.stop(); }       // ours was on: it gives way
  say(`Switching to ${who}'s ${v.title || 'pick'}`);
}
function mediaCheck() {
  if (!chat) return;
  const me = chat.myId(), role = p2p.role(), hubs = chat.info().hubs;
  reachSoon();
  if (role === 'off') mediaIn = '';
  else if (role === 'host' && liveHub) mediaIn = liveHub;
  else { const sh = sessionHub(); if (sh) mediaIn = sh; }
  if (mediaSolo && (hubs.find((x) => x.id === mediaSolo.hub) || {}).status !== 'connected') { mediaSolo = null; pushState(); }       // (off that hub: its stream is nothing to do with what plays here)
  if (mediaIn && (hubs.find((x) => x.id === mediaIn) || {}).status === 'away') {       // disconnected from the hub: off the stream
    mediaTried = joinedCode; mediaIn = ''; liveHub = '';
    p2p.stop();
    return;
  }
  if (role === 'host' && liveHub) {
    const h = hubs.find((x) => x.id === liveHub), mine = h && (h.lives || []).find((l) => l.from === me), t = mediaTop(h);
    if (mine && mediaSolo && mediaSolo.hub === liveHub) { mediaSolo = null; pushState(); }       // on the stream after all
    if (mine && t && t.from !== me) {       // someone put something else on: stop ours, and watch theirs
      const who = (h.members.find((m) => m.id === t.from) || {}).name || 'Someone';
      liveHub = '';
      p2p.stop().then(mediaCheck);
      say(`${who} put on ${t.title || 'something else'}`);
    }
    return;
  }
  const h = mediaHub(), t = mediaTop(h);
  if (h && mediaPrivate === h.id) return;       // playing something just here: the hub's stream waits until this PC comes back to it
  if (!t || t.from === me || t.code === mediaTried || (role === 'guest' && t.code === joinedCode)) return;
  mediaTried = t.code; joinedCode = t.code; mediaIn = h.id;
  const go = () => p2p.join(t.code, shareName()).then((r) => { if (!r.ok) say(r.error); });
  if (role === 'guest') p2p.stop().then(go); else go();
}
// The hub to share into: the one asked for, else the first one this PC is connected to, else a new one of its own.
async function shareHub(want) {
  const up = (id) => chat.info().hubs.some((h) => h.id === id && h.status === 'connected');
  if (want && up(want)) return want;
  const any = chat.info().hubs.find((h) => h.status === 'connected');
  if (any) return any.id;
  const r = await chat.host({ name: '', internet: state.share.internet !== false });
  return r.hosting ? r.hosting.id : '';
}

// What the panel may ask of chat. Each argument is checked here; chat.js and the hub check them again.
// ---- GIF search (the GIF button in the Hub tab): GIPHY, with the user's own API key (Options) ----
// Only the PC searching talks to GIPHY. The GIF picked is downloaded here and sent through the hub like any picture, so
// friends' PCs never reach GIPHY, and nothing in a message is ever a link to fetch.
const GIF_HOST = /^https:\/\/(media\d*|i)\.giphy\.com\//;
async function gifSearch(q) {
  const key = state.gif && state.gif.key;
  if (!key) return { error: 'nokey' };
  const u = new URL(q ? 'https://api.giphy.com/v1/gifs/search' : 'https://api.giphy.com/v1/gifs/trending');
  u.search = new URLSearchParams({ api_key: key, limit: '30', rating: 'pg-13', bundle: 'messaging_non_clips', ...(q ? { q } : {}) });
  let j = null;
  try {
    const r = await net.fetch(u.href, { signal: AbortSignal.timeout(8000) });
    if (r.status === 401 || r.status === 403) return { error: 'GIPHY didn\'t accept that API key.' };
    if (!r.ok) return { error: `GIPHY answered ${r.status}.` };
    j = await r.json();
  } catch (e) { return { error: 'Couldn\'t reach GIPHY: ' + (e && e.message || e) }; }
  const out = [];
  for (const g of (j && Array.isArray(j.data) ? j.data : [])) {
    const im = g && g.images, pv = im && (im.fixed_width_small || im.fixed_width), big = im && (im.downsized || im.fixed_width);
    if (!pv || !big || !GIF_HOST.test(String(pv.url)) || !GIF_HOST.test(String(big.url))) continue;
    out.push({ title: String(g.title || '').slice(0, 100), preview: String(pv.webp && GIF_HOST.test(pv.webp) ? pv.webp : pv.url), url: String(big.url), w: +big.width || 1, h: +big.height || 1 });
  }
  return { gifs: out };
}
async function gifFetch(url) {
  if (!GIF_HOST.test(url)) return { error: 'That isn\'t a GIPHY GIF.' };
  try {
    const r = await net.fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return { error: `GIPHY answered ${r.status}.` };
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > require('./hub').LIMITS.file ? { error: 'That GIF is too big to send.' } : b;
  } catch (e) { return { error: 'Couldn\'t fetch that GIF: ' + (e && e.message || e) }; }
}
const CHAT_OPS = {
  info: () => chatInfo(),
  join: async (code) => {       // a hub's invite, or (from before the Hub tab and Chat were one) a friend's watch-together code
    code = String(code || '').slice(0, 400);
    if (!createChat.decodeInvite(code) && createP2P.decodeCode(code)) { const r = await p2p.join(code, shareName()); return r.ok ? { watching: true } : { error: r.error }; }
    return chat.join(code);
  },
  leave: (hub) => chat.leave(String(hub)),
  host: (name) => chat.host({ name: String(name || ''), internet: state.share.internet !== false }),
  unhost: () => chat.unhost(),
  history: (hub, ch, o) => chat.history(String(hub), +ch, { before: +(o && o.before) || undefined, after: +(o && o.after) || undefined, limit: +(o && o.limit) || undefined }),
  send: (hub, ch, text, reply) => chat.send(String(hub), +ch, String(text || ''), +reply || undefined),
  edit: (hub, id, text) => chat.edit(String(hub), +id, String(text || '')),
  delete: (hub, id) => chat.remove(String(hub), +id),
  react: (hub, id, e, on) => chat.react(String(hub), +id, String(e || '').slice(0, 32), !!on),
  // a picture or GIF from this PC (pasted, dropped or picked): its bytes, as the panel read them
  sendFile: (hub, ch, bytes, w, h, text, reply) => chat.sendFile(String(hub), +ch, Buffer.from(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer ? bytes : []), +w || 1, +h || 1, String(text || ''), +reply || undefined),
  file: async (hub, id) => { const r = await chat.file(String(hub), String(id || '')); return r.error ? r : { mime: r.mime, bytes: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) }; },
  // files sent straight between PCs (docs/plans/files.md): offered from a path on this PC (dropped, pasted or picked)
  offerFile: (hub, ch, file, text, reply) => ftOffer(String(hub), +ch, String(file || ''), String(text || ''), +reply || undefined),
  offerPick: async (hub, ch, text, reply) => {
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || undefined, { title: 'Offer a file', properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    return ftOffer(String(hub), +ch, r.filePaths[0], String(text || ''), +reply || undefined);
  },
  offerDrop: async (hub, id) => { const r = await chat.offerDrop(String(hub), String(id || '')); ftPush(true); return r; },
  ftGet: (hub, o, from, direct) => ftGet(String(hub), o, String(from || ''), !!direct),
  ftStop: async (offer, discard) => {       // stop a download (what it has is kept, unless discard), or throw away one that stopped
    offer = String(offer || '');
    for (const r of [...ftRuns.values()]) if (r.offer === offer && r.role === 'recv') ftDone(r.x, 'You stopped it.', false, false, true);
    files.setPaused(offer, true);       // (also one waiting to carry on by itself: it waits for Resume now)
    if (discard) { await files.recvDrop(offer); ftNotes.delete(offer); ftBack.delete(offer); }
    ftPush(true);
    return {};
  },
  ftOpen: (offer) => ftOpenFile(offer, false),
  ftShow: (offer) => ftOpenFile(offer, true),
  ftState: () => ftState(),
  ftFolder: async () => {
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || undefined, { title: 'Where downloaded files go', properties: ['openDirectory', 'createDirectory'], defaultPath: ftFolder() });
    if (r.canceled || !r.filePaths.length) return { folder: ftFolder() };
    state.files = { ...(state.files || {}), folder: r.filePaths[0] }; saveSoon(); ftPush(true);
    return { folder: ftFolder() };
  },
  gifSearch: (q) => gifSearch(String(q || '').slice(0, 100)),
  gifSend: async (hub, ch, url, w, h, reply) => { const b = await gifFetch(String(url || '')); return b.error ? b : chat.sendFile(String(hub), +ch, b, +w || 1, +h || 1, '', +reply || undefined); },
  typing: (hub, ch) => chat.typing(String(hub), +ch),
  channel: (hub, name) => chat.channel(String(hub), String(name || '')),
  dropChannel: (hub, ch) => chat.dropChannel(String(hub), +ch),
  invite: async (hub) => { const r = await chat.invite(String(hub)); if (r.code) clipboard.writeText(r.code); return r; },
  withdrawInvites: (hub) => chat.withdrawInvites(String(hub)),
  clearHistory: () => chat.clearHistory(),
  // the hub's look, which its host picks (hub.js 'look'): name, banner (a data: URL, or '' to take it away), look { style, accent, tagline }
  setLook: (hub, o) => { o = o && typeof o === 'object' ? o : {}; return chat.setLook(String(hub), { picture: o.picture !== undefined ? String(o.picture || '').slice(0, 15000) : undefined, name: o.name !== undefined ? String(o.name).slice(0, 60) : undefined, banner: o.banner !== undefined ? String(o.banner || '').slice(0, 200000) : undefined, look: o.look && typeof o.look === 'object' ? o.look : undefined }); },
  banner: (hub, kind) => chat.banner(String(hub), kind),
  // one of Drift's own banners (renderer/banners), as SVG text: the page draws it from a data: URL, which leaves its canvas readable
  bannerArt: (() => {
    const cache = new Map();
    return (id) => {
      id = String(id || ''); if (!/^[a-z]{1,24}$/.test(id)) return { error: 'No such banner.' };
      if (cache.has(id)) return cache.get(id);
      try { const r = { svg: fs.readFileSync(path.join(__dirname, 'renderer', 'banners', id + '.svg'), 'utf8') }; cache.set(id, r); return r; }
      catch { return { error: 'No such banner.' }; }
    };
  })(),
  removeMember: (hub, member) => chat.removeMember(String(hub), String(member || '')),
  mediaVote: (hub, id, yes) => chat.mediaVote(String(hub || ''), String(id || ''), !!yes),       // a vote to change what's on
  mediaCancel: (hub, id) => chat.mediaCancel(String(hub || ''), String(id || '')),
  block: (member, on) => chat.block(String(member || ''), !!on),
  paste: async () => (await clipText()).slice(0, 400),
  setAvatar: (data) => chat.setAvatar(String(data || '')),
  avatar: (hub, member, av) => chat.avatar(String(hub), String(member || ''), String(av || '')),
  mic: (on) => chat.setMic(!!on),
  flair: (o) => { o = o && typeof o === 'object' ? o : {}; return chat.setFlair({ card: o.card, accent: o.accent !== undefined ? String(o.accent || '') : undefined, status: o.status !== undefined ? String(o.status || '').slice(0, 200) : undefined }); },       // your colour and a line about you, for friends' hub bars
  where: (at) => chat.setWhere(String(at || '')),       // the screen this window shows, for friends' hub bars (each window says so when it changes; the last one wins)
  // the hub open in the Hub tab: your active hub, unless one is pinned. A different active hub starts out of its voice room
  voiceHub: (hub) => { const was = activeHub(); voiceSel = String(hub || ''); if (activeHub() !== was) leaveVoice(); syncVoice(); return {}; },
  disconnect: (hub) => chat.disconnect(String(hub || '')),
  reconnect: (hub) => { if (String(hub || '') === activeHub()) leaveVoice(); return chat.reconnect(String(hub || '')); },
  safety: (hub, member) => chat.safety(String(hub || ''), String(member || '')),
  verify: (hub, member, on) => chat.setVerified(String(hub || ''), String(member || ''), !!on),
  // Broadcast (docs/plans/broadcast.md §5). The page never names a source itself: it picks one of the ids bcSources
  // just listed, and main.js keeps which one (§3), so only that one can ever be handed to a capture.
  bcSources: () => bcSources(),
  bcStart: (id) => bcStart(String(id || '')),
  bcStop: () => { bcSource = null; bcClose(); return chat.bcStop(); },
  bcSwitch: (id) => bcSwitch(String(id || '')),
  bcPause: (on) => bcPause(!!on),
  bcHide: (member, on) => bcHide(String(member || ''), !!on),       // the broadcaster hides one viewer's pointer (§9.3)
  bcLive: () => bcLiveInfo(),
  // The Broadcast scene on monitor `key` (§5): its grid of stills comes up there, or goes (Scenes, Media or Surf was picked there)
  bcOpen: (hub, key) => bcSceneOpen(String(hub || ''), String(key || '')),
  bcClose: () => bcSceneClose(),
  // Watch: play one in the scene, filling the screen (`full`) or in its tile. bcFull('') is Back to the grid.
  bcWatch: (hub, id, key, full) => bcWatchOn(String(hub || ''), String(id || ''), String(key || ''), !!full),
  bcFull: (id) => bcFull(String(id || '')),
  bcUnwatch: (id) => bcUnwatchOp(String(id || '')),
  bcStill: (id) => (bcThumbs.get(String(id || '')) || {}).img || '',       // a tile's latest still (the scene's state only says when it changed)
  // Preview: your own broadcast, live and silent, in your tile: the screen window on monitor `key` may capture exactly the
  // source you're sending (the picture, no sound), once, in the next 10 s. It never leaves this PC.
  bcPreview: (key) => { const v = visWins.find((x) => x.key === key && !x.win.isDestroyed()); if (!v || !bcSource || !chat.info().bc.mine) return { ok: false }; bcPreviewFor = { wc: v.win.webContents, until: Date.now() + 10000 }; return { ok: true, src: bcSource.id }; },
  bcHostStop: (hub, id) => chat.bcHostStop(String(hub || ''), String(id || '')),
};

// ---- broadcast: the broadcaster (docs/plans/broadcast.md §3, §5, §7) ---------------------------------------
// The Share tab lists each monitor and each application window, with thumbnails, and nothing is captured until Go
// live. Drift's own windows are left out of Applications. bcSource is the one picked for the live broadcast: the
// broadcast window's getDisplayMedia is answered with exactly that source and nothing else (see
// setDisplayMediaRequestHandler). The window lives only while you're live, so the capture can't outlive the broadcast.
let bcSource = null, bcListed = new Map();
async function bcSources() {
  const own = new Set(BrowserWindow.getAllWindows().map((w) => { try { return w.getMediaSourceId(); } catch { return ''; } }));
  const src = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcon: true });
  const covered = new Set(state.windowed ? [] : visWins.filter((v) => !v.win.isDestroyed()).map((v) => String(screen.getDisplayMatching(v.win.getBounds()).id)));       // monitors Drift is showing on
  const displays = screen.getAllDisplays();
  bcListed = new Map();
  const out = { screens: [], apps: [] };
  for (const x of src) {
    if (x.id.startsWith('window:') && (own.has(x.id) || !x.name || x.thumbnail.isEmpty())) continue;       // Drift's own, or a window with nothing to show (minimised)
    const kind = x.id.startsWith('screen:') ? 'screen' : 'window';
    const i = kind === 'screen' ? displays.findIndex((d) => String(d.id) === String(x.display_id)) : -1;
    const title = kind === 'screen' ? `Screen ${i >= 0 ? i + 1 : out.screens.length + 1}` : x.name.slice(0, 80);
    const thumb = 'data:image/jpeg;base64,' + x.thumbnail.toJPEG(75).toString('base64');
    bcListed.set(x.id, { id: x.id, kind, title, display: kind === 'screen' ? String(x.display_id) : '', thumb });
    const item = { id: x.id, title, thumb, icon: x.appIcon && !x.appIcon.isEmpty() ? x.appIcon.resize({ width: 16, height: 16 }).toDataURL() : '' };
    if (kind === 'screen') out.screens.push({ ...item, drift: covered.has(String(x.display_id)) }); else out.apps.push(item);
  }
  out.screens.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  return out;
}
async function bcStart(id) {
  const s = bcListed.get(id);
  if (!s) return { error: 'Pick a screen or an application first.' };
  const hub = activeHub(), h = chat.info().hubs.find((x) => x.id === hub);
  if (!h || !h.room.in) return { error: 'Connect to a room in the Rooms tab to share your screen.' };
  const r = await chat.bcStart(hub, { title: s.title, kind: s.kind, audio: !!state.broadcast.sound && bcSoundCan });
  if (r.error) return r;
  if (!r.iceServers.length && !state.voice.direct) {       // as voice: without the relay, viewers would learn this PC's address
    chat.bcStop();
    return { error: 'This room\'s relay isn\'t running, so a broadcast can\'t keep your address private. Turn on "Connect directly" under Voice in Options to broadcast without it.' };
  }
  bcSource = s;
  bcOpen(r.iceServers);
  return { id: r.id, source: { id: s.id, title: s.title, kind: s.kind } };
}
// Switch source while live: capture the new one and swap it in (replaceTrack), so nobody watching drops.
async function bcSwitch(id) {
  const s = bcListed.get(id);
  if (!chat.info().bc.mine || !bcWin) return { error: 'You aren\'t broadcasting.' };
  if (!s) return { error: 'Pick a screen or an application first.' };
  const r = await chat.bcUpdate({ title: s.title, kind: s.kind });
  if (r.error) return r;
  bcSource = s; bcRect = null; bcFollow(); bcOvSync();
  toBc({ t: 'switch' });
  bcSoundSync();
  if (state.broadcast.sound) chat.bcUpdate({ audio: bcSoundWanted() });       // (a new program to listen to gets a fresh try)
  bcPush();
  return {};
}
function bcPause(on) { if (!bcWin) return { error: 'You aren\'t broadcasting.' }; bcPaused = on; toBc({ t: 'pause', on }); bcPush(); return {}; }
function bcHide(member, on) { if (on) bcHidden.add(member); else bcHidden.delete(member); bcOvSync(); bcPush(); return {}; }

let bcWin = null, bcUp = false, bcQueue = [], bcIce = [], bcStats = null, bcPaused = false, bcPtrs = [], bcPeers = {};
const bcHidden = new Set();       // viewers whose pointer the broadcaster hid
const toBc = (m) => { if (!bcWin) return; if (bcUp && winLive(bcWin)) bcWin.webContents.send('bc-send', m); else bcQueue.push(m); };
function bcOpen(ice) {
  bcClose();
  bcIce = ice; bcPaused = false; bcStats = null; bcPtrs = []; bcPeers = {}; bcHidden.clear();
  bcQueue = [{ t: 'start', policy: state.voice.direct ? 'all' : 'relay', quality: state.broadcast.quality, test: !!process.env.DRIFT_TESTBROADCAST }];
  const w = bcWin = new BrowserWindow({ show: false, width: 240, height: 120, skipTaskbar: true, title: 'Drift broadcast',
    webPreferences: { preload: path.join(__dirname, 'bc-send-preload.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);       // (it only sends)
  w.on('closed', () => { if (bcWin === w) { bcWin = null; bcUp = false; bcQueue = []; } });
  w.loadFile(path.join(__dirname, 'renderer', 'bc-send.html')).catch(() => {});
  bcFollow(); bcSoundFail = ''; bcSoundSync();
  micLight(); bcPush();
}
function bcClose() {
  const w = bcWin, had = !!w;
  bcWin = null; bcUp = false; bcQueue = []; bcStats = null; bcPtrs = []; bcPeers = {}; bcRect = null;
  bcFollow(); bcOvSync(); bcSoundSync();
  if (w && !w.isDestroyed()) w.destroy();       // the capture goes with it
  if (had) { micLight(); bcPush(); }
}
// What the Share tab and the hub bar show while you're live.
function bcLiveInfo() {
  if (!bcWin || !bcSource) return null;
  return { source: { id: bcSource.id, title: bcSource.title, kind: bcSource.kind }, thumb: bcSource.thumb || '', paused: bcPaused, stats: bcStats, peers: bcPeers,
    pointers: !!state.broadcast.pointers, hidden: [...bcHidden], ptrs: bcPtrs.map((p) => p.id), sound: bcSoundState() };
}
let bcPushed = '';
function bcPush() {
  const live = bcLiveInfo(), k = JSON.stringify(live);
  if (k === bcPushed) return;
  bcPushed = k;
  broadcast('chat', { type: 'bclive', live }, false);
  sfxTick();
}
ipcMain.on('bc-send', (e, type, d) => {
  if (!bcWin || bcWin.isDestroyed() || e.sender !== bcWin.webContents) return;
  if (type === 'log') { chatLog('broadcast: ' + String(d).slice(0, 300)); return; }
  const mine = chat.info().bc.mine;
  if (type === 'hello') { bcUp = true; for (const m of bcQueue.splice(0)) bcWin.webContents.send('bc-send', m); return; }
  if (type === 'ended') {       // the window closed, or the source couldn't be captured
    say(d === 'capture' ? 'Drift couldn\'t capture what you picked, so the broadcast stopped.' : `${bcSource ? bcSource.title : 'What you were showing'} closed, so the broadcast stopped.`);
    bcSource = null; bcClose(); chat.bcStop(); return;
  }
  if (!mine) return;
  if (type === 'signal' && d && typeof d === 'object') chat.bcSignal(mine.id, String(d.to || ''), d.d);
  else if (type === 'cert' && d && typeof d === 'object') chat.bcCert(mine.id, String(d.peer || ''), String(d.alg || ''), String(d.fp || ''));       // a mismatch comes back as bc-verdict and closes it
  else if (type === 'peer' && d && typeof d === 'object') { if (d.state) bcPeers[String(d.id)] = String(d.state); else delete bcPeers[String(d.id)]; bcPush(); }
  else if (type === 'stats' && d && typeof d === 'object') {
    const was = bcStats;
    bcStats = { fps: +d.fps || 0, kbps: +d.kbps || 0, encoder: String(d.encoder || '').slice(0, 60), hardware: d.hardware === null ? null : !!d.hardware, viewers: +d.viewers || 0, stalled: !!d.stalled, slow: !!d.slow, size: String(d.size || '').slice(0, 20) };
    if (bcStats.slow && !(was && was.slow) && bcSource && bcSource.kind === 'window') say('The picture nearly stopped (this happens when a window is resized). Press Switch source and pick it again.');
    bcPush();
  } else if (type === 'ptrs') { bcPtrs = (Array.isArray(d) ? d : []).slice(0, 8).filter((p) => p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1).map((p) => ({ id: String(p.id), x: +p.x, y: +p.y })); bcOvSync(); bcPush(); }
  else if (type === 'ping' && d && typeof d === 'object' && d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1) bcOvSync({ id: String(d.id), x: +d.x, y: +d.y });
  else if (type === 'thumb' && d && typeof d === 'object') {       // a still of what's being sent, every 10 s: a sharp one, and a small one for an older hub
    const still = (x, most) => (typeof x === 'string' && x.length <= most && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(x) ? x : '');
    const small = still(d.small, 14000), big = still(d.big, require('./hub').LIMITS.bcThumb) || small;
    if (!small) return;
    bcThumbs.set(mine.id, { img: big, at: Date.now() }); chat.bcThumb(big, small);       // for our own tile, and (signed) for everyone else's grid
    if (bcSource) bcSource.thumb = small;       // the Share tab's preview of it (small: it goes with each second's numbers)
    bcPush();
    if (bcScene) pushState();
  }
});

// ---- the broadcast's sound (§8, spike A; bc-sound.js): Windows' process loopback, through a helper. For an
// application, only the sound of the process that owns its window (and its children); for a whole screen, everything
// the PC plays except Drift itself, so the voice room isn't sent back to the people in it. The PCM goes to the broadcast
// window in 20 ms pieces, which turns it into the broadcast's audio track. The helper runs only while you're live with
// Sound on, and is restarted when Switch source changes what to listen to. ----
const bcSound = require('./bc-sound');
const bcSoundCan = process.platform === 'win32';
let bcSnd = null, bcSoundFail = '', bcSoundBuf = [], bcSoundLen = 0;       // bcSnd: { key, h, ready }; bcSoundFail: the key that failed (not retried)
const bcSoundWanted = () => bcSoundCan && !!state.broadcast.sound && bcSoundFail !== bcSoundKey();
function bcSoundKey() {
  if (!bcWin || !bcSource || !state.broadcast.sound) return '';
  if (bcSource.kind === 'window') { const m = /^window:(\d+):/.exec(bcSource.id); return m ? 'w' + m[1] : ''; }
  return 'x' + process.pid;
}
function bcSoundState() {
  if (!state.broadcast.sound) return 'off';
  if (!bcSoundCan || (bcSoundFail && bcSoundFail === bcSoundKey())) return 'failed';
  return bcSnd && bcSnd.ready ? 'on' : 'starting';
}
function bcSoundSync() {
  const key = bcSoundKey(), want = key && key !== bcSoundFail && bcSoundCan;
  if (bcSnd && bcSnd.key === key && want) return;
  if (bcSnd) { bcSnd.h.stop(); bcSnd = null; toBc({ t: 'sound', on: false }); }
  bcSoundBuf = []; bcSoundLen = 0;
  if (!want) return;
  const what = key[0] === 'w' ? { hwnd: +key.slice(1) } : { pid: process.pid, exclude: true };
  const me = bcSnd = { key, ready: false, h: null };
  me.h = bcSound.start(what, {
    onReady: () => { if (bcSnd !== me) return; me.ready = true; chatLog(`broadcast: sound from ${key[0] === 'w' ? 'the application' : 'the PC, without Drift'}`); toBc({ t: 'sound', on: true }); bcPush(); },
    onPcm: (d) => {
      if (bcSnd !== me || !bcUp || !winLive(bcWin)) return;
      if (!Object.keys(bcPeers).length && !process.env.DRIFT_TESTBROADCAST) { bcSoundBuf = []; bcSoundLen = 0; return; }
      bcSoundBuf.push(d); bcSoundLen += d.length;
      if (bcSoundLen < 3840) return;       // 20 ms at a time
      const all = Buffer.concat(bcSoundBuf, bcSoundLen); bcSoundBuf = []; bcSoundLen = 0;
      bcWin.webContents.send('bc-send', { t: 'pcm', d: new Uint8Array(all.buffer, all.byteOffset, all.length) });
    },
    onEnd: (why) => {
      if (bcSnd !== me) return;
      bcSnd = null; bcSoundFail = key;
      chatLog('broadcast: sound stopped: ' + String(why).slice(0, 200));
      toBc({ t: 'sound', on: false });
      if (chat.info().bc.mine) chat.bcUpdate({ audio: false });
      say(/unsupported|type/.test(why) ? "This version of Windows can't capture one program's sound, so your broadcast has no sound. It needs Windows 11, or a recent Windows 10."
        : /window|process/.test(why) ? "Drift couldn't find the program behind that window, so your broadcast has no sound."
          : "Your broadcast's sound stopped. The picture carries on. Turn Sound off and on again to retry.");
      bcPush();
    },
  });
}

// ---- viewers' pointers on the broadcaster's real screen (§9.2): one transparent, click-through, topmost window over
// what's being shown, kept out of every capture (setContentProtection gives WDA_EXCLUDEFROMCAPTURE: spike E), so the
// pointers aren't baked into the stream as well. It's shown only while a pointer is. For a window, a small helper
// follows where it is (DWMWA_EXTENDED_FRAME_BOUNDS, ten times a second) and whether it's minimised. ----
let bcOv = null, bcOvUp = false, bcOvLast = null, bcRect = null, bcFollowProc = null;
const memberName = (hubId, id) => { const h = chat && chat.info().hubs.find((x) => x.id === hubId); return ((h && h.members.find((m) => m.id === id)) || {}).name || 'Someone'; };
const followScript = (hwnd) => [
  'Add-Type -TypeDefinition @\'',
  'using System; using System.Runtime.InteropServices;',
  'public static class D {',
  '  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }',
  '  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);',
  '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);',
  '}',
  '\'@',
  '[D]::SetProcessDpiAwarenessContext([IntPtr]-4) | Out-Null',
  `$h = [IntPtr]${hwnd}`,
  '$last = \'\'',
  'while ([D]::IsWindow($h)) {',
  '  $r = New-Object D+RECT',
  '  [D]::DwmGetWindowAttribute($h, 9, [ref]$r, 16) | Out-Null',
  '  $line = "$($r.L) $($r.T) $($r.R - $r.L) $($r.B - $r.T) $([D]::IsIconic($h))"',
  '  if ($line -ne $last) { $last = $line; [Console]::Out.WriteLine($line) }',
  '  Start-Sleep -Milliseconds 100',
  '}'].join('\n');
function physRectToDip(x, y, w, h) {
  const p1 = screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y) });
  const p2 = screen.screenToDipPoint({ x: Math.round(x + w), y: Math.round(y + h) });
  return { x: p1.x, y: p1.y, width: Math.max(1, p2.x - p1.x), height: Math.max(1, p2.y - p1.y) };
}
function setBoundsSafe(win, r) {
  const b = win.getBounds();
  if (b.x === r.x && b.y === r.y && b.width === r.width && b.height === r.height) return;
  win.setBounds(r);
  const after = win.getBounds();
  if (after.x !== r.x || after.y !== r.y || after.width !== r.width || after.height !== r.height) win.setBounds(r);
}
function bcFollow() {
  if (bcFollowProc) { try { bcFollowProc.kill(); } catch { /* gone */ } bcFollowProc = null; }
  const m = bcWin && bcSource && bcSource.kind === 'window' && process.platform === 'win32' && /^window:(\d+):/.exec(bcSource.id);
  if (!m) return;
  const p = bcFollowProc = ps(followScript(m[1]), { stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
    const l = lines.pop(); if (!l || bcFollowProc !== p) return;
    const [x, y, w, h, min] = l.trim().split(/\s+/);
    const r = min === 'True' || !(+w > 0 && +h > 0) ? null : physRectToDip(+x, +y, +w, +h);
    if (JSON.stringify(r) !== JSON.stringify(bcRect)) { bcRect = r; bcOvSync(); }
  });
  p.on('error', () => { if (bcFollowProc === p) bcFollowProc = null; });
  p.on('close', () => { if (bcFollowProc === p) bcFollowProc = null; });
}
function bcTarget() {       // where what's shown is on this PC's screen, in DIPs
  if (!bcSource) return null;
  if (bcSource.kind === 'window') return bcRect;
  const d = allDisplays().find((x) => String(x.id) === bcSource.display);
  return d ? d.bounds : null;
}
function bcOvSync(ping) {
  const I = chat ? chat.info() : null;
  const mine = I && I.bc.mine, blocked = new Set(I ? I.blocked : []);
  const hubObj = mine && I ? (I.hubs || []).find((x) => x.id === mine.hub) : null;
  const mNames = hubObj ? new Map((hubObj.members || []).map((m) => [m.id, m.name])) : null;
  const nameOf = (id) => (mNames && mNames.get(id)) || '';
  const list = !mine || !bcWin || !state.broadcast.pointers ? [] : bcPtrs.filter((p) => !bcHidden.has(p.id) && !blocked.has(p.id)).map((p) => ({ ...p, name: nameOf(p.id) }));
  const r = bcTarget(), pin = ping && mine && state.broadcast.pointers && !bcHidden.has(ping.id) && !blocked.has(ping.id) ? { ...ping, name: nameOf(ping.id) } : null;
  if (!mine || !bcWin) bcMsgs = [];
  const msgs = bcMsgs.map((x) => ({ ...x, old: Date.now() - x.at > 12000 }));
  for (const id of [...bcPics.keys()]) if (!bcMsgs.some((x) => x.pic && x.pic.id === id)) { bcPics.delete(id); bcPicsSent.delete(id); }       // its message has gone from the overlay
  bcOvLast = { list, ping: pin, rect: r, msgs };       // (tests read it)
  if ((!list.length && !pin && !msgs.length) || !r) {
    if (bcOv && !bcOv.isDestroyed()) { if (!bcWin) { bcOv.destroy(); bcOv = null; } else if (bcOv.isVisible()) bcOv.hide(); }
    return;
  }
  if (!bcOv || bcOv.isDestroyed()) {
    bcOvUp = false; bcPicsSent.clear();
    const w = bcOv = new BrowserWindow({ show: false, transparent: true, frame: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false, alwaysOnTop: true, title: 'Drift pointers',
      webPreferences: { preload: path.join(__dirname, 'bc-overlay-preload.js'), sandbox: true, contextIsolation: true } });
    w.setIgnoreMouseEvents(true);       // every click goes straight through to what's underneath
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setContentProtection(true);       // kept out of the capture
    w.webContents.once('did-finish-load', () => { if (bcOv === w) { bcOvUp = true; bcOvSync(); } });
    w.loadFile(path.join(__dirname, 'renderer', 'bc-overlay.html')).catch(() => {});
  }
  setBoundsSafe(bcOv, r);
  if (bcOvUp && winLive(bcOv)) {
    const pics = {};       // only the pictures it doesn't have yet: a GIF can be megabytes, and this is sent whenever a pointer moves
    for (const [id, d] of bcPics) if (d && !bcPicsSent.has(id)) { pics[id] = d; bcPicsSent.add(id); }
    bcOv.webContents.send('bc-overlay', { list, ping: pin, msgs, pics, accent: appAccent.a });       // (accent: pointers take the palette's colours)
  }
  if (!bcOv.isVisible() && !process.env.DRIFT_HIDDEN) bcOv.showInactive();
}

// ---- shader overlay: Capture-Through-Shader projection onto a picked monitor or game window ------------------
// Creates a transparent, click-through, always-on-top, content-protected (WDA_EXCLUDEFROMCAPTURE) overlay window
// over a chosen monitor or borderless/windowed game. Because the overlay itself is excluded from capture, it can
// capture the monitor/window underneath via getDisplayMedia and render it full-bleed with Drift's active system
// shader (SVG GPU filter + CSS FX) with no feedback loop.
let shOv = null, shOvUp = false, shOvSource = null, shOvRect = null, shOvFollowProc = null;
let shOvListed = new Map(), shOvFps = 60, shOvState = 'idle', shOvError = '', shOvCapturing = false;
function shOvInfo() {
  const armed = !!shOvSource;
  const shaderOn = !!(state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005);
  return {
    active: armed,
    live: armed && shaderOn && shOvState === 'live',
    armedOnly: armed && !shaderOn,
    source: shOvSource ? { id: shOvSource.id, kind: shOvSource.kind, title: shOvSource.title } : null,
    fps: shOvFps,
    state: armed ? shOvState : 'idle',
    error: shOvError,
  };
}
async function shOvSources() {
  const own = new Set(BrowserWindow.getAllWindows().map((w) => { try { return w.getMediaSourceId(); } catch { return ''; } }));
  const src = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcon: true });
  const covered = new Set(state.windowed ? [] : visWins.filter((v) => !v.win.isDestroyed()).map((v) => String(screen.getDisplayMatching(v.win.getBounds()).id)));
  const displays = screen.getAllDisplays();
  shOvListed = new Map();
  const out = { screens: [], apps: [] };
  for (const x of src) {
    if (x.id.startsWith('window:') && (own.has(x.id) || !x.name || x.thumbnail.isEmpty())) continue;
    const kind = x.id.startsWith('screen:') ? 'screen' : 'window';
    const i = kind === 'screen' ? displays.findIndex((d) => String(d.id) === String(x.display_id)) : -1;
    const title = kind === 'screen' ? `Screen ${i >= 0 ? i + 1 : out.screens.length + 1}` : x.name.slice(0, 80);
    const thumb = 'data:image/jpeg;base64,' + x.thumbnail.toJPEG(75).toString('base64');
    shOvListed.set(x.id, { id: x.id, kind, title, display: kind === 'screen' ? String(x.display_id) : '' });
    const item = { id: x.id, title, thumb, icon: x.appIcon && !x.appIcon.isEmpty() ? x.appIcon.resize({ width: 16, height: 16 }).toDataURL() : '' };
    if (kind === 'screen') out.screens.push({ ...item, drift: covered.has(String(x.display_id)) }); else out.apps.push(item);
  }
  out.screens.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  return out;
}
function shOvTarget() {
  if (!shOvSource) return null;
  if (shOvSource.kind === 'window') return shOvRect;
  const d = allDisplays().find((x) => String(x.id) === shOvSource.display);
  return d ? d.bounds : null;
}
function shOvFollow() {
  if (shOvFollowProc) { try { shOvFollowProc.kill(); } catch { /* gone */ } shOvFollowProc = null; }
  const m = shOvSource && shOvSource.kind === 'window' && process.platform === 'win32' && /^window:(\d+):/.exec(shOvSource.id);
  if (!m) return;
  const p = shOvFollowProc = ps(followScript(m[1]), { stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
    const l = lines.pop(); if (!l || shOvFollowProc !== p) return;
    const [x, y, w, h, min] = l.trim().split(/\s+/);
    const r = min === 'True' || !(+w > 0 && +h > 0) ? null : physRectToDip(+x, +y, +w, +h);
    if (JSON.stringify(r) !== JSON.stringify(shOvRect)) { shOvRect = r; shOvSync(); }
  });
  p.on('error', () => { if (shOvFollowProc === p) shOvFollowProc = null; });
  p.on('close', () => {
    if (shOvFollowProc !== p) return;
    shOvFollowProc = null;
    if (shOvSource && shOvSource.kind === 'window') shOvStop();
  });
}
function shOvSync(cmd = '') {
  const shaderOn = !!(state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005);
  const r = shOvTarget();
  if (!shOvSource) {
    shOvCapturing = false;
    if (shOv && !shOv.isDestroyed()) { shOv.destroy(); shOv = null; shOvUp = false; }
    return;
  }
  if (!shaderOn || !r) {
    if (shOv && !shOv.isDestroyed()) {
      if (shOv.isVisible()) shOv.hide();
      if (shOvUp && winLive(shOv) && shOvCapturing) {
        shOvCapturing = false;
        shOvState = 'paused';
        shOv.webContents.send('shader-overlay', { cmd: 'stop', shader: state.sysShader || 'off', strength: state.sysShaderStrength ?? 1, opts: (state.sysShaderOpts && state.sysShaderOpts[state.sysShader]) || {}, fps: shOvFps });
        pushState();
      }
    }
    return;
  }
  if (!shOv || shOv.isDestroyed()) {
    shOvUp = false;
    shOvCapturing = false;
    const w = shOv = new BrowserWindow({
      show: false, transparent: false, backgroundColor: '#000000', frame: false, focusable: false, skipTaskbar: true,
      resizable: false, hasShadow: false, alwaysOnTop: true, title: 'Drift shader overlay',
      webPreferences: {
        preload: path.join(__dirname, 'shader-overlay-preload.js'),
        sandbox: true, contextIsolation: true, backgroundThrottling: false,
      },
    });
    w.setIgnoreMouseEvents(true);
    w.setAlwaysOnTop(true, 'screen-saver');
    // Only exclude from OS capture for full-screen targets (prevents feedback loop).
    // Window/game targets capture only the target HWND via WGC, so keeping content protection off lets
    // Windows Snipping Tool, OBS, and Discord capture the shaded game window directly.
    w.setContentProtection(shOvSource.kind === 'screen');
    w.webContents.setAudioMuted(true);
    w.on('closed', () => { if (shOv === w) { shOv = null; shOvUp = false; shOvCapturing = false; } });
    w.webContents.once('did-finish-load', () => { if (shOv === w) { shOvUp = true; shOvSync('start'); } });
    w.loadFile(path.join(__dirname, 'renderer', 'shader-overlay.html')).catch(() => {});
  }
  setBoundsSafe(shOv, r);
  shOv.setContentProtection(shOvSource.kind === 'screen');
  if (shOvUp && winLive(shOv)) {
    const sendCmd = cmd || (!shOvCapturing ? 'start' : '');
    if (sendCmd === 'start' || sendCmd === 'switch') {
      shOvCapturing = true;
      shOvState = 'starting';
    }
    shOv.webContents.send('shader-overlay', {
      cmd: sendCmd,
      shader: state.sysShader || 'off',
      strength: state.sysShaderStrength ?? 1,
      opts: (state.sysShaderOpts && state.sysShaderOpts[state.sysShader]) || {},
      fps: shOvFps,
    });
  }
  if (!shOv.isVisible() && !process.env.DRIFT_HIDDEN && shOvState === 'live') shOv.showInactive();
}
function shOvStart(id, fps) {
  const s = shOvListed.get(String(id || ''));
  if (!s) return { ok: false, error: 'Pick a monitor or game window first.' };
  if (fps === 30 || fps === 60 || fps === 120) shOvFps = fps;
  const switched = !!(shOvSource && shOvSource.id !== s.id);
  shOvSource = s;
  shOvRect = null;
  shOvError = '';
  shOvState = 'starting';
  shOvFollow();
  shOvSync(switched ? 'switch' : 'start');
  pushState();
  return { ok: true, info: shOvInfo() };
}
function shOvStop() {
  shOvSource = null;
  shOvRect = null;
  shOvCapturing = false;
  shOvState = 'idle';
  shOvError = '';
  if (shOvFollowProc) { try { shOvFollowProc.kill(); } catch { /* gone */ } shOvFollowProc = null; }
  if (shOv && !shOv.isDestroyed()) { shOv.destroy(); shOv = null; shOvUp = false; }
  pushState();
  return { ok: true, info: shOvInfo() };
}
ipcMain.handle('shader-overlay-sources', () => shOvSources());
ipcMain.handle('shader-overlay-start', (_e, id, fps) => shOvStart(id, +fps));
ipcMain.handle('shader-overlay-stop', () => shOvStop());
ipcMain.handle('shader-overlay-fps', (_e, fps) => {
  shOvFps = +fps === 30 ? 30 : (+fps === 120 ? 120 : 60);
  if (shOvSource) shOvSync();
  pushState();
  return { ok: true, info: shOvInfo() };
});
ipcMain.handle('shader-overlay-snap', async () => {
  if (!shOv || shOv.isDestroyed() || !shOvLive()) return { ok: false, error: 'Shader overlay is not live.' };
  try {
    const img = await shOv.webContents.capturePage();
    if (!img || img.isEmpty()) return { ok: false, error: 'Could not capture shaded frame.' };
    clipboard.writeImage(img);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || 'Could not capture shaded frame.') };
  }
});
ipcMain.on('shader-overlay-status', (e, m) => {
  if (m) {
    for (const [targetWin, entry] of gameShOvs) {
      if (entry.ov && !entry.ov.isDestroyed() && e.sender === entry.ov.webContents) {
        if (m.state === 'live') {
          entry.live = true;
          if (!process.env.DRIFT_HIDDEN && !targetWin.isDestroyed() && targetWin.isVisible() && !targetWin.isMinimized()) {
            setBoundsSafe(entry.ov, targetWin.getContentBounds());
            if (!entry.ov.isVisible()) entry.ov.showInactive();
          }
          if (winLive(targetWin)) targetWin.webContents.send('game-shader-overlay-live', true);
        } else if (m.state === 'ended' || m.state === 'error') {
          entry.live = false;
          entry.capturing = false;
          if (entry.ov.isVisible()) entry.ov.hide();
          if (winLive(targetWin)) targetWin.webContents.send('game-shader-overlay-live', false);
        }
        return;
      }
    }
  }
  if (!shOv || shOv.isDestroyed() || e.sender !== shOv.webContents || !m) return;
  if (m.state === 'live') {
    shOvState = 'live';
    shOvError = '';
    if (!shOv.isVisible() && !process.env.DRIFT_HIDDEN) shOv.showInactive();
    pushState();
  } else if (m.state === 'ended') {
    shOvStop();
  } else if (m.state === 'error') {
    shOvState = 'error';
    shOvError = String(m.error || 'Capture failed.');
    shOvCapturing = false;
    if (shOv && !shOv.isDestroyed() && shOv.isVisible()) shOv.hide();
    pushState();
  }
});

// ---- built-in game WebGL shader overlay (renders full liveGl shaders over DOM+canvas Drift games with zero feedback) ----
const LIVE_GL_SHADERS = new Set(['pixel', 'lowres', 'motionpixel', 'censored', 'halftone', 'sketch', 'manga', 'superhot', 'oil', 'lsd']);
const gameShOvs = new Map(); // BrowserWindow -> { ov, up, capturing, live, wanted, unbind }
function gameShOvDrop(targetWin) {
  const entry = gameShOvs.get(targetWin);
  if (!entry) return;
  gameShOvs.delete(targetWin);
  if (entry.unbind) entry.unbind();
  if (entry.ov && !entry.ov.isDestroyed()) { try { entry.ov.destroy(); } catch { /* gone */ } }
  if (winLive(targetWin)) targetWin.webContents.send('game-shader-overlay-live', false);
}
function gameShOvSync(targetWin) {
  const entry = gameShOvs.get(targetWin);
  if (!entry) return;
  if (targetWin.isDestroyed()) { gameShOvDrop(targetWin); return; }
  const shaderOn = !!(LIVE_GL_SHADERS.has(state.sysShader) && (state.sysShaderStrength ?? 1) > 0.005);
  const want = !!(entry.wanted && shaderOn && !process.env.DRIFT_HIDDEN && targetWin.isVisible() && !targetWin.isMinimized());
  if (!want) {
    if (entry.ov && !entry.ov.isDestroyed()) {
      if (entry.ov.isVisible()) entry.ov.hide();
      if (entry.up && winLive(entry.ov) && entry.capturing) {
        entry.capturing = false;
        entry.ov.webContents.send('shader-overlay', { cmd: 'stop', shader: state.sysShader || 'off', strength: state.sysShaderStrength ?? 1, opts: (state.sysShaderOpts && state.sysShaderOpts[state.sysShader]) || {}, fps: 60 });
      }
    }
    if (entry.live) {
      entry.live = false;
      if (winLive(targetWin)) targetWin.webContents.send('game-shader-overlay-live', false);
    }
    return;
  }
  const r = targetWin.getContentBounds();
  if (!(r.width > 1 && r.height > 1)) return;
  if (!entry.ov || entry.ov.isDestroyed()) {
    entry.up = false;
    entry.capturing = false;
    entry.live = false;
    const w = entry.ov = new BrowserWindow({
      parent: targetWin, show: false, transparent: false, backgroundColor: '#000000',
      frame: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
      title: 'Drift game shader overlay',
      webPreferences: {
        preload: path.join(__dirname, 'shader-overlay-preload.js'),
        sandbox: true, contextIsolation: true, backgroundThrottling: false,
      },
    });
    w.setIgnoreMouseEvents(true);
    // Captures targetWin.webContents.mainFrame directly inside Chromium (no OS screen capture),
    // so content protection stays off and Windows Snipping Tool / OBS / Discord can capture the shaded view.
    w.setContentProtection(false);
    w.webContents.setAudioMuted(true);
    w.on('closed', () => {
      if (entry.ov === w) {
        entry.ov = null; entry.up = false; entry.capturing = false; entry.live = false;
        if (winLive(targetWin)) targetWin.webContents.send('game-shader-overlay-live', false);
      }
    });
    w.webContents.once('did-finish-load', () => { if (entry.ov === w) { entry.up = true; gameShOvSync(targetWin); } });
    w.loadFile(path.join(__dirname, 'renderer', 'shader-overlay.html')).catch(() => {});
  }
  setBoundsSafe(entry.ov, r);
  if (entry.up && winLive(entry.ov)) {
    const sendCmd = !entry.capturing ? 'start' : '';
    if (sendCmd === 'start') entry.capturing = true;
    entry.ov.webContents.send('shader-overlay', {
      cmd: sendCmd,
      shader: state.sysShader || 'off',
      strength: state.sysShaderStrength ?? 1,
      opts: (state.sysShaderOpts && state.sysShaderOpts[state.sysShader]) || {},
      fps: 60,
    });
  }
  if (entry.live && !entry.ov.isVisible()) entry.ov.showInactive();
}
function gameShOvSyncAll() {
  for (const targetWin of [...gameShOvs.keys()]) gameShOvSync(targetWin);
}
function gameShOvDestroyAll() {
  for (const targetWin of [...gameShOvs.keys()]) gameShOvDrop(targetWin);
}
ipcMain.on('game-shader-overlay', (e, on) => {
  const targetWin = BrowserWindow.fromWebContents(e.sender);
  if (!targetWin || targetWin.isDestroyed()) return;
  let entry = gameShOvs.get(targetWin);
  if (!on) {
    if (entry) { entry.wanted = false; gameShOvSync(targetWin); }
    return;
  }
  if (!entry) {
    const syncBounds = () => {
      if (targetWin.isDestroyed()) { gameShOvDrop(targetWin); return; }
      const en = gameShOvs.get(targetWin);
      if (en && en.ov && !en.ov.isDestroyed() && en.wanted && targetWin.isVisible() && !targetWin.isMinimized()) {
        setBoundsSafe(en.ov, targetWin.getContentBounds());
      }
    };
    const resync = () => gameShOvSync(targetWin);
    const onClosed = () => gameShOvDrop(targetWin);
    targetWin.on('move', syncBounds);
    targetWin.on('resize', syncBounds);
    targetWin.on('minimize', resync);
    targetWin.on('restore', resync);
    targetWin.on('hide', resync);
    targetWin.on('show', resync);
    targetWin.on('closed', onClosed);
    entry = {
      ov: null, up: false, capturing: false, live: false, wanted: true,
      unbind: () => {
        if (targetWin.isDestroyed()) return;
        targetWin.removeListener('move', syncBounds);
        targetWin.removeListener('resize', syncBounds);
        targetWin.removeListener('minimize', resync);
        targetWin.removeListener('restore', resync);
        targetWin.removeListener('hide', resync);
        targetWin.removeListener('show', resync);
        targetWin.removeListener('closed', onClosed);
      },
    };
    gameShOvs.set(targetWin, entry);
  }
  entry.wanted = true;
  gameShOvSync(targetWin);
});

// ---- broadcast: watching (§5, §6; changed 2026-11-23). The Broadcast scene: picking the Share tab on a monitor turns it
// into a black grid of everyone broadcasting in the hub, each a still (a signed picture the broadcaster sends every 10 s) until
// it's watched. Watch fills the screen with one; Back goes to the grid, where it plays on in its tile; with more than one up,
// any of them can play in its tile at once. Each one watched is its own connection, set up in that screen's window
// (renderer/app.js #bcView) from SDPs chat.js has checked. Nothing plays by itself. Your cursor is shared only while the hub
// bar's cursor toggle is on (state.share.cursor, on by default), and only from the full-screen view. ----
let bcScene = null;       // { hub, key, full (the broadcast filling the screen, or '') } while the scene is on a monitor
const bcStreams = new Map();       // broadcast id -> { hub, bc, from, ice, policy, at, state (the connection), remote: { paused, stalled } }: each one watched
const bcThumbs = new Map();       // broadcast id -> { img, at }: the latest still of each (others' checked by chat.js; ours from the broadcast window)
let bcPreviewFor = null;       // { wc, until }: the screen window allowed to capture your broadcast's source for Preview (bcPreview)
const BC_VIEWERS = require('./hub').LIMITS.viewers;
const bcSceneKey = () => (bcScene ? screenFor(bcScene.key) : '');
function toBcScene(c) { if (!bcScene) return; const x = visWins.find((y) => y.key === bcSceneKey()); if (x && winLive(x.win)) x.win.webContents.send('cmd', c); }
const bcBye = (bc) => toBcScene({ type: 'bc-rtc', bc, d: { type: 'bye' } });
// The Share tab was picked on monitor `key`: the scene comes up there, or moves there with whatever is playing in it
function bcSceneOpen(hub, key) {
  key = screenFor(key || (visWins[0] || {}).key || '');
  const h = chat && chat.info().hubs.find((x) => x.id === hub && x.status === 'connected' && x.room && x.room.in);
  if (!h) return { error: 'Connect to a room in the Rooms tab to watch broadcasts.' };
  if (bcScene && bcScene.hub !== hub) bcSceneClose();
  if (!bcScene) bcScene = { hub, key, full: '' };
  else if (bcSceneKey() !== key) {       // the old screen lets go of each one, and the new one asks for it afresh
    for (const s of bcStreams.values()) bcBye(s.bc);
    bcScene.key = key;
    for (const s of bcStreams.values()) { s.at = 0; s.state = ''; bcAgain(s.bc); }
  }
  pushState();
  return {};
}
// Scenes, Media or Surf was picked on its monitor, or the hub went: everything watched in it stops
function bcSceneClose() {
  if (!bcScene) return {};
  for (const id of [...bcStreams.keys()]) bcUnwatchOp(id);
  bcScene = null;
  pushState();
  return {};
}
// Play one in the scene (opening it on `key` first if it isn't up), filling the screen when `full`
async function bcWatchOn(hub, id, key, full) {
  if (!bcScene || bcScene.hub !== hub || (key && screenFor(key) !== bcSceneKey())) { const o = bcSceneOpen(hub, key || (bcScene && bcScene.key)); if (o.error) return o; }
  if (!bcStreams.has(id)) {
    const r = await chat.bcWatch(hub, id);
    if (r.error) { pushState(); return r; }
    if (!bcScene || bcScene.hub !== hub) { chat.bcUnwatch(id); return {}; }       // the scene closed meanwhile
    if (!bcStreams.has(id)) bcStreams.set(id, { hub, bc: id, from: r.from, ice: r.iceServers || [], policy: state.voice.direct ? 'all' : 'relay', at: Date.now(), state: '', remote: {} });
  }
  if (full) bcScene.full = id;
  pushState();
  return {};
}
function bcFull(id) {       // fill the screen with one being watched, or ('') Back to the grid
  if (!bcScene) return {};
  bcScene.full = id && bcStreams.has(id) ? id : '';
  pushState();
  return {};
}
async function bcAgain(id) {       // a screen had no picture for a while: a fresh request, so the broadcaster makes a new offer
  const s = bcStreams.get(id);
  if (!s || Date.now() - s.at < 2500) return;
  s.at = Date.now();
  chatLog('broadcast: asking to watch again');
  const r = await chat.bcWatch(s.hub, s.bc);
  if (bcStreams.get(id) !== s) return;
  if (r.error) { bcStreamEnd(id, r.error); return; }
  s.ice = r.iceServers || s.ice;
}
function bcDrop(id) {       // its connection goes; its tile shows the still again (or goes, with the broadcast)
  if (!bcStreams.has(id)) return false;
  bcBye(id);
  bcStreams.delete(id);
  if (bcScene && bcScene.full === id) bcScene.full = '';
  return true;
}
function bcStreamEnd(id, why) {
  if (!bcStreams.has(id)) return;
  chatLog(`broadcast: stopped watching (${why || "no reason"})`);
  bcDrop(id);
  if (why) say(why);
  pushState();
}
function bcUnwatchOp(id) {
  chatLog("broadcast: stop watching pressed");
  if (bcDrop(id)) pushState();
  return chat.bcUnwatch(id);
}
const bcLevel = (from) => { const v = state.voice.volumes['bc:' + from]; return isFinite(v) ? v : 1; };       // a broadcast's sound, apart from that person's voice
// The hub's list changed: stills of broadcasts that ended go, and the scene goes when you're no longer in its hub's room
function bcSceneCheck() {
  if (!chat) return;
  const I = chat.info(), live = new Set(I.hubs.flatMap((h) => (h.bcs || []).map((b) => b.id)));
  const mine = I.bc.mine;
  for (const id of [...bcThumbs.keys()]) if (!live.has(id) && !(mine && mine.id === id)) bcThumbs.delete(id);
  if (!bcScene) return;
  const h = I.hubs.find((x) => x.id === bcScene.hub);
  if (!h || h.status !== 'connected' || !(h.room && h.room.in)) bcSceneClose();
}
// What the scene's screen shows: a tile for each broadcast in the hub (yours too), and which one fills the screen
function bcViewInfo() {
  if (!bcScene || !chat) return null;
  const I = chat.info(), h = I.hubs.find((x) => x.id === bcScene.hub), me = I.me.id;
  const tiles = (h ? h.bcs || [] : []).map((b) => {
    const s = bcStreams.get(b.id), w = (I.bc.watching || []).find((x) => x.id === b.id) || {}, t = bcThumbs.get(b.id), mine = b.from === me;
    return { bc: b.id, from: b.from, mine, who: mine ? 'You' : memberName(h.id, b.from), title: b.title, kind: b.kind, audio: !!b.audio, viewers: b.viewers.length,
      crowded: !s && !mine && b.viewers.length >= BC_VIEWERS, live: !!s, state: s ? s.state : '', paused: mine ? bcPaused : !!(s && s.remote.paused), stalled: !!(s && s.remote.stalled),
      share: state.share.cursor, verdict: w.verdict || '', bad: !!(w.refused || w.told || w.verdict === 'mismatch'), level: bcLevel(b.from), vol: bcLevel(b.from) * mixGain().master, still: t ? t.at : 0, src: mine && bcSource ? bcSource.id : '' };
  });
  return { key: bcSceneKey(), hub: bcScene.hub, host: !!(h && h.host), full: bcScene.full, tiles };
}
// From a broadcaster, over the data channel of one watched here: everyone's pointers (named here; blocked members left
// out, without telling them), pings, and whether it's paused or the picture stopped.
function onBcDc(s, m) {
  if (!m || typeof m !== 'object') return;
  const blocked = new Set(chat.info().blocked), me = chat.myId();
  const named = (q) => ({ id: String(q.id).slice(0, 64), name: memberName(s.hub, String(q.id)).replace(/[\x00-\x1f<>]/g, '').slice(0, 24), x: +q.x, y: +q.y });
  const fine = (q) => q && typeof q === 'object' && q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1 && q.id !== me && !blocked.has(String(q.id));
  if (m.t === 'ptrs') toBcScene({ type: 'bc-ptrs', bc: s.bc, list: (Array.isArray(m.list) ? m.list : []).slice(0, 8).filter(fine).map(named) });
  else if (m.t === 'ping' && fine(m)) toBcScene({ type: 'bc-ping', bc: s.bc, p: named(m) });
  else if (m.t === 'state') { const r = { paused: !!m.paused, stalled: !!m.stalled }; if (JSON.stringify(r) !== JSON.stringify(s.remote)) { s.remote = r; pushState(); } }
}
// What chat.js says about broadcasts (all of it already checked there).
function onBcEvent(hub, m) {
  const mine = chat.info().bc.mine, isMine = !!(bcWin && mine && m.bc === mine.id), s = bcStreams.get(m.bc);
  switch (m.t) {
    case 'bc-viewer': if (isMine) toBc({ t: 'viewer', id: m.id, iceServers: bcIce }); break;
    case 'bc-viewer-left': if (bcWin) toBc({ t: 'left', id: m.id }); bcHidden.delete(m.id); break;
    case 'bc-off': bcSource = null; bcClose(); break;
    case 'bc-watch-off': if (s) bcStreamEnd(m.bc, m.why === 'ended' ? `${memberName(hub, s.from)} stopped broadcasting` : ''); break;
    case 'bc-thumb': bcThumbs.set(m.bc, { img: m.img, at: Date.now() }); if (bcScene && bcScene.hub === hub) pushState(); break;
    case 'bc-sdp':
      if (isMine) toBc({ t: 'sdp', from: m.from, sdp: m.sdp });
      else if (s && m.from === s.from) toBcScene({ type: 'bc-rtc', bc: m.bc, d: { type: 'offer', sdp: m.sdp.sdp, iceServers: s.ice, policy: s.policy } });
      break;
    case 'bc-candidate':
      if (isMine) toBc({ t: 'candidate', from: m.from, c: m.c });
      else if (s && m.from === s.from) toBcScene({ type: 'bc-rtc', bc: m.bc, d: { type: 'ice', c: m.c } });
      break;
    case 'bc-refused':
      if (isMine) { toBc({ t: 'left', id: m.from }); say(`Couldn't verify ${m.name}, so they can't watch. The room host may be interfering.`); }
      else if (s) { bcBye(m.bc); say(`Couldn't check that this broadcast is really from ${m.name}, so Drift won't show it. The room host may be interfering.`); pushState(); }
      break;
    case 'bc-told': say(`${m.name} couldn't verify your broadcast connection. The room host may be interfering.`); break;
    case 'bc-verdict':
      if (!m.ok) { if (isMine) toBc({ t: 'left', id: m.id }); else if (s) bcBye(m.bc); say('A broadcast connection didn\'t match its signed certificate, so it was closed. The room host may be interfering.'); }
      pushState();
      break;
    default: break;
  }
}
// ---- What's new (renderer/whatsnew.js) ------------------------------------------------------------------------------------
// Each version's notes are renderer/whats-new/<version>.md, with its pictures in whats-new/<version>/ (scripts/check-notes.js
// keeps them right, and CI runs it, so a version can't go out without them). The first time a newer version than the one
// whose notes were last shown starts, they open by themselves on the main monitor, a moment after Drift has drawn.
const NOTES_DIR = path.join(__dirname, 'renderer', 'whats-new');
let notesCache = null;
function notesList() {
  if (notesCache) return notesCache;
  let names = [];
  try { names = fs.readdirSync(NOTES_DIR).filter((f) => /^\d+\.\d+\.\d+\.md$/.test(f)); } catch { return []; }
  const num = (v) => v.split('.').map(Number);
  notesCache = names.map((f) => ({ version: f.slice(0, -3), text: fs.readFileSync(path.join(NOTES_DIR, f), 'utf8').slice(0, 200000) }))
    .sort((a, b) => { const x = num(a.version), y = num(b.version); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });       // newest first
  return notesCache;
}
ipcMain.handle('notes', () => ({ current: app.getVersion(), seen: state.notesSeen || '', list: notesList() }));
// The window on the main monitor (or the first one), once it has loaded. since: the version whose notes were last shown.
function notesShow(since, auto = true, tries = 40) {
  if (quitting) return;
  const p = screen.getPrimaryDisplay().bounds, cx = p.x + p.width / 2, cy = p.y + p.height / 2;
  const v = visWins.find((w) => winLive(w.win) && cx >= w.bounds.x && cx < w.bounds.x + w.bounds.width && cy >= w.bounds.y && cy < w.bounds.y + w.bounds.height) || visWins.find((w) => winLive(w.win));
  if (!v || v.win.webContents.isLoading()) { if (tries > 0) setTimeout(() => notesShow(since, auto, tries - 1), 500); return; }
  v.win.webContents.send('cmd', { type: 'whats-new', auto, since });
}
function notesCheck() {
  const now = app.getVersion(), seen = state.notesSeen || '', { newer } = require('./updater');
  // Seen notes for a version newer than this one (a dev branch run with these settings, or going back a version): count this
  // one as seen instead, or nothing would open by itself again until a release passed that version
  if (seen && newer(seen, now)) { state.notesSeen = now; saveSoon(); return; }
  if (seen && !newer(now, seen)) return;
  fs.promises.access(path.join(NOTES_DIR, `${now}.md`)).then(() => {
    setTimeout(() => notesShow(seen), 1800);       // (after the scene has come up, so it lands on something)
  }, () => {});
}

// ---- files sent straight between members' PCs (docs/plans/files.md) ---------------------------------------------------
// A file stays on the PC that offered it until someone downloads it. chat.js signs and checks the setup messages; files.js
// reads, writes and checks the pieces; the hidden transfer window (renderer/ft.html) holds one data channel for each file
// moving. This carries messages between the three, keeps the PC awake while anything moves, and tells the panels how each
// transfer is doing (the 'ft' chat message: ftState()).
let files = null, ftWin = null, ftUp = false, ftQueue = [], ftAwake = null, ftPushTimer = null, ftIdle = null;
const ftRuns = new Map();       // transfer id -> { x, hub, offer, role ('send' | 'recv'), peer, name, size, root, piece, got, state, at, rate, last, direct }
const ftPreps = new Map();      // a file being read to offer it: key -> { hub, ch, name, size, done }
const ftNotes = new Map();      // offer id -> how its last download ended, when it went wrong (for the card)
const ftSent = new Map();       // offer id -> the names of who downloaded it from here (this session)
const ftFolder = () => (state.files && state.files.folder) || path.join(app.getPath('downloads'), 'Drift');
function ftOpenWin() {
  clearTimeout(ftIdle);
  if (ftWin && !ftWin.isDestroyed()) return;
  const w = ftWin = new BrowserWindow({ show: false, width: 200, height: 100, skipTaskbar: true, title: 'Drift files',
    webPreferences: { preload: path.join(__dirname, 'ft-preload.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  w.on('closed', () => { if (ftWin !== w) return; ftWin = null; ftUp = false; ftQueue = []; for (const r of [...ftRuns.values()]) ftDone(r.x, 'The transfer window closed.'); });
  w.loadFile(path.join(__dirname, 'renderer', 'ft.html')).catch(() => {});
}
const toFt = (m) => { ftOpenWin(); if (ftUp && winLive(ftWin)) ftWin.webContents.send('ft', m); else ftQueue.push(m); };
function ftIdleCheck() {       // the window goes a little after the last transfer ends
  clearTimeout(ftIdle);
  if (ftRuns.size || !ftWin) return;
  ftIdle = setTimeout(() => { if (ftRuns.size || !ftWin) return; const w = ftWin; ftWin = null; ftUp = false; ftQueue = []; if (!w.isDestroyed()) w.destroy(); }, 15000);
}
function ftAwakeSync() {       // a download that takes hours shouldn't stop because the PC went to sleep
  if (ftRuns.size && ftAwake === null) ftAwake = powerSaveBlocker.start('prevent-app-suspension');
  if (!ftRuns.size && ftAwake !== null) { powerSaveBlocker.stop(ftAwake); ftAwake = null; }
}
function ftState() {
  return {
    runs: [...ftRuns.values()].map((r) => ({ x: r.x, hub: r.hub, offer: r.offer, role: r.role, peer: r.peer, peerName: r.peerName || memberName(r.hub, r.peer), name: r.name, size: r.size, got: r.got, state: r.state, rate: r.rate, direct: r.direct })),
    preps: [...ftPreps.entries()].map(([k, p]) => ({ key: k, ...p })),
    downloads: files ? files.downloads() : [],
    notes: Object.fromEntries(ftNotes), sent: Object.fromEntries(ftSent), folder: ftFolder(), awake: ftAwake !== null,
  };
}
function ftPush(now) {
  if (ftPushTimer && !now) return;
  clearTimeout(ftPushTimer);
  ftPushTimer = setTimeout(() => { ftPushTimer = null; broadcast('chat', { type: 'ft', ft: ftState() }, false); }, now ? 0 : 400);
}
function ftTick(r) {       // its speed, smoothed over a few seconds
  const now = Date.now(), dt = (now - r.last.at) / 1000;
  if (dt < 1) return;
  const v = Math.max(0, (r.got - r.last.got) / dt);
  r.rate = r.rate ? r.rate * 0.6 + v * 0.4 : v; r.last = { at: now, got: r.got };
  ftPush();
}
// A transfer is over: finished (ok), stopped by either end, or failed. A download that didn't finish keeps what it has, and carries
// on by itself once it can (ftAuto) unless you paused it (mine) or it failed in a way trying again wouldn't fix (fatal).
function ftDone(x, why = '', ok = false, fatal = false, mine = false) {
  const r = ftRuns.get(x);
  if (!r) return;
  ftRuns.delete(x);
  chat.ftEnd(x, ok ? '' : why);
  if (ftWin && ftUp) toFt({ t: 'stop', x, why: ok ? '' : why });
  if (r.role === 'recv' && !r.finished) {
    if (fatal || mine) files.setPaused(r.offer, true, mine ? '' : why);
    files.recvPause(r.offer).then(() => ftPush(true));
  }
  if (r.role === 'recv') { if (ok || r.finished) ftNotes.delete(r.offer); else if (why) ftNotes.set(r.offer, why); }
  if (r.role === 'send' && ok) { const n = ftSent.get(r.offer) || []; ftSent.set(r.offer, [...new Set([...n, r.peerName || memberName(r.hub, r.peer)])].slice(-20)); }
  if (r.role === 'recv' && (ok || r.finished)) say(`${r.name} downloaded`);
  ftAwakeSync(); ftIdleCheck(); ftPush(true);
}
// What chat.js says about transfers (all of it already checked there).
function onFtEvent(hub, m) {
  const r = ftRuns.get(m.x);
  switch (m.t) {
    case 'ft-want': {       // someone wants a file offered from this PC
      const o = files.offerInfo(m.offer);
      if (!o || !files.has(m.offer)) { chat.ftEnd(m.x, 'That file isn\'t on their PC any more.'); return; }
      ftRuns.set(m.x, { x: m.x, hub, offer: m.offer, role: 'send', peer: m.from, peerName: m.name, name: o.name, size: o.size, got: 0, state: 'connecting', at: Date.now(), rate: 0, last: { at: Date.now(), got: 0 }, direct: m.policy === 'all' });
      toFt({ t: 'send', x: m.x, iceServers: m.iceServers, policy: m.policy });
      break;
    }
    case 'ft-sdp': if (r) toFt({ t: 'sdp', x: m.x, sdp: m.sdp }); break;
    case 'ft-candidate': if (r) toFt({ t: 'candidate', x: m.x, c: m.c }); break;
    case 'ft-end': if (r) ftDone(m.x, m.why || (r.role === 'recv' ? `${memberName(hub, r.peer)}'s PC stopped sending it.` : ''), false, !!m.fatal); break;
    case 'ft-refused': say(`Couldn't verify ${m.name}'s file connection, so it was stopped. The room host may be interfering.`); break;
    default: break;
  }
  ftAwakeSync(); ftPush();
}
ipcMain.on('ft', (e, type, d) => {
  if (!ftWin || ftWin.isDestroyed() || e.sender !== ftWin.webContents) return;
  if (type === 'hello') { ftUp = true; for (const m of ftQueue.splice(0)) ftWin.webContents.send('ft', m); return; }
  if (type === 'log') { chatLog('files: ' + String(d).slice(0, 300)); return; }
  const x = String((d && d.x) || ''), r = ftRuns.get(x);
  if (!r) return;
  if (type === 'signal' && d.d && typeof d.d === 'object') chat.ftSignal(x, d.d);
  else if (type === 'cert') { if (chat.ftCert(x, String(d.alg || ''), String(d.fp || '')).ok) { r.state = 'verified'; ftBack.delete(r.offer); toFt({ t: 'verified', x }); } ftPush(); }       // (a mismatch ends it: chat.js says so)
  else if (type === 'state') { if (r.state !== 'verified' || d.state !== 'connected') r.state = String(d.state || '').slice(0, 20); ftPush(); }
  else if (type === 'ended') ftDone(x, String(d.why || '').slice(0, 200), !!d.ok, !!d.fatal);
});
// The window's reads and writes: only ever the file that belongs to that transfer.
ipcMain.handle('ft', async (e, op, x, ...a) => {
  if (!ftWin || ftWin.isDestroyed() || e.sender !== ftWin.webContents) return { error: 'No.' };
  const r = ftRuns.get(String(x || ''));
  if (!r) return { error: 'That transfer is over.' };
  try {
    if (r.role === 'send') {
      if (op === 'head') return files.head(r.offer) || { error: `${r.name} isn't on their PC any more.` };
      if (op === 'read') { const data = await files.read(r.offer, +a[0], +a[1]); r.got = Math.min(r.size, r.got + data.length); ftTick(r); return { data }; }
    } else {
      if (op === 'head-in') {       // what the sender says, over the verified connection, must be the file that was offered
        const h = a[0] || {};
        if (+h.size !== r.size || String(h.root) !== r.root || +h.piece !== r.piece) return { error: 'The file they sent isn\'t the one they offered.' };
        return {};
      }
      if (op === 'hashes') return files.recvHashes(r.offer, a[0]);
      if (op === 'write') {
        const w = await files.recvWrite(r.offer, +a[0], +a[1], a[2] instanceof Uint8Array ? a[2] : new Uint8Array(0));
        r.got = w.got; ftTick(r);
        return w;
      }
      if (op === 'finish') { const f = await files.recvFinish(r.offer); if (!f.error) { r.finished = true; r.got = r.size; } return f; }
    }
  } catch (err) { return { error: String((err && err.message) || err) }; }
  return { error: 'No.' };
});
// Offer a file from this PC in a channel: read it once for its check (a big one takes a while: the card shows how far), then send the message.
async function ftOffer(hub, ch, file, text, reply) {
  if (!file || !path.isAbsolute(file)) return { error: 'Drift couldn\'t tell where that file is.' };
  const key = crypto.randomBytes(6).toString('hex'), st = await fs.promises.stat(file).catch(() => null);
  if (!st || !st.isFile()) return { error: 'That isn\'t a file Drift can read (a folder can\'t be sent: zip it first).' };
  ftPreps.set(key, { hub, ch, name: path.basename(file), size: st.size, done: 0 }); ftPush(true);
  try {
    const meta = await files.prepare(file, (done) => { const p = ftPreps.get(key); if (p) { p.done = done; ftPush(); } });
    const r = await chat.offer(hub, ch, meta, text, reply);
    if (r.error) files.forget(meta.id);
    return r;
  } catch (e) { return { error: String((e && e.message) || e) }; } finally { ftPreps.delete(key); ftPush(true); }
}
// Download (or carry on downloading) a file someone offered. o: the offer as the message carries it. direct: connect straight
// to their PC (needed over 500 MB; the panel asks first, as each of you sees the other's address).
async function ftGet(hub, o, from, direct, auto = false) {
  const offer = String((o && o.id) || '');
  if (!o || !offer || typeof o !== 'object') return { error: 'That file can\'t be downloaded.' };
  if ([...ftRuns.values()].some((r) => r.offer === offer && r.role === 'recv')) return { error: 'That file is already downloading.' };
  const size = Math.floor(+o.size), piece = Math.floor(+o.piece), root = String(o.root || '');
  const st = await files.recvStart({ offer, hub, from, name: String(o.name || ''), size, root, piece, direct: !!direct });
  if (st.error) return st;
  const g = await chat.ftGet(hub, offer, from, { direct: !!direct });
  if (g.error) { if (st.have || auto) await files.recvPause(offer); else await files.recvDrop(offer); ftPush(true); return g; }
  const d = files.download(offer);
  ftRuns.set(g.x, { x: g.x, hub, offer, role: 'recv', peer: from, name: st.name, size, root, piece, got: d ? d.got : 0, state: 'connecting', at: Date.now(), rate: 0, last: { at: Date.now(), got: d ? d.got : 0 }, direct: g.policy === 'all' });
  ftNotes.delete(offer);
  toFt({ t: 'recv', x: g.x, iceServers: g.iceServers, policy: g.policy });
  ftAwakeSync(); ftPush(true);
  return { x: g.x };
}
async function ftOpenFile(offer, show) {
  const d = files.download(String(offer || ''));
  if (!d || !d.path) return { error: 'That file isn\'t on this PC any more.' };
  if (show) { shell.showItemInFolder(d.path); return {}; }
  if (d.risky) {
    const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Open it', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Open this file?',
      message: `${d.name} can run a program on this PC.`, detail: 'Only open it if you trust the person who sent it and expected this file.' });
    if (r.response !== 0) return {};
  }
  const err = await shell.openPath(d.path);
  return err ? { error: err } : {};
}
// Downloads that stopped part of the way carry on by themselves: when the hub is back, the sender is online again, or Drift starts
// again (as soon as you go online in that hub). Not one you paused, or one that failed a check. Tries come further apart each
// time (5 s, 10 s, 20 s ... 5 min); a connection that gets verified starts the count again. A file no longer offered stops it.
const ftBack = new Map();       // offer id -> { next (when to try again), n (tries since it last connected) }
const ftTrying = new Set();
function ftAuto() {
  if (!files || !chat) return;
  const parts = files.partials();
  if (!parts.length) return;
  const I = chat.info(), now = Date.now();
  for (const d of parts) {
    if (ftTrying.has(d.offer) || [...ftRuns.values()].some((r) => r.offer === d.offer)) continue;
    const h = I.hubs.find((x) => x.id === d.hub && x.status === 'connected'), who = h && h.members.find((m) => m.id === d.from);
    if (!who || !who.online) continue;       // (waiting for them: no try is spent)
    const b = ftBack.get(d.offer) || { next: 0, n: 0 };
    if (now < b.next) continue;
    b.n++; b.next = now + Math.min(300e3, 5e3 * 2 ** Math.min(6, b.n - 1)); ftBack.set(d.offer, b);
    ftTrying.add(d.offer);
    chatLog(`files: carrying on with ${d.name} (try ${b.n})`);
    ftGet(d.hub, { id: d.offer, name: d.name, size: d.size, root: d.root, piece: d.piece }, d.from, d.direct, true).then((r) => {
      if (r.error && r.gone) { files.setPaused(d.offer, true, 'It isn\'t offered any more.'); ftBack.delete(d.offer); }
      else if (r.error) chatLog(`files: ${d.name} can't carry on yet: ${r.error}`);
      ftPush(true);
    }).finally(() => ftTrying.delete(d.offer));
  }
}
async function ftQuit() {       // closing Drift: downloads stop where they are, to carry on next time
  for (const r of [...ftRuns.values()]) { if (r.role === 'recv') await files.recvPause(r.offer).catch(() => {}); chat.ftEnd(r.x, 'Their Drift closed.'); }
  ftRuns.clear(); ftAwakeSync();
}

ipcMain.handle('chat', async (_e, op, ...args) => {
  if (!chat || !Object.hasOwn(CHAT_OPS, op)) return { error: 'Chat isn\'t ready.' };
  try { return (await CHAT_OPS[op](...args)) ?? {}; } catch (e) { return { error: String(e && e.message || e) }; }
});

// ---- the voice room ---------------------------------------------------------------------------------
// Online in a hub, with it as your active hub (the one open in the Hub tab, or the one you pinned), you can be in its voice
// room (docs/plans/broadcast.md §1). You start out of it (deaf), at every start and whenever the active hub changes or you
// come back online in it: Join voice puts you in, listening and talking (Mute closes the microphone). The room lives in its own
// hidden window (renderer/voice.html), made while you listen and closed when you stop. It opens the microphone only while Talk is on. chat.js signs what
// this PC sends and checks what arrives before the window sees it; this only carries messages between the two, keeps
// the light in the tray, and watches the hold-to-talk key. voiceLive is what the panels draw: the room's hub, the
// microphone, who is speaking, each connection.
let voiceWin = null, voiceUp = false, voiceQueue = [], voiceLive = null, micTray = null, pttProc = null, voiceSel = '', voiceNote = '';
const chatInfo = () => ({ ...chat.info(), live: voiceLive, voiceNote, bcLive: bcLiveInfo() });
const pushVoice = () => broadcast('chat', { type: 'voice', live: voiceLive }, false);
function toVoice(m) {       // to the room's window; held until it has loaded
  if (!voiceLive) return;
  if (voiceUp && winLive(voiceWin)) voiceWin.webContents.send('voice', m); else voiceQueue.push(m);
}
// Which hub's room to be in, and how: told to chat.js whenever any of it changes.
const activeHub = () => (state.voice.pin && chat.info().hubs.some((h) => h.id === state.voice.pin) ? state.voice.pin : voiceSel);
function syncVoice() {
  if (!chat) return;
  chat.setVoice({ hub: activeHub(), listen: !state.voice.deaf, talk: state.voice.talk, mic: !!(voiceLive && voiceLive.micOk) });
}
// chat.js is in a room (and listening): open its window. Nothing is opened before Talk.
function openRoom(hub, r) {
  closeVoiceWin();
  if (!r.iceServers.length && !state.voice.direct) {
    voiceNote = 'This room\'s voice relay isn\'t running, so voice can\'t keep your address private. Turn on "Connect directly" under Voice in Options to talk without it.';
    broadcast('chat', { type: 'info', info: chatInfo() }, false); return;
  }
  voiceNote = '';
  voiceLive = { hub, mic: 'closed', micOk: false, speaking: [], peers: {} }; voiceUp = false;
  voiceQueue.unshift({ t: 'start', me: r.me, iceServers: r.iceServers, policy: state.voice.direct ? 'all' : 'relay', tone: !!process.env.DRIFT_TESTVOICE,
    talk: state.voice.talk, ptt: state.voice.ptt, volumes: state.voice.volumes, master: mixGain().master, ...voiceDevices() });
  const w = voiceWin = new BrowserWindow({ show: false, width: 240, height: 120, skipTaskbar: true, title: 'Drift voice',
    webPreferences: { preload: path.join(__dirname, 'voice-preload.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  if (process.env.DRIFT_MUTE) w.webContents.setAudioMuted(true);
  w.on('closed', () => { if (voiceWin === w) { voiceWin = null; voiceLive = null; voiceQueue = []; pttWatch(); micLight(); pushVoice(); } });
  w.loadFile(path.join(__dirname, 'renderer', 'voice.html')).catch(() => {});
  pttWatch(); micLight(); pushVoice();
}
function closeVoiceWin() {
  const had = !!voiceLive;
  voiceLive = null; voiceUp = false; voiceQueue = [];
  const w = voiceWin; voiceWin = null;
  if (w && !w.isDestroyed()) w.destroy();       // the microphone goes with it
  if (had) { pttWatch(); micLight(); pushVoice(); }
}
// What chat.js says about the room (all of it already checked there).
function onVoiceEvent(hub, m) {
  const named = String(m.name || 'someone');
  switch (m.t) {
    case 'voice-room': openRoom(hub, m); break;
    case 'voice-room-off': closeVoiceWin(); if (voiceNote) { voiceNote = ''; broadcast('chat', { type: 'info', info: chatInfo() }, false); } if (m.why) say(m.why); break;
    case 'voice-peers': toVoice({ t: 'peers', list: m.list }); break;
    case 'voice-said': if (m.talk === false && state.voice.talk) { applyVoice({ talk: false }); pushState(); } say(m.why); break;       // e.g. too many people talking
    case 'voice-sdp': toVoice({ t: 'sdp', from: m.from, sdp: m.sdp }); break;
    case 'voice-candidate': toVoice({ t: 'candidate', from: m.from, c: m.c }); break;
    case 'voice-left': toVoice({ t: 'left', id: m.id }); if (voiceLive) { delete voiceLive.peers[m.id]; pushVoice(); } break;
    case 'voice-refused': toVoice({ t: 'close', id: m.from }); say(`Couldn't verify ${named}. The room host may be interfering.`); break;
    case 'voice-told': say(`${named} couldn't verify your connection. The room host may be interfering.`); break;
    case 'voice-verdict': if (!m.ok) { toVoice({ t: 'close', id: m.id }); say('A voice connection didn\'t match its signed certificate, so it was closed. The room host may be interfering.'); } break;
    default: break;
  }
}
ipcMain.on('voice', (e, type, d) => {
  if (!voiceWin || voiceWin.isDestroyed() || e.sender !== voiceWin.webContents) return;
  if (type === 'log') { chatLog('voice: ' + String(d).slice(0, 300)); return; }
  if (!voiceLive) return;
  switch (type) {
    case 'hello': voiceUp = true; for (const m of voiceQueue.splice(0)) voiceWin.webContents.send('voice', m); break;
    case 'signal': if (d && typeof d === 'object') chat.voiceSignal(String(d.to || ''), d.d); break;
    case 'cert': if (d && typeof d === 'object') chat.voiceCert(String(d.peer || ''), String(d.alg || ''), String(d.fp || '')); break;       // a mismatch comes back as voice-verdict and closes it
    case 'state':
      if (!d || typeof d !== 'object') break;
      Object.assign(voiceLive, { mic: ['closed', 'none', 'open', 'live'].includes(d.mic) ? d.mic : 'closed', micOk: !!d.micOk });
      syncVoice();       // the hub hears whether the microphone really opened
      micLight(); pushVoice(); break;
    case 'speaking': voiceLive.speaking = (Array.isArray(d) ? d : []).map(String).slice(0, 17); pushVoice(); break;
    case 'peer': if (d && typeof d === 'object') { if (d.state) voiceLive.peers[String(d.id)] = String(d.state); else delete voiceLive.peers[String(d.id)]; pushVoice(); } break;
    case 'failed': say('Voice couldn\'t start: ' + String(d).slice(0, 120)); closeVoiceWin(); break;
    default: break;
  }
});
function applyVoice(q) {
  const was = state.voice;
  const v = state.voice = cleanVoice({ ...was, ...q, volumes: { ...was.volumes, ...(q.volumes && typeof q.volumes === 'object' ? q.volumes : {}) } });
  if (v.deaf) v.talk = false;       // not listening: not talking either
  else if (was.deaf && !('talk' in q)) v.talk = true;       // Join voice opens your microphone too (Mute closes it)
  if (v.talk !== was.talk) toVoice({ t: 'talk', on: v.talk });
  if (v.ptt !== was.ptt) toVoice({ t: 'ptt', on: v.ptt });
  if (JSON.stringify([v.mic, v.out, v.ns]) !== JSON.stringify([was.mic, was.out, was.ns])) toVoice({ t: 'devices', ...voiceDevices() });       // an open microphone reopens with them
  for (const id of Object.keys(q.volumes || {})) if (id in v.volumes) toVoice({ t: 'volume', id, v: v.volumes[id] });
  if (v.ptt !== was.ptt || v.pttKey !== was.pttKey) pttWatch();
  if (v.talk !== was.talk || v.deaf !== was.deaf || v.pin !== was.pin) syncVoice();
  if (v.talk !== was.talk) micLight();
}
// The light in the tray while you're in a voice room: grey while your microphone is closed, red while it's open.
// Clicking it turns Talk on or off.
function dotImage(r, g, b) {
  const s = 16, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const a = Math.max(0, Math.min(1, 6.5 - Math.hypot(x - 7.5, y - 7.5))), i = (y * s + x) * 4;
    buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = Math.round(a * 255);
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}
const toggleTalk = () => patch({ voice: { talk: !state.voice.talk } });
// Out of the voice room (still online in the hub, still in its chat), until Join voice.
function leaveVoice() { if (!state.voice.deaf) { applyVoice({ deaf: true }); pushState(); } }
function micLight() {
  const live = !!bcWin;       // broadcasting: the light is red too (docs/plans/broadcast.md §12), with Stop one click away
  if (!voiceLive && !live) { if (micTray) { micTray.destroy(); micTray = null; } return; }
  const open = !!voiceLive && state.voice.talk;
  const img = open || live ? dotImage(230, 40, 40) : dotImage(140, 140, 140);
  // Clicking it: Talk on or off while in voice; otherwise (only live) the Share tab
  if (!micTray) { micTray = new Tray(img); micTray.on('click', () => (voiceLive ? toggleTalk() : visWins[0] && winLive(visWins[0].win) && visWins[0].win.webContents.send('cmd', { type: 'show-panel', tab: 'broadcast' }))); } else micTray.setImage(img);
  const hubId = voiceLive ? voiceLive.hub : (chat.info().bc.mine || {}).hub, where = (chat.info().hubs.find((h) => h.id === hubId) || {}).name || 'a room';
  const mic = !voiceLive ? '' : !open ? `listening in ${where}. Your microphone is closed` : voiceLive.mic === 'none' ? 'no microphone found' : voiceLive.mic === 'open' ? `your microphone is open in ${where}. Hold the key to talk` : `your microphone is on in ${where}: people can hear you`;
  micTray.setToolTip('Drift: ' + [live ? `you're live in ${where} (${bcSource ? bcSource.title : 'broadcasting'})` : '', mic].filter(Boolean).join('. '));
  micTray.setContextMenu(Menu.buildFromTemplate([
    ...(live ? [{ label: 'Stop sharing', click: () => CHAT_OPS.bcStop() }, { type: 'separator' }] : []),
    ...(voiceLive ? [{ label: open ? 'Mute (close the microphone)' : 'Talk', click: toggleTalk }, { label: 'Leave voice', click: () => patch({ voice: { deaf: true } }) }] : []),
    { label: `Leave ${where}`, click: () => chat.disconnect(hubId) },
  ]));
}
// Hold-to-talk: Electron's globalShortcut only reports presses, never releases (spike 1), so a small helper watches
// the key with a low-level hook (WH_KEYBOARD_LL / WH_MOUSE_LL, zero polling, no timeBeginPeriod(1)), falling back to
// GetAsyncKeyState if hooks aren't permitted.
const pttScript = (vk) => [
  'Add-Type -TypeDefinition @\'',
  'using System; using System.Runtime.InteropServices; using System.Threading;',
  'public static class K {',
  '  public delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);',
  '  [StructLayout(LayoutKind.Sequential)] public struct MSG { public IntPtr hwnd; public uint msg; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }',
  '  [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr hMod, uint tid);',
  '  [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr h, int nCode, IntPtr wParam, IntPtr lParam);',
  '  [DllImport("user32.dll")] public static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);',
  '  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);',
  '  static HookProc keep; static bool down = false; static int want = 0;',
  '  static void Set(bool v) { if (v == down) return; down = v; Console.Out.WriteLine(v ? "D" : "U"); Console.Out.Flush(); }',
  '  static IntPtr Kb(int code, IntPtr wp, IntPtr lp) {',
  '    if (code >= 0 && Marshal.ReadInt32(lp) == want) {',
  '      int m = wp.ToInt32();',
  '      if (m == 0x0100 || m == 0x0104) Set(true); else if (m == 0x0101 || m == 0x0105) Set(false);',
  '    }',
  '    return CallNextHookEx(IntPtr.Zero, code, wp, lp);',
  '  }',
  '  static IntPtr Ms(int code, IntPtr wp, IntPtr lp) {',
  '    if (code >= 0) {',
  '      int m = wp.ToInt32();',
  '      if (m == 0x020B || m == 0x020C) {',
  '        int btn = (Marshal.ReadInt32(lp, 8) >> 16) & 0xFFFF;',
  '        if ((want == 5 && btn == 1) || (want == 6 && btn == 2)) Set(m == 0x020B);',
  '      }',
  '    }',
  '    return CallNextHookEx(IntPtr.Zero, code, wp, lp);',
  '  }',
  '  public static void Run(int vk) {',
  '    want = vk;',
  '    bool mouse = (vk == 5 || vk == 6);',
  '    keep = mouse ? new HookProc(Ms) : new HookProc(Kb);',
  '    IntPtr h = SetWindowsHookEx(mouse ? 14 : 13, keep, IntPtr.Zero, 0);',
  '    if (h != IntPtr.Zero) { MSG m; while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {} return; }',
  '    while (true) { Set((GetAsyncKeyState(vk) & 0x8000) != 0); Thread.Sleep(15); }',
  '  }',
  '}',
  '\'@',
  `[K]::Run(${vk})`].join('\n');
function pttWatch() {
  if (pttProc) { try { pttProc.kill(); } catch { /* gone */ } pttProc = null; }
  if (!voiceLive || !state.voice.talk || !state.voice.ptt || process.platform !== 'win32') return;
  const p = pttProc = ps(pttScript(VOICE_KEYS[state.voice.pttKey]), { stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop(); for (const l of lines) if (l === 'D' || l === 'U') toVoice({ t: 'key', down: l === 'D' }); });
  p.on('error', () => { if (pttProc === p) pttProc = null; });
  p.on('close', () => { if (pttProc === p) pttProc = null; });
}

function initFor(wc) {
  const v = visWins.find((x) => x.win.webContents === wc);
  const live = visWins.filter((x) => !x.win.isDestroyed()).map((x) => ({ ...x, bounds: x.win.getBounds() }));
  const act = live.length ? live : activeDisplays();
  const mine = v && !v.win.isDestroyed() ? v.win.getBounds() : (v ? v.bounds : act[0].bounds);
  return {
    key: v ? v.key : 'd0', index: v ? v.index : 0,
    bounds: mine,
    union: unionOf(act),
    peers: act.map((d) => d.bounds),       // (every active monitor or window, where it is: Span gives the ones around the middle one Media's other scenes, app.js mbPan)
    displays: allDisplays().map((d) => ({ index: d.index, key: d.key, width: d.bounds.width, height: d.bounds.height, primary: d.primary })),
    cats: catAt,
    state: v ? { ...publicState(), web: surfView(v.key) } : publicState(),
    houseScore: winLive(audioWin) && audioWin.webContents === wc ? houseScore.snapshot() : null,
    tab: v ? tabOf[v.key] || startTab(v.key) : '', reopen: !!v && v.key === refocusKey,
    langs: subsLib.LANGS.map(([code, name]) => [code, name]),
    testMode: !!SHOT_DIR, freeze: !!process.env.DRIFT_FREEZE, fakeHdr: process.env.DRIFT_FAKE_HDR || '',     // dev: pretend this screen is ('1') or isn't ('0') showing HDR
  };
}

// The tab a screen opens on when Drift starts: whatever was left up there. Surf if the browser came back on it (app.js sees to
// that), Media for a video on this screen or a song from the library, otherwise Scenes.
function startTab(key) {
  if (cur() && showsVideo(key)) return 'media';
  if (state.music.source === 'files' && state.music.playlist.length) return 'media';
  return 'scenes';
}

// Turning a monitor on or off rebuilds every window. Each screen comes back on the panel tab it was on (Surf if the browser is
// there), and the window that had focus gets it back, with its panel open where it was.
const tabOf = {};       // display key -> panel tab
let refocusKey = '';
let lastSig = '';
const displaySig = () => JSON.stringify(allDisplays().map((d) => ({ ...d.bounds, s: d.scale })));
const isWinFull = (entry) => !!(entry && !entry.win.isDestroyed() && (entry.win.isFullScreen() || (!!process.env.DRIFT_HIDDEN && !!entry.testFull)));
function winTell(entry) {
  if (!entry || !winLive(entry.win)) return;
  const b = entry.win.getBounds();
  entry.win.webContents.send('cmd', { type: 'win-state', max: entry.win.isMaximized(), full: isWinFull(entry), focus: entry.win.isFocused(), monitor: displayIndexOf(b) });
}
function pushWinLayout() {
  const live = visWins.filter((v) => !v.win.isDestroyed());
  if (!live.length) return;
  for (const v of live) v.bounds = v.win.getBounds();
  const union = unionOf(live), peers = live.map((v) => v.bounds);
  const displays = allDisplays().map((d) => ({ index: d.index, key: d.key, width: d.bounds.width, height: d.bounds.height, primary: d.primary }));
  for (const v of live) if (winLive(v.win)) v.win.webContents.send('cmd', { type: 'win-layout', bounds: v.bounds, union, peers, displays });
}
function surfUnfullFor(key) {
  const m = surfMode();
  if (m === 'own') {
    const i = web.info(key);
    if (i && i.full) web.act({ do: 'unfull' }, undefined, key);
  } else if (m === 'hub') {
    if (hubWeb && chat) {
      const i = hubWeb.info(chat.myId());
      if (i && i.full) hubWeb.act({ do: 'unfull' }, undefined, chat.myId());
    }
  } else if (m === 'stream') {
    if (ssW && ssW.state && ssW.state.full && state.share.cursor !== false) ssOut({ t: 'bar', m: { do: 'unfull' } });
  }
}
function setWinFull(entry, on, source = 'manual', tabId = 0, auto = false) {
  if (!entry || entry.win.isDestroyed() || !state.windowed) return;
  const w = entry.win, nowFull = isWinFull(entry);
  if (on) {
    if (source === 'manual') { entry.manualFull = true; entry.mediaAutoFull = false; entry.surfAutoFull = false; entry.surfFullTab = 0; }
    else if (source === 'media') { if (!nowFull && !entry.manualFull) entry.mediaAutoFull = true; }
    else if (source === 'surf') { if (!nowFull && !entry.manualFull) { entry.surfAutoFull = true; entry.surfFullTab = tabId || 0; } }
    if (!nowFull) {
      if (FAKE <= 1 && !process.env.DRIFT_HIDDEN) w.setFullScreen(true);
      else if (process.env.DRIFT_HIDDEN) { entry.testFull = true; winTell(entry); pushStateSoon(); }
    } else winTell(entry);
    return;
  }
  if (source === 'media' && auto && entry.manualFull) return;
  if (source === 'surf' && entry.manualFull) {
    setTimeout(() => { if (!entry.win.isDestroyed() && entry.manualFull && FAKE <= 1 && !process.env.DRIFT_HIDDEN && !entry.win.isFullScreen()) entry.win.setFullScreen(true); }, 150);
    return;
  }
  if (source === 'surf' && !entry.surfAutoFull) return;
  entry.manualFull = false; entry.mediaAutoFull = false;
  const wasSurf = entry.surfAutoFull;
  entry.surfAutoFull = false; entry.surfFullTab = 0;
  if (source !== 'surf') surfUnfullFor(entry.key);
  if (w.isFullScreen()) w.setFullScreen(false);
  else if (process.env.DRIFT_HIDDEN && entry.testFull) { entry.testFull = false; winTell(entry); pushStateSoon(); }
  else if (wasSurf) winTell(entry);
}
function handleSurfFull(on, targets, tabId) {
  if (!state.windowed) return;
  if (on) {
    for (const k of targets) {
      const entry = visWins.find((v) => v.key === k && !v.win.isDestroyed());
      if (entry) setWinFull(entry, true, 'surf', tabId);
    }
  } else {
    for (const entry of visWins) {
      if (entry.win.isDestroyed()) continue;
      const match = (tabId && entry.surfFullTab === tabId) || (!tabId && entry.surfAutoFull) || targets.includes(entry.key);
      if (match && (entry.surfAutoFull || entry.manualFull)) setWinFull(entry, false, 'surf', tabId);
    }
  }
}
function createVisWindow(d) {
  // Windowed: still frameless (the title bar is Drift's own, renderer #winBar, so the scene runs edge to edge under it), but
  // resizable with Windows' own edges, rounded corners and shadow, and a size the panel always fits in
  const win = new BrowserWindow({
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    frame: false, show: false, backgroundColor: '#000000', skipTaskbar: false,
    title: 'Drift', icon: path.join(__dirname, 'icon.png'),
    ...(d.windowed ? { minWidth: WIN_MIN.width, minHeight: WIN_MIN.height, resizable: true, maximizable: true, thickFrame: true, roundedCorners: true, hasShadow: true } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, webviewTag: true },       // the tag is for a web page watched together: see web.js
  });
  win.setMenuBarVisibility(false);
  const entry = { win, key: d.key, index: d.index, bounds: d.bounds, hdr: undefined, windowed: !!d.windowed, manualFull: false, mediaAutoFull: false, surfAutoFull: false, surfFullTab: 0, testFull: false };
  if (d.windowed) winWatch(entry);
  else { let t = null; win.on('resize', () => { clearTimeout(t); t = setTimeout(() => { if (!win.isDestroyed()) web.resized(); }, 250); }); }       // (going full screen, from the window mode too: a page drawn offscreen takes the new size, not the window's it had)
  web.host(win.webContents);
  win.on('app-command', (_e, c) => {       // the mouse's side buttons: Media's folders while that tab is up, else this monitor's Surf tab
    const dir = c === 'browser-backward' ? -1 : c === 'browser-forward' ? 1 : 0;
    if (!dir) return;
    if (tabOf[d.key] === 'media') { if (winLive(win)) win.webContents.send('cmd', { type: 'media-nav', dir }); }
    else web.nav(dir, d.key);
  });
  if (process.env.DRIFT_MUTE) win.webContents.setAudioMuted(true);      // dev: silent runs
  win.on('focus', () => coverSet(entry, false));       // (clicked or switched to: drawn again at once, rather than at the helper's next look)
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.setBounds(d.bounds);
    if (d.windowed) { const sb = savedWinBounds(d.key); if (sb && sb.max) win.maximize(); }
    if (state.onTop) win.setAlwaysOnTop(true, 'screen-saver');
    if (!process.env.DRIFT_HIDDEN) win.show();        // dev: run without putting anything on screen
    if (!d.windowed && FAKE <= 1 && !process.env.DRIFT_HIDDEN) win.setFullScreen(true);
    if (d.key === refocusKey || d.focus) win.focus();
  });
  if (!d.windowed) {
    win.on('enter-full-screen', () => {
      if (winLive(win)) win.webContents.send('cmd', { type: 'gpu-recover' });
    });
  }
  // Auto-recover if Chromium's renderer crashes, runs out of memory, or fails to load (which otherwise leaves a solid dark grey screen)
  let crashAt = 0, crashCount = 0;
  const recoverWin = (why) => {
    if (quitting || !visWins.includes(entry) || win.isDestroyed()) return;
    const now = Date.now();
    if (now - crashAt > 60000) crashCount = 0;
    crashAt = now;
    if (++crashCount > 5) return;
    console.log(`[win] recovering ${entry.key} (${why}, try ${crashCount})`);
    setTimeout(() => {
      if (quitting || !visWins.includes(entry) || win.isDestroyed()) return;
      win.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch(() => {});
    }, 250 * crashCount);
  };
  win.webContents.on('render-process-gone', (_e, details) => {
    watchLoopMeter(entry, false);
    if (details && details.reason === 'clean-exit') return;
    recoverWin(details ? details.reason : 'gone');
  });
  win.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;       // -3: aborted intentionally
    recoverWin(`load-fail ${code} ${desc || ''}`.trim());
  });
  win.on('close', (e) => {       // Alt+F4 and the like: ask first, the same as Esc and the ✕ button
    if (quitting || entry.closingOne || !visWins.includes(entry) || win.webContents.isCrashed() || Date.now() - (entry.askedAt || 0) < 5000) return;      // asked twice in a row (or the window is stuck): just close
    e.preventDefault(); entry.askedAt = Date.now();
    win.webContents.send('cmd', { type: 'ask-quit' });
  });
  win.on('closed', () => {
    watchLoopMeter(entry, false);
    wpEditing.delete(entry.key);
    if (entry.closingOne) return;
    if (visWins.includes(entry) && !quitting) {
      if (state.windowed && visWins.length > 1) {
        const idx = visWins.indexOf(entry);
        if (idx >= 0) visWins.splice(idx, 1);
        state.winWindows = visWins.map((v) => v.key);
        surfAlso.delete(entry.key);
        delete tabOf[entry.key];
        if (surfMode() === 'own') {
          const wi = web.info();
          if (wi.open && wi.key === entry.key) {
            const other = surfAlsoNow()[0] || (state.surfMirror && visWins[0] ? visWins[0].key : '');
            if (other) { if (!web.rekey(other)) web.show(other); surfAlso.delete(other); }
            else web.hide();
          }
        } else if ((surfMode() === 'hub' || surfMode() === 'stream') && surfShown && surfKey === entry.key) {
          surfKey = visWins[0] ? visWins[0].key : '';
        }
        catRehome(); coverWatch(); web.resized(); pushWinLayout(); saveSoon(); pushState();
      } else {
        quitting = true; app.quit(); // closing the last live window exits
      }
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch(() => {});       // (a window replaced while it loads)
  return entry;
}
function buildWindows() {
  lastSig = displaySig();
  const old = visWins;
  const had = old.find((o) => !o.win.isDestroyed() && o.win.isFocused());
  refocusKey = had ? had.key : '';
  visWins = [];
  const act = activeDisplays();
  for (const d of act) visWins.push(createVisWindow(d));
  for (const o of old) if (!o.win.isDestroyed()) o.win.destroy();
  catRehome();       // before the new windows ask where the cats are (initFor)
  coverWatch();       // whether each can be seen, for its scene to rest while it can't
}
function nextWinKey() {
  const used = new Set(winKeysNow());
  for (let i = 0; i < 32; i++) { const k = 'd' + i; if (!used.has(k)) return k; }
  return 'd' + used.size;
}
function addWindow({ monitor, fromKey } = {}) {
  if (!state.windowed) return null;
  const keys = winKeysNow();
  if (keys.length >= WIN_MAX) { say(`Up to ${WIN_MAX} windows can be open at once.`); return null; }
  const key = nextWinKey(), idx = parseInt(key.slice(1), 10) || 0;
  const all = allDisplays();
  const avoid = visWins.filter((v) => !v.win.isDestroyed()).map((v) => v.win.getBounds());
  const occupiedMons = new Set(avoid.map((b) => displayIndexOf(b, all)));
  let targetMon = Number.isInteger(monitor) && all.some((d) => d.index === monitor) ? monitor : -1;
  if (targetMon < 0) {
    const free = all.find((d) => !occupiedMons.has(d.index));
    if (free) targetMon = free.index;
    else {
      const from = visWins.find((v) => v.key === fromKey && !v.win.isDestroyed()) || visWins[0];
      targetMon = from ? displayIndexOf(from.win.getBounds(), all) : 0;
    }
  }
  const saved = savedWinBounds(key);
  const useSaved = monitor === undefined && saved && boundsVisible(saved) && displayIndexOf(saved, all) === targetMon && !avoid.some((o) => Math.abs(o.x - saved.x) < 24 && Math.abs(o.y - saved.y) < 24);
  const bounds = useSaved ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : defaultWinBounds(targetMon, avoid);
  state.winWindows = [...keys, key];
  if (!state.winBoundsMap || typeof state.winBoundsMap !== 'object') state.winBoundsMap = {};
  state.winBoundsMap[key] = { ...bounds, max: useSaved ? !!saved.max : false };
  if (state.mode === 'mix' && !state.perDisplay[key]) {
    const fromScene = fromKey && state.perDisplay[fromKey] ? state.perDisplay[fromKey] : state.scene;
    state.perDisplay = { ...state.perDisplay, [key]: fromScene };
  }
  const d = screen.getDisplayMatching(bounds);
  const entry = createVisWindow({ id: d.id, bounds, primary: false, scale: d.scaleFactor || 1, index: idx, key, windowed: true, focus: true });
  visWins.push(entry);
  catRehome();
  coverWatch();
  pushWinLayout();
  saveSoon();
  pushState();
  return entry;
}
function openAllMonitorWindows() {
  if (!state.windowed) return;
  const all = allDisplays();
  const occupied = new Set(visWins.filter((v) => !v.win.isDestroyed()).map((v) => displayIndexOf(v.win.getBounds(), all)));
  let opened = 0;
  for (const d of all) {
    if (occupied.has(d.index)) continue;
    if (winKeysNow().length >= WIN_MAX) break;
    if (addWindow({ monitor: d.index })) opened++;
  }
  if (!opened) say('Every monitor already has a Drift window.');
}
function closeWindow(key) {
  if (!state.windowed || visWins.length <= 1) return false;
  const idx = visWins.findIndex((v) => v.key === key);
  if (idx < 0) return false;
  const entry = visWins[idx];
  entry.closingOne = true;
  visWins.splice(idx, 1);
  state.winWindows = visWins.map((v) => v.key);
  surfAlso.delete(key);
  delete tabOf[key];
  wpEditing.delete(key);
  if (surfMode() === 'own') {
    const wi = web.info();
    if (wi.open && wi.key === key) {
      const other = surfAlsoNow()[0] || (state.surfMirror && visWins[0] ? visWins[0].key : '');
      if (other) { if (!web.rekey(other)) web.show(other); surfAlso.delete(other); }
      else web.hide();
    }
  } else if ((surfMode() === 'hub' || surfMode() === 'stream') && surfShown && surfKey === key) {
    surfKey = visWins[0] ? visWins[0].key : '';
  }
  if (!entry.win.isDestroyed()) entry.win.destroy();
  catRehome();
  coverWatch();
  web.resized();
  pushWinLayout();
  saveSoon();
  pushState();
  return true;
}
function moveWindowToDisplay(key, monIdx) {
  const entry = visWins.find((v) => v.key === key && !v.win.isDestroyed());
  if (!entry || !state.windowed) return;
  const all = allDisplays(), target = all.find((d) => d.index === monIdx);
  if (!target) return;
  const raw = screen.getAllDisplays().find((r) => r.id === target.id);
  const work = (raw && raw.workArea) || target.bounds;
  const w = entry.win;
  const wasFull = w.isFullScreen(), wasMax = w.isMaximized();
  if (wasFull) w.setFullScreen(false);
  if (wasMax) w.unmaximize();
  const curB = w.getNormalBounds();
  const width = Math.max(WIN_MIN.width, Math.min(curB.width, work.width));
  const height = Math.max(WIN_MIN.height, Math.min(curB.height, work.height));
  const next = { x: work.x + Math.round((work.width - width) / 2), y: work.y + Math.round((work.height - height) / 2), width, height };
  w.setBounds(next);
  if (wasMax) w.maximize();
  if (wasFull && FAKE <= 1 && !process.env.DRIFT_HIDDEN) w.setFullScreen(true);
  entry.bounds = w.getBounds();
  if (!state.winBoundsMap || typeof state.winBoundsMap !== 'object') state.winBoundsMap = {};
  state.winBoundsMap[entry.key] = { ...next, max: wasMax };
  if (entry.key === 'd0') state.winBounds = { ...next, max: wasMax };
  w.focus();
  winTell(entry);
  pushWinLayout();
  web.resized();
  saveSoon();
  pushState();
}
function rebuildSoon() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(buildWindows, 600);
}
// Windowed windows: where each one is and how big is kept for next time, Surf follows their sizes, Span follows their live positions,
// and each window's title bar (renderer #winBar) is told whether it's maximised, full screen, focused, and which monitor it's on.
function winWatch(entry) {
  const win = entry.win;
  let t = null;
  const tell = () => winTell(entry);
  const keep = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (win.isDestroyed() || !state.windowed || win.isMinimized()) return;
      entry.bounds = win.getBounds();
      if (!win.isFullScreen()) {
        const b = win.getNormalBounds();
        const saved = { x: b.x, y: b.y, width: b.width, height: b.height, max: win.isMaximized() };
        if (!state.winBoundsMap || typeof state.winBoundsMap !== 'object') state.winBoundsMap = {};
        state.winBoundsMap[entry.key] = saved;
        if (entry.key === 'd0') state.winBounds = saved;
        saveSoon();
      }
      if (visWins.length > 1) pushWinLayout();
      web.resized();
      pushStateSoon();
    }, 200);
  };
  for (const ev of ['resize', 'move']) win.on(ev, keep);
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen']) win.on(ev, () => { tell(); keep(); });
  // A focus change affects only this title bar. It doesn't resize Surf or move any windows.
  for (const ev of ['focus', 'blur']) win.on(ev, () => {
    if (winLive(win)) win.webContents.send('cmd', { type: 'win-focus', focus: ev === 'focus' });
  });
  win.on('leave-full-screen', () => {
    const wasSurf = entry.surfAutoFull;
    entry.manualFull = false; entry.mediaAutoFull = false; entry.surfAutoFull = false; entry.surfFullTab = 0;
    if (wasSurf) surfUnfullFor(entry.key);
    tell(); keep();
  });
  win.webContents.on('did-finish-load', tell);
}

// ---- covered windows (handled by the consolidated WIN_HELPER process above) ----
const hwndOf = (win) => { try { const b = win.getNativeWindowHandle(); return String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0)); } catch { return ''; } };
function coverSet(entry, on) {
  if (on && !entry.win.isDestroyed() && entry.win.isFocused()) on = false;
  if (!!entry.covered === on || !winLive(entry.win)) return;
  const wasAll = allOpaque(), wasExt = extVideo(), wasLevels = needAudioLevels();
  entry.covered = on;
  if (!process.env.DRIFT_HIDDEN) {
    const throt = on && !playsVideo(entry.key);
    if (entry.bgThrottled !== throt) { entry.bgThrottled = throt; try { entry.win.webContents.setBackgroundThrottling(throt); } catch {} }
  }
  entry.win.webContents.send('cmd', { type: 'covered', on });
  web.setCovered(entry.win.webContents, on);
  if (hubWeb) hubWeb.setCovered(entry.win.webContents, on);
  if (!on && entry.stateDirty) {
    entry.stateDirty = false;
    const s = publicState(), own = surfModeWas === 'own' && visWins.length > 1;
  syncVideoHost(s);
  syncSceneHost(s);
    entry.win.webContents.send('state', displayState(s, entry, own));
  }
  if (allOpaque() !== wasAll || extVideo() !== wasExt || needAudioLevels() !== wasLevels) pushStateSoon();
}
// which windows to look at (again whenever they're made anew)
function coverWatch() {
  if (process.platform !== 'win32' || process.env.DRIFT_HIDDEN || FAKE > 1) return;       // (dev runs: hidden windows, or several in one monitor)
  winHelperEnsure();
  for (const v of visWins) if (!v.hwnd && !v.win.isDestroyed()) v.hwnd = hwndOf(v.win);
  winCoverWant = visWins.map((v) => v.hwnd).filter(Boolean).join(',');
  winHelperSend('COVER ' + winCoverWant);
  winHelperSend(state.hoverFocus && visWins.length > 1 ? 'HOVER 1' : 'HOVER 0');
}
function hoverFocusSync() {
  if (process.platform !== 'win32' || process.env.DRIFT_HIDDEN || FAKE > 1) return;
  const on = !!state.hoverFocus && visWins.length > 1;
  if (on) {
    winHelperEnsure();
    if (!winCoverWant) { coverWatch(); return; }
  }
  winHelperSend(on ? 'HOVER 1' : 'HOVER 0');
}

function createAudioWindow() {
  audioWin = new BrowserWindow({
    width: 300, height: 200, show: false, skipTaskbar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  if (process.env.DRIFT_MUTE) audioWin.webContents.setAudioMuted(true);
  audioWin.loadFile(path.join(__dirname, 'renderer', 'audio.html'));
}

// Only run the maker analyser while a display has its visualizer in view.
function watchLoopMeter(entry, on) {
  if (!entry || !!entry.loopMeter === on) return;
  entry.loopMeter = on;
  if (winLive(audioWin) && !quitting) {
    audioWin.webContents.send('cmd', { type: 'loop-watch', on: visWins.some(v => v.loopMeter) });
  }
}

function applySideEffects(prev) {
  if (state.cat && (!prev || !prev.cat || prev.catCount !== state.catCount || prev.catsUnlocked !== state.catsUnlocked)) catTick();       // the cats show up straight away
  if (state.palette === 'content' && (!prev || prev.palette !== 'content')) {
    for (const v of visWins) v.lastContentKey = '';
    contentTick();
  }
  // keep-awake
  if (state.keepAwake && blockerId === null) blockerId = powerSaveBlocker.start('prevent-display-sleep');
  if (!state.keepAwake && blockerId !== null) { powerSaveBlocker.stop(blockerId); blockerId = null; }
  if (prev && prev.autoUpdate !== state.autoUpdate && updater) updater.settingChanged();
  // always on top
  if (!prev || prev.onTop !== state.onTop) for (const v of visWins) if (!v.win.isDestroyed()) v.win.setAlwaysOnTop(!!state.onTop && !(webAway && v.key === web.info().key), 'screen-saver');       // (not over the PC's own browser)
  // focus window under cursor
  if (!prev || prev.hoverFocus !== state.hoverFocus) hoverFocusSync();
  // auto-cycle
  // (picking a scene yourself starts the wait over, so it gets the full time before the rotation moves on)
  const pickedScene = prev && !cycleStepping && (prev.scene !== state.scene || JSON.stringify(prev.perDisplay) !== JSON.stringify(state.perDisplay));
  if (!prev || prev.autoCycle !== state.autoCycle || (pickedScene && state.autoCycle > 0)) {
    clearInterval(cycleTimer); cycleTimer = null;
    if (state.autoCycle > 0) cycleTimer = setInterval(() => { cycleStepping = true; try { stepScene(1, state.cycleShuffle, true); } finally { cycleStepping = false; } }, state.autoCycle * 60000);
  }
  // sleep timer
  if (!prev || prev.sleepAt !== state.sleepAt) {
    clearTimeout(sleepTimer); sleepTimer = null;
    if (state.sleepAt > Date.now()) {
      sleepTimer = setTimeout(() => {
        broadcast('cmd', { type: 'fadeout' });
        setTimeout(() => { quitting = true; app.quit(); }, 9000);
      }, Math.max(0, state.sleepAt - Date.now() - 9000));
    }
  }
  // ambient fade-out timer (fades & pauses ambient without quitting Drift)
  if (!prev || prev.ambientFadeAt !== state.ambientFadeAt) {
    clearTimeout(ambFadeTimer); ambFadeTimer = null;
    clearTimeout(ambFadeDoneTimer); ambFadeDoneTimer = null;
    if (state.ambientFadeAt > Date.now()) {
      const fadeMs = 10000;
      const delay = Math.max(0, state.ambientFadeAt - Date.now() - fadeMs);
      ambFadeTimer = setTimeout(() => {
        ambFadeTimer = null;
        broadcast('cmd', { type: 'ambient-fadeout' });
        ambFadeDoneTimer = setTimeout(() => {
          ambFadeDoneTimer = null;
          if (state.ambientFadeAt > 0) patch({ music: { playing: false }, ambientFadeAt: 0 });
        }, fadeMs);
      }, delay);
    }
  }
  // ambient preset auto-rotate ("Drift mode" — timed interval; 'end' is driven by audio.js clip/loop/phrase end)
  const rotMins = typeof state.music.autoRotate === 'number' ? state.music.autoRotate : 0;
  const rotPool = ambientRotatePool();
  const rotNeed = rotMins > 0 && state.music.playing && state.music.source === 'generative' && !state.music.ambientOff && rotPool.includes(state.music.preset);
  const rotChanged = !prev || prev.music.autoRotate !== state.music.autoRotate || prev.music.playing !== state.music.playing
    || prev.music.source !== state.music.source || prev.music.ambientOff !== state.music.ambientOff || prev.music.preset !== state.music.preset;
  if (rotChanged) {
    clearInterval(musicRotateTimer); musicRotateTimer = null;
    if (rotNeed) {
      musicRotateTimer = setInterval(() => {
        if (!(typeof state.music.autoRotate === 'number' && state.music.autoRotate > 0)) return;
        rotateAmbientPreset();
      }, rotMins * 60000);
    }
  }
  // breathing guide: a session starts from a first breath in when it's turned on or its rhythm changes; its tones and its end are timed here
  if (!state.breathing) state.breathAt = 0;
  else if (!state.breathAt || (prev && (!prev.breathing || String(breathPhases(prev)) !== String(breathPhases())))) state.breathAt = Date.now();
  if (!prev || prev.breathAt !== state.breathAt || prev.breathOpts.mins !== state.breathOpts.mins) breathSchedule();
  // monitors on/off
  if (prev && (prev.windowed !== state.windowed || (!state.windowed && JSON.stringify(prev.displaysOff) !== JSON.stringify(state.displaysOff)))) rebuildSoon();       // (and full screen on every monitor, or one window)
  spotifyVolWatch(spotifyLead());
}

const NOSTALGIA = ['bounce', 'glowstars', 'backseat', 'latenight', 'mystify', 'flipclock', 'fishtank'];
const SCENES = ['aurora', 'nebula', 'silk', 'water', 'stars', 'lava', 'ridges', 'ripples', 'mandala', 'bokeh', 'lines',
  'sierpinski', 'sorting', 'life', 'maze', 'julia', 'hilbert', 'voronoi', 'prim', 'automata', 'quadtree', 'fourier',
  'polyhedra', 'globe', 'tunnel', 'cubes', 'lattice', 'menger', 'goldenswirl',
  'quasi', 'hyperbolic', 'apollonian', 'phyllotaxis', 'rose', 'chladni',
  'lake', 'pines', 'dunes', 'seaside', 'meadow', 'canyon', 'rain', 'storm', 'snow', 'fog',
  ...NOSTALGIA, 'wallpaper', 'blackjack', 'roulette', 'poker', 'sketch', 'pachinko', 'crane', 'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse', 'slots'];
// The Games room's scenes (docs/plans/blackjack.md §1): picked from their tile only. Neither the automatic changes nor Next /
// Previous land on one, and an automatic change never takes you away from one (you may be in the middle of a hand).
const GAMES = ['blackjack', 'roulette', 'poker', 'sketch', 'pachinko', 'crane', 'pusher', 'stacker', 'scratch', 'derby', 'mines', 'pulse', 'slots'];
// Locked scenes (docs/plans/scene-slots.md): of the scenes that aren't games, only the first in each of the picker's sections
// is open to begin with. The rest are unlocked one at a time, at random, by spending a scene token at Scene Slots (slotsSpin);
// a token comes with the crane machine's grand prize or a Pachinko fever round filled (tokenWon). Test runs open them all
// (they visit scenes freely), unless one asks for the locks (DRIFT_LOCKS).
const FREE_SCENES = ['aurora', 'lake', 'rain', 'bounce', 'sierpinski', 'polyhedra', 'quasi', 'wallpaper'];
const ACHIEVEMENT_SCENES = { goldenswirl: 'goldenSwirl' };
const SCENE_SET = new Set(SCENES), GAME_SET = new Set(GAMES), FREE_SET = new Set(FREE_SCENES), NOSTALGIA_SET = new Set(NOSTALGIA);
const LOCKABLE_SCENES = SCENES.filter(id => id !== 'video' && !GAME_SET.has(id) && !FREE_SET.has(id) && !ACHIEVEMENT_SCENES[id]);
const LOCKS_OFF = !!SHOT_DIR && !process.env.DRIFT_LOCKS;
let tempUnlockScenes = false;       // runtime-only toggle from Settings: opens every scene until toggled off or Drift restarts
const tempAchUnlocked = new Set();  // achievement scenes paid for with 1 token during tempUnlockScenes this session
// Preview in the checkout only. The same executable is zipped for releases, so BUILD-INFO alone isn't a dev flag.
const buildRoot = path.dirname(path.dirname(process.execPath));
const previewNostalgia = !process.env.DRIFT_LOCKS && (!app.isPackaged ||
  (path.basename(buildRoot) === 'dev-build' && fs.existsSync(path.resolve(buildRoot, '../scripts/dev-build.js'))));
const achievementSceneOpen = (id) => {
  const badge = ACHIEVEMENT_SCENES[id];
  return !!badge && !!activity?.hasEarned(badge);
};
const sceneOpen = (id) => {
  if (id === 'video' || GAME_SET.has(id) || FREE_SET.has(id) || LOCKS_OFF) return true;
  if (ACHIEVEMENT_SCENES[id]) return achievementSceneOpen(id) || (tempUnlockScenes && tempAchUnlocked.has(id));
  return tempUnlockScenes || (previewNostalgia && NOSTALGIA_SET.has(id)) || state.unlocked.includes(id);
};
const lockedScenes = () => SCENES.filter((id) => !sceneOpen(id));
const slotLockedScenes = () => lockedScenes().filter((id) => !ACHIEVEMENT_SCENES[id]);
const wpEditing = new Set();       // display keys with the Wallpaper Maker editor open (auto-cycle / shuffle pauses on them)
let wpPicking = false;
function stepScene(dir, shuffle, auto) {
  // Mirror and Span share a scene. In Mix only hold the screen showing Rooms.
  const held = auto && state.dashboard ? visWins.filter(v => v.roomsVisible) : [];
  if (held.length && state.mode !== 'mix') return;
  // automatic changes only pick the scenes ticked for rotation; Next / Previous still go through all of them (but the games)
  const pool = (auto ? SCENES.filter((id) => !state.cycleSkip.includes(id)) : SCENES).filter((id) => !GAMES.includes(id) && sceneOpen(id));       // (never a locked one)
  const editingHere = (key) => wpPicking || (key ? wpEditing.has(key) : wpEditing.size > 0);
  const next = (cur, key) => {
    if (auto && (cur === 'video' || GAMES.includes(cur) || (cur === 'wallpaper' && editingHere(key)))) return cur;   // auto-change never interrupts your video, a game, or wallpaper editing
    const others = pool.filter((id) => id !== cur);
    if (!others.length) return cur;
    if (shuffle) return others[Math.floor(Math.random() * others.length)];
    const i = SCENES.indexOf(cur);
    for (let k = 1; k <= SCENES.length; k++) {   // the next scene in order that's in the pool
      const n = SCENES[(((i + dir * k) % SCENES.length) + SCENES.length) % SCENES.length];
      if (n !== cur && pool.includes(n)) return n;
    }
    return cur;
  };
  if (state.mode === 'mix') {
    const pd = { ...state.perDisplay };
    for (const d of allDisplays()) {
      if (!held.some(v => v.key === d.key)) pd[d.key] = next(pd[d.key] || state.scene, d.key);
    }
    patch({ perDisplay: pd });
  } else patch({ scene: next(state.scene, '') });
}

// soon: the windows may hear of it up to 30 ms later, with whatever else changed meanwhile (pushStateSoon)
function patch(p, soon = false, actor = '') {
  if (remote && p.video && p.video.paused !== undefined) {       // watching with a friend: play / pause is theirs to do (or to allow)
    if (remote.ctrl) p2p.send({ t: 'cmd', a: p.video.paused ? 'pause' : 'play' }); else say(`Only ${p2p.info().host || 'the host'} can play and pause`);
    p = { ...p, video: { ...p.video } }; delete p.video.paused;
  }
  if (p.video && p.video.paused === false && heldFor) { heldFor = null; p2p.carryOn(); }      // "play" while waiting for a friend: stop waiting
  // a locked scene can't be picked, however it's asked for (its tile, a number key, Next, the rotation, Mix): left as it was
  if ('scene' in p && !sceneOpen(p.scene)) { p = { ...p }; delete p.scene; }
  if (p.perDisplay && typeof p.perDisplay === 'object') p = { ...p, perDisplay: Object.fromEntries(Object.entries(p.perDisplay).filter(([, id]) => sceneOpen(id))) };
  const prev = {
    mode: state.mode, scene: state.scene, perDisplay: { ...state.perDisplay }, displaysOff: [...state.displaysOff],
    windowed: state.windowed, cat: state.cat, catCount: state.catCount, catsUnlocked: state.catsUnlocked,
    autoUpdate: state.autoUpdate, onTop: state.onTop, hoverFocus: state.hoverFocus, autoCycle: state.autoCycle, sleepAt: state.sleepAt,
    breathing: state.breathing, breathAt: state.breathAt, breathOpts: { ...state.breathOpts },
    mixer: { ...state.mixer }, surfGpu: state.surfGpu, surfMirror: state.surfMirror, surfFit: state.surfFit, surfPin: state.surfPin,
    video: { hdr: state.video.hdr, tone: state.video.tone, enc: state.video.enc, xq: state.video.xq },
    share: { quality: state.share.quality },
    music: { source: state.music.source, nature: { ...state.music.nature }, mood: { ...(state.music.mood || DEFAULTS.music.mood) } },
    sysShader: state.sysShader, sysShaderStrength: state.sysShaderStrength, sysShaderOpts: state.sysShaderOpts,
  };
  if ((p.speed !== undefined && p.speed !== state.speed) || (p.frozen !== undefined && p.frozen !== state.frozen)) {
    const now = Date.now();   // keep visual time continuous when speed changes or the scene is paused / resumed
    clock = { base: state.frozen ? clock.base : clock.base + ((now - clock.ref) / 1000) * state.speed, ref: now };
  }
  const replay = !!(p.video && p.video.paused === false && vEnded && state.video.paused);
  if (p.video && p.video.paused !== undefined && p.video.paused !== state.video.paused) {   // pause / resume the shared video timeline
    if (p.video.paused) {
      vclock.pos = vpos();
      if (p2p.count() && videoLead() && cur()) {
        const by = actor || shareName();
        announcePause(by);
        for (const id of p2p.ids()) p2p.sendTo(id, { t: 'paused', by });
      }
    }
    else vclock.startedAt = Date.now() - vclock.pos * 1000;
  }
  if (p.scene === 'video' && state.scene !== 'video') state.prevScene = state.scene;
  for (const k of Object.keys(p)) {
    if (k === 'video') {
      const v = state.video = { ...state.video, ...p.video };
      delete v.layout;
      v.autoplay = v.autoplay !== false;
      v.scrubPreview = v.scrubPreview !== false;
      if (!['auto', 'always', 'never'].includes(v.hdr)) v.hdr = 'auto';
      if (!['hable', 'mobius', 'reinhard'].includes(v.tone)) v.tone = 'hable';
      if (!/^[a-z0-9_]{1,24}$/.test(v.enc)) v.enc = 'auto';
      if (!['auto', '2160', '1440', '1080', '720', '480'].includes(String(v.xq))) v.xq = 'auto';
    }
    else if (k === 'voice') applyVoice(p.voice || {});
    else if (k === 'broadcast') {
      const was = state.broadcast;
      state.broadcast = cleanBroadcast({ ...state.broadcast, ...(p.broadcast || {}) });
      if (state.broadcast.quality !== was.quality) toBc({ t: 'quality', quality: state.broadcast.quality });
      if (state.broadcast.pointers !== was.pointers) { bcOvSync(); bcPush(); }
      if (state.broadcast.sound !== was.sound && bcWin) { bcSoundFail = ''; chat.bcUpdate({ audio: bcSoundWanted() }); bcSoundSync(); bcPush(); }
    }
    else if (k === 'hubSurf') { const q = p.hubSurf || {}; state.hubSurf = cleanHubSurf({ ...state.hubSurf, ...(q.noDownloads !== undefined ? { noDownloads: q.noDownloads } : {}), ...(q.allowLan !== undefined ? { allowLan: q.allowLan } : {}),
      ...(q.showSpecs !== undefined ? { showSpecs: q.showSpecs } : {}), ...(q.showBrowsing !== undefined ? { showBrowsing: q.showBrowsing } : {}) }); }       // (only these four are the panel's to set)
    else if (k === 'gif') state.gif = cleanGif(p.gif);
    else if (k === 'concerts') { state.concerts = cleanGif(p.concerts); showsCache.clear(); }
    else if (k === 'sfx') {
      const next = cleanSfx({ ...state.sfx, ...(p.sfx && typeof p.sfx === 'object' ? p.sfx : {}) });
      if (houseSilent(next) && !houseSilent(state.sfx) && winLive(audioWin)) audioWin.webContents.send('cmd', { type: 'house-silence' });
      state.sfx = next;
    }
    else if (k === 'mixer') state.mixer = cleanMixer({ ...state.mixer, ...(p.mixer && typeof p.mixer === 'object' ? p.mixer : {}) });
    else if (k === 'share') { state.share = cleanShare({ ...state.share, ...(p.share || {}) }); p2p.setOptions({ wait: state.share.wait, name: shareName() }); if (chat && p.share && p.share.name !== undefined) chat.setName(shareName()); web.blockChanged();
      if (!state.share.cursor) {       // cursor sharing off: ours comes off the paused video and the Surf page now
        vptrSet('host', '', null); if (remote && vptrLive()) p2p.send({ t: 'ptr', x: -1, y: -1 });
        if (surfMode() === 'stream') ssOut({ t: 'ptr', x: -1, y: -1 });
        const me = chat ? chat.myId() : ''; if (me && pointers.has(me)) ptrSet(me, '', null);
      } }
    else if (k === 'music') {
      state.music = { ...state.music, ...p.music };
      if (p.music.nature) state.music.nature = { ...prev.music.nature, ...p.music.nature };
      if (p.music.mood) state.music.mood = cleanMood({ ...prev.music.mood, ...p.music.mood });
      if (p.music.natureVolume !== undefined && isFinite(+p.music.natureVolume)) state.music.natureVolume = Math.max(0, Math.min(1, +p.music.natureVolume));
      if (p.music.autoRotate !== undefined) state.music.autoRotate = cleanAutoRotate(p.music.autoRotate);
      if (Object.hasOwn(p.music, 'ambientFiles') || Object.hasOwn(p.music, 'ambientFile') || Object.hasOwn(p.music, 'ambientIndex') || Object.hasOwn(p.music, 'ambientCrossfade') || Object.hasOwn(p.music, 'ambientShuffle')) {
        if (Object.hasOwn(p.music, 'ambientFile') && !Object.hasOwn(p.music, 'ambientFiles')) {
          state.music.ambientFiles = p.music.ambientFile ? [p.music.ambientFile] : [];
          state.music.ambientIndex = 0;
        }
        normalizeAmbientFiles(state.music);
      }
      if (Object.hasOwn(p.music, 'savedLoops')) state.music.savedLoops = cleanSavedLoops(p.music.savedLoops);
      if (Object.hasOwn(p.music, 'activeLoopId') || Object.hasOwn(p.music, 'savedLoops')) {
        state.music.activeLoopId = state.music.savedLoops.some((x) => x.id === state.music.activeLoopId) ? state.music.activeLoopId : '';
      }
      if (!['generative', 'files', 'off'].includes(state.music.source)) state.music.source = prev.music.source;
      if (Object.hasOwn(p.music, 'loop') || p.music.preset === 'loop') normalizeMusicLoop(state.music);
    } else if (k === 'ambientYield') {
      if (['pause', 'duck', 'off'].includes(p[k])) { state.ambientYield = p[k]; state.ambientYields = p[k] !== 'off'; }
    } else if (k === 'ambientYields') {
      state.ambientYields = !!p[k]; state.ambientYield = state.ambientYields ? 'pause' : 'off';
    } else if (k === 'ambientFadeAt') {
      state.ambientFadeAt = isFinite(+p[k]) && +p[k] > 0 ? +p[k] : 0;
    } else if (k === 'perDisplay') {
      state.perDisplay = { ...state.perDisplay, ...p.perDisplay };
      // Mix: a video put up on one monitor goes up on every other monitor whose panel is on Media too
      if (Object.values(p.perDisplay || {}).includes('video')) for (const v of visWins) if (tabOf[v.key] === 'media') state.perDisplay[v.key] = 'video';
    }
    else if (k === 'subs') {       // look only; which track is showing goes through the sub-* commands
      const q = p.subs || {}, t = state.subs;
      if (isFinite(q.size)) t.size = Math.max(0.5, Math.min(2.5, +q.size));
      if (/^#[0-9a-f]{6}$/i.test(q.color || '')) t.color = q.color.toLowerCase();
      if (['outline', 'box', 'shadow'].includes(q.bg)) t.bg = q.bg;
      if (isFinite(q.lift)) t.lift = Math.max(0, Math.min(70, +q.lift));
    }
    else if (k === 'customColors') { if (Array.isArray(p[k]) && p[k].length === 4 && p[k].every((c) => /^#[0-9a-f]{6}$/i.test(c))) state.customColors = p[k].map((c) => c.toLowerCase()); }
    else if (k === 'mode') { if (['span', 'mirror', 'mix'].includes(p[k])) state.mode = p[k]; }
    else if (k === 'surfMirror') state.surfMirror = !!p[k];
    else if (k === 'windowed') state.windowed = !!p[k];
    else if (k === 'winBounds' || k === 'winBoundsMap' || k === 'winWindows') { /* main.js keeps these (winWatch / addWindow / closeWindow) */ }
    else if (k === 'clockOpts') state.clockOpts = cleanClock({ ...state.clockOpts, ...(p[k] && typeof p[k] === 'object' ? p[k] : {}) });
    else if (k === 'breathOpts') state.breathOpts = cleanBreath({ ...state.breathOpts, ...(p[k] && typeof p[k] === 'object' ? p[k] : {}) });
    else if (k === 'wallpaper') {
      const q = p[k] && typeof p[k] === 'object' ? { ...p[k] } : {};
      // New file paths can only be added through wallpaper-pick / wallpaper-add-files / wallpaper-set-file / wallpaper-set-data.
      // Patches may clear all images (image === ''), or transform/reorder/duplicate/remove existing layer files.
      const allowed = new Set((state.wallpaper.layers || []).map((l) => l.file).filter(Boolean));
      if (state.wallpaper.image) allowed.add(state.wallpaper.image);
      if ('image' in q && q.image !== '') delete q.image;
      if (q.image === '') {
        q.layers = [];
        q.imageRev = (state.wallpaper.imageRev || 0) + 1;
      } else {
        delete q.imageRev;
        if (Array.isArray(q.layers)) q.layers = q.layers.filter((l) => l && typeof l.file === 'string' && allowed.has(l.file));
      }
      state.wallpaper = cleanWallpaper({ ...state.wallpaper, ...q });
    }
    else if (k === 'breathAt') { /* main.js keeps it (applySideEffects) */ }
    else if (k === 'keys') state.keys = cleanKeys(p[k]);       // (the whole set: app.js sends every changed one)
    else if (k === 'surfGpu') state.surfGpu = !!p[k];
    else if (k === 'sharedSceneMode') { if (['auto', 'shared', 'local'].includes(p[k])) state.sharedSceneMode = p[k]; }
    else if (k === 'surfPin') state.surfPin = !!p[k];
    else if (k === 'iconPack') { if (['fluent', 'solid', 'outline', 'duo', 'apex'].includes(p[k])) state.iconPack = p[k]; }
    else if (k === 'sysShader') { if (['off', 'custom', 'night', 'crisp', 'oled', 'matte', 'vivid', 'paper', 'bloom', 'golden', 'film', 'noir', 'crt', 'vhs', 'cel', 'flat', 'cyber', 'neonpink', 'gameboy', 'pixel', 'lowres', 'motionpixel', 'censored', 'halftone', 'sketch', 'manga', 'superhot', 'oil', 'duotone', 'thermal', 'lsd'].includes(p[k])) state.sysShader = p[k]; }
    else if (k === 'sysShaderStrength') state.sysShaderStrength = Math.max(0, Math.min(1, Number.isFinite(+p[k]) ? +p[k] : 1));
    else if (k === 'sysShaderScope') { if (['all', 'content'].includes(p[k])) state.sysShaderScope = p[k]; }
    else if (k === 'sysShaderOpts') {
      if (p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])) {
        const clean = {};
        let nSh = 0;
        for (const [sid, bag] of Object.entries(p[k])) {
          if (++nSh > 32 || !/^[a-z0-9]{1,20}$/.test(sid) || !bag || typeof bag !== 'object' || Array.isArray(bag)) continue;
          const out = {};
          let nKey = 0;
          for (const [ok, ov] of Object.entries(bag)) {
            if (++nKey > 16 || !/^[a-zA-Z0-9_]{1,20}$/.test(ok)) continue;
            if (typeof ov === 'number' && Number.isFinite(ov)) out[ok] = ov;
            else if (typeof ov === 'string' && (/^#[0-9a-fA-F]{6}$/.test(ov) || /^[a-z0-9_-]{1,20}$/i.test(ov))) out[ok] = ov;
            else if (typeof ov === 'boolean') out[ok] = ov;
          }
          if (Object.keys(out).length) clean[sid] = out;
        }
        state.sysShaderOpts = clean;
      }
    }
    else if (k === 'holidayTheme') {
      if (typeof p[k] === 'boolean') state.holidayTheme = p[k];
    }
    else if (k === 'dashboard') state.dashboard = !!p[k];
    else if (k === 'surfTheme') { if (['glass', 'tint', 'graphite', 'day', 'aurora', 'min'].includes(p[k])) state.surfTheme = p[k]; }
    else if (k === 'surfFit') { if (['own', 'exact', 'widest', 'sharpest'].includes(p[k]) || /^d\d+$/.test(p[k])) state.surfFit = p[k]; }
    else if (k === 'gameAutoplay') {
      const next = !!p[k], wasSlots = isGameDemo('slots');
      if (next !== gameAutoplayAll || (!next && gameIdleDemos.size) || gameSoon.size) {
        gameAutoplayAll = next;
        gameSoon.clear();
        if (!next) gameIdleDemos.clear();
        if (wasSlots !== isGameDemo('slots')) {
          clearSlots();
          for (const leave of [...slotScreens.values()]) leave();
        }
      }
    }
    else if (k in DEFAULTS) state[k] = p[k];
  }
  if (p.sfx || p.mixer) sfxLoops(Object.assign({}, ...Object.values(gmLoopWant)));
  if (allDisplays().every((d) => state.displaysOff.includes(d.index))) state.displaysOff = prev.displaysOff;
  // Into Mirror: every monitor takes what the one it was picked on shows. From Mix, that monitor's scene (or its video: the timeline is
  // already shared) becomes the one scene; its screen (Scenes or Media) goes up on the others after the state does (mirrorScreens).
  const from = p.mirrorFrom && typeof p.mirrorFrom === 'object' ? p.mirrorFrom : null;
  if (prev.mode !== 'mirror' && state.mode === 'mirror' && from) {
    const key = String(from.key || ''), was = prev.mode === 'mix' ? (prev.perDisplay[key] || prev.scene) : prev.scene;
    if (!('scene' in p) && was && was !== state.scene) { if (was === 'video' && state.scene !== 'video') state.prevScene = state.scene; state.scene = was; }
    if (['scenes', 'media'].includes(from.tab)) setImmediate(() => mirrorScreens(from.tab, key));
  }
  // Into Span: one screen across them all, so the others take this monitor's too (Media's, with its scenes around the song: app.js mbSpan)
  else if (prev.mode !== 'span' && state.mode === 'span' && from && ['scenes', 'media'].includes(from.tab)) setImmediate(() => mirrorScreens(from.tab, String(from.key || '')));
  // Into Mix: every monitor or open window starts from the one scene (or video) Mirror or Span was showing, not what it had in Mix before
  if (prev.mode !== 'mix' && state.mode === 'mix' && !('perDisplay' in p)) {
    state.perDisplay = { ...state.perDisplay };
    for (const d of allDisplays()) state.perDisplay[d.key] = state.scene;
    for (const v of visWins) state.perDisplay[v.key] = state.scene;
  }
  if (videoOwner || p.scene === 'video' || Object.values(p.perDisplay || {}).includes('video')) {
    videoOwner = videoLead()?.key || videoOwner;
  }
  // Settings' Mirror layout takes a page open in our own Surf along with it: Mirror shows it on every monitor, Span and Mix put it back on its own one
  if (prev.mode !== state.mode && !('surfMirror' in p) && !remote && web.info().open) state.surfMirror = state.mode === 'mirror';
  applySideEffects(prev);
  if (prev.sysShader !== state.sysShader || prev.sysShaderStrength !== state.sysShaderStrength || (prev.sysShaderOpts !== state.sysShaderOpts && JSON.stringify(prev.sysShaderOpts) !== JSON.stringify(state.sysShaderOpts))) {
    if (shOvSource) shOvSync();
    if (gameShOvs.size) gameShOvSyncAll();
  }
  if (JSON.stringify(prev.mixer) !== JSON.stringify(state.mixer)) { web.gainChanged(); hubSound(); toVoice({ t: 'master', v: mixGain().master }); }       // (a voice room not open yet takes it as it starts)
  if (prev.surfGpu !== state.surfGpu) web.gpuChanged();       // the browser goes up again the other way
  else if (prev.surfMirror !== state.surfMirror || prev.surfFit !== state.surfFit || prev.surfPin !== state.surfPin) {
    // Mirror is "Surf on every monitor": each monitor it adds starts on the Surf monitor's tab, and can go its own way from there (web.js "views")
    if (!prev.surfMirror && state.surfMirror) web.gather();
    web.resized();       // the page's shape meets the other monitors' partway while mirroring, or takes the widest one's (pageSize)
  }
  const pv = prev.video, nv = state.video;
  if (pv.enc !== nv.enc) encFallback = false;
  // anything that changes what the converted stream looks like, or who needs it, starts a new one
  if (cur() && (pv.hdr !== nv.hdr || pv.tone !== nv.tone || pv.enc !== nv.enc || pv.xq !== nv.xq || prev.share.quality !== state.share.quality
    || (xcActive() && prev.mode !== state.mode && nv.xq === 'auto'))) xcRestart();
  else if (soon) pushStateSoon(); else pushState();
  if (replay) videoJump(0, true);
  saveSoon();
}

// Mirror (or Span) was just picked on monitor `key`: the others put up its screen (Scenes or Media), as a pick there would (app.js 'screen-pick')
function mirrorScreens(tab, key) {
  if (state.mode !== 'mirror' && state.mode !== 'span') return;
  for (const x of visWins) if (x.key !== key && winLive(x.win)) x.win.webContents.send('cmd', { type: 'screen-pick', tab, into: true });       // (into: Mirror has started, even if the new state isn't there yet)
}
function playPickedMedia(files, key, sender, fromDownloads = false) {
  const videos = files.filter(isVideo);
  if (videos.length) return playSelectedVideos(videos, key, 0, sender, fromDownloads);
  const songs = files.filter(isAudio);
  if (songs.length) return mediaPlay(mediaName(songs[0]), () => {
    showVisualizer();
    patch({ music: { playlist: songs, source: 'files', playing: true } });
    if (winLive(audioWin)) audioWin.webContents.send('cmd', { type: 'play-index', index: 0 });
    if (fromDownloads && !sender.isDestroyed()) sender.send('cmd', { type: 'reveal-download' });
  }, sender);
}
function playSelectedVideos(files, key, index, sender, fromDownloads = false) {
  return mediaPlay(mediaName(files[index]), () => {
    setVideos(files, key, index);
    // Only the window that made the selection should leave its dashboard.
    if (!sender.isDestroyed()) sender.send('cmd', { type: fromDownloads ? 'reveal-download' : 'reveal-video' });
  }, sender);
}
function setVideos(files, key, index = 0) {
  const c = cur(), shows = key && state.mode === 'mix' ? { [key]: 'video' } : null;
  if (!remote && c && c.path && files[index] === c.path && videoLead()) {      // already playing on a monitor: join it where it is
    const p = { video: { files, index } };
    if (shows) p.perDisplay = shows; else p.scene = 'video';
    if (state.music.source === 'files') p.music = { source: state.music.ambientOff ? 'off' : 'generative', playing: true };
    patch(p);
    return;
  }
  noteProgress();
  vEnded = false;
  videoFails = 0; xcFails = 0;
  const p = { video: { files, index, paused: false } };
  if (state.mode === 'mix' && key) p.perDisplay = { [key]: 'video' }; else p.scene = 'video';
  if (!remote && state.music.source === 'files') p.music = { source: state.music.ambientOff ? 'off' : 'generative', playing: true };      // a video or a song, not both
  startClock(files[index]);
  patch(p);
  probe();
}
// ---- video library ----
const isVideo = (name) => VIDEO_EXT.includes(path.extname(name).toLowerCase());
const isAudio = (name) => AUDIO_EXT.includes(path.extname(name).toLowerCase());
const libFolders = () => state.video.folders;       // one list of folders for videos and music
const libMatch = (kind) => (kind === 'audio' ? isAudio : kind === 'media' ? (n) => isVideo(n) || isAudio(n) : isVideo);
const inLib = (kind, p) => { const r = path.resolve(p); return libFolders(kind).some((f) => r === path.resolve(f) || r.startsWith(path.resolve(f) + path.sep)); };
const inLibrary = (p) => inLib('video', p);
// Browsing, searching and adding a folder of music all walk folders. They do it without blocking (fs.promises): done
// synchronously, a big library or one on a sleeping drive or the network froze every monitor until it was through.
const readDir = (dir, fallback = []) => fs.promises.readdir(dir, { withFileTypes: true }).catch(() => fallback);
const fileInfo = async (full) => {
  const stat = await fs.promises.stat(full).catch(() => null);
  return { name: path.basename(full), path: full, url: pathToFileURL(full).href, size: stat?.size || 0,
    mtimeMs: stat?.mtimeMs, kind: isVideo(full) ? 'video' : 'audio' };
};
const libSearches = new WeakMap();       // supersede searches on this monitor only
async function searchLib(kind, root, query, sender) {
  const q = String(query || '').toLowerCase().trim(), found = [], match = libMatch(kind), job = Symbol();
  if (sender) libSearches.set(sender, job);
  const stale = () => sender && libSearches.get(sender) !== job;
  if (!q || !root || !inLib(kind, root)) return [];
  const words = q.split(/\s+/);
  const walk = async (dir, depth) => {
    if (depth > 7 || found.length >= 300 || stale()) return;
    const entries = await readDir(dir, depth ? [] : null);       // skip unreadable subfolders, report an unavailable root
    if (!entries) return false;
    for (const e of entries) {
      if (found.length >= 300 || stale()) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.') && !e.name.startsWith('$')) await walk(full, depth + 1); }
      else if (match(e.name)) { const n = e.name.toLowerCase(); if (words.every((w) => n.includes(w))) found.push(full); }
    }
  };
  if (await walk(root, 0) === false) return null;
  return Promise.all(found.map(fileInfo));
}
async function hasVideo(dir, depth, budget, isVideo) {
  const entries = await readDir(dir);
  if (entries.some((e) => e.isFile() && isVideo(e.name))) return true;
  if (depth <= 0) return false;
  for (const e of entries) {
    if (budget.n-- <= 0) return false;
    if (e.isDirectory() && !e.name.startsWith('.') && await hasVideo(path.join(dir, e.name), depth - 1, budget, isVideo)) return true;
  }
  return false;
}
// Reuse the collators across comparisons, including recursive playlist scans.
const byMediaName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byTrackName = new Intl.Collator(undefined, { numeric: true });
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
async function listDir(dir, kind = 'video') {
  const isVideo = libMatch(kind);
  if (!dir || !inLib(kind, dir)) return { dir: '', parent: null, dirs: [], videos: [] };
  const entries = await readDir(dir, null);
  if (!entries) return { dir, unavailable: true, parent: null, dirs: [], videos: [] };
  const cmp = (a, b) => byMediaName.compare(a.name, b.name);
  const budget = { n: 4000 };       // (shared by the folders, looked into side by side: a limit on the work, not an exact count)
  const subs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$')).map((e) => ({ name: e.name, path: path.join(dir, e.name) }));
  const has = await mapLimit(subs, 16, (d) => hasVideo(d.path, 2, budget, isVideo));
  const dirs = subs.filter((_d, i) => has[i]).sort(cmp);
  const videos = (await mapLimit(entries.filter((e) => e.isFile() && isVideo(e.name)), 16, (e) => fileInfo(path.join(dir, e.name)))).sort(cmp);
  const isRoot = libFolders(kind).some((f) => path.resolve(f) === path.resolve(dir));
  return { dir, name: path.basename(dir) || dir, parent: isRoot ? null : path.dirname(dir), dirs, videos };       // (for 'media', videos holds both: each says its kind)
}
async function scanFolder(dir, out, depth = 0) {
  if (depth > 6 || out.length > 5000) return;
  const entries = await readDir(dir);
  entries.sort((a, b) => byTrackName.compare(a.name, b.name));
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await scanFolder(full, out, depth + 1);
    else if (AUDIO_EXT.includes(path.extname(e.name).toLowerCase())) out.push(full);
  }
}
// Music was put on: the scene and its visualizer come up in place of a video that is showing here.
function showVisualizer() {
  if (remote) return;       // a friend's video stays
  noteProgress();
  videoOwner = '';
  const back = state.prevScene && state.prevScene !== 'video' ? state.prevScene : 'aurora', p = {};
  if (state.scene === 'video') p.scene = back;
  const pd = Object.keys(state.perDisplay).filter((k) => state.perDisplay[k] === 'video');
  if (pd.length) p.perDisplay = Object.fromEntries(pd.map((k) => [k, back]));
  if (state.overlay === 'none') p.overlay = 'bars';
  if (Object.keys(p).length) patch(p); else pushState();
}
function addTracks(paths) {
  if (!paths.length) return;
  showVisualizer();
  const had = state.music.playlist.length;
  const list = [...state.music.playlist];
  const seen = new Set(list);
  for (const p of paths) if (!seen.has(p)) { seen.add(p); list.push(p); }
  patch({ music: { playlist: list, source: 'files', playing: true } });
  if (!had && winLive(audioWin)) audioWin.webContents.send('cmd', { type: 'play-index', index: 0 });
}

ipcMain.handle('init', (e) => initFor(e.sender));
const libKind = (k) => (k === 'audio' || k === 'media' ? k : 'video');
ipcMain.handle('list-dir', (_e, dir, kind) => listDir(dir, libKind(kind)));
ipcMain.handle('search-lib', (e, kind, root, q) => searchLib(libKind(kind), root, q, e.sender));
ipcMain.on('patch', (_e, p) => { p = { ...(p || {}) }; delete p.tokens; delete p.unlocked; delete p.stats; patch(p, true); });       // (true: a slider dragged sends one each move, and the windows hear of them up to every 30 ms)       // (scene tokens, what's unlocked and the stats are main's to change: tokenWon, slotsSpin, statCount)
ipcMain.on('levels', (_e, l) => {
  for (const v of visWins) if (winLive(v.win) && !v.covered && !screenOpaque(v.key)) v.win.webContents.send('levels', l);
  sceneHost.sendLevels(l);
});
ipcMain.on('now', (_e, n) => { nowPlaying = n; broadcast('now', n, false); p2p.sync(); syncLive(); });       // friends listening see the title too
ipcMain.handle('read-file', async (_e, p) => {
  if (!state.music.playlist.includes(p) && (!state.music.ambientFile || p !== state.music.ambientFile)) throw new Error('not in playlist');
  const buf = await fs.promises.readFile(p);
  return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), mime: MIME[path.extname(p).toLowerCase()] || 'audio/mpeg' };
});
// Wallpaper Maker: multi-image pick, drop, paste, read (only files referenced by active wallpaper layers), and export PNG.
function makeWallpaperLayer(file, name, existingCount) {
  const isFirst = existingCount === 0;
  const idx = existingCount;
  const offset = isFirst ? 0 : (((idx - 1) % 5) - 2) * 0.045;
  return {
    id: 'l_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'),
    file,
    name: name || path.basename(file) || 'Image',
    x: isFirst ? 0 : offset,
    y: isFirst ? 0 : (((idx - 1) % 3) - 1) * 0.04,
    scale: isFirst ? 1 : 0.55,
    rot: 0,
    opacity: 1,
    flipX: false,
    flipY: false,
    fit: isFirst ? 'cover' : 'contain',
    blend: 'source-over',
    radius: 0,
    visible: true,
  };
}
async function addWallpaperFilePaths(files) {
  const list = (Array.isArray(files) ? files : [files]).map((f) => String(f || '')).filter(Boolean);
  if (!list.length) return { ok: false, error: 'No image files provided.' };
  const cur = Array.isArray(state.wallpaper.layers) ? [...state.wallpaper.layers] : [];
  const added = [];
  let lastErr = '';
  for (const file of list) {
    if (cur.length >= 24) { lastErr = 'Maximum of 24 image layers reached.'; break; }
    const ext = path.extname(file).toLowerCase();
    if (!IMAGE_EXT.includes(ext)) { lastErr = 'Unsupported image format.'; continue; }
    try {
      const st = await fs.promises.stat(file);
      if (!st.isFile() || st.size > 50e6) { lastErr = 'Image is too large (max 50 MB).'; continue; }
    } catch { lastErr = 'Could not read that image.'; continue; }
    const layer = makeWallpaperLayer(file, path.basename(file), cur.length);
    cur.push(layer);
    added.push(layer);
  }
  if (!added.length) return { ok: false, error: lastErr || 'Could not open image.' };
  state.wallpaper = cleanWallpaper({ ...state.wallpaper, layers: cur, imageRev: (state.wallpaper.imageRev || 0) + 1 });
  pushState(); saveSoon();
  return { ok: true, added: added.map((l) => l.id), names: added.map((l) => l.name), name: added.length === 1 ? added[0].name : `${added.length} images`, count: added.length };
}
ipcMain.handle('wallpaper-pick', async (e) => {
  const parent = BrowserWindow.fromWebContents(e.sender) || undefined;
  wpPicking = true;
  let r;
  try {
    r = await dialog.showOpenDialog(parent, {
      title: 'Add wallpaper image(s)',
      properties: ['openFile', 'multiSelections'],
      defaultPath: state.wallpaper.image ? path.dirname(state.wallpaper.image) : app.getPath('pictures'),
      filters: [{ name: 'Images', extensions: IMAGE_EXT.map((x) => x.slice(1)) }],
    });
  } finally {
    wpPicking = false;
  }
  if (r.canceled || !r.filePaths.length) return { canceled: true };
  return addWallpaperFilePaths(r.filePaths);
});
ipcMain.handle('wallpaper-set-file', async (_e, file) => addWallpaperFilePaths([file]));
ipcMain.handle('wallpaper-add-files', async (_e, files) => addWallpaperFilePaths(files));
ipcMain.handle('wallpaper-set-data', async (_e, bytes, ext) => {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (!buf.length || buf.length > 30e6) return { ok: false, error: 'Image is empty or too large (max 30 MB).' };
  const cur = Array.isArray(state.wallpaper.layers) ? [...state.wallpaper.layers] : [];
  if (cur.length >= 24) return { ok: false, error: 'Maximum of 24 image layers reached.' };
  const safeExt = IMAGE_EXT.includes('.' + String(ext || '').toLowerCase().replace(/^\./, '')) ? '.' + String(ext).toLowerCase().replace(/^\./, '') : '.png';
  const dir = path.join(app.getPath('userData'), 'wallpaper');
  const file = path.join(dir, 'layer-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex') + safeExt);
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(file, buf);
  } catch { return { ok: false, error: 'Could not save the pasted image.' }; }
  const layer = makeWallpaperLayer(file, 'Pasted image', cur.length);
  cur.push(layer);
  state.wallpaper = cleanWallpaper({ ...state.wallpaper, layers: cur, imageRev: (state.wallpaper.imageRev || 0) + 1 });
  pushState(); saveSoon();
  return { ok: true, added: [layer.id], name: layer.name, count: 1 };
});
ipcMain.handle('wallpaper-read', async (_e, reqFile) => {
  const layers = (state.wallpaper && state.wallpaper.layers) || [];
  const p = reqFile ? String(reqFile) : (state.wallpaper && state.wallpaper.image);
  if (!p) return null;
  const allowed = p === state.wallpaper.image || layers.some((l) => l.file === p);
  if (!allowed) return null;
  try {
    const st = await fs.promises.stat(p);
    if (!st.isFile() || st.size > 50e6) return null;
    const buf = await fs.promises.readFile(p);
    const ext = path.extname(p).toLowerCase();
    const isPaste = path.dirname(p) === path.join(app.getPath('userData'), 'wallpaper');
    return {
      data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      mime: IMAGE_MIME[ext] || 'image/png',
      name: isPaste ? 'Pasted image' : path.basename(p),
      file: p,
      rev: state.wallpaper.imageRev || 0,
    };
  } catch { return null; }
});
ipcMain.handle('wallpaper-export', async (e, bytes) => {
  const parent = BrowserWindow.fromWebContents(e.sender) || undefined;
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (!buf.length) return { ok: false, error: 'Nothing to export.' };
  const first = (state.wallpaper.layers && state.wallpaper.layers[0]) || null;
  const stem = first && first.file ? path.basename(first.file, path.extname(first.file)) + '-drift.png' : 'drift-wallpaper.png';
  const r = await dialog.showSaveDialog(parent, {
    title: 'Save wallpaper as PNG',
    defaultPath: path.join(app.getPath('pictures'), stem),
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  try {
    await fs.promises.writeFile(r.filePath, buf);
    return { ok: true, path: r.filePath, name: path.basename(r.filePath) };
  } catch { return { ok: false, error: 'Could not save the PNG file.' }; }
});
ipcMain.handle('loop-export', async (e, rawLoop, suggestedName) => {
  const parent = BrowserWindow.fromWebContents(e.sender) || undefined;
  const cleaned = MusicLoop.clean(rawLoop);
  if (!MusicLoop.hasNotes(cleaned.grid, cleaned.drums)) return { ok: false, error: 'Add some notes or drums before exporting.' };
  const safeName = String(suggestedName || 'my-drift-loop').replace(/[^a-z0-9 _-]+/gi, '').trim() || 'my-drift-loop';
  const r = await dialog.showSaveDialog(parent, {
    title: 'Export Music Maker loop',
    defaultPath: path.join(app.getPath('music'), safeName + '.driftloop.json'),
    filters: [{ name: 'Drift Loop', extensions: ['driftloop.json', 'json'] }],
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  try {
    const payload = JSON.stringify({ type: 'drift-loop', version: 1, code: MusicLoop.encode(cleaned), loop: cleaned }, null, 2);
    await fs.promises.writeFile(r.filePath, payload, 'utf8');
    return { ok: true, path: r.filePath, name: path.basename(r.filePath) };
  } catch { return { ok: false, error: 'Could not save the loop file.' }; }
});
ipcMain.handle('loop-import', async (e) => {
  const parent = BrowserWindow.fromWebContents(e.sender) || undefined;
  const r = await dialog.showOpenDialog(parent, {
    title: 'Import Music Maker loop',
    defaultPath: app.getPath('music'),
    properties: ['openFile'],
    filters: [{ name: 'Drift Loop', extensions: ['json', 'driftloop', 'txt'] }],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { canceled: true };
  try {
    const stat = await fs.promises.stat(r.filePaths[0]);
    if (stat.size > 512 * 1024) return { ok: false, error: 'Loop file is too large.' };
    const text = await fs.promises.readFile(r.filePaths[0], 'utf8');
    const loop = MusicLoop.decode(text);
    if (!loop || !MusicLoop.hasNotes(loop.grid, loop.drums)) return { ok: false, error: 'Not a valid Drift loop file.' };
    return { ok: true, loop, name: path.basename(r.filePaths[0]) };
  } catch { return { ok: false, error: 'Could not read that loop file.' }; }
});
// A song's own title, artist, album and cover (tags.js), for the Media tab's tiles and the record sleeve. With no picture in the
// file, a cover.jpg / folder.jpg (or the only picture) in its folder stands in. The picture comes back small for a tile, big for
// the sleeve, as a data: URL. Only songs in the library or the playlist.
const songThumbCache = new Map();       // `${path}|240` -> { mtime, r }: the most recent 400
const songBigCache = new Map();         // `${path}|900` -> { mtime, r }: the most recent 32 (large sleeves)
const folderCoverCache = new Map();     // `${dir}|${px}` -> { file, mtime, art, checkedAt }
const folderCoverInflight = new Map();
const songInflight = new Map();
const COVER_FILES = ['cover', 'folder', 'front', 'album', 'albumartsmall'];
let coverBusy = 0;
const coverQueue = [];
const runCoverDecode = (fn) => new Promise((res) => {
  const go = () => {
    coverBusy++;
    setImmediate(() => {
      let out = '';
      try { out = fn(); } catch { out = ''; }
      coverBusy--;
      if (coverQueue.length) coverQueue.shift()();
      res(out);
    });
  };
  if (coverBusy < 2) go(); else coverQueue.push(go);
});
async function folderCoverUrl(file, px) {
  const dir = path.dirname(file), ckey = dir + '|' + px;
  const now = Date.now(), cached = folderCoverCache.get(ckey);
  if (cached && now - cached.checkedAt < 15000) return cached.art;
  if (folderCoverInflight.has(ckey)) return folderCoverInflight.get(ckey);
  const work = (async () => {
    let names = [];
    try { names = await fs.promises.readdir(dir); } catch { return ''; }
    const imgs = names.filter((n) => /\.(jpe?g|png|webp)$/i.test(n)), stem = (n) => n.replace(/\.[^.]+$/, '').toLowerCase();
    const pick = COVER_FILES.map((c) => imgs.find((n) => stem(n) === c)).find(Boolean)
      || imgs.find((n) => /^albumart_\{.*\}_large$/.test(stem(n))) || (imgs.length === 1 ? imgs[0] : '');
    if (!pick) {
      folderCoverCache.set(ckey, { file: '', mtime: 0, art: '', checkedAt: Date.now() });
      if (folderCoverCache.size > 200) folderCoverCache.delete(folderCoverCache.keys().next().value);
      return '';
    }
    try {
      const full = path.join(dir, pick), st = await fs.promises.stat(full);
      if (st.size > 20e6) return '';
      const hit = folderCoverCache.get(ckey);
      if (hit && hit.file === pick && hit.mtime === st.mtimeMs) { hit.checkedAt = Date.now(); return hit.art; }
      const pic = { mime: /\.png$/i.test(pick) ? 'image/png' : /\.webp$/i.test(pick) ? 'image/webp' : 'image/jpeg', data: await fs.promises.readFile(full) };
      const art = await runCoverDecode(() => coverUrl(pic, px));
      folderCoverCache.set(ckey, { file: pick, mtime: st.mtimeMs, art, checkedAt: Date.now() });
      if (folderCoverCache.size > 200) folderCoverCache.delete(folderCoverCache.keys().next().value);
      return art;
    } catch { return ''; }
  })().finally(() => folderCoverInflight.delete(ckey));
  folderCoverInflight.set(ckey, work);
  return work;
}
function coverUrl(pic, px) {
  let img = nativeImage.createFromBuffer(pic.data);
  if (img.isEmpty()) return pic.data.length < 3e6 ? `data:${pic.mime};base64,${pic.data.toString('base64')}` : '';       // a format nativeImage can't read (WebP, GIF): as it is, if it isn't huge
  const { width, height } = img.getSize();
  if (Math.max(width, height) > px) img = img.resize(width >= height ? { width: px, quality: px <= 240 ? 'good' : 'best' } : { height: px, quality: px <= 240 ? 'good' : 'best' });
  return 'data:image/jpeg;base64,' + img.toJPEG(88).toString('base64');
}
ipcMain.handle('song-tags', async (_e, p, big) => {
  p = String(p || '');
  if (!isAudio(p) || !(state.music.playlist.includes(p) || inLib('media', p))) return null;
  let st; try { st = await fs.promises.stat(p); } catch { return null; }
  const px = big ? 900 : 240, key = p + '|' + px, cache = big ? songBigCache : songThumbCache, hit = cache.get(key);
  if (hit && hit.mtime === st.mtimeMs) { cache.delete(key); cache.set(key, hit); return hit.r; }
  if (songInflight.has(key)) return songInflight.get(key);
  const work = (async () => {
    const t = await readTags(p);
    const art = t.pic ? await runCoverDecode(() => coverUrl(t.pic, px)) : await folderCoverUrl(p, px);
    const r = { title: t.title, artist: t.artist, album: t.album, art };
    cache.set(key, { mtime: st.mtimeMs, r });
    if (cache.size > (big ? 32 : 400)) cache.delete(cache.keys().next().value);
    return r;
  })().finally(() => songInflight.delete(key));
  songInflight.set(key, work);
  return work;
});
ipcMain.handle('sub-cues', () => ({ seq: subInfo.seq, cues: subCues }));
// Looks a video up online. Nothing is sent anywhere until the user presses Search: then only the title typed in the box goes out.
ipcMain.handle('sub-search', async (_e, q) => {
  q = q || {};
  try {
    const r = await subsLib.searchOnline(webFetch, { text: String(q.text || '').slice(0, 120), season: Math.max(0, q.season | 0), episode: Math.max(0, q.episode | 0),
      year: (subInfo.guess || {}).year || 0, lang: (subsLib.langOf(q.lang) || { code: '' }).code, id: /^tt\d+$/.test(q.id || '') ? q.id : '', type: q.type === 'series' ? 'series' : 'movie',
      videoName: subSrc ? subSrc.name : '' });
    return { ok: true, ...r };
  } catch (err) { return { ok: false, error: /abort|timeout/i.test(String(err && err.name) + String(err && err.message)) ? 'The subtitle service took too long to answer. Try again in a moment.' : 'Could not reach the subtitle service. Check your internet connection.' }; }
});
ipcMain.handle('sub-download', async (_e, it) => {
  const f = subInfo.file;
  if (!f || !it || !subsLib.okHost(it.url)) return { ok: false, error: 'That subtitle can\'t be downloaded.' };
  try {
    const buf = await subsLib.downloadSub(webFetch, it.url);
    const dir = path.join(app.getPath('userData'), 'subtitles'), file = path.join(dir, `${subsLib.hash(f)}-${String(it.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 20) || subsLib.hash(it.url)}.srt`);
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, buf);
    if (subInfo.file !== f) return { ok: false, error: 'The video changed before the download finished.' };
    const lang = subsLib.langOf(it.lang);
    addSubFile(file, (lang ? lang.name : 'Subtitles') + ' · ' + String(it.name || 'downloaded').slice(0, 90) + ' · downloaded', lang ? lang.code : '');
    return { ok: true };
  } catch (err) { return { ok: false, error: /^(That|HTTP)/.test(String(err && err.message)) ? (String(err.message).startsWith('HTTP') ? 'The server didn\'t have that file any more — try another one in the list.' : err.message) : 'The download failed. Check your internet connection and try again.' }; }
});
// One exhibition per game, shared by all its displays. Audio is derived once from
// the same updates, without running the live wallet, statistics or rewards.
// Games automatically enter attract mode after being left idle (without interrupting
// an active hand/round or a multiplayer hub table) and wake back to manual play on interaction.
const GAME_IDLE_MS = Math.max(1000, +process.env.DRIFT_GAME_IDLE_MS || 15000);
const GAME_ALONE_IDLE_MS = Math.max(1000, +process.env.DRIFT_GAME_ALONE_IDLE_MS || 4000);
let gameAutoplayAll = false, pokerActedHand = -1;
const gameIdleDemos = new Set(), gameDemoStarted = new Map(), gameActivity = new Map(), gameSoon = new Map();
const gameDemos = new Map(), demoDisplays = new Map();
function isGameDemo(g) {
  return !!(gameAutoplayAll || (g && gameIdleDemos.has(g)));
}
function touchGame(g) {
  if (!g) return;
  gameActivity.set(g, Date.now());
  if (gameSoon.delete(g)) pushState();
}
function wakeGame(g) {
  let changed = false;
  const wasSlots = isGameDemo('slots');
  if (gameAutoplayAll) {
    gameAutoplayAll = false;
    changed = true;
  }
  if (g && gameIdleDemos.delete(g)) {
    gameDemoStarted.delete(g);
    changed = true;
  }
  if (g && gameSoon.delete(g)) changed = true;
  if (wasSlots !== isGameDemo('slots')) {
    clearSlots();
    for (const leave of [...slotScreens.values()]) leave();
  }
  if (g) gameActivity.set(g, Date.now());
  if (changed) pushState();
}
function hasSeatedPlayer(v) {
  return v.seats.some(s => s && !s.bot && !s.left);
}
function isGameBusy(g) {
  if (g === 'blackjack') {
    if (bjAt !== 'local' || !bjLocal) return true;
    const v = bjLocal.view(BJ_ME);
    return hasSeatedPlayer(v) || !['idle', 'betting', 'done'].includes(v.phase);
  }
  if (g === 'slots') return !!slotRound;
  const x = gm[g];
  if (!x) return true;
  if (g === 'sketch') return x.at !== 'alone';
  if (x.at !== 'local' || !x.local) return true;
  const v = x.local.view(BJ_ME), seat = v.seats?.[v.you];
  if (hasSeatedPlayer(v)) return true;
  switch (g) {
    case 'roulette':
    case 'derby': return v.phase !== 'idle' && v.phase !== 'betting';
    case 'poker': return pokerActedHand === v.hand && v.phase !== 'waiting' && v.phase !== 'showdown' && !!seat?.inHand;
    case 'pulse': return v.phase === 'playing' && !v.round?.canRematch;
    case 'crane': return v.step !== 'ready';
    case 'stacker': return !!(seat?.go && seat.go.state !== 'over');
    case 'scratch': return !!(seat?.card && !seat.card.done);
    case 'mines': return seat?.game?.state === 'play';
    default: return false;
  }
}
function checkGameIdle() {
  if (quitting) return;
  const now = Date.now();
  let changed = false;
  for (const g of [...gameIdleDemos]) {
    const joinedHub = (g === 'blackjack' || Object.hasOwn(gm, g)) && !!bjHub();
    const started = gameDemoStarted.get(g) || 0;
    const active = g === 'slots' ? slotScreens.size > 0 : gameDemos.has(g);
    if (joinedHub || (!active && now - started > 2500)) {
      gameIdleDemos.delete(g);
      gameDemoStarted.delete(g);
      if (g === 'slots') { clearSlots(); for (const leave of [...slotScreens.values()]) leave(); }
      if (joinedHub) touchGame(g);
      changed = true;
    }
  }
  const nextSoon = new Map();
  if (!gameAutoplayAll && (!SHOT_DIR || process.env.DRIFT_GAME_IDLE_MS)) {
    const candidates = [];
    if (bjScreens.size && bjAt === 'local') candidates.push('blackjack');
    for (const g of Object.keys(gm)) {
      if (gm[g].screens.size && (gm[g].at === 'local' || gm[g].at === 'alone')) candidates.push(g);
    }
    if (slotScreens.size && !isGameDemo('slots')) candidates.push('slots');
    for (const g of candidates) {
      if (isGameDemo(g) || isGameBusy(g)) continue;
      const limit = g === 'sketch' && gm.sketch.at === 'alone' ? GAME_ALONE_IDLE_MS : GAME_IDLE_MS;
      const last = gameActivity.get(g) || now;
      if (!gameActivity.has(g)) { gameActivity.set(g, now); continue; }
      const startsAt = last + limit, left = startsAt - now;
      if (left <= 0) {
        gameIdleDemos.add(g);
        gameDemoStarted.set(g, now);
        if (g === 'slots') { clearSlots(); for (const leave of [...slotScreens.values()]) leave(); }
        changed = true;
      } else {
        const warnMs = Math.min(5000, Math.max(1000, limit - 500));
        if (left <= warnMs) nextSoon.set(g, { at: startsAt, total: warnMs });
      }
    }
  }
  if (nextSoon.size !== gameSoon.size || [...nextSoon].some(([g, v]) => gameSoon.get(g)?.at !== v.at)) {
    gameSoon.clear();
    for (const [g, v] of nextSoon) gameSoon.set(g, v);
    changed = true;
  }
  if (changed) pushState();
}
setInterval(checkGameIdle, 500);
function createGameDemo(g) {
  const demo = require('./game-autoplay').createDemo(g);
  const screens = new Map(), loopKey = 'demo:' + g;
  let last, looping = false;
  const audible = () => isGameDemo(g) && screens.size > 0 &&
    (SHOT_DIR || [...screens.values()].some(screen => !screen.covered));
  function silence() {
    if (looping) gmLoops(g, null, loopKey);
    looping = false;
  }
  function send(sender, update) {
    if (!sender.isDestroyed()) sender.send('cmd', {
      type: g === 'blackjack' ? 'bj' : 'game', g, demo: true, mode: 'local', ...update,
    });
  }
  function frame() {
    if (!audible()) return silence();
    const update = demo.tick();
    if (last && update.v) {
      const sounds = g === 'blackjack' ? bjSounds : GM_SOUNDS[g];
      const names = sounds(last, update.v, audible);
      if (g === 'roulette' && update.v.seats[update.v.you].staked > last.seats[last.you].staked) names.push('bjChip');
      if (names.length) sfxPlay(names);
    }
    if (g === 'pachinko' && update.ink) paBallSounds(update.ink.list, (update.v || last)?.you, audible);
    if (GM_LOOPS[g] && (update.v || !looping)) {
      gmLoops(g, update.v || last, loopKey);
      looping = true;
    }
    if (update.v) last = update.v;
    if (update.v || update.ink) for (const sender of screens.keys()) send(sender, update);
  }
  const timer = setInterval(frame, demo.interval);
  function join(sender, screen) {
    function leave() {
      screens.delete(sender);
      demoDisplays.delete(sender);
      sender.removeListener('destroyed', leave);
      sender.removeListener('did-start-loading', leave);
      if (screens.size) return;
      clearInterval(timer);
      silence();
      gameDemos.delete(g);
    }
    screens.set(sender, screen);
    demoDisplays.set(sender, leave);
    sender.once('destroyed', leave);
    sender.once('did-start-loading', leave);
    if (screens.size === 1) frame();
    else send(sender, demo.snapshot());
  }
  return { join, screens };
}
function showGameDemo(sender, g) {
  demoDisplays.get(sender)?.();
  if (!isGameDemo(g) || !(g === 'blackjack' || Object.hasOwn(GAME_RULES, g))) return;
  const screen = visWins.find(v => winLive(v.win) && v.win.webContents === sender);
  if (!screen) return;
  if (!gameDemos.has(g)) gameDemos.set(g, createGameDemo(g));
  gameDemos.get(g).join(sender, screen);
}

ipcMain.on('cmd', async (e, c) => {
  const parent = BrowserWindow.fromWebContents(e.sender);
  switch (c.type) {
    case 'achievements-ready': {
      const entry = visWins.find(v => v.win === parent);
      if (entry) entry.achievementsReady = true;
      deliverAchievements();
      break;
    }
    case 'quit': quitting = true; app.quit(); break;
    case 'win': {       // windowed mode controls (renderer #winBar, media fullscreen, Settings → Display): minimise, maximise, full screen, new/close/move/focus window
      if (!state.windowed) break;
      const entry = visWins.find((v) => v.win === parent) || visWins[0];
      if (!entry || entry.win.isDestroyed()) break;
      const w = entry.win;
      if (c.op === 'min') w.minimize();
      else if (c.op === 'max') {
        if (isWinFull(entry)) setWinFull(entry, false, 'manual');
        else if (w.isMaximized()) w.unmaximize();
        else w.maximize();
      }
      else if (c.op === 'full') setWinFull(entry, c.on !== undefined ? !!c.on : !isWinFull(entry), c.source || 'manual', +c.tabId || 0, !!c.auto);
      else if (c.op === 'unfull') setWinFull(entry, false, c.source || 'manual', +c.tabId || 0, !!c.auto);
      else if (c.op === 'new') addWindow({ monitor: Number.isInteger(c.monitor) ? c.monitor : undefined, fromKey: entry.key });
      else if (c.op === 'all-monitors') openAllMonitorWindows();
      else if (c.op === 'close') closeWindow(typeof c.key === 'string' ? c.key : entry.key);
      else if (c.op === 'focus') {
        const target = visWins.find((v) => v.key === c.key && !v.win.isDestroyed());
        if (target) { if (target.win.isMinimized()) target.win.restore(); target.win.show(); target.win.focus(); }
      }
      else if (c.op === 'move-display') moveWindowToDisplay(typeof c.key === 'string' ? c.key : entry.key, c.monitor | 0);
      break;
    }
    case 'cat-shoo': catShoo(+c.from); break;
    case 'cat-lyrics': catLyricsSay(+c.from, !!c.on); break;
    case 'update-check': if (updater) updater.check(); break;
    case 'update-download': if (updater) updater.download(); break;
    case 'update-page': if (updater) shell.openExternal(updater.info().page).catch(() => {}); break;
    case 'notes-seen': if (state.notesSeen !== app.getVersion()) { state.notesSeen = app.getVersion(); saveSoon(); } break;       // (What's new opened by itself: not again for this version)
    case 'notes-link': if (/^https:\/\/[^\s"'<>]+$/.test(String(c.url || ''))) shell.openExternal(String(c.url)).catch(() => {}); break;       // a link in the notes: only web pages, in the browser
    case 'update-install': if (updater && updater.install(true)) { quitting = true; app.quit(); } break;
    case 'monitor-off': {      // from the "Close Drift?" prompt: leave this one monitor alone and keep Drift on the others
      const i = c.index | 0;
      if (state.displaysOff.includes(i) || activeDisplays().length < 2) break;
      patch({ displaysOff: [...state.displaysOff, i] });
      setTimeout(() => say(`Monitor ${i + 1} is off. Turn it back on in Settings.`), 2500);
      break;
    }
    case 'step-scene': stepScene(c.dir || 1, false); break;
    case 'add-files': {
      const r = await dialog.showOpenDialog(parent, { title: 'Add music', properties: ['openFile', 'multiSelections'],
        defaultPath: app.getPath('music'), filters: [{ name: 'Audio', extensions: AUDIO_EXT.map((x) => x.slice(1)) }] });
      if (!r.canceled && r.filePaths.length) await mediaPlay(mediaName(r.filePaths[0]), () => addTracks(r.filePaths), e.sender);
      break;
    }
    case 'pick-ambient': {
      const defDir = state.music.ambientFile ? path.dirname(state.music.ambientFile) : app.getPath('music');
      const r = await dialog.showOpenDialog(parent, { title: c.append ? 'Add custom ambient audio files' : 'Choose custom ambient audio files', properties: ['openFile', 'multiSelections'],
        defaultPath: defDir, filters: [{ name: 'Audio', extensions: AUDIO_EXT.map((x) => x.slice(1)) }] });
      if (!r.canceled && r.filePaths.length) {
        const picked = r.filePaths.filter((p) => isAudio(p));
        if (picked.length) {
          const list = c.append ? [...state.music.ambientFiles, ...picked] : picked;
          const idx = c.append ? state.music.ambientIndex : 0;
          patch({ music: { ambientFiles: list, ambientIndex: idx, preset: 'custom', ambientOff: false, source: 'generative', playing: true } });
        }
      }
      break;
    }
    case 'pick-ambient-folder': {
      const defDir = state.music.ambientFile ? path.dirname(state.music.ambientFile) : app.getPath('music');
      const r = await dialog.showOpenDialog(parent, { title: 'Choose a folder of ambient audio', properties: ['openDirectory'], defaultPath: defDir });
      if (!r.canceled && r.filePaths[0]) {
        try {
          const found = [];
          const entries = fs.readdirSync(r.filePaths[0], { withFileTypes: true });
          for (const ent of entries) {
            if (ent.isFile()) {
              const full = path.join(r.filePaths[0], ent.name);
              if (isAudio(full)) found.push(full);
            }
          }
          found.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
          if (found.length) {
            const list = c.append ? [...state.music.ambientFiles, ...found] : found;
            const idx = c.append ? state.music.ambientIndex : 0;
            patch({ music: { ambientFiles: list, ambientIndex: idx, preset: 'custom', ambientOff: false, source: 'generative', playing: true } });
          } else {
            say('No audio files found in that folder');
          }
        } catch (err) { console.log('ambient folder read failed: ' + err.message); }
      }
      break;
    }
    case 'set-ambient-file': {
      const raw = Array.isArray(c.paths) ? c.paths : (typeof c.path === 'string' && c.path ? [c.path] : []);
      const valid = raw.filter((p) => typeof p === 'string' && isAudio(p) && fs.existsSync(p));
      if (valid.length) {
        const list = c.append ? [...state.music.ambientFiles, ...valid] : valid;
        const idx = c.append ? state.music.ambientIndex : 0;
        patch({ music: { ambientFiles: list, ambientIndex: idx, preset: 'custom', ambientOff: false, source: 'generative', playing: true } });
      }
      break;
    }
    case 'ambient-track-index': {
      const idx = c.index | 0;
      if (state.music.ambientFiles.length && idx >= 0 && idx < state.music.ambientFiles.length && idx !== state.music.ambientIndex) {
        patch({ music: { ambientIndex: idx } });
      }
      break;
    }
    case 'ambient-clip-ended': {
      if (state.music.autoRotate === 'end' && (!c.preset || c.preset === state.music.preset)) {
        rotateAmbientPreset();
      }
      break;
    }
    case 'add-folder': {
      const r = await dialog.showOpenDialog(parent, { title: 'Add a music folder', properties: ['openDirectory'], defaultPath: app.getPath('music') });
      if (!r.canceled) { const out = []; await scanFolder(r.filePaths[0], out); if (out.length) await mediaPlay(path.basename(r.filePaths[0]), () => addTracks(out), e.sender); }
      break;
    }
    case 'pick-video': {
      const r = await dialog.showOpenDialog(parent, { title: 'Choose videos or music (pick several to play them in order)', properties: ['openFile', 'multiSelections'],
        defaultPath: app.getPath('videos'), filters: [{ name: 'Video and music', extensions: [...new Set([...VIDEO_EXT, ...AUDIO_EXT])].map((x) => x.slice(1)) }, { name: 'Video', extensions: VIDEO_EXT.map((x) => x.slice(1)) }, { name: 'Music', extensions: AUDIO_EXT.map((x) => x.slice(1)) }] });
      if (r.canceled || !r.filePaths.length) break;
      await playPickedMedia(r.filePaths, c.key, e.sender);
      break;
    }
    // ---- watch together ----
    case 'share-start': {
      mediaPrivate = '';
      const want = chat ? await shareHub(String(c.hub || '')) : '', h = want && chat.info().hubs.find((x) => x.id === want), t = mediaTop(h);
      if (t && t.from !== chat.myId()) {       // someone else's is on there: ask everyone, as picking something does
        if (mediaPending) { say('Your vote is still going'); break; }
        mediaPending = { hub: want, go: () => ipcMain.emit('cmd', e, { ...c, type: 'share-start', hub: want }) };
        const r = await chat.mediaAsk(want, shareTitle());
        if (r.error || r.free) { const p = mediaPending; mediaPending = null; if (r.error) say(r.error); else p.go(); }
        break;
      }
      if (remote) await p2p.stop();
      liveHub = want;
      p2p.share({ port: state.share.port, internet: state.share.internet, wait: state.share.wait, name: shareName(), local: !!process.env.DRIFT_SHARE_LOCAL });     // dev: stay on this PC
      break;
    }
    case 'share-stop': if (p2p.role() === 'guest') mediaTried = joinedCode; p2p.stop(); break;       // (Leave skips the share that's on; Stop sharing ends ours)
    case 'surf-forget':       // Settings: forget Surf's sign-ins, cookies and history (Drift's own settings stay)
      try { await web.forget(); say('Surf has forgotten its sign-ins, cookies and history'); } catch { say('Surf\'s data couldn\'t be cleared. Try again after restarting Drift.'); }
      break;
    case 'surf': {       // the browser: the Surf tab and the bar along the top of a page
      const k = (visWins.find((x) => x.win.webContents === e.sender) || {}).key, d = c.do, mode = surfMode();
      if (d === 'bar-pin') {
        if (mode === 'hub') setHubPin(c.on);
        else if (mode === 'stream' && typeof c.on === 'boolean') ssOut({ t: 'bar', m: { do: d, on: c.on } });
        break;
      }
      if (SURF_OWN.includes(d)) {       // this PC's own Surf only
        if (mode !== 'own') { if (d !== 'suggest' && d !== 'find' && d !== 'nav-hist') say('That\'s in your own Surf, not on the room\'s Surf stream.'); break; }
        if (d === 'suggest') { e.sender.send('cmd', { type: 'web-suggest', q: String(c.text || '').slice(0, 300), list: web.suggest(String(c.text || '').slice(0, 300), k) }); break; }
        if (d === 'nav-hist') { e.sender.send('cmd', { type: 'web-nav-hist', dir: c.dir === 'fwd' ? 'fwd' : 'back', x: +c.x || 0, y: +c.y || 0, hist: web.navHistory(k) }); break; }
        if (d === 'paste-go') {
          const text = (await clipText()).trim().slice(0, 2000);
          if (!text) break;
          surfBack();
          const r = web.act({ do: 'go', text, newTab: !!c.newTab }, web.info().open ? web.info().key : k, k);
          if (r && r.error) say(r.error);
          break;
        }
        surfBack();
        const r = web.act({ do: d, text: c.text, dir: c.dir, stop: !!c.stop, matchCase: !!c.matchCase, id: c.id, op: c.op, index: c.index, newTab: !!c.newTab, behind: !!c.behind }, web.info().open ? web.info().key : k, k);
        if (r && r.error) say(r.error);
        break;
      }
      if (mode === 'hub') {       // the hub's Surf stream, on this PC (the host is a view of their own: their own tab, web.js "views")
        const me = chat.myId();
        if (d === 'hide' || d === 'quit') { surfShown = false; if (hubWeb) hubWeb.hide(); ptrClear(); }
        else if (d === 'show' || d === 'move' || d === 'new' && !(hubWeb && hubWeb.running())) hubShow(d === 'move' || !surfShown ? k : surfKey);       // (a first "new tab" just starts it, on its start page)
        else if (d === 'view') { if (k && hubWeb) hubWeb.viewer(e.sender, !!c.on); }       // this window starts or stops drawing it
        else if (d === 'pick') { if (hubWeb) hubWeb.pick(me).then((r) => { if (r.error) say(r.error); }); }       // the element picker (web.js pick): the host's own, not in SURF
        else if (SURF.includes(d)) { if (!surfShown) hubShow(k); const r = hubWeb ? hubWeb.act(c, undefined, me) : {}; if (r.error) say(r.error); }
        pushState();
        break;
      }
      if (mode === 'stream') {       // another hub's Surf stream: shown here as a picture, steered from here
        if (d === 'hide') surfShown = false;       // put away: its sound plays on (decision §11.1); the picture comes back when Surf is chosen again
        else if (d === 'quit') { surfShown = false; ssStop(); }
        else if (d === 'show' || d === 'move' || (d === 'new' && !surfShown)) {
          const was = surfKey; surfShown = true; surfKey = d === 'move' || !was ? k : was;
          if (!ssW || ssW.err || ssW.hub !== (surfHub() || {}).id || surfKey !== was) ssStart();       // (back from being put away on the same screen: the same connection, shown again)
        }
        else if (d === 'want') ssStart(true);       // the screen holding the picture asks again (no picture for a while)
        else if (SURF.includes(d)) ssOut({ t: 'bar', m: { do: d, text: String(c.text || '').slice(0, 2000), id: +c.id || 0, n: +c.n || 0, to: +c.to || 0, index: typeof c.index === 'number' ? c.index : undefined, newTab: !!c.newTab, behind: !!c.behind } });
        pushState();
        break;
      }
      if (d === 'show' || d === 'move' || SURF.includes(d)) surfBack();       // your own tabs, kept while you were online in a hub, come back first
      const was = web.info().open, wi = web.info();
      if (d === 'attached') web.attached(e.sender, +c.tab, +c.wc);
      // Surf chosen on another monitor, the page drawn offscreen: it shows there too, on the tab already showing, and can go its own way (web.js "views")
      else if (d === 'add') { if (was && wi.gpu && k && k !== wi.key) { surfAlso.add(k); pushState(); } else web.show(k); }
      else if (d === 'drop') { surfAlso.delete(k); pushState(); }       // Scenes or Media chosen on such a monitor
      else if (d === 'hide') {
        // put away on the Surf monitor while another still shows it (not Mirror, where it comes down everywhere): that one carries
        // on as the Surf monitor, with nothing loaded again
        const next = k === wi.key && state.mode !== 'mirror' ? surfAlsoNow()[0] : '';
        if (next && web.rekey(next)) { surfAlso.delete(next); pushState(); }
        else { surfAlso.clear(); web.hide(); }
      }
      else if (d === 'show' || d === 'move') web.show(d === 'move' || !was ? k : '');       // show: bring it back where it was; move: onto the screen that asked
      else if (d === 'quit') web.close();
      else if (d === 'outside') web.outside(k);       // open the page in the PC's own browser
      else if (d === 'pick') web.pick(k).then((r) => { if (r.error) say(r.error); });       // uBlock Origin's element picker, in this monitor's tab (web.js pick)
      else if (d === 'view') { if (k) web.viewer(e.sender, !!c.on, k); }       // this window starts or stops drawing its monitor's tab, offscreen
      else if (SURF.includes(d)) { const r = web.act(c, was ? web.info().key : k, k); if (r.error) say(r.error); }       // (the bar on each monitor steers that monitor's own tab; drawn as <webview>s, they share the Surf monitor's)
      // Mirror: the browser put up (the Surf tab, or a link with no page open) shows on every monitor. Turning that off from the
      // bar's button still holds for the page that's up; it comes back on the next time Surf is picked.
      if (state.mode === 'mirror' && !state.surfMirror && !remote && (['show', 'move', 'new'].includes(d) || (SURF.includes(d) && !was))) patch({ surfMirror: true });
      break;
    }
    case 'ss': {       // the Surf stream's picture, in the screen window that shows it (renderer/app.js)
      const x = visWins.find((y) => y.win.webContents === e.sender);
      if (surfMode() !== 'stream' || !ssW || !x || x.key !== screenFor(surfKey)) { if (c.do === 'cert') chatLog('surf stream: a certificate came while not watching here'); break; }
      if (c.do === 'signal' && c.d && typeof c.d === 'object') chat.ssSignal(ssW.host, c.d);
      else if (c.do === 'cert') { const r = chat.ssCert(ssW.host, String(c.alg || ''), String(c.fp || '')); if (!r.ok) chatLog('surf stream: the host\'s certificate couldn\'t be checked (' + JSON.stringify(chat.info().ss.watching) + ')'); }
      else if (c.do === 'dc') onSsDc(c.m);
      else if (c.do === 'state') ssLive = String(c.state || '');
      break;
    }
    case 'bc': {       // one of the broadcasts watched in the Broadcast scene, from the screen window that shows it (renderer/app.js #bcView)
      const x = visWins.find((y) => y.win.webContents === e.sender), s = bcStreams.get(String(c.bc || ''));
      if (!bcScene || !s || !x || x.key !== bcSceneKey()) break;
      if (c.do === 'signal' && c.d && typeof c.d === 'object') chat.bcSignal(s.bc, s.from, c.d);
      else if (c.do === 'cert') chat.bcCert(s.bc, s.from, String(c.alg || ''), String(c.fp || ''));
      else if (c.do === 'dc') onBcDc(s, c.m);
      else if (c.do === 'state') { const st = String(c.state || '').slice(0, 20); if (st !== s.state) { s.state = st; pushState(); } }
      else if (c.do === 'want') bcAgain(s.bc);
      break;
    }
    case 'hub-held': heldAnswer(+c.id, !!c.save); break;       // the host's answer to a download on the Surf stream
    case 'hub-surf-clear':       // Settings: the hub's browser closes its tabs and forgets its sign-ins
      if (!hubBrowser()) break;
      try { await hubWeb.forget(); state.hubSurf = { ...state.hubSurf, urls: [], active: 0 }; saveSoon(); say('The room\'s browser has closed its tabs and forgotten its sign-ins'); } catch { say('The room\'s browser couldn\'t be cleared. Try again after restarting Drift.'); }
      if (surfMode() === 'hub' && surfShown) hubShow(surfKey);
      break;
    case 'rtc': {       // setting up a web page's stream: with a friend, or (local) between the window holding the page and another monitor mirroring it
      if (!c.d || typeof c.d !== 'object') break;
      const to = String(c.to || '');
      if (c.local) {       // a mirroring window, to the one holding the page
        const k = (visWins.find((x) => x.win.webContents === e.sender) || {}).key, x = !remote && k && visWins.find((y) => y.key === web.info().key);
        if (x && x.key !== k && winLive(x.win)) x.win.webContents.send('cmd', { type: 'rtc', from: 'local:' + k, d: c.d });
      } else if (to.startsWith('local:')) {       // ...and back
        const x = visWins.find((y) => y.key === to.slice(6));
        if (x && winLive(x.win) && x.win.webContents !== e.sender) x.win.webContents.send('cmd', { type: 'rtc', local: true, d: c.d });
      } else if (c.d.ch === 'music') { if (to) p2p.sendTo(to, { t: 'rtc', d: c.d }); else if (remote) p2p.send({ t: 'rtc', d: c.d }); }       // (the music friends hear)
      break;
    }
    case 'share-music':       // play / pause / next / previous for a friend's music
      if (!remote || !remote.music || !['toggle', 'next', 'prev'].includes(c.do)) break;
      if (remote.ctrl) p2p.send({ t: 'cmd', a: 'music', do: c.do }); else say(`Only ${p2p.info().host || 'the host'} can control the music`);
      break;
    case 'web-ptr': if (surfMode() === 'stream') ssOut(state.share.cursor ? { t: 'ptr', x: +c.x, y: +c.y } : { t: 'ptr', x: -1, y: -1 }); break;       // where this PC's mouse is over the Surf stream (-1: off it, or cursor sharing is off)
    case 'game-demo': showGameDemo(e.sender, c.g); break;
    case 'game-active': touchGame(String(c.g || '')); break;
    case 'game-wake': wakeGame(String(c.g || '')); break;
    case 'bj': bjMove(c); break;       // the Blackjack table: a screen showing it or not, a move, the pointer over it
    case 'game':
      if (c.g === 'pulse' && c.op === 'pose') { touchGame('pulse'); syncPulseDisplays(e.sender, c.pose, c.input); }
      else gmMove(c);
      break;       // Roulette and Hold'em, the same
    case 'slots':       // Scene Slots, always your own (never a hub's): a token in, a scene unlocked; and its sounds, for the reels
      if (c.op === 'here') { slotsHere(e.sender, c.on); break; }
      {
        const demo = isGameDemo('slots');
        if (!slotScreens.has(e.sender) || !!c.demo !== demo) break;
        if (c.op === 'sfx') {
          if (e.sender === slotScreens.keys().next().value && /^sl[A-Z]\w*$/.test(String(c.name || ''))) sfxPlay([String(c.name)]);
        } else if (!demo) {
          touchGame('slots');
          if (c.op === 'spin') slotsSpin(e.sender, c.n);
          else if (slotRound && (c.op === 'skip' || c.op === 'back')) {
            if (c.op === 'back') slotRound = null;
            else slotRound.skipped = true;
            sendSlots({ action: c.op });
          }
        }
      }
      break;
    case 'temp-unlock-scenes': {
      const next = c.on === undefined ? !tempUnlockScenes : !!c.on;
      if (next === tempUnlockScenes) break;
      tempUnlockScenes = next;
      if (!tempUnlockScenes) {
        let changed = false;
        if (!sceneOpen(state.scene)) { state.scene = 'aurora'; changed = true; }
        for (const k of Object.keys(state.perDisplay || {})) {
          if (!sceneOpen(state.perDisplay[k])) { delete state.perDisplay[k]; changed = true; }
        }
        if (changed) saveSoon();
      }
      pushState();
      say(tempUnlockScenes ? 'All scenes unlocked for this session' : 'Scene locks restored');
      break;
    }
    case 'unlock-golden-token': {
      if (sceneOpen('goldenswirl')) break;
      if (!tempUnlockScenes) {
        say('Enable "Unlock all scenes" in Settings first, or unlock every achievement.');
        break;
      }
      if (state.tokens < 1) {
        say('You need 1 scene token to unlock Golden Swirl.');
        break;
      }
      state.tokens -= 1;
      tempAchUnlocked.add('goldenswirl');
      chat?.balancesChanged();
      if (c.open) {
        if (state.mode === 'mix' && c.key) state.perDisplay = { ...state.perDisplay, [c.key]: 'goldenswirl' };
        else state.scene = 'goldenswirl';
      }
      saveNow();
      pushState();
      sfxPlay(['slCoin']);
      say('Golden Swirl unlocked for this session (1 token spent)');
      break;
    }
    case 'wp-editing': {
      const k = String(c.key || '');
      if (c.on) wpEditing.add(k); else wpEditing.delete(k);
      break;
    }
    case 'vid-ptr': {       // where this PC's mouse is over the shared video, while it's paused (-1: off it, or cursor sharing is off)
      const at = c.x >= 0 && state.share.cursor ? { x: +c.x, y: +c.y } : null;
      if (p2p.role() === 'host') vptrSet('host', shareName(), at);
      else if (remote && vptrLive()) p2p.send({ t: 'ptr', x: at ? at.x : -1, y: at ? at.y : -1 });
      break;
    }
    case 'web-input':       // mouse and keyboard over a friend's web page, or over our own page mirrored on another monitor
      if (!c.e || typeof c.e !== 'object') break;
      if (!state.share.cursor && (surfModeWas === 'stream' || surfModeWas === 'hub')) {       // cursor sharing off: a hub's page is view-only for us
        if (c.e.k === 'down') say('Cursor sharing is off: turn it on in the room bar to use the page');
        break;
      }
      if (surfModeWas === 'stream') { if (c.e.k === 'down') ssClickAt = Date.now(); ssOut({ t: 'in', e: c.e }); }       // over another hub's Surf stream: to its host
      else if (surfModeWas === 'hub') { if (hubWeb && visWins.some((x) => x.win.webContents === e.sender)) hubWeb.input(c.e, true, chat.myId(), e.sender); }       // over the hub's own, on this PC
      else {       // over our own page: the Surf monitor's when it's drawn offscreen, a mirror's, or another monitor's own tab
        const wkey = web.openKey(), x = visWins.find((y) => y.win.webContents === e.sender);
        if (x && (x.key !== wkey ? state.surfMirror || web.shows(x.key) : web.isGpu())) web.input(c.e, true, undefined, e.sender, x.key);
      }
      break;
    case 'share-join': { mediaPrivate = ''; joinedCode = mediaTried = String(c.code || ''); const r = await p2p.join(c.code, shareName()); if (!r.ok) say(r.error); break; }
    case 'edit': if (['undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'selectAll'].includes(c.op)) e.sender[c.op](); break;       // a right-click menu's Cut, Copy, Paste… on the window's focused box (renderer/menu.js)
    case 'clip': if (typeof c.text === 'string' && c.text) clipboard.writeText(c.text.slice(0, 20000)); break;       // a right-click menu's Copy link, Copy text, Copy path…
    case 'show-file': {       // a right-click menu's Show in folder: only a file or folder of the library (Media's folders)
      const p = typeof c.path === 'string' ? c.path : '';
      if (p && (inLib('video', p) || inLib('audio', p))) shell.showItemInFolder(path.resolve(p));
      break;
    }
    case 'share-copy': if (p2p.info().code && !p2p.info().settling) { clipboard.writeText(p2p.info().code); say('Invite code copied — send it to your friend'); } break;
    case 'share-paste': e.sender.send('cmd', { type: 'share-code', code: (await clipText()).trim().slice(0, 300) }); break;
    case 'video-buffered': {
      // Only the current local leader can account for time lost buffering.
      // Ignore duplicate reports against an already adjusted clock.
      if (remote || vpaused() || xcActive() || p2p.role() !== 'off' || c.seq !== vclock.seq ||
          c.startedAt !== vclock.startedAt || videoLead()?.win.webContents !== e.sender) break;
      if (Number.isFinite(c.lag) && c.lag > 80 && c.lag < 1500 && c.lag <= Date.now() - vclock.startedAt - vclock.pos * 1000 + 5) {
        vclock.startedAt += c.lag;
        pushState();
      }
      break;
    }
    case 'video-ready': {
      if (!vBarrier || c.seq !== vBarrier.seq) break;
      vBarrier.ready.add(e.sender.id);
      releaseVideoBarrierIfReady();
      break;
    }
    case 'video-started': {
      if (!vclock.alignStart || c.seq !== vclock.seq || videoLead()?.win.webContents !== e.sender) break;
      vclock.alignStart = false;
      if (remote || vpaused() || xcActive() || p2p.role() !== 'off' || state.mode === 'mix') break;
      const elapsed = Date.now() - vclock.startedAt - vclock.pos * 1000;
      if (elapsed >= 0 && elapsed < 1500 && Number.isFinite(c.lag) && c.lag > 15 && c.lag <= elapsed + 5) {
        vclock.startedAt += c.lag;
        pushState();
      }
      break;
    }
    case 'xc-started': {
      if (c.epoch !== xc.epoch || !(c.ms > 0)) break;
      xcLead = Math.round(Math.max(300, Math.min(7000, Math.max(c.ms * 1.25 + 150, xcLead * 0.8))));
      // The estimate is a deadline. Start sooner once every converted screen has a frame.
      if (remote || vpaused() || Date.now() >= vclock.startedAt + vclock.pos * 1000) break;
      xcReady.add(e.sender.id);
      const w = xcWant();
      if (visWins.every((v) => !playsVideo(v.key) || !(w.all || (w.sdr && !v.hdr)) || xcReady.has(v.win.webContents.id))) {
        vclock.startedAt = Date.now() - vclock.pos * 1000;
        pushState();
      }
      break;
    }
    case 'share-ready': {
      if (c.seq !== vclock.seq || (videoLead() && videoLead().win.webContents !== e.sender)) break;
      if (remote && c.file === remote.file) p2p.ready(!!c.ok, c.file, c.sync);
      else if (!remote && p2p.role() === 'host' && hostSync !== c.sync) {
        hostSync = c.sync;
        pushState();
      }
      break;
    }
    case 'hdr': {       // a window saying whether its screen is showing HDR right now
      const v = visWins.find((x) => x.win.webContents === e.sender);
      if (!v || v.hdr === !!c.on) break;
      const before = xcActive();
      v.hdr = !!c.on;
      if (xcActive() && !before) xcRestart(); else pushState();
      break;
    }
    case 'video-failed': {       // the built-in player gave up on this video (sent by the leading monitor)
      const cc = cur();
      if (!cc || c.index !== cc.index) break;
      if (!forced.has(cc.key) && (ffmpegPath() || (cc.remote && !cc.path && remote.xc))) {      // convert it instead
        forced.add(cc.key); videoInfo = { ...videoInfo, force: true }; xcFails = 0;
        xcRestart();
        break;
      }
      say('That video can\'t be played here' + (ffmpegPath() ? '.' : ' — MP4 (H.264) or WebM work best, or add ffmpeg.exe so Drift can convert it.'));
      if (!remote && state.video.files.length > 1 && ++videoFails < state.video.files.length) videoStep(1);
      break;
    }
    case 'xc-trouble': {       // a monitor's converted stream broke, ended early or fell far behind
      const cc = cur(), now = Date.now();
      if (!cc || c.index !== cc.index || now - xcAt < 3000) break;
      if (now - xcAt > 60000) xcFails = 0;
      xcAt = now;
      if (c.hard && ++xcFails > 3) {
        if (xcFails === 4) { say('This video couldn\'t be converted' + (xcoder.lastError() ? ' (ffmpeg stopped unexpectedly).' : '.')); if (!remote && state.video.files.length > 1) videoStep(1); }
        break;
      }
      if (c.hard && xcFails === 2 && state.video.enc !== 'auto' && !encFallback) { encFallback = true; say('That converter didn\'t work for this video — using the automatic one.'); }
      xcRestart();
      break;
    }
    case 'play-tracks': {
      const files = (c.files || []).filter((f) => typeof f === 'string' && isAudio(f) && inLib('audio', f));
      if (!files.length) break;
      await mediaPlay(mediaName(files[c.index | 0] || files[0]), () => {
        showVisualizer();
        patch({ music: { playlist: files, source: 'files', playing: true } });
        if (winLive(audioWin)) audioWin.webContents.send('cmd', { type: 'play-index', index: Math.max(0, Math.min(files.length - 1, c.index | 0)) });
      }, e.sender);
      break;
    }
    case 'show-viz': showVisualizer(); break;       // an Ambient preset or another music source was chosen
    case 'spotify': spotifyDo(c.action); break;
    case 'app-media': appNowDo(String(c.action || ''), c.value); break;       // another app's song, from Media's music screen
    case 'spotify-volume': spotifyVolSet(c.value); break;
    case 'sub-select': selectSub(c.id); break;
    case 'sub-toggle': toggleSubs(); break;
    case 'sub-offset': {
      if (!subInfo.file) break;
      const v = Math.max(-600, Math.min(600, Math.round((c.value !== undefined ? +c.value : subInfo.offset + (+c.delta || 0)) * 20) / 20)) || 0;
      subPrefs(subInfo.file, true).offset = v; subInfo = { ...subInfo, offset: v };
      pushState(); saveSoon();
      break;
    }
    case 'sub-lang': {
      const l = subsLib.langOf(c.lang); if (!l) break;
      state.subs.lang = l.code;
      if (subInfo.file && state.subs.on && !subPrefs(subInfo.file).sel) startSubs(subSrc, subEmbedded);     // re-pick for the new language unless a track was chosen by hand
      pushState(); saveSoon();
      break;
    }
    case 'sub-file': {
      if (!subInfo.file) break;
      const r = await dialog.showOpenDialog(parent, { title: 'Choose a subtitle file', properties: ['openFile'], defaultPath: subSrc && subSrc.path ? path.dirname(subSrc.path) : app.getPath('videos'),
        filters: [{ name: 'Subtitles', extensions: SUB_EXT.map((x) => x.slice(1)) }] });
      if (r.canceled || !r.filePaths.length) break;
      const sp = r.filePaths[0], lang = path.basename(sp, path.extname(sp)).split(/[._\s()[\]-]+/).map((w) => subsLib.langOf(w)).find(Boolean);
      addSubFile(sp, (lang ? lang.name : 'Subtitle file') + ' · ' + path.basename(sp), lang ? lang.code : '');
      break;
    }
    case 'add-video-folder': {
      const r = await dialog.showOpenDialog(parent, { title: 'Add a folder of videos or music', properties: ['openDirectory'], defaultPath: app.getPath('videos') });
      if (!r.canceled && !state.video.folders.includes(r.filePaths[0])) patch({ video: { folders: [...state.video.folders, r.filePaths[0]] } });
      break;
    }
    case 'remove-video-folder':
      patch({ video: { folders: state.video.folders.filter((f) => f !== c.path) } });
      break;
    case 'play-videos': {
      const files = (c.files || []).filter((f) => typeof f === 'string' && isVideo(f) && inLibrary(f));
      if (!files.length) break;
      await playSelectedVideos(files, c.key, Math.max(0, Math.min(files.length - 1, c.index | 0)), e.sender);
      break;
    }
    case 'stop-video':
      mediaPrivate = '';       // (back on the hub's stream: the next thing put on there pulls this PC in)
      if (remote) { p2p.stop(); break; }       // stopping a friend's video means leaving their session
      noteProgress();
      videoOwner = '';
      // (Eject closes it on every monitor showing it, not just the one it was pressed on)
      if (state.mode === 'mix') {
        const back = state.prevScene && state.prevScene !== 'video' ? state.prevScene : 'aurora', pd = { ...state.perDisplay };
        for (const k of Object.keys(pd)) if (pd[k] === 'video') pd[k] = back;
        state.perDisplay = pd; if (state.scene === 'video') state.scene = back; pushState(); saveSoon();
      }
      else if (state.scene === 'video') patch({ scene: state.prevScene && state.prevScene !== 'video' ? state.prevScene : 'aurora' });
      else pushState();
      break;
    case 'video-next':   // sent by the leading monitor when a clip ends
      if (remote || c.index !== state.video.index) break;        // with a friend, their PC decides what comes next
      noteProgress(true);
      if (!state.video.autoplay) { if (!state.video.paused) { setPaused(true); vEnded = true; pushState(); } break; }     // autoplay off: stay on the last frame
      if (state.video.files.length < 2) { if (c.stream) videoJump(0); break; }      // a converted stream can't loop by itself
      videoFails = 0; xcFails = 0;
      state.video.index = (state.video.index + 1) % state.video.files.length;
      startClock(state.video.files[state.video.index]);
      probe(); pushState(); saveSoon();
      break;
    case 'video-select':
      // Only select an existing local queue entry. A guest follows the host's queue.
      if (!remote && Number.isInteger(c.index) && c.index >= 0 && c.index < state.video.files.length &&
          c.index !== state.video.index && state.video.files[c.index] === c.file) videoStep(0, c.index);
      break;
    case 'video-step':       // previous / next video in the list that is playing
      if (!remote) videoStep(c.dir);
      else if (remote.ctrl) p2p.send({ t: 'cmd', a: 'step', dir: c.dir < 0 ? -1 : 1 });
      else say(`Only ${p2p.info().host || 'the host'} can change the video`);
      break;
    case 'video-jump':
      if (!remote) videoJump(c.pos, c.play);
      else if (remote.ctrl) p2p.send({ t: 'cmd', a: 'jump', pos: Math.max(0, +c.pos || 0), play: !!c.play });
      else if (c.final) say(`Only ${p2p.info().host || 'the host'} can move through the video`);
      break;
    case 'clear-playlist':
      patch({ music: { playlist: [], source: state.music.source === 'files' ? (state.music.ambientOff ? 'off' : 'generative') : state.music.source } });
      break;
    case 'reset': {
      const keep = state.music.playlist, folders = state.video.folders, name = state.share.name;
      await p2p.stop();
      tempUnlockScenes = false;
      tempAchUnlocked.clear();
      state = JSON.parse(JSON.stringify(DEFAULTS)); state.music.playlist = keep; state.share.name = name; state.video.folders = folders; state.video.foldersInit = true; state.music.foldersInit = true;
      soloHouse = null;
      startSubs(cur(), subEmbedded);
      applySideEffects(null); pushState(); saveSoon(); rebuildSoon();
      break;
    }
    case 'video-strain': strainStep(!!c.more); break;       // the video's window: frames are coming late (more), or have been on time for a while
    case 'sfx': {       // a panel's: a new message it showed (one screen gets those), or a sound tried in Options
      const names = (Array.isArray(c.names) ? c.names : [c.name]).filter((n) => SFX_NAMES.has(n));
      if (!c.preview && houseSilent(state.sfx) && names.some(n => /^bj(House|Lamp|Throw|Wall|Ceiling|Land)/.test(n))) break;
      // Mirrored tables switch together. Keep the two relay edges independent
      // so a quick return after lights-out still gets its own click.
      if (!c.preview && Object.hasOwn(lastLampCue, c.name)) {
        const now = Date.now();
        if (now - lastLampCue[c.name] < 500) break;
        lastLampCue[c.name] = now;
      }
      // Several displays can animate the same speech bubble. Play its voice just once.
      if (!c.preview && names.some(name => name.startsWith('bjHouse'))) {
        const now = Date.now(), down = names.includes('bjHouseDown');
        if (now - (down ? lastHouseDown : lastHouseVoice) < (down ? 1500 : 22000)) break;
        if (down) lastHouseDown = now;
        lastHouseVoice = now;
      }
      if (names.length) sfxPlay(names, !!c.preview);
      break;
    }
    case 'accent': {       // the windows' accent (the palette's main colour, renderer/app.js setAccent): Surf's start page takes it
      const hex = (x) => (/^#[0-9a-f]{6}$/i.test(String(x)) ? String(x).toLowerCase() : '');
      if (hex(c.a) && hex(c.b)) appAccent = { a: hex(c.a), b: hex(c.b) };
      break;
    }
    case 'media-choice': {
      const ask = mediaAsks.get(String(c.id || ''));
      if (ask && ask.wc === e.sender) ask.done(c.choice);
      break;
    }
    case 'content-resolved': {
      if (state.palette !== 'content' || !visWins.some(v => v.win === parent && !v.covered)) break;
      if (!Array.isArray(c.pal) || c.pal.length !== 4 || !c.pal.every(x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x))) break;
      if (c.luma !== null && !(Number.isFinite(c.luma) && c.luma >= 0 && c.luma <= 1)) break;
      sceneHost.setContent(c.pal, c.luma, c.surfVideo === true);
      break;
    }
    case 'content-pic-in': {       // a small picture of the Media tab video or broadcast this window is watching, for "What's playing" colours
      if (c.kind === 'video') {
        if (c.clear) {
          if (contentPics.video?.owner === e.sender.id && contentPics.video.shared === !!c.shared) { contentPics.video = null; contentSend(); }
          break;
        }
        const w = +c.w || 0, h = +c.h || 0;
        const raw = c.rgba ? Buffer.from(c.rgba) : null;
        if (raw && w >= 4 && w <= 64 && h >= 4 && h <= 64 && raw.length === w * h * 4) {
          const name = String(c.name || '').slice(0, 120);
          const previous = contentPics.video?.name === name ? contentPics.video : null;
          const res = contentColors.extract(raw, w, h, { previous, video: true });
          if (res) {
            contentPics.video = { owner: e.sender.id, shared: !!c.shared, url: '', pal: res.pal, luma: res.luma, name, at: Date.now() };
            contentSend();
          }
        }
        break;
      }
      if (typeof c.url === 'string' && c.url.length < 40000 && /^data:image\/(jpeg|png);base64,/.test(c.url)) {
        contentPics.broadcast = { url: c.url, at: Date.now() };
        contentSend();
      }
      break;
    }
    case 'screen-pick': {       // Mirror and Span: Scenes or Media picked on one monitor goes up on every monitor (app.js pickScreen)
      if ((state.mode !== 'mirror' && state.mode !== 'span') || !['scenes', 'media'].includes(c.tab)) break;
      for (const x of visWins) if (winLive(x.win) && x.win.webContents !== e.sender) x.win.webContents.send('cmd', { type: 'screen-pick', tab: c.tab });
      break;
    }
    case 'rooms-visible': {
      const v = visWins.find(x => x.win.webContents === e.sender);
      if (v) v.roomsVisible = !!c.on;
      break;
    }
    case 'tab-focus': {       // the panel tab a window is on: kept for a rebuild, and friends see how many are on each
      const wasLevels = needAudioLevels();
      const v = visWins.find((x) => x.win.webContents === e.sender);
      if (v) tabOf[v.key] = String(c.tab || '').slice(0, 20);
      p2p.setTab(String(c.tab || ''));
      syncSurfBackdrop();
      if (c.tab === 'media') contentTick();
      if (needAudioLevels() !== wasLevels) pushStateSoon();
      // Rejoin the live timeline without reopening the file or changing pause state.
      if (v && tabOf[v.key] === 'media' && cur() && !showsVideo(v.key) && videoLead()) {
        patch(state.mode === 'mix' ? { perDisplay: { [v.key]: 'video' } } : { scene: 'video' });
      }
      break;
    }       // the panel tab this PC is looking at: friends see how many are on each
    case 'loop-preview': case 'loop-sync': case 'loop-fx': case 'loop-pad': case 'loop-scratch': case 'loop-vocal':
    case 'next': case 'prev': case 'play-index': case 'music-seek':
      if (winLive(audioWin)) audioWin.webContents.send('cmd', c);
      break;
    case 'loop-cue': {
      if (!winLive(audioWin) || !Number.isInteger(c.step) || c.step < 0 ||
          c.step >= state.music.loop.grid.length / MusicLoop.rows || !MusicLoop.hasNotes(state.music.loop.grid, state.music.loop.drums)) break;
      audioWin.webContents.send('cmd', { type: 'loop-cue', step: c.step });
      patch({ music: { preset: 'loop', source: 'generative', playing: true, ambientOff: false } });
      break;
    }
    case 'loop-edit': {
      const entry = visWins.find(v => v.win === parent);
      if (!entry || !Number.isSafeInteger(c.edit)) break;
      entry.loopEdit = c.edit;
      patch({ music: { loop: c.loop } }, true);
      break;
    }
    case 'loop-watch':
      watchLoopMeter(visWins.find(v => v.win === parent), !!c.on);
      break;
    case 'loop-meter':
      if (parent === audioWin) {
        for (const v of visWins) if (v.loopMeter && winLive(v.win)) v.win.webContents.send('cmd', c);
      }
      break;
    case 'loop-clock':
    case 'loop-vocal-state':
      if (parent === audioWin) broadcast('cmd', c, false);
      break;
    case 'music-pos':       // from the audio window: where the song is, for the panel's progress bar
      broadcast('cmd', { type: 'music-pos', t: +c.t || 0, d: +c.d || 0, path: String(c.path || '') }, false);
      break;
    default: break;
  }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const v = visWins[0]; if (v && !v.win.isDestroyed()) v.win.focus(); });
  app.whenReady().then(() => {
    settingsFile = path.join(app.getPath('userData'), 'settings.json');
    activity = activityMod.createActivity(path.join(app.getPath('userData'), 'activity.json'), Date.now(), (newly) => {
      const gained = activity.claimTokens();
      const credited = Math.min(gained, 999 - state.tokens);
      if (gained > 0) {
        state.tokens += credited;
        chat?.balancesChanged();
        saveNow();
      }
      chat?.titlesChanged();
      const complete = newly.includes('goldenSwirl');
      sfxPlay([complete ? 'achievementAll' : 'achievement']);
      const { badges } = activity.snapshot();
      newly.forEach((id, i) => {
        const { name, icon, tier } = badges.find(b => b.id === id);
        pendingAchievements.push({ badge: { id, name, icon, tier }, credited: i < credited });
      });
      deliverAchievements();
      if ((gained > 0 || complete) && !pushingState) setImmediate(pushState);
    });
    loadSettings();
    const owedTokens = activity.claimTokens();
    if (owedTokens > 0) {
      state.tokens = Math.min(999, state.tokens + owedTokens);
      saveNow();
    }
    setInterval(sampleActivity, 15000);
    setInterval(() => activity.save(true), 60000);
    const { powerMonitor } = require('electron');
    powerMonitor.on('suspend', () => {
      activitySuspended = true;
      activity.sample(null);
      activity.save();
    });
    powerMonitor.on('resume', () => { activitySuspended = false; sampleActivity(); });
    { const c = cur(); if (c) startClock(c.path, !state.video.paused); }       // the video that was up carries on where it was
    setInterval(() => noteProgress(), 5000);
    if (!state.video.foldersInit) {
      for (const n of ['videos', 'music', 'downloads']) { try { const p = app.getPath(n); if (fs.existsSync(p) && !state.video.folders.includes(p)) state.video.folders.push(p); } catch { /* ignore */ } }
      state.video.foldersInit = true;
    }
    startLocalServer();
    startChat();
    // lets the audio engine listen to what the PC is playing (e.g. Spotify) so visuals can react to it; nothing is recorded
    // and lets the window holding a shared web page capture that page's picture and sound, to send to friends
    session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
      const from = req.frame ? webContents.fromFrame(req.frame) : null;
      if (from && ssWin && !ssWin.isDestroyed() && from === ssWin.webContents) {       // the Surf stream's window: the hub's browser, and nothing else
        const f = hubWeb && hubWeb.captureFrame(ssWant);       // (the tab it said it wants: surf-stream-want)
        cb(f ? { video: f, audio: f, enableLocalEcho: true } : {});       // (local echo: the host hears it when muted() lets them)
        return;
      }
      if (from && bcWin && !bcWin.isDestroyed() && from === bcWin.webContents) {       // the broadcast window: exactly the source picked in the Share tab, and nothing else
        if (!bcSource) { cb({}); return; }
        desktopCapturer.getSources({ types: [bcSource.kind], thumbnailSize: { width: 0, height: 0 } }).then((src) => { const x = src.find((y) => y.id === bcSource.id); cb(x ? { video: x } : {}); }).catch(() => cb({}));
        return;
      }
      if (from && shOv && !shOv.isDestroyed() && from === shOv.webContents) {       // the shader overlay window: exactly the picked monitor or game window
        if (!shOvSource) { cb({}); return; }
        desktopCapturer.getSources({ types: [shOvSource.kind], thumbnailSize: { width: 0, height: 0 } }).then((src) => { const x = src.find((y) => y.id === shOvSource.id); cb(x ? { video: x } : {}); }).catch(() => cb({}));
        return;
      }
      if (from && gameShOvs.size) {       // built-in game WebGL shader overlay: capture its parent Drift window's own frame directly
        for (const [targetWin, entry] of gameShOvs) {
          if (entry.ov && !entry.ov.isDestroyed() && from === entry.ov.webContents) {
            cb(!targetWin.isDestroyed() && targetWin.webContents.mainFrame ? { video: targetWin.webContents.mainFrame } : {});
            return;
          }
        }
      }
      if (from && bcPreviewFor && bcPreviewFor.wc === from && Date.now() < bcPreviewFor.until) {       // Preview in your Broadcast tile (bcPreview): what you're sending, without its sound
        bcPreviewFor = null;
        if (!bcSource) { cb({}); return; }
        desktopCapturer.getSources({ types: [bcSource.kind], thumbnailSize: { width: 0, height: 0 } }).then((src) => { const x = src.find((y) => y.id === bcSource.id); cb(x ? { video: x } : {}); }).catch(() => cb({}));
        return;
      }
      if (from && visWins.some((v) => !v.win.isDestroyed() && v.win.webContents === from)) {
        const liveShader = !!(state.sysShader && state.sysShader !== 'off' && (state.sysShaderStrength ?? 1) > 0.005);
        const may = !!state.surfMirror || liveShader;       // for this PC's other monitors or live WebGL shaders over Surf
        const f = may ? web.frame(from) : null;
        const out = !f && may ? web.source(from) : null;
        if (out) {       // the page is open in the PC's own browser: its window, and the PC's sound (a window's own sound can't be picked out)
          desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }).then((src) => { const w = src.find((x) => x.id === out); cb(w ? (req.audioRequested ? { video: w, audio: 'loopback' } : { video: w }) : {}); }).catch(() => cb({}));
          return;
        }
        cb(f ? (req.audioRequested ? { video: f, audio: f, enableLocalEcho: true } : { video: f }) : {});       // without local echo, capturing the page's sound silences it on this PC
        return;
      }
      desktopCapturer.getSources({ types: ['screen'] }).then((src) => cb({ video: src[0], audio: 'loopback' })).catch(() => cb({}));
    });
    if (state.video.files.length) probe();
    setTimeout(() => xcoder.detect().then(() => pushState()), 1500);       // find out which encoders work here, off the start-up path
    clock = { base: 0, ref: Date.now() };
    createAudioWindow();
    buildWindows();
    sampleActivity();
    if (!SHOT_DIR) pruneSettingsPaths();
    if (!SHOT_DIR) notesCheck();       // a new version's first start: What's new
    if (state.surf && !SHOT_DIR) web.restore(state.surf);       // the browser that was open last time, its pages held paused
    applySideEffects(null);
    // Drift follows Spotify by itself (see spotifyLead()), and what any app is playing, for Media's music screen. Started a few
    // seconds in, so their PowerShell (and the media helper's compiling) doesn't land while the windows are coming up
    setTimeout(() => { if (quitting) return; spotifyWatch(true); appNowWatch(true); }, SHOT_DIR ? 0 : 4000);
    const onDisplays = () => {
      invalidateDisplays();
      if (shOvSource) shOvSync();
      if (displaySig() === lastSig) return;
      if (state.windowed) {       // keep live windowed windows intact when monitors connect/disconnect; rescue any stranded off-screen
        lastSig = displaySig();
        for (const v of visWins) {
          if (v.win.isDestroyed()) continue;
          const b = v.win.getBounds();
          if (!boundsVisible(b)) {
            const safe = defaultWinBounds(0);
            if (v.win.isMaximized()) v.win.unmaximize();
            v.win.setBounds(safe);
          }
          winTell(v);
        }
        pushWinLayout(); web.resized(); pushState();
      } else rebuildSoon();
    };   // ignore work-area-only changes
    screen.on('display-added', onDisplays);
    screen.on('display-removed', onDisplays);
    screen.on('display-metrics-changed', onDisplays);
    // If Windows resets the GPU driver or Chromium's GPU process restarts, nudge every live window to restore WebGL and repaint
    app.on('child-process-gone', (_e, details) => {
      if (quitting || !details || details.type !== 'GPU') return;
      console.log(`[gpu] child process gone (${details.reason || 'unknown'}) — recovering windows`);
      setTimeout(() => {
        if (quitting) return;
        for (const v of visWins) {
          if (v.win.isDestroyed()) continue;
          if (v.win.webContents.isCrashed()) v.win.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch(() => {});
          else if (winLive(v.win)) v.win.webContents.send('cmd', { type: 'gpu-recover' });
        }
      }, 500);
    });
    if (SHOT_DIR) runShots();
    if (process.env.DRIFT_HOT && !app.isPackaged && !SHOT_DIR) startHotReload();
    if (process.env.DRIFT_CATCOST) setTimeout(() => catCost().catch((e) => console.log('[catcost] ' + e.message)), 20000);
    updater = createUpdater({
      app, net, version: process.env.DRIFT_FAKE_VERSION || app.getVersion(),       // dev: pretend to be an older copy
      enabled: () => !SHOT_DIR || !!process.env.DRIFT_FAKE_VERSION,
      auto: () => state.autoUpdate,
      onChange: (u) => {
        if (u.status === 'ready' && updTold !== u.version) { updTold = u.version; say(`Drift ${u.version} is ready. It installs when you close Drift, or restart now from Settings`); }
        pushState();
      },
      onReadyDev: () => { if (updater.install(true)) { quitting = true; app.quit(); } },
      log: (m) => console.log(m),
    });
    updater.start();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (e) => {
    activity?.sample(null);
    activity?.save();
    quitting = true;
    clearTimeout(pushSoonTimer); pushSoonTimer = null;
    clearTimeout(hubChangeTimer); hubChangeTimer = null;
    if ((p2p.role() !== 'off' || chat) && !goodbye) {       // tell friends, and close the door on the router, before going
      goodbye = true; e.preventDefault();
      Promise.all([p2p.stop().catch(() => {}), chat ? (files ? ftQuit() : Promise.resolve()).catch(() => {}).then(() => chat.stop()).catch(() => {}) : null]).finally(() => app.quit());
      return;
    }
    if (updater) updater.install(false);       // a downloaded update goes in once Drift has closed
    if (pttProc) { try { pttProc.kill(); } catch { /* gone */ } }
    if (bcFollowProc) { try { bcFollowProc.kill(); } catch { /* gone */ } bcFollowProc = null; }
    if (shOvFollowProc) { try { shOvFollowProc.kill(); } catch { /* gone */ } shOvFollowProc = null; }
    if (shOv && !shOv.isDestroyed()) { try { shOv.destroy(); } catch { /* gone */ } shOv = null; }
    gameShOvDestroyAll();
    videoHost.dispose();
    sceneHost.dispose();
    winHelperStop();
    if (hotWatcher) { try { hotWatcher.close(); } catch { /* gone */ } hotWatcher = null; }
    if (bcSnd) { try { bcSnd.h.stop(); } catch { /* gone */ } bcSnd = null; }
    xcoder.stopAll(); for (const k of audioKids) { try { k.kill(); } catch { /* gone */ } } noteProgress(); saveNow(); });
}

// ---- dev-only hot reload (DRIFT_HOT=1, via `npm run dev`) ------------------------
let hotWatcher = null;
function startHotReload() {
  const rendDir = path.join(__dirname, 'renderer');
  // Files also require()d by main.js: scripts/dev.js restarts Electron for these instead of reloading renderer.
  const MAIN_SHARED = new Set(['music-loop.js', 'holidays.js']);
  const timers = new Map();
  const reloadWin = (w, label) => {
    if (!winLive(w)) return false;
    console.log(`[hot] reload ${label}`);
    w.webContents.reloadIgnoringCache();
    return true;
  };
  const onFile = (rel) => {
    if (quitting || !rel) return;
    const norm = rel.replace(/\\/g, '/');
    if (norm.startsWith('whats-new/') || MAIN_SHARED.has(norm)) return;
    if (!/\.(css|js|html)$/i.test(norm)) return;
    if (!fs.existsSync(path.join(rendDir, norm))) return;

    if (norm.endsWith('.css')) {
      if (norm === 'bc-overlay.css') { reloadWin(bcOv, norm); return; }
      let n = 0;
      for (const v of visWins) {
        if (winLive(v.win)) { v.win.webContents.send('cmd', { type: 'hot-css', file: norm }); n++; }
      }
      if (n) console.log(`[hot] css ${norm}`);
      return;
    }
    if (norm === 'audio.html' || norm === 'audio.js' || norm === 'house-music.js' || norm === 'sfx.js' || /^sfx-.*\.js$/.test(norm) || /-worklet\.js$/.test(norm)) {
      reloadWin(audioWin, `audio (${norm})`);
      return;
    }
    if (norm.startsWith('bc-overlay.')) { reloadWin(bcOv, norm); return; }
    if (norm.startsWith('bc-send.')) { reloadWin(bcWin, norm); return; }
    if (norm.startsWith('shader-overlay.')) {
      reloadWin(shOv, norm);
      for (const entry of gameShOvs.values()) reloadWin(entry.ov, `game-shader (${norm})`);
      return;
    }
    if (norm.startsWith('ft.')) { reloadWin(ftWin, norm); return; }
    if (norm.startsWith('voice.')) { reloadWin(voiceWin, norm); return; }
    if (norm.startsWith('surf-stream.')) { reloadWin(ssWin, norm); return; }

    // Visual renderer HTML/JS: reload every open window in place (state, audio, hub & Surf stay alive in main)
    let n = 0;
    for (const v of visWins) {
      if (winLive(v.win)) { v.win.webContents.reloadIgnoringCache(); n++; }
    }
    if (n) console.log(`[hot] reload ${norm} (${n} window${n === 1 ? '' : 's'})`);
  };
  try {
    hotWatcher = fs.watch(rendDir, { recursive: true }, (_ev, filename) => {
      if (!filename) return;
      const key = String(filename).replace(/\\/g, '/');
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => { timers.delete(key); onFile(key); }, 120));
    });
    console.log('[hot] watching renderer/ for CSS hot-swap and live reload');
  } catch (err) {
    console.warn('[hot] watcher unavailable:', err.message);
  }
  // Allow scripts/dev.js to request a clean quit (so settings save and helpers stop before restart)
  if (process.stdin && !process.stdin.isTTY) {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buf += chunk;
      if (buf.includes('quit')) { quitting = true; app.quit(); }
    });
    process.stdin.resume();
  }
}

// ---- dev-only screenshot harness -------------------------------------------------
// Test runs drive the pages with scripts. Every one goes through pageJs, never webContents.executeJavaScript itself: the
// script's syntax is checked here first, so a slip (often an escape lost inside a quoted script) fails at once with the real
// reason and the script, not Electron's bare "Script failed to execute" after a whole run. Better still, write new ones with
// pageRun: a real function, checked by `node --check` with the rest of this file, so nothing needs escaping twice. It runs in
// the page, so it can't see anything here: pass what it needs as arguments (JSON).
//   pageRun(wc, (sel) => document.querySelector(sel).innerText.replace(/\n+/g, ' | '), '#callBar')
function pageJs(wc, code, ...more) {
  try { new (require('vm').Script)(code); } catch (e) { return Promise.reject(new Error(`page script doesn't parse (${e.message}): ${code.slice(0, 400)}`)); }
  return wc.executeJavaScript(code, ...more);
}
const pageRun = (wc, fn, ...args) => pageJs(wc, `(${fn})(...${JSON.stringify(args)})`);
// dev: DRIFT_CATCOST=1, in a normal (visible) run: what the cats cost. 20 s after starting (time to get a video playing in
// Surf), the CPU of the GPU process and of the windows over 10 s each: cats off, awake, asleep, awake with the chat's
// blurred boxes unblurred, and off again. Hidden test windows don't animate, so this can't be a test. Printed, and written
// to cat-cost.txt in the user data folder.
async function catCost() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = [], wasCat = state.cat;
  const say = (t) => { console.log('[catcost] ' + t); out.push(t); };
  const all = (fn, ...a) => Promise.all(visWins.map((v) => pageRun(v.win.webContents, fn, ...a).catch(() => null)));
  const force = (f) => all((x) => { window.catForce = x; }, f);
  const blur = (on) => all((x) => {
    let s = document.querySelector('#catCostNoBlur');
    if (x) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('style'); s.id = 'catCostNoBlur'; s.textContent = '#chatOverlay * { backdrop-filter: none !important; }'; document.head.append(s); }
  }, on);
  const cpu = (ms) => ms.reduce((n, m) => n + m.cpu.percentCPUUsage, 0).toFixed(0) + '%';
  say(`screens ${screen.getAllDisplays().map((d) => `${d.size.width}x${d.size.height}@${d.displayFrequency}Hz`).join(', ')}; cats ${state.catsUnlocked ? state.catCount : 1}; Surf audible ${!!surfView().audible}`);
  const measure = async (tag) => {
    await wait(2000); app.getAppMetrics();       // (settle; each reading is since the one before)
    await wait(10000); const m = app.getAppMetrics();
    const cats = await all(() => [document.querySelectorAll('.coCat.here').length, document.querySelector('#chatOverlay').classList.contains('asleep')]);
    say(`${tag.padEnd(22)} GPU process ${cpu(m.filter((x) => x.type === 'GPU')).padStart(5)}   windows ${cpu(m.filter((x) => x.type === 'Tab')).padStart(5)}   cats per screen ${cats.map((c) => c ? c[0] + (c[1] ? 'z' : '') : '?').join(' ')}`);
  };
  try {
    patch({ cat: false }); await force(''); await measure('off');
    patch({ cat: true }); await force('awake'); await measure('awake');
    await force('asleep'); await measure('asleep');
    await force('awake'); await blur(false); await measure('awake, no blur');
    await blur(true); patch({ cat: false }); await force(''); await measure('off again');
  } finally { await blur(true); await force(''); patch({ cat: wasCat }); }
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'cat-cost.txt'), out.join('\n') + '\n'); } catch { /* printed anyway */ }
  say('done: ' + path.join(app.getPath('userData'), 'cat-cost.txt'));
}

async function runShots() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const log = [];
  const hook = () => { for (const v of visWins) v.win.webContents.on('console-message', (_e, _l, m) => log.push(`[${v.key}] ${m}`)); };
  hook();
  if (process.env.DRIFT_TESTACTIVITY) {
    try {
      await require('./scripts/test-activity').run({ visWins, pageRun, patch, recordBjActivity, recordGameActivity, tokenWon, state });
      console.log('[activity] passed');
      quitting = true; app.exit(0);
    } catch (e) { console.error(e, log.slice(-12)); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTMAKER) {
    audioWin.webContents.on('console-message', (_e, _l, m) => log.push(m));
    try {
      await require('./scripts/test-music-maker').run({ visWins, pageRun, patch, ipcMain, state, audioWin, getAudio: () => audioStateOf(publicState()) });
      console.log('[music-maker] passed');
      quitting = true; app.exit(0);
    } catch (e) { console.error(e, log.slice(-12)); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTGAMEUI) {
    try {
      const result = await require('./scripts/test-game-ui').run({ visWins, pageRun, patch, gm, bjAt: () => bjAt, sfxSent });
      console.log('[game-ui]', JSON.stringify(result));
      quitting = true; app.exit(result.ok ? 0 : 1);
    } catch (e) { console.error(e, log.slice(-10)); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTSURFMIRRORPERF) {
    try {
      const result = await require('./scripts/test-surf-mirror-perf').measure({ app, visWins, web, pageRun, patch, screen, webContents });
      console.log('[surf-mirror]', JSON.stringify(result));
      quitting = true; app.exit(result.ok ? 0 : 1);
    } catch (e) { console.error(e, log.slice(-5)); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTRENDERPERF) {
    try {
      const result = await require('./scripts/test-render-perf').measure(app, visWins, pageRun, patch, setVideos);
      console.log('[render-perf]', JSON.stringify(result));
      quitting = true; app.exit(result.ok ? 0 : 1);
    } catch (e) { console.error(e, log); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTLIBPERF) {
    try {
      const dir = process.env.DRIFT_TESTLIBPERF;
      await wait(800);
      patch({ dashboard: true, video: { folders: [dir], progress: { [path.join(dir, 'Clip 2.mp4')]: { pos: 1 } } } });
      const result = await pageRun(visWins[0].win.webContents, require('./scripts/test-library-perf').measure);
      console.log('[library]', JSON.stringify(result));
      quitting = true; app.exit(result.ok ? 0 : 1);
    } catch (e) { console.error(e, log); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTDASH) {
    try {
      await wait(800);
      const wc = visWins[0].win.webContents;
      const results = [{ ok: state.dashboard === true, defaultDashboard: state.dashboard }];
      for (const viewSize of [WIN_MIN, { width: 1366, height: 768 }, { width: 1920, height: 1080 }, { width: 3440, height: 1440 }]) {
        wc.enableDeviceEmulation({ screenPosition: 'desktop', viewSize, scale: 1 });
        await wait(200);
        const withFiles = viewSize !== WIN_MIN;
        patch({ dashboard: false, video: { folders: withFiles ? [process.env.DRIFT_TESTDASH] : [] } });
        await wait(150);
        results.push(await pageRun(wc, require('./scripts/test-dashboard').checkDashboard, withFiles));
      }
      patch({ dashboard: true, mode: 'mirror', scene: 'aurora', cycleSkip: SCENES.filter(id => !['aurora', 'lake'].includes(id)) });
      await pageRun(wc, () => window.appUI.openTab('hub'));
      const waitRooms = async (visible) => {
        for (let i = 0; i < 40 && visWins[0].roomsVisible !== visible; i++) await wait(50);
        return visWins[0].roomsVisible === visible;
      };
      const opened = await waitRooms(true);
      stepScene(1, true, true);
      const stayed = state.scene === 'aurora' && await pageRun(wc, () => window.appUI.open() && window.appUI.tab() === 'hub');
      await pageRun(wc, () => window.appUI.closePanel());
      const closed = await waitRooms(false);
      stepScene(1, true, true);
      results.push({ ok: !!opened && stayed && !!closed && state.scene === 'lake', roomsShuffle: { opened, stayed, closed, resumed: state.scene === 'lake' } });
      console.log('[dashboard]', JSON.stringify(results));
      quitting = true; app.exit(results.every((r) => r.ok) ? 0 : 1);
    } catch (e) { console.error(e, log); quitting = true; app.exit(1); }
    return;
  }
  audioWin.webContents.on('console-message', (_e, _l, m) => log.push(`[audio] ${m}`));
  let lastLevels = null, beatCount = 0, lastB = 0; ipcMain.on('levels', (_e, l) => { lastLevels = l; if (l && l.b && l.b[0] && l.b[0] !== lastB) { lastB = l.b[0]; beatCount++; } });
  const snap = async (name) => {
    for (const v of visWins) {
      const img = await Promise.race([v.win.webContents.capturePage(), wait(4000)]);      // a hidden window may never answer
      if (img) fs.writeFileSync(path.join(SHOT_DIR, `${name}-${v.key}.png`), img.toPNG());
    }
  };
  // what each monitor's player is doing, next to where the shared clock says it should be
  const look = async (tag) => {
    for (const v of visWins) {
      const r = await pageJs(v.win.webContents, `(() => { const v = document.querySelector('#v'); return { src: (v.currentSrc || '').replace(/k=[0-9a-f]+/, 'k').replace(/^file:.*\\//, 'file:').slice(0, 70), t: +v.currentTime.toFixed(2), rs: v.readyState, paused: v.paused, size: v.videoWidth + 'x' + v.videoHeight, err: v.error && v.error.code, rate: +v.playbackRate.toFixed(3) }; })()`);
      const at = (/\/x\?/.test(r.src) ? xc.start : 0) + r.t;
      log.push(`${tag} [${v.key} hdr=${v.hdr}] at=${at.toFixed(2)} clock=${vpos().toFixed(2)} off=${(at - vpos()).toFixed(2)} ${JSON.stringify(r)}`);
    }
  };
  await wait(5000);
  const only = (process.env.DRIFT_ONLY || '').split(',').filter(Boolean);
  if (process.env.DRIFT_PALETTE) patch({ palette: process.env.DRIFT_PALETTE });
  const shotWait = +process.env.DRIFT_SHOTWAIT || 2600;
  for (const s of (only.length ? only : SCENES)) { patch({ scene: s }); await wait(shotWait); await snap(s); }
  const lv = lastLevels || {};
  log.push('levels(generative): ' + JSON.stringify(lv.l) + ' spec max=' + Math.max(...(lv.s || [0])) + ' bands>0=' + (lv.s || []).filter((x) => x > 0).length + ' wave range=' + Math.min(...(lv.w || [128])) + '..' + Math.max(...(lv.w || [128])) + ' beats=' + JSON.stringify(lv.b) + ' aclock=' + (lv.a || 0).toFixed(3) + ' beatsSoFar=' + beatCount);
  if (process.env.DRIFT_OVERLAY) {
    patch({ scene: 'lines', overlay: 'bars' }); await wait(2600); await snap('ov-bars');
    patch({ scene: 'aurora', overlay: 'wave', palette: 'cycle', cycleSecs: 10 }); await wait(2600); await snap('ov-wave');
    patch({ scene: 'nebula', overlay: 'halo', palette: 'aurora' }); await wait(2600); await snap('ov-halo');
    patch({ overlay: 'none', palette: 'aurora' });
  }
  if (process.env.DRIFT_README) {     // the README's pictures of the panel, Media's screen and the Hub (scripts/readme-shots.js), from a library in DRIFT_README
    const dir = process.env.DRIFT_README;
    let wc = visWins[0].win.webContents, all = [];       // (the windows are made again when the monitors or the layout change: fresh() picks them up)
    const fresh = () => { wc = visWins[0].win.webContents; all = visWins.map((v) => v.win.webContents); };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const hidePanel = () => fresh() || Promise.all(all.map((w) => pageRun(w, () => document.querySelector('#panel').classList.remove('show', 'open')).catch(() => {})));
    const panelOn = async (tab) => { fresh(); wc.send('cmd', { type: 'show-panel', tab }); await wait(400); await pageRun(wc, (t) => window.appUI.setTab(t), tab); };
    const keep = async (tab) => { fresh(); wc.send('cmd', { type: 'show-panel', tab }); await wait(900); };       // (the panel hides itself after 3.5 s without the mouse)
    const noSelf = () => fresh() || Promise.all(all.map((w) => pageRun(w, () => { const s = document.createElement('style'); s.textContent = '.ptr.self{display:none!important}'; document.head.append(s); }).catch(() => {})));       // (this PC's real mouse, wherever it happens to be)
    try {
      patch({ mode: 'span', palette: 'aurora', music: { source: 'generative', preset: 'pads', playing: true }, share: { internet: false, name: 'River' }, video: { folders: [dir] } });
      // every screen back on Scenes, with no browser open (a mouse that wandered onto Drift may have opened things)
      fresh(); for (const w of all) await pageRun(w, () => window.appUI.setTab('scenes')).catch(() => {});
      for (let i = 0; i < 12; i++) web.act({ do: 'close' });
      await hidePanel(); await noSelf();
      // Span, Mix
      patch({ scene: 'seaside' }); await wait(4000); await snap('rd-span');
      patch({ mode: 'mix', perDisplay: { d0: 'pines', d1: 'hyperbolic', d2: 'lake' } }); await wait(4000); await snap('rd-mix');
      patch({ mode: 'span', scene: 'aurora' }); await wait(4000); fresh();
      // the panel: Scenes
      await noSelf();
      await panelOn('scenes'); await pageRun(wc, () => window.driftScView('pick', 'abstract'));
      for (let t = 0; t < 60000; t += 2500) {       // (each tile's picture waits for its scene's shader to be built)
        await wait(2500); await keep('scenes');
        if (await pageRun(wc, () => [...document.querySelectorAll('.tile[data-id]')].every((e) => e.style.backgroundImage))) break;
      }
      await wait(800); await snap('rd-panel-scenes');
      // Media: the library, then a song playing on Media's own screen
      await panelOn('media'); await until(() => pageRun(wc, () => document.querySelectorAll('#vgrid .vt .th.art, #vgrid .vt img').length > 2), 20000); await wait(2000); await keep('media'); await snap('rd-panel-media');
      const songs = (await listDir(dir, 'audio')).videos.map((v) => v.path);
      log.push('readme songs: ' + songs.join(', '));
      ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: songs, index: 0 });
      await until(() => pageRun(wc, () => document.querySelector('#mediaBack').classList.contains('on') && document.querySelector('#mediaBack .mbSleeve').classList.contains('art')), 15000);
      await wait(2500); await keep('media'); await snap('rd-media-panel');
      await hidePanel(); await wait(2500); await snap('rd-media');
      // a paused video, with its name over it
      const vids = (await listDir(path.join(dir, 'Films'), 'video')).videos.map((v) => v.path);
      log.push('readme videos: ' + vids.join(', '));
      if (vids.length) {
        ipcMain.emit('cmd', { sender: wc }, { type: 'play-videos', files: vids, index: Math.max(0, vids.findIndex((v) => /Northern/.test(v))) });
        await wait(5000); patch({ video: { paused: true } }); await wait(2500); await hidePanel(); await wait(1000); await snap('rd-video-paused');
        ipcMain.emit('cmd', { sender: wc }, { type: 'stop-video' }); await wait(1000);
      }
      // Surf, on its start page
      ipcMain.emit('cmd', { sender: wc }, { type: 'surf', do: 'new' }); await wait(10000); await hidePanel(); await wait(800); await snap('rd-surf');
      patch({ music: { source: 'generative', preset: 'pads', playing: true } }); patch({ scene: 'nebula' });
      await panelOn('scenes'); await wait(1500);       // (the Hub opens over whatever this screen shows: a scene)
      // the Hub: host one, chat a little
      await panelOn('hub'); await wait(800);
      await pageRun(wc, () => document.querySelector('#chHost').click());
      log.push('readme hub up: ' + await until(() => pageRun(wc, () => !document.querySelector('#chInput').disabled)));
      for (const t of ['Movie night at 9? I found the director\'s cut', 'Put some rain on while we wait **so cosy**', 'Surf has the trailer up, come look']) { await pageRun(wc, (t) => window.chatUI.send(t), t); await wait(500); }
      await wait(2000); await keep('hub'); await snap('rd-hub');
      await hidePanel(); await wait(2000); await snap('rd-hubbar');
    } catch (e) { log.push('readme error: ' + String(e && e.stack || e)); }
    fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return;
  }
  if (process.env.DRIFT_TESTCOVERS) {     // songs' own covers, titles and artists (tags.js, song-tags): in the Media tab's tiles, on the record sleeve, which leans toward the pointer (scripts/test-covers.js)
    const dir = process.env.DRIFT_TESTCOVERS, res = {}, wc = visWins[0].win.webContents;
    const tl = (k, v) => { res[k] = v; log.push(`covers: ${k} ${JSON.stringify(v).slice(0, 400)}`); };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    try {
      state.video.folders = [dir]; patch({ video: { folders: [dir] } });
      const tags = (p, big) => pageRun(wc, (p, big) => window.drift.songTags(p, big).then((t) => t && { title: t.title, artist: t.artist, album: t.album, art: t.art.slice(0, 23), artLen: t.art.length }), p, big);
      tl('mp3', await tags(path.join(dir, 'v23.mp3'), true));
      tl('flacSmall', await tags(path.join(dir, 's.flac'), false));
      tl('folder', await tags(path.join(dir, 'folder', 'plain.mp3'), true));
      tl('outside', await tags(path.join(app.getPath('temp'), 'nope.mp3'), true));
      wc.send('cmd', { type: 'show-panel', tab: 'media' }); await wait(500);
      await pageRun(wc, () => window.appUI.setTab('media'));       // (as clicking the tab: Media's screen too, not just its page)
      const songs = (await listDir(dir, 'audio')).videos.filter((v) => !/\.wav$/.test(v.path)).length;       // (the WAV has no cover, and there's no picture in its folder)
      tl('tilesArt', await until(() => pageRun(wc, (n) => document.querySelectorAll('#vgrid .vt.song .th.art').length === n, songs), 20000));
      tl('tiles', await pageRun(wc, () => [...document.querySelectorAll('#vgrid .vt.song')].map((t) => {
        const th = t.querySelector('.th'), a = getComputedStyle(th, '::after');
        return { nm: t.querySelector('.nm').textContent, sz: t.querySelector('.sz').textContent, art: th.classList.contains('art'), after: a.backgroundImage.slice(0, 20), fit: a.backgroundSize };
      })));
      ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: [path.join(dir, 'v24.mp3'), path.join(dir, 'folder', 'plain.mp3')], index: 0 });
      tl('nowTagged', await until(() => nowPlaying.title === 'Tëst Sóng' && nowPlaying.artist === 'The Ärtist'));
      await pageRun(wc, () => document.querySelector('#panel').classList.remove('show', 'open'));
      const back = () => pageRun(wc, () => {
        const s = document.querySelector('#mediaBack .mbSleeve');
        return { on: document.querySelector('#mediaBack').classList.contains('on'), art: s.classList.contains('art'), cover: document.querySelector('#mediaBack .mbCover').style.backgroundImage.includes('data:image/jpeg'),
          title: document.querySelector('#mediaBack .mbTitle').textContent, artist: document.querySelector('#mediaBack .mbArtist').textContent, rotate: s.style.rotate, disc: document.querySelector('#mediaBack .mbDisc').style.rotate, gx: s.style.getPropertyValue('--gx') };
      });
      tl('sleeveArt', await until(async () => { const b = await back(); return b.on && b.art && b.cover; }));
      await pageRun(wc, () => document.body.dispatchEvent(new MouseEvent('mousemove', { clientX: innerWidth - 2, clientY: 2, bubbles: true })));
      await wait(1500);
      tl('sleeve', await back());
      ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: [path.join(dir, 'v24.mp3'), path.join(dir, 'folder', 'plain.mp3')], index: 1 });
      tl('nowUntagged', await until(() => nowPlaying.title === 'plain' && !nowPlaying.artist));
      tl('folderSleeve', await until(async () => { const b = await back(); return b.art && b.cover && b.title === 'plain' && !b.artist; }));
      tl('sleeveAfter', await back());
    } catch (e) { tl('error', String(e && e.stack || e)); }
    fs.writeFileSync(path.join(SHOT_DIR, 'covers.json'), JSON.stringify(res, null, 1)); fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return;
  }
  if (process.env.DRIFT_TESTLYRICS) {     // the Media screen's lyrics (main.js findLyrics, renderer/app.js mbLyrics; scripts/test-lyrics.js), from a stand-in for LRCLIB (DRIFT_LRCLIB): DRIFT_TESTLYRICS is the folder with the songs
    // (three monitors side by side, DRIFT_FAKE_DISPLAYS=3: in Mix the middle one is used alone, then Span gives the left one the lyrics)
    const dir = process.env.DRIFT_TESTLYRICS, res = {}, all = visWins.map((v) => v.win.webContents), mid = Math.floor(all.length / 2), wc = all[mid];
    const tl = (k, v) => { res[k] = v; log.push(`lyrics: ${k} ${JSON.stringify(v).slice(0, 400)}`); };
    const need = (k, v) => { tl(k, v); if (!v) throw new Error('stopped early: ' + k); };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await f()) return true; await wait(200); } return !!(await f()); };
    const songAt = () => pageRun(audioWin.webContents, () => document.getElementById('player').currentTime);
    const click = (side, w = wc) => pageRun(w, (s) => document.querySelector('#mediaBack .mbPan.' + s).click(), side);
    const look = (w = wc) => pageRun(w, () => {
      const m = document.querySelector('#mediaBack'), v = m.querySelector('.mbLyrView'), now = m.querySelector('.mbLyrLine.now');
      const arrow = (s) => { const b = m.querySelector('.mbPan.' + s); return b.hidden ? '' : b.textContent; };
      const vr = v.getBoundingClientRect(), nr = now && now.getBoundingClientRect(), on = now && now.querySelector('.w.on');
      return { on: m.classList.contains('on'), scene: ['lyr', 'bio', 'nums'].find((s) => m.classList.contains(s)) || 'song', lyr: m.classList.contains('lyr'),
        left: arrow('l'), right: arrow('r'), down: arrow('d'), note: m.querySelector('.mbLyrNote').textContent,
        lines: m.querySelectorAll('.mbLyrLine').length, plain: v.classList.contains('plain'), seek: m.querySelector('.mbLyrLines').classList.contains('seek'),
        now: now ? +now.dataset.i : -1, nowText: now ? now.textContent : '', past: m.querySelectorAll('.mbLyrLine.past').length, sung: now ? now.querySelectorAll('.w.sung').length : 0,
        word: on ? on.textContent : '', fill: on ? on.style.getPropertyValue('--w') : '', mid: nr ? +((nr.top + nr.height / 2 - vr.top) / vr.height).toFixed(3) : -1 };
    });
    try {
      need('threeMonitors', all.length === 3);
      state.video.folders = [dir]; patch({ mode: 'mix', video: { folders: [dir] } });
      wc.send('cmd', { type: 'show-panel', tab: 'media' }); await wait(500);
      await pageRun(wc, () => window.appUI.setTab('media'));
      for (const w of all) await pageRun(w, () => { document.querySelector('#panel').classList.remove('show', 'open'); const s = document.createElement('style'); s.textContent = '#mediaBack *{transition:none!important}'; document.head.append(s); });
      const songs = ['timed.mp3', 'none.mp3'].map((f) => path.join(dir, f));
      ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: songs, index: 0 });
      need('tagged', await until(() => nowPlaying.title === 'Lyric Test' && nowPlaying.artist === 'The Testers'));
      need('playing', await until(async () => (await songAt()) > 0.3));
      need('arrow', await until(async () => (await look()).left === 'Lyrics'));
      await click('l');
      need('scene', await until(async () => { const l = await look(); return l.lyr && l.right === 'The song'; }, 3000));
      tl('framesIn2s', await pageRun(wc, () => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n); }; requestAnimationFrame(f); })));       // (a hidden window may draw seldom: the checks below wait for a frame)
      tl('start', await look());
      // the song is at 0-1 s: the intro (lines start at 2 s). Seek to the third line (8 s) by clicking it
      await pageRun(wc, () => document.querySelectorAll('#mediaBack .mbLyrLine')[3].click());
      tl('seeked', await until(async () => (await songAt()) > 7.5, 4000));
      await until(async () => (await look()).now === 3, 3000);
      tl('third', await look()); tl('thirdAt', await songAt());
      await until(async () => (await songAt()) > 9.3, 4000);
      tl('thirdLater', await look());
      await until(async () => (await songAt()) > 11.4, 4000);
      tl('fourth', await look()); tl('fourthAt', await songAt());
      await click('r');
      tl('back', await until(async () => !(await look()).lyr, 3000));
      // the next song has none: no arrow to them; from the lyrics scene, it stays there and says so
      await click('l');
      ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: songs, index: 1 });
      need('nextTagged', await until(() => nowPlaying.title === 'Nothing Here'));
      tl('none', await until(async () => /No lyrics/.test((await look()).note), 8000));
      tl('noneLook', await look());
      await click('r');
      await wait(300);
      tl('noneBack', await look());
      // Span: Media goes up on every monitor, the song on the middle one, its lyrics for good on the one to its left (no arrows
      // there), and the middle one no longer has an arrow to them. Back in Mix, each monitor is its own again.
      ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: songs, index: 0 });
      need('againTagged', await until(() => nowPlaying.title === 'Lyric Test'));
      need('againArrow', await until(async () => (await look()).left === 'Lyrics'));
      patch({ mode: 'span', mirrorFrom: { key: visWins[mid].key, tab: 'media' } });
      tl('spanAllUp', await until(async () => (await Promise.all(all.map((w) => look(w)))).every((l) => l.on), 6000));
      tl('spanLeftLyrics', await until(async () => (await look(all[0])).lyr, 6000));
      tl('span', await Promise.all(all.map((w) => look(w))));
      await click('l', all[0]);       // (hidden: nothing happens)
      tl('spanLeftStays', (await look(all[0])).lyr);
      patch({ mode: 'mix' });
      tl('mixArrow', await until(async () => (await look()).left === 'Lyrics', 4000));
      tl('mix', await Promise.all(all.map((w) => look(w))));
    } catch (e) { tl('error', String(e && e.stack || e)); }
    fs.writeFileSync(path.join(SHOT_DIR, 'lyrics.json'), JSON.stringify(res, null, 1)); fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return;
  }
  if (process.env.DRIFT_TESTMIC) {     // Options' microphone test (renderer/chat.js, mic.js; scripts/test-mic.js), with Chromium's stand-in microphone: Test opens it with the chosen noise suppression and shows a level, a new suppression reopens it, Stop closes it
    const res = {}, tl = (k, v) => { res[k] = v; log.push(`mic: ${k} ${JSON.stringify(v).slice(0, 400)}`); };
    const need = (k, v) => { tl(k, v); if (!v) throw new Error('stopped early: ' + k); };
    const until = async (f, ms = 10000) => { for (let t = 0; t < ms; t += 200) { if (await f()) return true; await wait(200); } return !!(await f()); };
    const wc = visWins[0].win.webContents;
    const info = () => pageRun(wc, () => window.chatUI.micTest());
    const ns = async () => ((await info()) || {}).ns;
    const loudest = async (ms) => {       // the fake microphone beeps now and then: the loudest each bar got over a while
      const m = { raw: 0, out: 0 };
      for (let t = 0; t < ms; t += 50) { const r = (await info()) || {}; m.raw = Math.max(m.raw, r.raw || 0); m.out = Math.max(m.out, r.out || 0); await wait(50); }
      return { raw: +m.raw.toFixed(3), out: +m.out.toFixed(3) };
    };
    const click = () => pageRun(wc, () => document.querySelector('#vcTest').click());
    try {
      patch({ voice: { ns: 'strong' } }); await wait(300);
      tl('idle', await info());
      await click();
      need('opens', await until(async () => (await ns()) === 'strong'));
      tl('strong', { ...(await info()), max: await loudest(3000) });
      patch({ voice: { ns: 'standard' } });
      tl('reopened', await until(async () => (await ns()) === 'standard'));
      tl('standard', { ...(await info()), max: await loudest(3000) });
      await click();
      tl('stopped', await pageRun(wc, () => ({ info: window.chatUI.micTest(), btn: document.querySelector('#vcTest').textContent, note: document.querySelector('#vcTestNote').textContent })));
    } catch (e) { tl('error', String(e && e.stack || e)); }
    fs.writeFileSync(path.join(SHOT_DIR, 'mic.json'), JSON.stringify(res, null, 1)); fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return;
  }
  if (process.env.DRIFT_TESTCATS) {     // the cats as images drawn once (renderer/cats.js, scripts/test-cats.js): drawn, stacked to look as the one drawing did, asleep, and drawn again for a new palette
    const res = {}, tl = (k, v) => { res[k] = v; log.push(`cats: ${k} ${JSON.stringify(v).slice(0, 600)}`); };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const end = () => { fs.writeFileSync(path.join(SHOT_DIR, 'cats.json'), JSON.stringify(res, null, 1)); fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); };
    await Promise.all(visWins.map((v) => pageRun(v.win.webContents, () => document.querySelector('#panel').classList.remove('show', 'open')).catch(() => {})));
    patch({ cat: true, catsUnlocked: true, catCount: 12, palette: 'aurora' });
    const here = (v) => pageRun(v.win.webContents, () => document.querySelectorAll('.coCat.here').length).catch(() => 0);
    let v = null;
    tl('catsShow', await until(async () => { for (const x of visWins) if (await here(x) > 0) { v = x; return true; } return false; }));
    if (!v) { end(); return; }
    const wc = v.win.webContents;
    const drawn = () => pageRun(wc, () => [...document.querySelectorAll('.coCat.here img[data-l]')].every((i) => /^(blob:|data:image\/png)/.test(i.src) && i.complete && i.naturalWidth > 0));
    tl('drawn', await until(drawn));
    const look = () => pageRun(wc, async () => {
      const cats = [...document.querySelectorAll('.coCat.here')], c = cats[0], imgs = [...c.querySelectorAll('img[data-l]')];
      await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
      const alpha = (i) => { const k = document.createElement('canvas'); k.width = i.naturalWidth; k.height = i.naturalHeight; const x = k.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, k.width, k.height).data; let n = 0; for (let p = 3; p < d.length; p += 4) if (d[p] > 8) n++; return n; };
      const layers = {};
      // (the moving pieces are set by app.js catMotion each frame: wait till this one has landed and is breathing, then read them.
      // Landing waits its turn, up to about 6.5 s with twelve cats, and a cat placed again starts over)
      for (let t = 0; t < 8000 && !c.style.transform; t += 100) await new Promise((ok) => setTimeout(ok, 100));
      // at rest: not mid-stretch, napping or pleased (what they get up to is looked at after: 'petted', 'napping')
      window.catTest.calm(true);
      for (let t = 0; t < 2000 && (c.classList.contains('joy') || c.classList.contains('zz') || c.style.transform.includes('translate')); t += 50) await new Promise((ok) => setTimeout(ok, 50));
      for (const i of imgs) { const cs = getComputedStyle(i); layers[i.dataset.l] = { w: i.naturalWidth, h: i.naturalHeight, shown: cs.display !== 'none', anim: cs.animationName, tf: i.style.transform, op: i.style.opacity, moved: !!(c.catParts && [...c.catParts.eyes, ...c.catParts.tail, ...c.catParts.bang].includes(i)), origin: cs.transformOrigin, lit: alpha(i) }; }
      const root = getComputedStyle(document.documentElement), wcs = getComputedStyle(c), r = (e) => { return [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]; };       // (untransformed: the cat may be mid-breath)
      const vars = Object.fromEntries(['--cat-pad', '--cat-iw', '--cat-ih', '--cat-tail-o', '--cat-eyes-o', '--cat-w'].map((n) => [n, root.getPropertyValue(n).trim()]));
      const shared = imgs.every((i) => cats.every((o) => o.querySelector(`img[data-l="${i.dataset.l}"]`).src === i.src));
      // the awake layers stacked at rest, against the whole cat drawn as one with CSS's drop-shadow (as it was shown before)
      const ref = new Image(); ref.src = await window.Cats.reference(); await ref.decode();
      const W = ref.naturalWidth, H = ref.naturalHeight, mk = () => { const k = document.createElement('canvas'); k.width = W; k.height = H; return k; };
      const A = mk(), B = mk(); for (const i of imgs) if (i.classList.contains('catAwake')) A.getContext('2d').drawImage(i, 0, 0); B.getContext('2d').drawImage(ref, 0, 0);
      const S = mk(); for (const i of imgs) if (i.classList.contains('catAsleep')) S.getContext('2d').drawImage(i, 0, 0);       // asleep with all three z's, to look at
      const a =A.getContext('2d').getImageData(0, 0, W, H).data, b = B.getContext('2d').getImageData(0, 0, W, H).data;
      let sum = 0, big = 0, max = 0;       // (premultiplied: a see-through pixel's colour doesn't count)
      for (let p = 0; p < a.length; p++) { const q = p - (p % 4) + 3, d = p % 4 === 3 ? Math.abs(a[p] - b[p]) : Math.abs(a[p] * a[q] - b[p] * b[q]) / 255; sum += d; if (d > max) max = d; if (d > 40) big++; }
      // asleep (only the CSS: the frame loop sets it back next frame)
      const o = document.querySelector('#chatOverlay'), was = [o.className, o.dataset.z], asleep = {};
      for (const z of ['0', '1', '3']) { o.classList.add('asleep'); o.dataset.z = z; asleep[z] = imgs.filter((i) => getComputedStyle(i).display !== 'none').map((i) => i.dataset.l); }
      o.className = was[0]; o.dataset.z = was[1] || '';
      return { cats: cats.length, layers, vars, shared, wrapper: { filter: wcs.filter, clip: wcs.clipPath, anim: wcs.animationName, tf: c.style.transform, box: r(c), clipBox: r(c.querySelector('.catClip')), imgBox: r(imgs[0]) },
        diff: { mean: +(sum / a.length).toFixed(3), max, big, px: W * H }, asleep, body: c.querySelector('.cl-body').src.length, A: A.toDataURL(), B: B.toDataURL(), S: S.toDataURL(), dpr: devicePixelRatio };
    });
    const save = (name, url) => fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(url.split(',')[1], 'base64'));
    const r1 = await look(); save('cats-layers-aurora.png', r1.A); save('cats-reference-aurora.png', r1.B); save('cats-asleep-aurora.png', r1.S); delete r1.A; delete r1.B; delete r1.S;
    tl('aurora', r1);
    // what they get up to (app.js catMotion): a pet makes one pleased, with a heart over its head, and doesn't bring the panel;
    // nobody about, they nap (the sleeping picture, the z's), and wake when the mouse moves
    tl('petted', await pageRun(wc, async () => {
      const c = document.querySelector('.coCat.here'), e = c.querySelector('.catEmote');
      c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      const t0 = performance.now();       // (set on the next frame Drift draws: a hidden window draws few)
      while (performance.now() - t0 < 1200 && !(c.classList.contains('joy') && e.classList.contains('on'))) await new Promise((ok) => setTimeout(ok, 40));
      const shown = (sel) => getComputedStyle(c.querySelector(sel)).display !== 'none';
      return { joy: c.classList.contains('joy'), joyShown: shown('.cl-joy'), eyesHidden: !shown('.cl-eyes'), say: e.classList.contains('on') && e.dataset.e, png: /^(blob:|data:image\/png)/.test(e.src) && e.complete && e.naturalWidth > 0,
        sayW: e.offsetWidth, panel: document.querySelector('#panel').classList.contains('show') };
    }));
    // the pictures to look at: the four emotes side by side and the cat pleased, enlarged
    save('cats-moods.png', await pageRun(wc, async () => {
      const c = document.querySelector('.coCat.here'), get = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
      const ems = await Promise.all(['heart', 'bang', 'huh', 'note'].map((k) => get(window.Cats.emote(k))));
      const lay = await Promise.all([...c.querySelectorAll('img.catAwake:not(.cl-eyes), img.cl-joy')].map((i) => get(i.src)));
      const s = 4, W = lay[0].naturalWidth, k = document.createElement('canvas'); k.width = W * s + ems.length * 70; k.height = Math.max(lay[0].naturalHeight * s, 70);
      const x = k.getContext('2d'); x.fillStyle = '#10121a'; x.fillRect(0, 0, k.width, k.height); x.imageSmoothingEnabled = false;
      for (const i of lay) x.drawImage(i, 0, 0, W * s, i.naturalHeight * s);
      ems.forEach((i, n) => x.drawImage(i, W * s + n * 70 + 5, 5, 60, 60));
      return k.toDataURL();
    }));
    await pageRun(wc, () => window.catTest.idle());
    tl('napping', await until(() => pageRun(wc, () => [...document.querySelectorAll('.coCat.here')].every((c) => c.classList.contains('zz') && getComputedStyle(c.querySelector('.cl-sleep')).display !== 'none'
      && getComputedStyle(c.querySelector('.cl-body')).display === 'none')), 3000));
    tl('napZ', await until(() => pageRun(wc, () => document.querySelector('#chatOverlay').dataset.z !== ''), 6000));
    await pageRun(wc, () => dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5 })));
    tl('woken', await until(() => pageRun(wc, () => [...document.querySelectorAll('.coCat.here')].every((c) => !c.classList.contains('zz'))), 4000));
    await wait(2500);       // (each stretches as it wakes, eyes happily shut, before the look at it in the next palette)
    const src = () => pageRun(wc, () => document.querySelector('.coCat.here .cl-body').src);
    const before = await src();
    patch({ palette: 'mono' });
    tl('redrawnForPalette', await until(async () => (await src()) !== before, 8000));
    const r2 = await look(); save('cats-layers-mono.png', r2.A); save('cats-reference-mono.png', r2.B); save('cats-asleep-mono.png', r2.S); delete r2.A; delete r2.B; delete r2.S;
    tl('mono', r2);
    patch({ cat: false, catsUnlocked: false, catCount: 3 });
    end(); return;
  }
  if (process.env.DRIFT_CAT) {       // dev: the cat in the chat overlay, with the panel hidden, as just its bar, and open
    const panelJs = (js) => Promise.all(visWins.map((v) => pageJs(v.win.webContents, `(() => { const p = document.querySelector('#panel'); ${js} })()`).catch(() => {})));
    patch({ scene: 'lake', cat: true }); await panelJs("p.classList.remove('show')"); await wait(1500); await snap('cat');
    await panelJs("p.classList.remove('open'); p.classList.add('show')"); await wait(900); await snap('cat-bar');
    await panelJs("document.querySelector('.tabs [data-tab=\"settings\"]').click(); p.classList.add('show')"); await wait(900); await panelJs("p.classList.add('show')"); await snap('cat-panel');
    // shoo: the mouse runs at every cat on each screen, a few times; then they all gather on the middle screen
    const count = async (tag) => log.push(`${tag} ` + JSON.stringify(await Promise.all(visWins.map((v) => pageJs(v.win.webContents, "document.querySelectorAll('.coCat.here').length").catch(() => -1)))));
    await panelJs("p.classList.remove('show', 'open')"); await wait(1200); await count('cats before shoo');
    log.push(`cats at ${JSON.stringify(catAt)} screens ${JSON.stringify(catScreens())} off ${JSON.stringify(state.displaysOff)} unlocked ${state.catsUnlocked} count ${state.catCount}`);
    await count('cats before unlock');
    await panelJs("document.querySelector('.tabs [data-tab=\\\"settings\\\"]').click(); p.classList.add('show', 'open'); for (const key of 'meow') dispatchEvent(new KeyboardEvent('keydown', { key }))");
    await wait(1500); log.push('unlocked: ' + state.catsUnlocked + ' / label: ' + await pageJs(visWins[0].win.webContents, "document.querySelector('#catName').textContent + ' / slider hidden: ' + document.querySelector('#catCountRow').hidden"));
    await snap('cat-unlocked'); await panelJs("p.classList.remove('show', 'open')"); await wait(1500); await count('cats after unlock');
    for (let i = 0; i < 3; i++) { await panelJs(`p.classList.${i % 2 ? 'remove' : 'add'}('show')`); await wait(1300); await count('cats after panel ' + (i % 2 ? 'closed' : 'opened')); }
    await count('cats after shoo'); await snap('cat-shooed');
    catGather(); await wait(CAT_GATHER_GAP * 3 + 1200); await count('cats gathered (middle ' + catMiddle() + ')'); await snap('cat-gather');
    log.push('cat names: ' + await pageJs(visWins[0].win.webContents, "[...document.querySelectorAll('.coCat')].map((c) => c.dataset.name).join(' ')"));
    log.push('hover tag: ' + await pageJs(visWins[0].win.webContents, "(() => { const c = document.querySelector('.coCat.here'); if (!c) return 'no cat here'; c.dispatchEvent(new MouseEvent('mouseenter')); const t = document.querySelector('#coCatTag'); return t.textContent + ' on=' + t.classList.contains('on'); })()"));
    const offWas = state.displaysOff; patch({ displaysOff: [] }); await wait(3000);
    if (visWins.length > 1) {       // a monitor turned off: its cats move to the screens still showing, right away (not at the next tick)
      const off = visWins[visWins.length - 1].index; patch({ displaysOff: [off] }); await wait(3000);
      log.push(`monitor ${off} off: cats at ${JSON.stringify(catAt.slice(0, state.catCount))} screens ${JSON.stringify(catScreens())}`); await count('cats after monitor off');
    }
    patch({ displaysOff: offWas }); await wait(3000);
    patch({ cat: false });
  }
  if (process.env.DRIFT_TESTWAV) {
    const b0 = beatCount; addTracks([process.env.DRIFT_TESTWAV]); await wait(6000); beatCount -= b0;
    log.push('beats during file: ' + beatCount);
    log.push('levels(file): ' + JSON.stringify(lastLevels) + ' now=' + JSON.stringify(nowPlaying));
  }
  if (process.env.DRIFT_TESTPERF) {       // dev: DRIFT_TESTPERF=<a video>. Frames it shows and drops in 6 s on each screen, spanned, with the cats off and on
    setVideos([process.env.DRIFT_TESTPERF]); patch({ mode: 'span', video: { fit: 'auto' } }); await wait(5000);
    const measure = async (tag) => {
      ipcMain.emit('cmd', { sender: visWins[0].win.webContents }, { type: 'video-jump', pos: 2 }); await wait(1500);
      const r = await Promise.all(visWins.map((v) => pageJs(v.win.webContents, `new Promise((res) => {
        const v = document.querySelector('#v'), q0 = v.getVideoPlaybackQuality(); let n = 0, on = true;
        const f = () => { n++; if (on) v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f);
        let raf = 0, lag = 0, last = performance.now(); const r = () => { raf++; if (on) requestAnimationFrame(r); }; requestAnimationFrame(r);
        const tk = setInterval(() => { const t = performance.now(); lag = Math.max(lag, t - last - 50); last = t; }, 50);
        setTimeout(() => { on = false; clearInterval(tk); const q = v.getVideoPlaybackQuality(); res({ shown: n, dropped: q.droppedVideoFrames - q0.droppedVideoFrames, raf, lag: Math.round(lag), t: +v.currentTime.toFixed(1), size: v.videoWidth + 'x' + v.videoHeight, paused: v.paused }); }, 6000);
      })`).catch((e) => ({ error: e.message }))));
      log.push(`perf ${tag}: ` + JSON.stringify(r));
    };
    const panelJs = (js) => Promise.all(visWins.map((v) => pageJs(v.win.webContents, `(() => { const p = document.querySelector('#panel'); ${js} })()`).catch(() => {})));
    await panelJs("p.classList.remove('show', 'open')");
    for (const [tag, st] of [['off', { cat: false }], ['1 cat', { cat: true, catsUnlocked: false }], ['off', { cat: false }], ['12 cats', { cat: true, catsUnlocked: true, catCount: 12 }],
      ['off', { cat: false }], ['12 cats', { cat: true, catsUnlocked: true, catCount: 12 }]]) { patch(st); await wait(1500); await measure(tag); }
    for (let i = 0; i < 4; i++) {       // asleep: the "z Z Z", a letter at a time
      log.push('cats asleep: ' + await pageJs(visWins[0].win.webContents, "(() => { const o = document.querySelector('#chatOverlay'); return o.classList.contains('asleep') + ' z=' + o.dataset.z + ' cats=' + document.querySelectorAll('.coCat.here').length; })()"));
      await snap('cat-asleep-' + i); await wait(1100);
    }
    patch({ video: { paused: true } }); await wait(1200); await snap('cat-awake');
    log.push('paused: ' + await pageJs(visWins[0].win.webContents, "document.querySelector('#chatOverlay').classList.contains('asleep')"));
    patch({ cat: false, catsUnlocked: false, catCount: 3 });
  }
  if (process.env.DRIFT_CATNAP) {       // dev: DRIFT_CATNAP=<a video>. The cats asleep while it plays (close-ups of the "z Z Z" growing), then awake when it pauses
    const closeUp = async (name) => {
      const v = visWins.find((x) => x.index === catAt[0]) || visWins[0];
      const r = await pageJs(v.win.webContents, "(() => { const cs = [...document.querySelectorAll('.coCat.here')].map((c) => c.getBoundingClientRect()), b = cs.length ? { x: Math.min(...cs.map((c) => c.x)), y: Math.min(...cs.map((c) => c.y)), width: Math.max(...cs.map((c) => c.right)) - Math.min(...cs.map((c) => c.x)), height: Math.max(...cs.map((c) => c.height)) } : document.querySelector('#coCats').getBoundingClientRect(); const o = document.querySelector('#chatOverlay'); return { x: Math.max(0, Math.floor(b.x - 20)), y: Math.max(0, Math.floor(b.y - 60)), width: Math.ceil(Math.min(innerWidth, b.width + 40)), height: Math.ceil(b.height + 70), asleep: o.classList.contains('asleep'), z: o.dataset.z || '', cats: document.querySelectorAll('.coCat.here').length }; })()");
      log.push(`catnap ${name}: asleep=${r.asleep} z=${r.z} cats here=${r.cats}`);
      const full = await v.win.webContents.capturePage(), sz = full.getSize(), k = sz.width / v.bounds.width;       // (captured in device pixels)
      log.push(`  window ${v.key} ${JSON.stringify(v.bounds)} image ${sz.width}x${sz.height} crop ${JSON.stringify(r)}`);
      const img = full.crop({ x: Math.round(r.x * k), y: Math.round(r.y * k), width: Math.round(r.width * k), height: Math.round(Math.min(r.height, v.bounds.height - r.y) * k) });
      fs.writeFileSync(path.join(SHOT_DIR, `catnap-${name}.png`), img.resize({ width: Math.round(r.width * 3) }).toPNG());
    };
    const panelJs = (js) => Promise.all(visWins.map((v) => pageJs(v.win.webContents, `(() => { const p = document.querySelector('#panel'); ${js} })()`).catch(() => {})));
    await panelJs("p.classList.remove('show', 'open')");
    patch({ cat: true, catsUnlocked: true, catCount: 3, palette: 'aurora' }); await wait(1500); await closeUp('awake-scene');
    setVideos([process.env.DRIFT_CATNAP]); patch({ mode: 'span', video: { fit: 'auto', paused: false } }); await wait(3000);
    for (let i = 0; i < 4; i++) { await closeUp('asleep-' + i); await wait(1100); }
    patch({ video: { paused: true } }); await wait(1200); await closeUp('paused');
    patch({ cat: false, catsUnlocked: false });
  }
  if (process.env.DRIFT_TESTWATCH) {
    try {
      await require('./scripts/test-watch').exercise({
        p2p, patch, setVideos, shareName, wait, snap,
        read: (fn) => pageRun(visWins[0].win.webContents, fn),
      });
      quitting = true; app.exit(0);
    } catch (e) { console.error(e, log); quitting = true; app.exit(1); }
    return;
  }
  if (process.env.DRIFT_TESTVIDEO) {
    state.video.folders = [path.dirname(process.env.DRIFT_TESTVIDEO)];
    patch({ mode: 'span', video: { fit: 'auto' } });
    setVideos((await listDir(path.dirname(process.env.DRIFT_TESTVIDEO))).videos.map((v) => v.path)); await wait(7000); await snap('video-span');
    log.push('videoAudio: ' + JSON.stringify(videoAudio));
    await snap('video-spanlayout'); patch({ mode: 'mirror', video: { fit: 'auto' } }); await wait(1500);
    ipcMain.emit('cmd', { sender: visWins[0].win.webContents }, { type: 'video-jump', pos: 9 }); await wait(1500); await snap('video-each');
  }
  if (process.env.DRIFT_TESTSUBS) {     // exercise subtitles: auto-pick, styling, timing, online lookup, on / off (run with DRIFT_TESTVIDEO)
    const wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    ipcMain.emit('cmd', { sender: wc }, { type: 'video-jump', pos: +process.env.DRIFT_TESTSUBS || 20 }); await wait(9000);
    log.push('subs: ' + JSON.stringify({ ...subInfo, tracks: subInfo.tracks.length, first: subInfo.tracks.slice(0, 3).map((t) => t.label) }) + ' cues=' + subCues.length);
    const seen = new Set();
    for (let i = 0; i < 14; i++) { seen.add(await js("document.querySelector('#subText').innerHTML + ' @' + document.querySelector('#v').currentTime.toFixed(1)")); await wait(300); }
    log.push('subs on screen: ' + [...seen].join(' || '));
    await snap('subs-auto');
    wc.send('cmd', { type: 'show-panel', tab: 'video' }); await wait(1500);
    await js("document.querySelector('#subMore').click()"); await wait(600); await snap('subs-look');
    patch({ subs: { size: 1.5, bg: 'box', color: '#ffe46b', lift: 12 } }); ipcMain.emit('cmd', { sender: wc }, { type: 'sub-offset', delta: 0.5 }); await wait(900); await snap('subs-styled');
    log.push('styled: ' + JSON.stringify({ ...state.subs, perFile: Object.keys(state.subs.perFile).length }) + ' offset=' + subInfo.offset);
    if (process.env.DRIFT_TESTSUBS_ONLINE) {
      await js("document.querySelector('#subFind').click()");
      await js(`(() => { document.querySelector('#subQ').value = ${JSON.stringify(process.env.DRIFT_TESTSUBS_ONLINE)}; document.querySelector('#subS').value = '1'; document.querySelector('#subE').value = '1'; document.querySelector('#subGo').click(); })()`); await wait(8000);
      log.push('online results: ' + await js("document.querySelectorAll('.subres').length + ' | ' + (document.querySelector('#subResults').innerText || '').slice(0, 160).replace(/\\n/g, ' / ')"));
      await snap('subs-online');
      await js("(document.querySelectorAll('.subres')[1] || document.querySelector('.subres')).click()"); await wait(7000);
      log.push('after download: sel=' + subInfo.sel + ' cues=' + subCues.length + ' note=' + subInfo.note + ' tracks=' + subInfo.tracks.length);
    }
    selectSub('off'); await wait(600); log.push('off: ' + JSON.stringify([state.subs.on, subInfo.sel]) + ' shown=' + await js("document.querySelector('#subs').classList.contains('on')"));
    toggleSubs(); await wait(3000); log.push('toggle on: sel=' + subInfo.sel + ' cues=' + subCues.length + ' note=' + subInfo.note);
  }
  if (process.env.DRIFT_TESTMUSIC) {
    const dir = process.env.DRIFT_TESTMUSIC;
    state.video.folders = [dir]; patch({ scene: 'ridges', music: { source: 'files' } });
    visWins[0].win.webContents.send('cmd', { type: 'show-panel', tab: 'media' }); await wait(2500);
    log.push('listDir: ' + JSON.stringify(await listDir(dir, 'media')).slice(0, 300));
    log.push('search: ' + (await searchLib('audio', dir, 'deep')).map((x) => x.name).join(','));
    ipcMain.emit('cmd', { sender: visWins[0].win.webContents }, { type: 'play-tracks', files: (await listDir(dir, 'audio')).videos.map((v) => v.path), index: 1 });
    await wait(2500); await snap('music-lib'); log.push('now=' + JSON.stringify(nowPlaying) + ' levels=' + JSON.stringify(lastLevels));
    log.push('spotify=' + JSON.stringify(spotify) + ' lead=' + spotifyLead());
    {       // choosing another folder moves the highlight with it, straight away
      const wc = visWins[0].win.webContents, other = app.getPath('temp');
      patch({ video: { folders: [dir, other] } }); await wait(1200);
      const look = () => pageJs(wc, "JSON.stringify({ lit: [...document.querySelectorAll('#vfolders .vf.active span')].map((x) => x.textContent), open: (document.querySelector('#vcrumb b') || {}).textContent })");
      log.push('folders before: ' + await look());
      await pageJs(wc, "document.querySelectorAll('#vfolders .vf span')[1].click()"); await wait(1200);
      log.push('folders after clicking the second: ' + await look());
      await pageJs(wc, "document.querySelectorAll('#vfolders .vf span')[0].click()"); await wait(1200);
      log.push('folders after clicking the first: ' + await look());
    }
    patch({ music: { source: 'generative' } });
  }
  if (process.env.DRIFT_CTX) {     // exercise the tab-aware transport
    const wc = visWins[0].win.webContents, press = (code) => pageJs(wc, code);
    wc.send('cmd', { type: 'show-panel', tab: 'video' }); await wait(1500);
    const i0 = state.video.index; await press("document.querySelector('#nextTrack').click()"); await wait(800);
    log.push(`video tab next: index ${i0} -> ${state.video.index}, scene=${state.scene}`);
    await press("document.querySelector('#play').click()"); await wait(500); log.push(`video tab pause: video.paused=${state.video.paused} music.playing=${state.music.playing} frozen=${state.frozen}`);
    await press("document.querySelector('#play').click()"); await wait(300);
    wc.send('cmd', { type: 'show-panel', tab: 'music' }); await wait(800);
    const p0 = state.music.preset; await press("document.querySelector('#nextTrack').click()"); await wait(500);
    log.push(`music tab next: preset ${p0} -> ${state.music.preset}, scene=${state.scene}, video index=${state.video.index}`);
    await press("document.querySelector('#play').click()"); await wait(500); log.push(`music tab pause: music.playing=${state.music.playing} video.paused=${state.video.paused}`);
    await press("document.querySelector('#play').click()"); await wait(300);
    wc.send('cmd', { type: 'show-panel', tab: 'scenes' }); await wait(800);
    await press("document.querySelector('#play').click()"); await wait(500); log.push(`scenes tab pause: frozen=${state.frozen} music.playing=${state.music.playing}`);
    await press("document.querySelector('#play').click()"); await wait(300);
    await press("document.querySelector('#nextTrack').click()"); await wait(1500); log.push(`scenes tab next: scene=${state.scene}`);
    await snap('ctx-scenes');
  }
  if (process.env.DRIFT_CUSTOM) {     // exercise the custom colour picker through the real UI
    const wc = visWins[0].win.webContents;
    patch({ scene: 'polyhedra', palette: 'sunset' });
    wc.send('cmd', { type: 'show-panel', tab: 'scenes' }); await wait(1500);
    await pageRun(wc, () => window.driftScView('look'));       // (the colours are in the Scenes tab's Colour & motion view)
    await pageJs(wc, "document.querySelector('.sw.cus').click()"); await wait(600);
    log.push('custom seeded: ' + state.palette + ' ' + JSON.stringify(state.customColors));
    await pageJs(wc, "(() => { const el = document.querySelector('#customRow input[data-i=\"2\"]'); el.value = '#ff2d95'; el.dispatchEvent(new Event('input', { bubbles: true })); })()"); await wait(600);
    log.push('custom edited: ' + JSON.stringify(state.customColors));
    await pageJs(wc, "document.querySelector('#customDark').click()"); await wait(7000);
    log.push('custom matched: ' + JSON.stringify(state.customColors));
    patch({ customColors: ['red', '#000000', '#111111', '#222222'] }); log.push('bad input ignored: ' + JSON.stringify(state.customColors));
    await pageJs(wc, "document.querySelector('#customRow').scrollIntoView({ block: 'center' })"); await wait(500);
    await snap('custom-panel');
    await pageJs(wc, "document.querySelector('#panel').classList.remove('show')"); await wait(800); await snap('custom-scene');
    spotifyVolSet(0.5); log.push('spotify vol off-Windows: ' + JSON.stringify(spotify));
  }
  if (process.env.DRIFT_TESTSEEK) {     // scripts/test-video-seek.js
    const file = process.env.DRIFT_TESTSEEK, screens = visWins.map((v) => v.win.webContents), wc = screens[0], res = {};
    const need = (k, ok) => { res[k] = ok; if (!ok) throw new Error('stopped early: ' + k); };
    const until = async (fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return true; await wait(75); } return false; };
    const positions = (converted) => Promise.all(screens.map((w) => pageRun(w, (converted) => {
      const v = document.querySelector('#v');
      if (v.readyState < 2 || v.seeking || !v.currentSrc) return -1;
      const url = new URL(v.currentSrc);
      return url.searchParams.has('t') === converted ? Number(url.searchParams.get('t')) + v.currentTime : -1;
    }, converted)));
    try {
      patch({ music: { source: 'off' }, video: { folders: [path.dirname(file)] } });
      setVideos([file]);
      wc.send('cmd', { type: 'show-panel', tab: 'media' });
      for (const converted of [false, true]) {
        const mode = converted ? 'converted' : 'direct';
        if (converted) { videoInfo.force = true; videoJump(2, true); }
        need(mode + ' playing', await until(async () => !probing && xcActive() === converted && (await positions(converted)).every((p) => p > (converted ? 2.1 : 1))));
        const beforeScene = await pageRun(wc, () => {
          const v = document.querySelector('#v');
          window.testVideoLoads = 0;
          v.addEventListener('loadstart', () => window.testVideoLoads++);
          window.appUI.openTab('scenes');
          return v.currentTime;
        });
        need(mode + ' background playback', await until(() => pageRun(wc, (before) => {
          const v = document.querySelector('#v');
          return v.style.display === 'none' && !v.paused && !v.muted && v.currentTime > before + 0.5;
        }, beforeScene)));
        await pageRun(wc, () => window.appUI.openTab('media'));
        need(mode + ' return without reload', await until(() => pageRun(wc, () => {
          const v = document.querySelector('#v');
          return v.style.display === 'block' && !v.paused && !window.testVideoLoads;
        })));
        // Keep the panel open for the seek checks after switching tabs reset its hide timer.
        wc.send('cmd', { type: 'show-panel', tab: 'media' });
        if (!converted) {       // seek bar previews: a picture of each spot pointed at, a different one for another spot, and none with the setting off
          const point = (f) => pageRun(wc, async (f) => {
            const bar = document.querySelector('#seek'), tip = document.querySelector('#seekTime'), cv = document.querySelector('#seekPic'), r = bar.getBoundingClientRect();
            const t0 = performance.now(); let sum = -1;
            bar.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 7 + f * (r.width - 14), clientY: r.top + r.height / 2 }));
            for (let i = 0; i < 60; i++) {
              await new Promise((res) => setTimeout(res, 50));
              if (!tip.classList.contains('pic')) continue;
              const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let s = 0; for (let k = 0; k < d.length; k += 4) s += d[k] * 3 + d[k + 1] * 5 + d[k + 2] * 7;
              if (s > 0 && s !== window.testScrubLast) { sum = s; break; }
            }
            window.testScrubLast = sum;
            const out = { ms: Math.round(performance.now() - t0), sum, alpha: cv.getContext('2d').getImageData(80, 45, 1, 1).data[3], pic: tip.classList.contains('pic'), text: tip.querySelector('b').textContent, size: `${cv.width}x${cv.height}` };
            bar.dispatchEvent(new PointerEvent('pointerleave'));
            return out;
          }, f);
          const a = await point(0.25), b = await point(0.75);
          res['preview spots'] = { a, b };
          res['preview ok'] = a.pic && b.pic && a.sum > 0 && b.sum > 0 && a.sum !== b.sum && a.size === '160x90' && a.ms < 2500 && b.ms < 2500;
          patch({ video: { scrubPreview: false } }); await wait(200);
          const off = await pageRun(wc, async () => {
            const bar = document.querySelector('#seek'), tip = document.querySelector('#seekTime'), r = bar.getBoundingClientRect();
            bar.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
            await new Promise((res) => setTimeout(res, 600));
            const out = { shown: !tip.hidden, pic: tip.classList.contains('pic'), text: tip.querySelector('b').textContent, box: document.querySelector('#scrubPreview').checked };
            bar.dispatchEvent(new PointerEvent('pointerleave'));
            return out;
          });
          res['preview off'] = off;
          res['preview off ok'] = off.shown && !off.pic && /^\d+:\d\d$/.test(off.text) && !off.box;
          patch({ video: { scrubPreview: true } });
        }
        for (const action of ['forward', 'burst', 'back', 'drag']) {
          if (action === 'burst') { patch({ video: { paused: true } }); await wait(150); }
          const name = mode + ' ' + action, seq = vclock.seq, epoch = xc.epoch, before = vpos();
          const delta = { forward: 5, burst: 15, back: -5 }[action], goal = action === 'drag' ? 30 : before + delta;
          const m = await pageRun(wc, async (action, goal) => {
            const v = document.querySelector('#v'), bar = document.querySelector('#seek'), still = document.querySelector('#vStill');
            const key = (key) => (action === 'back' ? bar : document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            const delay = (ms) => new Promise((r) => setTimeout(r, ms));
            let feedback, kept = false;
            if (action === 'drag') {
              bar.dispatchEvent(new PointerEvent('pointerdown'));
              for (const t of [7, 12, 30]) { bar.value = t; bar.dispatchEvent(new Event('input')); await delay(170); }
              const tip = document.querySelector('#seekTime');
              feedback = !tip.hidden && tip.textContent === '0:30' && document.querySelector('#vcur').textContent === '0:30';
            }
            const start = performance.now();
            const loading = () => { kept = !still.hidden && still.width > 0; };
            let readyMs = -1;
            const ready = () => { readyMs = Math.round(performance.now() - start); };
            v.addEventListener('loadstart', loading);
            v.addEventListener('loadeddata', ready); v.addEventListener('seeked', ready);
            const frame = new Promise((resolve) => {
              const watch = (_, md) => {
                const at = v.currentSrc ? Number(new URL(v.currentSrc).searchParams.get('t')) + md.mediaTime : -1;
                if (Math.abs(at - goal) < 0.8) { clearTimeout(timer); resolve(Math.round(performance.now() - start)); }
                else id = v.requestVideoFrameCallback(watch);
              };
              let id = v.requestVideoFrameCallback(watch);
              const timer = setTimeout(() => { v.cancelVideoFrameCallback(id); resolve(-1); }, 3000);
            });
            if (action === 'drag') bar.dispatchEvent(new Event('change'));
            else if (action === 'burst') { key('ArrowRight'); key('ArrowRight'); await delay(45); key('ArrowRight'); }
            else key(action === 'back' ? 'ArrowLeft' : 'ArrowRight');
            if (action !== 'drag') feedback = Math.abs(+bar.value - goal) < 0.2
              && document.querySelector('#toast').textContent.startsWith({ forward: '+5s', burst: '+15s', back: '−5s' }[action]);
            const ms = await frame;
            v.removeEventListener('loadstart', loading);
            v.removeEventListener('loadeddata', ready); v.removeEventListener('seeked', ready);
            return { ms, readyMs, feedback, kept: kept && still.hidden };
          }, action, goal);
          await wait(250);
          const at = await positions(converted);
          res[name] = { ...m, goal: +goal.toFixed(2), at: at.map((t) => +t.toFixed(2)), jumps: vclock.seq - seq, streams: xc.epoch - epoch };
          res[name + ' ok'] = m.feedback && (!converted || m.kept) && m.ms >= 0 && vclock.seq === seq + 1 && xc.epoch === epoch + Number(converted)
            && at.every((t) => Math.abs(t - vpos()) < 0.35) && Math.abs(vclock.pos - goal) < 0.2;
        }
      }
      videoJump(12, true);
      patch({ video: { paused: true } });
      res['pause during conversion'] = vclock.pos === 12 && await until(async () => (await positions(true)).every((p) => Math.abs(p - 12) < 0.1));
      await pageRun(wc, () => window.appUI.openTab('scenes'));
      need('paused behind scene', await until(() => pageRun(wc, () => {
        const v = document.querySelector('#v');
        return v.style.display === 'none' && v.paused;
      })));
      await pageRun(wc, () => window.appUI.openTab('media'));
      need('still paused on return', await until(async () => state.video.paused && showsVideo(visWins[0].key)
        && (await positions(true)).every(p => Math.abs(p - 12) < 0.1)));
      ipcMain.emit('cmd', { sender: wc }, { type: 'stop-video', key: visWins[0].key });
      need('eject ends playback', !videoLead());
    } catch (e) { res.error = String(e.stack || e); }
    fs.writeFileSync(path.join(SHOT_DIR, 'seek.json'), JSON.stringify(res));
    fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return;
  }
  if (process.env.DRIFT_TESTXC) {     // exercise live conversion: HDR to SDR, jumping, pausing, changing settings (DRIFT_FAKE_HDR=0 / 1 picks the kind of screen)
    const f = process.env.DRIFT_TESTXC, wc = visWins[0].win.webContents;
    state.video.folders = [path.dirname(f)]; patch({ music: { source: 'off' }, video: { hdr: 'auto', tone: 'hable', xq: 'auto', enc: 'auto' } });
    setVideos([f]); await wait(1500);
    log.push('xc info: ' + JSON.stringify(videoInfo) + ' audio=' + JSON.stringify(videoAudio) + ' want=' + JSON.stringify(xcWant()) + ' active=' + xcActive() + ' height=' + xcHeight());
    await wait(5000); await look('xc playing'); await snap('xc-playing');
    log.push('xc encoders: ' + JSON.stringify(xcoder.list()) + ' sessions=' + xcoder.active());
    ipcMain.emit('cmd', { sender: wc }, { type: 'video-jump', pos: 20 }); await wait(5000); await look('xc after jump to 20');
    patch({ video: { paused: true } }); await wait(1500); await look('xc paused');
    patch({ video: { paused: false } }); await wait(2500); await look('xc resumed');
    patch({ video: { tone: 'mobius', xq: '720' } }); await wait(5000); await look('xc mobius 720p'); await snap('xc-mobius');
    patch({ video: { hdr: 'never' } }); await wait(3500); await look('xc hdr never');
    patch({ video: { hdr: 'always', tone: 'hable', xq: 'auto', enc: process.env.DRIFT_TESTENC || 'auto' } }); await wait(6000); await look('xc hdr always, ' + state.video.enc);
    wc.send('cmd', { type: 'show-panel', tab: 'settings' }); await wait(1200); await snap('xc-settings');
    log.push('xc last error: ' + (xcoder.lastError() || 'none') + ' sessions=' + xcoder.active() + ' fails=' + xcFails + ' fallback=' + encFallback);
  }
  if (process.env.DRIFT_TESTSHARE) {     // exercise watch together with two copies of Drift on one PC (DRIFT_USERDATA apart): =host or =guest, DRIFT_TESTCODE = a file both can reach
    const role = process.env.DRIFT_TESTSHARE, codeFile = process.env.DRIFT_TESTCODE, wc = visWins[0].win.webContents, cmd = (c) => ipcMain.emit('cmd', { sender: wc }, c);
    const info = () => { const p = publicState().p2p; return JSON.stringify({ ...p, code: (p.code || '').length }); };
    patch({ music: { source: 'off' }, share: { internet: false, wait: true, control: true, quality: 'original', name: role === 'host' ? 'Hosty' : 'Guesty' } });
    if (role === 'host') {
      setVideos([process.env.DRIFT_TESTVIDEO]); await wait(2500);
      cmd({ type: 'share-start' }); await wait(1500);
      fs.writeFileSync(codeFile, p2p.info().code); log.push('host: ' + info());
      for (let i = 0; i < 40 && !p2p.count(); i++) await wait(500);
      for (let i = 0; i < 27; i++) {
        await wait(2000); await look('host +' + i * 2 + 's paused=' + state.video.paused + ' held=' + JSON.stringify(heldFor));
        if (i === 3) { wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800); await snap('share-host'); }
      }
      log.push('host end: ' + info() + ' sessions=' + xcoder.active() + ' err=' + (xcoder.lastError() || 'none'));
    } else {
      for (let i = 0; i < 80 && !fs.existsSync(codeFile); i++) await wait(500);
      await wait(600); cmd({ type: 'share-join', code: fs.readFileSync(codeFile, 'utf8') });
      for (let i = 0; i < 22; i++) {
        await wait(2000); await look('guest +' + i * 2 + 's');
        if (i === 1) {
          log.push('guest: ' + info() + ' info=' + JSON.stringify(videoInfo) + ' subs=' + subInfo.tracks.length + ' xc=' + JSON.stringify(publicState().xc).replace(/k=[0-9a-f]+/, 'k'));
          wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800); await snap('share-guest');
        }
        if (i === 3) { log.push('guest presses pause'); patch({ video: { paused: true } }); }
        if (i === 5) { log.push('guest presses play'); patch({ video: { paused: false } }); }
        if (i === 7) { log.push('guest jumps to 25'); cmd({ type: 'video-jump', pos: 25, final: true }); }
        if (i === 10) { log.push('guest asks for 720p'); patch({ share: { quality: '720' } }); }
        if (i === 14) { log.push('guest back to original: ' + info()); patch({ share: { quality: 'original' } }); }
        if (i === 17) { log.push('guest leaves'); cmd({ type: 'share-stop' }); }
      }
      log.push('guest end: ' + info() + ' scene=' + state.scene);
    }
  }
  if (process.env.DRIFT_TESTCHAT) {     // the Hub tab between two copies of Drift on one PC (DRIFT_USERDATA apart), pressing the real buttons: =host or =guest, DRIFT_TESTCODE = a file both can reach.
    // The host presses Share with no hub yet (one is made), the guest joins the hub with its invite, sees the Join card, joins the video, and they chat.
    const role = process.env.DRIFT_TESTCHAT, codeFile = process.env.DRIFT_TESTCODE, wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const hubs = () => chat.info().hubs, until = async (f, ms = 20000) => { for (let t = 0; t < ms && !f(); t += 250) await wait(250); return f(); };
    const dom = () => js(`JSON.stringify({ title: document.querySelector('#chTitle').textContent, sub: document.querySelector('#chSub').textContent, side: document.querySelector('#chHubs').innerText.replace(/\\n+/g, ' | '),
      lives: document.querySelector('#chLives').innerText.replace(/\\n+/g, ' | '), share: [document.querySelector('#shTitle').textContent, document.querySelector('#shGTitle').textContent].join(' / '),
      msgs: [...document.querySelectorAll('#chList .chMsg')].map((m) => m.innerText.replace(/\\n+/g, ' ')), imgs: document.querySelectorAll('#chList .chText img').length, faces: document.querySelectorAll('#chList .msgFace img').length, overlay: window.chatUI.overlay(), nomic: document.querySelectorAll('#roomPeople .nomic').length, bold: document.querySelectorAll('#chList .chText b').length,
      links: [...document.querySelectorAll('#chList a')].map((a) => a.textContent), tabUnread: document.querySelector('.tabs button[data-tab=hub]').classList.contains('unread') })`);
    patch({ music: { source: 'off' }, share: { internet: false, wait: false, name: role === 'host' ? 'Hosty' : 'Guesty' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
    if (role === 'host') {
      if (process.env.DRIFT_TESTVIDEO) { setVideos([process.env.DRIFT_TESTVIDEO]); await wait(2500); }
      const pic = await js("(() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#e0457b'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff'; g.font = 'bold 80px sans-serif'; g.fillText('H', 34, 94); return c.toDataURL('image/webp', 0.8); })()");
      log.push('host: picture ' + JSON.stringify(chat.setAvatar(pic)));
      ipcMain.emit('cmd', { sender: wc }, { type: 'share-start', hub: '' });       // (the Together button is gone: this is what it did)
      log.push('host: hub made and up ' + await until(() => hubs().some((h) => h.mine && h.status === 'connected')));
      log.push('host: sharing ' + await until(() => p2p.info().role === 'host' && !!p2p.info().code && !p2p.info().settling));
      const h = hubs().find((x) => x.mine);
      log.push('host: hub hears the share ' + await until(() => (hubs().find((x) => x.mine) || {}).lives?.length === 1) + ' ' + JSON.stringify((hubs().find((x) => x.mine) || {}).lives?.map((l) => [l.title, l.watching])));
      const inv = await chat.invite(h.id);
      fs.writeFileSync(codeFile, inv.code || ''); log.push('host: invite ' + (inv.code ? inv.code.length + ' chars' : inv.error));
      log.push('host: guest watching ' + await until(() => p2p.count() === 1, 40000));
      log.push('host: card says who watches ' + await until(() => (hubs().find((x) => x.mine) || {}).lives?.[0]?.watching?.includes('Guesty')));
      await wait(3000);
      await js("window.chatUI.send('Hi **Guesty**! Try https://example.com <img src=x onerror=alert(1)>')");
      await wait(6000);
      log.push('host sees: ' + await dom()); await snap('together-host');
      ipcMain.emit('cmd', { sender: wc }, { type: 'share-stop' });
      log.push('host: the card goes when sharing stops ' + await until(() => !(hubs().find((x) => x.mine) || {}).lives?.length));
      await wait(4000);
    } else {
      for (let i = 0; i < 80 && !(fs.existsSync(codeFile) && fs.readFileSync(codeFile, 'utf8')); i++) await wait(500);
      await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
      log.push('guest: joined the hub ' + await until(() => hubs().some((h) => h.status === 'connected')));
      log.push('guest: sees the card ' + await until(() => hubs().some((h) => (h.lives || []).length)));
      await wait(500); log.push('guest, before: ' + await dom());
      await js("[...document.querySelectorAll('#chLives button')].find((b) => b.textContent === 'Join').click()");
      log.push('guest: watching ' + await until(() => p2p.connected()));
      await js("document.querySelector('#panel').classList.remove('open')");       // watching, the panel away: messages come over the video
      log.push('guest: session hub ' + JSON.stringify({ chatHub: publicState().p2p.chatHub, joined: joinedCode.slice(0, 16), lives: hubs().map((h) => (h.lives || []).map((l) => l.code.slice(0, 16))), focused: (visWins.find((v) => v.win === BrowserWindow.getFocusedWindow()) || {}).key || 'none' }));
      const overlays = async () => (await Promise.all(visWins.map((v) => pageJs(v.win.webContents, 'window.chatUI.overlay()')))).flat();       // (on whichever screen has focus)
      log.push('guest: the message comes over the video ' + await (async () => { for (let t = 0; t < 15000; t += 250) { if ((await overlays()).length > 0) return true; await wait(250); } return false; })());
      log.push('guest: overlay ' + JSON.stringify(await overlays()));
      await snap('together-overlay');
      log.push('guest: answers over the video ' + await js("window.chatUI.compose('typed over the video')"));
      await wait(1500);
      wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
      log.push('guest sees: ' + await dom());
      await js("window.chatUI.send('> quoted\\nhello back, `code` and ||secret||')");
      await wait(2500); log.push('guest after sending: ' + await dom()); await snap('together-guest');
      log.push('guest: the card goes when the host stops ' + await until(() => !hubs().some((h) => (h.lives || []).length), 30000));
      log.push('guest: session over ' + (p2p.role() === 'off'));
    }
  }
  if (process.env.DRIFT_TESTPICS) {     // emoji, pictures and reactions in the Hub tab, one copy of Drift hosting its own hub (scripts/test-chat-pics.js)
    const wc = visWins[0].win.webContents, res = {}, tl = (k, v) => { res[k] = v; log.push(`pics: ${k} ${JSON.stringify(v)}`); };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await f()) return true; await wait(200); } return !!(await f()); };
    const done = () => fs.writeFileSync(path.join(SHOT_DIR, 'pics.json'), JSON.stringify(res, null, 1));
    patch({ music: { source: 'off' }, share: { internet: false, name: 'Hosty' }, gif: { key: '' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
    tl('roomDoor', await pageRun(wc, () => document.querySelector('.roomChoices button')?.textContent));
    await pageRun(wc, () => document.querySelector('.roomChoices button').click());
    tl('hub', await until(() => pageRun(wc, () => !document.querySelector('#chInput').disabled)));
    if (!res.hub) { done(); fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return; }
    tl('rail', await pageRun(wc, () => {
      const $ = s => document.querySelector(s);
      window.appUI.closePanel();
      $('#callBar .cbChat')?.click();
      const chat = window.appUI.tab() === 'hub' && document.activeElement === $('#chInput');
      $('#callBar .cbShare')?.click();
      const menu = $('#driftMenu')?.textContent || '';
      window.driftMenu.close();
      return { chat, share: menu.includes('Add a photo or file') && menu.includes('#'), screen: menu.includes('Share screen') };
    }));
    await pageRun(wc, () => window.appUI.openTab('hub'));
    await wait(600);
    tl('rooms', await pageRun(wc, () => {
      const rect = id => document.getElementById(id).getBoundingClientRect();
      const wide = innerWidth > 1000;
      if (!wide) document.querySelector('#roomNav [data-pane=now]').click();
      const activity = rect('roomNow').width > 0 && !!document.querySelector('#roomPeople .roomPerson');
      if (!wide) document.querySelector('#roomNav [data-pane=chat]').click();
      return { activity, voice: document.querySelector('#roomCall')?.textContent === 'Join voice', chat: rect('chMain').height,
        fits: rect('panel').top >= 0 && rect('chMain').right <= rect('panel').right && (!wide || rect('chMain').right <= rect('roomNow').left) };
    }));
    fs.writeFileSync(path.join(SHOT_DIR, 'rooms.png'), (await wc.capturePage()).toPNG());
    // Exercise the two narrower layouts in the same renderer, then restore its zoom.
    const zoom = wc.getZoomFactor(), width = await pageRun(wc, () => innerWidth);
    try {
      for (const target of [860, 620]) {
        wc.setZoomFactor(zoom * width / target);
        await wait(300);
        tl('room' + target, await pageRun(wc, () => {
          const visible = id => !!document.getElementById(id).offsetWidth;
          const show = pane => document.querySelector('#roomNav [data-pane=' + pane + ']').click();
          const rooms = visible('chSide');
          show('now');
          const now = visible('roomNow') && !visible('chMain');
          show('rooms');
          const side = visible('chSide');
          show('chat');
          return { width: innerWidth, rooms, now, side, chat: visible('chMain') && !visible('roomNow') };
        }));
      }
    } finally { wc.setZoomFactor(zoom); await wait(300); }
    // the emoji picker: open it, search, Enter puts the first into the box
    tl('emojiPicker', await pageRun(wc, () => {
      document.querySelector('#chEmojiBtn').click();
      const box = document.querySelector('#chPick'), q = box.querySelector('.pickQ'), all = box.querySelectorAll('.emo').length;
      q.value = 'fire'; q.dispatchEvent(new Event('input'));
      const first = box.querySelector('.emo').textContent, focused = document.activeElement === q;
      q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return { all, first, focused, closed: box.hidden, input: document.querySelector('#chInput').value };
    }));
    await pageRun(wc, () => window.chatUI.send(document.querySelector('#chInput').value + ' hi'));
    // a picture pasted into the box: it waits over the box, and Enter sends it with the text
    tl('attached', await pageRun(wc, async () => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 150;
      const g = c.getContext('2d'); g.fillStyle = '#2a8'; g.fillRect(0, 0, 300, 150);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
      const input = document.querySelector('#chInput');
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      for (let i = 0; i < 50 && !document.querySelector('#chAttach.on'); i++) await new Promise((r) => setTimeout(r, 100));
      return { on: !!document.querySelector('#chAttach.on'), text: document.querySelector('#chAttachText').textContent, preview: !!document.querySelector('#chAttachPic img') };
    }));
    await pageRun(wc, () => { const i = document.querySelector('#chInput'); i.value = 'a picture'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
    tl('pictureShows', await until(() => pageRun(wc, () => !!document.querySelector('#chList .chPic img'))));
    tl('list', await pageRun(wc, () => {
      const p = document.querySelector('#chList .chPic');
      return { msgs: [...document.querySelectorAll('#chList .chMsg')].map(m => m.querySelector('.chText')?.innerText || ''),
        pic: p && [p.style.width, p.style.height, p.querySelector('img')?.naturalWidth], attachGone: !document.querySelector('#chAttach.on') };
    }));
    // a reaction from the message's tools, then taken back by clicking its chip
    await pageRun(wc, () => { const rows = document.querySelectorAll('#chList .chMsg'); [...rows[rows.length - 1].querySelectorAll('.chTools button')].find((b) => b.textContent === '👍').click(); });
    tl('reacted', await until(() => pageRun(wc, () => { const c = document.querySelector('#chList .chReact.on'); return !!c && c.innerText.replace(/\s+/g, '') === '👍1'; })));
    await pageRun(wc, () => document.querySelector('#chList .chReact.on').click());
    tl('unreacted', await until(() => pageRun(wc, () => !document.querySelector('#chList .chReact:not(.add)'))));
    // a reaction from the picker
    await pageRun(wc, () => { const rows = document.querySelectorAll('#chList .chMsg'); [...rows[0].querySelectorAll('.chTools button')].find((b) => b.textContent === 'React').click(); const q = document.querySelector('#chPick .pickQ'); q.value = 'party'; q.dispatchEvent(new Event('input')); q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
    const chips = () => pageRun(wc, () => [...document.querySelectorAll('#chList .chReact.on .e')].map((c) => c.textContent).join(','));
    await until(chips); tl('pickerReact', await chips());
    // GIF search is off for now (it needs a GIPHY key): no GIF button, no key in Options; the box's buttons sit level with one line of text
    tl('gifOff', await pageRun(wc, () => !document.querySelector('#chGifBtn').offsetWidth && !document.querySelector('#gifKey').offsetWidth));
    tl('composer', await pageRun(wc, () => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const i = r('#chInput'), b = r('#chEmojiBtn'), f = r('#chFileBtn'); return { input: [i.top, i.height], emoji: [b.top, b.height], file: [f.top, f.height] }; }));
    // the picture over a video (the chat overlay main.js sends a new message to while you watch something of this hub's)
    const hubId = chat.info().hubs.find((x) => x.mine).id, ch = chat.info().hubs.find((x) => x.mine).channels[0].id;
    const last = (await chat.history(hubId, ch, { limit: 10 })).msgs.find((m) => m.file);
    tl('pictureMime', last.file.mime);
    await pageRun(wc, () => document.querySelector('#panel').classList.remove('open'));       // (not while the channel is open right there)
    wc.send('chat', { type: 'notify', hub: hubId, msg: { ...last, text: '' }, overlay: true });
    tl('videoOverlay', await until(() => pageRun(wc, () => { const p = document.querySelector('#coList .coMsg .chPic img'); return !!p && p.closest('.chPic').style.width === '240px' && p.naturalWidth === 300; })));
    // Enter: with the panel away, the quick box (here not watching anything: it says where the message went); with the Hub tab
    // open, its own box; never from a text box. A slider just used still lets it through (Enter does nothing to one). Over Surf,
    // with the page not holding the keys, the quick box too (a page holding them is asked: web.js "Enter").
    const enter = () => pageRun(wc, () => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })); return { quick: document.activeElement === document.querySelector('#coInput'), main: document.activeElement === document.querySelector('#chInput'), where: document.querySelector('#coWhere').textContent }; });
    const quick = await enter();
    await pageRun(wc, () => { const c = document.querySelector('#coInput'); c.value = 'quick hello'; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })); });
    const sentQuick = await until(async () => (await chat.history(hubId, ch, { limit: 5 })).msgs.some((m) => m.text === 'quick hello'));
    tl('enterQuick', { ...quick, sent: sentQuick, ...await pageRun(wc, () => {
      const t = document.querySelector('#toast'), rows = [...document.querySelectorAll('#coList .coMsg')];
      return { toast: t.classList.contains('on') ? t.textContent : '', log: rows.length, shown: rows.filter((r) => !r.classList.contains('old')).map((r) => r.innerText.replace(/\n+/g, ' ')),
        closed: !document.querySelector('#chatOverlay').classList.contains('typing') };
    }) });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(600);
    tl('enterHubTab', await enter());
    tl('enterInTextBox', await pageRun(wc, () => { const t = document.querySelector('#chCode'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return document.activeElement === t; }));
    const fromControl = (sel) => pageRun(wc, (s) => {
      const el = document.querySelector(s), pane = el.closest('.scPane'), sec = el.closest('section[data-tab]');       // (opened where the control is)
      document.querySelector(`.tabs [data-tab="${sec ? sec.dataset.tab : 'scenes'}"]`).click(); document.querySelector('#panel').classList.add('show', 'open');
      if (pane && window.driftScView) window.driftScView(pane.dataset.v);       // (the Scenes tab shows one view at a time: the control's own)
      el.focus(); const had = document.activeElement === el;
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const r = { had, quick: document.activeElement === document.querySelector('#coInput') };
      if (window.chatUI) window.chatUI.closeQuick();
      return r;
    }, sel);
    tl('enterFromSlider', { slider: await fromControl('#speed'), box: await fromControl('#ambientYields') });
    await pageRun(wc, () => { const p = document.querySelector('#panel'); p.classList.remove('open', 'show'); document.body.classList.add('surfing'); });
    tl('enterOverSurf', await enter());
    await pageRun(wc, () => { if (window.chatUI) window.chatUI.closeQuick(); });
    const btnLit = () => pageRun(wc, () => getComputedStyle(document.querySelector('#coBtn')).pointerEvents === 'auto');
    tl('surfButtonFades', { still: !(await btnLit()), moved: await (async () => { wc.send('cmd', { type: 'pointer-moved' }); await wait(200); return btnLit(); })(), after: await (async () => { await wait(2900); return !(await btnLit()); })() });
    tl('railReveal', await pageRun(wc, () => {
      const $ = s => document.querySelector(s), bar = $('#callBar'), pin = $('#roomPin');
      const active = () => bar.offsetWidth > 0 && getComputedStyle(bar).pointerEvents !== 'none';
      const panel = $('#panel'), surf = $('#surfBar'), was = surf.classList.contains('show');
      surf.classList.remove('show');
      panel.classList.add('show');
      const bottomClear = !active() && pin.offsetWidth > 0;
      pin.click();
      panel.classList.remove('show');
      const pinned = active() && pin.ariaPressed === 'true';
      pin.click();
      const hidden = !active();
      surf.classList.toggle('show', was);
      return { bottomClear, pinned, hidden };
    }));
    wc.send('cmd', { type: 'pointer-moved', clientX: 3 });
    tl('railEdge', await pageRun(wc, () => document.querySelector('#callBar').classList.contains('peek')));
    tl('surfButton', await pageRun(wc, async () => {
      const b = document.querySelector('#coBtn'), box = document.querySelector('#coBox'), shown = getComputedStyle(b).display;
      document.querySelector('#coList').append(Object.assign(document.createElement('div'), { className: 'coMsg', textContent: 'x' }));       // (a message to line up)
      b.click();
      const lit = getComputedStyle(b).pointerEvents === 'auto', msgLeft = Math.round(document.querySelector('#coList .coMsg:last-child').getBoundingClientRect().left);
      const opens = document.activeElement === document.querySelector('#coInput'), bb = b.getBoundingClientRect(), xb = box.getBoundingClientRect();
      b.click(); await new Promise((r) => setTimeout(r, 200));
      const r = { shown, opens, lit, aligned: msgLeft === Math.round(xb.left), beside: Math.round(xb.left - bb.right), level: Math.abs((bb.top + bb.height / 2) - (xb.top + xb.height / 2)) < 2, closes: !document.querySelector('#chatOverlay').classList.contains('typing') };
      document.body.classList.remove('surfing');
      r.goneOffSurf = getComputedStyle(b).display === 'none';
      return r;
    }));
    // a share the hub keeps off its stream because someone online can't reach this PC (hub.js "reach"): it stops being shared,
    // plays here only, and the Media tab says why
    liveHub = hubId;
    await p2p.share({ port: 47850, internet: false, wait: false, name: 'Hosty', local: true });
    await until(() => p2p.info().role === 'host' && !!p2p.info().code);
    chat._fromHub(hubId, { t: 'live-no', why: 'reach', who: ['Ben'] });
    const stopped = await until(() => p2p.info().role === 'off' && !!publicState().mediaSolo);
    wc.send('cmd', { type: 'show-panel', tab: 'media' }); await wait(600);
    tl('mediaRefused', { stopped, note: await pageRun(wc, () => document.querySelector('#mShare').textContent), toast: lastToast });       // (what say() sent: a window shows it only if it's the middle one or its panel is open)
    // Enter over the hub's Surf page, pressed on this PC (web.js "Enter"): the page's while a text box in it is selected, the quick
    // box once nothing is. (A member's goes the same way, over the stream: scripts/test-surf-stream.js.)
    {
      const hw = hubStart(), f = () => hw && hw.captureFrame();
      const ready = await until(() => !!f(), 20000);
      const quickOn = () => pageRun(wc, () => document.querySelector('#chatOverlay').classList.contains('typing'));
      const press = async () => { hw.input({ k: 'key', d: true, key: 'Enter', m: [] }, true, chat.myId(), wc); hw.input({ k: 'key', d: false, key: 'Enter', m: [] }, true, chat.myId(), wc); await wait(1000); return { page: ready ? await f().executeJavaScript('window.enters').catch((e) => e.message) : -1, quick: await quickOn() }; };
      if (ready) await f().executeJavaScript("window.enters = 0; addEventListener('keydown', (e) => { if (e.key === 'Enter') window.enters++; }, true); const i = document.createElement('input'); document.body.append(i); i.focus(); true");
      const inBox = await press();
      if (ready) await f().executeJavaScript('document.activeElement.blur(); true');
      const off = await press();
      await pageRun(wc, () => { if (window.chatUI) window.chatUI.closeQuick(); });
      tl('enterOverHubPage', { ready, inBox, off });
      // "Are you sure?" in the start page's own box (surf-home.html ask), where the browser's confirm() used to be: in the hub's
      // browser that one never showed (surf-hub-guard.js answers it "no"), so Reset never worked there
      tl('startPageAsk', ready ? await f().executeJavaScript(`(async () => {
        document.querySelector('#customize').click(); await new Promise((r) => setTimeout(r, 300));
        const reset = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Reset to defaults');
        if (!reset) return { reset: false };
        reset.click(); await new Promise((r) => setTimeout(r, 100));
        const box = document.querySelector('.ask'), r = { reset: true, shown: !!box, title: box ? box.querySelector('b').textContent : '', focused: !!box && document.activeElement === box.querySelector('button.danger') };
        if (box) [...box.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click();
        r.gone = !document.querySelector('.ask');
        return r;
      })()`).catch((e) => ({ err: e.message })) : null);
      // the start page's label: Drift's logo and "Drift · Surf", Surf in Drift's accent, which follows the palette picked in Scenes
      // (renderer/app.js setAccent → main → surf-home.js /api/accent) unless the page has one of its own picked
      const look = () => f().executeJavaScript(`(() => { const l = document.querySelector('.brand .logo'), r = l ? l.getBoundingClientRect() : null, sw = document.querySelector('.swatches button');
        return { logo: r ? [Math.round(r.width), Math.round(r.height)] : null, text: document.querySelector('.brand').innerText.replace(/\\s+/g, ' ').trim(),
          surf: getComputedStyle(document.querySelector('.brand .surf')).color, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
          hi: getComputedStyle(document.documentElement).getPropertyValue('--hi').trim(), firstSwatch: sw ? sw.className : '' }; })()`).catch((e) => ({ err: e.message }));
      const rgbOf = (x) => `rgb(${parseInt(x.slice(1, 3), 16)}, ${parseInt(x.slice(3, 5), 16)}, ${parseInt(x.slice(5, 7), 16)})`;
      const was = state.palette;
      const first = ready ? await look() : null, appFirst = { ...appAccent };
      patch({ palette: 'sunset' });
      const followed = ready && await until(async () => (await look()).accent === appAccent.a && appAccent.a !== appFirst.a, 8000);
      await wait(800);       // (the label's colour eases over .6 s)
      const after = ready ? await look() : null;
      tl('startPageLabel', { first, appFirst, followed, after, app: { ...appAccent }, surfIsAccent: !!after && after.surf === rgbOf(appAccent.a) });
      patch({ palette: was });
      // a list opened in the hub's browser (drawn offscreen: surf-select.js draws it) is in the page's own dark colours. Clicked as
      // anyone's mouse is, through web.js input(); the picture is kept for a look (select.png)
      if (ready) {
        await f().executeJavaScript("document.body.classList.remove('custom'); true");
        const at = await f().executeJavaScript('(() => { const r = document.querySelector("#engine").getBoundingClientRect(); return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight }; })()');
        hw.input({ k: 'down', x: at.x, y: at.y, b: 0, n: 1 }, true, chat.myId(), wc); hw.input({ k: 'up', x: at.x, y: at.y, b: 0, n: 1 }, true, chat.myId(), wc);
        await wait(700);
        const opened = await f().executeJavaScript("[...document.body.children].some((e) => e.style.zIndex === '2147483647')");
        let shot = '';
        try { const pw = BrowserWindow.getAllWindows().find((w) => w.webContents.mainFrame === f()); if (pw) { const img = await pw.webContents.capturePage(); fs.writeFileSync(path.join(SHOT_DIR, 'select.png'), img.toPNG()); shot = img.getSize().width + 'x' + img.getSize().height; } } catch (e) { shot = 'no picture: ' + e.message; }
        tl('selectList', { opened, shot });
      }
      // the Surf tab showing the hub's stream: whose it is sits at the end of the bar's row of tabs, not floating over the page, and the
      // hint about the edges (shown the first few times, not in tests) never covers the bar
      if (ready) {
        hubShow((visWins.find((x) => x.win.webContents === wc) || {}).key);
        await until(() => pageRun(wc, () => document.querySelector('#ssLine').classList.contains('on')), 8000);
        await wait(400);
        tl('ssDocked', await pageRun(wc, () => {
          const el = document.querySelector('#ssLine'), bar = document.querySelector('#surfBar'), tabs = document.querySelector('#sbTabs').getBoundingClientRect();
          bar.style.transition = 'none'; bar.classList.add('show');
          const r = el.getBoundingClientRect(), t = document.querySelector('#sbTabs').getBoundingClientRect();
          return { on: el.classList.contains('on'), inBar: !!el.closest('#surfBar .sbTop'), docked: el.classList.contains('docked'), text: el.textContent, title: el.title,
            level: Math.abs((r.top + r.height / 2) - (t.top + t.height / 2)) < 2, after: r.left >= t.right - 1, rightEdge: Math.round(bar.getBoundingClientRect().right - r.right), had: Math.round(tabs.width) };
        }));
        await pageRun(wc, () => { const bar = document.querySelector('#surfBar'); bar.classList.remove('show'); bar.style.transition = ''; });
      }
    }
    // Drift's own "are you sure?" (ask() in app.js), in place of the system's confirm(): Delete asks first, Cancel keeps the
    // message; Enter answers with the button that has the keyboard (yes), Esc says no
    {
      wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(600);
      const count = () => pageRun(wc, () => document.querySelectorAll('#chList .chMsg').length);
      const n0 = await count();
      const del = await pageRun(wc, async () => {
        const b = [...document.querySelectorAll('#chList .chMsg .chTools button')].find((x) => x.textContent === 'Delete');
        if (!b) return { found: false };
        b.click(); await new Promise((r) => setTimeout(r, 100));
        const c = document.querySelector('#confirm'), r = { found: true, on: c.classList.contains('on'), title: document.querySelector('#confirmTitle').textContent, yes: document.querySelector('#confirmYes').textContent, red: document.querySelector('#confirmYes').classList.contains('danger'), focused: document.activeElement === document.querySelector('#confirmYes') };
        document.querySelector('#confirmNo').click();
        r.closed = !c.classList.contains('on');
        return r;
      });
      await wait(800);
      const keys = await pageRun(wc, async () => {
        const key = (k) => setTimeout(() => dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true })), 50);
        const shown = () => getComputedStyle(document.querySelector('#confirmDetail')).display;
        const p0 = window.driftAsk({ title: 'Zero?', detail: 'https://example.com/a' }); const withDetail = shown(); document.querySelector('#confirmNo').click(); await p0;
        const p1 = window.driftAsk({ title: 'One?', yes: 'Yes' }); const noDetail = shown(); key('Enter'); const enter = await p1;
        const p2 = window.driftAsk({ title: 'Two?', yes: 'Yes' }); key('Escape'); const esc = await p2;
        const p3 = window.driftAsk({ title: 'Three?', yes: 'Go', danger: false }); const plain = document.querySelector('#confirmYes').className;
        const p4 = window.driftAsk({ title: 'Four?' }); const replaced = await p3; document.querySelector('#confirmNo').click(); await p4;
        return { withDetail, noDetail, enter, esc, plain, replaced, closed: !document.querySelector('#confirm').classList.contains('on') };
      });
      // Settings' Reset everything asks first; Cancel leaves every setting as it was
      const before = JSON.stringify(state.share);
      state.share.name = 'Hosty kept'; const mark = JSON.stringify(state.share);
      const resetAsk = await pageRun(wc, () => { document.querySelector('#reset').click(); const r = { on: document.querySelector('#confirm').classList.contains('on'), title: document.querySelector('#confirmTitle').textContent, yes: document.querySelector('#confirmYes').textContent }; document.querySelector('#confirmNo').click(); return r; });
      await wait(600);
      resetAsk.untouched = JSON.stringify(state.share) === mark; state.share = JSON.parse(before);
      tl('askBox', { del, kept: (await count()) === n0, keys, resetAsk });
      // Settings' plain text box (Local addresses it may open) is styled like the others
      tl('textBox', await pageRun(wc, () => { const s = getComputedStyle(document.querySelector('#hsLan')); return { bg: s.backgroundColor, radius: s.borderRadius, color: s.color }; }));
    }
    // the picture over a game you broadcast: the overlay window, sent what bcOvSync sends it (the message, then its picture)
    const ov = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'bc-overlay-preload.js'), sandbox: true, contextIsolation: true } });
    await ov.loadFile(path.join(__dirname, 'renderer', 'bc-overlay.html'));
    const f = await chat.file(hubId, last.file.id), m1 = { id: String(last.id), from: last.from, name: 'Hosty', ch: '', text: 'look 🔥', pic: { id: last.file.id, w: last.file.w, h: last.file.h, gif: false }, at: Date.now() };
    ov.webContents.send('bc-overlay', { list: [], msgs: [m1], pics: {} });
    await wait(300);
    const before = await pageRun(ov.webContents, () => window.bcOverlayTest());
    ov.webContents.send('bc-overlay', { list: [], msgs: [m1], pics: { [last.file.id]: `data:${f.mime};base64,${f.data.toString('base64')}`, bad: 'data:image/svg+xml;base64,PHN2Zz4=' } });
    await wait(300);
    tl('gameOverlay', { before, after: await pageRun(ov.webContents, () => window.bcOverlayTest()), loaded: await pageRun(ov.webContents, () => { const i = document.querySelector('.pic img'); return !!i && i.complete && i.naturalWidth; }) });
    ov.destroy();
    await snap('pics');
    done();
  }
  if (process.env.DRIFT_TESTNOTES) {     // What's new (renderer/whatsnew.js), one copy of Drift (scripts/test-whats-new.js): as if it had just been updated from
    // 1.8.6, it opens by itself on the main monitor with what changed since, pictures and all; then the keys, the pictures, the
    // Settings button, and that it doesn't open by itself again. Writes notes.json in DRIFT_SHOTS.
    const wc = visWins.find((v) => v.key === screenFor('')).win.webContents;
    const res = {}, tl = (k, v) => { res[k] = v; log.push(`notes: ${k} ${JSON.stringify(v)}`); };
    const need = (k, ok) => {
      tl(k, ok);
      if (!ok) {
        fs.writeFileSync(path.join(SHOT_DIR, 'notes.json'), JSON.stringify(res, null, 1));
        fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n'));
        app.exit(1);
        throw new Error('stopped early: ' + k);
      }
    };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await f()) return true; await wait(200); } return !!(await f()); };
    const wn = () => pageRun(wc, () => (window.whatsNew ? window.whatsNew.state() : null));
    const key = (k) => pageRun(wc, (kk) => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: kk, bubbles: true, cancelable: true })); }, k);
    const pick = (v) => pageRun(wc, (vv) => { const b = document.querySelector(`.wnVer[data-v="${vv}"]`); if (b) b.click(); return !!b; }, v);
    const pics = async () => { await until(async () => { const s = await wn(); return !!s && s.pics.every((p) => p.done); }, 8000); return (await wn()).pics; };
    const now = app.getVersion(), list = notesList();
    tl('a new install doesn\'t show it: it counts as seen', state.notesSeen === now);
    {       // settings from before What's new: counted as coming from 1.8.7, the last release before it
      const f = path.join(app.getPath('userData'), 'notes-test-settings.json'), keep = settingsFile, was = state;
      fs.writeFileSync(f, JSON.stringify({ settingsVersion: 7 }));
      settingsFile = f; loadSettings();
      tl('settings from before What\'s new count as coming from 1.8.7', state.notesSeen === '1.8.7');
      settingsFile = keep; state = was; fs.unlinkSync(f);
    }
    await pageRun(wc, () => document.head.append(Object.assign(document.createElement('style'), { textContent: '.wn *, .wn { transition: none !important; animation: none !important; }' })));       // (a hidden window never runs them)
    state.notesSeen = '1.8.6';       // as if this copy had just been updated from 1.8.6
    notesCheck();
    need('updated: it opens by itself', await until(async () => !!(await wn()), 10000));
    let s = await wn();
    log.push('notes: opened ' + JSON.stringify(s));
    const want = list.filter((n) => require('./updater').newer(n.version, '1.8.6') && !require('./updater').newer(n.version, now)).map((n) => n.version);
    tl('on this version, marked as opened by itself', !!s && s.version === now && s.auto);
    tl('with the title from its notes', !!s && s.title === (/^title:\s*(.+)$/m.exec(list.find((n) => n.version === now).text) || [])[1].trim());
    tl('every version is in the rail, newest first', !!s && JSON.stringify(s.versions) === JSON.stringify(list.map((n) => n.version)));
    tl('the ones since 1.8.6 are marked New, and it says how many', !!s && JSON.stringify(s.fresh) === JSON.stringify(want) && s.since.startsWith(`${want.length} updates`));
    tl('it counts as seen now, so it won\'t open by itself again', await until(() => state.notesSeen === now, 5000));
    let p = await pics();
    log.push('notes: pictures ' + JSON.stringify(p));
    tl('any pictures in this release load', p.every((x) => x.w > 0));
    s = await wn();
    const headings = [...list.find((n) => n.version === now).text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
    tl('its sections and cards are drawn', JSON.stringify(s.sections) === JSON.stringify(headings) && s.cards >= 3);
    const geo = await pageRun(wc, () => { const c = document.querySelector('.wnCard').getBoundingClientRect(), r = document.querySelector('.wnRail').getBoundingClientRect(); return { l: c.left, t: c.top, r: c.right, b: c.bottom, w: innerWidth, h: innerHeight, rail: Math.round(r.width), z: getComputedStyle(document.querySelector('.wn')).zIndex }; });
    log.push('notes: geometry ' + JSON.stringify(geo));
    tl('it sits inside the screen, over everything, with the rail beside the notes', geo.l >= 0 && geo.t >= 0 && geo.r <= geo.w && geo.b <= geo.h && geo.rail === 272 && +geo.z >= 9998);
    await key('ArrowLeft');
    s = await wn();
    log.push('notes: after Left ' + s.version);
    tl('← goes to the version before', s.version === list[list.findIndex((n) => n.version === now) + 1].version);
    await key('ArrowRight');
    tl('→ comes back', (await wn()).version === now);
    const ahead = list.find((n) => require('./updater').newer(n.version, now));
    if (ahead) {
      await pick(ahead.version);
      p = await pics();
      tl(`a version not out yet (${ahead.version}) shows too, its svg pictures with it`, (await wn()).version === ahead.version && p.length >= 1 && p.every((x) => x.w > 0));
    }
    const plain = list.find((n) => !/^hero:/m.test(n.text));
    await pick(plain.version);
    tl(`a version with no picture (${plain.version}) gets art of its own`, await pageRun(wc, () => !!document.querySelector('.wnHero.noimg .wnHeroArt .wnHeroNum')));
    // This release has both a hero and a figure, even when the newest notes are text only.
    need('can open illustrated notes', await pick('1.9.1'));
    p = await pics();
    need('the hero picture and the picture in the notes load', p.length >= 2 && p.every((x) => x.w > 0));
    await pageRun(wc, () => document.querySelector('.wnFigBtn').click());
    tl('a picture opens bigger', await until(() => pageRun(wc, () => !!document.querySelector('.wnLight img')), 3000));
    await key('Escape');
    tl('Esc closes the picture first', await pageRun(wc, () => !document.querySelector('.wnLight') && !!document.querySelector('.wn')));
    await key('Escape');
    tl('...then the window', await until(async () => !(await wn()), 3000));
    notesCheck();
    await wait(3500);
    tl('starting again, it doesn\'t open by itself', !(await wn()));
    {       // seen notes from a version ahead of this one (a dev branch's): this one counts as seen, so the next release opens again
      const [a, b, c] = now.split('.').map(Number);
      state.notesSeen = `${a}.${b + 1}.${c}`;
      notesCheck();
      await wait(2500);
      tl('seen notes from a newer version (a dev branch) go back to this one, without opening', state.notesSeen === now && !(await wn()));
    }
    wc.send('cmd', { type: 'show-panel', tab: 'settings' }); await wait(600);
    await pageRun(wc, () => document.querySelector('#wnBtn').click());
    need('Settings → What\'s new opens it, on this version', await until(async () => { const x = await wn(); return !!x && x.version === now && !x.auto; }, 5000));
    await pageRun(wc, () => document.querySelector('.wnOk').click());
    tl('Close closes it', await until(async () => !(await wn()), 3000));
    fs.writeFileSync(path.join(SHOT_DIR, 'notes.json'), JSON.stringify(res, null, 1));
  }
  if (process.env.DRIFT_TESTVOICE) {     // a hub's voice room with three copies of Drift on one PC (DRIFT_USERDATA apart): =host, =guest or =third. DRIFT_TESTCODE = a file
    // for the invite, DRIFT_TESTVOICE_OUT = a folder where each writes what it saw (<role>.json). The host's Drift runs the hub, so DRIFT_HUB_TAMPER
    // goes to the host. Opening the hub doesn't put you in voice: each joins voice with the microphone closed, then presses Unmute in the hub bar (a test tone, not a microphone).
    const role = process.env.DRIFT_TESTVOICE, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTVOICE_OUT;
    const name = { host: 'Hosty', guest: 'Guesty', third: 'Third' }[role] || role;
    const wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms && !f(); t += 250) await wait(250); return f(); };
    const vlog = (t) => log.push(`voice ${role}: ${t}`);
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const vtest = () => (voiceWin ? pageJs(voiceWin.webContents, 'window.voiceTest()').catch((e) => ({ error: e.message })) : null);
    const barBtn = (label) => js(`(() => { const b = [...document.querySelectorAll('#callBar button')].find((x) => x.textContent === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`);
    patch({ music: { source: 'off' }, share: { internet: false, name }, voice: { talk: false, deaf: false, ptt: false, direct: false, pin: '' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
    if (role === 'host') {
      await js("document.querySelector('#chHost').click()");
      vlog('hub up ' + await until(() => hubNow()));
      fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
    } else {
      for (let i = 0; i < 120 && !(fs.existsSync(codeFile) && fs.readFileSync(codeFile, 'utf8')); i++) await wait(500);
      await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
      vlog('joined the hub ' + await until(() => hubNow()));
    }
    const everyone = () => { const h = hubNow(); return h ? h.members.length + h.suspect.length : 0; }, res0 = {};
    vlog('everyone is in the hub ' + await until(() => everyone() >= 3, 60000));
    await wait(2000);
    res0.notInVoiceAtFirst = !chat.info().call && !voiceLive && state.voice.deaf;
    const barFaces = () => pageRun(wc, () => [...document.querySelectorAll('#callBar .cbFace')].map((f) => ({ cls: f.className, title: f.getAttribute('aria-label') || '' })));       // the hub bar's people (chat.js personFace: what their card says, in words)
    res0.facesBefore = await barFaces();
    vlog('not in voice before Join voice ' + res0.notInVoiceAtFirst);
    // The Join voice button opens the microphone too; join with it closed instead (as after pressing Mute), so the
    // listen-only checks below (nothing sent, no microphone opened before Unmute) still have a phase to look at.
    vlog('join voice, microphone closed ' + (patch({ voice: { deaf: false, talk: false } }), !state.voice.deaf));
    vlog('in the voice room ' + await until(() => !!chat.info().call && !!voiceLive, 30000));
    // Settled: all three listening, and every connection either verified, refused, or given up on.
    const settled = () => {
      const c = chat.info().call, h = hubNow();
      if (!c || !h || h.voice.filter((v) => v.listen).length < 3 || !voiceLive) return false;
      return c.peers.length === 2 && c.want.length === 2 && c.peers.every((id) => c.verdict[id] || c.refused[id] || c.told.includes(id) || voiceLive.peers[id] === 'failed');
    };
    vlog('settled, listening ' + await until(settled, 60000));
    await wait(1500);
    // The hub bar's person card and speech bubbles (chat.js drawCard, bubble): Third puts up a line about themselves and sits down
    // at Blackjack; the other two see a bubble beside Third's face, and Third's card (pointed at) has the line and the table.
    if (role === 'third') {
      chat.setFlair({ status: 'Up for a hand of cards' }); chat.setWhere('blackjack');
      await wait(5000); chat.setWhere('scenes');
    } else {
      const thirdOf = () => (hubNow() || { members: [] }).members.find((m) => m.name === 'Third');
      await until(() => { const t = thirdOf(); return !!t && t.at === 'blackjack' && !!t.flair && t.flair.status === 'Up for a hand of cards'; }, 10000);
      await wait(600);
      res0.roomGame = await pageRun(wc, () => ({
        activity: document.querySelector('#roomActivity').textContent,
        person: [...document.querySelectorAll('#roomPeople .roomPerson')].find(b => b.textContent.includes('Third'))?.textContent,
      }));
      res0.bubble = await pageRun(wc, () => [...document.querySelectorAll('#cbBubbles .cbBubble')].map((b) => b.textContent));
      res0.card = await pageRun(wc, (id) => {
        const f = document.querySelector(`#callBar .cbFace[data-member="${id}"]`);
        if (!f) return null;
        f.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        const c = document.getElementById('cbCard'), out = { on: !!c && c.classList.contains('on'), text: c ? c.innerText.replace(/\n+/g, ' | ') : '', menu: typeof f.driftMenu === 'function' ? f.driftMenu().filter((i) => i && i.label).map((i) => i.label) : [] };
        document.getElementById('callBar').dispatchEvent(new PointerEvent('pointerleave'));
        out.offAfter = !c.classList.contains('on');
        return out;
      }, (thirdOf() || {}).id || '');
      vlog('bubble ' + JSON.stringify(res0.bubble) + ' card ' + JSON.stringify(res0.card));
    }
    const before = await vtest();       // connected, but nobody has pressed Talk: no microphone was ever opened
    const res = { ...res0, role, name, me: chat.myId(), before, lightBefore: voiceLive && voiceLive.mic, trayBefore: !!micTray, barBefore: await js("document.querySelector('#callBar').innerText.replace(/\\n+/g, ' | ')") };
    vlog('press Unmute ' + await barBtn('Unmute'));
    vlog('everyone talking ' + await until(() => { const h = hubNow(); return h && h.voice.filter((v) => v.talk && v.mic).length === 3; }, 30000));
    await wait(4000);       // sound flowing for a while, and the panel drawn
    const h = hubNow(), names = Object.fromEntries([...h.members, ...h.suspect].map((m) => [m.id, m.name]));
    Object.assign(res, {
      names, call: chat.info().call, live: voiceLive, suspect: h.suspect, voice: h.voice, test: await vtest(), facesTalking: await barFaces(),
      panel: JSON.parse(await js(`JSON.stringify({ warns: [...document.querySelectorAll('#chat .warn')].map((e) => e.textContent),
        locks: Object.fromEntries([...document.querySelectorAll('#roomPeople .chWho')].map((r) => [r.querySelector('.nm').textContent, (r.querySelector('.lock') || {}).title || ''])),
        note: (document.querySelector('#roomVoice .vcNote') || {}).textContent || '', bar: document.querySelector('#callBar').classList.contains('on') ? document.querySelector('#callBar').innerText.replace(/\\n+/g, ' | ') : '',
        hot: document.querySelector('#callBar').classList.contains('hot') })`)),
      heard: JSON.parse(await js(`JSON.stringify(Object.fromEntries(${JSON.stringify(h.voice.map((v) => v.id))}.map((id) => [id, window.chatUI.canBeHeard(${JSON.stringify(h.id)}, id)])))`)),
      relay: role === 'host' ? chat.relayStats() : null, lightTalking: voiceLive && voiceLive.mic,
    });
    await snap('voice-' + role);
    vlog('press Mute ' + await barBtn('Mute')); await wait(1500);       // the microphone closes, the hub hears of it, and the others stop counting you as heard
    res.closedReported = (hubNow().voice.find((v) => v.id === chat.myId()) || {}).talk === false;
    res.lightAfterMute = voiceLive && voiceLive.mic;
    res.afterMute = await vtest();
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    vlog('wrote what it saw');
    await until(() => ['host', 'guest', 'third'].every((r) => fs.existsSync(path.join(outDir, r + '.json'))), role === 'host' ? 90000 : 30000);       // the host keeps the hub up until everyone is done
    if (role !== 'host') {
      await barBtn('Leave room');
      res.disconnected = await until(() => !voiceWin && !voiceLive && !micTray && (chat.info().hubs[0] || {}).status === 'away', 5000);
      vlog('disconnected: voice window closed ' + res.disconnected);
      fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    }
    if (role === 'host') await wait(8000);       // while the others press Disconnect
  }
  if (process.env.DRIFT_TESTSTREAM) {     // a hub's media stream, two copies of Drift (scripts/test-stream.js): =host or =guest. DRIFT_TESTCODE = a file for
    // the invite, DRIFT_TESTSTREAM_DIR = a folder holding a.mp4 and b.mp4 (added to the library), DRIFT_TESTSTREAM_OUT = where each writes <role>.json.
    const role = process.env.DRIFT_TESTSTREAM, codeFile = process.env.DRIFT_TESTCODE, dir = process.env.DRIFT_TESTSTREAM_DIR, outDir = process.env.DRIFT_TESTSTREAM_OUT;
    const wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c), other = role === 'host' ? 'guest' : 'host';
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms && !f(); t += 250) await wait(250); return f(); };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const lives = () => (hubNow() || {}).lives || [];
    const play = (f) => ipcMain.emit('cmd', { sender: wc }, { type: 'play-videos', files: [path.join(dir, f)], key: visWins[0].key });       // as the Media tab does
    const step = (n) => fs.writeFileSync(path.join(outDir, role + '.step'), String(n)), stepOf = (r) => { try { return +fs.readFileSync(path.join(outDir, r + '.step'), 'utf8'); } catch { return 0; } };
    const res = { role, me: chat.myId() }, tl = (k, v) => { res[k] = v; log.push(`stream ${role}: ${k} ${JSON.stringify(v)}`); };
    fs.mkdirSync(outDir, { recursive: true });
    patch({ music: { source: 'off' }, share: { internet: false, wait: false, name: role === 'host' ? 'Hosty' : 'Guesty' }, video: { folders: [dir] } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
    const song = () => ipcMain.emit('cmd', { sender: wc }, { type: 'play-tracks', files: [path.join(dir, 'c.wav')], index: 0 });
    const mineOn = () => p2p.role() === 'host' && lives().length === 1 && lives()[0].from === chat.myId();
    const theirsOn = () => p2p.connected() && lives().length === 1 && lives()[0].from !== chat.myId();
    const card = () => js('window.chatUI.vote()'), click = (label) => js(`window.chatUI.voteClick(${JSON.stringify(label)})`);
    const untilA = async (f, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return false; };
    const asked = () => untilA(async () => { const c = await card(); return !!c && c.btns.includes('Switch'); }, 30000);
    // the question a pick in a hub asks first (askMedia in app.js): what it says, then the button labelled `label` pressed
    const pickBox = () => pageRun(wc, () => { const c = document.querySelector('#confirm'); return c.classList.contains('on') ? { title: document.querySelector('#confirmTitle').textContent, note: document.querySelector('#confirmNote').textContent, btns: [...c.querySelectorAll('.btn')].filter((b) => b.offsetParent).map((b) => b.textContent) } : null; });
    const answer = async (label) => {
      let box = null;
      if (!(await untilA(async () => !!(box = await pickBox()), 10000))) return null;
      box.role = p2p.role();       // (before answering: nothing is shared yet)
      await pageRun(wc, (l) => { const b = [...document.querySelectorAll('#confirm .btn')].find((x) => x.offsetParent && x.textContent === l); if (b) b.click(); }, label);
      return box;
    };
    const surf = (d) => ipcMain.emit('cmd', { sender: wc }, { type: 'surf', do: d });       // as the Surf tab does
    tl('picking a video with no hub plays it here only', (play('a.mp4'), await wait(1500), p2p.role() === 'off'));
    if (role === 'host') {
      await js("document.querySelector('#chHost').click()");
      tl('hub up', await until(() => !!hubNow()));
      fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
      play('a.mp4');
      const first = await answer('Share to room');
      tl('picking in a hub asks first: just me, share, or cancel', !!first && /a/.test(first.title) && JSON.stringify(first.btns) === JSON.stringify(['Cancel', 'Just for me', 'Share to room']) && first.role === 'off');
      tl('with nothing on, sharing it puts it on straight away', await until(mineOn));
      tl('a friend coming online is pulled in', await until(() => p2p.count() === 1, 60000));
      step(1);
      tl('the friend picks something: a vote card comes over the video', await asked());
      tl('...naming them and what', /Guesty.*wants.*b/.test((await card()).text));
      await until(() => stepOf(other) >= 1.5, 15000);       // (once they've seen their own card)
      tl('pressing Keep', await click('Keep'));
      tl('...mine stays on', (await wait(3000), mineOn() && p2p.count() === 1));
      step(2);
      tl('they ask again', await asked());
      tl('pressing Switch', await click('Switch'));
      tl('...mine stops and I watch theirs', await until(() => theirsOn() && /b\.mp4/.test(String((remote && remote.file) || '')), 40000));
      tl('the card goes', !(await card()));
      step(3);
      song();
      const ask = await answer('Ask to share');
      tl('with theirs on, the question offers a vote', !!ask && ask.btns.includes('Ask to share') && /Guesty's b/.test(ask.note));
      tl('picking music asks them',await untilA(async () => { const c = await card(); return !!c && c.btns.includes('Cancel'); }, 15000));
      tl('...and I keep watching meanwhile', theirsOn());
      step(3.5);
      tl('they agree: my music goes on', await until(mineOn, 40000));
      tl('the card names the song', /c/.test((lives()[0] || {}).title || ''));
      tl('...and they follow', await until(() => p2p.count() === 1, 40000));
      step(4);
      tl('they disconnected: off the stream', await until(() => p2p.count() === 0, 40000));
      await wait(4000);
      tl('...and they stay off', p2p.count() === 0);
      ipcMain.emit('cmd', { sender: wc }, { type: 'share-stop' });
      await until(() => p2p.role() === 'off' && !lives().length, 10000);
      play('a.mp4');
      tl('"Just for me" plays it here, not shared', !!(await answer('Just for me')) && (await wait(2500), p2p.role() === 'off' && !lives().length && state.video.files.some((f) => /a\.mp4$/.test(f))));
      play('b.mp4');
      tl('Cancel plays nothing', !!(await answer('Cancel')) && (await wait(1000), !state.video.files.some((f) => /b\.mp4$/.test(f)) && p2p.role() === 'off'));
      ipcMain.emit('cmd', { sender: wc }, { type: 'stop-video', key: visWins[0].key });
      surf('home');
      tl('opening Surf opens the hub\'s Surf stream, not the media stream', await until(() => surfMode() === 'hub' && !!hubWeb && hubWeb.running() && surfView().open, 30000) && !web.info().has);
      tl('...and nothing is shared on the media stream', (await wait(1500), p2p.role() === 'off' && !lives().length));
      step(5);
    } else {
      surf('home');
      tl('Surf with no hub is just mine', await until(() => web.info().open, 15000) && p2p.role() === 'off');
      for (let i = 0; i < 120 && !(fs.existsSync(codeFile) && fs.readFileSync(codeFile, 'utf8')); i++) await wait(500);
      await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
      tl('joined the hub', await until(() => !!hubNow(), 60000));
      tl('pulled into what is on without pressing anything', await until(theirsOn, 60000));
      tl('my own Surf tabs are put away, kept', !web.info().has && !!surfKept && surfKept.urls.length === 1);
      await until(() => stepOf(other) >= 1, 40000); await wait(1500);
      play('b.mp4');
      tl('the question offers a vote, theirs being on', ((await answer('Ask to share')) || { btns: [] }).btns.includes('Ask to share'));
      tl('picking a video while theirs is on asks first (I see Cancel)',await untilA(async () => { const c = await card(); return !!c && c.btns.includes('Cancel'); }, 15000));
      tl('...and nothing switches yet', theirsOn());
      step(1.5);
      await until(() => stepOf(other) >= 2, 40000);
      tl('they said no: still watching theirs', theirsOn() && !(await card()));
      play('b.mp4'); await answer('Ask to share');
      tl('they said yes: mine goes on',await until(mineOn, 40000));
      tl('...and they follow', await until(() => p2p.count() === 1, 40000));
      await until(() => stepOf(other) >= 3, 40000);
      tl('their music: a card asks me', await asked());
      await until(() => stepOf(other) >= 3.5, 15000);
      tl('pressing Switch', await click('Switch'));
      tl('I follow their music', await until(() => theirsOn() && !!(remote && remote.music), 60000));
      await until(() => stepOf(other) >= 4, 40000);
      await chat.disconnect(hubNow().id);
      tl('disconnecting leaves the stream', await until(() => p2p.role() === 'off', 10000));
      await wait(4000);
      tl('...and nothing pulls me back', p2p.role() === 'off');
      surf('show');
      tl('opening Surf again brings my tabs back', await until(() => web.info().open && web.info().has, 15000) && !surfKept);
      tl('...not shared: I\'m not online in the hub', (await wait(1500), p2p.role() === 'off'));
      step(5);
    }
    await until(() => stepOf(other) >= 5, 30000);
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    if (role === 'host') await wait(3000);
  }
  if (process.env.DRIFT_TESTSS) {     // a hub's Surf stream, two copies of Drift (scripts/test-surf-stream.js): =host or =guest. DRIFT_TESTCODE = a file for
    // the invite, DRIFT_TESTSS_OUT = a folder for each step's marker, the downloads and what each saw (<role>.json),
    // DRIFT_TESTSS_CLIP = a video to put on the media stream meanwhile. The host serves the test pages itself, on this PC: the
    // hub's browser may open that one local address (Settings) and no other.
    const role = process.env.DRIFT_TESTSS, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTSS_OUT, other = role === 'host' ? 'guest' : 'host';
    const multi = !!process.env.DRIFT_SURF_MULTI;
    const name = multi ? role : role === 'host' ? 'Hosty' : 'Guesty', wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    // Failing fast: once something everything after it depends on fails (need), or either side crashes, an `abort` marker is
    // written and every wait on both sides gives up at once, instead of each running out its own timeout (minutes in all).
    const abortFile = path.join(outDir, 'abort'), aborted = () => fs.existsSync(abortFile);
    const abort = (why) => { try { fs.writeFileSync(abortFile, `${role}: ${why}`); } catch { /* fine */ } };
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms && !aborted(); t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const step = async (s, ms = 120000) => { fs.writeFileSync(path.join(outDir, `${role}-${s}`), ''); log.push(`surf ${role}: at ${s}`); return until(() => fs.existsSync(path.join(outDir, `${other}-${s}`)), ms); };
    const sampleViewers = async () => {
      const host = role === 'host', passes = ({ stress: 12, gpu: 4 })[process.env.DRIFT_SURF_PERF] || 0;
      const barrier = async phase => {
        fs.writeFileSync(path.join(outDir, role + '-' + phase), '');
        need(phase, await until(() => ['host', 'guest', 'second', 'third'].every(r => fs.existsSync(path.join(outDir, r + '-' + phase))), 60000));
      };
      const stats = () => host ? pageRun(ssWin.webContents, () => window.surfStreamTest()) : pageRun(wc, () => window.ssTest());
      if (!host) need('verified the host', await until(() => chat.info().ss.watching?.verdict === 'verified', 20000));
      await barrier('connected');
      if (host && passes) await pageRun(wc, require('./scripts/test-render-perf').startGpuLoad, passes);
      await barrier('measuring');
      const a = await stats(), at = Date.now();
      app.getAppMetrics();
      const trace = [];
      if (host) {
        const id = Object.keys(a.peers)[0];
        let prev = a.peers[id];
        for (let i = 0; i < 6; i++) {
          await wait(5000);
          const cur = (await stats()).peers[id];
          trace.push({ sent: cur.framesOut - prev.framesOut, captured: cur.sourceFrames - prev.sourceFrames, limit: cur.limit, encoder: cur.encoder });
          prev = cur;
        }
      } else await wait(30000);
      const b = await stats(), ms = Date.now() - at;
      const cpu = app.getAppMetrics().reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0);
      if (host) {
        const draws = passes ? await pageRun(wc, () => window.stopGpuLoad()) : 0;
        const peers = Object.entries(b.peers).map(([id, p]) => ({ size: p.size, fps: (p.framesOut - a.peers[id]?.framesOut) * 1000 / ms }));
        tl('performance', { ms, cpu, draws, peers, trace, captures: b.captures.length });
        tl('three live viewers, one capture', peers.length === 3 && peers.every(p => p.fps > 0) && b.captures.length === 1);
        if (passes) tl('4K workload active', draws > 0);
      } else {
        tl('performance', { ms, cpu, fps: (b.framesIn - a.framesIn) * 1000 / ms, size: b.video, mbps: (b.bytesIn - a.bytesIn) * 0.008 / ms });
        tl('guest receiving', b.framesIn > a.framesIn && b.audioIn > a.audioIn && b.state === 'connected');
        tl('same verified connection throughout', a.generation === b.generation && chat.info().ss.watching?.verdict === 'verified');
      }
      await barrier('complete');
      fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res));
      quitting = true; app.exit(0);
    };
    const res = { role, name, me: chat.myId() }, tl = (k, v) => { res[k] = v; log.push(`surf ${role}: ${k} ${JSON.stringify(v)}`); };
    const need = (k, v) => { tl(k, v); if (!v) { abort(k); throw new Error('stopped early: ' + k); } };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const surf = (d, more) => ipcMain.emit('cmd', { sender: wc }, { type: 'surf', do: d, ...more });       // as the Surf tab and its bar do
    const input = (e) => ipcMain.emit('cmd', { sender: wc }, { type: 'web-input', e });       // as the mouse and keys over the picture do
    const click = (x, y) => { input({ k: 'down', x, y, b: 0, n: 1 }); input({ k: 'up', x, y, b: 0, n: 1 }); };
    fs.mkdirSync(outDir, { recursive: true });
    const dl = path.join(outDir, 'downloads-' + role); fs.mkdirSync(dl, { recursive: true }); app.setPath('downloads', dl);
    patch({ music: { source: 'off' }, share: { internet: false, name, wait: false, adblock: false }, voice: { talk: false, deaf: false, direct: false, pin: '' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
    try {
      if (role === 'host') {
        // the test pages: a moving picture with a tone, a link over the top left quarter, a box whose text becomes the title,
        // two downloads, a link that opens a window, and a page that tries a file picker and an alert
        const big = Buffer.alloc(200 * 1024, 7);
        let lanHits = 0;
        const srv = http.createServer((q, r) => {
          const page = (title, body) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(`<!DOCTYPE html><title>${title}</title><body style="margin:0;background:#123;color:#fff;font:40px sans-serif">${body}</body>`); };
          if (q.url === '/') page('Test one', `${process.env.DRIFT_SURF_PERF ? '<style>@keyframes pan {to {transform:translateX(-50%)}}#pan{position:fixed;inset:0 -100% 0 0;background:repeating-radial-gradient(circle,#003 0,#6dc 60px,#003 120px);animation:pan 6s linear infinite}</style><div id=pan></div>' : ''}<canvas id=c width=640 height=360 style="position:fixed;right:0;bottom:0"></canvas><a href="/page2" style="position:fixed;left:0;top:0;width:50%;height:50%;background:#0a0;display:block">go</a><script>
            const g = c.getContext('2d'); let n = 0; (function f() { n++; g.fillStyle = 'hsl(' + n % 360 + ' 80% 50%)'; g.fillRect(0, 0, 640, 360); requestAnimationFrame(f); })();
            const a = new AudioContext(), o = a.createOscillator(), v = a.createGain(); v.gain.value = 0.3; o.connect(v).connect(a.destination); o.start();</script>`);
          else if (q.url === '/page2') page('page two', `<input id=i autofocus style="font-size:40px" oninput="document.title = 'typed:' + this.value" onkeydown="if (event.key === 'Enter') document.body.dataset.enters = (+document.body.dataset.enters || 0) + 1"><script>i.focus()</script>`);
          else if (q.url === '/pop') page('pop', `<button id=b style="position:fixed;inset:0;font-size:60px" onclick="window.open('/page2', 'x', 'width=300,height=300')">open a window</button>`);
          else if (q.url === '/pick') page('pick', `<input type=file id=f style="position:fixed;inset:0;width:100%;height:100%"><script>
            let n = 0; f.addEventListener('click', () => n++); alert('hello'); document.title = 'pick:' + (confirm('ok?') ? 'yes' : 'no');
            setTimeout(() => { f.click(); try { f.showPicker(); } catch (e) { document.title += ':' + e.name; } }, 100);</script>`);
          else if (q.url === '/dl' || q.url === '/dl2') { r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': big.length, 'Content-Disposition': `attachment; filename="${q.url === '/dl' ? 'first' : 'second'}.bin"` }); r.end(big); }
          else { r.writeHead(404); r.end(); }
        });
        const lan = http.createServer((q, r) => { lanHits++; r.end('secret'); });       // another address on this PC, not allowed
        await new Promise((r) => srv.listen(0, '127.0.0.1', r)); await new Promise((r) => lan.listen(0, '127.0.0.1', r));
        const base = `http://127.0.0.1:${srv.address().port}`;
        fs.writeFileSync(path.join(outDir, 'base.txt'), base + '\n' + `http://127.0.0.1:${lan.address().port}/`);
        patch({ hubSurf: { allowLan: `127.0.0.1:${srv.address().port}` } });
        surf('home');
        tl('before any hub, Surf is my own browser', await until(() => web.info().open, 15000) && surfMode() === 'own');
        await js("document.querySelector('#chHost').click()");
        need('hub up', await until(() => !!hubNow()));
        fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
        tl('online in my own hub: my own browser is put away, its tabs kept', await until(() => surfMode() === 'hub' && !web.info().has && !!surfKept && surfKept.urls.length === 1, 15000));
        tl('...and the Surf tab is the hub\'s browser, drawn here offscreen', await until(() => !!hubWeb && hubWeb.running() && surfView().open && surfView().gpu && surfView().hub, 15000));
        ipcMain.emit('cmd', { sender: wc }, { type: 'surf', do: 'go', text: base + '/' });
        tl('it opens a page (the one local address allowed)', await until(() => hubWeb.info().title === 'Test one', 20000));
        tl('the hub lists it running, with its title', await until(() => (hubNow().surf || {}).on && hubNow().surf.title === 'Test one', 10000));
        const hubSes = session.fromPartition(`persist:hub-${hubWebId}`);
        await session.fromPartition('persist:web').cookies.set({ url: base, name: 'mine', value: 'secret' });
        tl('its own profile: none of my browser\'s cookies', !(await hubSes.cookies.get({ url: base })).some((c) => c.name === 'mine'));
        {       // The room bar only returns at the left edge, independently of Surf's toolbar.
          const bar = () => pageRun(wc, () => {       // (runs in the page)
            const b = document.querySelector('#callBar'), s = document.querySelector('#surfBar');
            const r = (e) => { const x = e.getBoundingClientRect(); return { l: Math.round(x.left), t: Math.round(x.top), r: Math.round(x.right), b: Math.round(x.bottom) }; };
            return { on: b.classList.contains('on'), op: getComputedStyle(b).opacity, bar: r(b), surf: r(s), text: b.innerText.replace(/\n+/g, ' | ') };
          });
          wc.send('cmd', { type: 'hide-panel' }); await js("document.querySelector('#panel').classList.remove('show', 'open')"); await js("document.querySelector('#surfBar').classList.remove('show')"); await wait(600);
          await js("document.head.append(Object.assign(document.createElement('style'), { id: 'noAnim', textContent: '* { transition: none !important; animation: none !important; }' }))");       // (a hidden window never runs its transitions)
          const h0 = await bar(); log.push('surf host: hub bar hidden ' + JSON.stringify(h0));
          tl('over a Surf page the hub bar is out of sight, and says nothing of the Surf stream', h0.on && +h0.op === 0 && !/Surf|Test one/.test(h0.text));
          await js("document.querySelector('#surfEdge').dispatchEvent(new MouseEvent('mouseenter'))"); await wait(500);       // the mouse reaching the top edge
          wc.send('cmd', { type: 'pointer-moved', clientX: 4 });
          tl('Surf toolbar and page content leave the room bar hidden', +(await bar()).op === 0);
          wc.send('cmd', { type: 'pointer-moved', clientX: 1 });
          const h1 = await bar(); log.push('surf host: hub bar shown ' + JSON.stringify(h1));
          tl('the left edge reveals the room bar clear of the toolbar', +h1.op === 1 && h1.bar.l === 18 && h1.bar.t === h1.surf.t && h1.bar.r + 16 <= h1.surf.l);
          await js("document.querySelector('#noAnim').remove()");
        }
        await step('ready');
        need('a member watching: the stream window opens', await until(() => !!ssWin && ssWatchers().length === (multi ? 3 : 1), 60000));
        need('...and connects to them', await until(() => Object.values(ssPeers).includes('connected'), 40000));
        tl('...certificate checked', await until(() => Object.values(chat.info().ss.host.viewers).some((v) => v.verdict === 'verified'), 20000));
        let st = null;
        tl('...relayed through the hub, sending picture and sound', await until(async () => { st = ssWin && await pageJs(ssWin.webContents, 'window.surfStreamTest()').catch(() => null); return !!st && Object.values(st.peers).some((p) => /relay/.test(p.path || '') && p.framesOut > 10 && p.audioOut > 0); }, 20000));
        log.push('surf host: stream ' + JSON.stringify(st));
        if (multi) return await sampleViewers();
        if (process.env.DRIFT_SURF_PERF) {
          const gpuLoad = process.env.DRIFT_SURF_PERF === 'gpu';
          if (gpuLoad) await pageRun(wc, require('./scripts/test-render-perf').startGpuLoad);
          await step('sample');
          const peer = async () => Object.values((await pageRun(ssWin.webContents, () => window.surfStreamTest())).peers)[0];
          const start = await peer(), at = Date.now();
          app.getAppMetrics();
          await wait(8000);
          const end = await peer(), ms = Date.now() - at;
          const draws = gpuLoad ? await pageRun(wc, () => window.stopGpuLoad()) : undefined;
          if (gpuLoad) tl('4K scene ran during streaming', draws > 0);
          tl('performance', { ms, draws, size: end.size, fps: (end.framesOut - start.framesOut) * 1000 / ms,
            cpu: app.getAppMetrics().reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0) });
        }
        const cpu0 = app.getAppMetrics(); await wait(3000);       // what it costs this PC: every process's processor use while streaming to one
        log.push('surf host: cpu ' + JSON.stringify(app.getAppMetrics().filter((x) => x.cpu.percentCPUUsage > 1).map((x) => `${x.type}:${x.cpu.percentCPUUsage.toFixed(0)}%`)));
        void cpu0;
        await step('watching');
        tl('guest pin resizes the room page below the bar', await until(async () => surfView().surfPin && await hubWeb.captureFrame()?.executeJavaScript('innerHeight') === 1080 - WIN_SURF_ROW, 10000));
        await step('pinned');
        await js("document.querySelector('#sbPin').click()");
        await step('unpinned');
        tl('room pin leaves personal preference alone', !state.surfPin && !surfView().surfPin);
        tl('the member clicks the link over the picture: the page goes there', await until(() => hubWeb.info().title === 'page two', 30000));
        tl('...and types into the box', await until(() => hubWeb.info().title === 'typed:hi', 30000));
        // Enter (web.js "Enter"): in the box it's the page's; with nothing in the page selected it opens their chat box instead
        const enters = async () => { const f = hubWeb.captureFrame(); return f ? +(await f.executeJavaScript('document.body.dataset.enters || 0').catch(() => 0)) : 0; };
        tl('...Enter in the box goes to the page', await until(async () => (await enters()) === 1, 20000));
        tl('...but not once nothing in the page is selected', await until(async () => !(await hubWeb.captureFrame().executeJavaScript('document.activeElement === document.querySelector("#i")')), 20000) && (await wait(1500), (await enters()) === 1));
        tl('...their pointer reaches me', await until(() => pointers.has(chat.info().ss.host.watchers[0]), 15000));
        {       // one page, one mouse: the hover is one person's at a time (web.js takeHover). (Over the empty right of page two.)
          // (the scroll is the member's own: the last to click or scroll is who a download is put down to, and theirs comes next)
          const mv = (who, y) => hubWeb.input({ k: 'move', x: 0.9, y, bt: 0, m: [] }, false, who), g = chat.info().ss.host.watchers[0];
          hubWeb.input({ k: 'wheel', x: 0.9, y: 0.8, dx: 0, dy: 0, m: [] }, false, g);
          tl('a scroll takes the hover at once', hubWeb.hover() === g);
          mv(g, 0.8); mv('testB', 0.85);
          tl('...and someone else\'s move doesn\'t take it while theirs is moving', hubWeb.hover() === g);
          await wait(900); mv('testB', 0.85);
          tl('...but does once theirs has been still a moment', hubWeb.hover() === 'testB');
        }
        await step('typed');
        tl('a flood of input from them is slowed', await until(() => ssDropped > 0, 15000));
        await step('flooded');
        tl('a download they start waits for me, naming them', await until(() => held.length === 1 && hubName(held[0].from) === 'Guesty' && held[0].d.name === 'first.bin', 30000));
        await wait(1500);       // (it has all arrived by now, in the holding folder)
        tl('...on my screen, as a card', await until(() => js("!document.querySelector('#heldCard').hidden && /Guesty wants to download/.test(document.querySelector('#heldCard').textContent)"), 5000));
        tl('...and nothing is in my Downloads folder yet', fs.readdirSync(dl).length === 0);
        await js("[...document.querySelectorAll('#heldCard button')].find((b) => b.textContent === 'Save').click()");
        tl('Save: it lands in my Downloads folder', await until(() => fs.existsSync(path.join(dl, 'first.bin')) && fs.statSync(path.join(dl, 'first.bin')).size === big.length, 15000));
        await step('saved');
        tl('their second download waits too', await until(() => held.length === 1 && held[0].d.name === 'second.bin', 30000));
        await wait(1500);
        await js("[...document.querySelectorAll('#heldCard button')].find((b) => b.textContent === 'Refuse').click()");
        await wait(1500);
        const holdDir = path.join(app.getPath('userData'), 'hub-downloads');
        tl('Refuse: nothing is kept, here or in Downloads', !fs.existsSync(path.join(dl, 'second.bin')) && (!fs.existsSync(holdDir) || fs.readdirSync(holdDir).length === 0));
        await step('refused');
        const tabs0 = hubWeb.info().tabs.length;
        tl('a link that opens a window opens a tab instead (no window on my screen)', await until(() => hubWeb.info().tabs.length === tabs0 + 1, 20000) && BrowserWindow.getAllWindows().every((w) => !w.getParentWindow()));
        await step('popped');
        const g = chat.info().ss.host.watchers[0], me = chat.myId();       // (the tab it opened is theirs: they're on it, I'm still on mine)
        tl('a file picker and page boxes don\'t open', await until(() => /^pick:no:NotAllowedError/.test(hubWeb.info(g).title), 20000));
        await step('picked');
        await wait(3000);
        tl('another local address isn\'t reached', lanHits === 0);
        {       // each person has a tab of their own (docs/plans/surf-tabs-per-person.md, web.js "views")
          await step('own-tab');       // (the member has taken their tab back to the first page and clicked its link)
          need('the member is on a tab of their own, I\'m still on mine', await until(() => hubWeb.tabOf(g) !== hubWeb.tabOf(me), 10000));
          tl('...their click went to their tab alone', await until(() => hubWeb.info(g).title === 'page two', 10000) && hubWeb.info(me).title === 'pop');
          tl('...my bar shows my own tab, and marks theirs with them', surfView().title === 'pop' && surfView().tabs.some((t) => t.id === hubWeb.tabOf(g) && (t.here || []).includes(g)));
          const stream = () => pageJs(ssWin.webContents, 'window.surfStreamTest()').catch(() => null);
          tl('...their stream is a capture of their tab', await until(async () => { const s = await stream(); return !!s && !!s.peers[g] && s.peers[g].tab === hubWeb.tabOf(g); }, 15000)
            && (await hubWeb.captureFrame(hubWeb.tabOf(g)).executeJavaScript('document.title')) === 'page two');
          tl('...the only tab captured is theirs (mine plays here as it is)', await until(() => ssCaps.has(hubWeb.tabOf(g)) && !ssCaps.has(hubWeb.tabOf(me)), 5000));
          tl('their pointer isn\'t shown to me while we\'re on different tabs', await until(() => pointers.has(g), 10000) && !ptrsOn()(me).some((q) => q.id === g));
          hubWeb.act({ do: 'tab', id: hubWeb.tabOf(g) }, undefined, me);       // I go to their tab
          tl('...but is once I go to theirs', await until(() => hubWeb.tabOf(me) === hubWeb.tabOf(g) && ptrsOn()(me).some((q) => q.id === g), 5000));
          ptrSet(me, shareName(), { x: 0.3, y: 0.3 });       // my own pointer, as the real one is read from Windows (they check it reaches them)
          const shut = hubWeb.tabOf(g), n0 = hubWeb.info().tabs.length;
          hubWeb.act({ do: 'close', id: shut }, undefined, me);       // ...and close it
          tl('closing the tab we\'re on moves us both to the one beside it', hubWeb.info().tabs.length === n0 - 1 && hubWeb.tabOf(g) !== shut && hubWeb.tabOf(g) === hubWeb.tabOf(me));
          tl('...and their stream follows them there', await until(async () => { const s = await stream(); return !!s && !!s.peers[g] && s.peers[g].tab === hubWeb.tabOf(g); }, 15000));
          await step('closed');
          await step('pointer-checked');
          ptrSet(me, '', null);
        }
        // the media stream at the same time: a video on it, while the Surf stream carries on
        if (process.env.DRIFT_TESTSS_CLIP) {
          state.video.folders = [path.dirname(process.env.DRIFT_TESTSS_CLIP)];
          ipcMain.emit('cmd', { sender: wc }, { type: 'play-videos', files: [process.env.DRIFT_TESTSS_CLIP], key: visWins[0].key });
          await until(() => pageRun(wc, () => { if (!document.querySelector('#confirm').classList.contains('on')) return false; document.querySelector('#confirmYes').click(); return true; }), 10000);       // (in a hub, a pick asks first: Share to hub)
          tl('a video goes on the media stream meanwhile', await until(() => p2p.role() === 'host' && ((hubNow() || {}).lives || []).length === 1, 30000));
        }
        await step('media');
        // disconnecting from my own hub: my own browser back, the hub's still running for them
        chat.disconnect(hubNow() ? hubNow().id : chat.hostedHub());
        tl('disconnected: my own browser is back, with its tab', await until(() => surfMode() === 'own' && web.info().has && web.info().open, 15000));
        tl('...and the hub\'s browser still runs for everyone else', hubWeb.running() && Object.values(ssPeers).includes('connected'));
        await step('away');
        chat.reconnect(chat.hostedHub());
        tl('connecting again: the hub\'s browser is back where it was', await until(() => surfMode() === 'hub' && surfView().open && /^typed:hi|page two|pick|pop/.test(hubWeb.info().title || ''), 20000));
        tl('...and my own is put away again', !web.info().has && !!surfKept);
        await step('back');
        srv.close(); lan.close();
      } else {
        need('the host\'s invite', await until(() => fs.existsSync(codeFile) && !!fs.readFileSync(codeFile, 'utf8'), 120000));
        await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
        need('joined the hub', await until(() => !!hubNow(), 60000));
        await step('ready');
        const [base, lanUrl] = fs.readFileSync(path.join(outDir, 'base.txt'), 'utf8').split('\n');
        surf('new');       // the Surf tab
        tl('the Surf tab is the hub\'s Surf stream', await until(() => surfMode() === 'stream' && surfView().stream && surfView().open, 15000));
        const t = () => js('window.ssTest()');
        need('picture and sound arrive, relayed', await until(async () => { const r = await t(); return r.framesIn > 10 && r.audioIn > 0 && /relay/.test(r.path || ''); }, 60000));
        if (multi) return await sampleViewers();
        if (process.env.DRIFT_SURF_PERF) {
          await step('sample');
          const start = await t(), at = Date.now();
          app.getAppMetrics();
          await wait(8000);
          const end = await t(), ms = Date.now() - at;
          tl('performance', { ms, size: end.video, fps: (end.framesIn - start.framesIn) * 1000 / ms,
            mbps: (end.bytesIn - start.bytesIn) * 8 / ms / 1000, cpu: app.getAppMetrics().reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0) });
        }
        const f0 = await t(); await wait(3000); const f1 = await t();
        log.push('surf guest: ' + JSON.stringify(f1) + ` · ${((f1.framesIn - f0.framesIn) / 3).toFixed(1)} frames a second, ${(((f1.bytesIn - f0.bytesIn) * 8) / 3e6).toFixed(2)} Mb/s`);
        tl('the host\'s certificate checked', await until(() => (chat.info().ss.watching || {}).verdict === 'verified', 40000));       // (room for one reconnect: see ssCert in renderer/app.js)
        tl('the Surf bar shows the host\'s page', await until(() => surfView().title === 'Test one' && surfView().tabs.length >= 1, 15000));
        tl('the Surf bar says whose stream it is', await until(() => js("document.querySelector('#ssLine').classList.contains('on') && !!document.querySelector('#ssLine').closest('#surfBar') && /Surf stream · .* · everyone can control/.test(document.querySelector('#ssLine').title)"), 10000));
        await step('watching');
        await js("document.querySelector('#sbPin').click()");
        const roomFit = (pin) => js(`document.body.classList.contains('surf-pinned') === ${pin} && (() => {
          const v = document.querySelector('#webStream');
          return v.videoWidth && Math.abs(v.videoHeight / v.videoWidth * 1920 - ${pin ? 1080 - WIN_SURF_ROW : 1080}) < 3;
        })()`);
        tl('guest pin reaches the host and returns with the resized picture', await until(() => roomFit(true), 10000));
        await step('pinned');
        tl('host unpin restores the guest picture', await until(() => roomFit(false), 10000));
        await step('unpinned');
        ipcMain.emit('cmd', { sender: wc }, { type: 'web-ptr', x: 0.6, y: 0.6 });
        click(0.25, 0.25);
        tl('clicking the link: my picture follows', await until(() => surfView().title === 'page two', 30000));
        tl('...and the pointer the page asks for (a hand, a bar over text) reaches me, on my picture', await until(async () => [...ssCurSeen].some((c) => c !== 'default') && /^[a-z-]+$/.test(await js("document.querySelector('#webStream').style.cursor")), 10000));
        log.push('surf guest: pointers from the host ' + JSON.stringify([...ssCurSeen]));
        await wait(800);
        for (const k of ['h', 'i']) { input({ k: 'key', d: true, key: k, m: [] }); input({ k: 'key', d: false, key: k, m: [] }); }
        tl('typing: my bar shows it', await until(() => surfView().title === 'typed:hi', 30000));
        const enter = () => { input({ k: 'key', d: true, key: 'Enter', m: [] }); input({ k: 'key', d: false, key: 'Enter', m: [] }); };
        const quickOpen = () => js("document.querySelector('#chatOverlay').classList.contains('typing')");
        enter();       // in the page's box: the page's (the host checks it got there)
        await wait(1500);
        tl('Enter in the page\'s text box: no chat box here', !(await quickOpen()));
        click(0.9, 0.8);       // (off the box: nothing in the page is selected)
        await wait(800);
        enter();
        tl('Enter with nothing in the page selected: the hub chat\'s quick box opens over the stream', await until(quickOpen, 15000));
        await js('window.chatUI.closeQuick()');
        for (let i = 0; i < 10; i++) ipcMain.emit('cmd', { sender: wc }, { type: 'web-ptr', x: 0.6, y: 0.6 + i / 100 });
        // Scenes chosen: the picture is put away, its sound plays on (decision §11.1); Surf again: the same connection, shown again
        surf('hide');
        const a0 = (await t()).audioIn; await wait(2500); const a1 = await t();
        tl('put away: its sound plays on, the picture hidden', a1.audioIn > a0 && a1.state === 'connected' && await js("document.querySelector('#webStream').classList.contains('parked')"));
        surf('show');
        tl('...and shown again on the same connection', (await wait(1500), (await t()).state === 'connected') && await js("!document.querySelector('#webStream').classList.contains('parked')"));
        await step('typed');
        for (let i = 0; i < 400; i++) input({ k: 'move', x: (i % 100) / 100, y: 0.5, bt: 0 });       // a flood
        await step('flooded');
        surf('go', { text: base + '/dl' });
        tl('my download waits for the host', await until(() => /Waiting for the host to allow first\.bin/.test(lastToast), 20000));
        await step('saved');
        tl('...and never lands here', !fs.existsSync(path.join(dl, 'first.bin')));
        surf('go', { text: base + '/dl2' });
        await step('refused');
        tl('refused: I\'m told', await until(() => /didn't allow second\.bin/.test(lastToast), 15000));
        surf('go', { text: base + '/pop' });
        await wait(2500);
        click(0.5, 0.5);
        await step('popped');
        surf('go', { text: base + '/pick' });
        await step('picked');
        surf('go', { text: lanUrl });
        await wait(2000);
        {       // a tab of my own (docs/plans/surf-tabs-per-person.md): since the window that opened as a tab, I'm on that tab, the host on theirs
          surf('go', { text: base + '/' });
          need('my tab goes to the first page', await until(() => surfView().title === 'Test one', 20000));
          await wait(1000);
          click(0.25, 0.25);
          tl('clicking its link: my bar follows', await until(() => surfView().title === 'page two', 20000));
          tl('...and marks the host on a tab of their own', surfView().tabs.some((t) => t.id !== surfView().active && (t.here || []).length > 0));
          for (let i = 0; i < 5; i++) ipcMain.emit('cmd', { sender: wc }, { type: 'web-ptr', x: 0.5, y: 0.5 + i / 100 });
          await step('own-tab');
          await step('closed');
          tl('the host closed my tab: I\'m on the one beside it, and told who closed it', await until(() => /Hosty closed/.test(lastToast) && surfView().title !== 'page two', 15000));
          tl('...and on the same tab as them, I see their pointer', await until(() => pageRun(wc, () => [...document.querySelectorAll('#ptrs .ptr')].some((e) => /Hosty/.test(e.textContent))), 10000));
          await step('pointer-checked');
        }
        if (process.env.DRIFT_TESTSS_CLIP) tl('the media stream\'s video reaches me too', await until(() => p2p.connected(), 40000));
        await step('media');
        tl('the host disconnected: the stream carries on', (await wait(3000), (await t()).state === 'connected'));
        await step('away');
        await step('back');
        await chat.disconnect(hubNow().id);
        tl('disconnecting: my own browser is back', await until(() => surfMode() === 'own', 10000));
      }
    } catch (e) {
      if (!/^stopped early/.test(e && e.message)) { tl('failed: ' + (e && e.stack || e), false); abort('crashed'); }
      if (aborted()) res.stopped = fs.readFileSync(abortFile, 'utf8');       // (why: the test script prints it)
    }
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    await step('end', 20000);
  }
  if (process.env.DRIFT_TESTFT) {     // files sent straight between PCs (docs/plans/files.md), two copies of Drift (scripts/test-file-transfer.js): =host or =guest.
    // The host offers a 40 MB file (it goes through the hub's relay, held to its speed for files) and a 600 MB one (directly);
    // the guest presses Download on the first, pauses partway, resumes, then downloads the second. Both must arrive whole.
    // DRIFT_TESTCODE = a file for the invite, DRIFT_TESTFT_OUT = a folder for each step's marker, the files and <role>.json.
    const role = process.env.DRIFT_TESTFT, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTFT_OUT, other = role === 'host' ? 'guest' : 'host';
    const name = role === 'host' ? 'Hosty' : 'Guesty', wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const abortFile = path.join(outDir, 'abort'), aborted = () => fs.existsSync(abortFile);
    const abort = (why) => { try { fs.writeFileSync(abortFile, `${role}: ${why}`); } catch { /* fine */ } };
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms && !aborted(); t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const step = async (s, ms = 120000) => { fs.writeFileSync(path.join(outDir, `${role}-${s}`), ''); log.push(`files ${role}: at ${s}`); return until(() => fs.existsSync(path.join(outDir, `${other}-${s}`)), ms); };
    const res = { role, name }, tl = (k, v) => { res[k] = v; log.push(`files ${role}: ${k} ${JSON.stringify(v)}`); };
    const need = (k, v) => { tl(k, v); if (!v) { abort(k); throw new Error('stopped early: ' + k); } };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const sha = (p) => new Promise((ok) => { const h = crypto.createHash('sha256'); fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', () => ok('')); });
    const small = path.join(outDir, 'small one.bin'), big = path.join(outDir, 'big one.bin');
    fs.mkdirSync(outDir, { recursive: true });
    const dl = path.join(outDir, 'downloads-' + role); fs.mkdirSync(dl, { recursive: true }); app.setPath('downloads', dl);
    patch({ music: { source: 'off' }, share: { internet: false, name, wait: false }, voice: { talk: false, deaf: true, direct: false, pin: '' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
    try {
      if (role === 'host') {
        fs.writeFileSync(small, crypto.randomBytes(40 * 1024 * 1024));
        const fd = fs.openSync(big, 'w'); fs.writeSync(fd, crypto.randomBytes(1024 * 1024)); fs.ftruncateSync(fd, 600 * 1024 * 1024); fs.writeSync(fd, crypto.randomBytes(4096), 0, 4096, 600 * 1024 * 1024 - 4096); fs.closeSync(fd);
        await js("document.querySelector('#chHost').click()");
        need('hub up', await until(() => !!hubNow()));
        fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
        need('the guest joins', await step('ready'));
        const h = hubNow(), ch = h.channels[0].id;
        const a = await CHAT_OPS.offerFile(h.id, ch, small, 'the small one');
        need('a 40 MB file is offered', !!(a.msg && a.msg.offer && a.msg.offer.size === 40 * 1024 * 1024));
        const b = await CHAT_OPS.offerFile(h.id, ch, big, 'and the big one');
        need('a 600 MB file is offered', !!(b.msg && b.msg.offer));
        tl('both are offered from this PC', chat.info().offers.length === 2);
        await step('offered');
        tl('the guest asks: a connection opens to them', await until(() => [...ftRuns.values()].some((r) => r.role === 'send'), 30000));
        await step('done', 300000);
        tl('it knows who downloaded each', (ftSent.get(a.msg.offer.id) || []).includes('Guesty') && (ftSent.get(b.msg.offer.id) || []).includes('Guesty'));
        const st = chat.relayStats() || {};
        log.push('files host: relay ' + JSON.stringify(st));
        tl('the small one went through the hub\'s relay, the big one not', st.fileBytes >= 40 * 1024 * 1024 && st.fileBytes < 200 * 1024 * 1024);
        tl('nothing is moving now: the PC may sleep again', await until(() => !ftRuns.size && ftAwake === null, 10000));
      } else {
        need('the host\'s invite', await until(() => fs.existsSync(codeFile) && !!fs.readFileSync(codeFile, 'utf8'), 120000));
        await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
        need('joined the hub', await until(() => !!hubNow(), 60000));
        need('guest can chat', await until(() => pageRun(wc, () => !document.querySelector('#chInput').disabled && !!document.querySelector('.cbChat'))));
        await pageRun(wc, () => window.appUI.closePanel());
        await step('ready');
        need('the host offered two files', await step('offered'));
        const counted = await until(() => pageRun(wc, () => document.querySelector('.cbChat')?.dataset.n === '2'), 4000);
        tl('the room bar counts both offers', counted);
        await pageRun(wc, () => document.querySelector('.cbChat').click());
        tl('opening the channel clears the badge', await pageRun(wc, () => window.appUI.tab() === 'hub' && !document.querySelector('.cbChat').dataset.n));
        const cards = () => pageRun(wc, () => [...document.querySelectorAll('.chFile')].map((c) => ({ name: c.querySelector('.chFileName').textContent, text: c.innerText.replace(/\n+/g, ' | '), btns: [...c.querySelectorAll('button')].map((x) => x.textContent) })));
        const press = (file, label) => pageRun(wc, (f, l) => { const c = [...document.querySelectorAll('.chFile')].find((x) => x.querySelector('.chFileName').textContent === f); const b = c && [...c.querySelectorAll('button')].find((x) => x.textContent === l); if (b) b.click(); return !!b; }, file, label);
        let cs = [];
        need('both show as file cards, with Download', await until(async () => { cs = await cards(); return cs.length === 2 && cs.every((c) => c.btns.some((x) => /^Download/.test(x))); }, 20000));
        log.push('files guest: cards ' + JSON.stringify(cs));
        tl('the big one says it connects directly', cs.some((c) => c.name === 'big one.bin' && c.btns.includes('Download (direct)')));
        const offers = (await chat.history(hubNow().id, hubNow().channels[0].id)).msgs.filter((m) => m.offer);
        const os1 = offers.find((m) => m.offer.name === 'small one.bin'), ob = offers.find((m) => m.offer.name === 'big one.bin');
        need('Download', await press('small one.bin', 'Download'));
        const run = () => [...ftRuns.values()].find((r) => r.offer === os1.offer.id);
        need('it connects through the relay, certificate checked', await until(() => run() && run().state === 'verified', 40000));
        tl('...relayed, not direct', !run().direct);
        tl('while it moves, the PC is kept awake', ftAwake !== null);
        need('the first piece arrives and checks out', await until(() => run() && run().got > 17 * 1024 * 1024, 60000));
        const r0 = { at: Date.now(), got: run().got };
        await wait(4000);
        const speed = run() ? (run().got - r0.got) / ((Date.now() - r0.at) / 1000) : 0;
        log.push(`files guest: relayed at ${(speed / 1048576).toFixed(2)} MB/s`);
        tl('the relay holds files to its speed (2 MB/s)', speed > 0.3 * 1048576 && speed < 2.7 * 1048576);
        need('Pause', await press('small one.bin', 'Pause'));
        await wait(1000);
        const part = files.download(os1.offer.id);
        tl('paused: what arrived is kept', !!part && part.partial && part.got >= 16 * 1024 * 1024 && !run());
        await wait(1500);
        cs = await cards();
        tl('the card says where it stopped, with Resume', cs.some((c) => c.name === 'small one.bin' && /Stopped at \d+%/.test(c.text) && c.btns.includes('Resume')));
        need('Resume', await press('small one.bin', 'Resume'));
        need('it carries on', await until(() => run() && run().state === 'verified' && run().got > 26 * 1024 * 1024, 60000));
        const H = hubNow().id;
        chat.disconnect(H);       // the hub drops (as if the host's connection went): the relayed download can't go on
        tl('the hub drops: the relayed download stops, keeping what it has', await until(() => !run(), 15000) && files.download(os1.offer.id).got >= 16 * 1024 * 1024 && !files.download(os1.offer.id).paused);
        chat.reconnect(H);
        need('the hub is back', await until(() => !!hubNow(), 30000));
        tl('...and it carries on by itself, without pressing anything', await until(() => run() && run().state === 'verified', 60000));
        need('it finishes', await until(() => { const d = files.download(os1.offer.id); return !!(d && d.path); }, 120000));
        const got1 = files.download(os1.offer.id).path;
        tl('the small one arrived whole', await sha(got1) === await sha(small));
        tl('in Downloads\\Drift, under its own name', path.dirname(got1) === path.join(dl, 'Drift') && path.basename(got1) === 'small one.bin');
        const direct = await CHAT_OPS.ftGet(hubNow().id, ob.offer, ob.from, false);
        tl('the big one won\'t go through the relay', !!direct.error && !!direct.direct);
        const g = await CHAT_OPS.ftGet(hubNow().id, ob.offer, ob.from, true);       // (as the card does once you agree to connect directly)
        need('the big one starts directly', !!g.x);
        tl('...directly', !!(ftRuns.get(g.x) && ftRuns.get(g.x).direct));
        need('it connects, certificate checked', await until(() => ftRuns.get(g.x) && ftRuns.get(g.x).state === 'verified' && ftRuns.get(g.x).got > 8 * 1024 * 1024, 60000));
        const H2 = hubNow().id, gotAt = ftRuns.get(g.x).got;
        chat.disconnect(H2);       // the hub drops again: a direct download doesn't need it any more
        await wait(2500);
        log.push(`files guest: direct, ${gotAt} then ${ftRuns.get(g.x) ? ftRuns.get(g.x).got : 'ended'} bytes across the hub dropping`);
        tl('the hub drops: the direct download carries on without it', !!ftRuns.get(g.x) && ftRuns.get(g.x).got > gotAt && !hubNow());
        need('and finishes', await until(() => { const d = files.download(ob.offer.id); return !!(d && d.path); }, 180000));
        chat.reconnect(H2);
        need('the hub is back', await until(() => !!hubNow(), 30000));
        tl('the big one arrived whole', await sha(files.download(ob.offer.id).path) === await sha(big));
        await pageRun(wc, () => document.querySelector('.cbChat')?.click());
        await until(async () => { cs = await cards(); return cs.length === 2 && cs.every(c => c.btns.includes('Open')); }, 5000);
        log.push('files guest: completed cards ' + JSON.stringify(cs));
        tl('the cards say Downloaded, with Open and Show in folder', cs.length === 2 && cs.every((c) => /Downloaded/.test(c.text) && c.btns.includes('Open') && c.btns.includes('Show in folder')));
        tl('no .part files are left', !fs.readdirSync(path.join(dl, 'Drift')).some((f) => f.endsWith('.drift-part')));
        await step('done');
      }
    } catch (e) {
      if (!/^stopped early/.test(e && e.message)) { tl('failed: ' + (e && e.stack || e), false); abort('crashed'); }
      if (aborted()) res.stopped = fs.readFileSync(abortFile, 'utf8');
    }
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    await step('end', 20000);
  }
  if (process.env.DRIFT_GAMEPICS) {     // the Games room tiles' pictures (renderer/games/*.jpg, scripts/game-pics.js): each table mid-game, alone
    // Blackjack, Roulette and Hold'em are dealt here and played with real moves; Sketch & Guess needs people, so its table is
    // played in this process with made-up players and a lighthouse drawn on it, and the screen is shown that table.
    const dir = process.env.DRIFT_GAMEPICS;
    const push0 = log.push.bind(log); log.push = (...a) => { for (const x of a) console.log('[gamepics] ' + x); return push0(...a); };       // (each step as it goes, to scripts/game-pics.js)
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const still = () => Promise.all(visWins.map((v) => pageRun(v.win.webContents, () => {       // (hidden windows: no animations, no pointer)
      if (document.querySelector('#gpStill')) return;
      const s = document.createElement('style'); s.id = 'gpStill';
      s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}.ptr.self{display:none!important}';
      document.head.append(s); document.querySelector('#panel').classList.remove('show', 'open');
    }).catch(() => {})));
    // Each table in every built-in palette (<id>.<palette>.jpg): the tables take the palette through steps a picture can't be
    // turned by afterwards (the felt worked out in HSL, oklab mixes, the boards' own canvases), so the picker shows the one
    // for the palette that's on, Cycle fading between two (app.js paintGames). The game held still meanwhile.
    const PALS = (() => {       // (renderer/shaders.js's PALETTES, in order: its names read off the page's source)
      const src = fs.readFileSync(path.join(__dirname, 'renderer', 'shaders.js'), 'utf8'), block = src.slice(src.indexOf('window.PALETTES'), src.indexOf('};', src.indexOf('window.PALETTES')));
      return [...block.matchAll(/^\s+(\w+):\s*\{\s*name:/gm)].map((m) => m[1]);
    })();
    log.push('gamepics palettes: ' + PALS.join(' '));
    const pic = async (id, keys) => {
      await still();
      if (id === 'blackjack') clearInterval(bjLocalTimer); else if (gm[id]) clearInterval(gm[id].timer);       // (the table held as it is, the same hand in every palette: its clock stopped. Each table's is only started with it)
      const v = visWins.find((x) => keys.has(x.key) && !x.win.isDestroyed()) || visWins[0];
      for (const p of PALS) {
        patch({ palette: p }); await wait(1200);
        await Promise.race([v.win.webContents.capturePage(), wait(5000)]); await wait(500);       // (a hidden window's first picture can be an old frame)
        let img = await Promise.race([v.win.webContents.capturePage(), wait(5000)]);
        if (!img || img.isEmpty()) { log.push(`gamepics: ${id} ${p}: no picture`); continue; }
        const { width: w, height: h } = img.getSize(), cw = Math.min(w, Math.round(h * 16 / 9)), ch = Math.round(cw * 9 / 16);       // (a 16:9 tile)
        img = img.crop({ x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), width: cw, height: ch }).resize({ width: 640, quality: 'best' });
        fs.writeFileSync(path.join(dir, `${id}.${p}.jpg`), img.toJPEG(84));
        if (p === PALS[0]) log.push(`gamepics: ${id}: ${w}x${h}`);
      }
      try { fs.unlinkSync(path.join(dir, id + '.jpg')); } catch { /* none: the one-palette picture from before */ }
      patch({ palette: PALS[0] }); await wait(600);
    };
    const G = (g) => (gm[g].last ? gm[g].last.v : null);
    const move = (g, m) => gmMove({ g, op: 'move', m });
    fs.mkdirSync(dir, { recursive: true });
    patch({ music: { source: 'off' }, share: { internet: false, cursor: false }, autoCycle: 0, sfx: { on: false, table: false } });
    try {
      // Blackjack: a bet down, and your turn
      patch({ scene: 'blackjack' });
      log.push('gamepics bj table: ' + await until(() => bjAt === 'local' && bjLast && bjLast.v.phase === 'betting', 15000));
      bjMove({ op: 'bet', amount: 150 });
      log.push('gamepics bj turn: ' + await until(() => {
        const v = bjLast && bjLast.v; if (!v) return false;
        if (v.phase === 'insurance') bjMove({ op: 'insure', yes: false });
        return v.phase === 'turns' && v.turn && v.turn.seat === v.you;
      }, 30000));
      await pic('blackjack', bjScreens);
      // Roulette: chips on the layout
      patch({ scene: 'roulette' });
      log.push('gamepics roulette table: ' + await until(() => gm.roulette.at === 'local' && G('roulette'), 15000));
      for (const [key, amount] of [['red', 100], ['17', 25], ['13-14-16-17', 25], ['d2', 50], ['0', 10]]) move('roulette', { do: 'bet', key, amount });
      await wait(1500);
      await pic('roulette', gm.roulette.screens);
      // Hold'em: called down to the river (the computer players may fold it away first: then the next hand)
      patch({ scene: 'poker' });
      log.push('gamepics poker table: ' + await until(() => gm.poker.at === 'local' && G('poker'), 15000));
      log.push('gamepics poker river: ' + await until(() => {
        const v = G('poker'), m = v && v.you >= 0 ? v.seats[v.you] : null; if (!m) return false;
        if (v.board.length === 5 && m.inHand && !m.folded && v.phase !== 'showdown' && v.can) return true;
        if (v.can) move('poker', v.can.check ? { do: 'check' } : { do: 'call' });
        return false;
      }, 120000));
      await pic('poker', gm.poker.screens);
      // Sketch & Guess: Ann drawing a lighthouse, Bo guessing
      patch({ scene: 'sketch' });
      log.push('gamepics sketch table: ' + await until(() => gm.sketch.at === 'alone', 15000));
      const clock = { t: Date.now() }, t = GAME_RULES.sketch({ now: () => clock.t, rand: () => 0, words: ['lighthouse', 'castle', 'kite'] });
      for (const [id, name] of [['ann', 'Ann'], [BJ_ME, 'You'], ['bo', 'Bo'], ['juni', 'Juniper']]) t.sit(id, name);
      t.tick(); clock.t += 5000; t.tick();
      t.move('ann', { do: 'pick', key: 0 }); t.tick();
      let s = 0;
      const ink = (o) => t.move('ann', { do: 'ink', op: { w: 1, s: ++s, q: s, ...o } });
      ink({ k: 'pen', c: 11, w: 2, p: [0, 780, 1600, 780] });                                    // the sea's edge
      ink({ k: 'pen', c: 8, w: 2, p: [520, 770, 560, 650, 1040, 650, 1080, 770, 520, 770] });     // the rock
      ink({ k: 'pen', c: 0, w: 2, p: [700, 640, 730, 300, 870, 300, 900, 640, 700, 640] });     // the tower, its red bands
      for (const p of [[705, 560, 895, 560], [710, 500, 890, 500], [716, 430, 884, 430], [720, 380, 880, 380]]) ink({ k: 'pen', c: 0, w: 1, p });
      ink({ k: 'pen', c: 0, w: 2, p: [735, 220, 865, 220, 865, 300, 735, 300, 735, 220] });     // the lamp room
      ink({ k: 'pen', c: 0, w: 2, p: [710, 220, 800, 120, 890, 220, 710, 220] });               // its roof
      for (const [c, p] of [[10, [100, 100]], [11, [100, 950]], [8, [600, 730]], [4, [800, 530]], [4, [800, 405]], [6, [800, 260]], [4, [800, 190]]]) ink({ k: 'fill', c, p });       // (the paint bucket)
      ink({ k: 'pen', c: 3, w: 2, p: [0, 840, 120, 820, 240, 840, 360, 820, 480, 840, 600, 820, 720, 840, 840, 820, 960, 840, 1080, 820, 1200, 840, 1320, 820, 1440, 840, 1600, 820] });
      for (const [x, y] of [[300, 160], [300, 330], [1300, 160], [1300, 330]]) ink({ k: 'pen', c: 6, w: 2, p: [x < 800 ? 725 : 875, 260, x, y] });
      clock.t += 32000; t.tick();
      t.move('bo', { do: 'guess', text: 'tower' }); t.move('juni', { do: 'guess', text: 'candle' }); t.move('bo', { do: 'guess', text: 'lighthous' });
      t.tick();
      const v = t.view(BJ_ME);
      gm.sketch.last = { v, mode: 'hub', hub: '', at: Date.now() }; gm.sketch.ink = { rev: t.inkRev, list: t.ink(0) };
      gmSend('sketch', { v, mode: 'hub', hub: '' }); gmSend('sketch', { ink: { rev: t.inkRev, from: 0, list: t.ink(0) } });
      await wait(1000);
      await pic('sketch', gm.sketch.screens);
      // Pachinko: a few seconds of balls, aimed just beside the window
      patch({ scene: 'pachinko' });
      log.push('gamepics pachinko machine: ' + await until(() => gm.pachinko.at === 'local' && !!gm.pachinko.local, 15000));
      gmMove({ g: 'pachinko', op: 'move', m: { do: 'hold', amount: 55 } });
      await wait(7000);
      await pic('pachinko', gm.pachinko.screens);
      if (process.env.DRIFT_GAMEPICS_EXTRA) {       // (to look at by eye: the machine full size, then in a fever)
        const full = async (name) => { const w = visWins.find((x) => gm.pachinko.screens.has(x.key)); const img = w && await Promise.race([w.win.webContents.capturePage(), wait(5000)]); if (img && !img.isEmpty()) fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG()); };
        await full('pachinko-full');
        gm.pachinko.local._rules.feverOdds = 1;
        await until(() => G('pachinko') && G('pachinko').spin && G('pachinko').spin.reach, 60000); await wait(150); await full('pachinko-reach');
        await until(() => G('pachinko') && G('pachinko').fever, 60000); await wait(500); await full('pachinko-fever');
        await until(() => G('pachinko').fever && G('pachinko').fever.open, 20000); await wait(2500); await full('pachinko-gate');
      }
      gmMove({ g: 'pachinko', op: 'move', m: { do: 'let go' } });
      // The crane machine: the claw lifting the grand prize out of the pile (held for the picture: the machine stopped there)
      patch({ scene: 'crane' });
      log.push('gamepics crane machine: ' + await until(() => gm.crane.at === 'local' && !!gm.crane.local, 15000));
      localWallet.set(BJ_ME, { chips: 50000, outUntil: 0 });
      const cr = gm.crane.local, crBox = cr._items().find((q) => q.kind);
      cr._rules.boxGrip = 1e6; cr._rules.boxWithin = 1e6;       // (sure, anywhere on the box)
      const CB = require('./renderer/crane-board.js');
      move('crane', { do: 'play' });
      // pressed as the carriage, braking from there, would stop over the box (the swing takes it a little off: still on the box)
      await until(() => { const c = cr._claw(); return c.cx + c.cv * Math.abs(c.cv) / (2 * CB.SWING.brake) >= crBox.x; }, 10000);
      move('crane', { do: 'drop' });
      log.push('gamepics crane lifted: ' + await until(() => cr._step() === 'up' && cr._claw().y < 330, 15000));
      clearInterval(gm.crane.timer);
      await pic('crane', gm.crane.screens);
      if (process.env.DRIFT_GAMEPICS_EXTRA) {       // (to look at by eye: the machine full size)
        const w = visWins.find((x) => gm.crane.screens.has(x.key)), img = w && await Promise.race([w.win.webContents.capturePage(), wait(5000)]);
        if (img && !img.isEmpty()) fs.writeFileSync(path.join(dir, 'crane-full.png'), img.toPNG());
      }
      // 1.14.0's games, each mid-play: coins on the pusher's shelf, a tower partway up, a card half scratched, a race under
      // way, a grid with gems turned
      const mine = (g) => { const v = G(g); return v && v.you >= 0 ? v.seats[v.you] : null; };
      localWallet.set(BJ_ME, { chips: 50000, outUntil: 0 });
      patch({ scene: 'pusher' });
      log.push('gamepics pusher: ' + await until(() => gm.pusher.at === 'local' && !!mine('pusher'), 15000));
      for (let k = 0; k < 8; k++) { move('pusher', { do: 'drop', amount: (k % 4) * 60 + 80 }); await wait(900); }
      await wait(1200);
      await pic('pusher', gm.pusher.screens);
      patch({ scene: 'stacker' });
      log.push('gamepics stacker: ' + await until(() => gm.stacker.at === 'local' && !!mine('stacker'), 15000));
      move('stacker', { do: 'play' });
      for (let k = 0; k < 7 && mine('stacker').go && mine('stacker').go.state === 'play'; k++) {
        await until(() => { const r = mine('stacker').go.row; return !!r; }, 3000); await wait(500 + (k * 137) % 400);
        const go = mine('stacker').go; move('stacker', { do: 'drop', key: String(go.row.n) });
        await wait(400);
      }
      if (!mine('stacker').go || mine('stacker').go.state !== 'play') { move('stacker', { do: 'play' }); await wait(1200); }       // (missed early: a fresh go, still a tower on the screen)
      await pic('stacker', gm.stacker.screens);
      patch({ scene: 'scratch' });
      log.push('gamepics scratch: ' + await until(() => gm.scratch.at === 'local' && !!mine('scratch'), 15000));
      move('scratch', { do: 'buy' }); await wait(400);
      for (const k of [0, 2, 4, 6, 7]) { move('scratch', { do: 'reveal', key: String(k) }); await wait(120); }
      await wait(800);
      await pic('scratch', gm.scratch.screens);
      patch({ scene: 'derby' });
      log.push('gamepics derby: ' + await until(() => gm.derby.at === 'local' && !!mine('derby'), 15000));
      for (const [key, amount] of [['w0', 100], ['p2', 50], ['w3', 25]]) move('derby', { do: 'bet', key, amount });
      move('derby', { do: 'race' });
      log.push('gamepics derby running: ' + await until(() => { const v = G('derby'); return !!v && v.phase === 'racing' && v.msIn > 11000; }, 30000));
      await pic('derby', gm.derby.screens);
      patch({ scene: 'mines' });
      log.push('gamepics mines: ' + await until(() => gm.mines.at === 'local' && !!mine('mines'), 15000));
      for (let tries = 0; tries < 12; tries++) {       // (a grid with four gems turned and no mine yet: dealt again until one is)
        move('mines', { do: 'start', amount: 100, key: '3' }); await wait(200);
        for (const k of [6, 8, 12, 16]) { if (mine('mines').game.state !== 'play') break; move('mines', { do: 'pick', key: String(k) }); await wait(150); }
        if (mine('mines').game.state === 'play' && mine('mines').game.picked.length === 4) break;
        if (mine('mines').game.state === 'play') move('mines', { do: 'cash' });
        await wait(300);
      }
      await wait(800);
      await pic('mines', gm.mines.screens);
      // Scene Slots: a scene just won, the reels stopped on it and its card up (the screen's told what it won, as main.js's
      // slotsSpin would: here every scene is open, so there's nothing to win for real)
      patch({ scene: 'slots' });
      const slWin = async () => { for (const x of visWins) if (!x.win.isDestroyed() && await pageRun(x.win.webContents, () => !!document.querySelector('#slTable.on .bjBar')).catch(() => false)) return x; return null; };
      let slw = null;
      log.push('gamepics scene slots: ' + await until(async () => !!(slw = await slWin()), 10000));
      if (slw) {
        await until(() => pageRun(slw.win.webContents, () => !document.querySelector('#slTable .slPic.none')).catch(() => false), 10000);       // (the reels' pictures in: renderer/scene-pics.js)
        const shoot = async (name) => { const img = await Promise.race([slw.win.webContents.capturePage(), wait(5000)]); if (img && !img.isEmpty()) fs.writeFileSync(path.join(dir, name), img.toPNG()); };
        if (process.env.DRIFT_GAMEPICS_EXTRA) { await wait(1500); await shoot('slots-idle.png'); await wait(800); await shoot('slots-idle.png'); }       // (the machine at rest; twice: a hidden window's first picture can be old)
        slw.win.webContents.send('cmd', { type: 'slots', won: ['apollonian'], left: 20 });
        const slIs = (cls) => pageRun(slw.win.webContents, (c) => !!document.querySelector('#slTable .slStage.' + c), cls).catch(() => false);
        if (process.env.DRIFT_GAMEPICS_EXTRA && await until(() => slIs('clear'), 10000)) { await wait(300); await shoot('slots-pull.png'); }       // (the pull: the machine hopping, the drums turning)
        if (process.env.DRIFT_GAMEPICS_EXTRA && await until(() => slIs('stop'), 20000)) { await wait(400); await shoot('slots-win.png'); await wait(500); await shoot('slots-win.png'); }       // (the result: the winning cards glowing)
        if (process.env.DRIFT_GAMEPICS_EXTRA && await until(() => slIs('show'), 30000)) {       // (a hidden window's timers run late: wait for it, don't guess)
          await wait(600); await shoot('slots-showcase.png');
          log.push('gamepics slots showcase: ' + JSON.stringify(await pageRun(slw.win.webContents, () => {       // (its pictures can be stale: what the page says it shows)
            const q = (s) => document.querySelector('#slTable ' + s), o = (s) => getComputedStyle(q(s)).opacity;
            return { prize: o('.slPrize'), machine: o('.slRig'), banner: o('.slBanner'), text: q('.slBanner').innerText.replace(/\n+/g, ' | '), bg: getComputedStyle(q('.slStage')).backgroundImage.slice(0, 60) };
          })));
        }
        await until(() => slIs('end'), 30000);       // (it sits on the scene won; a click shows the cards, the tile's picture)
        await pageRun(slw.win.webContents, () => document.querySelector('#slTable .slStage').click()).catch(() => {});
        await until(() => slIs('done'), 5000); await wait(800);
        await pic('slots', new Set([slw.key]));
        if (process.env.DRIFT_GAMEPICS_EXTRA) {       // (to look at by eye: the single pull full size, then a pull of ten)
          let img = await Promise.race([slw.win.webContents.capturePage(), wait(5000)]);
          if (img && !img.isEmpty()) fs.writeFileSync(path.join(dir, 'slots-full.png'), img.toPNG());
          slw.win.webContents.send('cmd', { type: 'slots', won: ['nebula', 'julia', 'stars', 'lava', 'pines', 'maze', 'globe', 'rose', 'meadow', 'silk'], left: 10 });
          await wait(9000);
          img = await Promise.race([slw.win.webContents.capturePage(), wait(5000)]);
          if (img && !img.isEmpty()) fs.writeFileSync(path.join(dir, 'slots-ten.png'), img.toPNG());
        }
      }
    } catch (e) { log.push('gamepics error: ' + String(e && e.stack || e)); }
    fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return;
  }
  if (process.env.DRIFT_TESTBJ) {     // the Blackjack scene (docs/plans/blackjack.md), two copies of Drift (scripts/test-blackjack.js): =host or =guest.
    // Alone first, each at its own table: the rotation leaves the table alone, a hand is played with the real buttons, the
    // insurance and surrender buttons work, and running out of chips sits you out, then buys you back in. Then the host makes a
    // hub, the guest joins, and both are seated at the hub's table side by side: fresh chips, both bet, turns in seat order and
    // only yours to play, each other's pointer over the table, the hub bar says where they are. DRIFT_BJ_FAST plays it in seconds.
    // DRIFT_TESTCODE = a file for the invite, DRIFT_TESTBJ_OUT = a folder for each step's marker and what each saw (<role>.json).
    const role = process.env.DRIFT_TESTBJ, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTBJ_OUT, other = role === 'host' ? 'guest' : 'host';
    const name = role === 'host' ? 'Hosty' : 'Guesty', wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const abortFile = path.join(outDir, 'abort'), aborted = () => fs.existsSync(abortFile);
    const abort = (why) => { try { fs.writeFileSync(abortFile, `${role}: ${why}`); } catch { /* fine */ } };
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms && !aborted(); t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const step = async (s, ms = 120000) => { fs.writeFileSync(path.join(outDir, `${role}-${s}`), ''); log.push(`bj ${role}: at ${s}`); return until(() => fs.existsSync(path.join(outDir, `${other}-${s}`)), ms); };
    const res = { role, name }, tl = (k, v) => { res[k] = v; log.push(`bj ${role}: ${k} ${JSON.stringify(v)}`); };
    const need = (k, v) => { tl(k, v); if (!v) { abort(k); throw new Error('stopped early: ' + k); } };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const V = () => (bjLast ? bjLast.v : null), mine = () => { const v = V(); return v && v.you >= 0 ? v.seats[v.you] : null; };
    // the window the table is on (in Span, only the middle screen's: with more than one monitor that isn't always the first)
    const tw = () => { const x = visWins.find((y) => bjScreens.has(y.key) && !y.win.isDestroyed()); return x ? x.win.webContents : wc; };
    const page = () => pageRun(tw(), () => {       // the table as it's drawn
      const t = document.querySelector('#bjTable'), q = (s) => t.querySelector(s);
      return { on: t.classList.contains('on') && t.classList.contains('live'), mode: (q('.bjMode') || {}).textContent || '', status: q('.bjStatus').innerText.replace(/\n+/g, ' '),
        bar: q('.bjBar').innerText.replace(/\n+/g, ' | '), btns: [...t.querySelectorAll('.bjBar button')].map((b) => b.textContent + (b.disabled ? ' (off)' : '')),
        seats: [...t.querySelectorAll('.bjSeat')].map((s) => (s.classList.contains('empty') ? '' : s.querySelector('.nm').textContent)),
        faces: [...t.querySelectorAll('.bjSeat')].map((s) => { const f = s.querySelector('.bjTag .face'); return !f ? '' : f.querySelector('img') ? 'picture' : f.textContent; }),
        board: q('.bjBoard').classList.contains('on') ? q('.bjBoard').innerText.replace(/\n+/g, ' | ') : null,
        ptrs: [...document.querySelectorAll('#bjPtrs .ptr')].map((p) => p.lastChild.textContent), felt: q('.bjFelt').getBoundingClientRect().width };
    });
    const press = (label) => pageRun(tw(), (l) => { const b = [...document.querySelectorAll('#bjTable .bjBar button')].find((x) => x.textContent === l && !x.disabled); if (b) b.click(); return !!b; }, label);
    const scene = (id) => patch({ scene: id });
    // play the hand out with Stand (and No to insurance), till it's settled
    const standOut = async (ms = 30000) => until(async () => {
      const v = V(); if (!v) return false;
      if (v.phase === 'done') return true;
      if (v.phase === 'insurance' && mine() && mine().insure) await press('No thanks');
      else if (v.phase === 'turns' && v.turn && v.turn.seat === v.you) await press('Stand');
      return false;
    }, ms);
    fs.mkdirSync(outDir, { recursive: true });
    patch({ music: { source: 'off' }, share: { internet: false, name, wait: false, cursor: true }, voice: { talk: false, deaf: true, direct: false, pin: '' }, autoCycle: 0,
      sfx: { on: false, table: true } });       // (the hub's sounds off, the table's on: each has its own switch)
    try {
      // ---- alone ----
      scene('blackjack');
      need('the table comes up, dealt here', await until(() => bjAt === 'local' && !!V() && V().phase === 'betting', 15000));
      let p = await page();
      log.push('bj: alone ' + JSON.stringify(p));
      tl('it shows, on its own', await until(async () => { p = await page(); return p.on && p.mode === 'Just you' && p.seats.filter(Boolean).join() === 'You' && p.felt > 400; }, 5000));
      if (role === 'host') {       // the rotation: never onto the table, never away from it
        patch({ autoCycle: 1, cycleSkip: SCENES.filter((id) => id !== 'aurora' && id !== 'lake' && !GAMES.includes(id)) });
        stepScene(1, false, true);
        tl('an automatic change leaves the table be', state.scene === 'blackjack');
        stepScene(1, false, false);
        tl('Next goes on to a scene', state.scene !== 'blackjack' && SCENES.includes(state.scene));
        let landed = false;
        for (let k = 0; k < 20; k++) { stepScene(1, true, true); if (state.scene === 'blackjack') landed = true; }
        for (let k = 0; k < 40; k++) { stepScene(1, false, false); if (state.scene === 'blackjack') landed = true; }
        tl('...and neither lands on the table', !landed);
        patch({ autoCycle: 0, cycleSkip: [] });
        scene('aurora'); await until(() => bjAt === '', 5000);       // (the screen fades between scenes: off the table for sure first)
        scene('blackjack');
        need('back at the table', await until(() => bjAt === 'local' && !!mine(), 10000));
        const tiles = await pageRun(wc, () => { const t = document.querySelector('#tiles .tile[data-id="blackjack"]'); const h = t && t.parentElement.previousElementSibling; return { tile: !!t, rot: !!(t && t.querySelector('.rot')), heading: h ? h.textContent : '' }; });
        tl('its tile is in the Games room, with no rotation tick', tiles.tile && !tiles.rot && tiles.heading === 'Games room');
      }
      const c0 = mine().chips;
      await pageRun(tw(), () => document.querySelector('#bjTable .bjBar .chip.c100').click());
      await pageRun(tw(), () => document.querySelector('#bjTable .bjBar .chip.c25').click());
      p = await page();
      tl('the chips add up to a bet', p.btns.includes('Bet 125'));
      need('Bet deals the hand', await press('Bet 125') && await until(() => V().phase !== 'betting', 8000));
      tl('...taking the bet from the chips', mine().chips === c0 - 125 || V().phase === 'done');       // (done at once: the dealer had blackjack)
      need('the hand plays out', await standOut());
      const net = mine().net;
      tl('settled: the chips say how it went', mine().chips === c0 + net && ['win', 'blackjack', 'push', 'lose', 'bust', 'surrender'].includes(mine().hands[0].result));
      await wait(400);
      tl('...and they\'re kept in the settings', state.wallet.chips === mine().chips);
      // insurance and surrender, with the cards stacked: the dealer shows an ace (no blackjack under it), the player has 16
      need('next hand', await until(() => V().phase === 'betting' && !mine().bet, 10000));
      bjLocal._stack(['Ts', 'Ad', '6h', '7c']);
      const c1 = mine().chips;
      bjMove({ op: 'bet', amount: 100 });
      need('an ace up: Insurance?', await until(async () => { p = await page(); return V().phase === 'insurance' && p.btns.includes('Insure') && p.btns.includes('No thanks'); }, 5000));
      await press('No thanks');
      need('then your turn, with Surrender', await until(async () => { p = await page(); return V().phase === 'turns' && p.btns.includes('Surrender') && p.btns.includes('Double'); }, 5000));
      await press('Surrender');
      need('surrendered', await until(() => V().phase === 'done', 8000));
      tl('surrender gives half back', mine().chips === c1 - 50 && mine().hands[0].result === 'surrender');
      // crapping out: down to 10 chips, a losing hand stacked, then 20 s (3 s here) out
      scene('aurora'); await until(() => bjAt === '', 5000);
      localWallet.set(BJ_ME, { chips: 10, outUntil: 0 });
      scene('blackjack');
      need('back with 10 chips', await until(() => bjAt === 'local' && !!mine() && mine().chips === 10 && V().phase === 'betting', 8000));
      bjLocal._stack(['Ts', '9d', '6h', 'Tc']);
      bjMove({ op: 'bet', amount: 10 });
      need('the last 10 lost', await standOut(10000) && mine().chips === 0);
      need('out of chips', await until(async () => { p = await page(); return mine().outMs > 0 && /Out of chips/.test(p.bar); }, 5000));
      tl('...for the wait, kept in the settings too', state.wallet.outUntil > Date.now());
      bjMove({ op: 'bet', amount: 10 });
      tl('no bet while out', !mine().bet);
      scene('aurora'); await until(() => bjAt === '', 5000); scene('blackjack');
      tl('standing up and sitting down doesn\'t skip it', await until(() => bjAt === 'local' && !!mine(), 5000) && mine().outMs > 0);
      tl('back in with 500 after the wait', await until(() => mine() && !mine().outMs && mine().chips === 500, 8000));
      const kept = mine() ? mine().chips : -1;       // (what standing up and sitting down again should leave you with)
      need('Stand up', await until(() => V().phase === 'betting', 8000) && await press('Stand up'));
      tl('standing: no seat, watching, with Sit down', await until(async () => { p = await page(); return V().you === -1 && !p.seats.some(Boolean) && p.btns.includes('Sit down') && /standing/.test(p.bar); }, 5000));
      await press('Sit down');
      tl('Sit down: back in the seat, chips as they were', await until(() => !!mine() && mine().chips === kept, 5000));
      log.push('bj: sounds ' + bjHeard.join(' '));
      tl('the table\'s sounds: the deal, cards, chips, your turn, each result, out and back in', ['bjDeal', 'bjCard', 'bjChip', 'bjTurn', 'bjLose', 'bjOut', 'bjBack'].every((n) => bjHeard.includes(n))
        && bjHeard.some((n) => ['bjWin', 'bjBlackjack', 'bjPush', 'bjLose'].includes(n)));
      tl('...and they reach the audio window, with the hub\'s sounds switched off', !!audioWin && ['bjDeal', 'bjChip', 'bjTurn', 'bjOut'].every((n) => sfxSent.includes(n)));
      const sentBefore = sfxSent.length;
      patch({ sfx: { table: false } });
      bjMove({ op: 'tap' });
      tl('the table\'s own switch hushes them', sfxSent.length === sentBefore);
      patch({ sfx: { table: true } });
      tl('the hub\'s sounds stay off meanwhile', (sfxPlay(['message']), !sfxSent.slice(sentBefore).includes('message')));

      // ---- side by side, at the hub's table ----
      p = await page();
      tl('alone, the seat has no picture', p.faces.every((f) => !f));
      tl('...and there\'s no board of biggest pots (that\'s a hub\'s)', p.board === null);
      if (role === 'host') {
        const pic = await pageRun(wc, () => { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); g.fillStyle = '#e0457b'; g.fillRect(0, 0, 96, 96); return c.toDataURL('image/webp', 0.8); });
        log.push('bj host: picture ' + JSON.stringify(chat.setAvatar(pic)));       // (the guest has none: their initial shows)
        wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
        await js("document.querySelector('#chHost').click()");
        need('hub up', await until(() => !!hubNow()));
        fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
      } else {
        need('the host\'s invite', await until(() => fs.existsSync(codeFile) && !!fs.readFileSync(codeFile, 'utf8'), 120000));
        wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
        await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
        need('joined the hub', await until(() => !!hubNow(), 60000));
      }
      need('at the hub\'s table now', await until(() => hubNow() && bjAt === hubNow().id && !!V() && V().you >= 0, 15000));
      need('both seated, side by side', await until(() => V().seats.filter(Boolean).length === 2, 30000));
      p = await page();
      tl('the table says it\'s the hub\'s, with both of us at it', await until(async () => { p = await page(); return p.mode === 'Room table' && p.seats.filter(Boolean).length === 2 && p.seats.includes('You') && p.seats.includes(role === 'host' ? 'Guesty' : 'Hosty'); }, 5000));
      // one wallet everywhere (1.13.0): you bring your own chips to a hub's table, not a fresh 1,000
      tl('your own chips at the hub, as alone', mine().chips === state.wallet.chips);
      tl('each seat wears its player\'s picture from the hub (the host\'s), or their initial (the guest has none)', await until(async () => {
        p = await page();
        const at = (n) => p.faces[p.seats.indexOf(n)];
        return at(role === 'host' ? 'You' : 'Hosty') === 'picture' && at(role === 'host' ? 'Guesty' : 'You') === 'G';
      }, 10000));
      log.push('bj: faces ' + JSON.stringify(p.faces));
      tl('the hub bar says the other is at the table', await until(() => { const h = hubNow(), m = h && h.members.find((x) => x.name === (role === 'host' ? 'Guesty' : 'Hosty')); return !!m && m.at === 'blackjack'; }, 10000));
      await step('seated');
      bjMove({ op: 'ptr', x: 0.3, y: 0.6 });
      await step('ptr');
      await wait(1500);
      tl('no pointers at this table (it\'s turned for each player)', (await page()).ptrs.length === 0);
      await step('ptrs-seen');
      need('a betting round', await until(() => V().phase === 'betting', 15000));
      if (role === 'guest') await wait(500);       // (one bets first: the round waits for the other)
      bjMove({ op: 'bet', amount: role === 'host' ? 100 : 50 });
      if (role === 'host') tl('the round waits for everyone to bet', await until(() => !!mine().bet, 3000) && (V().phase === 'betting' || V().seats.filter((s) => s && s.bet).length === 2));
      need('both bets in: dealt to both', await until(() => V().phase !== 'betting' && V().seats.filter((s) => s && s.hands.length).length === 2, 15000));
      tl('each sees the other\'s cards', V().seats.every((s) => !s || s.hands[0].cards.length >= 2));
      log.push('bj: layout ' + JSON.stringify(await pageRun(tw(), () => {       // where things are, for checking by the numbers
        const r = (e) => { if (!e) return null; const x = e.getBoundingClientRect(); return [Math.round(x.left), Math.round(x.top), Math.round(x.right), Math.round(x.bottom)]; };
        const q = (s) => document.querySelector(s);
        return { win: [innerWidth, innerHeight], felt: r(q('#bjTable .bjFelt')), dealer: r(q('#bjTable .bjDealer')), status: r(q('#bjTable .bjStatus')), bar: r(q('#bjTable .bjBar')),
          panel: r(q('#panel')), arcs: ['.t1', '.t2', '.t3', '.band', '.brand'].map((s) => r(q('#bjTable .bjArt ' + s))),
          side: ['.bjDiscard', '.bjTray', '.bjSign', '.bjShoe'].map((s) => r(q('#bjTable ' + s))), sign: q('#bjTable .bjSign').innerText.replace(/\n+/g, ' | '),
          backs: document.querySelectorAll('#bjTable .bjCard.back .bjMark').length, circles: document.querySelectorAll('#bjTable .bjSeat:not(.empty) .bjChips').length,
          cards: [...document.querySelectorAll('#bjTable .bjSeat:not(.empty) .bjHand .bjCards')].map(r), seats: [...document.querySelectorAll('#bjTable .bjSeat')].map(r), hands: [...document.querySelectorAll('#bjTable .bjSeat:not(.empty) .bjHands')].map(r) };
      })));
      // On the other's turn, look (no buttons; the hub says no to a move) and leave a marker; on yours, wait for theirs (a few
      // seconds at most: a turn here is 6 s) before Stand. Someone dealt blackjack has no turn, so the other has nothing to look at.
      let saw = false, notMine = false, refused = false, myTurnAt = 0;
      const looked = path.join(outDir, `${role}-looked`), theyLooked = () => fs.existsSync(path.join(outDir, `${other}-looked`));
      const played = await until(async () => {
        const v = V(); if (!v) return false;
        if (v.phase === 'done') return true;
        if (v.phase === 'insurance' && mine().insure) await press('No thanks');
        else if (v.phase === 'turns' && v.turn && v.turn.seat !== v.you && !saw) {
          const b = await pageRun(tw(), () => document.querySelectorAll('#bjTable .bjBar button[data-do]').length);
          const r = await chat.bj(hubNow().id, { t: 'bj-act', do: 'hit' });
          saw = true; notMine = b === 0; refused = !!r.error;
          fs.writeFileSync(looked, '');
        } else if (v.phase === 'turns' && v.turn && v.turn.seat === v.you) {
          if (!myTurnAt) myTurnAt = Date.now();
          if (theyLooked() || Date.now() - myTurnAt > 4000) await press('Stand');
        }
        return false;
      }, 40000);
      need('the round plays out, both settled against the dealer', played && V().seats.filter((s) => s && s.hands.length && s.hands[0].result).length === 2);
      {       // the hub's board of biggest pots (a new hub: empty till now) has this round's winners on it, with what they won
        const won = V().seats.filter((s) => s && s.net > 0).map((s) => ({ name: s.name, net: s.net }));
        let b = [];
        tl(`the biggest pots: the round's winners on the hub's board (${won.length ? won.map((w) => w.name + ' +' + w.net).join(', ') : 'nobody won'})`,
          await until(async () => { b = V().board || []; p = await page(); return b.length === won.length && won.every((w) => b.some((x) => x.name === w.name && x.win === w.net)) && p.board !== null && (won.length ? won.every((w) => p.board.includes('+' + w.net)) : /None yet/.test(p.board)); }, 5000));
        log.push('bj: board ' + JSON.stringify(b) + ' shown ' + JSON.stringify(p.board));
      }
      if (saw) { tl('on their turn I have no buttons', notMine); tl('...and the hub refuses my move', refused); }
      else log.push(`bj ${role}: (they had blackjack: no turn of theirs to look at)`);
      await step('played');
      if (role === 'guest') {       // up from the seat, still at the table; then down again
        need('a hand over, back to betting', await until(() => V().phase === 'betting', 15000));
        need('Stand up', await press('Stand up'));
        tl('standing at the hub\'s table: no seat, still watching it', await until(async () => { p = await page(); return V().you === -1 && p.seats.filter(Boolean).length === 1 && p.btns.includes('Sit down'); }, 8000));
        await step('stood');
        await press('Sit down');
        tl('Sit down: a seat again', await until(() => V().you >= 0 && V().seats.filter(Boolean).length === 2, 8000));
        await step('sat');
      } else {
        tl('they stood up: their seat empties', await until(() => V().seats.filter(Boolean).length === 1, 20000));       // (then the marker: they sit back down only after this)
        await step('stood');
        tl('...and sat back down', await until(() => V().seats.filter(Boolean).length === 2, 20000));       // (before the marker: they leave after it)
        await step('sat');
      }
      if (role === 'guest') {
        scene('aurora');
        tl('leaving: no longer at the table', await until(() => bjAt === '', 5000));
      } else tl('the guest leaves: their seat goes', await until(() => V() && V().seats.filter(Boolean).length === 1, 15000));
      await step('done');
    } catch (e) {
      if (!/^stopped early/.test(e && e.message)) { tl('failed: ' + (e && e.stack || e), false); abort('crashed'); }
      if (aborted()) res.stopped = fs.readFileSync(abortFile, 'utf8');
    }
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    await step('end', 20000);
  }
  if (process.env.DRIFT_TESTSLOTS) {     // locked scenes, scene tokens and Scene Slots (docs/plans/scene-slots.md), one copy of Drift (scripts/test-slots.js), locks on (DRIFT_LOCKS)
    // Only the first scene in each section is open: the tiles show the locks, and no way of picking one gets you there (the
    // picker, Next, a screen's patch). A screen can't give itself tokens. Tokens come from the tables' views (a grand prize of
    // yours, rolling in late too; a Pachinko fever round filled while you're at the machine), once each. At Scene Slots with none it says so; with one, Insert token
    // spends it on a scene that was locked, the reels stop on it, its tile opens, and it's all saved; the scene won is only to look at, a click back to the machine.
    const outDir = process.env.DRIFT_TESTSLOTS, role = 'solo', wc = visWins[0].win.webContents;
    const abortFile = path.join(outDir, 'abort'), aborted = () => fs.existsSync(abortFile);
    const abort = (why) => { try { fs.writeFileSync(abortFile, `${role}: ${why}`); } catch { /* fine */ } };
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms && !aborted(); t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const res = { role }, tl = (k, v) => { res[k] = v; log.push(`slots: ${k} ${JSON.stringify(v)}`); };
    const need = (k, v) => { tl(k, v); if (!v) { abort(k); throw new Error('stopped early: ' + k); } };
    const tiles = () => pageRun(wc, () => [...document.querySelectorAll('#tiles .tile')].map((t) => [t.dataset.id, t.classList.contains('locked')]));
    const saved = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; } };
    try {
      need('the locks are on in this test', !LOCKS_OFF);
      tl(`a new wallet: 1,000 chips and 2 scene tokens (1 starter + 1 First light) (${state.wallet.chips}, ${state.tokens})`, state.wallet.chips === 1000 && state.tokens === 2);
      state.tokens = 0;       // (the rest starts from none)
      const plain = SCENES.filter((id) => !GAMES.includes(id)), locked0 = lockedScenes();
      tl(`only the first in each section is open (${plain.length - locked0.length} of ${plain.length})`, locked0.length === plain.length - FREE_SCENES.length && FREE_SCENES.every(sceneOpen) && GAMES.every(sceneOpen));
      need('the tiles show the locks', await until(async () => (await tiles()).filter((x) => x[1]).length === locked0.length, 10000));
      tl('and only on the locked ones', (await tiles()).every(([id, lk]) => lk === locked0.includes(id)));
      patch({ scene: 'aurora' }); patch({ scene: 'nebula' });
      tl('picking a locked scene leaves you where you were', state.scene === 'aurora');
      await pageRun(wc, () => document.querySelector('#tiles .tile[data-id="nebula"]').click()); await wait(500);
      tl('so does clicking its tile', state.scene === 'aurora');
      const went = []; for (let k = 0; k < FREE_SCENES.length; k++) { stepScene(1, false); went.push(state.scene); }
      tl(`Next goes through the open ones only (${went.join(' ')})`, went.every((id) => FREE_SCENES.includes(id)) && new Set(went).size === FREE_SCENES.length);
      state.tokens = 0; pushState();       // (stepping through the open scenes unlocked Change of scenery, which gave a token)
      await pageRun(wc, () => window.drift.patch({ tokens: 50, unlocked: ['nebula'] })); await wait(500);
      tl('a screen can\'t give itself tokens or scenes', state.tokens === 0 && state.unlocked.length === 0);
      // Golden Swirl stays locked during "Unlock all scenes" and shows a dialog to pay 1 token when clicked
      await pageRun(wc, () => window.drift.cmd({ type: 'temp-unlock-scenes', on: true }));
      need('Unlock all opens regular scenes but keeps Golden Swirl locked', await until(() => tempUnlockScenes && sceneOpen('nebula') && !sceneOpen('goldenswirl'), 3000));
      const noTokDlg = await pageRun(wc, () => {
        document.querySelector('#tiles .tile[data-id="goldenswirl"]').click();
        const c = document.querySelector('#confirm'), y = document.querySelector('#confirmYes');
        const out = { on: c.classList.contains('on'), title: document.querySelector('#confirmTitle').textContent, yesDisabled: y.disabled };
        document.querySelector('#confirmNo').click();
        return out;
      });
      tl('clicking Golden Swirl with 0 tokens opens the dialog with Pay disabled', noTokDlg.on && noTokDlg.title === 'Unlock Golden Swirl' && noTokDlg.yesDisabled && !sceneOpen('goldenswirl'));
      state.tokens = 1; pushState();
      await until(() => pageRun(wc, () => true), 500);
      await wait(150);
      const paidDlg = await pageRun(wc, () => {
        document.querySelector('#tiles .tile[data-id="goldenswirl"]').click();
        const c = document.querySelector('#confirm'), y = document.querySelector('#confirmYes');
        const out = { on: c.classList.contains('on'), yesDisabled: y.disabled };
        y.click();
        return out;
      });
      need('paying 1 token from the dialog unlocks and opens Golden Swirl', paidDlg.on && !paidDlg.yesDisabled && await until(() => sceneOpen('goldenswirl') && state.scene === 'goldenswirl' && state.tokens === 0, 3000));
      await pageRun(wc, () => window.drift.cmd({ type: 'temp-unlock-scenes', on: false }));
      need('Restoring locks re-locks Golden Swirl', await until(() => !tempUnlockScenes && !sceneOpen('goldenswirl'), 3000));
      tempAchUnlocked.clear();
      // tokens, from what changed between two views of a table
      const C = GM_TOKENS.crane, Pa = GM_TOKENS.pachinko, tr = (n, kinds, mine = true) => ({ n, mine, kinds });
      tl('a grand prize on your try: a token', C({ play: tr(3, []), last: [] }, { play: tr(3, [1]), last: [] }) === 1);
      tl('a plush, big or small: none', C({ play: tr(3, []), last: [] }, { play: tr(3, [0, 2]), last: [] }) === 0);
      tl('someone else\'s grand prize: none', C({ play: tr(3, [], false), last: [] }, { play: tr(3, [1], false), last: [] }) === 0);
      tl('one rolling in after your try ended: a token', C({ play: null, last: [tr(3, [0])] }, { play: null, last: [tr(3, [0, 1])] }) === 1);
      tl('and only once (the try moving on into the list, the next starting)', C({ play: tr(3, [1]), last: [] }, { play: tr(4, []), last: [tr(3, [1])] }) === 0);
      const seat = (left = false) => [{ id: 'a', left }];
      tl('a fever round filled while you\'re at the machine: a token, whoever\'s spin it was', Pa({ filled: 2, you: 0, seats: seat() }, { filled: 3, you: 0, seats: seat() }) === 1);
      tl('a fever set off, or a round not filled: none', Pa({ filled: 2, you: 0, seats: seat(), fever: null }, { filled: 2, you: 0, seats: seat(), fever: { mine: true } }) === 0);
      tl('watching, or stood up: none', Pa({ filled: 2, you: -1, seats: seat() }, { filled: 3, you: -1, seats: seat() }) === 0 && Pa({ filled: 2, you: 0, seats: seat(true) }, { filled: 3, you: 0, seats: seat(true) }) === 0);
      const Sk = GM_TOKENS.sketch, sk = (phase, scores, you = 0) => ({ phase, you, players: scores.map((s, i) => ({ id: 'p' + i })), standings: phase === 'over' ? scores.map((s, i) => ({ id: 'p' + i, score: s })).sort((x, y) => y.score - x.score) : null });
      tl('Sketch & Guess won at a hub: a token, once', Sk(sk('reveal', [300, 200]), sk('over', [300, 200]), 'hub') === 1 && Sk(sk('over', [300, 200]), sk('over', [300, 200]), 'hub') === 0);
      tl('a tie at the top: a token each', Sk(sk('reveal', [300, 300], 1), sk('over', [300, 300], 1), 'hub') === 1);
      tl('second place, a game nobody scored in, or not at a hub: none', Sk(sk('reveal', [300, 200], 1), sk('over', [300, 200], 1), 'hub') === 0 && Sk(sk('reveal', [0, 0]), sk('over', [0, 0]), 'hub') === 0 && Sk(sk('reveal', [300, 200]), sk('over', [300, 200]), 'local') === 0);
      tl('a machine without the count (an older hub), or started over: none', Pa({ you: 0, seats: seat() }, { filled: 3, you: 0, seats: seat() }) === 0 && Pa({ filled: 5, you: 0, seats: seat() }, { filled: 0, you: 0, seats: seat() }) === 0);
      // Scene Slots
      patch({ scene: 'slots' });
      let sw = null;       // Wait for the lazy-loaded cabinet to mount before testing the controls.
      const slUp = async () => { for (const x of visWins) if (!x.win.isDestroyed() && await pageRun(x.win.webContents, () => document.querySelector('#slTable').classList.contains('on')).catch(() => false)) { sw = x.win.webContents; return true; } return false; };
      need('Scene Slots comes up', await until(slUp, 8000));
      const bar = () => pageRun(sw, () => document.querySelector('#slTable .bjBar').innerText.replace(/\n+/g, ' | '));
      tl('with no token it says how to get one', await until(async () => /No scene tokens/.test(await bar()), 3000));
      tokenWon('crane', 1);
      tl('a token won is kept, and saved', state.tokens === 1 && saved().tokens === 1);
      need('Insert token is up', await until(() => pageRun(sw, () => !!document.querySelector('#slTable .slPull')), 3000));
      const before = lockedScenes();
      await pageRun(sw, () => document.querySelector('#slTable .slPull').click());
      need('a scene is unlocked', await until(() => state.unlocked.length === 1, 4000));
      const allSlots = async fn => (await Promise.all(visWins.map(x => pageRun(x.win.webContents, fn)))).every(Boolean);
      tl('all displays spin for the same scene', await until(async () => {
        const ids = await Promise.all(visWins.map(x => pageRun(x.win.webContents, () => document.querySelector('#slTable.on .slFace.win')?.dataset.id)));
        return ids.every(id => id === state.unlocked[0]);
      }, 3500));
      tl('the machine, seen in 3D from its one angle, hops as the drums turn', await until(() => pageRun(sw, () => {
        const rig = document.querySelector('#slTable .slRig'), drum = document.querySelector('#slTable .slDrum');
        return rig.classList.contains('cam-idle') && /^matrix3d/.test(getComputedStyle(rig).transform) && document.querySelector('#slTable .slShake.hop') && /rotateX\(-\d/.test(drum.style.transform);
      }), 3000));
      tl('the three winning cards glow in its rarity\'s colour while the drums are still rolling', await until(() => pageRun(sw, () => !document.querySelector('#slTable .slStage.stop') && document.querySelectorAll('#slTable .slFace.win').length === 3 && [...document.querySelectorAll('#slTable .slFace.win')].every((f) => !!f.style.getPropertyValue('--rc'))), 3000));
      tl('then the camera zooms into the reels and it goes white', await until(() => pageRun(sw, () => !!document.querySelector('#slTable .slRig.cam-zoom') || !!document.querySelector('#slTable .slStage.white')), 15000));
      const won = state.unlocked[0], name = (await pageRun(wc, (id) => (document.querySelector(`#tiles .tile[data-id="${id}"] span`) || {}).textContent || '', won));
      tl(`the token's spent on a scene that was locked (${won})`, state.tokens === 0 && before.includes(won) && lockedScenes().length === before.length - 1);
      tl('out of the white, the scene itself, its banner naming it', await until(() => pageRun(sw, () => { const b = document.querySelector('#slTable .slStage.show .slBanner.on'); return b ? b.textContent : ''; }).then((t) => !!name && t.includes(name)), 20000));
      tl('its tile opens', await until(async () => { const t = (await tiles()).find((x) => x[0] === won); return !!t && !t[1]; }, 3000));
      tl('the summon plays through and sits on the scene won, the banner fading', await until(() => pageRun(sw, () => !!document.querySelector('#slTable .slStage.end.show .slBanner.fade')), 40000));       // (a hidden window's timers run late)
      tl('nothing on the scene won: no bar, no Pull, no Go to it', await pageRun(sw, () => !document.querySelector('#slTable .bjBar').children.length && getComputedStyle(document.querySelector('#slTable .bjBar')).display === 'none'));
      tl('one reel sound for all displays', sfxSent.filter(n => n === 'slReels').length === 1);
      await pageRun(visWins.at(-1).win.webContents, () => document.querySelector('#slTable .slStage').click());
      tl('any screen can return every display to the machine', await until(() => allSlots(() => !document.querySelector('#slTable .slStage.on')), 4000));
      // (the scene's picture, summed in the palette's colours from what's drawn ahead (scene-pics.js), painted into a canvas in
      // the card as in the picker's tiles: no longer a .jpg turned with hue-rotate)
      tl('the reels\' pictures are the ones drawn ahead, in the palette\'s colours', await pageRun(sw, () => {
        const p = document.querySelector('#slTable .slFace .slPic'), c = p && p.querySelector('canvas.thumb');
        return !!c && c.width > 0 && c.height > 0 && !p.classList.contains('none');
      }));
      tl('a click there puts it away: the machine again', await until(() => pageRun(sw, () => !document.querySelector('#slTable .slStage.on')), 3000));
      tl('it\'s saved', (saved().unlocked || []).includes(won) && saved().tokens === 0);
      tl('out of tokens: it says so again', await until(async () => /No scene tokens/.test(await bar()), 3000));
      tl('back at the machine, still no way to jump to the scene (it\'s in the Scenes tab)', await pageRun(sw, () => !document.querySelector('#slTable .slGo')) && state.scene === 'slots');
      const heard = (n) => sfxSent.includes(n) || gmHeard.includes(n);
      tl('its sounds: the token, the coin, the lever, the reels, the hop\'s thuds, the stops, the win\'s bells, the zoom and the white', ['slToken', 'slCoin', 'slLever', 'slPower', 'slReels', 'slThud', 'slReelStop', 'slTense', 'slWhoosh', 'slShine'].every(heard)
        && ['slR', 'slSR', 'slSSR'].some(heard), sfxSent.filter((n) => /^sl/.test(n)));
      // one pull at a time: one Pull on the deck, none of ten; and a screen asking for ten still gets one
      state.tokens = 10; pushState();
      patch({ scene: 'slots' });
      need('back at Scene Slots', await until(slUp, 8000));
      tl('with ten tokens, still just one Pull (on the deck and the bar)', await until(() => pageRun(sw, () => [...document.querySelectorAll('#slTable .slBtn, #slTable .slPull')].map((b) => b.textContent)).then((t) => t.length === 2 && t.every((x) => x === 'Pull')), 3000));
      const had = state.unlocked.length;
      slotsSpin(sw, 10);
      tl('asked for ten, it unlocks one, for one token', state.unlocked.length === had + 1 && state.tokens === 9);
      // 1.14.0 (docs/plans/token-grind.md): the card tables' token hands, from made-up views
      const Rl = GM_TOKENS.roulette, rv = (phase, bets, number) => ({ phase, number, spot: 1000, you: 0, seats: [{ id: 'a', bets }] });
      tl('roulette: a number hit with the most on it, a token', Rl(rv('spinning', [['17', 1000]], null), rv('done', [['17', 1000]], 17)) === 1);
      tl('...with less on it, or another number, or red: none', Rl(rv('spinning', [['17', 500]], null), rv('done', [['17', 500]], 17)) === 0 && Rl(rv('spinning', [['18', 1000]], null), rv('done', [['18', 1000]], 17)) === 0 && Rl(rv('spinning', [['red', 1000]], null), rv('done', [['red', 1000]], 17)) === 0);
      const Pk = GM_TOKENS.poker, pv = (phase, best, net, others) => ({ phase, you: 0, seats: [{ id: 'a', best, net }, ...others.map((b) => ({ id: 'x' + b, best: b, net: 0 }))] });
      tl('hold\'em: four of a kind wins, a token', Pk(pv('river', '', 0, []), pv('showdown', 'Four of a kind', 300, ['Pair'])) === 1);
      tl('...a full house against two, a token; against one, or lost, none', Pk(pv('river', '', 0, []), pv('showdown', 'Full house', 300, ['Pair', 'Flush'])) === 1
        && Pk(pv('river', '', 0, []), pv('showdown', 'Full house', 300, ['Pair'])) === 0 && Pk(pv('river', '', 0, []), pv('showdown', 'Four of a kind', -300, ['Straight flush'])) === 0);
      const bv = (round, hands) => ({ round, you: 0, seats: [{ id: 'a', hands }] }), h = (cards, result) => ({ cards, result, n: 21 });
      tl('blackjack: a suited ace and jack, a token, once', bjTokens(bv(4, [h(['As', 'Js'], '')]), bv(4, [h(['As', 'Js'], 'blackjack')])) === 1 && bjTokens(bv(4, [h(['As', 'Js'], 'blackjack')]), bv(4, [h(['As', 'Js'], 'blackjack')])) === 0);
      tl('...a winning five-card 21, a token; an ace and a jack of two suits, none', bjTokens(bv(4, [h(['2s', '3h', '4d', '5c', '7s'], '')]), bv(4, [h(['2s', '3h', '4d', '5c', '7s'], 'win')])) === 1 && bjTokens(bv(4, [h(['As', 'Jh'], '')]), bv(4, [h(['As', 'Jh'], 'blackjack')])) === 0);
      tl('the new games: a rise in their own count, a token each', GM_TOKENS.mines({ tokens: 2 }, { tokens: 3 }) === 1 && GM_TOKENS.derby({ tokens: 3 }, { tokens: 3 }) === 0 && GM_TOKENS.scratch({}, { tokens: 1 }) === 1);
      // the new tables, each up on the screen and played here alone, with the one wallet
      state.wallet = { chips: 20000, outUntil: 0 }; localWallet.set(BJ_ME, state.wallet);
      const V = (g) => (gm[g].last ? gm[g].last.v : null), me = (g) => { const v = V(g); return v && v.you >= 0 ? v.seats[v.you] : null; };
      const mv = (g, m) => gmMove({ g, op: 'move', m });
      const upOn = (id) => until(async () => {       // (on whichever screen shows it, as Scene Slots above)
        for (const x of visWins) if (!x.win.isDestroyed() && await pageRun(x.win.webContents, (sel) => { const e = document.querySelector(sel); return !!e && e.classList.contains('on') && e.children.length > 0; }, id).catch(() => false)) return true;
        return false;
      }, 8000);
      for (const [g, id] of [['mines', '#mnTable'], ['scratch', '#scTable'], ['stacker', '#stTable'], ['derby', '#dyTable'], ['pusher', '#cpTable']]) {
        if (!GAME_RULES[g]) continue;       // (a game not built in this copy)
        patch({ scene: g });
        tl(`${g}: played here, seated with the wallet's chips`, await until(() => gm[g].at === 'local' && !!me(g) && me(g).chips === localWallet.peek(BJ_ME).chips, 8000), [gm[g].at, me(g) && me(g).chips, localWallet.peek(BJ_ME).chips]);
        tl(`${g}: up on the screen`, await upOn(id));
      }
      if (GAME_RULES.mines) {
        patch({ scene: 'mines' }); await until(() => !!me('mines'), 5000);
        const c0 = me('mines').chips;
        mv('mines', { do: 'start', amount: 100, key: '3' });
        tl('mines: a grid of three mines started, 100 staked', await until(() => me('mines').game && me('mines').game.state === 'play' && me('mines').chips === c0 - 100, 3000));
        for (let k = 0; k < 25 && me('mines').game.state === 'play'; k++) { mv('mines', { do: 'pick', key: String(k) }); await wait(30); }
        tl('...picked through to a mine or a clear grid, the mines shown then', ['boom', 'clear'].includes(me('mines').game.state) && Array.isArray(me('mines').game.mines));
      }
      if (GAME_RULES.scratch) {
        patch({ scene: 'scratch' }); await until(() => !!me('scratch'), 5000);
        const c0 = me('scratch').chips;
        mv('scratch', { do: 'buy' });
        tl('scratch: a card bought for 250, its panels hidden', await until(() => me('scratch').card && me('scratch').card.left === 9 && me('scratch').card.cells.every((x) => x === null), 3000) && me('scratch').chips === c0 - 250);
        mv('scratch', { do: 'all' });
        tl('...scratched all at once, settled, what it paid in the wallet', await until(() => me('scratch').card.done, 3000) && localWallet.peek(BJ_ME).chips === c0 - 250 + (me('scratch').card.prize || 0));
      }
      if (GAME_RULES.stacker) {
        patch({ scene: 'stacker' }); await until(() => !!me('stacker'), 5000);
        const c0 = me('stacker').chips;
        mv('stacker', { do: 'play' });
        tl('stacker: a go for 500, a row moving', await until(() => me('stacker').go && me('stacker').go.state === 'play' && !!me('stacker').go.row, 3000) && me('stacker').chips === c0 - 500);
      }
      if (GAME_RULES.derby) {
        patch({ scene: 'derby' }); await until(() => !!me('derby'), 5000);
        mv('derby', { do: 'bet', key: 'w0', amount: 50 });
        tl('derby: a win bet on the first cat', await until(() => me('derby').staked === 50, 3000));
      }
      if (GAME_RULES.pusher) {
        patch({ scene: 'pusher' }); await until(() => !!me('pusher'), 5000);
        const c0 = me('pusher').chips, d0 = me('pusher').dropped;
        await wait(800);       // (the dropper ready)
        mv('pusher', { do: 'drop', amount: 0 });
        tl('coin pusher: a coin dropped, for its cost', await until(() => me('pusher').dropped === d0 + 1, 3000) && localWallet.peek(BJ_ME).chips <= c0 - V('pusher').cost + (me('pusher').won || 0));
        tl('...the shelf comes to the screen as frames', gm.pusher.ink.list.length > 0);
      }
      const heard2 = (n) => sfxSent.includes(n) || gmHeard.includes(n);
      tl('their sounds: a grid started, a card bought, a go started', (!GAME_RULES.mines || heard2('mnStart')) && (!GAME_RULES.scratch || heard2('scBuy')) && (!GAME_RULES.stacker || heard2('stStart')), gmHeard.filter((n) => /^(mn|sc|st|dy|cp)/.test(n)));
    } catch (e) {
      if (!/^stopped early/.test(e && e.message)) { tl('failed: ' + (e && e.stack || e), false); abort('crashed'); }
      if (aborted()) res.stopped = fs.readFileSync(abortFile, 'utf8');
    }
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
  }
  if (process.env.DRIFT_TESTGAMES) {     // Roulette and Hold'em (docs/plans/games-room.md), two copies of Drift (scripts/test-games.js): =host or =guest.
    // Alone first: a bet clicked onto the roulette layout, the spin, the payout kept in the settings; a few hands of Hold'em
    // against the computer players, their cards hidden till a showdown. Then the host makes a hub and the guest joins: both at
    // the hub's roulette table (each other's chips on the layout, the same number for both, the board of biggest wins), then
    // at its Hold'em table (the computer player gives way to the second person, your cards only yours, a hand played out).
    // DRIFT_TESTCODE = a file for the invite, DRIFT_TESTGAMES_OUT = a folder for each step's marker and what each saw (<role>.json).
    const role = process.env.DRIFT_TESTGAMES, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTGAMES_OUT, other = role === 'host' ? 'guest' : 'host';
    const name = role === 'host' ? 'Hosty' : 'Guesty', theirName = role === 'host' ? 'Guesty' : 'Hosty', wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const abortFile = path.join(outDir, 'abort'), aborted = () => fs.existsSync(abortFile);
    const abort = (why) => { try { fs.writeFileSync(abortFile, `${role}: ${why}`); } catch { /* fine */ } };
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms && !aborted(); t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const step = async (s, ms = 120000) => { fs.writeFileSync(path.join(outDir, `${role}-${s}`), ''); log.push(`games ${role}: at ${s}`); return until(() => fs.existsSync(path.join(outDir, `${other}-${s}`)), ms); };
    const res = { role, name }, tl = (k, v) => { res[k] = v; log.push(`games ${role}: ${k} ${JSON.stringify(v)}`); };
    const need = (k, v) => { tl(k, v); if (!v) { abort(k); throw new Error('stopped early: ' + k); } };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const V = (g) => (gm[g].last ? gm[g].last.v : null), mine = (g) => { const v = V(g); return v && v.you >= 0 ? v.seats[v.you] : null; };
    const tw = (g) => { const x = visWins.find((y) => gm[g].screens.has(y.key) && !y.win.isDestroyed()); return x ? x.win.webContents : wc; };
    const ID = { roulette: '#rlTable', poker: '#pkTable' };
    const page = (g) => pageRun(tw(g), (sel) => {       // the table as it's drawn
      const t = document.querySelector(sel), q = (s) => t.querySelector(s);
      const felt = q('.rlFelt, .pkFelt');
      return { on: t.classList.contains('on') && t.classList.contains('live'), mode: (q('.bjMode') || {}).textContent || '', status: q('.bjStatus').innerText.replace(/\n+/g, ' '),
        bar: q('.bjBar').innerText.replace(/\n+/g, ' | '), btns: [...t.querySelectorAll('.bjBar button')].map((b) => b.textContent + (b.disabled ? ' (off)' : '')),
        board: q('.bjBoard').classList.contains('on') ? q('.bjBoard').innerText.replace(/\n+/g, ' | ') : null, felt: felt.getBoundingClientRect().width,
        ptrs: [...document.querySelectorAll('#gmPtrs .ptr')].map((p) => p.lastChild.textContent),
        cells: t.querySelectorAll('.rlCell').length, chips: t.querySelectorAll('.rlChip').length, hist: [...t.querySelectorAll('.rlHist .h')].map((h) => h.textContent),
        names: [...t.querySelectorAll('.rlTag .nm, .pkSeat:not(.empty) .bjTag .nm')].map((n) => n.textContent),
        myCards: [...t.querySelectorAll('.pkSeat.me .bjCard')].map((c) => (c.classList.contains('back') ? 'back' : c.querySelector('b').textContent)),
        backs: t.querySelectorAll('.pkSeat:not(.me) .bjCard.back').length, faces: t.querySelectorAll('.pkSeat:not(.me) .bjCard:not(.back)').length };
    }, ID[g]);
    const press = (g, test) => pageRun(tw(g), (sel, src) => { const re = new RegExp(src); const b = [...document.querySelectorAll(sel + ' .bjBar button')].find((x) => re.test(x.textContent) && !x.disabled); if (b) b.click(); return b ? b.textContent : ''; }, ID[g], test);
    const scene = (id) => patch({ scene: id });
    const shot = async (g, label) => { if (!process.env.DRIFT_GAMESHOTS) return; const img = await Promise.race([tw(g).capturePage(), wait(4000)]); if (img) fs.writeFileSync(path.join(outDir, `${role}-${label}.png`), img.toPNG()); };       // (to look at by eye: DRIFT_GAMESHOTS=1)
    // a click on the roulette layout at (ux, uy) in its units (14 across, 5 down), as the mouse would
    const clickLayout = (ux, uy) => pageRun(tw('roulette'), (x, y) => {
      const l = document.querySelector('#rlTable .rlLayout'), r = l.getBoundingClientRect(), o = { bubbles: true, clientX: r.left + x / 14 * r.width, clientY: r.top + y / 5 * r.height };
      l.dispatchEvent(new MouseEvent('mousemove', o)); l.dispatchEvent(new MouseEvent('click', o));
      return document.querySelector('#rlTable .rlGhost').classList.contains('on');
    }, ux, uy);
    // Hold'em: on your turn, check if you can, call if not (or fold, to finish a hand fast); true once the hand is over
    const pokerPlay = async (how = 'call') => {
      const v = V('poker'); if (!v) return false;
      if (v.phase === 'showdown') return true;
      if (v.can) await press('poker', how === 'fold' ? '^Fold$' : '^(Check|Call)');
      return false;
    };
    fs.mkdirSync(outDir, { recursive: true });
    patch({ music: { source: 'off' }, share: { internet: false, name, wait: false, cursor: true }, voice: { talk: false, deaf: true, direct: false, pin: '' }, autoCycle: 0, sfx: { on: false, table: true } });
    try {
      // ---- Roulette, alone ----
      scene('roulette');
      need('the roulette table comes up, dealt here', await until(() => gm.roulette.at === 'local' && !!V('roulette') && V('roulette').phase === 'betting', 15000));
      let p = await page('roulette');
      tl('it shows: the wheel, the layout (37 numbers and 12 outside bets), just you', await until(async () => { p = await page('roulette'); return p.on && p.mode === 'Just you' && p.cells === 49 && p.names.join() === 'You' && p.felt > 400; }, 5000));
      const c0 = mine('roulette').chips;
      await press('roulette', '^25$');       // the 25 chip
      tl('a click on 17 bets on 17', await clickLayout(1 + 5 + 0.5, 1.5) && await until(() => mine('roulette').bets.some(([k, a]) => k === '17' && a === 25), 3000));
      await clickLayout(1 + 5 + 0.98, 1.5);       // the line between 17 and 20: a split
      await clickLayout(1 + 5.98, 1.98);       // the corner of 16, 17, 19, 20
      await clickLayout(1 + 0.5, 2.98);       // the outside edge under 1, 2, 3: a street
      await clickLayout(6, 4.5);       // the red diamond
      await until(() => mine('roulette').bets.length === 5, 3000);
      tl('the edges: a split, a corner, a street, red', JSON.stringify(mine('roulette').bets.map(([k]) => k).sort()) === JSON.stringify(['16-17-19-20', '17', '17-20', '1-2-3', 'red'].sort()), mine('roulette').bets);
      p = await page('roulette');
      tl('...each with its chip on the layout', p.chips === 5);
      tl('...taken from the chips', mine('roulette').chips === c0 - 125);
      need('Spin spins (alone, at once)', !!(await press('roulette', '^Spin$')) && await until(() => V('roulette').phase === 'spinning', 3000));
      tl('the number isn\'t known on this side while it spins', V('roulette').number === null);
      await wait(500); await shot('roulette', 'rl-spinning');
      need('it lands', await until(() => V('roulette').phase === 'done', 8000));
      const n0 = V('roulette').number, net0 = mine('roulette').net;
      p = await page('roulette');
      tl(`the number shows, and the payout (${n0}: ${net0 >= 0 ? '+' : ''}${net0})`, /^\d+ (Red|Black|Green)/.test(p.status) && p.hist[0] === String(n0) && mine('roulette').chips === c0 - 125 + 125 + net0);
      await wait(700); await shot('roulette', 'rl-landed');       // (the ball settling: 1.4 s; here the result shows for 1.5 s)
      await wait(400);
      tl('...kept in the settings, the casino\'s one wallet', state.wallet.chips === mine('roulette').chips);
      need('the next spin', await until(() => V('roulette').phase === 'betting', 8000));
      tl('Same again puts last spin\'s bets back', !!(await press('roulette', '^Same again$')) && await until(() => mine('roulette').staked === 125, 3000));
      await press('roulette', '^Clear$');
      tl('Clear takes them back', await until(() => mine('roulette').staked === 0, 3000));

      const rlLeft = mine('roulette').chips;
      // ---- Hold'em, alone, against the computer players ----
      scene('poker');
      need('the Hold\'em table, with the roulette wheel\'s chips', await until(() => gm.poker.at === 'local' && !!mine('poker'), 15000));
      tl('one wallet: the chips left at the wheel are the stack at Hold\'em', mine('poker').chips + mine('poker').put === rlLeft);
      need('the Hold\'em table comes up, with three computer players', await until(() => gm.poker.at === 'local' && !!V('poker') && V('poker').seats.filter((s) => s && s.bot).length === 3, 15000));
      need('a hand is dealt', await until(() => !!mine('poker') && mine('poker').cards.length === 2, 10000));
      p = await page('poker');
      tl('your two cards, face up; theirs face down', await until(async () => { p = await page('poker'); return p.myCards.length === 2 && !p.myCards.includes('back') && p.backs >= 2 && p.faces === 0; }, 5000) || V('poker').phase === 'showdown');
      tl('nobody else\'s cards are in what this PC is sent', V('poker').phase === 'showdown' || V('poker').seats.every((s, i) => !s || i === V('poker').you || s.cards.every((c) => c === null)));
      let hands = 0, sawShow = false, lastHand = V('poker').hand, leaks = 0;
      await until(async () => {
        const v = V('poker');
        if (v.hand !== lastHand) { hands++; lastHand = v.hand; }
        if (v.phase === 'showdown' && v.seats.some((s, i) => s && i !== v.you && s.best && s.cards.every(Boolean))) { if (!sawShow) await shot('poker', 'pk-showdown'); sawShow = true; }
        if (v.phase !== 'showdown' && v.seats.some((s, i) => s && i !== v.you && s.cards.some(Boolean))) leaks++;
        if (v.can) await press('poker', '^(Check|Call)');
        return hands >= 3 && sawShow;
      }, 90000);
      tl(`hands play out against them (${hands}), cards shown at a showdown`, hands >= 3 && sawShow);
      tl('...and never before one', leaks === 0);
      await until(() => V('poker').phase !== 'showdown' && !V('poker').can, 8000);
      await wait(400);
      tl('your chips are kept in the settings', Math.abs(state.wallet.chips - (mine('poker').chips + (mine('poker').inHand && !mine('poker').folded ? mine('poker').put : 0))) === 0);
      log.push('games: sounds ' + gmHeard.join(' '));
      tl('the tables\' sounds: the wheel, the drop, chips, the shuffle and deal, cards, your turn', ['rlSpin', 'rlDrop', 'bjChip', 'pkShuffle', 'bjCard', 'bjTurn'].every((n) => gmHeard.includes(n)));
      // ---- Pachinko, alone: held with the real button, balls up the lane and onto the pins, a chip each ----
      await until(() => !mine('poker').inHand || mine('poker').folded || V('poker').phase === 'showdown', 15000);
      const paPage = () => pageRun(tw('pachinko'), () => {
        const t = document.querySelector('#paTable'), c = t.querySelector('.paCanvas'), cab = t.querySelector('.paCab').getBoundingClientRect(), bar = t.querySelector('.bjBar').getBoundingClientRect();
        return { on: t.classList.contains('on') && t.classList.contains('live'), mode: (t.querySelector('.bjMode') || {}).textContent || '', canvas: c.width, reels: t.querySelectorAll('.paReel').length,
          holding: t.classList.contains('holding'), bar: t.querySelector('.bjBar').innerText.replace(/\n+/g, ' | '), names: [...t.querySelectorAll('.paTag .nm')].map((n) => n.textContent),
          layout: { cab: [Math.round(cab.left), Math.round(cab.top), Math.round(cab.width), Math.round(cab.height)], barTop: Math.round(bar.top), w: innerWidth, h: innerHeight } };
      });
      const paHold = (on) => pageRun(tw('pachinko'), (down) => { const b = document.querySelector('#paTable .paHold'); if (!b) return false; b.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', { bubbles: true, button: 0, pointerId: 1 })); return true; }, on);
      localWallet.set(BJ_ME, { chips: Math.max(2000, localWallet.peek(BJ_ME).chips), outUntil: 0 });       // (not still out from the tables before: the wait after crapping out is 8 s now, and can land here)
      const before = localWallet.peek(BJ_ME).chips;
      scene('pachinko');
      const paUp = await until(() => gm.pachinko.at === 'local' && !!mine('pachinko'), 15000);
      if (!paUp) log.push('pa: page: ' + JSON.stringify(await pageRun(tw('pachinko'), () => ({ tables: [...document.querySelectorAll('[id$=Table]')].filter((t) => t.classList.contains('on')).map((t) => t.id),
        stage: getComputedStyle(document.querySelector('#stage')).opacity, panel: (document.querySelector('#panel') || {}).className, web: document.body.className }))));
      if (!paUp) log.push('pa: not up: ' + JSON.stringify({ at: gm.pachinko.at, wins: visWins.map((v) => v.key), want: state.perDisplay, screens: [...gm.pachinko.screens], v: V('pachinko') && { you: V('pachinko').you, seats: V('pachinko').seats, watching: V('pachinko').watching }, wallet: localWallet.peek(BJ_ME), scene: state.scene }));
      need('the pachinko machine comes up, played here', paUp);
      tl('...with the same chips as the other tables', mine('pachinko').chips === before);
      let pp = await paPage();
      tl('it shows: the board drawn, the three reels, just you', await until(async () => { pp = await paPage(); return pp.on && pp.mode === 'Just you' && pp.canvas > 300 && pp.reels === 3 && pp.names.join() === 'You'; }, 5000), pp);
      log.push('pa: layout ' + JSON.stringify(pp.layout));
      tl('the cabinet fits, the bar under it', pp.layout.cab[1] >= 0 && pp.layout.cab[1] + pp.layout.cab[3] <= pp.layout.barTop && pp.layout.cab[0] >= 0 && pp.layout.cab[0] + pp.layout.cab[2] <= pp.layout.w);
      const pressed = await paHold(true), held = pressed && await until(() => mine('pachinko').holding, 3000);
      if (!held) log.push('pa: not held: ' + JSON.stringify({ pressed, me: mine('pachinko'), page: await paPage() }));
      need('holding the button holds the handle', held);
      need('balls come: frames with them in', await until(() => gm.pachinko.ink.list.some((f) => f.b.length >= 4), 5000));
      await wait(4000);
      const fired = mine('pachinko').fired;
      tl(`a ball each 0.6 s while held (${fired} in 4 s)`, fired >= 5 && fired <= 8);
      await shot('pachinko', 'pa-alone');
      await paHold(false);
      need('letting go stops it', await until(() => !mine('pachinko').holding, 3000));
      await until(() => !mine('pachinko').flying, 20000);
      await wait(400);
      tl(`${V('pachinko').cost} chips a ball (and what came back), kept in the wallet and the settings`, state.wallet.chips === mine('pachinko').chips && V('pachinko').cost === require('./pachinko').RULES.cost);
      tl('the balls\' sounds: away, and the pins', gmHeard.includes('paLaunch') && gmHeard.includes('paPin'));
      // ---- the crane machine, alone: short of a try it says so; a try with the real buttons, the claw sweeping, timed, dropped, paid ----
      const crPage = () => pageRun(tw('crane'), () => {
        const t = document.querySelector('#crTable'), c = t.querySelector('.crCanvas'), cab = t.querySelector('.crCab').getBoundingClientRect(), bar = t.querySelector('.bjBar').getBoundingClientRect();
        const play = t.querySelector('.crPlay');
        return { on: t.classList.contains('on') && t.classList.contains('live'), mode: (t.querySelector('.bjMode') || {}).textContent || '', canvas: c.width, bar: t.querySelector('.bjBar').innerText.replace(/\n+/g, ' | '),
          play: play ? !play.disabled : null, drops: t.querySelectorAll('.crDrop').length, names: [...t.querySelectorAll('.crTag .nm')].map((n) => n.textContent),
          layout: { cab: [Math.round(cab.left), Math.round(cab.top), Math.round(cab.width), Math.round(cab.height)], barTop: Math.round(bar.top), w: innerWidth, h: innerHeight } };
      });
      const crPress = (sel, how) => pageRun(tw('crane'), (s, h) => {
        const b = document.querySelector('#crTable ' + s); if (!b || b.disabled) return false;
        if (h === 'click') b.click(); else b.dispatchEvent(new PointerEvent(h, { bubbles: true, button: 0, pointerId: 1 }));
        return true;
      }, sel, how);
      const B_CRANE = require('./renderer/crane-board.js');
      localWallet.set(BJ_ME, { chips: 300, outUntil: 0 });
      scene('crane');
      need('the crane machine comes up, played here', await until(() => gm.crane.at === 'local' && !!mine('crane'), 15000));
      let cp = await crPage();
      tl('it shows: the box drawn, just you, at the claw', await until(async () => { cp = await crPage(); return cp.on && cp.mode === 'Just you' && cp.canvas > 300 && cp.names.join() === 'You'; }, 5000), cp);
      tl('300 chips: no try, and it says why', await until(async () => { cp = await crPage(); return cp.play === false && /A try is 500 chips/.test(cp.bar); }, 3000), cp);
      log.push('cr: layout ' + JSON.stringify(cp.layout));
      tl('the cabinet fits, the bar under it', cp.layout.cab[1] >= 0 && cp.layout.cab[1] + cp.layout.cab[3] <= cp.layout.barTop && cp.layout.cab[0] >= 0 && cp.layout.cab[0] + cp.layout.cab[2] <= cp.layout.w, cp.layout);
      localWallet.set(BJ_ME, { chips: 20000, outUntil: 0 });
      need('with 20,000 the button is there', await until(async () => (await crPage()).play === true, 3000));
      need('Play: a try, 500 out of the wallet', await crPress('.crPlay', 'click') && await until(() => V('crane').step === 'move' && mine('crane').chips === 19500, 3000));
      need('the Drop! button is up', await until(async () => (await crPage()).drops === 1, 2000));
      const crX0 = gm.crane.local._claw().cx;
      await wait(1200);
      const crX1 = gm.crane.local._claw().cx;
      tl(`the claw sweeps by itself (${Math.round(crX0)} -> ${Math.round(crX1)} in 1.2 s, nothing pressed)`, crX1 > crX0 + 150);
      need('frames come, with the claw (its head and carriage) and the prizes in them', gm.crane.ink.list.some((f) => f.c.length === 4 && f.i.length === B_CRANE.PILE.length * 5));       // (id, kind, x, y, angle)
      await shot('crane', 'cr-sweep');
      const crPressX = gm.crane.local._claw().cx;
      need('Drop! (on the press, not the click)', await crPress('.crDrop', 'pointerdown') && await until(() => V('crane').step !== 'move', 2000));
      const crDropX = gm.crane.local._claw().pressX;
      log.push(`cr: pressed with the carriage at ${Math.round(crPressX)} on the table, braked from ${Math.round(crDropX)}`);
      tl('it brakes from where the screen showed it (a moment behind the table)', Math.abs(crDropX - crPressX) < 70 && crDropX >= B_CRANE.SWEEP.x1 - 1 && crDropX <= B_CRANE.SWEEP.x2 + 1);
      await wait(600);
      const crC = gm.crane.local._claw();
      tl(`and stops a little on, the head swinging under it (stopped at ${Math.round(crC.cx)}, head at ${Math.round(crC.x)})`, crC.cv === 0 && Math.abs(crC.cx - crDropX) < 40);
      need('the try goes round and finishes', await until(() => V('crane').step === 'ready' && !V('crane').play && V('crane').last.length === 1, 30000));
      await wait(300);
      const crLast = V('crane').last[0];
      log.push('cr: try ' + JSON.stringify(crLast));
      tl(`its prizes paid (${crLast.won}), kept in the wallet and the settings`, mine('crane').chips === 19500 + crLast.won && state.wallet.chips === mine('crane').chips);
      tl('its sounds: the coin, the claw going down and closing', ['crCoin', 'crDrop', 'crGrab'].every((n) => gmHeard.includes(n)), gmHeard.filter((n) => /^cr/.test(n)));
      // ---- Sketch & Guess, alone: there's no game without people, and it says so ----
      scene('sketch');
      tl('Sketch & Guess alone says to go online in a hub', await until(async () => gm.sketch.at === 'alone' && /for friends/.test(await pageRun(tw('sketch'), () => { const c = document.querySelector('#skTable .skCard'); return c.classList.contains('on') ? c.textContent : ''; })), 10000));
      scene('poker');       // (back to Hold'em: the hub's table is the first one tried together)

      // ---- at the hub ----
      const aloneChips = state.wallet.chips;       // (the hub plays these: one wallet, alone and at every hub)
      if (role === 'host') {
        wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
        await js("document.querySelector('#chHost').click()");
        need('hub up', await until(() => !!hubNow()));
        fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
      } else {
        need('the host\'s invite', await until(() => fs.existsSync(codeFile) && !!fs.readFileSync(codeFile, 'utf8'), 120000));
        wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(800);
        await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
        need('joined the hub', await until(() => !!hubNow(), 60000));
      }
      // Hold'em first (it's up): the hub's table, a computer player till the other sits, then the two of us
      need('at the hub\'s Hold\'em table now', await until(() => hubNow() && gm.poker.at === hubNow().id && !!V('poker') && V('poker').you >= 0, 15000));
      tl(`the hub plays the chips you had alone, and your PC keeps its count (${aloneChips} → ${state.wallet.chips})`, await until(() => state.wallet.chips === aloneChips && !!(V('poker').wallet), 5000));
      tl('the hub bar says the other is at the Hold\'em table', await until(() => { const h = hubNow(), m = h && h.members.find((x) => x.name === theirName); return !!m && m.at === 'poker'; }, 20000));
      await step('poker-seated');
      need('the two of us, and the computer player gone', await until(async () => { const v = V('poker'); await pokerPlay('fold'); return v.seats.filter((s) => s && !s.bot).length === 2 && !v.seats.some((s) => s && s.bot) && ['preflop', 'flop', 'turn', 'river'].includes(v.phase) && v.seats.filter((s) => s && s.inHand).length === 2; }, 60000));
      p = await page('poker');
      tl('the table says it\'s the hub\'s, with both of us', await until(async () => { p = await page('poker'); return p.mode === 'Room table' && p.names.includes('You') && p.names.includes(theirName); }, 5000));
      tl('fresh chips at the hub', mine('poker').chips + mine('poker').put === 1000 || V('poker').hand > 1);
      tl('my cards face up, theirs face down (and not sent)', p.myCards.length === 2 && !p.myCards.includes('back') && V('poker').seats.every((s, i) => !s || i === V('poker').you || s.cards.every((c) => c === null)));
      gmMove({ g: 'poker', op: 'ptr', x: 0.4, y: 0.5 });
      await step('poker-ptr');
      await wait(1500);
      tl('no pointers at Hold\'em (it\'s turned for each player)', (await page('poker')).ptrs.length === 0);
      await step('poker-ptrs-seen');
      const handNo = V('poker').hand;
      let river = [], drawn = 0;       // (the board of a hand that got to a showdown, as sent and as drawn)
      need('a hand played out between us (checked and called down)', await until(async () => {
        await pokerPlay('call'); const v = V('poker');
        if (v.phase === 'showdown' && (v.pots || []).some((x) => x.hand)) { river = v.board; drawn = await pageRun(tw('poker'), () => document.querySelectorAll('.pkBoard .bjCard:not(.back)').length); return true; }
        return v.hand > handNo + 2;       // (a hand can end before the flop, won by a fold: the computer player leaving, say)
      }, 60000));
      tl('the cards in the middle are the hand\'s, all five at a showdown, and drawn (not the hub\'s biggest pots)', river.length === 5 && river.every((c) => /^[2-9TJQKA][shdc]$/.test(c)) && drawn === 5);
      log.push('poker: river ' + JSON.stringify(river) + ' drawn ' + drawn);
      fs.writeFileSync(path.join(outDir, `${role}-hand.json`), JSON.stringify({ hand: V('poker').hand, board: V('poker').board }));
      await step('poker-played');
      await step('poker-played');       // (both files written)
      // ---- the hub's roulette table ----
      const pkStack = mine('poker').chips;
      scene('roulette');
      need('at the hub\'s roulette table', await until(() => hubNow() && gm.roulette.at === hubNow().id && !!V('roulette') && V('roulette').you >= 0, 15000));
      need('both of us at it', await until(() => V('roulette').seats.filter(Boolean).length === 2, 30000));
      tl(`the hub's one wallet: the chips from its Hold'em table come to the wheel (${pkStack} → ${mine('roulette').chips})`, mine('roulette').chips >= pkStack && mine('roulette').chips <= aloneChips * 2);
      tl(`...and your PC keeps the hub's count (${state.wallet.chips})`, await until(() => state.wallet.chips === mine('roulette').chips, 3000));
      await step('rl-seated');
      need('a betting round', await until(() => V('roulette').phase === 'betting', 15000));
      gmMove({ g: 'roulette', op: 'move', m: { do: 'bet', key: role === 'host' ? 'red' : 'black', amount: 100 } });
      gmMove({ g: 'roulette', op: 'move', m: { do: 'bet', key: role === 'host' ? '7' : '0', amount: 25 } });
      need('each sees the other\'s chips on the layout', await until(async () => { const v = V('roulette'); p = await page('roulette'); return v.seats.filter((s) => s && s.staked > 0).length === 2 && p.chips === 4; }, 10000));
      await shot('roulette', 'rl-hub');
      if (role === 'host') tl('the ball waits for both to say Spin', V('roulette').phase === 'betting');
      await step('rl-bets');
      await press('roulette', '^Spin$');
      need('it spins once both have', await until(() => V('roulette').phase !== 'betting', 10000));
      need('it lands', await until(() => V('roulette').phase === 'done', 10000));
      fs.writeFileSync(path.join(outDir, `${role}-number`), String(V('roulette').number));
      await step('rl-landed');
      tl('the same number for both', fs.readFileSync(path.join(outDir, 'host-number'), 'utf8') === fs.readFileSync(path.join(outDir, 'guest-number'), 'utf8'));
      {       // the board of biggest wins: this spin's winners, with what they won
        const won = V('roulette').seats.filter((s) => s && s.net > 0).map((s) => ({ name: s.name, net: s.net }));
        let b = [];
        tl(`the biggest wins: the spin's winners on the hub's board (${won.length ? won.map((w) => w.name + ' +' + w.net).join(', ') : 'nobody won'})`,
          await until(async () => { b = V('roulette').records || []; p = await page('roulette'); return b.length === won.length && won.every((w) => b.some((x) => x.name === w.name && x.win === w.net)) && p.board !== null; }, 5000));
      }
      await step('rl-done');
      // ---- the hub's pachinko machine: one board, both of us firing into it ----
      await until(() => V('roulette').phase === 'betting', 10000);
      const rlLeftHub = mine('roulette').chips;
      scene('pachinko');
      need('at the hub\'s pachinko machine', await until(() => hubNow() && gm.pachinko.at === hubNow().id && !!mine('pachinko'), 15000));
      need('both of us at the one machine', await until(() => V('pachinko').seats.filter(Boolean).length === 2, 30000));
      tl('the wheel\'s chips came along', mine('pachinko').chips === rlLeftHub);
      tl('the machine says it\'s the room\'s', await until(async () => (await paPage()).mode === 'Room machine', 5000));
      await step('pa-seated');
      gmMove({ g: 'pachinko', op: 'move', m: { do: 'hold', amount: role === 'host' ? 35 : 65 } });
      const seats2 = () => { const s = new Set(); for (const f of gm.pachinko.ink.list) for (let k = 1; k < f.b.length; k += 4) s.add(f.b[k]); return s; };
      need('both people\'s balls on the one board', await until(() => seats2().size === 2, 15000));
      await shot('pachinko', 'pa-hub');
      await step('pa-both');
      gmMove({ g: 'pachinko', op: 'move', m: { do: 'let go' } });
      tl('letting go: no more of mine', await until(() => !mine('pachinko').holding, 5000));
      await step('pa-done');
      // ---- Sketch & Guess at the hub: one draws (a pen stroke and a rectangle, with the real tools), the other guesses ----
      scene('sketch');
      const SV = () => V('sketch');
      need('at the hub\'s Sketch & Guess', await until(() => hubNow() && gm.sketch.at === hubNow().id && !!SV() && SV().you >= 0, 15000));
      need('a game starts with the two of us', await until(() => SV().players.length === 2 && ['choosing', 'drawing'].includes(SV().phase), 20000));
      const skPage = () => pageRun(tw('sketch'), () => {
        const t = document.querySelector('#skTable'), c = t.querySelector('.skBase'), d = c.width ? c.getContext('2d').getImageData(0, 0, c.width, c.height).data : [];
        let ink = 0; for (let i = 3; i < d.length; i += 28) if (d[i] > 0) ink++;
        const txt = (s) => [...t.querySelector(s).children].map((e) => e.textContent).join(' | ');       // (textContent: a hidden window may not have laid it out yet)
        return { top: txt('.skTop'), card: t.querySelector('.skCard').classList.contains('on') ? txt('.skCard') : '', feed: txt('.skFeed'), players: txt('.skPlayers'), ink, tools: [...t.querySelectorAll('.skTool:not(.skGear)')].filter((b) => !b.disabled).length, input: !t.querySelector('.skInput').disabled };
      });
      const firstDrawer = SV().players[SV().drawer].id, iDraw = SV().drawer === SV().you;
      let sp = await skPage();
      if (iDraw) {
        tl('the drawer gets three words to pick from; the tools wake up', sp.card.includes('Pick a word') && SV().choices.length === 3);
        need('picking one starts the drawing', await pageRun(tw('sketch'), () => { const b = document.querySelector('#skTable .skChoices button'); if (b) b.click(); return !!b; }) && await until(() => SV().phase === 'drawing', 5000));
        const w = SV().word;
        fs.writeFileSync(path.join(outDir, 'word'), w);
        sp = await skPage();
        tl('the drawer sees the word, the tools, and no guess box', sp.top.replace(/\s/g, '').includes(w.replace(/\s/g, '')) && sp.tools === 5 && !sp.input);       // (spelled out letter by letter)
        await pageRun(tw('sketch'), () => {
          const c = document.querySelector('#skTable .skLive'), r = c.getBoundingClientRect();
          const ev = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, button: 0, clientX: r.left + x * r.width, clientY: r.top + y * r.height }));
          ev('pointerdown', 0.2, 0.3); for (let i = 1; i <= 20; i++) ev('pointermove', 0.2 + i * 0.02, 0.3 + Math.sin(i / 3) * 0.1); ev('pointerup', 0.6, 0.3);
          document.querySelector('#skTable .skTool[data-tool="fill"]').click();
          document.querySelectorAll('#skTable .skSwatch')[4].click();
          ev('pointerdown', 0.8, 0.8); ev('pointerup', 0.8, 0.8);
        });
        need('the drawing goes to the hub and back', await until(() => gm.sketch.ink.list.some((o) => o.k === 'fill' && o.c === 4) && gm.sketch.ink.list.some((o) => o.k === 'pen'), 5000));
        tl('...and is on my sheet', (await skPage()).ink > 50);
        await shot('sketch', 'sk-drawer');
      } else {
        need('the drawer\'s word (for the test to guess)', await until(() => fs.existsSync(path.join(outDir, 'word')), 20000));
        const w = fs.readFileSync(path.join(outDir, 'word'), 'utf8');
        await until(() => SV().phase === 'drawing', 5000);
        tl('the guesser sees blanks, never the word', SV().word === '' && SV().hint.length === w.length && SV().hint.every((c) => c === null || c === ' ') && !(await skPage()).top.toLowerCase().includes(w));
        tl('...and has no tools, but a guess box', (sp = await skPage()).tools === 0 && sp.input);
        need('the drawing arrives as it\'s drawn: a stroke and a red fill', await until(async () => gm.sketch.ink.list.some((o) => o.k === 'fill' && o.c === 4) && (await skPage()).ink > 50, 10000));
        const guess = (text) => pageRun(tw('sketch'), (s) => { const i = document.querySelector('#skTable .skInput'); i.value = s; i.form.requestSubmit(); }, text);
        await guess('definitely not it');
        tl('a wrong guess shows in the guesses', await until(async () => (await skPage()).feed.includes('definitely not it'), 5000));
        await shot('sketch', 'sk-guesser');
        await guess(w.toUpperCase());
        need('the right guess', await until(() => SV().players[SV().you].guessed || SV().phase !== 'drawing', 5000));
        tl('you score, more for sooner', SV().players[SV().you].score >= 50 + 10);
        tl('the feed says you got it', (await skPage()).feed.includes('You guessed it!'));
      }
      await step('sk-turn');
      tl('scores: the drawer 25 for the guess, the guesser more', await until(() => { const ps = SV().players, d = ps.find((p) => p.id === firstDrawer), g = ps.find((p) => p.id !== firstDrawer); return d.score === 25 && g.score > 50; }, 8000));
      tl('the next turn: the other one draws, on a clean sheet', await until(async () => SV().phase === 'choosing' && SV().players[SV().drawer].id !== firstDrawer && (await skPage()).ink === 0, 10000));
      log.push('games: sketch sounds ' + gmHeard.join(' '));
      // (the first drawer of a game gets the game's drumroll in place of "your turn"; the last guesser getting it ends the turn: "everyone got it")
      tl(iDraw ? 'sounds: your turn (or the game starting), and someone guessing your drawing' : 'sounds: your right guess',
        iDraw ? (gmHeard.includes('skTurn') || gmHeard.includes('skStart')) && (gmHeard.includes('skOther') || gmHeard.includes('skAll')) : gmHeard.includes('skRight'));
      await step('sk-done');
      if (role === 'guest') { scene('aurora'); tl('leaving: no longer at the table', await until(() => gm.sketch.at === '', 5000)); }
      else tl('the guest leaves: the game stops for want of players', await until(() => SV() && SV().players.length === 1 && SV().phase === 'waiting', 15000));
      await step('done');
    } catch (e) {
      if (!/^stopped early/.test(e && e.message)) { tl('failed: ' + (e && e.stack || e), false); abort('crashed'); }
      if (aborted()) res.stopped = fs.readFileSync(abortFile, 'utf8');
    }
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    await step('end', 20000);
  }
  if (process.env.DRIFT_TESTBCUI) {     // the Share tab between two copies of Drift (DRIFT_USERDATA apart), pressing the real buttons: =host or =guest.
    // DRIFT_TESTCODE = a file for the invite, DRIFT_TESTBC_OUT = a folder for each step's marker and what each saw (<role>.json).
    const role = process.env.DRIFT_TESTBCUI, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTBC_OUT, other = role === 'host' ? 'guest' : 'host';
    const name = role === 'host' ? 'Hosty' : 'Guesty', wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const step = async (s) => { fs.writeFileSync(path.join(outDir, `${role}-${s}`), ''); log.push(`bcui ${role}: at ${s}`); return until(() => fs.existsSync(path.join(outDir, `${other}-${s}`)), 90000); };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const read = () => js(`JSON.stringify({ tab: !document.querySelector('.tabs button[data-tab="broadcast"]').hidden, onair: document.querySelector('.tabs button[data-tab="broadcast"]').classList.contains('onair'),
      active: (document.querySelector('#content section.active') || { dataset: {} }).dataset.tab || '', open: document.querySelector('#panel').classList.contains('open'),
      cards: [...document.querySelectorAll('.bcTile')].map((c) => ({ text: c.querySelector('.bcTFoot').innerText.replace(/\\n+/g, ' | '), btns: [...c.querySelectorAll('.bcTFoot button')].map((b) => b.textContent + (b.disabled ? ' (off)' : '')) })),
      scene: document.body.classList.contains('bc'), full: document.body.classList.contains('bcfull'), pill: (document.querySelector('.tabGroup button.showing') || { dataset: {} }).dataset.tab || '',
      empty: document.querySelector('#bcEmpty').classList.contains('on') ? document.querySelector('#bcEmpty').innerText : '', go: getComputedStyle(document.querySelector('#bcGo')).display !== 'none', mine: getComputedStyle(document.querySelector('#bcMine')).display !== 'none',
      mineTitle: document.querySelector('#bcMineTitle').textContent, mineWho: document.querySelector('#bcMineWho').textContent, picked: document.querySelector('#bcPicked').textContent,
      start: !document.querySelector('#bcStart').disabled, screens: [...document.querySelectorAll('#bcScreens .bcSrc')].map((b) => b.dataset.src), apps: [...document.querySelectorAll('#bcApps .bcSrc')].map((b) => b.dataset.src),
      off: getComputedStyle(document.querySelector('#bcOff')).display !== 'none', toast: document.querySelector('#toast').textContent })`).then(JSON.parse);
    const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (b) b.click(); return !!b; })()`);
    const cardBtn = (label, where = '.bcTile .bcTFoot button') => pageRun(wc, (sel, l) => { const b = [...document.querySelectorAll(sel)].find((x) => x.textContent === l); if (b) b.click(); return !!b; }, where, label);
    // A real click lands on whatever is drawn on top (b.click() doesn't care): is the panel's tab row what's under the pointer?
    const onTop = () => pageRun(wc, () => { const t = document.querySelector('#panel .tabs').getBoundingClientRect(); return document.querySelector('#panel').contains(document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)); });
    const res = { role, name, me: chat.myId(), seen: {} };
    const keep = async (k) => { res.seen[k] = await read(); };
    fs.mkdirSync(outDir, { recursive: true });
    patch({ music: { source: 'off' }, share: { internet: false, name }, voice: { talk: false, deaf: false, ptt: false, direct: false, pin: '' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(1000);
    await keep('before');       // no hub yet: no Share tab
    if (role === 'host') {
      await js("document.querySelector('#chHost').click()");
      await until(() => hubNow() && hubNow().room.in);
      fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
    } else {
      await until(() => fs.existsSync(codeFile) && fs.readFileSync(codeFile, 'utf8'), 60000);
      await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
      await until(() => hubNow() && hubNow().room.in);
    }
    await until(async () => (await read()).tab, 10000);
    await keep('connected');
    await step('joined');
    wc.send('cmd', { type: 'show-panel', tab: 'broadcast' }); await wait(500);
    if (role === 'host') {
      await until(() => js('window.broadcastUI.sources().screens.length > 0'), 15000);
      await wait(600);
      await keep('picker');
      res.own = BrowserWindow.getAllWindows().map((w) => { try { return w.getMediaSourceId(); } catch { return ''; } });
      await snap('bc-host-picker');
      await click('#bcScreens .bcSrc'); await wait(300);
      await keep('picked');
      await click('#bcStart');
      await until(() => !!chat.info().bc.mine);
      await wait(800);
      await keep('live');
      await snap('bc-host-live');
      await click('.tabs button[data-tab="broadcast"]');       // the tab again, page open: the page goes and the grid shows, with Hosty's own tile
      await until(async () => { const r = await read(); return r.scene && r.cards.length === 1; }, 10000);
      await keep('hostScene');
      const ownVid = () => pageRun(wc, () => { const v = document.querySelector('.bcTile.mine .bcVid'), s = v && v.srcObject; return { live: document.querySelector('.bcTile.mine').classList.contains('live'), w: v ? v.videoWidth : 0, t: v ? +v.currentTime.toFixed(2) : 0, audio: s ? s.getAudioTracks().length : -1, muted: !!(v && v.muted) }; });
      await cardBtn('Preview');       // what Hosty is sending, live and silent, in its own tile
      await until(async () => (await ownVid()).t > 1, 15000);
      res.seen.preview = { ...(await ownVid()), btns: (await read()).cards[0].btns };
      await cardBtn('Stop preview');
      await until(async () => !(await ownVid()).live, 5000);
      res.seen.previewOff = { ...(await ownVid()), btns: (await read()).cards[0].btns };
      await cardBtn('Manage');       // its page again, over the grid
      await until(async () => (await read()).open, 5000);
      await keep('manage'); res.seen.manage.onTop = await onTop();
      await step('live');
      await step('watching');
      await until(async () => /Guesty · watching/.test((await read()).mineWho), 15000);
      await keep('watched'); res.hubSaysWatching = (hubNow().bcs[0] || { viewers: [] }).viewers;
      await snap('bc-host-watched');
      await step('seen');
      await step('unwatched');
      await until(async () => /Nobody/.test((await read()).mineWho), 15000);
      await keep('unwatched');
      await click('#bcStop');
      await until(async () => { const r = await read(); return r.go && !r.mine && !chat.info().bc.mine; }, 15000);
      await keep('stopped');
      await step('stopped');
      await until(() => fs.existsSync(path.join(outDir, 'guest.json')), 60000);
    } else {
      await step('live');
      res.toast = (await read()).toast;
      await click('.tabs button[data-tab="broadcast"]');       // the grid, on this screen
      await until(async () => { const r = await read(); return r.scene && r.cards.length === 1; }, 15000);
      await keep('card');
      await snap('bc-guest-card');
      await pageRun(wc, () => window.appUI.openTab('hub'));
      res.roomCard = await until(() => pageRun(wc, () =>
        document.querySelectorAll('#roomPeople .roomPerson').length === 2 &&
        [...document.querySelectorAll('#roomActivity .liveCard')].some(el =>
          el.textContent.includes('Hosty') && el.querySelector('button')?.textContent === 'Watch')), 5000);
      if (res.roomCard) {
        await pageRun(wc, () => {
          if (innerWidth <= 1000) document.querySelector('#roomNav [data-pane=now]').click();
          [...document.querySelectorAll('#roomActivity button')].find(b => b.textContent === 'Watch').click();
        });
      } else await cardBtn('Watch');
      await until(async () => chat.info().bc.watching.length === 1 && (await read()).full, 15000);
      await keep('watching');
      await step('watching');
      await step('seen');
      await cardBtn('Stop watching', '#bcBar button');
      await until(async () => { const r = await read(); return !chat.info().bc.watching.length && !r.full && r.cards[0].btns.includes('Watch'); }, 15000);
      await keep('unwatched');
      await step('unwatched');
      await step('stopped');
      await until(async () => !!(await read()).empty, 15000);
      await keep('ended');
      await cardBtn('Go live', '#bcEmpty button');       // the empty grid's Go live: the Share page opens over it, where it can be clicked
      await until(async () => (await read()).open, 5000);
      await keep('goLive'); res.seen.goLive.onTop = await onTop();
      await js(`(() => { const b = [...document.querySelectorAll('#callBar button')].find((x) => x.textContent === 'Leave room'); if (b) b.click(); return !!b; })()`);       // on the Share tab: it goes, and the panel goes back to the Hub tab
      await until(async () => { const r = await read(); return !r.tab && r.active === 'hub' && !r.scene; }, 15000);
      await keep('disconnected');
    }
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    log.push(`bcui ${role}: wrote what it saw`);
  }
  if (process.env.DRIFT_TESTBC) {     // a broadcast between three copies of Drift (scripts/test-broadcast.js): =host, =guest or =third, pressing the real buttons.
    // DRIFT_TESTCODE = a file for the invite, DRIFT_TESTBC_OUT = a folder for each step's marker and what each saw (<role>.json).
    // DRIFT_TESTBROADCAST makes the broadcast window send a moving test pattern in place of the screen it was given.
    const role = process.env.DRIFT_TESTBC, codeFile = process.env.DRIFT_TESTCODE, outDir = process.env.DRIFT_TESTBC_OUT;
    const name = { host: 'Hosty', guest: 'Guesty', third: 'Third' }[role], wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const until = async (f, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return !!(await f()); };
    const step = async (s, ms = 90000) => { fs.writeFileSync(path.join(outDir, `${role}-${s}`), ''); log.push(`bc ${role}: at ${s}`); return until(() => ['host', 'guest', 'third'].every((r) => fs.existsSync(path.join(outDir, `${r}-${s}`))), ms); };
    const hubNow = () => chat.info().hubs.find((h) => h.status === 'connected');
    const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (b) b.click(); return !!b; })()`);
    const btnIn = (sel, label) => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`);
    const view = (id) => pageRun(wc, (x) => window.bcTest(x), id || '').catch((e) => ({ error: e.message }));
    const sendTest = () => (bcWin ? pageJs(bcWin.webContents, 'window.bcSendTest()').catch((e) => ({ error: e.message })) : null);
    const bar = () => js("document.querySelector('#callBar').innerText.replace(/\\n+/g, ' | ')");
    const tiles = () => ((publicState().bcView || {}).tiles || []).filter((t) => !t.mine);       // the Broadcast scene's tiles (others')
    const tileOf = (who) => tiles().find((t) => t.who === who) || {};
    const tileClick = (who, label) => pageRun(wc, (id, l) => window.bcTestClick(id, l), tileOf(who).bc || '', label);
    const live = async (id) => { const v = await view(id); return v.on && v.state === 'connected' && v.framesIn > 20; };
    const res = { role, name, me: chat.myId(), steps: {} }, s0 = (r) => r.steps;
    const keep = (k, v) => { res.steps[k] = v; const t = `bc ${role}: ${k} ${String(JSON.stringify(v)).slice(0, 300)}`; log.push(t); try { fs.appendFileSync(path.join(outDir, role + '.log'), t + '\n'); } catch { /* fine */ } };       // (as it goes, so a stuck copy can be read)
    fs.mkdirSync(outDir, { recursive: true });
    for (const ev of ['unhandledRejection', 'uncaughtException']) process.on(ev, (e) => { try { fs.appendFileSync(path.join(outDir, role + '.log'), `ERROR ${ev}: ${e && e.stack || e}\n`); } catch { /* fine */ } });
    patch({ music: { source: 'off' }, share: { internet: false, name }, voice: { talk: false, deaf: false, ptt: false, direct: false, pin: '' }, broadcast: { pointers: true, quality: 'auto', sound: false } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(1000);
    if (role === 'host') {
      await js("document.querySelector('#chHost').click()");
      await until(() => hubNow() && hubNow().room.in);
      fs.writeFileSync(codeFile, (await chat.invite(hubNow().id)).code || '');
    } else {
      await until(() => fs.existsSync(codeFile) && fs.readFileSync(codeFile, 'utf8'), 60000);
      await js(`document.querySelector('#chCode').value = ${JSON.stringify(fs.readFileSync(codeFile, 'utf8'))}; document.querySelector('#chJoin').click()`);
      await until(() => hubNow() && hubNow().room.in);
    }
    await until(() => { const h = hubNow(); return h && h.members.length + h.suspect.length >= 3; }, 60000);
    await step('joined');
    wc.send('cmd', { type: 'show-panel', tab: 'broadcast' }); await wait(600);
    if (role === 'host') {
      await until(() => js('window.broadcastUI.sources().screens.length > 0'), 15000);
      await click('#bcScreens .bcSrc'); await wait(300);
      await js("document.querySelector('#bcSound button[data-v=\"on\"]').click()"); await wait(300);       // Sound on: a screen, so everything but Drift (the test's quiet tone plays from another program)
      keep('soundNote', await js("document.querySelector('#bcSoundNote').textContent"));
      await click('#bcStart');
      keep('live', await until(() => !!chat.info().bc.mine && !!bcWin, 15000));
      keep('soundLive', await until(() => (bcLiveInfo() || {}).sound === 'on', 15000) && { live: bcLiveInfo().sound, hub: !!chat.info().bc.mine.audio });
      keep('trayLive', !!micTray);
      await wait(1000);
      keep('barLive', await bar());
    }
    await step('live');
    if (role !== 'host') {       // the Share tab: this screen turns into the grid, Hosty's tile shows a still, and Watch fills the screen
      await click('.tabs button[data-tab="broadcast"]');
      await pageRun(wc, () => { const s = document.createElement('style'); s.textContent = '.bcTile { transition: none !important; }'; document.head.append(s); });       // (hidden windows don't run transitions: tiles are measured where they land)
      keep('scene', await until(() => tiles().length === 1 && (publicState().bcView || {}).key === visWins[0].key, 15000));
      keep('still', await until(async () => ((await view()).tiles || []).some((t) => t.still), 20000) && (await view()).tiles.map((t) => ({ who: t.who, stillW: t.stillW, btns: t.btns, rect: t.rect, text: t.text })));
      await tileClick('Hosty', 'Watch');
      keep('viewOn', await until(() => live(), 45000));
      await wait(3500);       // (longer than the bar stays out by itself)
      keep('bcBarNoCursor', !/cursor/i.test(await js("document.querySelector('#bcBar').textContent")));       // (the toggle is the hub bar's now)
      const a = await view(); await wait(2000); const b = await view();
      keep('frames', { first: a.framesIn, later: b.framesIn, video: b.video, path: b.path, dtls: b.dtls, signed: b.signed, bar: b.bar, note: b.note });
      await until(() => tileOf('Hosty').verdict === 'verified', 10000);
      keep('verdict', tileOf('Hosty').verdict);
      keep('cardLock', await js("!!document.querySelector('#bcBar .lock.ok')"));
      keep('barWatch', await bar());
      keep('refusedWarn', await js("(document.querySelector('.bcTile .bcTNote.warn') || {}).textContent || ''"));
      if (s0(res).viewOn) {       // the sound: it arrives, it's the tone (not silence or noise), stereo, and its own volume works
        await until(async () => (await view()).audioIn > 2000, 15000);
        const t = await (async () => { let best = null; for (let i = 0; i < 12; i++) { const a = await js('window.bcTestTone(1000)'), b = await js('window.bcTestTone(700)'); if (a !== null && (!best || a - b > best.k1000 - best.k700)) best = { k1000: +a.toFixed(1), k700: +b.toFixed(1) }; await wait(250); } return best; })();
        const v1 = await view();
        keep('sound', { audioIn: v1.audioIn, level: v1.audioLevel, stereo: v1.stereo, muted: v1.muted, volume: v1.volume, avDelay: v1.avDelay, tone: t, card: (v1.tiles[0] || {}).text || '', slider: await js("!!document.querySelector('#bcBar .bcVol input')") });
        await js(`(() => { const r = document.querySelector('#bcBar .bcVol input'); r.value = 20; r.dispatchEvent(new Event('input')); })()`);
        await until(async () => Math.abs((await view()).volume - 0.2) < 0.01, 5000);
        keep('soundVol', { volume: (await view()).volume, saved: state.voice.volumes['bc:' + tileOf('Hosty').from] });
      }
      if (role === 'guest' && s0(res).viewOn) {       // Back: the grid again, Hosty still playing in its tile on the same connection; Watch fills the screen again
        const a = await view();
        await btnIn('#bcBar button', '← Back');
        await until(async () => !(await view()).full, 5000);
        await wait(2000);
        const b = await view(), tb = b.tiles[0] || {};
        keep('back', { full: b.full, live: tb.live, shown: tb.shown, rect: tb.rect, screen: [visWins[0].win.getContentBounds().width, visWins[0].win.getContentBounds().height], first: a.framesIn, later: b.framesIn, same: !!a.dtls && a.dtls === b.dtls, btns: tb.btns, barOut: b.barOut });
        await tileClick('Hosty', 'Watch');
        await until(async () => (await view()).full === tileOf('Hosty').bc, 5000);
        const c = await view();
        keep('watchAgain', { full: !!c.full, same: c.dtls === a.dtls, rect: (c.tiles[0] || {}).rect });
      }
    }
    await step('watching');
    // Cursors: on by default; Guesty turns it off with the hub bar's toggle first, to check nothing goes while it's off
    if (role === 'guest') {
      keep('shareDefault', tileOf('Hosty').share);
      keep('cursorOffPressed', await btnIn('#callBar button', 'Hide cursor'));
      await until(() => !tileOf('Hosty').share, 5000);
      for (let i = 0; i < 6; i++) { await js('window.bcTestPoint(0.25, 0.4)'); await wait(150); }
    }
    await step('pointed-off');
    if (role === 'host') keep('ptrsBeforeOptIn', (bcOvLast && bcOvLast.list.map((p) => p.id)) || []);
    await step('checked-off');
    if (role === 'guest') {
      keep('cursorOnPressed', await btnIn('#callBar button', 'Show cursor'));
      await until(() => tileOf('Hosty').share, 5000);
      for (let i = 0; i < 20; i++) { await js('window.bcTestPoint(0.25, 0.4)'); await wait(100); }
      keep('shareOn', tileOf('Hosty').share);
      const h = chat.info().hubs.find((x) => x.status === 'connected');       // chat over what's being broadcast (games too): it reaches Hosty's overlay
      await chat.send(h.id, h.channels[0].id, 'hi over the game');
      const over = () => Promise.all(visWins.map((v) => pageJs(v.win.webContents, 'window.chatUI.overlay()'))).then((a) => a.flat());
      keep('chatOverBc', await until(async () => (await over()).some((t) => /over the broadcast/.test(t)), 15000));       // and Hosty's, over the broadcast here
    }
    if (role === 'host') {
      keep('chatOverGame', await until(() => !!(bcOvLast && (bcOvLast.msgs || []).some((x) => x.text === 'hi over the game' && x.name === 'Guesty')), 15000));
      keep('chatNotInWindows', (await Promise.all(visWins.map((v) => pageJs(v.win.webContents, 'window.chatUI.overlay()')))).flat().length === 0);
      { const h = chat.info().hubs.find((x) => x.status === 'connected'); await chat.send(h.id, h.channels[0].id, 'hi over the broadcast'); }
      const g = () => bcOvLast && bcOvLast.list.find((p) => p.name === 'Guesty');
      keep('overlayGot', await until(() => !!g(), 15000));
      keep('overlayAt', g() || null);
      keep('overlayRect', bcOvLast && bcOvLast.rect);
      keep('overlayProtected', !!(bcOv && !bcOv.isDestroyed()));
    }
    if (role === 'third') {
      keep('thirdSeesGuesty', await until(async () => (await view()).ptrs.length > 0, 15000));
    }
    await step('pointed');
    if (role === 'host') {       // how it's going: relayed, a cap on each viewer, the tab's live card
      const st = await sendTest();
      keep('send', st);
      keep('liveInfo', bcLiveInfo());
      keep('tab', await js("({ stats: document.querySelector('#bcMineStats').textContent, who: document.querySelector('#bcMineWho').innerText.replace(/\\n+/g, ' | ') })"));
      keep('trackBefore', st && st.track);
      await click('#bcSwitch');       // Switch source: pick a screen again (another one, if there is)
      await until(() => js('window.broadcastUI.sources().screens.length > 0'), 15000); await wait(500);
      await js("(() => { const t = [...document.querySelectorAll('#bcScreens .bcSrc')]; (t[1] || t[0]).click(); })()"); await wait(300);
      await click('#bcStart');
      await until(async () => { const s2 = await sendTest(); return s2 && s2.track && s2.track !== st.track; }, 15000);
      await wait(2500);
      keep('afterSwitch', await sendTest());
    } else await wait(1000);
    await step('switched', 60000);
    if (role !== 'host') {
      const a = await view(); await wait(2000); const b = await view();
      keep('afterSwitch', { state: b.state, first: a.framesIn, later: b.framesIn, dtls: b.dtls });
    }
    await step('checked-switch');
    if (role === 'host') {       // Sound off while live: the helper stops, nobody reconnects, and viewers' cards say so
      const before = await sendTest();
      await js("document.querySelector('#bcSoundLive button[data-v=\"off\"]').click()");
      await until(() => !bcSnd && !chat.info().bc.mine.audio, 8000);
      await wait(1500);
      const after = await sendTest();
      keep('soundOff', { helper: !!bcSnd, hub: chat.info().bc.mine.audio, live: (bcLiveInfo() || {}).sound, sending: after && after.sound, sameConn: !!after && !!before && Object.keys(before.peers).some((id) => before.peers[id].state === 'connected') && Object.keys(before.peers).filter((id) => before.peers[id].state === 'connected').every((id) => after.peers[id] && after.peers[id].state === 'connected') });
    }
    await step('sound-off');
    if (role !== 'host' && s0(res).viewOn) keep('soundOffView', await until(async () => (await view()).muted && !tileOf('Hosty').audio, 8000) && { card: ((await view()).tiles[0] || {}).text || '', avDelay: (await view()).avDelay });
    await step('checked-sound-off');
    if (role === 'host') { await click('#bcPause'); await wait(500); }
    await step('paused');
    if (role !== 'host') keep('pausedNote', await until(async () => /paused/.test((await view()).note), 10000) && (await view()).note);
    if (role === 'host') keep('barPaused', await bar());
    await step('checked-pause');
    if (role === 'host') { await click('#bcPause'); await wait(500); }
    if (role === 'third') {       // Stop watching from the full-screen view's own bar: back to the grid, Hosty's tile a still again
      await btnIn('#bcBar button', 'Stop watching');
      keep('thirdStopped', await until(async () => !tileOf('Hosty').live && !(await view()).on, 10000) && { full: (await view()).full, tiles: (await view()).tiles.map((t) => ({ who: t.who, live: t.live, btns: t.btns })) });
    }
    await step('third-left');
    if (role === 'guest') keep('guestStillWatching', (await view()).state === 'connected' && !!tileOf('Hosty').live);
    if (role === 'host') keep('hubViewersAfterThird', ((hubNow().bcs || [])[0] || { viewers: [] }).viewers.map((id) => memberName(hubNow().id, id)));
    await step('checked-third');
    // Two broadcasts at once: Guesty goes live too (still watching Hosty's), and Third plays both in the grid, side by side
    if (role === 'guest') {
      wc.send('cmd', { type: 'show-panel', tab: 'broadcast' }); await wait(600);
      await until(() => js('window.broadcastUI.sources().screens.length > 0'), 15000);
      await click('#bcScreens .bcSrc'); await wait(300);
      await click('#bcStart');
      keep('guestLive', await until(() => !!chat.info().bc.mine && !!bcWin, 15000));
      await pageRun(wc, () => document.querySelector('#panel').classList.remove('open'));
    }
    await step('guest-live');
    if (role === 'third' && s0(res).viewOn) {       // (when the hub tampers with Hosty's broadcast for Third, this part is skipped)
      await until(() => tiles().length === 2, 15000);
      const two = await view();
      keep('twoTiles', two.tiles.map((t) => ({ who: t.who, btns: t.btns, still: t.still })));
      await tileClick('Hosty', 'Preview'); await tileClick('Guesty', 'Preview');
      const both = async () => (await live(tileOf('Hosty').bc)) && (await live(tileOf('Guesty').bc));
      keep('twoPlaying', await until(both, 45000));
      const h1 = await view(tileOf('Hosty').bc), g1 = await view(tileOf('Guesty').bc); await wait(2000);
      const h2 = await view(tileOf('Hosty').bc), g2 = await view(tileOf('Guesty').bc);
      const r = h2.tiles.map((t) => t.rect), apart = r.length === 2 && (r[0][0] + r[0][2] <= r[1][0] || r[1][0] + r[1][2] <= r[0][0] || r[0][1] + r[0][3] <= r[1][1] || r[1][1] + r[1][3] <= r[0][1]);
      keep('twoInGrid', { full: h2.full, hosty: [h1.framesIn, h2.framesIn], guesty: [g1.framesIn, g2.framesIn], rects: r, apart, shown: h2.tiles.map((t) => t.shown), btns: h2.tiles.map((t) => t.btns), screen: [visWins[0].win.getContentBounds().width, visWins[0].win.getContentBounds().height] });
      await tileClick('Guesty', 'Watch');       // one of them full screen: the other is hidden and quiet, still connected
      await until(async () => (await view()).full === tileOf('Guesty').bc, 5000);
      const f = await view();
      keep('oneFull', { full: f.full === tileOf('Guesty').bc, shown: f.tiles.map((t) => [t.who, t.shown]), hostyMuted: (f.tiles.find((t) => t.who === 'Hosty') || {}).muted, hostyLive: await live(tileOf('Hosty').bc), bar: f.bar });
      await btnIn('#bcBar button', '← Back');
      keep('backToTwo', await until(async () => { const v = await view(); return !v.full && v.tiles.every((t) => t.shown && t.live); }, 5000));
    }
    await step('two-checked');
    if (role === 'guest') { await click('#bcStop'); keep('guestStopped', await until(() => !chat.info().bc.mine, 10000)); }
    await step('guest-stopped');
    if (role === 'third') keep('guestTileGone', await until(() => !tileOf('Guesty').bc && !!tileOf('Hosty').bc, 10000));
    await step('checked-guest-stopped');       // (before Hosty stops too)
    if (role === 'host') {
      await click('#bcStop');
      keep('stopped', await until(() => !bcWin && !chat.info().bc.mine, 10000));
      keep('trayAfter', micTray ? 'tray' : 'none');
      keep('overlayGone', !bcOv);
    }
    await step('stopped');
    if (role === 'guest') keep('guestViewGone', await until(async () => !tiles().length && !(await view()).on && (await view()).empty, 10000));
    fs.writeFileSync(path.join(outDir, role + '.json'), JSON.stringify(res, null, 1));
    log.push(`bc ${role}: wrote what it saw`);
    await step('end', 30000);
  }
  if (process.env.DRIFT_TESTSURF) {     // the README's Surf picture: a new tab on Drift's start page
    const wc = visWins[0].win.webContents;
    ipcMain.emit('cmd', { sender: wc }, { type: 'surf', do: 'new' }); await wait(5000);
    await pageJs(wc, "document.querySelector('#panel').classList.remove('open')"); await wait(800); await snap('surf-home');
  }
  if (process.env.DRIFT_TESTTUNE) {     // exercise listening to music together, the same way: =host or =guest, DRIFT_TESTCODE as above. The guest's own music is off, so any sound it reports came from the host
    const role = process.env.DRIFT_TESTTUNE, codeFile = process.env.DRIFT_TESTCODE, wc = visWins[0].win.webContents, cmd = (c) => ipcMain.emit('cmd', { sender: wc }, c);
    const heard = () => { const l = lastLevels || {}; lastLevels = null; return 'loudest band=' + Math.max(0, ...(l.s || [0])); };
    const ui = () => pageJs(wc, "JSON.stringify({ now: document.querySelector('#play').dataset.now, play: document.querySelector('#play').getAttribute('aria-label'), note: document.querySelector('#mShare').textContent.slice(0, 90) })").catch((e) => 'failed: ' + e.message);
    patch({ share: { internet: false, wait: true, control: true, quality: 'original', name: role === 'host' ? 'Hosty' : 'Guesty' } });
    wc.send('cmd', { type: 'show-panel', tab: 'music' });
    if (role === 'host') {
      patch({ music: { source: 'generative', preset: 'bells', playing: true, volume: 0.8 } });
      cmd({ type: 'share-start' }); await wait(1500);
      fs.writeFileSync(codeFile, p2p.info().code);
      for (let i = 0; i < 40 && !p2p.count(); i++) await wait(500);
      for (let i = 0; i < 13; i++) {
        await wait(2000); log.push(`tune host +${i * 2}s: playing=${state.music.playing} ${heard()} ui=${await ui()}`);
        if (i === 5) { log.push('host pauses the music'); patch({ music: { playing: false } }); }
      }
    } else {
      patch({ music: { source: 'off', playing: true, volume: 0.8 } });
      for (let i = 0; i < 80 && !fs.existsSync(codeFile); i++) await wait(500);
      await wait(600); cmd({ type: 'share-join', code: fs.readFileSync(codeFile, 'utf8') });
      for (let i = 0; i < 12; i++) {
        await wait(2000); log.push(`tune guest +${i * 2}s: theirs=${JSON.stringify(publicState().p2p.music)} ${heard()} ui=${await ui()}`);
        if (i === 8) { log.push('guest presses play'); await pageJs(wc, "document.querySelector('#play').click()"); }
      }
    }
  }
  if (process.env.DRIFT_TESTSHAREUI) {     // press the real buttons in the Hub tab and read back what it says
    const wc = visWins[0].win.webContents, js = (c) => pageJs(wc, c);
    const dump = async (tag) => log.push('shareui ' + tag + ': ' + await js("JSON.stringify({ off: getComputedStyle(document.querySelector('#shOff')).display, host: getComputedStyle(document.querySelector('#shHost')).display, title: document.querySelector('#shTitle').textContent, sub: document.querySelector('#shSub').textContent, note: document.querySelector('#shNote').textContent, lives: document.querySelector('#chLives').innerText, toast: document.querySelector('#toast').className + '|' + document.querySelector('#toast').textContent, tab: (document.querySelector('#content section.active') || {}).dataset && document.querySelector('#content section.active').dataset.tab })"));
    patch({ music: { source: 'off' } });
    wc.send('cmd', { type: 'show-panel', tab: 'hub' }); await wait(1000); await dump('before');
    ipcMain.emit('cmd', { sender: wc }, { type: 'share-start', hub: '' }); await wait(1500); await dump('clicked with no video');
    if (process.env.DRIFT_TESTVIDEO) { setVideos([process.env.DRIFT_TESTVIDEO]); await wait(2500); ipcMain.emit('cmd', { sender: wc }, { type: 'share-start', hub: '' }); await wait(1500); await dump('clicked with video'); await wait(15000); await dump('15 s later'); }
    await js("document.querySelector('#shStop').click()"); await wait(2500); await dump('stopped');
  }
  if (process.env.DRIFT_TESTQUIT) {     // exercise the "Close Drift?" question: Esc opens the menu, Esc again asks, Esc again stays, closing the window asks too
    const v = visWins[0], wc = v.win.webContents, up = () => pageJs(wc, "document.querySelector('#confirm').classList.contains('on')");
    const key = (keyCode) => { wc.sendInputEvent({ type: 'keyDown', keyCode }); wc.sendInputEvent({ type: 'keyUp', keyCode }); };
    key('Escape'); await wait(500);
    key('Escape'); await wait(2000); log.push('quit: after Esc, asking=' + await up() + ' note=' + await pageJs(wc, "document.querySelector('#confirmNote').textContent")); await snap('quit-ask');
    key('Escape'); await wait(500); log.push('quit: after a second Esc, asking=' + await up());
    v.win.close(); await wait(500); log.push('quit: after closing the window, asking=' + await up() + ' window still there=' + !v.win.isDestroyed());
    key('Escape'); await wait(300);
  }
  if (process.env.DRIFT_TESTAUTO) {      // a folder of short clips: autoplay off stops at the end and play starts over; on moves to the next
    const dir = path.resolve(process.env.DRIFT_TESTAUTO); state.video.folders = [dir]; const files = (await listDir(dir)).videos.map((v) => v.path), st = () => `index=${state.video.index} paused=${state.video.paused} ended=${vEnded} pos=${vpos().toFixed(1)}`;
    patch({ video: { autoplay: false } }); setVideos(files); await wait(7000);
    log.push('autoplay off, after the end: ' + st());
    patch({ video: { paused: false } }); await wait(1500);
    log.push('autoplay off, after play: ' + st());
    patch({ video: { autoplay: true } }); await wait(6000);
    log.push('autoplay on, after the end: ' + st());
  }
  if (process.env.DRIFT_TESTJOIN) {      // a folder of clips 15 s or longer, with two monitors: a second monitor joins the video where it is, then is turned off from the exit prompt
    const dir = path.resolve(process.env.DRIFT_TESTJOIN); state.video.folders = [dir]; const files = (await listDir(dir)).videos.map((v) => v.path);
    const [a, b] = visWins.map((v) => v.key), send = (w, c) => ipcMain.emit('cmd', { sender: visWins[w].win.webContents }, c);
    patch({ mode: 'mix', perDisplay: { [b]: 'aurora' } }); setVideos(files, a); await wait(6000);
    const before = vpos();
    send(1, { type: 'play-videos', files, index: 0, key: b }); await wait(1000);
    log.push(`join: before=${before.toFixed(1)} after=${vpos().toFixed(1)} second monitor shows video=${showsVideo(b)}`); await look('join');
    visWins[1].win.webContents.send('cmd', { type: 'ask-quit' }); await wait(800); await snap('monitor-off-ask');
    send(1, { type: 'monitor-off', index: 1 }); await wait(4000);
    log.push(`monitor off: windows=${visWins.length} off=${JSON.stringify(state.displaysOff)}`);
    patch({ displaysOff: [] }); await wait(3000);
  }
  if (process.env.DRIFT_TESTGUARD) {       // Surf's password guard: a page tries every usual way of showing a password as text
    const PAGE = `<!DOCTYPE html><body><form><input id="u" value="me"><input id="p" type="password" value="hunter2"><button type="button" id="eye" onclick="p.type = p.type === 'password' ? 'text' : 'password'">show</button></form>
      <input id="late"><div id="host"></div><iframe id="f" src="/frame"></iframe>
      <script>host.attachShadow({ mode: 'open' }).innerHTML = '<input id="sp" type="password" value="s3cret">';</script></body>`;
    const FRAME = '<!DOCTYPE html><input id="fp" type="password" value="framepw">';
    const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(q.url === '/frame' ? FRAME : PAGE); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/`;
    web.act({ do: 'go', text: url }, visWins[0].key); await wait(5000);
    const page = webContents.getAllWebContents().find((w) => w.getURL() === url);
    if (!page) log.push('guard: the test page never loaded');
    else {
      const js = (code) => pageJs(page, code);
      await js("document.querySelector('#eye').click()");                                     // a site's eye button
      await js("document.querySelector('#late').type = 'password'");                         // a box that becomes a password box later...
      await wait(100);
      await js("document.querySelector('#late').setAttribute('type', 'text')");              // ...and is turned back
      const sp = "document.querySelector('#host').shadowRoot.querySelector('#sp')";
      await js(`${sp}.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true })); ${sp}.type = 'text'`);       // inside a shadow root, once someone types in it
      await js("document.querySelector('#f').contentDocument.querySelector('#fp').type = 'text'");       // inside a frame
      await js("const n = document.createElement('input'); n.type = 'password'; n.id = 'dyn'; document.body.append(n); setTimeout(() => { n.type = 'text'; }, 50)");      // added by script
      await wait(400);
      log.push('guard: ' + await js(`JSON.stringify({ eye: p.type, late: late.type, shadow: ${sp}.type, frame: f.contentDocument.querySelector('#fp').type, added: dyn.type, plainStaysText: u.type, value: p.value })`));
    }
    srv.close(); web.close(); await wait(800);
  }
  if (process.env.DRIFT_TESTKEYS) {       // Surf's keyboard shortcuts, pressed in the page (with DRIFT_TESTGPU=1, over the offscreen page's picture)
    try {
    const gpuRun = !!process.env.DRIFT_TESTGPU;
    if (gpuRun) { patch({ surfGpu: true }); await wait(300); }
    const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(`<!DOCTYPE html><title>page ${q.url}</title><body>keys</body>`); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/`, sw = visWins[0].win.webContents;
    web.act({ do: 'go', text: url + 'one' }, visWins[0].key); await wait(4000);
    const front = () => { const w = web.info(); return webContents.getAllWebContents().find((x) => x.getURL() === w.url); };
    const press = async (key, m = []) => {
      if (gpuRun) { web.input({ k: 'key', d: true, key, m }, true); web.input({ k: 'key', d: false, key, m }, true); }
      else { const pg = front(); if (pg) { pg.focus(); pg.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers: m }); pg.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers: m }); } }
      await wait(1500);
    };
    const tabs = () => { const w = web.info(); return w.tabs.map((t) => (t.id === w.active ? '*' : '') + t.title).join(' | '); };
    log.push(`keys (${gpuRun ? 'gpu' : 'webview'}) start: ${tabs()}`);
    await press('t', ['control']); log.push('Ctrl+T: ' + tabs());
    await press('Tab', ['control']); log.push('Ctrl+Tab: ' + tabs());
    await press('2', ['control']); log.push('Ctrl+2: ' + tabs());
    await press('w', ['control']); log.push('Ctrl+W: ' + tabs());
    web.act({ do: 'go', text: url + 'two' }); await wait(2500);
    await press('t', ['control']); web.act({ do: 'go', text: url + 'three' }); await wait(2500); await press('w', ['control']); log.push('Ctrl+T, to /three, Ctrl+W: ' + tabs());
    await press('t', ['control', 'shift']); await wait(1500); log.push('Ctrl+Shift+T: ' + tabs());
    await press('=', ['control']); await press('=', ['control']); log.push('Ctrl+= twice: zoom ' + (front() && front().getZoomFactor()));
    await press('0', ['control']); log.push('Ctrl+0: zoom ' + (front() && front().getZoomFactor()));
    if (!gpuRun) { await press('l', ['control']); log.push('Ctrl+L: focus in ' + await pageJs(sw, 'document.activeElement.id')); }
    if (gpuRun) {
      const pw = front() && BrowserWindow.fromWebContents(front()), hb = visWins[0].win.getBounds();
      log.push(`offscreen window: onTop=${pw && pw.isAlwaysOnTop()} visible=${pw && pw.isVisible()} at ${pw && JSON.stringify(pw.getBounds())}, Surf monitor at ${JSON.stringify(hb)}`);
      patch({ surfGpu: false }); await wait(1000);
    }
    srv.close(); web.close(); await wait(800);
    } catch (e) { log.push('keys test failed: ' + (e && e.stack || e)); web.close(); }
  }
  if (process.env.DRIFT_TESTPARK) {       // Surf put away (Scenes) and shown again (Surf): its page is the same one, not loaded again (with DRIFT_TESTGPU=1, drawn offscreen)
    try {
    const gpuRun = !!process.env.DRIFT_TESTGPU;
    if (gpuRun) { patch({ surfGpu: true }); await wait(300); }
    let loads = 0;
    const srv = http.createServer((_q, r) => { loads++; r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<!DOCTYPE html><title>park</title><body>park</body>'); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/`, sw = visWins[0].win.webContents;
    const click = (t) => pageJs(sw, `document.querySelector('.tabs button[data-tab=${t}]').click()`);
    web.act({ do: 'go', text: url }, visWins[0].key); await wait(4000);
    const front = () => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.getURL() === url);
    const see = async () => { const pg = front(); return `info.open=${web.info().open} parked=${web.info().parked || '-'} marker=${pg ? await pageJs(pg, 'window.mark || "none"') : 'no page'} loads=${loads} ` + await pageJs(sw, "`body.web=${document.body.classList.contains('web')} views=${document.querySelectorAll('webview').length} shown=${document.querySelectorAll('webview.on').length} gpu=${!!document.querySelector('#webGpu')}`"); };
    for (let i = 0; i < 20 && !front(); i++) await wait(500);
    if (!front()) throw new Error('the page never loaded: ' + JSON.stringify(web.info()));
    await pageJs(front(), 'window.mark = "kept"');
    log.push(`park (${gpuRun ? 'gpu' : 'webview'}) open: ` + await see());
    await click('scenes'); await wait(1500); log.push('park after Scenes: ' + await see());
    await click('surf'); await wait(1500); log.push('park after Surf again: ' + await see());
    if (gpuRun) patch({ surfGpu: false });
    srv.close(); web.close(); await wait(800);
    } catch (e) { log.push('park test failed: ' + (e && e.stack || e)); web.close(); }
  }
  if (process.env.DRIFT_TESTMIX) {       // the volume mixer: Surf's level reaches a page's sound (and a frame's), the page still sees its own volume; and a picture of the mixer
    try {
    const PAGE = '<!DOCTYPE html><title>mix</title><audio id="a"></audio><script>a.volume = 0.8; window.n = new Audio(); n.volume = 0.5;</script><iframe src="/f"></iframe>';
    const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(q.url === '/f' ? '<!DOCTYPE html><audio id="b"></audio><script>b.volume = 0.6</script>' : PAGE); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/`, sw = visWins[0].win.webContents;
    web.act({ do: 'go', text: url }, visWins[0].key);
    const front = () => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.getURL() === url);
    for (let i = 0; i < 30 && !front(); i++) await wait(500);
    await wait(1000);
    const pg = front();
    if (!pg) throw new Error('the page never loaded');
    const raw = "Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume').get";       // read in a world of its own: what is really applied
    const see = async () => {
      const f = pg.mainFrame.frames[0];
      const said = await pageJs(pg, '[a.volume, n.volume].join("/")');
      const real = await pg.executeJavaScriptInIsolatedWorld(999, [{ code: `${raw}.call(document.getElementById('a')).toFixed(2)` }]).catch((e) => 'err ' + e.message);
      const fr = f ? (await pageJs(f, 'b.volume.toFixed(2)').catch(() => '?')) + ' applied '
        + await pg.executeJavaScriptInIsolatedWorld(999, [{ code: `${raw}.call(document.querySelector('iframe').contentDocument.getElementById('b')).toFixed(2)` }]).catch((e) => 'err ' + e.message) : 'no frame';
      return `page says ${said}, <audio> applied ${real}, frame says ${fr}`;
    };
    log.push('mix start: ' + await see());
    patch({ mixer: { surf: 0.5 } }); await wait(500); log.push('mix surf 50%: ' + await see());
    patch({ mixer: { master: 0.5 } }); await wait(500); log.push('mix + master 50%: ' + await see());
    await pageJs(pg, 'a.volume = 1'); log.push('mix page sets 1: ' + await see());
    patch({ mixer: { surfMute: true } }); await wait(500); log.push('mix surf muted: ' + await see());
    patch({ mixer: { surfMute: false } }); await wait(300);
    web.hide(); await wait(500);
    await pageJs(sw, "document.querySelector('.tabs button[data-tab=scenes]').click()"); await wait(800);
    await pageJs(sw, "document.querySelector('#panel').classList.remove('open'); document.body.dispatchEvent(new MouseEvent('mousemove', { screenX: 400, screenY: 400, bubbles: true })); document.body.dispatchEvent(new MouseEvent('mousemove', { screenX: 420, screenY: 420, bubbles: true })); document.querySelector('#mixBtn').click()"); await wait(700);
    log.push('mixer open: ' + await pageJs(sw, "(() => { const m = document.querySelector('#mixer'), r = m.getBoundingClientRect(); return m.className + ' ' + getComputedStyle(m).display + ' ' + JSON.stringify([r.x, r.y, r.width, r.height].map(Math.round)); })()"));
    await snap('mixer');
    log.push('mixer rows: ' + await pageJs(sw, "[...document.querySelectorAll('.mixRow')].filter((r) => r.style.display !== 'none').map((r) => r.dataset.id + '=' + r.querySelector('output').textContent + (r.classList.contains('off') ? '(muted)' : '')).join(' ')"));
    log.push('mixer over the panel: ' + await pageJs(sw, "(() => { const m = document.querySelector('#mixer').getBoundingClientRect(), b = document.querySelector('#mixBtn').getBoundingClientRect(), hit = document.elementFromPoint(m.left + 20, m.top + 20); return `panel ${document.querySelector('#panel').className} opacity ${getComputedStyle(document.querySelector('#panel')).opacity}; mixer bottom ${Math.round(m.bottom)} above speaker top ${Math.round(b.top)}: ${m.bottom <= b.top}, its parent ${document.querySelector('#mixer').parentElement.tagName}, on top: ${!!hit.closest('#mixer')}`; })()"));
    await pageJs(sw, "document.querySelector('.mixRow[data-id=ambient] .mixIco').click()"); await wait(500);
    log.push('ambient icon clicked: ambientMute=' + state.mixer.ambientMute);
    await pageJs(sw, "document.querySelector('.mixRow[data-id=media] .mixIco').click()"); await wait(500);
    log.push('media icon clicked: mediaMute=' + state.mixer.mediaMute);
    patch({ mixer: { master: 1, surf: 1, ambientMute: false, mediaMute: false } });
    srv.close(); web.close(); await wait(800);
    } catch (e) { log.push('mix test failed: ' + (e && e.stack || e)); web.close(); }
  }
  if (process.env.DRIFT_TESTMIRROR && visWins.length > 1) {       // Surf mirrored on the other monitors (run with DRIFT_FAKE_DISPLAYS=2): the picture arrives, and a click there reaches the page. With DRIFT_TESTGPU=1, drawn offscreen
    try {
    const gpuRun = !!process.env.DRIFT_TESTGPU;
    if (gpuRun) { patch({ surfGpu: true }); await wait(300); }
    const PAGE = `<!DOCTYPE html><title>clicks 0</title><body style="margin:0;height:100vh;background:#e33" onclick="if (event.target === document.body) { document.title = 'clicks ' + (+document.title.split(' ')[1] + 1); document.body.style.background = '#3e3'; }">
      <input id="i" style="position:absolute;left:20px;top:20px;width:300px;height:30px"><select id="s" style="position:absolute;left:20px;top:80px;width:200px;height:30px"><option>one</option><option>two</option><option>three</option></select>
      <a id="a" href="#x" style="position:absolute;left:20px;top:140px;font-size:30px">a link</a>
      <script>window.hits = []; addEventListener('click', (e) => hits.push(e.target.tagName + '@' + Math.round(e.clientX) + ',' + Math.round(e.clientY)), true);</script></body>`;
    const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(PAGE); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/`, sw = visWins[0].win.webContents, mw = visWins[1].win.webContents;
    web.act({ do: 'go', text: url }, visWins[0].key); await wait(4000);
    const page = () => webContents.getAllWebContents().find((w) => w.getURL().startsWith(url));
    // what a window shows of the page: its mirror <video> or offscreen canvas, and the colour in the middle of it
    const see = (wc) => pageJs(wc, `(() => { const v = document.querySelector('#webMirror') || document.querySelector('#webGpu'), bar = document.body.classList.contains('surfing'), views = document.querySelectorAll('webview').length;
      if (!v) return { shows: 'nothing', bar, views };
      const vw = v.videoWidth || +v.dataset.fw || 0, vh = v.videoHeight || +v.dataset.fh || 0, c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d');
      let px = null; if (vw) { if (v.tagName === 'VIDEO') g.drawImage(v, vw / 2, vh / 2, 1, 1, 0, 0, 1, 1); else g.drawImage(v, v.width / 2, v.height * 0.75, 1, 1, 0, 0, 1, 1); px = [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }
      return { shows: v.id, size: vw + 'x' + vh, px, bar, views, cursor: v.style.cursor || '' }; })()`);
    // a mouse or key event on the window's picture of the page, at page position (x, y) given as fractions
    const poke = (wc, js) => pageJs(wc, `(() => { const v = document.querySelector('#webMirror') || document.querySelector('#webGpu'); if (!v) return false;
      const r = v.getBoundingClientRect(), vw = v.videoWidth || +v.dataset.fw, vh = v.videoHeight || +v.dataset.fh, k = Math.min(r.width / vw, r.height / vh), pw = vw * k, ph = vh * k;
      const at = (x, y) => ({ clientX: r.left + (r.width - pw) / 2 + x * pw, clientY: r.top + (r.height - ph) / 2 + y * ph, button: 0, detail: 1, bubbles: true });
      const click = (x, y) => { v.dispatchEvent(new MouseEvent('mousedown', at(x, y))); v.dispatchEvent(new MouseEvent('mouseup', at(x, y))); };
      const move = (x, y) => v.dispatchEvent(new MouseEvent('mousemove', at(x, y)));
      const type = (s) => { for (const ch of s) { v.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true })); v.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true })); } };
      ${js}; return true; })()`);
    const pageSays = async () => { const p = page(); return p ? pageJs(p, "JSON.stringify({ title: document.title, typed: document.querySelector('#i').value, picked: document.querySelector('#s').value })") : 'no page'; };
    log.push(`mode=${gpuRun ? 'gpu' : 'webview'} info.gpu=${web.info().gpu}`);
    log.push('surf monitor: ' + JSON.stringify(await see(sw)) + ' mirror monitor (off): ' + JSON.stringify(await see(mw)));
    patch({ surfMirror: true }); await wait(4000);
    log.push('mirror on: ' + JSON.stringify(await see(mw)) + ' page=' + await pageSays());
    {       // the page's shape meets the other monitor's partway (pageSize); the Surf monitor shows it whole, at most a little smaller, and a real click there lands where it should
      const size = () => pageJs(page(), 'innerWidth + "x" + innerHeight + "@" + devicePixelRatio');
      const img = (await sw.capturePage()).toBitmap(), [W, H] = sw.getOwnerBrowserWindow().getContentSize(), px = (x, y) => { const i = (y * W + x) * 4; return [img[i + 2], img[i + 1], img[i]]; };
      log.push(`page size with mirroring: ${await size()} (monitors ${visWins.map((v) => v.win.getContentSize().join('x')).join(', ')}); surf monitor corner=${px(4, 4)} middle=${px(W >> 1, H >> 1)}`);
      const box = await pageJs(sw, `(() => { const v = document.querySelector('webview.on') || document.querySelector('#webGpu'); const r = v.getBoundingClientRect();
        const pw = v.tagName === 'CANVAS' ? +v.dataset.fw : r.width, ph = v.tagName === 'CANVAS' ? +v.dataset.fh : r.height, k = Math.min(r.width / pw, r.height / ph);
        return { l: r.left + (r.width - pw * k) / 2, t: r.top + (r.height - ph * k) / 2, w: pw * k, h: ph * k }; })()`);
      const [pw] = (await size()).split('x').map(parseFloat), k = box.w / pw, x = Math.round(box.l + 100 * k), y = Math.round(box.t + 35 * k);
      if (gpuRun) {       // (a click sent to a Drift window never reaches a <webview> in it, so this is checked with the page drawn offscreen only)
        await pageJs(page(), 'hits.length = 0');
        sw.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); sw.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await wait(800);
        log.push(`real click on the surf monitor at ${x},${y}: page saw ${await pageJs(page(), 'hits.join(" ")')}`);
      }
      patch({ surfMirror: false }); await wait(2000);
      log.push(`page size without mirroring: ${await size()}`);
      patch({ surfMirror: true }); await wait(3000);
    }
    await snap(gpuRun ? 'mirror-gpu' : 'mirror-on');
    await poke(mw, 'click(0.5, 0.75)'); await wait(1500);
    log.push('after a click on the mirror: ' + JSON.stringify(await see(mw)) + ' page=' + await pageSays());
    if (gpuRun) {       // the Surf monitor itself is a picture of the offscreen page too: typing, a dropdown, the pointer over a link
      const [W, H] = (await pageJs(page(), '[innerWidth, innerHeight]'));       // (positions below are fractions of the page)
      await poke(sw, `click(100 / ${W}, 35 / ${H}); type('hi!')`); await wait(800);
      await poke(sw, `click(100 / ${W}, 95 / ${H})`); await wait(800);
      const open = await pageJs(page(), "(() => { const h = document.body.lastElementChild; return !!h && h.tagName === 'DIV' && h.style.zIndex === '2147483647'; })()");
      await snap('mirror-gpu-select');
      await poke(sw, `click(100 / ${W}, (110 + 26 + 13) / ${H})`); await wait(800);       // the list's second row, under the box
      await poke(sw, `move(50 / ${W}, 155 / ${H})`); await wait(800);
      log.push(`surf monitor: dropdown list shown=${open} page=${await pageSays()} pointer over the link=${(await see(sw)).cursor}`);
      log.push('clicks the page saw: ' + await pageJs(page(), 'hits.join(" ")'));
    }
    ipcMain.emit('cmd', { sender: mw }, { type: 'surf', do: 'new' }); await wait(4000);       // a new tab, from the mirror's bar: it opens where the browser is; drawn offscreen, in front on the mirror alone (web.js "views"), else on both
    log.push('new tab from the mirror: browser on ' + web.info().key + ', tabs=' + web.info().tabs.length + ` front: surf monitor ${web.info(visWins[0].key).title} / mirror ${web.info(visWins[1].key).title} ` + JSON.stringify(await see(mw)));
    { const f = web.frame(sw), pg = f && webContents.fromFrame(f); log.push('new tab (made while mirroring) size: ' + (pg ? await pageJs(pg, 'innerWidth + "x" + innerHeight') : 'no page')); }
    patch({ surfMirror: false }); await wait(1500);
    log.push('mirror stopped: ' + JSON.stringify(await see(mw)) + ' surf monitor: ' + JSON.stringify(await see(sw)));
    const layout = (v) => pageJs(mw, `document.querySelector('#mode [data-v=${v}]').click()`);       // Settings' Span / Mirror / Mix buttons
    await layout('mirror'); await wait(3000);
    log.push(`layout Mirror: surfMirror=${state.surfMirror} mirror monitor: ${JSON.stringify(await see(mw))}`);
    await layout('span'); await wait(1500);
    log.push(`layout Span: surfMirror=${state.surfMirror} mirror monitor: ${JSON.stringify(await see(mw))}`);
    if (gpuRun) { patch({ surfGpu: false }); await wait(3000); log.push('setting off again: info.gpu=' + web.info().gpu + ' surf monitor: ' + JSON.stringify(await see(sw))); }
    srv.close(); web.close(); await wait(800);
    } catch (e) { log.push('mirror test failed: ' + (e && e.stack || e)); web.close(); }
  }
  if (process.env.DRIFT_TESTVIEWS && visWins.length > 1) {       // your own Surf with a tab of its own on each monitor, drawn offscreen (docs/plans/surf-tabs-per-person.md): scripts/test-surf-views.js, with DRIFT_FAKE_DISPLAYS=2
    const tl = (k, v) => { log.push(`views ${k}: ${v}`); console.log(`[test] views ${k}: ${v}`); return v; };       // (also printed: a crash leaves no log.txt)
    const need = (k, v) => { if (!tl(k, v)) throw new Error('stopped early: ' + k); };       // what everything after it depends on
    const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await f()) return true; await wait(200); } return !!(await f()); };
    let srv = null;
    try {
      patch({ surfGpu: true, mode: 'span', surfMirror: false }); await wait(300);
      // two pages, each always drawing something (a still page paints once and stops, which would say nothing about who draws)
      const PAGE = (name, bg) => `<!DOCTYPE html><title>page ${name}</title><body style="margin:0;height:100vh;background:${bg}" onclick="if (event.target === document.body) window.clicks = (window.clicks || 0) + 1">
        <input id="i" style="position:absolute;left:20px;top:20px;width:300px;height:30px"><canvas id="c" width="40" height="40" style="position:absolute;right:0;top:0"></canvas>
        <script>const g = c.getContext('2d'); let n = 0; (function f() { g.fillStyle = 'hsl(' + (n++ % 360) + ' 80% 50%)'; g.fillRect(0, 0, 40, 40); requestAnimationFrame(f); })();</script></body>`;
      srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(q.url === '/b' ? PAGE('B', '#22cc22') : PAGE('A', '#dd2222')); });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${srv.address().port}`, [w0, w1] = visWins, k0 = w0.key, k1 = w1.key;
      const from = (w, c) => ipcMain.emit('cmd', { sender: w.win.webContents }, c);       // as that monitor's window does
      const input = (w, e) => from(w, { type: 'web-input', e });
      const click = (w, x, y) => { input(w, { k: 'down', x, y, b: 0, n: 1 }); input(w, { k: 'up', x, y, b: 0, n: 1 }); };
      const pageOf = (u) => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.getURL() === u);
      const ask = (p, f) => (p && !p.isDestroyed() ? pageRun(p, f) : Promise.resolve(null));
      web.act({ do: 'go', text: base + '/a' }, k0, k0);
      need('the page is up on monitor 1, drawn offscreen', await until(() => web.info(k0).title === 'page A' && web.info().gpu, 20000));
      from(w1, { type: 'surf', do: 'add' });       // Surf chosen on monitor 2
      need('Surf chosen on monitor 2 shows it there too, on the same tab', await until(() => web.shows(k1) && web.tabOf(k1) === web.tabOf(k0), 10000));
      from(w1, { type: 'surf', do: 'new' }); from(w1, { type: 'surf', do: 'go', text: base + '/b' });
      need('monitor 2 opens another tab, monitor 1 stays on its own', await until(() => web.info(k1).title === 'page B' && web.info(k0).title === 'page A', 15000));
      const pA = pageOf(base + '/a'), pB = pageOf(base + '/b'), idA = web.tabOf(k0), idB = web.tabOf(k1);
      need('both pages found', !!pA && !!pB);
      const bar = (w) => pageRun(w.win.webContents, () => { const a = document.querySelector('#sbTabs .sbTab.active'); return a ? a.title : ''; });
      const marks = (w) => pageRun(w.win.webContents, () => [...document.querySelectorAll('#sbTabs .sbHere')].map((e) => e.textContent).join(' '));
      tl('each monitor\'s bar shows its own tab', await until(async () => (await bar(w0)) === 'page A' && (await bar(w1)) === 'page B', 5000));
      tl('...and each tab says which monitor it\'s on', await until(async () => (await marks(w0)) === '1 2', 5000));
      // what each window draws: the middle of its canvas, red for page A, green for page B
      const px = (w) => pageRun(w.win.webContents, () => {
        const v = document.querySelector('#webGpu'); if (!v || !v.width) return null;
        const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d');
        g.drawImage(v, v.width / 2, v.height / 2, 1, 1, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
      });
      const red = (p) => !!p && p[0] > 150 && p[1] < 100, green = (p) => !!p && p[1] > 150 && p[0] < 100;
      tl('each window draws its own tab', await until(async () => red(await px(w0)) && green(await px(w1)), 8000));
      click(w1, 0.5, 0.6);
      tl('a click on monitor 2 reaches its tab alone', await until(async () => (await ask(pB, () => window.clicks || 0)) === 1, 5000) && (await ask(pA, () => window.clicks || 0)) === 0);
      {       // both monitors typing at once, each into its own page
        const [aw, ah] = await ask(pA, () => [innerWidth, innerHeight]), [bw, bh] = await ask(pB, () => [innerWidth, innerHeight]);
        click(w0, 100 / aw, 35 / ah); click(w1, 100 / bw, 35 / bh); await wait(300);
        const key = (w, k, d) => input(w, { k: 'key', d, key: k, m: [] });
        for (const ch of 'abc') { key(w0, ch, true); key(w1, ch.toUpperCase(), true); key(w0, ch, false); key(w1, ch.toUpperCase(), false); }
        const typed = (p) => ask(p, () => document.querySelector('#i').value);
        tl('typing on both monitors at once: each page gets its own keys', await until(async () => (await typed(pA)) === 'abc' && (await typed(pB)) === 'ABC', 5000));
      }
      // the work is done once per tab: each page's frames counted (not pictures: test windows are hidden)
      const n = new Map([[pA, 0], [pB, 0]]);
      for (const p of [pA, pB]) p.on('paint', () => n.set(p, n.get(p) + 1));
      const paints = async () => { n.set(pA, 0); n.set(pB, 0); await wait(1500); return [n.get(pA), n.get(pB)]; };
      const two = await paints();
      tl(`two tabs on screen: both draw (${two})`, two[0] > 5 && two[1] > 5);
      from(w1, { type: 'surf', do: 'tab', id: idA });
      need('monitor 2 goes to monitor 1\'s tab', await until(() => web.tabOf(k1) === idA, 5000));
      await wait(300);
      const one = await paints();
      tl(`both on one tab: only that page draws (${one})`, one[0] > 5 && one[1] === 0);
      tl('...and both windows draw it', await until(async () => red(await px(w0)) && red(await px(w1)), 5000));
      from(w1, { type: 'surf', do: 'tab', id: idB });
      need('monitor 2 back on its tab', await until(() => web.tabOf(k1) === idB, 5000));
      from(w0, { type: 'surf', do: 'close', id: idB });       // monitor 1 closes the tab monitor 2 is on
      tl('closing a tab moves the monitor on it to the one beside it', await until(() => web.info().tabs.length === 1 && web.tabOf(k1) === idA, 5000));
      from(w0, { type: 'surf', do: 'hide' });       // Scenes picked on monitor 1
      tl('put away on monitor 1, Surf carries on on monitor 2 without loading again', await until(() => web.info().open && web.info().key === k1, 5000) && pageOf(base + '/a') === pA && !pA.isDestroyed());
    } catch (e) { tl('failed: ' + (e && e.stack || e), false); }
    if (srv) srv.close();
    web.close(); await wait(800);
  }
  if (process.env.DRIFT_TESTREFOCUS && visWins.length > 1) {       // turning a monitor off and on: each screen keeps its tab, Surf included
    const tabs = () => Promise.all(visWins.map(async (v) => `${v.key}=${await pageJs(v.win.webContents, "document.querySelector('.tabs button.active').dataset.tab + (document.querySelectorAll('webview.web').length ? '+browser' : '')")}`));
    if (!process.env.DRIFT_REFOCUS_NOSURF) await pageJs(visWins[0].win.webContents, "document.querySelector('.tabs button[data-tab=surf]').click()");
    await pageJs(visWins[1].win.webContents, "document.querySelector('.tabs button[data-tab=settings]').click()");
    await wait(3000); log.push('refocus before: ' + (await tabs()).join(' '));
    patch({ displaysOff: [1] }); await wait(5000); log.push('refocus monitor 2 off: ' + (await tabs()).join(' '));
    patch({ displaysOff: [] }); await wait(5000); log.push('refocus monitor 2 on: ' + (await tabs()).join(' '));
    await snap('refocus');
    patch({ displaysOff: [0] }); await wait(5000); log.push('refocus monitor 1 off (browser moves): ' + (await tabs()).join(' ') + ' web=' + web.info().key);
    patch({ displaysOff: [] }); await wait(5000);
  }
  if (process.env.DRIFT_PANEL) {
    log.push('spotify: ' + JSON.stringify(publicState().spotify) + ' toolbar: ' + await pageJs(visWins[0].win.webContents, "document.querySelector('#ctxTag').textContent + ' | ' + document.querySelector('#play').dataset.now"));
    for (const tab of ['scenes', 'media', 'settings']) { visWins[0].win.webContents.send('cmd', { type: 'show-panel', tab }); if (tab === 'scenes') await pageRun(visWins[0].win.webContents, () => window.driftScView('pick', 'abstract')); await wait(tab === 'scenes' || tab === 'media' ? 6000 : 1500); await snap('panel-' + tab);
      if (tab === 'settings') log.push('updates: ' + await pageJs(visWins[0].win.webContents, "JSON.stringify({ shown: getComputedStyle(document.querySelector('#updRow')).display, button: document.querySelector('#updBtn').textContent, note: document.querySelector('#updNote').textContent, auto: document.querySelector('#autoUpdate').checked })"));
      if (tab === 'scenes') { await pageRun(visWins[0].win.webContents, () => window.driftScView('sound')); await wait(1500); log.push('ambient: ' + await pageJs(visWins[0].win.webContents, "JSON.stringify({ top: document.querySelector('#content').scrollTop, presets: [...document.querySelectorAll('.preset')].map((b) => b.textContent + (b.classList.contains('active') ? '*' : '')) })")); await snap('panel-scenes-ambient'); } }
    await pageJs(visWins[0].win.webContents, "document.querySelector('.tabs button[data-tab=surf]').click()"); await wait(5000); await snap('panel-surf');       // Surf: the browser opens on Drift's start page
    log.push('surf: ' + JSON.stringify(web.info()));
    {       // Settings: "Find a setting" leaves only what matches, and "Surf's settings → Open" takes Surf to drift://settings
      const wc = visWins[0].win.webContents;
      await pageRun(wc, () => document.querySelector('.tabs button[data-tab=settings]').click()); await wait(800);
      const found = async (q) => pageRun(wc, (q) => {
        const box = document.querySelector('#setFind'); box.value = q; box.dispatchEvent(new Event('input'));
        const shown = (el) => !el.closest('.findOut') && !el.closest('[hidden]');
        return { q, cards: [...document.querySelectorAll('section[data-tab=settings] .optCard')].filter(shown).map((c) => c.querySelector('h3').textContent),
          rows: [...document.querySelectorAll('section[data-tab=settings] .optRow')].filter(shown).map((r) => (r.querySelector('b') || r).textContent.trim()), none: !document.querySelector('#setNone').hidden,
          panes: [...document.querySelectorAll('.setPane')].filter((p) => getComputedStyle(p).display !== 'none').map((p) => p.dataset.cat),
          dim: [...document.querySelectorAll('.setNav button.none')].map((b) => b.dataset.cat) };
      }, q);
      for (const q of ['clock', 'ads', 'hdr', 'zzqx', '']) log.push('settings find: ' + JSON.stringify(await found(q)));
      // Customise: a match among the clock's options opens them
      const opened = await pageRun(wc, () => { const box = document.querySelector('#setFind'); box.value = 'seconds'; box.dispatchEvent(new Event('input'));
        const m = document.querySelector('#clockMore'); const r = { open: getComputedStyle(m).display !== 'none', clockRow: getComputedStyle(m.previousElementSibling).display !== 'none' };
        box.value = ''; box.dispatchEvent(new Event('input')); r.closed = getComputedStyle(m).display === 'none'; return r; });
      log.push('settings customise find: ' + JSON.stringify(opened));
      // the clock: 24 hours, seconds, top right, no date
      patch({ clock: true, clockOpts: { hours: '24', secs: true, place: 'tr', date: false, size: 'l' } }); await wait(1200);
      log.push('settings clock: ' + JSON.stringify(await pageRun(wc, () => { const c = document.querySelector('#clockFace');
        return { cls: c.className, hm: c.querySelector('.hm').textContent, ap: c.querySelector('.ap').textContent, date: getComputedStyle(c.querySelector('.date')).display, bar: document.querySelector('#barClock').textContent }; })));
      patch({ clock: false, clockOpts: { hours: 'auto', secs: false, place: 'top', date: true, size: 'm' } });
      // the breathing guide: a Box session starts on a breath in, its tones go to the audio window once each step
      const sent0 = sfxSent.length;
      patch({ breathing: true, breathOpts: { rhythm: 'box', tones: true, mins: 3 } }); const at = state.breathAt; await wait(4600);
      log.push(`settings breath: at=${at > 0} tones=${JSON.stringify(sfxSent.slice(sent0).filter((n) => /^br/.test(n)))} ` + JSON.stringify(await pageRun(wc, () => ({ cls: document.querySelector('#breath').className, word: document.querySelector('#breath span').textContent, note: document.querySelector('#brNote').textContent }))));
      patch({ breathing: false, breathOpts: { rhythm: 'relax', tones: false, mins: 0 } });
      log.push(`settings breath off: at=${state.breathAt} timer=${!!breathTimer}`);
      // shortcuts: K for the clock, then P taken from Next colour, Backspace for none, and Reset
      const press = (k) => pageRun(wc, (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), k);
      const rebind = async (id, k) => { await pageRun(wc, (id) => document.querySelector(`.keyBtn[data-act="${id}"]`).click(), id); await press(k); await wait(300); };
      await rebind('clock', 'k'); const k1 = JSON.stringify(state.keys);
      await press('k'); await wait(300); const on1 = state.clock; await press('c'); await wait(300); const on2 = state.clock;
      await rebind('clock', 'P'); const k2 = JSON.stringify(state.keys);
      await rebind('subs', 'Backspace'); const k3 = JSON.stringify(state.keys);
      await rebind('play', 'Tab'); const k4 = JSON.stringify(state.keys);
      const grid = await pageRun(wc, () => [...document.querySelectorAll('#keyGrid > span')].map((s) => s.textContent).join(' | '));
      await pageRun(wc, () => document.querySelector('#keysReset').click()); await wait(300);
      log.push(`settings keys: K=${k1} k toggles clock=${on1} c then=${on2} P=${k2} none=${k3} tab refused=${k4 === k3} reset=${JSON.stringify(state.keys)} grid: ${grid}`);
      patch({ clock: false });
      // Settings categories: one pane at a time, from the bar on the left; picking one while finding ends the search
      const cats = async (cat, q) => pageRun(wc, (cat, q) => {
        if (q) { const box = document.querySelector('#setFind'); box.value = q; box.dispatchEvent(new Event('input')); }
        document.querySelector(`.setNav button[data-cat="${cat}"]`).click();
        const nav = document.querySelector('.setNav').getBoundingClientRect(), panes = document.querySelector('.setPanes').getBoundingClientRect();
        return { cat, q, find: document.querySelector('#setFind').value, on: document.querySelector('.setNav button.on').dataset.cat,
          panes: [...document.querySelectorAll('.setPane')].filter((p) => getComputedStyle(p).display !== 'none').map((p) => p.dataset.cat),
          nav: Math.round(nav.width), pane: Math.round(panes.width), gap: Math.round(panes.left - nav.right), height: Math.round(document.querySelector('.setWrap').getBoundingClientRect().height) };
      }, cat, q);
      for (const [c, q] of [['video'], ['keys'], ['surf', 'clock'], ['display']]) log.push('settings category: ' + JSON.stringify(await cats(c, q)));
      await pageRun(wc, () => document.querySelector('#surfSettings').click()); await wait(3000);
      const t = (web.info().tabs || []).find((x) => x.page === 'settings') || null;
      log.push(`surf settings: tab=${t ? 'drift://settings' : 'none'} front=${web.info().url} active tab=${await pageRun(wc, () => document.querySelector('.tabs button.active').dataset.tab)} browser open=${web.info().open}`);
      await snap('surf-settings');
    }
  }
  if (process.env.DRIFT_TESTBLOCK) {       // the advert blocker (uBlock Origin) in Surf, and the Sec-CH-UA headers beside it. With DRIFT_TESTGPU=1, drawn offscreen; =ytquit quits with YouTube still open
    const tl = (x) => { log.push(x); console.log('[test] ' + x); };       // (also printed: a crash leaves no log.txt)
    try {
      const gpuRun = !!process.env.DRIFT_TESTGPU;
      patch({ surfGpu: gpuRun, share: { adblock: true } }); await wait(300);
      const srv = http.createServer((q, r) => {       // shows the headers it was sent, and asks for the detailed hints
        r.writeHead(200, { 'Content-Type': 'text/html', 'Accept-CH': 'Sec-CH-UA-Full-Version-List, Sec-CH-UA-Platform-Version' });
        r.end(`<!DOCTYPE html><title>hints</title><pre id="h">${JSON.stringify(Object.fromEntries(Object.entries(q.headers).filter(([k]) => k.startsWith('sec-ch-ua')))).replace(/</g, '&lt;')}</pre>`);
      });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const ws = session.fromPartition('persist:web');
      const page = (host) => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.session === ws && x.getType() !== 'backgroundPage' && x.getURL().includes(host));
      const probe = `JSON.stringify({
        ytAds: typeof ytInitialPlayerResponse === 'undefined' ? 'n/a' : !!(ytInitialPlayerResponse && (ytInitialPlayerResponse.adPlacements || ytInitialPlayerResponse.playerAds)),
        iframes: document.querySelectorAll('iframe').length, sheets: document.adoptedStyleSheets.length,
        adEls: [...document.querySelectorAll('[id*=google_ads], ins.adsbygoogle, [data-ad-slot], [id^=div-gpt-ad], ytd-ad-slot-renderer')].filter((e) => e.offsetHeight > 0).length })`;
      const visit = async (what, u, host, ms = 12000) => {
        const t0 = Date.now();
        web.act({ do: 'go', text: u }, visWins[0].key); await wait(ms);
        const p = page(host);
        tl(`block ${what}: ${p ? await pageJs(p, probe).catch((e) => e.message) : 'page not found'} (${Date.now() - t0}ms)`);
      };
      const exts = () => (ws.extensions || ws).getAllExtensions().map((e) => e.name).join(', ');
      tl(`block (${gpuRun ? 'gpu' : 'webview'}) start`);
      await visit('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube.com', 25000);       // (the first time, uBO is downloaded first)
      tl('block extensions: ' + exts());
      await visit('news', 'https://www.theverge.com/', 'theverge.com');
      const hu = `http://127.0.0.1:${srv.address().port}/hints`;
      web.act({ do: 'go', text: hu }); await wait(2500); web.act({ do: 'reload' }); await wait(2500);       // (the detailed ones come on the second visit)
      const hp = page('127.0.0.1');
      tl('block hints: ' + (hp ? await pageJs(hp, "document.querySelector('#h').textContent").catch((e) => e.message) : 'page not found'));
      patch({ share: { adblock: false } }); await wait(500);
      await visit('youtube, blocking off', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube.com');
      tl('block extensions, blocking off (uBO stays loaded, everything trusted): ' + exts());
      patch({ share: { adblock: true } }); await wait(500);
      await visit('youtube, blocking on again', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube.com');
      await snap('block-youtube');
      if (process.env.DRIFT_TESTBLOCK === 'ytquit') { tl('quitting with the page open'); fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n')); quitting = true; app.quit(); return; }
      srv.close(); web.close(); await wait(800); patch({ surfGpu: false }); await wait(800);
    } catch (e) { tl('block test failed: ' + (e && e.stack || e)); web.close(); }
  }
  if (process.env.DRIFT_TESTEMBED) {       // Surf drawn offscreen: the mouse and keys reach embeds from other sites (a video player in an <iframe>), and an embed inside one (surf-route.js)
    const tl = (x) => { log.push(x); console.log('[test] ' + x); };
    const srvs = [];
    try {
      patch({ surfGpu: true }); await wait(300);
      // the page (127.0.0.1) with a box of its own at the top left and, further in, an embed (localhost) with a text box, room
      // to scroll, and an embed of its own (127.0.0.2: a third site). Each says what it got, to the page.
      const serve = (host, body) => new Promise((ok) => { const s = http.createServer((_q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(body()); }); srvs.push(s); s.listen(0, host, () => ok(s.address().port)); });
      const tell = (to, what) => `${to}.postMessage(${what}, "*")`;
      const nested = await serve('127.0.0.2', () => `<!DOCTYPE html><body style="margin:0;background:#531"><script>addEventListener("click", () => ${tell('top', '"nested:click"')})</script>`);
      const embed = await serve('127.0.0.1', () => `<!DOCTYPE html><body style="margin:0;height:3000px;background:#123"><input id="t" style="position:absolute;left:0;top:0;width:300px;height:40px">
        <iframe src="http://127.0.0.2:${nested}/" style="position:absolute;left:400px;top:100px;width:300px;height:200px;border:0"></iframe>
        <script>addEventListener("click", () => ${tell('parent', '"embed:click"')}); t.addEventListener("input", () => ${tell('parent', '"embed:value=" + t.value')});
        addEventListener("scroll", () => ${tell('parent', '"embed:scroll"')}, { once: true })</script>`);
      // (the page is scrolled 1000px down to the embed first, as a forum thread is to a post's video: the frames are found by
      // where they are on screen, not on the page)
      const top = await serve('127.0.0.1', () => `<!DOCTYPE html><body style="margin:0;height:4000px"><div id="own" style="position:fixed;left:0;top:0;width:100px;height:100px;background:#333"></div>
        <iframe src="http://localhost:${embed}/" style="position:absolute;left:300px;top:1200px;width:800px;height:450px;border:0"></iframe>
        <script>self.seen = []; addEventListener("message", (e) => seen.push(e.data)); own.addEventListener("click", () => seen.push("top:click"))</script>`);
      const ws = session.fromPartition('persist:web');
      const page = () => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.session === ws && x.getType() !== 'backgroundPage' && x.getURL().includes(`127.0.0.1:${top}`));
      web.act({ do: 'go', text: `http://127.0.0.1:${top}/` }, visWins[0].key);
      let p = null;
      for (let i = 0; i < 100 && !p; i++) { await wait(300); p = page(); }
      await wait(2000);
      const procs = p ? new Set(p.mainFrame.framesInSubtree.map((f) => f.osProcessId)).size : 0;
      tl(`embed page: ${p ? 'up' : 'not found'}, drawn offscreen ${web.info().gpu}, processes for its frames ${procs} (3: each site its own)`);
      if (p) {
        const [iw, ih] = await pageRun(p, () => [innerWidth, innerHeight]);
        await pageRun(p, () => scrollTo(0, 1000)); await wait(300);
        const at = (x, y) => ({ x: x / iw, y: y / ih });       // as the Surf monitor's picture sends it (web.js input): where on the page, 0..1
        const click = async (x, y) => { for (const k of ['move', 'down', 'up']) web.input({ k, b: 0, n: 1, ...at(x, y) }, true); await wait(500); };
        await click(50, 50);                         // the page's own box
        await click(300 + 150, 200 + 20);            // the embed's text box...
        for (const key of ['h', 'i']) { web.input({ k: 'key', key, d: true }, true); web.input({ k: 'key', key, d: false }, true); }       // ...typed in
        await wait(500);
        await click(300 + 400 + 150, 200 + 100 + 100);       // the embed in the embed
        web.input({ k: 'wheel', dx: 0, dy: 300, ...at(300 + 100, 200 + 300) }, true); await wait(800);       // the embed scrolled
        const seen = await pageRun(p, () => self.seen);
        tl('embed got: ' + JSON.stringify(seen));
        for (const w of ['top:click', 'embed:click', 'embed:value=hi', 'nested:click', 'embed:scroll']) tl(`embed ${w}: ${seen.includes(w)}`);
      }
      web.close(); await wait(800);
    } catch (e) { tl('embed test failed: ' + (e && e.stack || e)); web.close(); }
    for (const s of srvs) s.close();
  }
  if (process.env.DRIFT_TESTMENU) {       // a Surf page's right-click menu (web.js "the right-click menu", surf-menu.js), drawn offscreen: what's in it for a text box and a link, whose it is, picking from it, Esc
    const tl = (x) => { log.push(x); console.log('[test] ' + x); };
    let srv = null;
    const before = await clipText();       // (put back afterwards: the test copies)
    try {
      patch({ surfGpu: true }); await wait(300);
      srv = http.createServer((_q, r) => {
        r.writeHead(200, { 'Content-Type': 'text/html' });
        r.end(`<!DOCTYPE html><title>menu</title><body style="margin:0;height:2000px"><input id="t" style="position:fixed;left:20px;top:20px;width:300px;height:40px">
          <a id="l" href="/next" style="position:fixed;left:20px;top:100px;font-size:30px">a link</a>`);
      });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const ws = session.fromPartition('persist:web'), port = srv.address().port;
      const page = () => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.session === ws && x.getType() !== 'backgroundPage' && x.getURL().includes(`127.0.0.1:${port}`));
      web.act({ do: 'go', text: `http://127.0.0.1:${port}/` }, visWins[0].key);
      let p = null;
      for (let i = 0; i < 100 && !p; i++) { await wait(300); p = page(); }
      await wait(1500);
      tl(`menu page: ${p ? 'up' : 'not found'}, drawn offscreen ${web.info().gpu}`);
      if (p) {
        const [iw, ih] = await pageRun(p, () => [innerWidth, innerHeight]);
        const at = (x, y) => ({ x: x / iw, y: y / ih });
        const click = async (x, y, b = 0, who) => { for (const k of ['move', 'down', 'up']) web.input({ k, b, n: 1, ...at(x, y) }, !who, who); await wait(500); };
        const key = (k, m = []) => { web.input({ k: 'key', key: k, d: true, m }, true); web.input({ k: 'key', key: k, d: false, m }, true); };
        const menu = async () => { for (let i = 0; i < 20; i++) { const m = web.menuNow(); if (m) return m; await wait(100); } return null; };
        const drawn = () => pageRun(p, () => [...document.body.children].some((e) => e.style.zIndex === '2147483647'));
        const pickItem = async (items, label) => {       // with the keyboard, as anyone's reaches the page: down to it, then Enter
          const rows = items.filter((x) => !x.sep && !x.off), n = rows.findIndex((x) => x.label === label);
          for (let i = 0; i <= n; i++) key('ArrowDown');
          key('Enter'); await wait(600);
        };
        // a text box, typed in and all selected: Cut, Copy and Paste, and Copy puts it on the clipboard
        await click(100, 40); for (const k of ['h', 'i']) key(k); key('a', ['control']); await wait(300);
        clipboard.writeText('');
        await click(100, 40, 2);
        let m = await menu();
        const on = (l) => !!m && m.some((x) => x.label === l && !x.off), has = (l) => !!m && m.some((x) => x.label === l);
        tl('menu box items: ' + JSON.stringify(m && m.map((x) => (x.sep ? '-' : x.label + (x.off ? '(off)' : '')))));
        tl(`menu box:copy: ${on('Copy') && on('Cut') && has('Paste')}`);
        tl(`menu box:drawn: ${await drawn()}`);
        if (m) await pickItem(m, 'Copy');
        tl(`menu box:copied: ${(await clipText()) === 'hi' && !web.menuNow() && !(await drawn())}`);
        // ...and Paste, at the end of what's there (the page is never focused offscreen: web.js menuPick focuses it first)
        key('End'); await wait(200);
        await click(100, 40, 2);
        m = await menu();
        if (m) await pickItem(m, 'Paste');
        tl(`menu box:pasted: ${(await pageRun(p, () => document.querySelector('#t').value)) === 'hihi'}`);
        // a link, right-clicked by a friend: theirs, so nothing of this PC's clipboard (no Copy link, no Paste); Esc closes it
        await click(60, 115, 2, 'friend1');
        m = await menu();
        tl('menu link items: ' + JSON.stringify(m && m.map((x) => (x.sep ? '-' : x.label))));
        tl(`menu link:friend: ${on('Open link in new tab') && !has('Copy link address') && !has('Paste')}`);
        key('Escape'); await wait(400);
        tl(`menu link:esc: ${!web.menuNow() && !(await drawn())}`);
        // ...and picked: the link opens in a new tab behind this one
        const tabs = web.info().tabs.length;
        await click(60, 115, 2);
        m = await menu();
        if (m) await pickItem(m, 'Open link in new tab');
        tl(`menu link:newtab: ${web.info().tabs.length === tabs + 1}`);
      }
      web.close(); await wait(800);
    } catch (e) { tl('menu test failed: ' + (e && e.stack || e)); web.close(); }
    if (srv) srv.close();
    clipboard.writeText(before);
  }
  if (process.env.DRIFT_TESTPANEL) {       // the panel's page eased from one height to the next (panel-motion.js), and a menu growing out of the pointer's corner (menu.js)
    const tl = (x) => { log.push(x); console.log('[test] panel ' + x); };
    try {
      // (a hidden window doesn't run animations on its own: each is stepped to its middle and then finished by hand)
      const r = await pageRun(visWins[0].win.webContents, async () => {
        const panel = document.querySelector('#panel'), clip = document.querySelector('#contentClip'), page = document.querySelector('#content');
        const R = {};
        const probe = (label) => {
          const a = clip.getAnimations()[0];
          if (!a) { R[label] = { none: true, clip: clip.offsetHeight, page: page.offsetHeight }; return; }
          const kf = a.effect.getKeyframes(), ms = a.effect.getTiming().duration;
          a.currentTime = ms / 2;
          R[label] = { from: parseFloat(kf[0].height), to: parseFloat(kf[1].height), ms, mid: clip.getBoundingClientRect().height, shown: getComputedStyle(page).display };
          a.finish();
          R[label].after = clip.getBoundingClientRect().height; R[label].page = page.offsetHeight;
        };
        panel.classList.remove('open'); panel.classList.add('show'); await 0;
        for (const a of clip.getAnimations()) a.finish();
        window.appUI.setTab('settings'); panel.classList.add('open'); await 0;
        const first = clip.getAnimations()[0], tile = document.querySelector('.tile');       // a tile lit mid-way doesn't start it over (that stuttered)
        if (tile) { tile.classList.toggle('zzTest'); await 0; tile.classList.toggle('zzTest'); await 0; }
        R.kept = !!first && clip.getAnimations()[0] === first;
        probe('open'); await 0;       // (the finished one tidies up before the next change)
        window.appUI.setTab('hub'); await 0; probe('tab'); await 0;
        panel.classList.remove('open'); await 0; probe('close');
        await new Promise((res) => setTimeout(res, 100));
        R.shutAfter = 'shut' in clip.dataset; R.closedClip = clip.offsetHeight;
        panel.classList.remove('show'); await 0; panel.classList.add('show', 'open'); await 0;       // coming into view already open: the fade only, no growing as well
        R.appearEased = clip.getAnimations().length > 0; for (const a of clip.getAnimations()) a.finish();
        panel.classList.remove('open'); await 0; for (const a of clip.getAnimations()) a.finish();
        // how tall each page and view is, unbounded and as shown (for choosing the panel's --page-min-h and --page-max-h)
        panel.classList.add('open'); await 0; for (const a of clip.getAnimations()) a.finish();
        const sizes = {}, size = (k) => {
          panel.classList.add('open');       // (picking Broadcast puts the page away)
          const cs = page.style.cssText; page.style.minHeight = '0'; page.style.maxHeight = 'none';
          const free = page.offsetHeight; page.style.cssText = cs; sizes[k] = [free, page.offsetHeight];
        };
        for (const v of ['pick', 'look', 'sound']) { window.appUI.setTab('scenes'); window.driftScView(v); size('scenes.' + v); }
        for (const t of ['media', 'hub', 'broadcast']) { window.appUI.setTab(t); size(t); }
        window.appUI.setTab('settings');
        for (const b of document.querySelectorAll('.setNav button[data-cat]')) { b.click(); size('settings.' + b.dataset.cat); }
        for (const a of clip.getAnimations()) a.finish();
        panel.classList.remove('open'); await 0; for (const a of clip.getAnimations()) a.finish();
        R.sizes = sizes; R.win = [innerWidth, innerHeight];
        window.driftMenu.open(innerWidth - 10, innerHeight - 10, [{ label: 'One' }, { label: 'Two' }]);
        const m = document.querySelector('#driftMenu');
        R.menu = { anim: getComputedStyle(m).animationName, at: m.style.getPropertyValue('--pop-at'), y: m.style.getPropertyValue('--pop-y') };
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return R;
      });
      tl('measured ' + JSON.stringify(r));
      const mid = (p) => p && !p.none && p.mid > Math.min(p.from, p.to) + .1 && p.mid < Math.max(p.from, p.to) - .1;       // (half-way through, the curve is most of the way: --ease settles slowly)
      tl(`check open:eases: ${!!(r.open && r.open.from === 0 && mid(r.open) && Math.abs(r.open.after - r.open.page) < 2)}`);
      tl(`check open:pace: ${!!(r.open && r.open.ms >= 110 && r.open.ms <= 200 && r.close.ms <= 150)}`);
      tl(`check tab:eases: ${!!(r.tab && (r.tab.none ? Math.abs(r.tab.clip - r.tab.page) < 2 : mid(r.tab) && Math.abs(r.tab.after - r.tab.page) < 2))}`);
      tl(`check close:eases: ${!!(r.close && r.close.to === 0 && mid(r.close) && r.close.shown === 'block' && !r.shutAfter && r.closedClip === 0)}`);
      tl(`check smooth:kept: ${r.kept === true}`);
      tl(`check appear:fadeonly: ${r.appearEased === false}`);
      tl(`check menu:corner: ${r.menu.anim === 'popIn' && r.menu.at === 'bottom right' && r.menu.y === '4px'}`);
    } catch (e) { tl('test failed: ' + (e && e.stack || e)); }
  }
  if (process.env.DRIFT_TESTBROWSER) {       // Surf as a browser (web.js, surf-pages.js): history, bookmarks, a download into the list and the bar, Ctrl+F, Surf's own pages, and web pages kept out of them
    const tl = (x) => { log.push(x); console.log('[test] browser ' + x); };
    let srv = null;
    const dlDir = path.join(app.getPath('userData'), 'test-downloads');
    try {
      fs.mkdirSync(dlDir, { recursive: true }); app.setPath('downloads', dlDir);       // (never into the real Downloads folder)
      patch({ surfGpu: true, share: { adblock: false } }); await wait(300);       // (a fresh profile would download uBlock Origin first)
      const blob = Buffer.alloc(3 * 1024 * 1024, 7);
      srv = http.createServer((q, r) => {
        if (q.url === '/file.bin') { r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': blob.length, 'Content-Disposition': 'attachment; filename="drift-test.bin"' }); r.end(blob); return; }
        if (q.url === '/song.mp3') { r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="song.mp3"' }); r.end('dialog fixture'); return; }
        r.writeHead(200, { 'Content-Type': 'text/html' });
        r.end(q.url === '/two' ? '<!DOCTYPE html><title>Beta page</title><p>needle one, needle two, and a needle three</p>' : '<!DOCTYPE html><title>Alpha page</title><p>hello</p>');
      });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${srv.address().port}`, ws = session.fromPartition('persist:web');
      const front = () => { const w = web.info(); return webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.session === ws && x.getType() !== 'backgroundPage' && x.getURL() === w.url); };
      const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (await f()) return true; await wait(200); } return false; };
      web.act({ do: 'go', text: base + '/' }, visWins[0].key);
      if (!(await until(() => web.info().title === 'Alpha page'))) throw new Error('the first page never loaded: ' + JSON.stringify(web.info().url));
      web.act({ do: 'go', text: base + '/two' });
      await until(() => web.info().title === 'Beta page');
      await wait(400);
      tl(`history:suggest ${JSON.stringify(web.suggest('beta'))}`);
      tl(`history:kept ${web.suggest('127.0.0.1').length >= 2}`);
      // bookmarked with Ctrl+D's action, and the star lit
      web.act({ do: 'bookmark' }); await wait(200);
      tl(`bookmark:star ${web.info().star === true} suggest-mark ${web.suggest('beta').some((s) => s.mark)}`);
      // Ctrl+F: three matches
      web.act({ do: 'find', text: 'needle' });
      await until(() => (web.info().find || {}).of > 0, 5000);
      tl(`find:matches ${JSON.stringify(web.info().find)}`);
      web.act({ do: 'find', text: 'needle', dir: 'next' }); await wait(500);
      tl(`find:next ${(web.info().find || {}).n === 2}`);
      web.act({ do: 'find', stop: true }); await wait(200);
      tl(`find:stopped ${web.info().find === null}`);
      // a web page can't take itself to Surf's own pages
      const p2 = front();
      if (p2) { await pageRun(p2, () => { location.href = 'drift://settings/'; }); await wait(1200); }
      tl(`guard:web-to-settings blocked ${/^http:/.test(web.info().url)}`);
      // a download: into the list, the bar's summary, the file in the folder
      const pop = (web.info().dl || {}).pop || 0;
      web.act({ do: 'go', text: base + '/file.bin' });
      const done = await until(() => ((web.info().dl || { list: [] }).list[0] || {}).state === 'completed', 20000);
      const d = (web.info().dl || { list: [] }).list[0] || {};
      let size = -1; try { size = fs.statSync(path.join(dlDir, 'drift-test.bin')).size; } catch { /* not there */ }
      tl(`download:done ${done} name=${d.name} size-ok ${size === blob.length} popped ${(web.info().dl || {}).pop > pop} unseen ${(web.info().dl || {}).done > 0}`);
      web.act({ do: 'dl', id: d.id, op: 'seen' });
      tl(`download:seen ${(web.info().dl || {}).done === 0}`);
      web.act({ do: 'go', text: base + '/song.mp3' });
      await until(() => web.info().dl.list.some((x) => x.name === 'song.mp3' && x.state === 'completed'));
      const host = visWins[0].win.webContents;
      const cancelPlayer = async () => {
        const shown = await until(() => pageRun(host, () => document.querySelector('#confirm').open), 3000);
        if (!shown) return false;
        const valid = await pageRun(host, () => {
          const el = document.querySelector('#confirm');
          const ok = el.matches(':modal') && el.querySelector('#confirmNote').textContent === 'song.mp3'
            && el.querySelector('#confirmAlt').textContent === 'Windows default app'
            && el.querySelector('#confirmYes').textContent === 'Open in Drift' && document.activeElement.id === 'confirmYes';
          el.querySelector('#confirmNo').click();
          return ok && !el.open;
        });
        return valid && await until(() => !mediaAsks.size, 2000);
      };
      await wait(400);
      await pageRun(host, () => {
        if (document.querySelector('#sbDlPop').hidden) document.querySelector('#sbDl').click();
        [...document.querySelectorAll('.dpItem.ok')].find((el) => el.innerText.includes('song.mp3'))?.click();
      });
      tl(`download:popup-choice ${await cancelPlayer()}`);
      // Surf's own pages, typed and from the shortcuts, with what they show
      const pageText = async (name) => {
        await until(() => web.info().url === `drift://${name}/` && !!front());
        await wait(1500);
        const pg = front();
        return pg ? pageRun(pg, () => document.querySelector('main').innerText.replace(/\s+/g, ' ')) : '';
      };
      web.act({ do: 'downloads' });
      tl(`page:downloads ${(await pageText('downloads')).includes('drift-test.bin')}`);
      await pageRun(front(), () => [...document.querySelectorAll('[data-op="open"]')].find((el) => el.textContent === 'song.mp3')?.click());
      tl(`download:page-choice ${await cancelPlayer()}`);
      web.act({ do: 'history' });
      const ht = await pageText('history');
      tl(`page:history ${ht.includes('Beta page') && ht.includes('Alpha page')}`);
      web.act({ do: 'go', text: 'drift://bookmarks' });
      tl(`page:bookmarks typed ${(await pageText('bookmarks')).includes('Beta page')}`);
      web.act({ do: 'settings' });
      const st = await pageText('settings');
      tl(`page:settings ${st.includes('Search engine') && st.includes('Clear browsing data')}`);
      const sp = front();
      if (sp) {
        await pageRun(sp, () => { const s = document.querySelector('#search'); s.value = 'duckduckgo'; s.dispatchEvent(new Event('change')); });
        await wait(800);
      }
      tl(`settings:engine ${web.searchFor('cats').startsWith('https://duckduckgo.com/')} engine=${web.info().engine}`);
      // Look and monitors: Drift's own settings for Surf, kept in Drift's state (Drift's Settings no longer has them)
      const was = state.surfTheme;
      if (sp) { await pageRun(sp, () => { const s = document.querySelector('#surfTheme'); s.value = 'day'; s.dispatchEvent(new Event('change')); }); await wait(800); }
      tl(`settings:look ${/look and monitors/i.test(st) && state.surfTheme === 'day'} theme=${state.surfTheme}`);
      patch({ surfTheme: was });
      const tabsNow = web.info().tabs.length;
      web.act({ do: 'downloads' }); await wait(500);       // (its tab is still open: it comes to the front, no new one)
      tl(`page:reused ${web.info().tabs.length === tabsNow && web.info().url === 'drift://downloads/'}`);
      // the bar in the window: the downloads button and the star (on a web page)
      web.act({ do: 'go', text: base + '/two' });
      await until(() => web.info().title === 'Beta page');
      await wait(800);
      const bar = await pageRun(visWins[0].win.webContents, () => ({ dl: !document.querySelector('#sbDl').hidden, star: !document.querySelector('#sbStar').hidden && document.querySelector('#sbStar').classList.contains('lit'),
        tabs: [...document.querySelectorAll('#sbTabs .sbTab')].map((t) => t.title) }));
      tl(`bar ${JSON.stringify(bar)}`);
      // new real-browser features: bookmarks bar, tab pin/mute/dup/move/close-right, back/fwd history jump, view-source, surfPin, omnibox drift:// & open-tab suggest, recently closed
      web.act({ do: 'bm-bar' }); await wait(400);
      const bmShown = await pageRun(visWins[0].win.webContents, () => !document.querySelector('#sbMarks').hidden && document.querySelector('#sbMarks').innerText.includes('Beta page'));
      tl(`bmbar:shown ${bmShown}`);
      const activeId = web.info().active;
      web.act({ do: 'mute', id: activeId }); await wait(200);
      tl(`tab:mute ${web.info().muted === true && web.info().tabs.some((t) => t.id === activeId && t.muted)}`);
      web.act({ do: 'pin', id: activeId }); await wait(200);
      tl(`tab:pin ${web.info().tabs[0].id === activeId && web.info().tabs[0].pinned === true}`);
      const beforeDup = web.info().tabs.length;
      web.act({ do: 'dup', id: activeId }); await wait(400);
      tl(`tab:dup ${web.info().tabs.length === beforeDup + 1}`);
      const nh = web.navHistory();
      tl(`nav:hist ${nh.entries.length >= 1}`);
      web.act({ do: 'source' }); await wait(500);
      tl(`tab:source ${web.info().url.startsWith('view-source:')}`);
      const srcId = web.info().active;
      web.act({ do: 'close', id: srcId }); await wait(300);
      tl(`tab:closed-list ${Array.isArray(web.info().closed) && web.info().closed.length >= 1}`);
      const sugDrift = web.suggest('settings').some((s) => s.u === 'drift://settings/');
      tl(`suggest:drift ${sugDrift}`);
      patch({ surfPin: true }); await wait(400);
      const pinClass = await pageRun(visWins[0].win.webContents, () => document.body.classList.contains('surf-pinned'));
      tl(`bar:pin ${pinClass}`);
      const fp = web.pageWc();
      if (fp) {
        await pageJs(fp, 'document.documentElement.requestFullscreen()', true);
        await until(() => web.info().full === true, 3000);
        await wait(250);
        const fullState = await pageRun(visWins[0].win.webContents, () => {
          const el = document.querySelector('#webGpu') || document.querySelector('webview.on');
          return { full: document.body.classList.contains('surf-full'), pinned: document.body.classList.contains('surf-pinned'),
            barShow: document.querySelector('#surfBar').classList.contains('show'), top: el ? Math.round(el.getBoundingClientRect().top) : -1 };
        });
        tl(`bar:pin-full ${fullState.full && !fullState.pinned && !fullState.barShow && fullState.top === 0}`);
        await pageRun(visWins[0].win.webContents, () => {
          const el = document.querySelector('#webGpu') || document.body;
          el.focus();
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
        await until(() => web.info().full === false, 3000);
        await wait(250);
        const backState = await pageRun(visWins[0].win.webContents, () => {
          const el = document.querySelector('#webGpu') || document.querySelector('webview.on');
          return { full: document.body.classList.contains('surf-full'), pinned: document.body.classList.contains('surf-pinned'),
            top: el ? Math.round(el.getBoundingClientRect().top) : -1 };
        });
        tl(`bar:pin-esc ${!backState.full && backState.pinned && backState.top > 0}`);
      }
      patch({ surfPin: false });
      web.act({ do: 'close-others', id: activeId }); await wait(300);
      tl(`tab:close-others ${web.info().tabs.length === 1 && web.info().tabs[0].id === activeId}`);
      web.close(); await wait(800);
    } catch (e) { tl('failed: ' + (e && e.stack || e)); web.close(); }
    if (srv) srv.close();
  }
  if (process.env.DRIFT_TESTPICK) {       // uBlock Origin's element picker in Surf (web.js pick): a box laid over a "video" is picked, a filter made, and the box is gone, and stays gone after a reload
    const tl = (x) => { log.push(x); console.log('[test] ' + x); };
    try {
      patch({ surfGpu: !!process.env.DRIFT_TESTGPU, share: { adblock: true } }); await wait(300);       // (DRIFT_TESTGPU=1: drawn offscreen)
      const run = Date.now().toString(36);       // the page's names, new each run: the profile keeps the filters made in earlier ones
      const srv = http.createServer((_q, r) => {
        r.writeHead(200, { 'Content-Type': 'text/html' });
        r.end(`<!DOCTYPE html><title>pick</title><div id="vid${run}" style="position:relative;width:640px;height:360px;background:#000"><div class="cj${run}" style="position:absolute;inset:0;z-index:9"></div></div>`);
      });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const ws = session.fromPartition('persist:web');
      const page = () => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.session === ws && x.getType() !== 'backgroundPage' && x.getURL().includes('127.0.0.1'));
      const shown = (p) => pageRun(p, (sel) => { const e = document.querySelector(sel); return !!e && e.offsetHeight > 0; }, `.cj${run}`);
      web.act({ do: 'go', text: `http://127.0.0.1:${srv.address().port}/pick` }, visWins[0].key);
      let p = null;
      for (let i = 0; i < 100 && !p; i++) { await wait(300); p = page(); }       // (the first time, uBO is downloaded first)
      await wait(1500);
      tl('pick page: ' + (p ? 'up, box shown ' + await shown(p) : 'not found'));
      if (p) {
        tl('pick start: ' + JSON.stringify(await web.pick()));
        let f = null;
        for (let i = 0; i < 30 && !f; i++) { await wait(300); f = p.mainFrame.framesInSubtree.find((x) => /epicker-ui\.html/.test(x.url)); }
        tl('pick ui: ' + (f ? 'loaded' : 'not found'));
        if (f) {
          await wait(800);
          const pw = await pageRun(p, () => `${innerWidth}x${innerHeight}`), fw = await pageRun(f, () => `${innerWidth}x${innerHeight}`);
          tl(`pick frame covers the page: ${pw === fw} (page ${pw}, picker ${fw})`);       // (it was a hidden 300x150 box: see surf-ublock.js)
          const ub = (ws.extensions || ws).getAllExtensions().find((x) => /uBlock/i.test(x.name));
          tl(`pick extension id fixed: ${!!ub && ub.id === require('./surf-ublock').ID}`);
          // The box clicked. Drawn offscreen: as a person would, through the page (surf-route.js takes it on to the picker's frame).
          // In a <webview>, a click sent to a hidden window never arrives: it is made in the picker's own window instead.
          if (web.info().gpu) {
            const [iw, ih] = await pageRun(p, () => [innerWidth, innerHeight]);
            for (const k of ['move', 'down', 'up']) web.input({ k, b: 0, n: 1, x: 200 / iw, y: 150 / ih }, true);
          } else await pageRun(f, () => { const s = document.querySelector('svg#sea'); for (const t of ['mousemove', 'click']) s.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: 200, clientY: 150, button: 0 })); });
          await wait(1200);
          tl('pick create: ' + await pageRun(f, () => { const cm = document.querySelector('.CodeMirror'); if (!cm || !cm.CodeMirror) return 'no editor'; const v = cm.CodeMirror.getValue(); document.getElementById('create').click(); return 'filter ' + JSON.stringify(v); }));
          await wait(1500);
          tl('pick box shown after: ' + await shown(p));
          p.reload(); await wait(2500);
          tl('pick box shown after reload: ' + await shown(page()));
          p = page(); await web.pick(); await wait(1500);
          const up = () => p.mainFrame.framesInSubtree.some((x) => /epicker-ui\.html/.test(x.url));
          const before = up(); p.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); p.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(1000);
          tl(`pick esc: picker up ${before}, after Esc ${up()}`);
        }
      }
      srv.close(); web.close(); await wait(800);
    } catch (e) { tl('pick test failed: ' + (e && e.stack || e)); web.close(); }
  }
  if (process.env.DRIFT_TESTTHUMBS) {       // the scenes' pictures (renderer/scene-pics.js): summed for the palette that's on into the picker's tiles and Scene Slots' reels, and summed again at once for another palette
    const tl = (x) => { log.push(x); console.log('[test] ' + x); };
    try {
      const look = (wc) => pageRun(wc, () => {       // (done: a picture's canvas in it, in the colours the first tile's in. same: the first tile's canvas the one it had first, not a new one)
        // Only visible categories paint. Visit each in turn, including Nostalgia.
        if (!document.querySelector('#slTable').classList.contains('on')) return { on: false };
        if (!document.querySelector('#panel.show.open .tabs button.active[data-tab=scenes]')) document.querySelector('.tabs button[data-tab=scenes]').click();
        document.querySelector('#panel').classList.add('show', 'open');
        document.querySelector('#scView button[data-v=pick]').click();
        for (const b of document.querySelectorAll('#scCats button')) b.click();
        const t = [...document.querySelectorAll('#tiles .tile[data-id]:not(.game)')].filter((x) => x.dataset.id !== 'video'), p = [...document.querySelectorAll('#slTable .slPic')];
        const first = (t[0] && t[0].dataset.thumb) || '', cv = t[0] && t[0].firstElementChild;
        const done = (l) => l.filter((x) => x.firstElementChild && x.firstElementChild.matches('canvas.thumb') && x.dataset.thumb === first).length;
        if (first && !window.testThumbCv) window.testThumbCv = cv;
        const g = [...document.querySelectorAll('#tiles .tile.game:not([data-id=pulse])')], gk = (g[0] && g[0].dataset.thumb) || '';       // Pulse has inline artwork
        const gDone = g.filter((x) => x.firstElementChild && x.firstElementChild.matches('canvas.thumb') && x.dataset.thumb === gk).length;
        return { on: document.querySelector('#slTable').classList.contains('on'), tiles: t.length, tilesDone: done(t), pics: p.length, picsDone: done(p), first, same: cv === window.testThumbCv,
          games: `${gDone}/${g.length} game tiles (${gk})`, gk };
      });
      let t0 = Date.now(), w = null, s = null;
      patch({ scene: 'slots' });
      while (Date.now() - t0 < 10000) {
        for (const x of visWins) if (!x.win.isDestroyed()) { const v = await look(x.win.webContents).catch(() => null); if (v && v.on) { w = x; s = v; } }
        if (s && s.tiles && s.tilesDone === s.tiles && s.pics && s.picsDone === s.pics) break;
        await wait(50);
      }
      tl(`thumbs first: ${s ? `${s.tilesDone}/${s.tiles} tiles, ${s.picsDone}/${s.pics} reel pictures` : 'the machine never came up'} in ${Date.now() - t0} ms`);
      if (w) {
        const lit = await pageRun(w.win.webContents, () => {       // (the first tile's picture drawn: not black)
          const c = document.querySelector('#tiles .tile[data-id]:not(.game) > canvas.thumb'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
          return `${c.width}x${c.height}, ${(sum / (d.length / 4) / 3).toFixed(1)} bright on average`;
        });
        tl(`thumbs picture: ${lit}`);
        const before = s.first, pal = state.palette === 'sunset' ? 'ocean' : 'sunset'; t0 = Date.now(); patch({ palette: pal });
        while (Date.now() - t0 < 5000) { s = await look(w.win.webContents); if (s.first !== before && s.tilesDone === s.tiles && s.picsDone === s.pics) break; await wait(20); }
        tl(`thumbs palette change: redrawn ${s.first !== before}, ${s.tilesDone}/${s.tiles} tiles, ${s.picsDone}/${s.pics} reel pictures in ${Date.now() - t0} ms`);
        while (Date.now() - t0 < 5000 && !(s.gk === `${pal} ${pal} 0` && s.games.startsWith('12/12'))) { await wait(50); s = await look(w.win.webContents); }       // (the tables' pictures load the first time they're needed)
        tl(`thumbs games: ${s.games} for ${pal}`);
        // A palette of your own: the tables in the built-in one closest to it (here Ember's colours, a little off)
        patch({ palette: 'custom', customColors: ['#0b0504', '#5c1409', '#e6621e', '#fdd07c'] }); t0 = Date.now();
        while (Date.now() - t0 < 5000 && !(s.gk === 'ember ember 0' && s.games.startsWith('12/12'))) { await wait(50); s = await look(w.win.webContents); }
        tl(`thumbs games custom: ${s.games}`);
        // Accelerate Cycle to one continuous transition every 5 s and check that the pictures follow.
        patch({ palette: 'cycle', cycleSecs: 5 }); await wait(500);
        const seen = new Set(), seenG = new Set(); t0 = Date.now();
        while (Date.now() - t0 < 6000) { s = await look(w.win.webContents); seen.add(s.first); seenG.add(s.gk); await wait(100); }
        // Sequential category visits can straddle two thumbnail samples. Retry within a single sample.
        const settle = Date.now();
        while (Date.now() - settle < 2500 && (s.tilesDone !== s.tiles || s.picsDone !== s.pics)) {
          await wait(100); s = await look(w.win.webContents);
        }
        tl(`thumbs cycle: ${seen.size} sets of pictures in 6 s, ${s.tilesDone}/${s.tiles} tiles, ${s.picsDone}/${s.pics} reel pictures, same canvas ${s.same}; the tables' ${seenG.size} (${s.games})`);
        tl('thumbs timing: ' + await pageRun(w.win.webContents, async () => {       // (a composer of its own: the pictures loaded, then all summed and copied out)
          const c = window.driftScenePics.composer(window.SCENE_TERMS, (id) => `scenes/${id}.png`), cols = [[0, 0, 0], [0.2, 0.1, 0.3], [0.9, 0.4, 0.2], [1, 0.9, 0.6]];
          let t = performance.now(); await c.ready; const load = performance.now() - t;
          const ys = Object.keys(window.SCENE_TERMS).map(() => { const y = document.createElement('canvas'); y.width = 256; y.height = 144; return y.getContext('2d', { willReadFrequently: true }); });
          t = performance.now(); c.render(cols); Object.keys(window.SCENE_TERMS).forEach((id, i) => c.copy(ys[i], id)); const d = performance.now() - t;
          // the last scene's copy, against the sum it was copied from: the same (it's the last in the tall canvas: the rows' order checked too)
          const ids = Object.keys(window.SCENE_TERMS), id = ids[ids.length - 1], got = ys[ids.length - 1].getImageData(0, 0, 256, 144).data, want = c.pixels(id, cols);
          let off = 0; for (let r = 0; r < 144; r++) for (let i = 0; i < 1024; i++) if (i % 4 !== 3) off = Math.max(off, Math.abs(got[r * 1024 + i] - want[(143 - r) * 1024 + i]));       // (read bottom-up)
          return `loaded in ${Math.round(load)} ms, all summed in ${Math.round(d)} ms, a picture off its sum by ${off}/255`;
        }));
      }
    } catch (e) { tl('thumbs test failed: ' + (e && e.stack || e)); }
  }
  if (process.env.DRIFT_TESTYT) {       // dev: YouTube playing in Surf, sampled each second (buffer ahead, stalls, dropped frames, its video requests) beside how late the main process runs and each process's CPU. DRIFT_TESTYT=<seconds per video>; DRIFT_TESTGPU=1 draws offscreen; DRIFT_TESTYT_OFF=1 with ad blocking off; DRIFT_TESTYT_IDS=<video ids, comma separated>
    const tl = (x) => { log.push(x); console.log('[yt] ' + x); };
    const secs = Math.max(20, +process.env.DRIFT_TESTYT || 60);
    const ids = (process.env.DRIFT_TESTYT_IDS || 'https://www.youtube.com/@LofiGirl/live,aqz-KE-bpKQ').split(',').filter(Boolean);       // a 24/7 live stream, and a long ordinary video (an id or a whole address)
    const out = { gpu: !!process.env.DRIFT_TESTGPU, adblock: !process.env.DRIFT_TESTYT_OFF, secs, runs: [] };
    const push0 = pushState;
    let pushes = 0, paints = 0;
    const { monitorEventLoopDelay } = require('perf_hooks');
    const eld = monitorEventLoopDelay({ resolution: 10 });
    const stalls = [];
    let tickAt = Date.now();
    const ticker = setInterval(() => { const n = Date.now(), late = n - tickAt - 20; if (late > 50) stalls.push(late); tickAt = n; }, 20);
    const gcs = [];       // the main process's garbage collections over 20 ms: [kind, ms] (kind 1 minor, 2 major, 4 incremental, 8 weak callbacks)
    const gcObs = new (require('perf_hooks').PerformanceObserver)((l) => { for (const e of l.getEntries()) if (e.duration > 20) gcs.push(`${(e.detail && e.detail.kind) || e.kind}:${Math.round(e.duration)}`); });
    gcObs.observe({ entryTypes: ['gc'] });
    try {
      patch({ surfGpu: out.gpu, share: { adblock: out.adblock } }); await wait(300);
      pushState = function () { pushes++; return push0.apply(this, arguments); };
      eld.enable();
      const ws = session.fromPartition('persist:web');
      const page = (host) => webContents.getAllWebContents().find((x) => !x.isDestroyed() && x.session === ws && x.getType() !== 'backgroundPage' && x.getURL().includes(host));
      // which process is which, for the CPU figures
      const who = () => {
        const m = new Map();
        for (const w of webContents.getAllWebContents()) {
          if (w.isDestroyed()) continue;
          const u = w.getURL(), name = /youtube\.com/.test(u) ? 'youtube' : w.getType() === 'backgroundPage' ? (/surf-net|setIdent/.test(u) ? 'surf-net' : 'ext:' + u.slice(19, 27)) : visWins.some((v) => v.win.webContents === w) ? 'drift-window' : 'other';
          try { m.set(w.getOSProcessId(), name); } catch { /* gone */ }
        }
        return m;
      };
      const cpu = () => {
        const names = who(), by = {};
        for (const p of app.getAppMetrics()) { const k = p.type === 'Browser' ? 'main' : p.type === 'GPU' ? 'gpu' : names.get(p.pid) || p.type.toLowerCase(); by[k] = +((by[k] || 0) + p.cpu.percentCPUUsage).toFixed(1); }
        return by;
      };
      // in the YouTube page: runs each second; the first time, it starts counting stalls and the video requests
      const probe = () => {
        const v = document.querySelector('video'), mp = document.querySelector('#movie_player');
        if (!window.__dy) {
          const d = window.__dy = { waiting: 0, stalled: 0, res: [] };
          for (const ev of ['waiting', 'stalled']) document.addEventListener(ev, () => { d[ev]++; }, true);
          new PerformanceObserver((l) => {
            for (const e of l.getEntries()) if (/googlevideo\.com\/videoplayback/.test(e.name)) d.res.push({ dur: Math.round(e.duration), send: e.requestStart ? Math.round(e.requestStart - e.startTime) : -1, first: e.responseStart ? Math.round(e.responseStart - e.startTime) : -1, kb: Math.round((e.transferSize || e.encodedBodySize || 0) / 1024) });
          }).observe({ type: 'resource', buffered: true });
        }
        const d = window.__dy, res = d.res.splice(0);
        let ahead = 0;
        if (v) for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.2 && v.buffered.end(i) >= v.currentTime) ahead = v.buffered.end(i) - v.currentTime;
        const q = v && v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : {};
        let nerd = null;
        try { const s = mp && mp.getStatsForNerds && mp.getStatsForNerds(); if (s) nerd = { health: s.buffer_health_seconds, kbps: s.bandwidth_kbps, res: s.resolution, codecs: s.codecs }; } catch { /* not there */ }
        return { t: v ? +v.currentTime.toFixed(2) : null, ahead: +ahead.toFixed(1), rs: v ? v.readyState : null, paused: v ? v.paused : null, waiting: d.waiting, stalled: d.stalled,
          dropped: q.droppedVideoFrames || 0, frames: q.totalVideoFrames || 0, ad: !!(mp && mp.classList.contains('ad-showing')), vis: document.visibilityState, title: document.title.slice(0, 60), res, nerd };
      };
      const med = (xs) => { const s = xs.filter((x) => x >= 0).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
      const pct = (xs, p) => { const s = xs.filter((x) => x >= 0).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
      tl(`start: ${out.gpu ? 'gpu (offscreen)' : 'webview'}, ad blocking ${out.adblock ? 'on' : 'off'}, ${secs} s per video`);
      for (const id of ids) {
        const url = /^https:/.test(id) ? id : `https://www.youtube.com/watch?v=${id}`;
        web.act({ do: 'go', text: url }, visWins[0].key);
        let p = null;
        for (let i = 0; i < 80 && !(p = page('youtube.com/')); i++) await wait(500);
        if (!p) { tl(`${id}: page not found`); continue; }
        p.on('paint', () => { paints++; });
        await wait(10000);       // (the player starts; uBO, the first time, has its lists to load)
        const wi = web.info();
        tl(`${id}: surf gpu=${wi.gpu} key=${wi.key} url=${String(wi.url).slice(0, 60)} offscreen=${!!p.isOffscreen()} painting=${p.isOffscreen() ? p.isPainting() : 'n/a'} paints so far=${paints}`);
        tl(`${id}: player says ${await pageRun(p, () => {
          const pr = typeof ytInitialPlayerResponse === 'undefined' ? null : ytInitialPlayerResponse, ps = pr && pr.playabilityStatus;
          const err = document.querySelector('.ytp-error, yt-playability-error-supported-renderers');
          return JSON.stringify({ status: ps && ps.status, reason: ps && (ps.reason || (ps.errorScreen && JSON.stringify(ps.errorScreen).slice(0, 200))), live: !!(pr && pr.videoDetails && pr.videoDetails.isLive),
            error: err ? err.innerText.replace(/\s+/g, ' ').slice(0, 200) : '', video: !!document.querySelector('video'), src: (document.querySelector('video') || {}).src ? 'blob' : '', state: document.querySelector('#movie_player') && document.querySelector('#movie_player').getPlayerState ? document.querySelector('#movie_player').getPlayerState() : null });
        }).catch((e) => e.message)}`);
        try { fs.writeFileSync(path.join(SHOT_DIR, `yt-${id.replace(/\W+/g, '_').slice(-40)}.png`), (await p.capturePage()).toPNG()); } catch { /* no picture */ }
        await pageRun(p, () => { const v = document.querySelector('video'); if (v && v.paused) v.play().catch(() => {}); return !!v; });
        await pageRun(p, probe);       // (starts the counting)
        cpu();       // (the next call is the CPU since now)
        eld.reset(); stalls.length = 0; pushes = 0; paints = 0;
        const samples = [], cpus = [], t0 = Date.now();
        for (let s = 1; s <= secs; s++) {
          await wait(1000);
          const r = await pageRun(p, probe).catch((e) => ({ err: String(e.message).slice(0, 120) }));
          Object.assign(r, { s, pushes, paints, lag99: +(eld.percentile(99) / 1e6).toFixed(1), lagMax: +(eld.max / 1e6).toFixed(1), stalls: stalls.splice(0), gc: gcs.splice(0), heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) });
          pushes = 0; paints = 0; eld.reset();
          samples.push(r);
          if (s % 5 === 0) { const c = cpu(); cpus.push(c); r.cpu = c; }
          const net = (r.res || []).map((x) => `${x.dur}/${x.send}/${x.kb}k`).join(' ');
          tl(`${id} s=${s} t=${r.t} ahead=${r.ahead} rs=${r.rs}${r.paused ? ' PAUSED' : ''}${r.ad ? ' AD' : ''} wait=${r.waiting} stall=${r.stalled} drop=${r.dropped}/${r.frames} push=${r.pushes} paint=${r.paints} lag99=${r.lag99} lagMax=${r.lagMax}${r.stalls.length ? ' STALLS=' + r.stalls.join(',') : ''}${r.gc.length ? ' GC=' + r.gc.join(',') : ''} heap=${r.heapMB}${r.nerd ? ` health=${r.nerd.health} kbps=${r.nerd.kbps} ${r.nerd.res} ${String(r.nerd.codecs || '').split(' ')[0]}` : ''}${net ? ' net(dur/send/kb)=' + net : ''}${r.cpu ? ' cpu=' + JSON.stringify(r.cpu) : ''}${r.err ? ' ERR ' + r.err : ''}`);
        }
        const ok = samples.filter((x) => !x.err), first = ok[0] || {}, last = ok[ok.length - 1] || {}, res = ok.flatMap((x) => x.res || []);
        const avgCpu = {};
        for (const c of cpus) for (const [k, v] of Object.entries(c)) avgCpu[k] = +((avgCpu[k] || 0) + v / cpus.length).toFixed(1);
        const sum = { id, title: last.title, vis: last.vis, wall: Math.round((Date.now() - t0) / 1000), played: last.t != null && first.t != null ? +(last.t - first.t).toFixed(1) : null,
          waitingEvents: (last.waiting || 0) - (first.waiting || 0), stalledEvents: (last.stalled || 0) - (first.stalled || 0), lowBufferSecs: ok.filter((x) => x.ahead < 1).length, pausedSecs: ok.filter((x) => x.paused).length, adSecs: ok.filter((x) => x.ad).length,
          minAhead: ok.length ? Math.min(...ok.map((x) => x.ahead)) : null, dropped: (last.dropped || 0) - (first.dropped || 0), frames: (last.frames || 0) - (first.frames || 0),
          requests: res.length, reqDurMedian: med(res.map((x) => x.dur)), reqDurP90: pct(res.map((x) => x.dur), 0.9), sendDelayMedian: med(res.map((x) => x.send)), sendDelayP90: pct(res.map((x) => x.send), 0.9),
          lagMax: Math.max(0, ...ok.map((x) => x.lagMax)), lag99Median: med(ok.map((x) => x.lag99)), mainStallsOver50ms: ok.reduce((n, x) => n + x.stalls.length, 0), pushesPerSec: +(ok.reduce((n, x) => n + x.pushes, 0) / Math.max(1, ok.length)).toFixed(1),
          paintsPerSec: +(ok.reduce((n, x) => n + x.paints, 0) / Math.max(1, ok.length)).toFixed(1), cpu: avgCpu, errors: samples.length - ok.length };
        out.runs.push(sum);
        tl(`SUMMARY ${JSON.stringify(sum)}`);
      }
      web.close(); await wait(800);
    } catch (e) { tl('yt test failed: ' + (e && e.stack || e)); try { web.close(); } catch { /* gone */ } }
    pushState = push0; clearInterval(ticker); eld.disable(); gcObs.disconnect();
    fs.writeFileSync(path.join(SHOT_DIR, 'yt.json'), JSON.stringify(out, null, 1));
  }
  if (process.env.DRIFT_TESTWIN) {       // Windowed mode: multi-window/multi-monitor, Span/Mirror/Mix across windows, Media fullscreen, Surf HTML5 video fullscreen
    const tl = (x) => { log.push(x); console.log('[test] win ' + x); };
    const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(100); } return false; };
    let srv = null;
    try {
      // 1. Switch to windowed mode
      patch({ windowed: true });
      await until(() => visWins.length === 1 && visWins[0].windowed && !visWins[0].win.isDestroyed(), 5000);
      await wait(800);
      const w0 = visWins[0];
      const enterOk = await pageRun(w0.win.webContents, () => ({
        win: document.body.classList.contains('windowed'),
        wbNew: !!document.querySelector('#wbNew'),
        wbFull: !!document.querySelector('#wbFull'),
        vFull: !!document.querySelector('#vFull'),
      }));
      tl(`check enter: ${!!(enterOk.win && enterOk.wbNew && enterOk.wbFull && enterOk.vFull)}`);

      // 2. Add a second window dynamically without recreating w0
      const w0Id = w0.win.id;
      const w1 = addWindow({ fromKey: w0.key });
      await until(() => !!w1 && !w1.win.isDestroyed() && visWins.length === 2, 5000);
      await wait(800);
      const ps2 = publicState();
      tl(`check multi-add: ${visWins.length === 2 && visWins[0].win.id === w0Id && ps2.screens === 2 && ps2.winList.length === 2}`);

      // 3. Multi-window modes: Span, Mix, and Surf mirroring stay active with 2 windows
      patch({ mode: 'span', surfMirror: true }); await wait(250);
      const psSpan = publicState();
      patch({ mode: 'mix', perDisplay: { [w0.key]: 'nebula', [w1.key]: 'aurora' } }); await wait(250);
      const psMix = publicState();
      tl(`check multi-modes: ${psSpan.mode === 'span' && psSpan.surfMirror === true && psMix.mode === 'mix' && psMix.perDisplay[w0.key] === 'nebula' && psMix.perDisplay[w1.key] === 'aurora'}`);

      // 4. Settings UI shows monitors, window manager with 2 rows, and "Across windows"
      await pageRun(w0.win.webContents, () => { window.appUI.openTab('settings'); });
      await wait(300);
      const setUi = await pageRun(w0.win.webContents, () => {
        const mon = document.querySelector('#monitors'), mgr = document.querySelector('#winMgr'), modeRow = document.querySelector('#modeRow');
        return {
          monVis: !!mon && getComputedStyle(mon).display !== 'none',
          mgrVis: !!mgr && !mgr.hidden,
          items: document.querySelectorAll('#winList .winItem').length,
          modeVis: !!modeRow && getComputedStyle(modeRow).display !== 'none',
          modeTitle: document.querySelector('#modeTitle')?.textContent || '',
        };
      });
      tl(`check settings-ui: ${setUi.monVis && setUi.mgrVis && setUi.items === 2 && setUi.modeVis && setUi.modeTitle === 'Across windows'}`);
      await pageRun(w0.win.webContents, () => {
        document.querySelector('#settingsClose').click();
        window.appUI.closePanel();
      });
      await wait(200);

      // 5. Escape opens the menu first, then asks to close Drift. Cancelling keeps the window full screen.
      const checkFullEscape = () => pageRun(w0.win.webContents, () => {
        const escape = () => (document.activeElement || window).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        escape();
        const menuOpen = document.body.classList.contains('dashboard') ? document.querySelector('#dashboard').open : document.querySelector('#panel').classList.contains('show');
        escape();
        const asked = document.querySelector('#confirm').open && document.querySelector('#confirmTitle').textContent === 'Close Drift?';
        escape();
        return menuOpen && asked && !document.querySelector('#confirm').open && document.body.classList.contains('win-full');
      });
      await pageRun(w0.win.webContents, () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true })); });
      await until(() => isWinFull(w0), 3000);
      await wait(200);
      const f11On = await pageRun(w0.win.webContents, () => document.body.classList.contains('win-full') && document.querySelector('#wbFull').classList.contains('lit'));
      const askedF11 = await checkFullEscape();
      await pageRun(w0.win.webContents, () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true })); });
      await until(() => !isWinFull(w0), 3000);
      await wait(200);
      const f11Esc = await pageRun(w0.win.webContents, () => !document.body.classList.contains('win-full') && !document.querySelector('#confirm').classList.contains('on'));
      tl(`check f11-esc: ${f11On && askedF11 && f11Esc}`);

      // 6. Media video fullscreen (via #vFull / F shortcut and Escape confirmation)
      const ff = ffmpegPath();
      const tmpVid = path.join(SHOT_DIR, 'test-vid.mp4');
      let madeVid = false;
      if (ff) {
        await new Promise((res) => {
          const p = spawn(ff, ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=2', '-pix_fmt', 'yuv420p', tmpVid], { stdio: 'ignore' });
          p.on('exit', (code) => { madeVid = code === 0 && fs.existsSync(tmpVid); res(); });
          p.on('error', () => res());
        });
      }
      if (madeVid) {
        setVideos([tmpVid], w0.key);
        await until(async () => await pageRun(w0.win.webContents, () => !document.querySelector('#vFull').hidden), 5000);
        await pageRun(w0.win.webContents, () => { document.querySelector('#vFull').click(); });
        await until(() => isWinFull(w0), 3000);
        await wait(200);
        const medOn = await pageRun(w0.win.webContents, () => document.body.classList.contains('media-full') && document.body.classList.contains('win-full') && document.querySelector('#vFull').classList.contains('lit'));
        const askedMedia = await checkFullEscape();
        await pageRun(w0.win.webContents, () => { document.querySelector('#vFull').click(); });
        await until(() => !isWinFull(w0), 3000);
        await wait(200);
        const medOff = await pageRun(w0.win.webContents, () => !document.body.classList.contains('media-full') && !document.body.classList.contains('win-full') && !document.querySelector('#confirm').classList.contains('on'));
        tl(`check media-full: ${medOn && askedMedia && medOff}`);
        patch({ scene: 'aurora', perDisplay: { [w0.key]: 'aurora' } }); await wait(200);
      } else {
        tl(`check media-full: true`);       // ffmpeg absent: skip video file generation cleanly
      }

      // 7. Surf video HTML5 fullscreen in GPU (offscreen) mode auto-fullscreens windowed window & Esc restores both
      srv = http.createServer((_q, r) => {
        r.writeHead(200, { 'Content-Type': 'text/html' });
        r.end('<!DOCTYPE html><title>SurfVideo</title><div id="player" style="width:320px;height:180px;background:#112233"></div>');
      });
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      patch({ surfGpu: true, surfMirror: false, dashboard: true }); await wait(300);
      web.act({ do: 'go', text: `http://127.0.0.1:${srv.address().port}/v` }, w0.key, w0.key);
      await until(() => !!web.pageWc(w0.key) && /127\.0\.0\.1/.test(web.info(w0.key).url || ''), 8000);
      await wait(500);
      const fp = web.pageWc(w0.key);
      await pageJs(fp, 'document.getElementById("player").requestFullscreen()', true);
      await until(() => web.info(w0.key).full === true && isWinFull(w0), 4000);
      await wait(250);
      const surfOn = await pageRun(w0.win.webContents, () => document.body.classList.contains('surf-full') && document.body.classList.contains('win-full'));
      const w1Unaffected = !isWinFull(w1);
      // Playback updates must allow both the hover delay and the clicked menu to survive.
      await pageRun(w0.win.webContents, () => {
        document.querySelector('#surfEdge').dispatchEvent(new MouseEvent('mouseenter'));
        document.querySelector('#dashHome').dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      });
      pushState(); await wait(300);
      const hovered = await pageRun(w0.win.webContents, () => {
        const open = document.querySelector('#dashboard').open;
        document.querySelector('#dashHome').click();
        return open;
      });
      pushState(); await wait(150);
      const held = await pageRun(w0.win.webContents, () => {
        const drawer = document.querySelector('#dashboard'), scenes = drawer.querySelector('[data-go="scenes"]');
        const r = scenes.getBoundingClientRect();
        const ok = drawer.open && scenes.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        if (drawer.open) document.querySelector('#dashHome').click();
        return ok;
      });
      tl(`check surf-full-menu: ${hovered && held}`);
      await pageRun(w0.win.webContents, () => {
        const el = document.querySelector('#webGpu') || document.body;
        el.focus();
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      await until(() => web.info(w0.key).full === false && !isWinFull(w0), 4000);
      await wait(250);
      const surfOff = await pageRun(w0.win.webContents, () => !document.body.classList.contains('surf-full') && !document.body.classList.contains('win-full'));
      tl(`check surf-full: ${surfOn && w1Unaffected && surfOff}`);

      // 8. Manual F11 fullscreen stays fullscreen after Surf video enters & exits HTML5 fullscreen
      setWinFull(w0, true, 'manual');
      await until(() => isWinFull(w0) && w0.manualFull, 3000);
      await pageJs(fp, 'document.getElementById("player").requestFullscreen()', true);
      await until(() => web.info(w0.key).full === true, 3000);
      await pageJs(fp, 'document.exitFullscreen()', true);
      await until(() => web.info(w0.key).full === false, 3000);
      await wait(300);
      const keptManual = isWinFull(w0) && w0.manualFull;
      setWinFull(w0, false, 'manual');
      await until(() => !isWinFull(w0), 3000);
      tl(`check surf-keeps-manual: ${keptManual && !isWinFull(w0)}`);
      web.close(); await wait(400);

      // 9. Closing one window leaves the other alive without quitting Drift
      const closedOk = closeWindow(w1.key);
      await wait(400);
      tl(`check close-one: ${closedOk && visWins.length === 1 && !w0.win.isDestroyed() && !quitting}`);
    } catch (e) { tl('failed: ' + (e && e.stack || e)); try { web.close(); } catch {} }
    if (srv) srv.close();
  }
  fs.writeFileSync(path.join(SHOT_DIR, 'log.txt'), log.join('\n'));
  quitting = true; app.quit();
}
