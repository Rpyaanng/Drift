/* Drift — the Surf stream's sender (docs/plans/streams.md §2, §3). This hidden window exists, on the PC hosting a hub, while
   anyone in the hub watches its Surf stream. It captures the hub's browser (main.js answers getDisplayMedia with the browser's
   own frame: never a screen or any other page), and sends that one capture to every watcher, each over a connection of
   their own, relayed through the hub's TURN server unless "Connect directly" is on. Each connection also carries a data
   channel: what the watcher does (their mouse and keys over the picture, the Surf bar, where their pointer is) comes back
   over it, and goes to main.js, which checks it and plays it into the browser. What the host's Drift says (the browser's
   tabs and address, everyone's pointers, notes) goes out over it.

   The window never sees a key or the hub. main.js hands it SDPs that chat.js has already checked against the watcher's
   signature, and its own offers go back to be signed. It applies exactly the SDP it was given. Once connected, it reports
   the certificate the other side really used, and chat.js closes the connection if that isn't the one they signed.
   Each watcher has a tab of their own in the one browser (docs/plans/surf-tabs-per-person.md): there is one capture for each tab
   someone is on, shared by everyone on it. When a watcher goes to another tab, their connection is swapped onto that tab's
   capture (replaceTrack, starting it if nobody was on it), so nobody has to connect again, and a capture nobody uses stops. A tab
   whose page comes in anew (main.js names each tab's stream: `sids`) is captured again and swapped in for everyone on it. */
(() => {
  const api = window.surfStream;
  const peers = new Map();        // watcher id -> { pc, dc, early, id, cap }
  let cfg = null, cert = null, startedOk = null, codecOrder = null;
  const started = new Promise((ok) => { startedOk = ok; });
  const log = (t) => api.send('log', String(t));
  let tabs = { peers: {}, sids: {}, me: 0 };       // from main.js: each watcher's tab, each tab's stream name, the host's own tab
  const caps = new Map();       // tab -> { st (a promise of the stream, or null), sid, live }
  const stop = (st) => { if (st) st.getTracks().forEach((t) => t.stop()); };

  // ---- the captures: a hub browser's tab, picture and sound, 30 frames a second ----
  // One attempt at a time: main.js answers each getDisplayMedia with the tab it was last told (surfStream.want), so they can't
  // cross. Each attempt queues on its own, and the wait between a tab's attempts is outside the queue, so a page that isn't in
  // yet doesn't hold up the capture of a tab someone has just gone to.
  let grabs = Promise.resolve();
  const queued = (fn) => { const run = grabs.then(fn); grabs = run.catch(() => null); return run; };
  async function attempt(tab, still) {
    if (!still() || !(await api.want(tab))) return null;
    const ask = navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    let late = false;
    const st = await Promise.race([ask, new Promise((_r, no) => setTimeout(() => { late = true; no(new Error('no answer')); }, 3000))])
      .catch((e) => { if (late) ask.then(stop, () => {}); throw e; });       // (an answer after giving up is stopped, not left running)
    if (!st || !st.getVideoTracks().length) { stop(st); return null; }
    for (const t of st.getVideoTracks()) t.contentHint = 'detail';
    return st;
  }
  async function grab(tab, still) {
    for (let i = 0; i < 10 && still(); i++) {       // a page that has only just come in can't be captured straight away
      try { const st = await queued(() => attempt(tab, still)); if (st) return st; } catch (e) { if (i === 9) log('the hub\'s browser could not be captured: ' + e.message); }
      await new Promise((r) => setTimeout(r, 500));
    }
    return null;
  }
  // Tab `tab`'s capture, started if there's none (or its page has come in anew since)
  function capFor(tab) {
    const sid = tabs.sids[tab] || '', old = caps.get(tab);
    if (old && old.sid === sid) return old;
    const c = { st: null, sid, live: false };
    caps.set(tab, c);
    c.st = grab(tab, () => caps.get(tab) === c).then((st) => {
      if (caps.get(tab) !== c) { stop(st); return null; }
      c.live = !!st; told();
      return st;
    });
    if (old) c.st.then(() => old.st.then(stop));       // the old one stops once everyone on it has the new one (or it failed)
    return c;
  }
  const tabOf = (id) => +(tabs.peers[id] || tabs.me || 0);
  // Watcher `p` onto their tab's capture: swapped in on their connection once it's there
  function place(p) {
    const c = capFor(tabOf(p.id));
    if (p.cap === c) return;
    p.cap = c;
    c.st.then((st) => {
      if (!st || p.cap !== c || !p.pc || peers.get(p.id) !== p) return;
      for (const s of p.pc.getSenders()) {
        const t = s.track ? st.getTracks().find((x) => x.kind === s.track.kind) : null;
        if (t) s.replaceTrack(t).catch(() => {});
      }
    });
  }
  // Everyone where they should be, and the captures nobody uses stopped
  function sync() {
    for (const p of peers.values()) place(p);
    for (const [tab, c] of caps) if (![...peers.values()].some((p) => p.cap === c)) { caps.delete(tab); c.st.then(stop); }
    told();
  }
  // main.js: which tabs are being captured (they're silent on the host's PC, and play at full level for the watchers); and the
  // host's ear follows
  let toldKey = '';
  function told() {
    const list = [...caps.entries()].filter(([, c]) => c.live).map(([tab]) => tab), k = list.join(',');
    if (k !== toldKey) { toldKey = k; api.send('caps', { tabs: list }); }
    hear();
  }
  // ---- the host's own ears: while their own tab is captured, it's silent on the host's PC (so the watchers get it at full level)
  // and the host hears this capture instead, at their Surf level (main.js sends 'hear'; 0 when they aren't in the hub). A tab of
  // theirs nobody else is on plays on the host's PC as it is. ----
  const ear = new Audio();
  let earVol = 0, earSt = null;
  async function hear() {
    const c = caps.get(+tabs.me || 0), st = c && c.live ? await c.st : null;
    if (caps.get(+tabs.me || 0) !== c) return;       // (changed meanwhile: that call sees to it)
    const on = !!(st && st.getAudioTracks().length);
    if (!on || !(earVol > 0)) { ear.pause(); ear.srcObject = null; earSt = null; return; }
    if (earSt !== st) { earSt = st; ear.srcObject = new MediaStream(st.getAudioTracks()); }
    ear.volume = Math.min(1, earVol);
    ear.play().catch(() => {});
  }
  // H.264 first when the graphics card encodes it efficiently (as page streaming does: renderer/app.js videoCodecs)
  function videoCodecs() {
    if (!codecOrder) codecOrder = (async () => {
      const all = (RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities('video') || {}).codecs || [];
      const h264 = all.filter((c) => /^video\/h264$/i.test(c.mimeType) && /packetization-mode=1/.test(c.sdpFmtpLine || ''));
      for (const c of h264) {
        const r = await navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video: { contentType: `${c.mimeType};${c.sdpFmtpLine}`, width: 1920, height: 1080, bitrate: 8e6, framerate: 30 } }).catch(() => null);
        if (r && r.supported && r.powerEfficient) return [c, ...all.filter((x) => x !== c)];
      }
      return null;
    })().catch(() => null);
    return codecOrder;
  }
  const stereo = (sdp) => sdp.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1;maxaveragebitrate=192000');       // it's a soundtrack, not a phone call

  // ---- upload budget & software-encoder protection (same model as bc-send.js) ----
  let budget = 0, encoder = '', fresh = Date.now();
  const soft = () => !!encoder && !/MediaFoundation|NVENC|QuickSync|AMF|Hardware|VideoToolbox|D3D/i.test(encoder);
  function applyRates() {
    const n = Math.max(1, peers.size), per = Math.min(8e6, (budget || 20e6) / n);
    for (const p of peers.values()) {
      if (!p.pc) continue;
      const out = p.pc.getSenders().find((x) => x.track && x.track.kind === 'video');
      const prm = out && out.getParameters();
      if (!prm || !prm.encodings || !prm.encodings[0]) continue;
      const h = (out.track && out.track.getSettings && out.track.getSettings().height) || 1080;
      let scale = per < 1e6 ? 2 : 1;
      if (soft() && n > 1) scale = Math.max(scale, h / 720);
      prm.encodings[0].maxBitrate = Math.round(Math.max(400e3, per));
      prm.encodings[0].scaleResolutionDownBy = Math.max(1, scale);
      out.setParameters(prm).catch(() => {});
    }
  }
  setInterval(async () => {
    if (!peers.size) return;
    const all = await Promise.all([...peers.values()].map((p) => (p.pc ? p.pc.getStats().catch(() => null) : null)));
    let avail = 0, encWas = encoder;
    for (const st of all) for (const s of st ? st.values() : []) {
      if (s.type === 'outbound-rtp' && s.kind === 'video' && s.encoderImplementation) encoder = s.encoderImplementation;
      if (s.type === 'candidate-pair' && s.nominated && s.availableOutgoingBitrate) avail += s.availableOutgoingBitrate;
    }
    const b = budget;
    if (avail && Date.now() - fresh < 20000) budget = Math.max(budget, avail * 0.8);
    if (b !== budget || encWas !== encoder) applyRates();
  }, 2000);

  // ---- one connection per watcher ----
  function close(id) {
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id);
    try { if (p.pc) p.pc.close(); } catch { /* closed */ }
    api.send('peer', { id, state: '' });
    sync();       // a capture nobody is on now stops (and the host hears that page here again)
    applyRates();
  }
  async function offer(id, iceServers) {
    close(id);
    const p = { pc: null, dc: null, early: [], id, cap: null, hadPtrs: false };
    peers.set(id, p);
    place(p);
    let st = null, c = null;
    do { c = p.cap; st = await c.st; } while (peers.get(id) === p && p.cap !== c);       // (they went to another tab meanwhile)
    const codecs = await videoCodecs();
    if (peers.get(id) !== p) return;
    if (!st) { close(id); return; }
    const pc = p.pc = new RTCPeerConnection({ iceServers: iceServers || [], iceTransportPolicy: cfg.policy === 'all' ? 'all' : 'relay', certificates: [cert], bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    for (const t of st.getTracks()) pc.addTrack(t, st);
    if (codecs) for (const tr of pc.getTransceivers()) if (tr.sender.track && tr.sender.track.kind === 'video') { try { tr.setCodecPreferences(codecs); } catch { /* Chromium's own order then */ } }
    const dc = p.dc = pc.createDataChannel('surf', { ordered: true });
    dc.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data.length > 16384) return;
      let m = null; try { m = JSON.parse(e.data); } catch { return; }
      api.send('data', { from: id, m });
    };
    pc.onicecandidate = (e) => { if (e.candidate && peers.get(id) === p) api.send('signal', { to: id, d: { c: e.candidate.toJSON() } }); };
    pc.onconnectionstatechange = () => {
      if (peers.get(id) !== p) return;
      api.send('peer', { id, state: pc.connectionState });
      if (pc.connectionState === 'connected') { checkCert(p); fresh = Date.now(); applyRates(); }
      if (pc.connectionState === 'failed') close(id);       // they ask again
    };
    const o = await pc.createOffer();
    await pc.setLocalDescription({ type: 'offer', sdp: stereo(o.sdp) });
    applyRates();
    if (peers.get(id) === p) api.send('signal', { to: id, d: { sdp: { type: 'offer', sdp: pc.localDescription.sdp } } });
  }
  async function checkCert(p, tries = 0) {
    const c = await driftRtc.remotePrint(p.pc);       // (rtc-cert.js: from the stats, or the connection itself when a relay leaves them out)
    if (c) { if (peers.get(p.id) === p) api.send('cert', { peer: p.id, ...c }); return; }
    if (tries < 20 && peers.get(p.id) === p) setTimeout(() => checkCert(p, tries + 1), 250);
  }
  const sendTo = (p, m) => { if (p.dc && p.dc.readyState === 'open') { try { p.dc.send(JSON.stringify(m)); } catch { /* closing */ } } };

  api.on((m) => {
    if (m.t === 'hear') { earVol = +m.v || 0; hear(); return; }
    if (m.t === 'tabs') { tabs = { peers: m.peers || {}, sids: m.sids || {}, me: +m.me || 0 }; sync(); return; }
    if (m.t === 'start') {
      cfg = m;
      RTCPeerConnection.generateCertificate({ name: 'ECDSA', namedCurve: 'P-256' }).then((c) => { cert = c; startedOk(); }, (e) => log('no certificate: ' + e.message));       // fresh for each time the stream window opens
      return;
    }
    started.then(async () => {
      switch (m.t) {
        case 'viewer': await offer(String(m.id), m.iceServers); break;
        case 'sdp': {
          const p = peers.get(String(m.from));
          if (!p || !p.pc || !m.sdp || m.sdp.type !== 'answer') break;
          await p.pc.setRemoteDescription({ type: 'answer', sdp: String(m.sdp.sdp) });
          for (const c of p.early.splice(0)) p.pc.addIceCandidate(c).catch(() => {});
          break;
        }
        case 'candidate': { const p = peers.get(String(m.from)); if (!p || !m.c) break; if (p.pc && p.pc.remoteDescription) await p.pc.addIceCandidate(m.c).catch(() => {}); else p.early.push(m.c); break; }
        case 'left': close(String(m.id)); break;
        case 'send': for (const [id, p] of peers) if (!m.to || m.to === id) sendTo(p, m.m); break;
        // What each watcher's Surf bar shows: the tabs, the same for all (`common`), with their own tab in front (`per`). Sent only
        // when it's changed for them (`force`: again anyway, they asked)
        case 'state': for (const [id, p] of peers) {
          const s = JSON.stringify({ t: 'state', ...m.common, ...((m.per || {})[id] || {}) });
          if (s === p.state && !m.force) continue;
          if (p.dc && p.dc.readyState === 'open') { p.state = s; try { p.dc.send(s); } catch { /* closing */ } }
        } break;
        // Everyone's pointers, each with the tab it's over: each watcher gets the others' on their own tab
        case 'ptrs': {
          const src = m.list || [];
          for (const [id, p] of peers) {
            const list = src.filter((q) => q.id !== id && +q.tab === tabOf(id)).map(({ tab: _t, ...q }) => q);
            if (!list.length && !p.hadPtrs) continue;
            p.hadPtrs = list.length > 0;
            sendTo(p, { t: 'ptrs', list });
          }
          break;
        }
        default: break;
      }
    }).catch((e) => log('stream: ' + (e && e.message || e)));
  });
  api.send('hello');

  // For main.js's checks: each connection's state, what it sends, and the certificates on both ends.
  window.surfStreamTest = async () => {
    const out = { peers: {}, capture: [...caps.values()].some((c) => c.live), captures: [...caps.entries()].filter(([, c]) => c.live).map(([tab]) => tab) };
    for (const [id, p] of peers) {
      const r = { state: p.pc ? p.pc.connectionState : 'new', dc: p.dc ? p.dc.readyState : '', tab: [...caps.entries()].find(([, c]) => c === p.cap)?.[0] || 0 };
      const st = p.pc ? await p.pc.getStats() : new Map();
      for (const s of st.values()) {
        if (s.type === 'outbound-rtp' && s.kind === 'video') {
          r.framesOut = s.framesEncoded; r.bytesOut = s.bytesSent; r.size = `${s.frameWidth}x${s.frameHeight}`;
          r.encoder = s.encoderImplementation; r.limit = s.qualityLimitationReason;
          r.sourceFrames = st.get(s.mediaSourceId)?.frames;
        }
        if (s.type === 'outbound-rtp' && s.kind === 'audio') r.audioOut = s.bytesSent;
        if (s.type === 'transport') {
          const pair = st.get(s.selectedCandidatePairId);
          if (pair) { const l = st.get(pair.localCandidateId), rc = st.get(pair.remoteCandidateId); r.path = `${l && l.candidateType} -> ${rc && rc.candidateType}`; }
        }
      }
      out.peers[id] = r;
    }
    return out;
  };
})();
