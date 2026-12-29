// 第一人稱原型的聲音：槍聲、換彈用遊戲的錄音（assets/，出處見 assets/CREDITS.md），其他用程式合成
import { gunRec, SFX_FILES } from '../../src/audio.js';
import { WEAPONS } from '../../src/data/items.js';

export class Sfx {
  constructor() {
    this.ctx = null;
    this.buf = {};
    this.flip = 0;
  }

  unlock() {
    if (this.ctx) return void (this.ctx.state === 'suspended' && this.ctx.resume());
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = new C();
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    this.out.connect(comp).connect(ctx.destination);
    const n = ctx.sampleRate;
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.white.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  load(name) {
    if (!this.ctx || name in this.buf || !SFX_FILES[name]) return this.buf[name];
    this.buf[name] = null;
    fetch(new URL(`../../${SFX_FILES[name]}`, import.meta.url)).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b)).then((b) => (this.buf[name] = b)).catch(() => {}); // 載不到就沒有聲音，不影響玩
    return null;
  }

  // 先把會用到的槍聲載好
  preload(guns) {
    for (const id of guns) for (const k of [1, 2]) this.load(`gun_${gunRec(id).s}_${k}`);
    for (const n of ['reload_pistol', 'reload_rifle', 'rack_shotgun']) this.load(n);
  }

  // 位置：左右聲道、遠近
  place(e, me, far) {
    if (!e || e.id === 0 || e.me) return { vol: 1, pan: 0, lp: 20000 };
    const dx = e.x - me.x;
    const dy = e.y - me.y;
    const d = Math.hypot(dx, dy);
    const a = Math.atan2(dy, dx) - me.yaw;
    return { vol: Math.max(0, 1 - d / far) ** 1.6, pan: d < 0.5 ? 0 : Math.sin(a) * 0.85, lp: Math.max(900, 14000 - d * 180) };
  }

  play(src, { vol, pan, lp }, at = 0, dur = 0) {
    const { ctx } = this;
    if (vol <= 0.005) return null;
    const g = ctx.createGain();
    g.gain.value = vol;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.out);
    src.start(ctx.currentTime + at);
    if (dur) src.stop(ctx.currentTime + at + dur);
    return g;
  }

  file(name, rate, pos) {
    const b = this.load(name);
    if (!b) return;
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = rate;
    this.play(s, pos);
  }

  noise(dur, vol, lp, pos, at = 0) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.white;
    s.loop = true;
    const g = this.play(s, { vol: vol * pos.vol, pan: pos.pan, lp: Math.min(lp, pos.lp) }, at, dur);
    if (g) g.gain.setTargetAtTime(0.0001, this.ctx.currentTime + at, dur / 4);
  }

  tone(f0, f1, dur, vol, pos, type = 'sine', at = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    const t = this.ctx.currentTime + at;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.play(o, { ...pos, vol: vol * pos.vol }, at, dur);
    if (g) g.gain.setTargetAtTime(0.0001, t, dur / 4);
  }

  // 金屬的「喀」
  click(at, f, vol, pos) {
    this.noise(0.035, vol, 6000, pos, at);
    this.tone(f, f * 0.6, 0.04, vol * 0.5, pos, 'square', at);
  }

  onEvent(e, me) {
    if (!this.ctx) return;
    const here = { vol: 1, pan: 0, lp: 20000 };
    if (e.type === 'shot') {
      const r = gunRec(e.gun);
      const pos = this.place(e, me, 160);
      this.file(`gun_${r.s}_${(this.flip++ % 2) + 1}`, r.rate ?? 1, { ...pos, vol: pos.vol * (r.vol ?? 1) * (e.id === 0 ? 0.8 : 0.9) });
    } else if (e.type === 'reload') {
      const type = WEAPONS[e.gun].type;
      const pos = this.place(e, me, 25);
      if (e.id !== 0) this.file(type === 'shotgun' ? 'rack_shotgun' : type === 'pistol' ? 'reload_pistol' : 'reload_rifle', 1, { ...pos, vol: pos.vol * 0.7 });
      else {
        // 自己的：對著手上的動作（拔彈匣、插進去、拉槍機），時間照 fmodel.js 的 magPose
        const T = me.reloadDur;
        const k = me.reloadEmpty ? 0.72 : 1;
        this.click(T * k * 0.27, 1500, 0.22, here);
        this.click(T * k * 0.76, 900, 0.2, here);
        this.click(T * k * 0.82, 1900, 0.3, here);
        if (me.reloadEmpty) {
          this.click(T * 0.84, 1300, 0.26, here);
          this.click(T * 0.9, 2200, 0.34, here);
        }
      }
    } else if (e.type === 'shell') {
      this.click(me.reloadT - me.reloadDur * 0.12, 1100, 0.26, here);
    } else if (e.type === 'cycle') {
      if (WEAPONS[e.gun].type === 'shotgun') this.file('rack_shotgun', 1.05, { ...here, vol: 0.6 });
      else for (const [t, f] of [[0, 1700], [0.16, 1200], [0.36, 1500], [0.46, 2100]]) this.click(t, f, 0.26, here);
    } else if (e.type === 'body') {
      this.noise(0.22, 0.3, 500, here, 0.25);
    } else if (e.type === 'kill') {
      const pos = this.place({ ...e, x: e.x ?? me.x, y: e.y ?? me.y, id: -1 }, me, 40);
      this.noise(0.18, 0.4, 420, pos, 0.65); // 倒在地上
      if (e.gone?.length) {
        // 斷掉：悶悶濕濕的一聲、骨頭的「喀」、掉在地上
        this.noise(0.16, 0.55, 900, pos);
        this.noise(0.1, 0.3, 2400, pos, 0.03);
        this.tone(140, 55, 0.14, 0.35, pos, 'triangle');
        this.click(0.02, 420, 0.18, pos);
        this.noise(0.09, 0.22, 500, pos, 0.55);
      }
    } else if (e.type === 'step') this.noise(0.09, 0.16 * e.vol, e.floor === 3 || e.floor === 7 ? 700 : e.floor === 0 ? 1400 : 2600, this.place(e, me, 22));
    else if (e.type === 'impact') this.noise(0.08, 0.18, 3000, this.place(e, me, 40));
    else if (e.type === 'hit' && e.id !== 0) {
      if (e.head) this.tone(1900, 900, 0.16, 0.3, here, 'triangle'); // 爆頭：清脆的「叮」
      this.noise(0.07, 0.3, e.head ? 5000 : 1200, here);
    } else if (e.type === 'hurt') this.tone(150, 60, 0.18, 0.5, here);
    else if (e.type === 'door') {
      const pos = this.place(e, me, 30);
      this.noise(0.2, 0.2, 600, pos);
      this.tone(210, 130, 0.22, 0.08, pos, 'sawtooth');
    } else if (e.type === 'spot') this.tone(260, 190, 0.25, 0.22, this.place(e, me, 50), 'sawtooth');
    else if (e.type === 'switch') this.noise(0.06, 0.12, 2600, here);
    else if (e.type === 'lose') this.tone(120, 40, 0.9, 0.5, here);
  }
}
