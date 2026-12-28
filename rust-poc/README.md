# Drift rendering experiment

This standalone prototype compares a native wgpu port of Drift's Silk scene with an embedded Chromium surface and a minimal Electron window. The palette is Aurora, audio inputs are zero and the canvas is 1280 × 720. The browser paths share the same local WebGL2 page. The native path implements the same equations in WGSL. No Drift settings or browser profiles are used.

## Run on Windows

Run from this folder in PowerShell 7.4 or newer. Building requires Rust with the MSVC toolchain, Visual Studio C++ build tools, CMake and several GB of scratch space. Cargo downloads the pinned CEF runtime. Keep the generated runtime files next to the executable.

```powershell
cargo build --release --locked
.\target\release\drift-poc.exe
.\target\release\drift-poc.exe --vulkan
.\target\release\drift-poc.exe --browser
.\target\release\drift-poc.exe --browser --mirror
```

Use Esc or close a window to quit. In browser mode, click or type a printable character to jump forward in the animation. Mirror uses one shared texture and two swap chains. It picks the two displays closest to desktop x=0. With one display both windows overlap. The native mode skips Chromium initialization but still links libcef. Browser mode starts CEF with the app and shuts it down on exit. Run only one browser instance at once.

## Measure

The baseline requires the parent repo's installed Electron. Close any copy using that executable before running. Keep the windows visible and avoid other GPU activity. The harness opens each test window and exits automatically.

```powershell
./bench.ps1 -Rounds 2
./bench.ps1 -Rounds 2 -VulkanOnly
```

Each run allows three seconds to warm up and counts ten seconds of submissions at a target of 60 FPS. Rust timestamps the start of each successful draw, counting a mirrored pair once. CEF requires a new paint before drawing. Electron timestamps WebGL submissions using requestAnimationFrame timestamps, which can smooth apparent jitter. These are application timings, not hardware presentation timestamps or measurements of maximum throughput.

Windows counters are sampled five times about 1.5 seconds apart starting four seconds after launch. CPU is process CPU time divided by elapsed time, with 100% equal to one logical core. Private MiB is committed private bytes, not resident RAM. GPU 3D sums running time for matching Windows 3D engines. Dedicated GPU memory is summed across processes and may count shared resources twice. Driver clocks, background load and GPU scheduling can move these estimates. The script groups processes by executable path. See logs/results.csv and logs/vulkan.csv for fresh results.

## Scope

The Rust host and texture import code adapt the [cef-rs OSR example](https://github.com/tauri-apps/cef-rs/tree/6c4b3df07387a600a2dc77e0a8cf2f4c87cdcb46/examples/osr) under the included MIT license. Silk derives from Drift's renderer/shaders.js under the parent project's GPL license. CEF uses a GPU copy into an owned texture. This experiment uses a trusted local page only. It lacks Surf's isolation and navigation policies and is unsuitable for general browsing. No audio, video, DRM, WebRTC, live mode switching or platform packaging is included. Only Windows has been tested.
