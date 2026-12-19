# Drift performance audit

## First pass, 2026-12-18

Drift 1.16.0 at a7d1931 with the extended library benchmark. Windows, Core Ultra 7 265KF, RTX 4070 SUPER installed, Electron 45.2.1+wvcus, Node 24.13.0.

### Baseline before the cache fix

| Clips | First open (ms) | Five reopens (ms) | Median reopen (ms) | Video frame copies per reopen |
| ---: | ---: | --- | ---: | ---: |
| 160 | 3155 | 27, 25, 25, 25, 25 | 25 | 0 |
| 200 | 3170 | 39, 33, 174, 37, 173 | 39 | 0 |
| 201 | 3549 | 1616, 1494, 1594, 1504, 1568 | 1568 | 201 |

In [makeVideoThumbs](../renderer/app.js#L5222), the cache holds the last 200 entries. After opening 201 clips, it contains clips 2 through 201. Reopening starts with clip 1. Inserting it evicts clip 2, which is next in line. This repeats through the entire folder. Each miss loads a video, seeks, and attempts to encode a JPEG. The grid is also rebuilt on every open in [renderLibrary](../renderer/app.js#L5065). Its share of the warm timings remains unmeasured.

### After the cache fix

The renderer paints hits before inserting misses. It keeps the 200-entry limit and checks for folder changes before and after asynchronous work.

| Clips | First open (ms) | Five reopens (ms) | Median reopen (ms) | Video frame copies per reopen |
| ---: | ---: | --- | ---: | ---: |
| 160 | 2970 | 62, 43, 32, 25, 67 | 43 | 0 |
| 200 | 3340 | 35, 36, 33, 31, 34 | 34 | 0 |
| 201 | 3186 | 48, 44, 41, 55, 395 | 48 | 1 |

The 201-clip median fell by 97%. A follow-up with a mixed-media subfolder measured 37, 36, 35, 37 and 59 ms, again with one copy each. Leaving that subfolder during thumbnail generation, returning to the parent, checking saved progress and reopening the mixed folder all passed. The audio cover and two-screen video seek suites passed separately. Smaller folders showed timing variability, including a higher median at 160 clips, with no change in frame copies.

### Reproduce

Run with dependencies installed and ffmpeg on PATH.

```powershell
node --check main.js
node scripts/test-library-perf.js
node scripts/test-library-perf.js 200
node scripts/test-library-perf.js 201
node scripts/test-render-perf.js
node scripts/test-render-perf.js 2
```

Each library run uses a fresh temporary profile and copies of one two-second 64×36 H.264 clip. The original test checked the last tile. The updated test waits until every video has a duration label because the last tile can now finish first. Polling runs roughly every 10 ms. The regression check counts video draws to 320×180 canvases and allows up to four attempts for one missing thumbnail. There is no timing threshold.

The opaque dashboard produced zero scene drawArrays calls over five sampled frames, followed by four in four frames after closing. Ten tab switches caused zero tracked scene tile attribute changes or progress writes. The hidden window disables transitions. These samples cannot establish visible frame pacing or idle power usage.

### Hidden renderer measurements

The [renderer benchmark](../scripts/test-render-perf.js) samples the default scene and then opens the full-screen Media dashboard on every window. Each sample lasts four seconds. Settings alone opens a dialog and leaves the scene visible.

| Layout | Launch to page load, initial test (ms) | Scene draws per window, active → covered | Total CPU, active → covered | Summed working sets (MiB) |
| --- | --- | --- | --- | --- |
| Three displays, 1680×1050 and two 1920×1080 | 714, 727, 713 | 3 → 0 | 2.14% → 0.98% | 1047 → 1256 |
| Two simulated 960×1080 panes | 709, 704 | 4 → 0 | 1.91% → 0.82% | 885 → 1028 |

Across two runs, the slowest page loaded in 727–3133 ms on three displays and 709–717 ms on two panes. This includes Electron launch through the renderer load event. Hidden windows produced about one scene draw per second, so these CPU samples cannot predict visible animation costs. Electron working sets can double-count shared memory. A single increase after opening Media does not establish a leak.

### Follow-up with controlled media folders

Drift adds system media folders to a new profile. The renderer benchmark now seeds a temporary profile with an empty library or a generated fixture. With the empty library, the three-window working set went from 1049 to 1128 MiB while Media was open. Both layouts again produced zero covered scene draws.

**Startup.** Five consecutive three-window launches took 745, 700, 703, 703 and 697 ms to finish loading all pages (median 703 ms). The first navigation began 252–275 ms after launch. A separate empty-library cycle run took 2426 ms, with the first navigation starting at 1103 ms. A substantial part of that delay preceded page navigation. The cause is still open. These are fresh profiles on the same running OS, so filesystem caches may be warm.

**Visible scene.** One muted, unfocused 640×360 window running the default Aurora scene submitted 300 WebGL draws in five seconds after a one-second warm-up. The median interval was 16.7 ms, p95 was 16.8 ms and the longest was 17.0 ms. The other windows stayed hidden. The probe timestamps draw submissions, so it cannot detect compositor drops or measure GPU execution time. Full-resolution multi-display performance remains untested.

**Media retention.** All three hidden windows opened and closed Media together. After each checkpoint the test waited 750 ms, requested garbage collection, and sampled each renderer. The process totals below sum Electron working sets in MiB. The clip fixture uses 32 copies of a two-second 320×180 H.264 test pattern.

| Library | Before | 1 cycle | 10 cycles | 25 cycles | 50 cycles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty | 1027 | 1028 | 1065 | 1053 | 1058 |
| 32 clips, existing grid | 1054 | 1203 | 1215 | 1212 | 1215 |

With clips, most growth occurred at first open. Between cycles 10 and 50 the first renderer held 10,877 DOM nodes at both checkpoints and its collected JS heap grew from 3.78 to 3.92 MiB. Event listeners stayed at 780 per window. The stable total hides some movement between processes, including renderer working sets rising from 563 to 579 MiB.

**Repeated folder reloads.** Forcing a grid rebuild on each return to Media produced a higher renderer working set. An initial 50-cycle run reached 629 MiB. A second run continued for 100 cycles and included an extra five seconds idle.

| Checkpoint | Before | 1 | 10 | 25 | 50 | 75 | 100 | Idle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All processes (MiB) | 1038 | 1190 | 1207 | 1200 | 1225 | 1227 | 1219 | 1242 |
| Electron Tab processes (MiB) | 470 | 556 | 572 | 582 | 606 | 607 | 616 | 622 |
| First renderer JS heap (MiB) | 2.74 | 4.36 | 4.61 | 4.68 | 4.72 | 4.75 | 4.75 | 4.75 |

From cycle 10 to 100, Tab working sets rose 44 MiB while the first renderer lost one DOM node and retained 780 listeners. This run shows no accumulation of grid nodes or listeners. The working set increase persisted after the short idle interval. A longer run with private memory and image allocation measurements would help distinguish retained resources from allocator reuse.

Run the following commands individually. Only the last command shows a window.

```powershell
node scripts/test-render-perf.js --startup
node scripts/test-render-perf.js --cycles
node scripts/test-render-perf.js --clips
node scripts/test-render-perf.js --reload
node scripts/test-render-perf.js --visible
```

### Three-window 1080p library stress test

Run `node scripts/test-render-perf.js --heavy` with ffmpeg and a temporary filesystem that supports hard links. Three hidden windows simultaneously opened 320 file names linked to a two-second, 1920×1080, 24 fps H.264 test clip. Each window closed Media after the first ten durations appeared, waited two seconds, resumed to completion and refreshed the same folder. The workload exercises decoding and rendering while minimizing disk variability. It does not simulate 320 independent cold disk reads.

| Metric | Before grid reuse and pause | After |
| --- | ---: | ---: |
| Frame copies while hidden, all windows | 98 | 3 |
| Frame copies on unchanged refresh, all windows | 360 | 0 |
| Refresh time per window (ms) | 7337, 7414, 7419 | 60, 67, 64 |
| Median refresh (ms) | 7414 | 64 |

The renderer lets the current seek finish and pauses the remaining queue until Media returns. Refresh still reads the directory. If the ordered paths, sizes and modification times match, Drift keeps the completed grid. When a file is added, unchanged video tiles can supply pictures that have fallen out of the 200-entry cache. A new 321st clip took one frame copy per window, with all 321 pictures present in 141–217 ms. Replacing a file while preserving both its size and modification time can leave an old thumbnail.

The 201-clip test now verifies zero decodes on unchanged refresh and a separate cache check after navigating through a mixed folder. Returning required three frame copies. The 160- and 200-clip cases also verify zero refresh copies. The original first-pass numbers above describe the earlier implementation.

The 100-cycle reload test now refreshes the listing without rebuilding unchanged grids. Tab working sets still grew from 582 to 631 MiB between cycles 10 and 100, then settled at 625 MiB after five seconds idle. DOM nodes stayed at 10,933 and listeners at 780 per window during that interval. The speed improvement did not establish a memory reduction.

### Native display rendering and simultaneous playback

Run `node scripts/test-render-perf.js --native` with ffmpeg. It briefly covers all displays with muted, click-through windows. Each phase runs for 1.5 seconds before a four-second measurement. Aurora uses quality 1 on one 1680×1050 and two 1920×1080 canvases. Mirror plays the same local 1080p60 H.264 test pattern in three players. Mix continues video on the first screen with Aurora on the other two.

| Metric | Before | After |
| --- | ---: | ---: |
| Aurora draws/s per screen | 60.1 | 59.8 |
| Aurora p95 draw interval | 16.9 ms | 16.8 ms |
| Mirror dropped / total frames | 58 / 746 (7.8%) | 13 / 720 (1.8%) |
| Mix draws/s per scene | 15 | 30 |
| Mix dropped / total video frames | 0 / 240 | 0 / 241 |

Scene counts measure WebGL draw submissions. Video counts come from Chromium playback quality. The three players ended the final Mirror sample within 3 ms of one another. The windows were sampled concurrently without a hardware presentation barrier. Results describe short local runs, with background GPU use varying during the tests.

An intermediate run showed all players at 1.06× while catching up after loading. Local Mirror and Span now let the lead player align the shared clock once at playback start. The correction is limited to the first 1.5 seconds and excludes remote, shared and converted playback. Two runs with alignment each dropped 13 frames in Mirror. Drift also limits frame monitoring to where it can help other scenes or retire a held frame during converted playback. It uses the compositor's frame count and timestamps so skipped JavaScript callbacks do not look like skipped video frames. The direct and converted two-screen seek suite passed.

### Surf relay

Run `node scripts/test-surf-stream.js --perf`. This starts two isolated local Drift instances with a moving background, canvas and audio in the host's offscreen browser. A guest receives that tab through the hub relay. An eight-second sample measures encoded and decoded frames, guest bitrate and each instance's summed Electron process CPU. The existing functional checks also test a simultaneous media stream later in the session.

The first run sent 30.1 fps and decoded 29.9 fps at 1920×1080, with 2.78 Mb/s received. The host and guest used approximately 3.0% and 1.3% CPU. A repeat measured 30.0 fps at both ends.

Run `node scripts/test-surf-stream.js --perf --gpu-load` to add a concurrent 3840×2160 Nebula shader pass on an offscreen WebGL canvas in the host renderer. The probe counted 470 submissions around the eight-second sample. The host encoded 29.86 fps and the guest decoded 29.85 fps at 2.75 Mb/s. All relay checks passed. Device-wide NVIDIA utilization sampled around this interval was 31–44%. This workload does not isolate Drift's GPU cost or establish performance under saturation, WAN latency or multiple guests. No change to the sender's 30 fps cap was warranted.

### 4K60 local playback

Run `node scripts/test-render-perf.js --4k` with ffmpeg. The visible test uses a 3840×2160 H.264 source on the same three lower-resolution displays. It records buffering, seek and playback events including warm-up. Frame counters cover the subsequent four seconds of each phase.

In the instrumented baseline, a short stall led to seven automatic seeks across the three Mirror players. One seek took 1.92 seconds. The players reported positions of 2.731, 4.627 and 2.738 seconds at the end of the sample. A seek can change the reported position before a new picture arrives, so this spread is a symptom of the seek cycle, not a measurement of visible frame skew.

The lead player can now correct the local clock after buffering. Direct playback gets a short recovery window during startup and after a stall before seeking to correct moderate lag. Explicit jumps still seek immediately. The adjustment excludes shared, remote and converted playback.

| Mirror result | Instrumented baseline | First retest | Final retest |
| --- | ---: | ---: | ---: |
| Automatic seeks across three players | 7 | 0 | 0 |
| Spread of reported playback positions at sample end | 1896 ms | 13 ms | 1 ms |
| Dropped / total frames | 30 / 882 | 26 / 724 | 11 / 726 |

The extra frames processed during seeks make the baseline drop fraction a poor measure of smoothness. The final run still had an early buffering interval of about 0.54 seconds. In Mix, the video dropped zero of 239 frames and both scenes drew at 29.9 fps. These short samples do not establish long-session performance.

The two-screen seek suite also caught a stale preview. The time label advanced to 0:33 but the previous picture remained until the check timed out. The preview now waits for a matching video frame before caching the picture, with an 80 ms fallback after the seek completes for windows that do not present frames. Three consecutive runs of `node scripts/test-video-seek.js` passed after the change, including direct and converted seeking.

### Three Surf viewers under sustained GPU load

Run `node scripts/test-surf-stream.js --multi` for three guests watching one tab for 30 seconds. Add `--gpu-load` for four 4K Nebula passes per timer tick or `--stress` for twelve. This dedicated test uses four local Drift instances and a single shared capture. The single-guest suite separately exercises navigation, downloads and media sharing.

Initially, the three guests all requested new connections after about ten seconds. The WebRTC counters restarted. The apparent 19–20 fps average calculated from those counters was invalid. The receiver now uses the same remote certificate helper as the host. When Chromium omits the certificate from stats, the helper obtains it from the connected DTLS transport. Drift still checks it against the signed fingerprint and retries if verification cannot complete. The test checks that each guest retains the same verified connection.

| Concurrent graphics load | Sampled device GPU use | Decoded fps per guest | Host captures |
| --- | ---: | --- | ---: |
| Four passes | 31–45% | 29.96, 29.96, 29.96 | 1 |
| Twelve passes | 83–88% | 29.93, 29.89, 29.89 | 1 |

All guests stayed connected at 1920×1080 in both runs. The heavier run submitted 21,180 offscreen draws and each guest received about 2.8 Mb/s. The host reported hardware H.264 encoding and no quality limitation at the six checkpoints. NVIDIA utilization includes other applications. These results cover a synthetic local workload with one shared tab, not three independent captures or internet congestion.

### Surf video mirrored across three displays

The [Surf mirror benchmark](../scripts/test-surf-mirror-perf.js) uses Drift's own GPU Surf tab, with the Sharpest fit and an unpinned bar. It serves a muted H.264 motion pattern over loopback using a fresh temporary profile. The primary 1920×1080 display hosts Surf. Mirroring sends the same 1920×1080 viewport to that window, a second 1920×1080 window and a 1680×1050 window. The 4K source is downscaled to the viewport.

Run each command separately. Both show click-through windows on the real displays and require ffmpeg.

```powershell
node scripts/test-surf-mirror-perf.js
node scripts/test-surf-mirror-perf.js --4k
```

| Source | Solo transfers/s | Mirrored transfers/s per window | Source drops | Wait events | p95 transfer gap | Longest gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1080p60 | 59.83 | 59.88 | 0 / 600 | 0 | 22.3 ms | 32.1 ms |
| 4K60 | 60.00 | 59.99 | 0 / 600 | 0 | 20.4 ms | 26.2 ms |

The test counts completed Electron shared-texture transfers over five seconds on one display and ten seconds with all three active, after 1.5 seconds of warm-up per phase. No mirrored transfer gap exceeded 50 ms. Summed Electron CPU during mirroring was 3.43% for 1080p and 4.28% for 4K. Source drops and waits come from the page's video element.

In a separate two-second check per source, the benchmark read an embedded frame number from each output canvas every 100 ms. All 20 triplets matched for each source. This samples application output before physical display scanout. It cannot rule out compositor drops, panel timing differences, site-specific player behavior or network stalls. The measured GPU path showed no sustained slowdown from mirroring and required no playback changes.

### YouTube live playback on three monitors

Run `node scripts/test-surf-youtube.js --stream=Ws4IXMlcpYk` while the stream is live. Add `--no-adblock` for a fresh profile with blocking off. Without a stream ID the test selects 1080p60 on Big Buck Bunny. Each run shows muted, click-through Drift windows on three displays, first with a shared tab and then with one fresh tab per display. Each phase lasts 60 seconds after warm-up. The stream uses YouTube Auto and opens at the live edge.

With ad blocking enabled, YouTube served 720p on all three monitors. The shared player advanced 26.38 seconds, ran out of buffered video and displayed “Something went wrong” at second 44. All three outputs still averaged 59.98 texture transfers/s. The page can keep painting while the video is frozen. The independent players used 7.85% summed Electron CPU versus 4.22% shared.

| Player | Dropped / total source frames | Waiting events | First player error |
| --- | ---: | ---: | ---: |
| Shared | 8 / 1,582 | 1 | 44 s |
| Independent d0 | 139 / 1,562 | 3 | 44 s |
| Independent d1 | 93 / 3,264 | 2 | None in 60 s |
| Independent d2 | 91 / 1,580 | 3 | 44 s |

Source counters stop at the last one-second sample before a player error resets them. Output transfer rates include the entire minute. Neither metric measures physical scanout. A separate Big Buck Bunny run at 1080p60 also showed the player error at 39 seconds shared and 39–42 seconds independently.

With ad blocking disabled in a separate temporary profile, the same live stream ran for 60 seconds mirrored at 720p with zero drops in 3,599 frames, zero waits and at least 5.96 seconds buffered. Each display received 60 transfers/s. In the independent test, d0 and d2 again ran out of video after about 30.7 seconds of playback and both showed the same error at second 44. They dropped 44/1,840 and 2/1,841 frames respectively. The primary player dropped 2/3,600 with no waits. CPU was 3.59% shared and 7.31% independent.

The independent failures reproduce without the blocker. The mirrored comparison is one run per setting at different times. The broadcast had ended by the repeat, so the difference cannot establish causation. Media request logging yielded no matching requests, leaving the cause of the buffer depletion unresolved. Use `--shared-only` for isolated mirror tests. The script now reports the first empty buffer sample and buffered seconds at five-second intervals.

The mirrored 1080p60 Big Buck Bunny control with blocking off failed at second 41 after zero drops across 2,400 frames. At second 40 the video still had 14.76 seconds buffered. At second 41 YouTube displayed the error and reset the player to 0×0 with an empty buffer. An empty buffer after a reset alone does not establish network starvation.

### YouTube media request trace

Run `node scripts/test-surf-youtube.js --shared-only --trace` and repeat with `--no-adblock`. The test listens to Chromium Network events in the Surf page and newly attached workers. It reports timings relative to the start of measurement, HTTP status, MIME type and byte counts without logging request URLs, headers or bodies. Negative timestamps are warm-up. The test now checks that uBlock Origin loaded when requested. One run with an installation error was excluded.

Big Buck Bunny, 1080p60 mirrored across three displays, fresh profiles, one measured run per setting.

| uBlock Origin | First 146-byte response in final sequence | Consecutive 146-byte responses | Last buffered sample | Player reset | Source drops |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 19.82 s | 10 | 16.68 s | 39 s | 0 / 2,280 |
| Loaded | 19.12 s | 10 | 17.72 s | 38 s | 0 / 2,220 |

Both runs switched from megabyte-sized transfers to small HTTP 200 responses roughly every two seconds. With the extension loaded, each of the ten responses carried 124 payload bytes and completed in 16–50 ms. The initial off run measured encoded transfer sizes only. Some warm-up GETs returned 403 with blocking off, but no 403 was observed in the verified blocker-on run. Playback failed in both. These traces identify a repeatable change in media delivery before the reset. They do not establish why YouTube returned those responses or whether the ended live stream had the same cause.

### GPU Surf versus standard WebView

Run `node scripts/test-surf-youtube.js --trace --shared-only --no-adblock` and repeat with `--webview`. WebView always tests one shared page. Both runs used fresh profiles with uBlock absent, three monitors and fullscreen 1080p60 Big Buck Bunny. The harness checks the actual offscreen flag.

| Mode | First of ten 124-byte payloads | First error | Last buffer | Source drops | Active mirror rate |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPU | 19.20 s | 38 s | 17.25 s | 0 / 2,221 | 60 transfers/s per window |
| WebView | 20.17 s | 41 s | 15.23 s | 2 / 2,401 | 29.73 and 29.75 frames/s |

Each final sequence had HTTP 200 responses and neither trace showed a 403. The reset reproduces with both rendering paths. GPU rates count texture deliveries. WebView rates count total video frames at the two WebRTC receivers, including 48 and 73 dropped frames respectively, through the last good source sample. The local capture in `renderer/app.js` requests 30 fps. Neither measure establishes physical scanout. The comparison does not isolate mirroring itself or explain the small responses.

### Remaining coverage

1. Profile sustained 4K playback with audio, multiple independent Surf tabs and the startup buffering interval.
2. Separate folder listing, DOM layout and thumbnail time on real mixed media. Investigate the 395 ms reopen and the variation at 160 clips.
3. Trace slow launches before navigation, time the first presented scene, and test memory retention across longer Surf and Broadcast sessions.
