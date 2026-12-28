/* Mr. House — "On the Cuff". Sixteenth-note sequencer for the ambient AudioContext. */
(() => {
  // BPM, delay of the offbeat eighth in sixteenths, soloist and arrangement.
  const tables = {
    blackjack: [102, .60, 'trumpet', 0], poker: [82, .64, 'tenor', 1],
    roulette: [112, .52, 'trumpet', 2], derby: [138, .42, 'trumpet', 2],
    mines: [90, .58, 'tenor', 0], scratch: [104, .62, 'trumpet', 1],
    crane: [88, .58, 'tenor', 2], stacker: [118, .48, 'trumpet', 0],
    pachinko: [130, .44, 'tenor', 1], pusher: [108, .56, 'tenor', 2],
  };
  // Bass root followed by a four-note section voicing. The last two bars
  // turn B half-diminished into E7 flat nine, leading back to A minor.
  const am = [45,60,64,67,71], dm = [38,60,65,69,76], e7 = [40,59,62,68,77];
  const f = [41,60,64,69,74], c = [36,59,64,67,74], g = [43,59,62,65,76];
  const bm = [35,57,62,65,71], a7 = [45,61,64,67,70], c6 = [36,57,62,64,67];
  const changes = [am,dm,f,e7,am,f,bm,e7,f,g,c,a7,dm,f,bm,e7];
  const suspense = [am,am,bm,e7], parade = [c6,am,dm,g];
  const finishes = { loss: [am,e7], win: [c6,am], defeat: [am,g,f,c6] };
  // The dealer's clipped pickup, a raised eyebrow and a falling answer.
  // Triples are onset, MIDI pitch and gate in sixteenths.
  const hook = [
    [0,76,2, 2,79,1, 4,81,3, 8,84,2, 10,83,1, 12,81,2],
    [2,72,1, 4,74,3, 8,77,2, 10,76,1, 12,72,2],
    [0,69,2, 2,72,1, 4,75,1, 6,76,4, 12,72,2],
    [0,74,3, 6,71,1, 8,68,3, 14,71,1],
    [0,76,3, 3,79,1, 4,81,3, 8,84,2, 11,83,1, 12,81,3],
    [2,79,2, 5,76,4, 12,72,2],
    [0,69,2, 3,72,1, 4,74,4, 10,77,3],
    [0,76,3, 6,74,2, 8,71,3, 12,68,3],
  ];
  const answers = [
    [2,69,3, 7,72,1, 8,76,5], [0,74,2, 3,71,3, 10,67,3],
    [0,64,4, 6,67,2, 10,71,2, 12,72,3], [4,71,2, 7,69,5],
    [0,65,3, 4,69,3, 8,72,4], [6,76,2, 10,72,3],
    [0,71,2, 3,74,2, 6,77,3, 12,76,2], [2,74,3, 6,71,2, 10,68,3, 14,71,1],
  ];
  // Second half of the refrain for the smoky tables and the spinning machines.
  const variations = [
    hook.slice(4),
    [[2,72,2, 5,76,5, 12,79,2], [0,81,4, 7,76,2, 11,72,4],
      [2,69,2, 6,65,2, 9,69,3, 14,72,2], [0,71,5, 8,68,2, 11,64,4]],
    [[0,81,2, 2,76,2, 4,72,2, 7,76,2, 10,79,2, 12,81,3], [0,84,2, 3,81,2, 6,76,3, 12,72,2],
      [0,74,2, 2,77,2, 4,81,2, 7,84,2, 10,81,2, 12,77,3], [0,76,3, 4,74,2, 7,71,2, 10,68,2, 14,71,2]],
  ];
  const endings = {
    win: [[0,76,2, 2,79,2, 4,84,3, 8,83,1, 9,84,2, 12,88,4], [0,84,3, 4,81,2, 7,79,2, 10,76,5]],
    loss: [[0,76,3, 4,72,2, 7,71,2, 10,70,2, 12,69,4], [0,68,3, 5,64,6]],
    defeat: [[0,69,2, 2,72,2, 4,76,2, 6,81,2, 8,84,6], [0,83,2, 2,84,2, 4,86,3, 8,88,6],
      [0,89,3, 4,88,2, 6,84,2, 8,81,4], [0,79,2, 3,84,3, 8,88,7]],
  };
  function instruments(ctx, bus) {
    const waves = {};
    for (const [name, partials] of Object.entries({
      trumpet: [1,.87,.76,.65,.57,.45,.36,.25,.16,.10,.06,.03],
      tenor: [1,.48,.65,.27,.38,.14,.18,.06,.04],
      bone: [1,.78,.45,.34,.22,.15,.08,.06],
      glass: [1,.32,.04,.02,.16], piano: [1,.53,.24,.12,.17,.06,.02],
      bass: [1,.67,.34,.15,.12,.07,.04,.03],
    })) waves[name] = ctx.createPeriodicWave(new Float32Array(partials.length + 1), Float32Array.from([0, ...partials]));
    const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .55), ctx.sampleRate);
    const data = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const x = Math.random() - .5;
      data[i] = x - last; last = x;
    }
    // A short early reflection gives the horn desks a common room.
    const room = ctx.createDelay(.1), wet = ctx.createGain();
    room.delayTime.value = .057; wet.gain.value = .14;
    room.connect(wet); wet.connect(bus);
    const pans = [-.5, 0, .5].map(p => {
      const pan = ctx.createStereoPanner(); pan.pan.value = p;
      pan.connect(bus); pan.connect(room); return pan;
    });
    function voice(t, name, key, length, level, side = 1, bend = 0) {
      const hiss = ['hat','snare','ride'].includes(name);
      const horn = ['trumpet','tenor','bone'].includes(name);
      const src = hiss ? ctx.createBufferSource() : ctx.createOscillator();
      const env = ctx.createGain(), gain = env.gain;
      let output = src;
      if (hiss) {
        src.buffer = noise;
        const tone = ctx.createBiquadFilter();
        tone.type = 'bandpass';
        tone.frequency.value = name === 'snare' ? 2400 : name === 'ride' ? 7200 : 9500;
        tone.Q.value = name === 'ride' ? 1.6 : .58;
        src.connect(tone); output = tone;
      } else if (name === 'kick') {
        src.frequency.setValueAtTime(125, t);
        src.frequency.exponentialRampToValueAtTime(49, t + .068);
      } else {
        src.setPeriodicWave(waves[name]);
        const hz = 440 * 2 ** ((key - 69) / 12);
        src.frequency.value = hz;
        if (horn) {
          // Lip attack, a brief bright brassy edge, then vibrato or a section fall.
          const tone = ctx.createBiquadFilter();
          tone.type = 'lowpass'; tone.Q.value = .7;
          const edge = name === 'trumpet' ? 3800 : name === 'tenor' ? 2450 : 1700;
          tone.frequency.setValueAtTime(edge * .31, t);
          tone.frequency.exponentialRampToValueAtTime(edge, t + .029);
          tone.frequency.exponentialRampToValueAtTime(edge * .52, t + length);
          src.connect(tone); output = tone;
          const cents = (side - 1) * 5;
          src.detune.setValueAtTime(cents - (bend > 0 ? bend : 18), t);
          src.detune.linearRampToValueAtTime(cents, t + Math.min(.075, length * .35));
          for (let z = .16; z < length * .72; z += .04)
            src.detune.linearRampToValueAtTime(cents + 10 * Math.sin((z-.16)*35), t + z);
          if (bend < 0) {
            src.detune.setValueAtTime(cents, t + length * .73);
            src.detune.linearRampToValueAtTime(bend, t + length);
          }
        }
      }
      const release = horn ? .045 : .024;
      gain.setValueAtTime(0, t);
      gain.linearRampToValueAtTime(level, t + (horn ? .021 : hiss ? .002 : .006));
      if (horn) gain.linearRampToValueAtTime(level * .69, t + length);
      else gain.exponentialRampToValueAtTime(level * (name === 'bass' ? .20 : name === 'piano' ? .06 : .006), t + length);
      gain.linearRampToValueAtTime(0, t + length + release);
      output.connect(env); env.connect(pans[side]);
      src.start(t); src.stop(t + length + release + .005);
    }
    return voice;
  }

  window.createHouseMusic = (ctx, destination, wiring) => {
    let band = null, lastId = 0;
    function start(cue) {
      const [bpm, swing, lead, style] = tables[cue.game];
      const bus = ctx.createGain(), now = ctx.currentTime;
      bus.gain.value = 0; bus.gain.setTargetAtTime(.76, now, .09);
      bus.connect(destination);
      const play = instruments(ctx, bus), step = 15 / bpm;
      let next = now + .035, tick = 0, ending = '', pending = '', entry = 0;
      let chart = changes, tension = 0, brass = 0, drums = 1;
      const backing = () => cue.fever || cue.down ? parade : cue.level ? suspense : changes;
      const fade = (value, goal, rate) => value + Math.max(-rate, Math.min(rate, goal - value));
      // Stretch the first eighth and compress the second while keeping each beat fixed.
      const offset = n => [0, swing / 2, swing, swing / 2][n % 4];
      function schedule(t) {
        const j = tick % 16, beat = j / 4;
        // Keep one continuous swing grid. Change harmony on bar lines only.
        if (!j) {
          if (pending) {
            ending = pending; pending = ''; entry = tick;
          } else if (ending && tick - entry >= finishes[ending].length * 16) ending = '';
          chart = ending ? finishes[ending] : backing();
        }
        const bar = Math.floor(tick / 16) % 16, part = Math.floor((tick - entry) / 16);
        const bright = chart === parade, pressure = chart === suspense;
        const loss = ending === 'loss', shout = ending ? !loss : bright || (bar >= 12 && !pressure);
        const index = ending ? part : bar % chart.length;
        const chord = chart[index], [root, a, b, d, e] = chord;
        const following = backing();
        const destination = pending ? finishes[pending][0] : ending && chart[index + 1]
          ? chart[index + 1] : following[(bar + 1) % following.length];
        const target = destination[0];
        const leaving = ending && part === chart.length - 1 && j >= 8;
        tension = fade(tension, ending || pending || bright ? 0 : cue.level || 0, .25);
        brass = fade(brass, shout && !leaving && !pending ? 1 : 0, .125);
        drums = fade(drums, loss && !leaving ? .22 : 1, .10);
        const hit = (name, key, gate, level, side = 1, bend = 0) =>
          play(t + (side === 0 ? .009 : side === 2 ? .004 : 0), name, key, gate * step, level, side, bend);

        // Four to the bar with a chromatic approach into the next downbeat.
        if (Number.isInteger(beat)) {
          const third = chord === am || chord === dm || chord === bm ? 3 : 4;
          const fifth = chord === bm ? 6 : 7;
          const approach = target + (target > root ? -1 : 1);
          const walk = bar % 2 ? [root, root + fifth, root + third, approach]
            : [root, root + third, root + fifth, approach];
          hit('bass', walk[beat], 3.55, beat % 2 ? .148 * drums : .17);
          play(t, 'kick', 0, .14, drums * (beat % 2 ? .039 : .087));
          play(t, 'ride', 0, .38, drums * (beat % 2 ? .094 : .072), 2);
          if (beat % 2) play(t, 'hat', 0, .082, .098 * drums, 0);
        }
        if (j === 6 || j === 14) play(t, 'ride', 0, .17, .058 * drums, 2);
        if (j === 12 || j === (bar % 2 ? 6 : 4))
          play(t + .012, 'snare', 0, .147, drums * (.12 + .07 * brass), 0);
        if (!loss && (tension === 2 || (bar % 4 === 3 && !ending)) && j >= 13)
          play(t, 'snare', 0, .085, .046 * (j - 12), 0);
        const comp = style === 1 ? [0,10] : bar % 2 ? [2,8,14] : [0,6,12];
        if (loss ? j === 0 : comp.includes(j))
          [a,b,d,e].forEach((key,k) => hit('piano', key, loss ? 7 : j === 0 ? 4 : 2, .045, k % 2 ? 1 : 0));

        // Brass answers the reeds on the back half of the bar. Leave space in the bridge.
        const stab = bar % 2 ? [0,10,12] : [6,14];
        if (!pending && !ending && !pressure && !bright && (bar < 8 || bar >= 12) && stab.includes(j)) {
          const gate = j === 12 ? 2.7 : 1.05;
          hit('bone', a - 12, gate, .072, 2);
          hit('tenor', b, gate, .056, 0);
          hit('trumpet', d, gate, .054, 2, j === 12 ? -180 : 0);
        }
        if (tension || (!ending && (cue.fear || bright))) {
          const amount = !ending && (cue.fear || bright) ? 1 : Math.min(1, tension);
          const pulse = j % 2 && cue.fear !== 3 ? Math.max(0, tension - 1) : amount;
          if (pulse) {
            const notes = [a,b,d,e,d,b,a,b];
            const n = (Math.floor(j / 2) + style + (j % 2) * 3) % 8;
            hit('glass', notes[n] + (cue.fear >= 2 ? 12 : 0), .76, .036 * pulse, j % 4 ? 0 : 2);
          }
          if (pressure && (j === 0 || j === 6 || j === 10))
            hit('bone', j === 6 ? b - 12 : a - 12, 1.55, .083 * amount, 2);
        }
        // A short answer in the current chord leads into the result.
        if (pending && j % 4 === 2) {
          const low = pending === 'loss';
          const pickup = low ? [d,b,a,65] : [a,b,d,pending === 'win' ? 74 : 67];
          hit(low ? 'bone' : 'tenor', pickup[Math.floor(beat)], 1.05, .074, 0);
        }
        const line = ending ? endings[ending][part] : bright ? endings.win[bar % 2]
          : pressure ? [[0,b+12,2, 6,d+12,1, 12,e,2], [2,d,1, 8,b,2, 14,a,1]][bar % 2]
          : bar < 4 ? hook[bar] : bar < 8 ? variations[style][bar - 4] : answers[bar - 8];
        const reply = lead === 'trumpet' ? 'tenor' : 'trumpet';
        const solo = loss ? 'bone' : shout ? 'trumpet' : bar % 4 >= 2 ? reply : lead;
        for (let k = 0; k < line.length; k += 3) if (line[k] === j && !(pending && j >= 12)) {
          const note = line[k+1], span = line[k+2];
          const gate = (span + offset(j + span) - offset(j)) * (span <= 2 ? .72 : .91);
          const fall = k + 3 === line.length && (loss || bar % 4 === 3 || shout);
          hit(solo, note - (loss ? 12 : 0), gate, solo === 'trumpet' ? .123 : .115, 1,
            fall ? (loss ? -540 : -165) : j === 0 ? 85 : 0);
          if (brass) {
            // Harmonize below the melody without crossing the lead.
            const lower = chord.slice(1).map(n => n + 12 * Math.floor((note - 3 - n) / 12)).sort((x,y) => y-x);
            hit('tenor', lower[0], gate, .068 * brass, 0);
            hit('bone', lower[2] - (lower[2] > 64 ? 12 : 0), gate, .071 * brass, 2);
            hit('trumpet', note - 12, gate, .039 * brass, 2);
          }
        }
        tick++;
      }
      function pump() {
        const now = ctx.currentTime;
        if (next < now) next = now + .015;
        while (next < now + .16) {
          schedule(next + offset(tick) * step);
          next += step;
        }
      }
      const timer = setInterval(pump, 35);
      return {
        game: cue.game,
        // The effects window uses a separate AudioContext. Share relative
        // timing only, including the playback context's extra output delay.
        beat() {
          const period = step * 4;
          const origin = next - tick * step + (ctx.outputLatency || 0);
          const wait = origin - ctx.currentTime;
          return { period, wait: wait - Math.floor(wait / period) * period };
        },
        update(value) {
          cue = value;
          if (cue.id && cue.id !== lastId) {
            lastId = cue.id;
            pending = cue.result;
          }
          pump();
        },
        stop() {
          clearInterval(timer);
          bus.gain.setTargetAtTime(0, ctx.currentTime, .065);
          setTimeout(() => bus.disconnect(), 550);
        },
      };
    }
    const update = cue => {
      if (band && band.game !== cue?.game) { band.stop(); band = null; }
      if (cue && !band) band = start(cue);
      band?.update(cue);
      wiring(!!band);
    };
    update.beat = () => band?.beat();
    return update;
  };
})();
