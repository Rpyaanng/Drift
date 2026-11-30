# Surf: a tab for each view

**Status: built.** `<webview>` mode went with option (a): per-monitor tabs need **Draw pages on the graphics card**;
without it every monitor shares the Surf monitor's tab, as before. Tests: `scripts/test-surf-views.js` (your own Surf, two
pretend monitors) and the per-person checks in `scripts/test-surf-stream.js`. Where the build differs from the plan below:
- The hub's start page still asks "was the last click anywhere the host's?" (`lastHand`), not per page: its requests don't
  say which tab they come from, and the global answer errs on the safe side.
- A hub tab that nobody is watching still plays on the host's PC, as background tabs did before.
- Choosing Surf on another monitor without Mirror adds a view there (`surfAlso` in main.js). Putting Surf away on the Surf
  monitor while another still shows it hands that monitor the browser (`web.rekey`), with nothing loaded again.

Today Surf has tabs, but one tab is "in front" for everyone looking at it. Your own Surf shows on one monitor (mirroring
copies that same tab to the others). On a hub's Surf stream, switching tabs switches it for everyone.

This plan gives each **view** its own tab in the same browser:
- **Your own Surf:** each monitor showing Surf is a view, so monitor 1 can show YouTube while monitor 2 shows a recipe.
- **A hub's Surf stream:** each person is a view, so two friends can read different pages in the one shared browser.

Tabs, sign-ins and history stay one set: it's still one browser. **Drift does the work once per tab, not once per view.** A
tab is drawn (or captured) once, however many views show it. If every view is on the same tab, it costs what it costs today.

## What people get

- Clicking a tab (or `Ctrl+Tab`, `Ctrl+1`…) changes the tab of **the view you clicked in**: your monitor, or you in a hub.
  The other views stay put.
- `Ctrl+T`, **Open link in new tab**, and links that open a new tab open it in the view that asked for it.
- Each tab in the bar shows where it's showing: little monitor numbers in your own Surf, faces in a hub. In a hub, clicking
  someone's face in the hub bar takes you to their tab.
- Choosing Surf on another monitor adds a view there, on the same tab as the one already showing. You can then pick another
  tab there. **Mirror** now just means "every monitor shows Surf". The monitors start on the same tab and can each go their
  own way.
- In a hub you see and hear only your own tab, and see pointers only from people on that tab.
- Closing a tab moves every view on it to the tab next to it. In a hub, the people moved get a note saying who closed it.

## Spikes (done)

### S5: several hub tabs captured at once (`spikes/surf-stream/tabs.js`)
Three offscreen tabs, each with its own picture and tone, captured by one hidden window, as the stream window would.

| | fps | sound in each capture | CPU (% of one core, all processes) |
| --- | --- | --- | --- |
| no capture (pages running) | | | 17 |
| one capture | 30 | its own tone | 23 |
| three captures | 30, 30, 30 | only its own tone (the others 85 dB or more below) | 33 |
| three, two of them `stopPainting()` | 30, 30, 30 | as above | |

- Concurrent captures work, and each has only its own tab's sound. A capture keeps running without painting.
- Each extra capture costs about 5% of one core. Each watcher already has their own encoder, so upload stays one 1080p30
  stream per watcher.

### S6: your own Surf on several monitors (`spikes/surf-stream/views.js`)
Three offscreen tabs at 1080p and 60 fps, as with **Draw pages on the graphics card**. Each tab's frames go to the windows
showing it the way `web.js hand()` does: imported once, then sent to every window. A preload like `preload.js` draws them.

| windows → tabs | frames a second in each window | CPU (% of one core, all processes) | cost over nothing shown |
| --- | --- | --- | --- |
| nothing shown | | 18 | |
| 1 → 1 | 60 | 31 | 13 |
| 2 → 2 different tabs | 60, 60 | 42 | 24 |
| **2 → the same tab** | 60, 60 | 37 | **19** |
| 3 → 3 different tabs | 60, 60, 60 | 59 | 41 |
| **3 → the same tab** | 60, 60, 60 | 49 | **31** |
| 3 → two on one tab, one on another | 60, 60, 60 | 52 | 34 |

- Every window gets the full 60 fps in every layout. Nothing new is needed from Electron. Per-tab viewer sets work exactly
  like web.js's single one.
- **Sharing a tab saves about 40%** of what each extra view would otherwise cost (about 6 against 11 per extra view).
  Sharing skips drawing the page again; only handing the frame to one more window remains. On a heavy page (video, maps)
  drawing costs more than in this test, so sharing saves more.
- Each different tab on screen adds roughly 11 to 17% of a core here. That's GPU-process CPU and page drawing. These runs
  measure CPU only; the graphics card's own load isn't in them.

## The design: views, and tabs that know who's looking

One idea for both browsers in web.js: `views: Map<viewKey, tabId>`. A view key is a monitor key in your own Surf, and a
member id (or the host's own) in the hub's. Everything that today means "the tab in front" (`cur()`) becomes "the tab of
this view" (`cur(view)`). Each tab keeps the set of views on it. **Work is done per tab with at least one view, and handed
to all of them:**

| | today | per view |
| --- | --- | --- |
| own Surf, graphics card | one tab paints, one `viewers` set | each tab paints if any monitor shows it; `t.viewers` per tab (S6) |
| hub stream | one capture of the front tab, sent to every watcher | one capture per tab someone is on, shared by everyone on it (S5) |
| own Surf, `<webview>` (the default) | the tab's `<webview>` in one window; other monitors get it as a local WebRTC stream | see "The `<webview>` mode" |

### web.js
- `active` becomes `views`. `cur()` becomes `cur(view)`. About 30 places use it: `act`, `input`, `nav`, `zoom`, reload and
  stop, find, `menuPick`'s new tabs, and `opened()` (a new tab goes to the view that last touched that page).
- `act(m, k)` already gets the monitor `k`, and the hub's `act`/`input` already know `who`. Those become the view.
- Own Surf: `viewers` (one set) becomes `t.viewers`. `paint`/`hand` work per tab, and `frameOut`/`frameNext` move onto the
  tab. `painting()` paints a tab while any view shows it. `viewer(wc, yes)` takes the tab of that window's monitor.
- Each tab is sized for the monitor(s) showing it, using the `pageSize` stretch that mirroring has now. A tab moving
  between monitors gets `setContentSize`. It doesn't reload.
- Hover and the page's cursor go per page (`WeakMap`). A tab's cursor goes to the windows (or the member) on it. `menuBy`
  and `lastHand` go per page too. `enters` and surf-route's frame state are already per person or per page.
- `sid` and `captureFrame(tabId)` go per tab.
- `view(viewKey)`: the same tab list for every view, plus that view's `active` and `back`/`fwd`, and `here` on each tab
  (monitor numbers or faces). `saved()` keeps each monitor's tab, so a restart brings back the layout.
- `newTab(u, behind, view)` moves only that view. `closeTab` moves every view on the tab. A monitor that goes away, or a
  member who leaves, is removed from `views`.

### main.js
- `pushState`: each window gets its own monitor's view of Surf (`active`, `back`/`fwd`). The tab list is the same for all.
- The `surf` commands from a window already carry its monitor (`web.act(c, k)`), so the window's bar acts on its own tab.
- **Mirror** becomes "Surf on every monitor": each added monitor starts on the tab of the monitor it came from.
- Hub: `ssState()` sends each watcher their own `active`. `onSsData` passes `from` as the view. Pointers carry their tab,
  and `ptrSet` shows only the people on it. Before each grab, the stream window says which tab it wants. One grab at a time,
  so answers can't cross. `hubChanged` checks each tab's `sid`. `chat.ssSet` title: the most-watched tab, plus "and 2 more".

### renderer/surf-stream.js (hub)
- `cap` becomes `caps: Map<tabId, { st, users }>`, with a `tab` on each peer. When a peer switches, it `replaceTrack`s onto
  that tab's capture, starting one if needed, and a capture nobody uses stops. This is today's `recapture`, done per peer.
- The host hears the capture of their own tab if there is one. Otherwise that page plays here at their Surf level. Mute
  goes per page.

### renderer/app.js
- The Surf bar shows this window's own `active`, and `here` marks on the tabs. The offscreen canvas (`gpuEl`) shows
  whichever tab this monitor is on. That's already true, because the texture that arrives is for this window's tab.
- The hub bar's face click goes to that person's tab.

## The `<webview>` mode (your own Surf, drawing off)
A `<webview>` belongs to one window, and moving it to another window reloads the page. Different tabs on different
monitors still work, and cheaply: each monitor's window holds the `<webview>`s of its own tabs, drawn natively. But:
- **Two monitors on the same tab** can share it only the way mirroring does now: a local WebRTC stream from the window
  holding it, which encodes and decodes on this PC. That's the opposite of the saving above.
- **Taking a tab to a monitor whose window doesn't hold it** reloads it there (losing a video's position), or shows it as
  that stream.

Options: (a) per-monitor tabs need **Draw pages on the graphics card**, and without it Surf stays on one monitor with
mirroring as now; (b) switch to drawing on the graphics card automatically when a second monitor picks a different tab;
(c) do the `<webview>` version with its reload and stream rules. **Recommendation: (a) first**, then make graphics-card
drawing the default once it has had more use. It's still marked experimental. This is your decision.

## Tests
- `scripts/test-surf-stream.js`: two watchers on different tabs each get their own title, and their capture is the right
  page (check the page's text, not a screenshot). A click lands in the watcher's own tab only. Closing a tab moves the people
  on it. Pointers are filtered by tab. Use `need()` on the first check that later steps depend on.
- `DRIFT_TESTMIRROR` with `DRIFT_FAKE_DISPLAYS=2 DRIFT_TESTGPU=1`: monitor 2 picks another tab. Each window's canvas gets
  its own tab, and a click on monitor 2 reaches tab 2. Both on one tab: only one page paints (count paint events per tab,
  not screenshots, since test windows are hidden).

## How hard
**Medium, with no unknowns left after S5 and S6.** It's one refactor in web.js used by both browsers. The rest follows
existing patterns.

| part | rough size |
| --- | --- |
| web.js: `views`, `cur(view)`, per-tab painting, hover and capture | ~250 lines |
| main.js: per-window and per-watcher state, Mirror as views, capture by tab | ~120 |
| surf-stream.js: captures per tab | ~60 |
| app.js: the bar's own tab, `here` marks, face click | ~50 |
| tests: the two cases above | ~80 |

Roughly two working sessions. Do the web.js refactor and your own Surf first, since it's easiest to see on one PC. The
hub stream comes second, on top of the same refactor.

Risks to watch:
- **Two views typing at once on different tabs.** Each offscreen page has its own focus, so it should be fine. Tests check it.
- **The host's sound in a hub** (mute per page, the ear) is the fiddliest part.
- **Your own Surf's sound:** every tab already plays in the background, as in Chrome, so two monitors on two videos both
  play. That's expected, but the mixer's single Surf level covers both.
