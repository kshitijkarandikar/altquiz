// All host sounds are made with the Web Audio API, so there are no audio files.
// Browsers only allow sound after a click or key press, so call Sound.unlock()
// from an input handler before the first sound.
const Sound = (() => {
  let ctx = null;
  let master = null;
  let musicBus = null;
  let muted = false;
  let song = null;
  let songTimer = null;
  let step = 0;
  let nextTime = 0;

  try {
    muted = localStorage.getItem('quiz.muted') === '1';
  } catch (e) {
    /* storage blocked */
  }

  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.7;
      master.connect(ctx.destination);
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.5;
      musicBus.connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }

  const ready = () => ctx && ctx.state === 'running';

  function tone(freq, start, dur, opts = {}) {
    const { type = 'sine', gain = 0.3, dest = master, attack = 0.01, slideTo = null, filter = null } = opts;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    let node = o;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(dest);
    o.start(start);
    o.stop(start + dur + 0.05);
  }

  let noiseBuf = null;
  function noise(start, dur, opts = {}) {
    const { gain = 0.2, dest = master, type = 'highpass', freq = 6000, sweepTo = null } = opts;
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, start);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(start);
    src.stop(start + dur + 0.05);
  }

  function kick(t, dest = musicBus, gain = 0.5) {
    tone(140, t, 0.18, { gain, dest, slideTo: 40, attack: 0.002 });
  }

  // Songs are step sequencers: play(step, time, secondsPerStep), 16 steps a bar.
  const SONGS = {
    lobby: {
      bpm: 104,
      play(s, t, sp) {
        const chords = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
        const ch = chords[Math.floor(s / 16) % 4];
        const i = s % 16;
        if (i % 4 === 0) tone(midi(ch[0] - 24), t, sp * 3.6, { type: 'triangle', gain: 0.32, dest: musicBus });
        if (i % 2 === 0) {
          const arp = [0, 1, 2, 1, 0, 2, 1, 2];
          tone(midi(ch[arp[(i / 2) % 8]] + 12), t, sp * 1.8, { type: 'square', gain: 0.05, dest: musicBus, filter: 2400 });
        }
        if (i % 8 === 0) kick(t, musicBus, 0.35);
        if (i % 8 === 4) noise(t, 0.12, { gain: 0.12, dest: musicBus, type: 'bandpass', freq: 1800 });
        if (i % 2 === 1) noise(t, 0.04, { gain: 0.05, dest: musicBus });
      },
    },
    question: {
      bpm: 132,
      play(s, t, sp) {
        const roots = [45, 45, 41, 43];
        const r = roots[Math.floor(s / 16) % 4];
        const i = s % 16;
        if (i % 2 === 0) tone(midi(r - 12), t, sp * 1.6, { type: 'sawtooth', gain: 0.12, dest: musicBus, filter: 500 });
        const lead = [12, 0, 7, 0, 15, 0, 7, 0, 12, 0, 7, 0, 14, 0, 10, 0];
        if (lead[i]) tone(midi(r + 12 + lead[i]), t, sp * 0.9, { type: 'triangle', gain: 0.09, dest: musicBus });
        if (i % 4 === 0) kick(t, musicBus, 0.45);
        if (i % 2 === 1) noise(t, 0.035, { gain: 0.06, dest: musicBus });
      },
    },
  };

  function schedule() {
    const sp = 60 / song.bpm / 4;
    while (nextTime < ctx.currentTime + 0.2) {
      song.play(step, nextTime, sp);
      nextTime += sp;
      step++;
    }
  }

  function music(name) {
    if (!unlock()) return;
    if (song === SONGS[name] && songTimer) return;
    stopMusic();
    song = SONGS[name];
    if (!song) return;
    step = 0;
    nextTime = ctx.currentTime + 0.05;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0.5, ctx.currentTime);
    songTimer = setInterval(schedule, 50);
    schedule();
  }

  function stopMusic() {
    if (songTimer) clearInterval(songTimer);
    songTimer = null;
    song = null;
  }

  const fx = {
    pop() {
      const t = ctx.currentTime;
      tone(520, t, 0.12, { gain: 0.25, slideTo: 1100 });
    },
    tick(urgent) {
      const t = ctx.currentTime;
      tone(urgent ? 1500 : 1000, t, 0.06, { type: 'square', gain: 0.08, attack: 0.002 });
    },
    whoosh() {
      noise(ctx.currentTime, 0.45, { gain: 0.25, type: 'bandpass', freq: 400, sweepTo: 5000 });
    },
    go() {
      const t = ctx.currentTime;
      [67, 72].forEach((n, i) => tone(midi(n), t + i * 0.1, 0.3, { type: 'square', gain: 0.1, filter: 3000 }));
    },
    reveal() {
      const t = ctx.currentTime;
      noise(t, 0.6, { gain: 0.18, freq: 7000 });
      [60, 64, 67, 72].forEach((n, i) => tone(midi(n), t + i * 0.08, 0.6, { type: 'triangle', gain: 0.22 }));
    },
    timeUp() {
      const t = ctx.currentTime;
      tone(220, t, 0.6, { type: 'sawtooth', gain: 0.16, filter: 900, slideTo: 150 });
    },
    drumroll(seconds) {
      const t = ctx.currentTime;
      for (let x = 0; x < seconds; x += 0.045) {
        noise(t + x, 0.06, { gain: 0.05 + (x / seconds) * 0.16, type: 'bandpass', freq: 1500 });
      }
    },
    medal(n) {
      const t = ctx.currentTime;
      kick(t, master, 0.5);
      noise(t, 1.2, { gain: 0.15, freq: 6000 });
      tone(midi(n), t, 0.8, { type: 'triangle', gain: 0.25 });
    },
    fanfare() {
      const t = ctx.currentTime;
      kick(t, master, 0.6);
      noise(t, 2.5, { gain: 0.2, freq: 5000 });
      const notes = [[67, 0], [67, 0.15], [67, 0.3], [72, 0.45], [76, 0.9], [79, 1.2]];
      notes.forEach(([n, d], i) => {
        const len = i === notes.length - 1 ? 1.8 : 0.3;
        tone(midi(n), t + d, len, { type: 'sawtooth', gain: 0.12, filter: 2600 });
        tone(midi(n - 12), t + d, len, { type: 'triangle', gain: 0.15 });
      });
    },
  };

  function play(name, ...args) {
    if (!ready() || muted) return;
    fx[name](...args);
  }

  function setMuted(m) {
    muted = m;
    try {
      localStorage.setItem('quiz.muted', m ? '1' : '0');
    } catch (e) {
      /* storage blocked */
    }
    if (master) master.gain.setValueAtTime(m ? 0 : 0.7, ctx.currentTime);
  }

  return {
    unlock,
    ready,
    music,
    stopMusic,
    play,
    isMuted: () => muted,
    setMuted,
  };
})();
