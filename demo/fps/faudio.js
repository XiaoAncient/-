// 第一人稱原型的聲音。槍聲、槍的機件聲、敵人說的話都是錄音（assets/fps-audio/，出處見 assets/CREDITS.md），其他用程式合成
//   方向：耳機聽得出前後左右（HRTF）　隔著牆：變悶、變小　遠：高音先不見、晚一點才聽到（聲音一秒 343 公尺）　室內外的回音不一樣
import { WEAPONS } from '../../src/data/items.js';
import { F, SOUNDPROOF } from '../../src/sim/tiles.js';
import { lineClear } from '../../src/sim/visibility.js';
import { LINES, LOADOUT, SAY, SCAV } from './fdata.js';

const DIR = '../../assets/fps-audio/';
export const SPEED = 343; // 聲音一秒幾公尺
// 每一把槍用哪一種真槍的錄音（和原版 src/audio.js 的 GUN_REC 一樣）
export const REC = {
  pistol_service: 'ppq', rifle_ar: 'ak', shotgun_pump: 'm12', sniper_bolt: 'mosin',
  pistol_old: 'bersa', smg_worn: 'm45', rifle_carbine: 'sks', shotgun_double: 'mossberg',
};
const TAKES = { ppq: 3, ak: 4, m12: 3, mosin: 3 }; // 自己開槍：錄了幾發（輪流放，不會每一發都一樣）
const VOL = { ppq: 0.72, ak: 0.8, m12: 0.95, mosin: 1, bersa: 0.7, m45: 0.7, sks: 0.85, mossberg: 0.95 };
const MECH = {
  ppq: ['out', 'in', 'drop', 'pull'], ak: ['out', 'in', 'pull', 'rel'], m12: ['load', 'load2', 'open', 'close'], mosin: ['out', 'in', 'up', 'back', 'fwd', 'down'],
};
const FOE_MECH = ['out', 'in', 'rack', 'safe'];
const HARD = new Set([F.WOOD, F.CONCRETE, F.PLANK, F.ASPHALT, F.GRAVEL, F.RAIL]); // 彈殼掉在上面會響

export function soundFiles() {
  const mine = LOADOUT.map((g) => REC[g]);
  const foes = SCAV.guns.map(([g]) => REC[g]);
  return [
    ...mine.flatMap((g) => Array.from({ length: TAKES[g] }, (_, i) => `me_${g}_${i + 1}`)),
    ...mine.flatMap((g) => MECH[g].map((m) => `m_${g}_${m}`)),
    ...foes.flatMap((g) => ['near', 'far'].flatMap((k) => [1, 2].map((i) => `${k}_${g}_${i}`))),
    ...foes.flatMap((g) => FOE_MECH.map((m) => `m_${g}_${m}`)),
    ...Array.from({ length: SAY.voices }, (_, v) => Object.entries(LINES).flatMap(([k, list]) => list.map((_t, i) => voiceFile(v, k, i)))).flat(),
    'cloth_1', 'cloth_2',
  ];
}
export const voiceFile = (id, line, v) => `v${(id % SAY.voices) + 1}_${line}_${v}`;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

// 一個聲音傳到耳朵變成什麼樣子：多大聲、剩多少高音、晚幾秒、多少回音
export function hearing(d, far, blocked) {
  return {
    vol: (Math.max(0, 1 - d / far) ** 1.5 / (1 + d / (far * 0.25))) * (blocked ? 0.5 : 1),
    lp: blocked ? Math.max(500, 1100 - d * 6) : Math.max(900, 19000 * Math.exp(-d / 55)),
    delay: d / SPEED,
    wet: Math.min(0.9, 0.12 + d / 70) + (blocked ? 0.15 : 0),
  };
}

// 回音的樣子。戶外：樹林把聲音打散，只剩一條慢慢散掉的尾巴，不能有一聲一聲的（聽起來會像開了兩槍、講了兩次）；室內：又短又密
export function tail(sr, sec, indoor, rand = Math.random) {
  const d = new Float32Array(Math.floor(sr * sec));
  const hits = indoor ? [[0.007, 0.8], [0.013, 0.65], [0.021, 0.5], [0.034, 0.4]] : [];
  let lp = 0;
  let e = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    const k = 1 - i / d.length;
    lp += (rand() * 2 - 1 - lp) * (indoor ? 0.55 : 0.32 * k + 0.05); // 越後面越悶
    let v = lp * (indoor ? k ** 3 * 0.5 : Math.min(1, t / 0.015) * Math.exp(-t / 0.28) * k);
    for (const [at, a] of hits) if (t >= at && t < at + 0.09) v += lp * a * Math.exp(-(t - at) / 0.004);
    d[i] = v;
    e += v * v;
  }
  const g = 1 / Math.sqrt(e); // 左右一樣大聲（雜訊是隨機的，不調的話會偏一邊）
  for (let i = 0; i < d.length; i++) d[i] *= g;
  return d;
}

export class Sfx {
  constructor() {
    this.ctx = null;
    this.raw = {}; // 下載好、還沒解碼的
    this.buf = {}; // 名字 → { b, from（從第幾秒開始有聲音）, peak（最大聲在第幾秒）}
    this.turn = {};
    this.mine = []; // 自己最近幾發槍聲
    this.busy = []; // 換彈排好還沒響的
    this.talk = new Map(); // 誰正在說話
    this.said = {}; // 每一句話上次什麼時候放的
    this.me = null;
  }

  // 一打開網頁就先下載（還不用解碼），按開始的時候就有聲音
  async fetchAll() {
    const list = soundFiles();
    const next = async () => {
      for (let n; (n = list.shift()); ) {
        try {
          const r = await fetch(new URL(`${DIR}${n}.mp3`, import.meta.url));
          if (!r.ok) continue; // 少一個聲音不影響玩
          this.raw[n] = await r.arrayBuffer();
          if (this.ctx) this.decode(n);
        } catch {
          // 載不到就沒有這個聲音
        }
      }
    };
    await Promise.all(Array.from({ length: 6 }, next));
  }

  decode(n) {
    const a = this.raw[n];
    if (!a) return;
    delete this.raw[n];
    this.ctx.decodeAudioData(a).then((b) => {
      // mp3 開頭會多一小段空白：找出真的開始的地方，不然槍聲會慢半拍
      const d = b.getChannelData(0);
      let top = 0;
      let at = 0;
      for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > top) top = Math.abs(d[(at = i)]);
      let s = 0;
      while (s < at && Math.abs(d[s]) < top * 0.02) s++;
      const from = Math.max(0, s / b.sampleRate - 0.001);
      this.buf[n] = { b, from, peak: at / b.sampleRate - from };
    }).catch(() => {});
  }

  unlock() {
    if (this.ctx) return void (this.ctx.state === 'suspended' && this.ctx.resume());
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    this.setup(new C());
  }

  setup(ctx) {
    this.ctx = ctx;
    // 最後一道：擋住爆音，但不把槍聲壓扁
    const limit = ctx.createDynamicsCompressor();
    Object.assign(limit.threshold, { value: -5 });
    Object.assign(limit.knee, { value: 4 });
    Object.assign(limit.ratio, { value: 14 });
    Object.assign(limit.attack, { value: 0.002 });
    Object.assign(limit.release, { value: 0.14 });
    const main = ctx.createGain();
    main.gain.value = 0.85;
    main.connect(limit).connect(ctx.destination);
    this.main = main;
    this.world = ctx.createGain(); // 別人的聲音：自己開槍的時候會被蓋過去
    this.world.connect(main);
    const n = ctx.sampleRate * 2;
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.white.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.rooms = { out: this.room(2.4, false), in: this.room(0.55, true) };
    // 快被發現：很小聲、越來越近的低音
    this.dread = ctx.createGain();
    this.dread.gain.value = 0;
    const hum = ctx.createOscillator();
    const hum2 = ctx.createOscillator();
    hum.frequency.value = 55;
    hum2.frequency.value = 58.3;
    const air = ctx.createBufferSource();
    air.buffer = this.white;
    air.loop = true;
    const band = ctx.createBiquadFilter();
    Object.assign(band, { type: 'bandpass' });
    band.frequency.value = 420;
    band.Q.value = 0.8;
    const ag = ctx.createGain();
    ag.gain.value = 0.35;
    air.connect(band).connect(ag).connect(this.dread);
    hum.connect(this.dread);
    hum2.connect(this.dread);
    this.dread.connect(main);
    for (const s of [hum, hum2, air]) s.start();
    this.dreadBand = band;
    for (const k of Object.keys(this.raw)) this.decode(k);
  }

  room(sec, indoor) {
    const { ctx } = this;
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
    for (let c = 0; c < 2; c++) ir.getChannelData(c).set(tail(ctx.sampleRate, sec, indoor));
    const input = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const out = ctx.createGain();
    out.gain.value = indoor ? 0.8 : 0.7;
    input.connect(conv).connect(out).connect(this.main);
    return input;
  }

  // 每一幀：耳朵在哪裡、朝哪邊；快被發現了沒
  listen(w, yaw, dread, dt) {
    if (!this.ctx) return;
    const { ctx } = this;
    const l = ctx.listener;
    const p = w.player;
    this.me = p;
    this.w = w;
    const now = ctx.currentTime;
    const f = [Math.cos(yaw), 0, Math.sin(yaw)];
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, now, 0.01);
      l.positionY.setTargetAtTime(p.eye, now, 0.01);
      l.positionZ.setTargetAtTime(p.y, now, 0.01);
      l.forwardX.setTargetAtTime(f[0], now, 0.01);
      l.forwardY.setTargetAtTime(0, now, 0.01);
      l.forwardZ.setTargetAtTime(f[2], now, 0.01);
    } else {
      l.setPosition(p.x, p.eye, p.y);
      l.setOrientation(...f, 0, 1, 0);
    }
    if (dt > 0) {
      this.dread.gain.setTargetAtTime(dread ** 2 * 0.1, now, 0.08);
      this.dreadBand.frequency.setTargetAtTime(300 + dread * 900, now, 0.08);
    } else this.dread.gain.setTargetAtTime(0, now, 0.05);
  }

  roofed(x, y) {
    const { map, roof } = this.w;
    return roof?.[Math.floor(y) * map.w + Math.floor(x)] === 1;
  }

  // 聲音的出口。at：{ x, y, z } 在世界的哪裡（沒寫就是自己身上的）；far：多遠就聽不到
  out(at, far, vol, wet, echo = 1) {
    const { ctx } = this;
    const g = ctx.createGain();
    const send = ctx.createGain();
    const room = this.rooms[this.w && this.roofed(this.me.x, this.me.y) ? 'in' : 'out'];
    if (!at) {
      g.gain.value = vol;
      send.gain.value = wet ?? 0.1;
      g.connect(this.main);
      g.connect(send).connect(room);
      return { node: g, g, delay: 0 };
    }
    const d = Math.hypot(at.x - this.me.x, at.y - this.me.y);
    const h = hearing(d, far, d > 1 && !lineClear(this.w.map, SOUNDPROOF, at.x, at.y, this.me.x, this.me.y));
    if (h.vol * vol < 0.004) return null;
    g.gain.value = h.vol * vol;
    send.gain.value = ((wet ?? 0) + h.wet) * echo;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = h.lp;
    lp.Q.value = 0.4;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.rolloffFactor = 0; // 大小聲自己算，這裡只管方向
    pan.positionX.value = at.x;
    pan.positionY.value = at.z ?? 1.5;
    pan.positionZ.value = at.y;
    lp.connect(g);
    g.connect(pan).connect(this.world);
    g.connect(send).connect(room);
    return { node: lp, g, delay: h.delay };
  }

  // 放一段錄音。o：{ at 世界的位置, far, vol, rate, wet, echo 回音幾成（說話要少，不然聽不清楚）, when 幾秒後, hit 最大聲的地方對準那個時間 }
  file(name, o = {}) {
    const f = this.buf[name];
    if (!f || !this.ctx) return null;
    const to = this.out(o.at, o.far ?? 40, o.vol ?? 1, o.wet, o.echo);
    if (!to) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = f.b;
    src.playbackRate.value = o.rate ?? 1;
    src.connect(to.node);
    const lead = o.hit ? f.peak / (o.rate ?? 1) : 0;
    const when = this.ctx.currentTime + to.delay + Math.max(0, (o.when ?? 0) - lead);
    src.start(when, f.from);
    return { src, g: to.g, when };
  }

  fade(s, sec, to = 0.0001) {
    const now = this.ctx.currentTime;
    s.g.gain.cancelScheduledValues(now);
    s.g.gain.setTargetAtTime(to, now, sec);
    s.src.stop(now + sec * 6);
  }

  // 輪流放，不連續放同一段
  take(key, n) {
    const last = this.turn[key] ?? 0;
    const k = n > 1 ? ((last + Math.floor(rnd(0, n - 1))) % n) + 1 : 1;
    return (this.turn[key] = k);
  }

  // 一段雜訊（腳步、打到東西、彈殼掉在草地）
  noise(dur, vol, freq, o = {}) {
    const to = this.out(o.at, o.far ?? 40, vol, o.wet);
    if (!to) return;
    const { ctx } = this;
    const t = ctx.currentTime + to.delay + (o.when ?? 0);
    const s = ctx.createBufferSource();
    s.buffer = this.white;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    f.Q.value = o.q ?? 0.5;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(1, t + (o.rise ?? 0.002));
    e.gain.setTargetAtTime(0, t + (o.rise ?? 0.002), dur / 4);
    s.connect(f).connect(e).connect(to.node);
    s.start(t, Math.random());
    s.stop(t + dur * 1.6);
  }

  tone(f0, f1, dur, vol, o = {}) {
    const to = this.out(o.at, o.far ?? 40, vol, o.wet);
    if (!to) return;
    const { ctx } = this;
    const t = ctx.currentTime + to.delay + (o.when ?? 0);
    const s = ctx.createOscillator();
    s.type = o.type ?? 'sine';
    s.frequency.setValueAtTime(f0, t);
    s.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(1, t + 0.002);
    e.gain.setTargetAtTime(0, t + 0.002, dur / 4);
    s.connect(e).connect(to.node);
    s.start(t);
    s.stop(t + dur * 1.6);
  }

  // 彈殼掉在地上：硬的地板會「叮、叮叮」，草地、泥土只有悶悶一下
  casing(type, when) {
    const p = this.me;
    const at = { x: p.x - Math.sin(p.yaw) * 0.9, y: p.y + Math.cos(p.yaw) * 0.9, z: 0 };
    const hard = HARD.has(this.w.map.getFloor(Math.floor(p.x), Math.floor(p.y)));
    if (!hard) return this.noise(0.05, 0.05, 1500, { at, when });
    let t = when;
    for (let i = 0, v = 0.09; i < 4; i++, v *= 0.55) {
      if (type === 'shotgun') {
        this.tone(900 * rnd(0.9, 1.1), 700, 0.05, v, { at, when: t, type: 'triangle' }); // 塑膠殼
        this.noise(0.03, v, 2200, { at, when: t });
      } else {
        const f = (type === 'pistol' ? 5200 : 3700) * rnd(0.94, 1.06);
        for (const [k, a] of [[1, 1], [1.47, 0.6], [2.09, 0.35]]) this.tone(f * k, f * k * 0.995, 0.14, v * a, { at, when: t });
      }
      t += rnd(0.1, 0.16) * 0.72 ** i;
    }
  }

  myShot(gun) {
    const g = REC[gun];
    const type = WEAPONS[gun].type;
    const now = this.ctx.currentTime;
    // 連發：上一發的尾音讓開，才不會糊成一片
    for (const s of this.mine.splice(0)) this.fade(s, 0.09);
    const inside = this.roofed(this.me.x, this.me.y);
    const s = this.file(`me_${g}_${this.take(g, TAKES[g])}`, { vol: VOL[g] * rnd(0.94, 1.04), rate: rnd(0.985, 1.015), wet: inside ? 0.55 : 0.3 });
    if (s) this.mine.push(s);
    // 耳朵被震一下：別的聲音先變小
    const v = this.world.gain;
    v.cancelScheduledValues(now);
    v.setTargetAtTime(0.4, now, 0.004);
    v.setTargetAtTime(1, now + 0.12, 0.16);
    if (type !== 'shotgun' && type !== 'sniper') this.casing(type, rnd(0.42, 0.55));
  }

  foeShot(e) {
    const g = REC[e.gun];
    const d = Math.hypot(e.x - this.me.x, e.y - this.me.y);
    const k = clamp((d - 14) / 40, 0, 1); // 近的錄音慢慢換成遠的
    const n = this.take(`foe${g}`, 2);
    const o = { at: e, far: 190, rate: rnd(0.98, 1.02) };
    if (k < 1) this.file(`near_${g}_${n}`, { ...o, vol: VOL[g] * Math.sqrt(1 - k) });
    if (k > 0) this.file(`far_${g}_${n}`, { ...o, vol: VOL[g] * Math.sqrt(k) });
  }

  reload(e) {
    const g = REC[e.gun];
    if (e.id !== 0) {
      const T = WEAPONS[e.gun].reload;
      for (const [m, t] of [['out', 0.2], ['in', 0.68], ['rack', 0.88]]) this.file(`m_${g}_${m}`, { at: e, far: 26, vol: 0.6, when: T * t, hit: true });
      return;
    }
    // 自己的：對著手上的動作（時間照 fmodel.js 的 magPose）
    const p = this.me;
    const T = p.reloadDur;
    const k = p.reloadEmpty ? 0.72 : 1;
    const list = [['out', T * k * 0.24], ['in', T * k * 0.8]];
    if (p.reloadEmpty) list.push(...(g === 'ppq' ? [['drop', T * 0.88]] : g === 'ak' ? [['pull', T * 0.81], ['rel', T * 0.89]] : [['fwd', T * 0.85], ['down', T * 0.9]]));
    this.hush();
    this.busy = list.map(([m, t]) => this.file(`m_${g}_${m}`, { vol: 0.42, wet: 0.05, when: t, hit: true })).filter(Boolean);
    this.file(`cloth_${this.take('cloth', 2)}`, { vol: 0.16, wet: 0.03, when: T * k * 0.36 }); // 伸手到身上拿
  }

  // 換彈換到一半不換了：還沒響的不要響
  hush() {
    for (const s of this.busy.splice(0)) if (s.when > this.ctx.currentTime) this.fade(s, 0.005);
  }

  say(e) {
    // 兩個人剛好同一種人聲、同一句話，前後腳喊出來會像回音：後面那個不出聲
    const name = voiceFile(e.id, e.line, e.v);
    const now = this.ctx.currentTime;
    if (now - (this.said[name] ?? -9) < 1.5) return;
    this.said[name] = now;
    this.talk.get(e.id) && this.fade(this.talk.get(e.id), 0.015); // 同一個人：講到一半換一句
    const calm = SAY.calm.includes(e.line);
    const foe = this.w.enemies.find((q) => q.id === e.id);
    const s = this.file(name, { at: { x: e.x, y: e.y, z: foe?.dead ? 0.6 : 1.6 }, far: calm ? SAY.talk : SAY.shout, vol: calm ? 0.5 : 0.75, rate: 0.96 + ((e.id * 7) % 10) / 100, echo: 0.35 });
    if (s) {
      this.talk.set(e.id, s);
      s.src.onended = () => this.talk.get(e.id) === s && this.talk.delete(e.id);
    }
  }

  onEvent(e, w) {
    if (!this.ctx) return;
    this.w = w;
    const me = (this.me = w.player);
    const at = e.x === undefined ? null : { x: e.x, y: e.y, z: e.z ?? 1 };
    if (e.type === 'shot') {
      if (e.id === 0) this.myShot(e.gun);
      else this.foeShot({ ...at, gun: e.gun });
    } else if (e.type === 'reload') this.reload(e);
    else if (e.type === 'say') this.say(e);
    else if (e.type === 'spot') {
      // 他發現你了：舉槍時衣服和背帶的聲音、打開保險，加上很低的一下（在你自己耳朵裡）
      this.file(`cloth_${this.take('cloth', 2)}`, { at, far: 30, vol: 0.8 });
      this.file(`m_${REC[e.gun]}_safe`, { at, far: 30, vol: 0.7, when: 0.12 });
      if (this.ctx.currentTime - (this.spotAt ?? -9) > 3) {
        this.spotAt = this.ctx.currentTime;
        this.tone(74, 36, 0.7, 0.42, { wet: 0.2 });
        this.noise(0.25, 0.1, 260, { wet: 0.3 });
      }
    } else if (e.type === 'whiz') {
      // 子彈從旁邊飛過去：步槍是很尖的「啪」，都有一點「咻」
      const o = { at, far: 60, wet: 0.05 };
      const fast = !['pistol', 'smg', 'shotgun'].includes(WEAPONS[e.gun].type);
      if (fast) this.noise(0.022, 0.75, 1800, { ...o, type: 'highpass', rise: 0.0005 });
      this.noise(0.17, fast ? 0.28 : 0.42, 4200, { ...o, type: 'bandpass', q: 1.6, to: 850, rise: 0.012 });
    } else if (e.type === 'shell') {
      const n = this.take('shell', 2);
      this.file(`m_m12_load${n > 1 ? n : ''}`, { vol: 0.42, wet: 0.05, when: me.reloadT - me.reloadDur * 0.12, hit: true });
    } else if (e.type === 'cycle') {
      const g = REC[e.gun];
      const o = { vol: 0.42, wet: 0.06, hit: true };
      if (g === 'm12') {
        const T = 60 / WEAPONS[e.gun].rpm;
        this.file('m_m12_open', { ...o, when: T * 0.14 });
        this.file('m_m12_close', { ...o, when: T * 0.36 });
        this.casing('shotgun', T * 0.16 + 0.42);
      } else {
        const T = 60 / WEAPONS[e.gun].rpm; // 對著手上的動作（fmodel.js 的 cyclePose）
        for (const [m, t] of [['up', 0.08], ['back', 0.22], ['fwd', 0.41], ['down', 0.51]]) this.file(`m_mosin_${m}`, { ...o, when: T * t });
        this.casing('sniper', T * 0.22 + 0.42);
      }
    } else if (e.type === 'switch') {
      this.hush();
      this.file(`cloth_${this.take('cloth', 2)}`, { vol: 0.3, wet: 0.03 });
    } else if (e.type === 'body') this.noise(0.22, 0.3, 500, { when: 0.25 });
    else if (e.type === 'kill') {
      this.talk.get(e.id) && this.fade(this.talk.get(e.id), 0.02);
      const o = { at: { ...at, z: 0.2 }, far: 40 };
      this.noise(0.18, 0.5, 420, { ...o, when: 0.65 }); // 倒在地上
      this.file(`cloth_${this.take('cloth', 2)}`, { ...o, vol: 0.7, when: 0.55 });
      if (e.gone?.length) {
        // 斷掉：悶悶濕濕的一聲、骨頭的「喀」、掉在地上
        this.noise(0.16, 0.6, 900, o);
        this.noise(0.1, 0.35, 2400, { ...o, when: 0.03 });
        this.tone(140, 55, 0.14, 0.4, { ...o, type: 'triangle' });
        this.noise(0.03, 0.3, 3200, { ...o, when: 0.02 });
        this.noise(0.09, 0.25, 500, { ...o, when: 0.55 });
      }
    } else if (e.type === 'step') {
      const o = e.me ? {} : { at: { ...at, z: 0 }, far: 22 };
      this.noise(0.09, 0.16 * e.vol, e.floor === F.WOOD || e.floor === F.PLANK ? 700 : e.floor === F.GRASS ? 1400 : 2600, o);
    } else if (e.type === 'impact') this.noise(0.08, 0.22, 3000, { at, far: 45 });
    else if (e.type === 'hit' && e.id !== 0) {
      if (e.head) this.tone(1900, 900, 0.16, 0.22, { type: 'triangle' }); // 爆頭：清脆的「叮」
      this.noise(0.07, 0.5, e.head ? 5000 : 1200, { at, far: 60 });
    } else if (e.type === 'hurt') this.tone(150, 60, 0.18, 0.5);
    else if (e.type === 'door') {
      this.noise(0.2, 0.25, 600, { at, far: 30 });
      this.tone(210, 130, 0.22, 0.09, { at, far: 30, type: 'sawtooth' });
    } else if (e.type === 'lose') this.tone(120, 40, 0.9, 0.5);
  }
}
