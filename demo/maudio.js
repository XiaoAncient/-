// 近戰手感 Demo 的聲音：全部用程式合成（跟遊戲 src/audio.js 一樣的做法：一段雜訊 + 濾波器、振盪器）
//   新的：破風聲照重量（輕的短而尖、重的長而低）；打中分刀刃、木頭、鈍器、鐵器、戳、電、火；打死多一聲、打爛一聲；推、蓄滿、沒力的喘氣
//   現在的：照遊戲（揮砍一聲「咻」、打中一聲「咚」，每一把都一樣）

const rnd = (a, b) => a + Math.random() * (b - a);

export class Sfx {
  constructor() {
    this.ctx = null;
    this.vol = 0.8;
    this.breathT = 0;
  }

  unlock() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      const ctx = new C();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.vol;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      const make = (brown) => {
        const n = Math.floor(ctx.sampleRate * 1.2);
        const b = ctx.createBuffer(1, n, ctx.sampleRate);
        const d = b.getChannelData(0);
        let last = 0;
        for (let i = 0; i < n; i++) {
          const x = Math.random() * 2 - 1;
          if (brown) {
            last = (last + 0.02 * x) / 1.02;
            d[i] = last * 3.5;
          } else d[i] = x;
        }
        return b;
      };
      this.white = make(false);
      this.brown = make(true);
    } else if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(v) {
    this.vol = v;
    if (this.master) this.master.gain.value = v;
  }

  env(g, t, vol, attack, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  // 一段雜訊：{ dur, vol, attack, at, filter, freq, freq1（滑到）, q, cutoff, buf, rate }
  noise(o) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = o.buf ?? this.white;
    src.playbackRate.value = o.rate ?? rnd(0.8, 1.2);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filter ?? 'lowpass';
    f.frequency.setValueAtTime(o.freq ?? 2000, t);
    if (o.freq1) f.frequency.exponentialRampToValueAtTime(o.freq1, t + o.dur);
    if (o.q) f.Q.value = o.q;
    let last = f;
    if (o.cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.cutoff;
      f.connect(lp);
      last = lp;
    }
    const g = ctx.createGain();
    this.env(g, t, o.vol ?? 0.5, o.attack ?? 0.002, o.dur);
    src.connect(f);
    last.connect(g).connect(this.master);
    src.start(t, Math.random() * 0.8);
    src.stop(t + o.dur + 0.05);
  }

  tone(type, f0, f1, dur, vol, cutoff = 4000, at = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.003, dur);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  handle(ev, w) {
    if (!this.ctx) return;
    switch (ev.type) {
      case 'whoosh':
        this.whoosh(ev.cls, ev.heavy, ev.kind);
        if (ev.heavy && (ev.cls === 'heavy' || ev.cls === 'massive')) this.grunt(ev.cls === 'massive' ? 1.25 : 1); // 重的重擊：用力哼一聲
        else if (ev.cls === 'massive') this.grunt(0.6);
        break;
      case 'whiff':
        // 重的揮空：被武器帶過去（腳在地上拖一下）
        this.noise({ dur: 0.16, attack: 0.02, vol: 0.22, filter: 'lowpass', freq: 380 });
        this.tone('sine', 95, 60, 0.1, 0.2, 400, 0.05);
        break;
      case 'hit':
        this.hit(ev);
        break;
      case 'miss':
        break;
      case 'shove':
        this.shove(ev.n);
        break;
      case 'charged':
        this.tone('triangle', 1400, 1500, 0.06, 0.07, 6000);
        this.tone('triangle', 2100, 2150, 0.1, 0.05, 7000, 0.035);
        break;
      case 'chargeLost':
        this.tone('triangle', 500, 300, 0.12, 0.08, 2000);
        break;
      case 'tired':
        this.breath(0);
        this.breathT = 1.2;
        break;
      case 'bite':
        if (!ev.hit) this.noise({ dur: 0.08, vol: 0.12, filter: 'bandpass', freq: 900, q: 1 });
        break;
      case 'hurt':
        this.tone('sine', 120, 60, 0.12, 0.5, 600);
        this.noise({ dur: 0.1, vol: 0.35, filter: 'bandpass', freq: 800, q: 1.2 });
        this.tone('sawtooth', 170, 120, 0.14, 0.06, 900, 0.02);
        break;
      case 'board':
        if (ev.fix) {
          this.tone('triangle', 620, 520, 0.04, 0.12, 3000);
          this.tone('triangle', 600, 500, 0.04, 0.1, 3000, 0.09);
        } else {
          this.noise({ dur: 0.07, vol: 0.4, filter: 'bandpass', freq: 1700, q: 2 });
          this.tone('triangle', 300, 140, 0.09, 0.15, 1500);
        }
        break;
      case 'vest':
        this.tone('triangle', 700, 520, 0.12, 0.1, 4000);
        this.noise({ dur: 0.08, vol: 0.3, filter: 'highpass', freq: 2500 });
        break;
      case 'slam':
        this.tone('sine', 70, 30, 0.35, 0.8, 300);
        this.noise({ dur: 0.4, vol: 0.5, filter: 'lowpass', freq: 500, buf: this.brown });
        break;
      case 'burst':
        for (let i = 0; i < 8; i++) this.noise({ dur: 0.015, vol: 0.25, filter: 'highpass', freq: 4000, at: i * 0.02 + rnd(0, 0.01) });
        this.tone('sawtooth', 120, 80, 0.25, 0.12, 2200);
        break;
      // ---- 現在的手感（遊戲的聲音） ----
      case 'slash':
        this.noise({ dur: 0.13, attack: 0.03, vol: 0.22, filter: 'bandpass', freq: 1800, q: 0.8, cutoff: 3200 });
        break;
      case 'oldHit':
        this.tone('sine', 150, 55, 0.12, 0.35, 900);
        this.noise({ dur: 0.08, vol: 0.25, filter: 'lowpass', freq: 700 });
        break;
      default:
        break;
    }
  }

  // 沒力了：一直喘
  tick(dt, w) {
    if (!this.ctx || w.opts.feel === 'old') return;
    if (!w.player.tired) {
      this.breathT = 0;
      return;
    }
    this.breathT -= dt;
    if (this.breathT <= 0) {
      this.breath(0);
      this.breathT = 1.1;
    }
  }

  breath(at) {
    this.noise({ dur: 0.32, attack: 0.12, vol: 0.13, filter: 'bandpass', freq: 1100, q: 1.4, at });
    this.noise({ dur: 0.4, attack: 0.08, vol: 0.1, filter: 'bandpass', freq: 800, q: 1.4, at: at + 0.48 });
  }

  // 破風聲照輕重：輕的短而尖（咻）、中的普通、重的長而低（呼—）、超重的再加一層很低的轟；重擊再大聲、再長一點
  whoosh(cls, heavy, kind) {
    const W = { light: { f: 2600, dur: 0.06, vol: 0.18, low: 0 }, medium: { f: 1600, dur: 0.1, vol: 0.26, low: 0 }, heavy: { f: 1000, dur: 0.16, vol: 0.32, low: 0.16 }, massive: { f: 650, dur: 0.22, vol: 0.36, low: 0.28 } }[cls] ?? { f: 1600, dur: 0.1, vol: 0.26, low: 0 };
    const k = heavy ? 1.4 : 1;
    if (kind === 'thrust') {
      this.noise({ dur: 0.06 * k, vol: 0.25 * k, filter: 'highpass', freq: 2200, freq1: 1400 });
      return;
    }
    if (kind === 'spin') {
      this.noise({ dur: 0.4, attack: 0.15, vol: 0.4, filter: 'bandpass', freq: 500, freq1: 1400, q: 0.9 });
      this.noise({ dur: 0.4, attack: 0.1, vol: 0.2, filter: 'bandpass', freq: 1800, q: 3, at: 0.05 });
      return;
    }
    const dur = W.dur * k;
    this.noise({ dur, attack: dur * 0.35, vol: W.vol * k, filter: 'bandpass', freq: W.f, freq1: W.f * 0.55, q: 0.9 });
    if (W.low) this.noise({ dur: dur * 1.15, attack: dur * 0.45, vol: W.low * k, filter: 'lowpass', freq: 380, buf: this.brown });
    if (cls === 'massive') this.tone('sine', 70, 45, dur * 1.2, 0.18 * k, 300);
  }

  // 用力的哼聲（重擊）：鋸齒波（聲帶）經過兩個共振峰，很短
  grunt(k = 1) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = rnd(105, 125);
    o.frequency.setValueAtTime(f0 * 1.15, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.85, t + 0.16);
    const g = ctx.createGain();
    this.env(g, t, 0.16 * k, 0.015, 0.17);
    for (const [f, q] of [[650, 5], [1100, 6]]) {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = q;
      o.connect(b).connect(g);
    }
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.22);
    this.noise({ dur: 0.12, attack: 0.01, vol: 0.06 * k, filter: 'bandpass', freq: 1400, q: 1 });
  }

  // 打中：照武器分聲音。heavy 比較大聲、比較低；kill 多一聲骨頭碎掉；gib 打爛
  hit(ev) {
    const h = ev.heavy ? 1.35 : 1;
    const low = ev.heavy ? 0.8 : 1;
    const flesh = (vol, freq = 800, dur = 0.1) => this.noise({ dur, vol, filter: 'lowpass', freq, q: 1 });
    switch (ev.sound) {
      case 'blade':
        this.noise({ dur: 0.04, vol: 0.4 * h, filter: 'highpass', freq: 2800 });
        flesh(0.5 * h, 900, 0.09);
        this.tone('sine', 190 * low, 90, 0.07, 0.3 * h, 900);
        break;
      case 'stab':
        this.noise({ dur: 0.03, vol: 0.35 * h, filter: 'highpass', freq: 3200 });
        flesh(0.55 * h, 700, 0.1);
        this.tone('sine', 160 * low, 80, 0.08, 0.3 * h, 800);
        break;
      case 'chop':
        this.tone('sine', 125 * low, 45, 0.14, 0.65 * h, 700);
        flesh(0.6 * h, 750, 0.13);
        this.noise({ dur: 0.03, vol: 0.4 * h, filter: 'bandpass', freq: 2100, q: 3, at: 0.008 });
        break;
      case 'wood':
        this.tone('triangle', 400 * low, 230, 0.05, 0.28 * h, 3000);
        this.tone('sine', 135 * low, 55, 0.13, 0.6 * h, 800);
        flesh(0.4 * h, 600, 0.1);
        break;
      case 'blunt':
        this.tone('sine', 95 * low, 35, 0.2, 0.8 * h, 500);
        this.noise({ dur: 0.08, vol: 0.45 * h, filter: 'bandpass', freq: 1200, q: 1 });
        this.noise({ dur: 0.02, vol: 0.3 * h, filter: 'highpass', freq: 3000, at: 0.015 });
        break;
      case 'metal':
        this.tone('triangle', 540 * low, 520, 0.22, 0.12 * h, 5000);
        this.tone('triangle', 810 * low, 790, 0.16, 0.08 * h, 6000);
        this.tone('sine', 140 * low, 60, 0.11, 0.5 * h, 700);
        flesh(0.35 * h, 700, 0.09);
        break;
      case 'zap':
        for (let i = 0; i < 6; i++) this.noise({ dur: 0.012, vol: 0.3, filter: 'highpass', freq: 4000, at: i * 0.018 + rnd(0, 0.008) });
        this.tone('sawtooth', 140, 90, 0.16, 0.12 * h, 2500);
        this.tone('sine', 150, 70, 0.07, 0.3, 700);
        break;
      case 'fire':
        this.noise({ dur: 0.2, attack: 0.03, vol: 0.35 * h, filter: 'lowpass', freq: 1500, freq1: 600 });
        for (let i = 0; i < 4; i++) this.noise({ dur: 0.012, vol: 0.2, filter: 'highpass', freq: 3500, at: rnd(0.03, 0.2) });
        this.tone('sine', 150, 70, 0.07, 0.3, 700);
        break;
      default:
        flesh(0.5, 800, 0.1);
    }
    if (ev.kill) {
      this.noise({ dur: 0.06, vol: 0.35, filter: 'bandpass', freq: 1500, q: 2, at: 0.02 });
      this.tone('sine', 85, 40, 0.16, 0.4, 400, 0.01);
    }
    if (ev.gib) {
      this.noise({ dur: 0.28, vol: 0.6, filter: 'lowpass', freq: 520, at: 0.01 });
      for (let i = 0; i < 4; i++) this.noise({ dur: 0.04, vol: 0.25, filter: 'lowpass', freq: 900, at: rnd(0.05, 0.3) });
    }
  }

  shove(n) {
    this.noise({ dur: 0.09, vol: 0.4, filter: 'lowpass', freq: 420 });
    this.noise({ dur: 0.1, attack: 0.02, vol: 0.15, filter: 'bandpass', freq: 700, q: 4 });
    if (n) this.tone('sine', 115, 60, 0.11, 0.45, 600);
  }
}
