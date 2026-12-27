// Live stereo ring-buffer turntable scratch processor.
// Captures the playing track continuously and scrubs forward/backward through real audio.
class ScratchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.max(48000, Math.ceil(sampleRate * 2.5));
    this.bufL = new Float32Array(this.size);
    this.bufR = new Float32Array(this.size);
    this.writePos = 0;
    this.filled = 0;
    this.readPos = 0;
    this.mode = 'live'; // 'live' | 'manual' | 'gesture'
    this.mix = 0;
    this.curVel = 1;
    this.targetVel = 1;
    this.fader = 1;
    this.manualHold = 0;
    this.gesture = null;
    this.gPos = 0;
    this.gLen = 1;
    this.port.onmessage = ({ data }) => {
      if (!data) return;
      if (data.type === 'manual') {
        if (data.active) {
          if (this.mode === 'live') {
            this.readPos = (this.writePos - 192 + this.size) % this.size;
            this.curVel = data.velocity || 0;
          }
          this.mode = 'manual';
          this.gesture = null;
          this.targetVel = Math.max(-4.5, Math.min(4.5, data.velocity || 0));
          this.manualHold = Math.ceil(sampleRate * 0.16);
        } else if (this.mode === 'manual') {
          this.mode = 'live';
          this.targetVel = 1;
          this.fader = 1;
        }
      } else if (data.type === 'gesture' && data.kind) {
        const stepSamples = Math.max(Math.ceil(sampleRate * 0.14), Math.min(Math.ceil(sampleRate * 0.55), Math.round(data.stepSamples || sampleRate * 0.25)));
        const maxBack = Math.max(256, Math.min(this.filled - 64, Math.floor(sampleRate * 1.4)));
        this.mode = 'gesture';
        this.gesture = data.kind;
        this.gPos = 0;
        this.gLen = data.kind === 'spinback' ? Math.ceil(sampleRate * 0.44) : stepSamples;
        // Start far enough behind writePos so forward strokes sweep smoothly up to live audio without wrapping into silence.
        let leadBack = 256;
        if (data.kind === 'chirp') leadBack = Math.min(maxBack - 64, Math.ceil(this.gLen * 0.85));
        else if (data.kind === 'baby') leadBack = Math.min(maxBack - 64, Math.ceil(this.gLen * 0.42));
        this.readPos = (this.writePos - Math.max(256, leadBack) + this.size) % this.size;
        this.curVel = data.kind === 'chirp' ? 2.4 : -2.1;
      }
    };
  }

  sampleGesture(p) {
    const k = this.gesture;
    if (k === 'baby') {
      // Classic "wikka-wikka" back-and-forth sinusoidal hand motion (net displacement ≈ 0)
      const wave = -Math.sin(p * Math.PI * 4);
      const vel = wave * 2.55;
      const fader = Math.abs(wave) > 0.08 ? 1 : 0.35;
      return { vel, fader };
    }
    if (k === 'chirp') {
      // Crisp forward-back chirp with sharp DJ crossfader cut at the apex
      if (p < 0.34) {
        const s = Math.sin((p / 0.34) * Math.PI);
        return { vel: 0.6 + s * 2.6, fader: 1 };
      }
      if (p < 0.45) return { vel: 0.1, fader: 0 };
      if (p < 0.86) {
        const s = Math.sin(((p - 0.45) / 0.41) * Math.PI);
        return { vel: -(0.7 + s * 2.7), fader: 1 };
      }
      return { vel: 0, fader: 0 };
    }
    if (k === 'rev') {
      // Smooth reverse vinyl pull with natural deceleration
      const vel = -(1.25 + 1.15 * Math.sin(p * Math.PI));
      return { vel, fader: p < 0.88 ? 1 : Math.max(0, (1 - p) / 0.12) };
    }
    // spinback: rapid reverse whip with natural platter friction decay
    const vel = p < 0.2 ? -(0.8 + (p / 0.2) * 4.6) : -5.4 * Math.pow(1 - (p - 0.2) / 0.8, 1.45);
    const fader = p < 0.74 ? 1 : Math.max(0, 1 - (p - 0.74) / 0.26);
    return { vel, fader };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output.length) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const n = outL.length;
    const size = this.size;
    const bufL = this.bufL;
    const bufR = this.bufR;

    for (let i = 0; i < n; i++) {
      const dryL = inL ? inL[i] : 0;
      const dryR = inR ? inR[i] : 0;

      if (this.mode === 'live') {
        bufL[this.writePos] = dryL;
        bufR[this.writePos] = dryR;
        this.writePos = (this.writePos + 1) % size;
        if (this.filled < size) this.filled++;
        this.mix *= 0.988;
        this.fader += (1 - this.fader) * 0.05;
      } else {
        if (this.mode === 'manual') {
          if (--this.manualHold <= 0) {
            this.mode = 'live';
            this.targetVel = 1;
          }
          const speed = Math.abs(this.curVel);
          const wantFader = speed > 0.04 ? Math.min(1, 0.3 + speed * 0.7) : 0;
          this.fader += (wantFader - this.fader) * 0.04;
        } else if (this.mode === 'gesture') {
          const p = this.gPos / this.gLen;
          if (p >= 1) {
            this.mode = 'live';
            this.gesture = null;
            this.targetVel = 1;
            this.fader = 1;
          } else {
            const g = this.sampleGesture(p);
            this.targetVel = g.vel;
            this.fader += (g.fader - this.fader) * 0.08;
            this.gPos++;
          }
        }
        this.mix += (1 - this.mix) * 0.032;
        this.curVel += (this.targetVel - this.curVel) * 0.025;
        this.readPos += this.curVel;
        // Keep readPos inside the captured history window so we never read unwritten silence.
        const maxBack = Math.min(this.filled - 64, Math.floor(sampleRate * 1.4));
        if (maxBack > 256) {
          let behind = (this.writePos - this.readPos + size) % size;
          if (behind < 64) {
            this.readPos = (this.writePos - maxBack + size) % size;
          } else if (behind > maxBack) {
            this.readPos = (this.writePos - 128 + size) % size;
          }
        }
        if (this.readPos < 0) this.readPos += size;
        else if (this.readPos >= size) this.readPos -= size;
      }

      if (this.mix > 0.0005 && this.filled > 256) {
        const idx0 = Math.floor(this.readPos);
        const idx1 = (idx0 + 1) % size;
        const frac = this.readPos - idx0;
        const presence = 1.24 * this.fader;
        const sL = (bufL[idx0] + (bufL[idx1] - bufL[idx0]) * frac) * presence;
        const sR = (bufR[idx0] + (bufR[idx1] - bufR[idx0]) * frac) * presence;
        const m = this.mix;
        outL[i] = dryL * (1 - m) + sL * m;
        if (outR !== outL) outR[i] = dryR * (1 - m) + sR * m;
      } else {
        outL[i] = dryL;
        if (outR !== outL) outR[i] = dryR;
      }
    }
    return true;
  }
}

registerProcessor('scratch-processor', ScratchProcessor);
