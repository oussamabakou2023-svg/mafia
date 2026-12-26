import { clamp } from './util';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Chord { root: number; vox: number[]; tones: number[] }
const CH = {
  Cmaj7: { root: 36, vox: [64, 67, 71, 74], tones: [0, 4, 7, 11] },
  A7: { root: 33, vox: [61, 67, 71, 76], tones: [0, 4, 7, 10] },
  Dm7: { root: 38, vox: [65, 69, 72, 76], tones: [0, 3, 7, 10] },
  G7: { root: 31, vox: [65, 71, 74, 76], tones: [0, 4, 7, 10] },
  Em7: { root: 40, vox: [67, 71, 74, 79], tones: [0, 3, 7, 10] },
};
const PROG: Chord[] = [CH.Cmaj7, CH.A7, CH.Dm7, CH.G7, CH.Em7, CH.A7, CH.Dm7, CH.G7];
const SCALES: number[][] = [
  [0, 2, 4, 7, 9, 11], // Cmaj7
  [1, 4, 7, 9, 11, 2], // A7 (C#, E, G, A, B, D)
  [2, 5, 7, 9, 0, 4], // Dm7
  [7, 11, 2, 5, 9, 4], // G7
  [4, 7, 11, 2, 9, 6], // Em7
];
const SCALE_FOR = [0, 1, 2, 3, 4, 1, 2, 3];

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  musicBus!: GainNode;
  musicFilter!: BiquadFilterNode;
  reverbSend!: GainNode;
  noise!: AudioBuffer;
  vol = 0.8;
  musicVol = 0.6;
  // engine
  eng: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
  horn: { g: GainNode } | null = null;
  siren: { o: OscillatorNode; g: GainNode } | null = null;
  rainG: GainNode | null = null;
  cityG: GainNode | null = null;
  // music
  mode: 'off' | 'jazz' | 'tension' = 'off';
  nextTime = 0;
  step = 0;
  melody: number[] = [];
  lastMel = 76;
  inCar = false;
  lastStepTime = 0;

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 3000;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVol * 0.5;
    this.musicBus.connect(this.musicFilter);
    this.musicFilter.connect(this.master);
    // noise buffer
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // reverb
    const conv = ctx.createConvolver();
    const len = ctx.sampleRate * 1.8;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    conv.buffer = ir;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.22;
    this.reverbSend.connect(conv);
    const rg = ctx.createGain();
    rg.gain.value = 0.6;
    conv.connect(rg);
    rg.connect(this.master);
    this.sfx.connect(this.reverbSend);
    // engine voice
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'square';
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const g = ctx.createGain();
    g.gain.value = 0;
    o1.connect(f);
    o2.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    o1.start();
    o2.start();
    this.eng = { o1, o2, g, f };
    // ambience beds
    const mkNoise = (type: BiquadFilterType, freq: number, q = 0.7) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const bf = ctx.createBiquadFilter();
      bf.type = type;
      bf.frequency.value = freq;
      bf.Q.value = q;
      const gg = ctx.createGain();
      gg.gain.value = 0;
      s.connect(bf);
      bf.connect(gg);
      gg.connect(this.master);
      s.start();
      return gg;
    };
    this.rainG = mkNoise('highpass', 3500);
    this.cityG = mkNoise('lowpass', 260);
    // siren
    const so = ctx.createOscillator();
    so.type = 'triangle';
    const sg = ctx.createGain();
    sg.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.9;
    const lg = ctx.createGain();
    lg.gain.value = 260;
    lfo.connect(lg);
    lg.connect(so.frequency);
    so.frequency.value = 850;
    so.connect(sg);
    sg.connect(this.sfx);
    so.start();
    lfo.start();
    this.siren = { o: so, g: sg };
    // horn
    const hg = ctx.createGain();
    hg.gain.value = 0;
    for (const fr of [311, 392]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = fr;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      o.connect(lp);
      lp.connect(hg);
      o.start();
    }
    hg.connect(this.sfx);
    this.horn = { g: hg };
    this.nextTime = ctx.currentTime + 0.1;
  }

  setVolumes(master: number, music: number) {
    this.vol = master;
    this.musicVol = music;
    if (!this.ctx) return;
    this.master.gain.value = master;
    this.musicBus.gain.value = music * 0.5;
  }

  /* --------------------------------------------------------- helpers */
  private burst(dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, gain: number, delay = 0, out?: AudioNode) {
    if (!isFinite(gain + f0 + f1 + dur)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const bf = ctx.createBiquadFilter();
    bf.type = type;
    bf.Q.value = q;
    bf.frequency.setValueAtTime(f0, t);
    bf.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(bf);
    bf.connect(g);
    g.connect(out ?? this.sfx);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }
  private tone(freq0: number, freq1: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0, out?: AudioNode) {
    if (!isFinite(gain + freq0 + freq1 + dur)) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g);
    g.connect(out ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /* ------------------------------------------------------------- sfx */
  gun(type: string, v = 1) {
    if (!this.ctx) return;
    v = clamp(v, 0, 1);
    if (v < 0.02) return;
    if (type === 'revolver') {
      this.burst(0.28, 'bandpass', 3200, 500, 0.6, 0.9 * v);
      this.tone(170, 45, 0.18, 0.9 * v);
      this.burst(0.9, 'lowpass', 900, 200, 0.5, 0.25 * v, 0.02);
    } else if (type === 'shotgun') {
      this.burst(0.5, 'lowpass', 5000, 300, 0.5, 1.2 * v);
      this.tone(120, 30, 0.35, 1.1 * v);
      this.burst(1.2, 'lowpass', 1200, 150, 0.5, 0.35 * v, 0.03);
    } else if (type === 'smg') {
      this.burst(0.14, 'bandpass', 4200, 800, 0.8, 0.7 * v);
      this.tone(210, 70, 0.09, 0.6 * v);
    } else if (type === 'pistol') {
      this.burst(0.2, 'bandpass', 3800, 700, 0.7, 0.6 * v);
      this.tone(220, 60, 0.12, 0.55 * v);
    }
  }
  explosion(v = 1) {
    if (!this.ctx) return;
    v = clamp(v, 0, 1);
    this.burst(2.2, 'lowpass', 3500, 60, 0.6, 2.2 * v);
    this.tone(90, 22, 1.4, 2 * v);
    this.burst(3, 'lowpass', 600, 80, 0.5, 0.7 * v, 0.15);
  }
  punch(v = 1) { if (!this.ctx) return; this.burst(0.1, 'lowpass', 900, 200, 0.7, 0.8 * v); this.tone(110, 50, 0.08, 0.7 * v); }
  swing() { if (!this.ctx) return; this.burst(0.18, 'bandpass', 900, 2200, 1, 0.18); }
  thud(v = 1) { if (!this.ctx) return; this.tone(140, 40, 0.15, 0.8 * v); this.burst(0.12, 'lowpass', 700, 150, 0.7, 0.5 * v); }
  crash(i = 1) {
    if (!this.ctx) return;
    i = clamp(i, 0.1, 1);
    this.burst(0.5, 'lowpass', 2500, 200, 0.7, 1.1 * i);
    this.tone(100, 38, 0.3, 0.9 * i);
    if (i > 0.5) this.burst(0.7, 'highpass', 3000, 6000, 1, 0.3 * i, 0.04);
  }
  ricochet(v = 1) { if (!this.ctx) return; this.burst(0.12, 'bandpass', 3000, 6000, 4, 0.25 * v); }
  glass() { if (!this.ctx) return; this.burst(0.4, 'highpass', 5000, 8000, 2, 0.4); }
  footstep(v = 0.2) { if (!this.ctx) return; this.burst(0.06, 'lowpass', 600, 200, 0.7, v); }
  reload() { if (!this.ctx) return; this.tone(1800, 900, 0.04, 0.25); this.tone(900, 500, 0.05, 0.25, 'square', 0.35); this.burst(0.06, 'bandpass', 2000, 1000, 2, 0.2, 0.6); }
  empty() { if (!this.ctx) return; this.tone(1200, 800, 0.03, 0.2, 'square'); }
  cash() { if (!this.ctx) return; this.tone(1568, 1568, 0.12, 0.2, 'triangle'); this.tone(2093, 2093, 0.25, 0.2, 'triangle', 0.08); }
  pickup() { if (!this.ctx) return; this.tone(660, 990, 0.12, 0.25, 'triangle'); }
  click() { if (!this.ctx) return; this.tone(900, 600, 0.04, 0.12, 'square'); }
  door() { if (!this.ctx) return; this.thud(0.6); this.burst(0.1, 'bandpass', 1500, 800, 2, 0.15, 0.06); }
  stinger(good = true) {
    if (!this.ctx) return;
    const notes = good ? [60, 64, 67, 72] : [60, 58, 55, 48];
    notes.forEach((n, i) => this.tone(mtof(n), mtof(n), 0.7, 0.18, good ? 'triangle' : 'sawtooth', i * 0.12, this.musicBus));
  }
  setHorn(on: boolean) { if (this.horn && this.ctx) this.horn.g.gain.setTargetAtTime(on ? 0.12 : 0, this.ctx.currentTime, 0.015); }
  setSiren(v: number) { if (this.siren && this.ctx) this.siren.g.gain.setTargetAtTime(clamp(v, 0, 1) * 0.05, this.ctx.currentTime, 0.1); }
  setEngine(on: boolean, speed: number, throttle: number, maxSpeed: number) {
    if (!this.eng || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (!on) { this.eng.g.gain.setTargetAtTime(0, t, 0.1); return; }
    const s = Math.abs(speed);
    const gearSpan = maxSpeed / 4.2;
    const gear = Math.min(4, Math.floor(s / gearSpan));
    const r = clamp((s - gear * gearSpan * 0.92) / gearSpan, 0, 1);
    const f = 38 + r * 70 + gear * 6 + throttle * 12;
    this.eng.o1.frequency.setTargetAtTime(f, t, 0.05);
    this.eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.eng.f.frequency.setTargetAtTime(260 + throttle * 700 + r * 400, t, 0.08);
    this.eng.g.gain.setTargetAtTime(0.07 + throttle * 0.07, t, 0.08);
  }
  setAmbience(rain: number, city: number) {
    if (!this.ctx || !isFinite(rain + city)) return;
    const t = this.ctx.currentTime;
    this.rainG?.gain.setTargetAtTime(rain * 0.09, t, 0.5);
    this.cityG?.gain.setTargetAtTime(city * 0.16, t, 0.5);
  }
  setMuffled(m: boolean) {
    if (!this.ctx) return;
    this.musicFilter.frequency.setTargetAtTime(m ? 900 : 5000, this.ctx.currentTime, 0.2);
  }

  /* ------------------------------------------------------------ music */
  setMode(m: 'off' | 'jazz' | 'tension') {
    if (m === this.mode) return;
    this.mode = m;
    if (this.ctx) {
      this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.05);
      this.step = 0;
    }
  }
  private note(m: number, t: number, dur: number, gain: number, type: OscillatorType, lp = 2000, attack = 0.005) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = mtof(m);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private nz(t: number, dur: number, f: number, gain: number, type: BiquadFilterType = 'highpass') {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const bf = ctx.createBiquadFilter();
    bf.type = type;
    bf.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(bf);
    bf.connect(g);
    g.connect(this.musicBus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  update() {
    if (!this.ctx || this.mode === 'off') return;
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const bpm = this.mode === 'jazz' ? 138 : 108;
    const eighth = 60 / bpm / 2;
    let guard = 0;
    while (this.nextTime < ctx.currentTime + 0.2 && guard++ < 16) {
      const swing = this.mode === 'jazz' && this.step % 2 === 1 ? eighth * 0.34 : 0;
      const t = this.nextTime + swing;
      if (this.mode === 'jazz') this.jazzStep(this.step, t, eighth);
      else this.tensionStep(this.step, t, eighth);
      this.nextTime += eighth;
      this.step++;
    }
    if (this.nextTime < ctx.currentTime - 1) this.nextTime = ctx.currentTime + 0.05;
  }

  private jazzStep(step: number, t: number, e: number) {
    const bar = Math.floor(step / 8) % 8;
    const s = step % 8;
    const ch = PROG[bar];
    const next = PROG[(bar + 1) % 8];
    // bass: quarter notes
    if (s % 2 === 0) {
      const beat = s / 2;
      let n = ch.root;
      if (beat === 1) n = ch.root + ch.tones[Math.random() < 0.5 ? 1 : 2];
      if (beat === 2) n = ch.root + ch.tones[Math.random() < 0.5 ? 2 : 3];
      if (beat === 3) n = next.root + (Math.random() < 0.5 ? 1 : -1);
      while (n < 28) n += 12;
      this.note(n, t, e * 1.9, 0.5, 'triangle', 520, 0.006);
      this.note(n + 12, t, e * 1.2, 0.07, 'sine', 900, 0.004);
    }
    // piano comping (charleston + occasional)
    if (s === 0 || s === 3 || (s === 5 && Math.random() < 0.3)) {
      for (const v of ch.vox) this.note(v, t, e * (s === 0 ? 1.4 : 1.0), 0.07, 'triangle', 2600, 0.004);
    }
    // drums
    if (s === 2 || s === 6) this.nz(t, 0.05, 7500, 0.16);
    if ([0, 2, 3, 4, 6, 7].includes(s)) this.nz(t, 0.09, 9500, s % 2 ? 0.05 : 0.08, 'highpass');
    if (s % 2 === 0) this.note(46, t, 0.12, 0.2, 'sine', 200, 0.002);
    if (s === 7 && Math.random() < 0.35) this.nz(t, 0.08, 1800, 0.07, 'bandpass');
    // melody (trumpet-like)
    if (s === 0 && bar % 2 === 0) {
      const sc = SCALES[SCALE_FOR[bar]];
      this.melody = [];
      let cur = this.lastMel;
      for (let i = 0; i < 16; i++) {
        if (Math.random() < 0.42) { this.melody.push(-1); continue; }
        const pc = sc[Math.floor(Math.random() * sc.length)];
        let n = 60 + pc;
        while (n < cur - 5) n += 12;
        while (n > cur + 6) n -= 12;
        n = clamp(n, 66, 88);
        this.melody.push(n);
        cur = n;
      }
      this.lastMel = cur;
    }
    const mi = (bar % 2) * 8 + s;
    const m = this.melody[mi];
    if (m && m > 0) {
      const len = this.melody[mi + 1] === -1 ? e * 1.9 : e * 0.95;
      this.trumpet(m, t, len);
    }
  }
  private trumpet(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = mtof(m);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.2;
    const vg = ctx.createGain();
    vg.gain.value = 5;
    vib.connect(vg);
    vg.connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(2200, t + 0.06);
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.085, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.musicBus);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
  }
  private tensionStep(step: number, t: number, e: number) {
    const s = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const roots = [38, 38, 34, 36];
    const r = roots[bar];
    if (s % 2 === 0) this.note(r + (s % 8 === 6 ? 3 : 0), t, e * 1.8, 0.33, 'sawtooth', 380, 0.004);
    if (s === 0 || s === 8 || s === 10) { this.note(36, t, 0.25, 0.7, 'sine', 140, 0.002); }
    if (s === 4 || s === 12) { this.nz(t, 0.18, 1800, 0.22, 'bandpass'); this.note(50, t, 0.1, 0.12, 'triangle', 800); }
    this.nz(t, 0.04, 8500, s % 2 ? 0.05 : 0.09);
    if (s === 0 && bar % 2 === 0) {
      for (const n of [r + 24, r + 27, r + 31]) this.note(n, t, e * 14, 0.045, 'sawtooth', 900, 0.8);
    }
    if (s === 14 && Math.random() < 0.5) this.note(r + 36, t, 0.3, 0.06, 'triangle', 3000);
  }
}

export const audio = new AudioEngine();
