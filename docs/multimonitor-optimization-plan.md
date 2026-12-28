# Drift Multi-Monitor Decoding & Mirrored Rendering Plan

## Background & Measured Bottlenecks

Benchmarks on Windows (RTX 4070 SUPER, Electron `45.2.1+wvcus`, 2× 1920×1080 + 1× 1680×1050) in [monitor-scaling.md](monitor-scaling.md) and our Rust `wgpu` comparison in [../rust-poc/stress-results.csv](../rust-poc/stress-results.csv) established:

1. **Duplicated video decoding scales linearly**: GPU Video Decode rose from **6.9%** (1 monitor) → **14.0%** (2 monitors) → **21.9%** (3 monitors) because every monitor window in `visWins` ([main.js:6982-7088](../main.js#L6982-L7088)) creates and decodes its own `<video>` element.
2. **Startup desync causes nearly all dropped frames**: Secondary players start ~0.7 s behind the leader and run at `1.10×` catch-up ([renderer/app.js:1102-1106](../renderer/app.js#L1102-L1106)), causing **188 of 189** multi-monitor dropped frames (0 drops once settled).
3. **High baseline GPU 3D during video**: Plain 1080p60 video uses **~31% GPU 3D** regardless of monitor count (1–3 monitors), compared to **1.9%–3.2%** for Silk.
4. **Electron's D3D11/WebGL2 shader path is already fast**: On raw 4K shader stress tests, Electron outperformed `wgpu` (Vulkan/DX12) by ~1.6×–1.7× in throughput and used ~24%–27% less GPU wattage at 60 FPS. The real GPU savings come from **eliminating duplicate per-monitor decoding and rendering**, not rewriting in Rust.
5. **Zero-copy GPU texture sharing already exists in Drift**: Surf already renders offscreen via Electron's `sharedTexture` API and fans GPU frames out to every display in [web.js:1865-1883](../web.js#L1865-L1883) and [preload.js:53-107](../preload.js#L53-L107).

---

## Phase 1 — Quick Wins (Low Risk, Immediate Payoff)

### 1.1 Coordinated Multi-Monitor Video Startup Barrier
- **Problem**: `main.js` sets `vclock.startedAt` immediately when playback starts or seeks ([main.js:829](../main.js#L829), [main.js:8631](../main.js#L8631)), before secondary monitor `<video>` elements reach `readyState >= 2`.
- **Plan**:
  - Track per-window video readiness (`video-ready` IPC with `vclock.seq`) for all visible `visWins` displaying video in local playback.
  - On play/track-change/seek, hold `vclock` briefly (capped at ~1,500 ms timeout) until all participating monitors report `readyState >= 2`, then stamp `vclock.startedAt = Date.now() + 80` so every display starts on the same frame without triggering `1.10×` catch-up.
  - Keep this barrier even after Phase 3 so fallback paths (HDR/SDR mismatch, Mix mode, P2P) stay drop-free.

### 1.2 Audit & Reduce 31% Single-Monitor Video GPU 3D Usage
- **Problem**: 1-monitor 1080p60 video consumes 31.2% GPU 3D.
- **Plan**:
  - Profile what is drawing while video is active: main WebGL scene `requestAnimationFrame` loop, blurred pillarbox backdrop `vbg` ([renderer/app.js:889-903](../renderer/app.js#L889-L903)), LSD/system shader overlays, or Chromium video compositing.
  - Skip/pause hidden canvas/WebGL renders when plain `<video>` fills 100% of the viewport with no active overlay or shader effect.
  - Verify GPU 3D utilization and board wattage (`nvidia-smi`) before and after.

---

## Phase 2 — Multiplex the `sharedTexture` Receiver in `preload.js`

Currently, [preload.js:53-107](../preload.js#L53-L107) registers a single `sharedTexture.setSharedTextureReceiver` hardcoded to `#webGpu` (Surf).

- **Plan**:
  - Tag each `sharedTexture.sendSharedTexture(...)` call with `extraData: { channel: 'surf' | 'video' | 'scene', ... }`.
  - Refactor `preload.js` into a per-channel frame router targeting `#webGpu`, `#videoGpu`, and `#sceneGpu`.
  - Support per-monitor layout parameters on each target canvas:
    - `fit`: `'cover' | 'contain'` (with black bars or optional backdrop).
    - `crop`: optional source rectangle `(sx, sy, sw, sh)` for **Span mode** so each monitor draws its own slice of a single shared `VideoFrame`.
  - Preserve the existing backpressure & lifecycle guarantees from [web.js:1865-1883](../web.js#L1865-L1883):
    - At most one in-flight `Promise.all` per producer; drop superseded intermediate frames.
    - Always call `frame.close()` and `tex.release()` in `finally` blocks to prevent GPU handle leaks.

---

## Phase 3 — Shared Single-Decoder Video Pipeline (Mirror & Span)

Replace N independent `<video>` decoders across `visWins` with **one** hardware decoder.

```text
Offscreen Video Host (1 hidden BrowserWindow, offscreen: { useSharedTexture: true })
  └── 1 <video> element (NVDEC hardware decode + audio / Sound Shaper)
        └── paint (SharedTexture)
              └── main.js fans out importedSharedTexture
                    ├── Monitor 1 (#videoGpu — cover/contain or Span slice)
                    ├── Monitor 2 (#videoGpu — cover/contain or Span slice)
                    └── Monitor 3 (#videoGpu — cover/contain or Span slice)
```

### 3.1 Offscreen Video Producer (`video-host.js` + `renderer/video-host.html`)
- Lazily spawned only when `visWins.length > 1` and `mode` is `'mirror'` or `'span'` with compatible displays.
- Owns the single `<video>` element, converted audio stream (`vaud`), Sound Shaper (`ensureVidFx`), and `vclock` / `video-next` / `video-failed` events.
- Sized to the video's native aspect ratio (capped to the largest active monitor resolution) and paced via `webContents.setFrameRate(...)`.
- Destroyed or suspended cleanly when video stops, switches to 1 monitor, or falls back.

### 3.2 Follower Windows Become Pure GPU Blitters
- When shared video is active, `renderer/app.js` unloads its local `<video>` (`src = ''`), reveals `#videoGpu`, and lets `preload.js` draw the shared `VideoFrame` using that monitor's `fit` or Span crop bounds.
- Eliminates secondary player drift, `1.10×` catch-up drops, and duplicate NVDEC sessions across both **Mirror** and **Span** modes.

### 3.3 Automatic Fallback Rules
Fall back cleanly to per-window `<video>` whenever:
- Only 1 monitor is active (no benefit from offscreen hop).
- Displays have mixed HDR/SDR capabilities requiring per-display tone-mapping (`S.xc.sdr`).
- Per-window WebGL effects (e.g., LSD) require direct `<video>` sampling (until routed through the producer or `#videoGpu`).
- `useSharedTexture` is unavailable or fails on the host GPU/driver.

---

## Phase 4 — Shared Mirrored Scene Rendering (Benchmarked & Gated)

Extend the same offscreen producer → `sharedTexture` → `visWins` pattern to **Mirror-mode WebGL scenes**, gated by measured GPU wattage.

- **Why gate it**: Lightweight scenes like Silk only use **3.2% GPU 3D** across 3 monitors. Offscreen `sharedTexture` compositing adds a small fixed copy/IPC cost that can outweigh savings on trivial shaders, whereas heavy 4K shaders, Wallpaper Maker, or LSD effects save **~60%+ GPU work**.
- **Plan**:
  - Add a lazy offscreen scene host (`scene-host.js`) for Mirror mode when `visWins.length > 1`.
  - Render the active WebGL scene **once** at the largest active monitor's resolution (respecting `quality`), fan out the `SharedTexture`, and pause local `requestAnimationFrame` loops on follower `visWins`.
  - Keep `Mix` mode (per-display scenes) and interactive game scenes (`GAME_SCENES`) local to their windows.
  - Benchmark both light (Silk) and heavy 4K shaders with `nvidia-smi` board power; auto-enable shared scene rendering only where it measurably reduces wattage (or expose an *Auto / Shared / Per-monitor* setting).

---

## Phase 5 — Verification & Benchmark Targets

Re-run [../scripts/test-monitor-scaling.ps1](../scripts/test-monitor-scaling.ps1) with `nvidia-smi` power logging after each phase:

| Metric | Current Baseline (3 monitors) | Target |
|---|---:|---:|
| Video GPU Decode | 21.9% | **~7–8%** |
| Video startup dropped frames | 128 / 3,014 (4.2%) | **0** |
| Video GPU 3D (1 & 3 monitors) | ~31% | **Significantly lower** (Phase 1 audit) |
| Heavy 4K mirrored scene GPU power | 3× shader cost | **~1.1–1.3× shader cost** |
| Light scene (Silk) 3-monitor FPS & power | 60 FPS / 3.2% GPU 3D | **No regression** |
| Surf, Span, Mix, HDR fallback, resize/sleep | Working | **No regressions** |
