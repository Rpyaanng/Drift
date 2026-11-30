// Drift: the certificate the other end of a WebRTC connection really used, for chat.js to hold against the fingerprint they
// signed. Shared by the hidden windows that connect to friends: voice, broadcasts, file transfers and the Surf stream.
// Chromium's stats normally list it. Over a relay they now and then never do, so then the DTLS transport is asked directly
// (its DER certificate, hashed as the SDP's fingerprint is: SHA-256). Either way it's the same certificate, checked the same way.
(() => {
  async function remotePrint(pc) {
    const st = await pc.getStats().catch(() => null);
    for (const s of st ? st.values() : []) {
      if (s.type !== 'transport' || !s.remoteCertificateId) continue;
      const c = st.get(s.remoteCertificateId);
      if (c) return { alg: c.fingerprintAlgorithm, fp: c.fingerprint };
    }
    const tr = ((pc.getSenders()[0] || {}).transport) || ((pc.getReceivers()[0] || {}).transport) || (pc.sctp && pc.sctp.transport);
    const der = tr && tr.state === 'connected' && tr.getRemoteCertificates ? tr.getRemoteCertificates() : [];
    if (!der.length) return null;
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', der[0]));
    return { alg: 'sha-256', fp: [...h].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':') };
  }
  window.driftRtc = { remotePrint };
})();
