// All sounds are synthesized with WebAudio (no audio files needed).
// Mirrors Unity AudioManager: PlayRoar, PlayHunterWarning, PlayPickup, PlayEscape (+ many more).

const SCALES = {
  menu: [0, 2, 4, 7, 9, 12, 14, 16],
  WinterForest: [0, 3, 5, 7, 10, 12, 15, 17],
  Volcano: [0, 1, 5, 7, 8, 12, 13, 17],
  SkyIslands: [0, 2, 4, 6, 7, 11, 12, 14],
  Ocean: [0, 2, 4, 7, 9, 12, 14, 16],
  Space: [0, 2, 4, 6, 8, 10, 12, 14],
};
const ROOT = { menu: 57, WinterForest: 62, Volcano: 52, SkyIslands: 60, Ocean: 60, Space: 58 };
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.musicVolume = 0.5;
    this.wind = null;
    this.musicTimer = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicVolume * 0.5;
    this.music.connect(this.master);
    // shared echo for music + some sfx
    this.delay = ctx.createDelay(1.5);
    this.delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const dl = ctx.createBiquadFilter();
    dl.type = 'lowpass';
    dl.frequency.value = 2400;
    this.delay.connect(dl).connect(fb).connect(this.delay);
    this.delay.connect(this.music);
    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.distCurve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      this.distCurve[i] = Math.tanh(x * 3.5);
    }
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.music) this.music.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.1);
  }

  get ok() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  // ---------------------------------------------------------------- primitives
  noise(dur, { type = 'lowpass', f0 = 1000, f1 = null, q = 1, gain = 0.5, attack = 0.005, out = null, delay = 0 } = {}) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out ?? this.sfx);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  tone(freq, dur, { type = 'sine', f1 = null, gain = 0.3, attack = 0.005, out = null, delay = 0, echo = false } = {}) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out ?? this.sfx);
    if (echo) g.connect(this.delay);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ---------------------------------------------------------------- sfx
  click() { this.tone(1200, 0.05, { type: 'triangle', gain: 0.12 }); }
  hover() { this.tone(900, 0.03, { type: 'sine', gain: 0.05 }); }

  flap(strength = 1) {
    this.noise(0.28, { type: 'lowpass', f0: 520 * strength, f1: 120, gain: 0.22 * strength, attack: 0.04 });
  }

  roar(size = 1) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    const base = 95 / size;
    const shaper = c.createWaveShaper();
    shaper.curve = this.distCurve;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.linearRampToValueAtTime(1800, t + 0.25);
    lp.frequency.exponentialRampToValueAtTime(250, t + 1.6);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    shaper.connect(lp).connect(g).connect(this.sfx);
    g.connect(this.delay);
    for (const det of [1, 1.013, 0.497]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base * det * 1.3, t);
      o.frequency.linearRampToValueAtTime(base * det * 1.6, t + 0.3);
      o.frequency.exponentialRampToValueAtTime(base * det * 0.8, t + 1.6);
      const lfo = c.createOscillator();
      lfo.frequency.value = 28;
      const lg = c.createGain();
      lg.gain.value = base * 0.08;
      lfo.connect(lg).connect(o.frequency);
      o.connect(shaper);
      o.start(t); lfo.start(t);
      o.stop(t + 1.8); lfo.stop(t + 1.8);
    }
    this.noise(1.4, { type: 'bandpass', f0: 900, f1: 300, q: 0.8, gain: 0.25, attack: 0.1 });
  }

  fireball(color = 'fire') {
    const hi = color === 'ice' ? 4000 : 2200;
    this.noise(0.45, { type: 'bandpass', f0: hi, f1: 300, q: 1.2, gain: 0.32, attack: 0.01 });
    this.tone(160, 0.25, { type: 'sine', f1: 60, gain: 0.25 });
  }

  explosion(big = 1) {
    this.noise(1.2 * big, { type: 'lowpass', f0: 1400, f1: 80, gain: 0.6, attack: 0.005 });
    this.tone(70, 0.6 * big, { type: 'sine', f1: 30, gain: 0.5 });
  }

  woodHit() {
    this.noise(0.12, { type: 'highpass', f0: 1800, gain: 0.3 });
    this.tone(220, 0.1, { type: 'square', f1: 90, gain: 0.08 });
  }

  hurt() {
    this.tone(120, 0.35, { type: 'sawtooth', f1: 50, gain: 0.25 });
    this.noise(0.25, { type: 'lowpass', f0: 900, f1: 200, gain: 0.35 });
  }

  pickup(golden = false) {
    const notes = golden ? [76, 79, 83, 88, 91] : [79, 83, 86];
    notes.forEach((n, i) => this.tone(mtof(n), 0.25, { type: 'triangle', gain: 0.16, delay: i * 0.055, echo: true }));
    if (golden) this.noise(0.6, { type: 'highpass', f0: 6000, gain: 0.08, attack: 0.05 });
  }

  coin() {
    this.tone(mtof(88), 0.12, { type: 'square', gain: 0.05 });
    this.tone(mtof(95), 0.2, { type: 'square', gain: 0.05, delay: 0.06 });
  }

  hunterWarning() {
    this.tone(880, 0.12, { type: 'square', gain: 0.07 });
    this.tone(660, 0.16, { type: 'square', gain: 0.07, delay: 0.14 });
  }

  harpoonCharge() {
    this.tone(180, 1.0, { type: 'sawtooth', f1: 900, gain: 0.06, attack: 0.3 });
  }

  boltShot() {
    this.tone(500, 0.12, { type: 'triangle', f1: 150, gain: 0.18 });
    this.noise(0.18, { type: 'bandpass', f0: 2500, f1: 800, gain: 0.12 });
  }

  harpoonShot() {
    this.tone(90, 0.3, { type: 'sawtooth', f1: 40, gain: 0.3 });
    this.noise(0.35, { type: 'lowpass', f0: 3000, f1: 300, gain: 0.4 });
  }

  whoosh() {
    this.noise(0.5, { type: 'bandpass', f0: 400, f1: 2400, q: 2, gain: 0.25, attack: 0.15 });
  }

  thunder() {
    this.noise(0.15, { type: 'highpass', f0: 3000, gain: 0.5 });
    this.noise(1.6, { type: 'lowpass', f0: 600, f1: 60, gain: 0.5, attack: 0.05, delay: 0.05 });
  }

  shimmer() {
    [84, 88, 91, 96].forEach((n, i) => this.tone(mtof(n), 0.6, { type: 'sine', gain: 0.07, delay: i * 0.07, echo: true }));
  }

  shield() {
    this.tone(220, 0.8, { type: 'sine', f1: 440, gain: 0.15, attack: 0.1, echo: true });
    this.noise(0.8, { type: 'bandpass', f0: 600, f1: 1800, q: 3, gain: 0.12, attack: 0.2 });
  }

  escape() {
    const chord = [60, 64, 67, 72, 76, 79, 84];
    chord.forEach((n, i) => this.tone(mtof(n), 1.2, { type: 'triangle', gain: 0.12, delay: i * 0.08, echo: true }));
    [60, 67, 72].forEach((n) => this.tone(mtof(n - 12), 2.2, { type: 'sawtooth', gain: 0.04, delay: 0.6, attack: 0.2 }));
  }

  caught() {
    [67, 63, 60, 55].forEach((n, i) => this.tone(mtof(n), 0.5, { type: 'triangle', gain: 0.14, delay: i * 0.22, echo: true }));
  }

  gateOpen() {
    [72, 79, 84, 91].forEach((n, i) => this.tone(mtof(n), 0.8, { type: 'sine', gain: 0.1, delay: i * 0.12, echo: true }));
  }

  // ---------------------------------------------------------------- loops
  startWind() {
    if (!this.ok || this.wind) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 0.6;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.sfx);
    src.start();
    this.wind = { src, f, g };
  }

  setWind(speed01) {
    if (!this.wind) return;
    const t = this.ctx.currentTime;
    this.wind.g.gain.setTargetAtTime(0.04 + speed01 * 0.16, t, 0.2);
    this.wind.f.frequency.setTargetAtTime(300 + speed01 * 1400, t, 0.2);
  }

  stopWind() {
    if (!this.wind) return;
    const w = this.wind;
    w.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    setTimeout(() => w.src.stop(), 400);
    this.wind = null;
  }

  /** Generative ambient music: pad drone + pentatonic plucks through an echo. */
  playMusic(theme = 'menu') {
    if (!this.ok) return;
    this.stopMusic();
    const c = this.ctx;
    const scale = SCALES[theme] ?? SCALES.menu;
    const root = ROOT[theme] ?? 57;
    const t = c.currentTime;
    // pad
    const pad = c.createGain();
    pad.gain.setValueAtTime(0, t);
    pad.gain.linearRampToValueAtTime(0.06, t + 3);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = c.createGain();
    lfoG.gain.value = 300;
    lfo.connect(lfoG).connect(lp.frequency);
    lp.connect(pad).connect(this.music);
    const oscs = [lfo];
    for (const [n, det] of [[root - 24, 0], [root - 12, 6], [root - 5, -5], [root - 12 + scale[2], 4]]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(n);
      o.detune.value = det;
      o.connect(lp);
      o.start();
      oscs.push(o);
    }
    lfo.start();
    this.musicNodes = { pad, oscs };
    // plucks
    let step = 0;
    const tick = () => {
      if (!this.ok) return;
      const n = root + scale[Math.floor(Math.random() * scale.length)] + (Math.random() > 0.8 ? 12 : 0);
      const g = 0.05 + Math.random() * 0.04;
      this.tone(mtof(n), 1.6, { type: 'triangle', gain: g, out: this.music, echo: true, attack: 0.01 });
      if (step % 4 === 0) this.tone(mtof(root - 12 + scale[step % 3]), 2.5, { type: 'sine', gain: 0.06, out: this.music });
      step++;
      this.musicTimer = setTimeout(tick, 500 + Math.random() * 1100);
    };
    this.musicTimer = setTimeout(tick, 1200);
  }

  stopMusic() {
    clearTimeout(this.musicTimer);
    if (this.musicNodes) {
      const { pad, oscs } = this.musicNodes;
      const t = this.ctx.currentTime;
      pad.gain.cancelScheduledValues(t);
      pad.gain.setTargetAtTime(0, t, 0.4);
      setTimeout(() => oscs.forEach((o) => o.stop()), 2000);
      this.musicNodes = null;
    }
  }
}
