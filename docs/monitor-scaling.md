# Drift 1.19.1 monitor scaling

Windows, RTX 4070 SUPER, Electron 45.2.1+wvcus. The benchmark launches the full app using its test harness, a new profile per launch, muted output, visible click-through windows and no cats. Mirror mode uses Silk at quality 1, followed by a local H.264 1920×1080 60 FPS FFmpeg test pattern. The primary and right displays each have 1920×1080 pixels. The third display is the left 1680×1050 panel. The OS keeps all three connected.

Use PowerShell 7.4+, installed repo dependencies and FFmpeg. Close other instances using the repo's Electron executable. The test covers active screens, then exits. Each invocation writes to a fresh temporary directory printed at startup. The script assumes the physical display order above.

```powershell
./scripts/test-monitor-scaling.ps1
./scripts/test-monitor-scaling.ps1 -Counts 3,2 -Settled
```

The [six main runs](monitor-scaling.csv) used 1, 2, 3, 3, 2, 1 displays. Each phase warms for 2.5 seconds, then measures eight seconds. Windows process counters cover about six seconds within each sample. CPU uses one logical core as 100%. Memory is summed private commit across Electron processes. Dedicated GPU memory can count shared allocations multiple times. GPU percentages sum matching Windows engine running times. They vary with driver clocks and are not a measure of total GPU saturation. Startup helpers outside Electron are excluded.

Every Silk canvas submitted 60.0–60.1 draws/s with a 16.8 ms p95 interval. Draws measure WebGL submissions, not physical presentation. From one to three displays, average private commit increased from 488 to 648 MiB for Silk and 1,016 to 1,278 MiB for video. Video decode rose from 6.9% to 14.0% to 21.9%.

Chromium recorded 1/962, 61/1,980 and 128/3,014 dropped video frames respectively. Secondary players started playing roughly 0.7 seconds after the leader. They were running at 1.10× at the sample start in both two- and three-display runs. Those players accounted for 188 of the 189 multi-display drops. See the [playback recovery logic](../renderer/app.js#L1102).
The [follow-up checks](monitor-scaling-settled.csv) extended the video warm-up to 14 seconds using a 30-second clip. Chromium reported zero drops in 962 frames on two screens and 1,440 frames on three. Decode remained at 13.8% and 21.1% respectively. This points to startup synchronization as the first playback issue to investigate. These short samples do not establish long-session reliability.
