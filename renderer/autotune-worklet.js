// Real-time vocal pitch detector (2x-downsampled YIN) + signed-phase Hann granular pitch shifter.
// Autotunes live microphone input to a specific target MIDI note with low latency and optional recording capture.
class AutotuneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetMidi = 60; // C4
    this.targetHz = 440 * Math.pow(2, (60 - 69) / 12);
    this.strength = 1.0; // 0..1 pitch lock amount
    this.speed = 0.15;   // 0 = instant robotic retune, 1 = smooth natural glide
    this.mix = 1.0;      // 0 = dry, 1 = wet
    this.bypass = false;
    this.recording = false;

    // Input DC/rumble high-pass (~75 Hz)
    this.hpX1 = 0;
    this.hpY1 = 0;
    const rc = 1 / (2 * Math.PI * 75);
    const dt = 1 / sampleRate;
    this.hpAlpha = rc / (rc + dt);

    // 2x-downsampled ring buffer for YIN pitch detection (at sampleRate / 2)
    this.dsRate = sampleRate / 2;
    this.dsSize = 2048;
    this.dsBuf = new Float32Array(this.dsSize);
    this.dsWrite = 0;
    this.dsAccum = 0;
    this.dsPhase = 0;
    this.dsHop = 0;
    this.dsHopSize = 256; // analyze every 512 input samples (~10.7 ms at 48 kHz)
    this.yinWin = 512;
    this.minLag = Math.max(12, Math.floor(this.dsRate / 850));
    this.maxLag = Math.min(this.yinWin - 2, Math.ceil(this.dsRate / 72));
    this.yinDiff = new Float32Array(this.maxLag + 2);

    // Pitch tracking state
    this.histHz = [0, 0, 0];
    this.histIdx = 0;
    this.detectedHz = 0;
    this.voiced = false;
    this.voicedHold = 0;
    this.targetRatio = 1.0;
    this.curRatio = 1.0;

    // Granular dual-tap delay-line pitch shifter (signed-phase Hann crossfade)
    this.bufSize = 8192;
    this.bufMask = this.bufSize - 1;
    this.ring = new Float32Array(this.bufSize);
    this.writePos = 0;
    this.grainLen = Math.max(512, Math.min(2400, Math.round(sampleRate * 0.036)));
    this.minDelay = 64;
    this.phase = 0;

    // Soft noise gate & telemetry
    this.env = 0;
    this.meterPeak = 0;
    this.meterCount = 0;
    this.meterInterval = Math.max(1024, Math.round(sampleRate * 0.05));

    // Recording chunk buffer (flush every 2048 samples)
    this.recBuf = new Float32Array(2048);
    this.recPos = 0;

    this.port.onmessage = ({ data }) => {
      if (!data) return;
      if (data.type === 'params') {
        if (Number.isFinite(data.targetMidi)) {
          this.targetMidi = Math.max(36, Math.min(84, Math.round(data.targetMidi)));
          this.targetHz = 440 * Math.pow(2, (this.targetMidi - 69) / 12);
        }
        if (Number.isFinite(data.strength)) this.strength = Math.max(0, Math.min(1, data.strength));
        if (Number.isFinite(data.speed)) this.speed = Math.max(0, Math.min(1, data.speed));
        if (Number.isFinite(data.mix)) this.mix = Math.max(0, Math.min(1, data.mix));
        if (typeof data.bypass === 'boolean') this.bypass = data.bypass;
      } else if (data.type === 'record') {
        if (data.on) {
          this.recording = true;
          this.recPos = 0;
        } else if (this.recording) {
          this.recording = false;
          if (this.recPos > 0) {
            const slice = this.recBuf.slice(0, this.recPos);
            this.port.postMessage({ type: 'rec-chunk', samples: slice }, [slice.buffer]);
            this.recPos = 0;
          }
          this.port.postMessage({ type: 'rec-done' });
        }
      }
    };
  }

  detectPitch() {
    const win = this.yinWin;
    const maxLag = this.maxLag;
    const minLag = this.minLag;
    const size = this.dsSize;
    const buf = this.dsBuf;
    const start = (this.dsWrite - win - maxLag + size * 2) % size;

    // Check signal energy in analysis window
    let energy = 0;
    for (let i = 0; i < win; i++) {
      const s = buf[(start + i) % size];
      energy += s * s;
    }
    const rms = Math.sqrt(energy / win);
    if (rms < 0.008) {
      this.voiced = false;
      return;
    }

    // YIN difference function + cumulative mean normalized difference
    const diff = this.yinDiff;
    diff[0] = 1;
    let runningSum = 0;
    let bestTau = -1;
    let bestVal = 1;
    let firstBelow = -1;

    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < win; i++) {
        const a = buf[(start + i) % size];
        const b = buf[(start + i + tau) % size];
        const d = a - b;
        sum += d * d;
      }
      runningSum += sum;
      const cmnd = runningSum > 1e-12 ? (sum * tau) / runningSum : 1;
      diff[tau] = cmnd;

      if (tau >= minLag) {
        if (cmnd < bestVal) {
          bestVal = cmnd;
          bestTau = tau;
        }
        if (firstBelow < 0 && cmnd < 0.18) {
          firstBelow = tau;
        }
      }
    }

    // Refine local minimum starting from firstBelow if found
    let tau = -1;
    if (firstBelow >= minLag) {
      tau = firstBelow;
      while (tau + 1 <= maxLag && diff[tau + 1] < diff[tau]) tau++;
    } else if (bestTau >= minLag && bestVal < 0.34) {
      tau = bestTau;
    }

    if (tau < minLag) {
      this.voiced = false;
      return;
    }

    // Parabolic interpolation around tau for sub-sample accuracy
    let refined = tau;
    if (tau > minLag && tau < maxLag) {
      const y0 = diff[tau - 1];
      const y1 = diff[tau];
      const y2 = diff[tau + 1];
      const denom = 2 * (2 * y1 - y2 - y0);
      if (Math.abs(denom) > 1e-9) {
        refined = tau + (y0 - y2) / denom;
      }
    }

    const hz = this.dsRate / refined;
    if (hz < 70 || hz > 900) {
      this.voiced = false;
      return;
    }

    // Median-of-3 filter rejects single-frame octave jumps
    this.histHz[this.histIdx] = hz;
    this.histIdx = (this.histIdx + 1) % 3;
    const a = this.histHz[0], b = this.histHz[1], c = this.histHz[2];
    let med = hz;
    if (a > 0 && b > 0 && c > 0) {
      med = a > b ? (b > c ? b : a > c ? c : a) : (a > c ? a : b > c ? c : b);
    }

    this.detectedHz = med;
    this.voiced = true;
    this.voicedHold = 6; // hold ~64 ms through brief unvoiced consonants
    const rawRatio = Math.max(0.35, Math.min(3.0, this.targetHz / med));
    this.targetRatio = Math.pow(rawRatio, this.strength);
  }

  readRing(delaySamples) {
    let pos = this.writePos - delaySamples;
    while (pos < 0) pos += this.bufSize;
    const i0 = Math.floor(pos) & this.bufMask;
    const i1 = (i0 + 1) & this.bufMask;
    const frac = pos - Math.floor(pos);
    return this.ring[i0] + (this.ring[i1] - this.ring[i0]) * frac;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output.length) return true;
    const outL = output[0];
    const outR = output[1];
    const inCh = input && input[0] ? input[0] : null;
    const n = outL.length;

    if (!inCh) {
      outL.fill(0);
      if (outR) outR.fill(0);
      return true;
    }

    // Retune smoothing coefficient per sample (speed 0 = ~3 ms instant lock, 1 = ~85 ms natural glide)
    const tauSec = 0.003 + this.speed * this.speed * 0.082;
    const ratioAlpha = 1 - Math.exp(-1 / (tauSec * sampleRate));
    const L = this.grainLen;
    const minD = this.minDelay;
    const ring = this.ring;
    const mask = this.bufMask;

    for (let i = 0; i < n; i++) {
      // High-pass filter input to remove DC and low rumble
      const raw = inCh[i];
      const hp = this.hpAlpha * (this.hpY1 + raw - this.hpX1);
      this.hpX1 = raw;
      this.hpY1 = hp;

      const absIn = Math.abs(hp);
      if (absIn > this.meterPeak) this.meterPeak = absIn;
      this.env += (absIn - this.env) * (absIn > this.env ? 0.02 : 0.0008);

      // Write to pitch-shifter ring buffer
      ring[this.writePos] = hp;
      this.writePos = (this.writePos + 1) & mask;

      // 2x boxcar downsample into pitch analysis ring buffer
      this.dsAccum += hp;
      if (++this.dsPhase >= 2) {
        this.dsBuf[this.dsWrite] = this.dsAccum * 0.5;
        this.dsWrite = (this.dsWrite + 1) % this.dsSize;
        this.dsAccum = 0;
        this.dsPhase = 0;
        if (++this.dsHop >= this.dsHopSize) {
          this.dsHop = 0;
          this.detectPitch();
          if (!this.voiced) {
            if (this.voicedHold > 0) this.voicedHold--;
            else this.targetRatio = 1.0;
          }
        }
      }

      // Smooth pitch ratio toward target
      const desiredRatio = this.bypass ? 1.0 : this.targetRatio;
      this.curRatio += (desiredRatio - this.curRatio) * ratioAlpha;

      // Signed-phase dual-tap Hann pitch shifter (click-free across r = 1)
      this.phase += (1 - this.curRatio) / L;
      if (this.phase >= 1) this.phase -= Math.floor(this.phase);
      else if (this.phase < 0) this.phase += Math.ceil(-this.phase);

      const p0 = this.phase;
      const p1 = p0 >= 0.5 ? p0 - 0.5 : p0 + 0.5;
      const w0 = 0.5 - 0.5 * Math.cos(6.283185307179586 * p0);
      const w1 = 1 - w0;
      const s0 = this.readRing(minD + p0 * L);
      const s1 = this.readRing(minD + p1 * L);
      const wet = s0 * w0 + s1 * w1;

      const outSample = this.bypass ? hp : hp * (1 - this.mix) + wet * this.mix;
      outL[i] = outSample;
      if (outR) outR[i] = outSample;

      if (this.recording) {
        this.recBuf[this.recPos++] = outSample;
        if (this.recPos >= this.recBuf.length) {
          const chunk = this.recBuf.slice(0);
          this.port.postMessage({ type: 'rec-chunk', samples: chunk }, [chunk.buffer]);
          this.recPos = 0;
        }
      }
    }

    this.meterCount += n;
    if (this.meterCount >= this.meterInterval) {
      this.meterCount = 0;
      const detectedMidi = this.detectedHz > 0 ? 69 + 12 * Math.log2(this.detectedHz / 440) : 0;
      const shiftCents = this.voiced && this.detectedHz > 0
        ? Math.round(1200 * Math.log2(this.targetHz / this.detectedHz) * this.strength)
        : 0;
      this.port.postMessage({
        type: 'meter',
        level: Math.min(1, this.meterPeak * 2.4),
        detectedHz: this.voiced ? this.detectedHz : 0,
        detectedMidi: this.voiced ? detectedMidi : 0,
        targetMidi: this.targetMidi,
        targetHz: this.targetHz,
        voiced: this.voiced,
        shiftCents,
      });
      this.meterPeak = 0;
    }

    return true;
  }
}

registerProcessor('autotune-processor', AutotuneProcessor);
