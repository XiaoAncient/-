import { ATTACHMENTS, WEAPONS, MELEE } from './data/items.js';
import { SOUNDPROOF, F } from './sim/tiles.js';
import { angleDiff } from './sim/visibility.js';
import { lineClear } from './sim/visibility.js';
import { playerHearMul } from './sim/noise.js';

// 配件最多讓槍聲大幾倍（制退器）：別人聽到的槍聲不能超過原本的 × 這個
const ATT_NOISE_MAX = Math.max(1, ...Object.values(ATTACHMENTS).map((a) => a.fx.noise ?? 1));

// 音效全部用程式即時合成（Web Audio），不需要音檔。Day 6 會換成真正的音效素材。
// 聲音有方向（左右聲道看「在哪個方向」，不是看距離）、在背後的聲音比較悶、會隨距離變小、隔著牆會變悶。

const MASTER = 0.8; // 主音量（再乘上設定裡的音量）

export class Sound {
  constructor() {
    this.ctx = null;
    this.volume = 1;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = MASTER * v;
  }

  suspend() {
    if (this.ctx) this.ctx.suspend();
  }

  // 瀏覽器規定要使用者點擊之後才能發出聲音
  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    // 最後加一道壓縮器，很多聲音同時響時不會爆音
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.ratio.value = 12;
    this.limiter.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = MASTER * this.volume;
    this.master.connect(this.limiter);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  handle(events, world) {
    if (!this.ctx) return;
    const p = world.viewer ?? world.player; // 觀戰中：聽正在看的人聽到的
    // 霰彈一次好幾顆彈丸命中：命中音效、受傷音效每一批只播一次，不要疊加
    let confirm = 0;
    let confirmHead = false;
    let hurt = 0;
    let bounce = 0;
    for (const ev of events) {
      if (ev.type === 'muzzle') this.gunshot(world, ev, p);
      else if (ev.type === 'slash') this.slash(world, ev, p);
      else if (ev.type === 'lunge') this.lunge(world, ev, p);
      else if (ev.type === 'explode') this.explosion(world, ev, p);
      else if (ev.type === 'stun') this.thud(world, ev, p);
      else if (ev.type === 'throw') this.whoosh(world, ev, p);
      else if (ev.type === 'land' && ev.kind === 'molotov') this.shatter(world, ev, p);
      else if (ev.type === 'land') this.clink(world, ev, p);
      else if (ev.type === 'flash') this.flashbang(world, ev, p);
      else if (ev.type === 'ignite') this.whoomp(world, ev, p);
      else if (ev.type === 'blinded' && ev.id === world.player.id && !world.viewer) this.tinnitus(ev.k);
      else if (ev.type === 'fracture' && ev.id === p.id) this.snap();
      else if (ev.type === 'smoke') this.hiss(world, ev, p);
      else if (ev.type === 'bite') this.bite(world, ev, p);
      else if (ev.type === 'extractOpen' && ev.kind === 'train') this.whistle(world, ev, p);
      else if (ev.type === 'extracted' && ev.id === p.id) this.tone({ pan: 0 }, 'sine', 440, 880, 0.6, 0.12, 4000);
      // 殭屍模式：回合開始（低沉的鐘聲）、回合結束、神秘箱打開、拿到槍
      else if (ev.type === 'zround') {
        this.tone({ pan: 0 }, 'sine', 98, 82, 2.4, 0.3, 500);
        this.tone({ pan: 0 }, 'triangle', 196, 164, 1.6, 0.08, 900);
      } else if (ev.type === 'zroundEnd') this.tone({ pan: 0 }, 'sine', 330, 495, 1.2, 0.1, 2500);
      else if (ev.type === 'zbox' && ev.open) this.tone({ pan: 0 }, 'triangle', 660, 990, 0.9, 0.07, 6000);
      else if (ev.type === 'zgun' && ev.id === p.id) this.racked();
      else if (ev.type === 'zperk' && ev.id === p.id) {
        this.tone({ pan: 0 }, 'sine', 300, 180, 0.25, 0.1, 1500);
        this.tone({ pan: 0 }, 'triangle', 520, 880, 0.5, 0.06, 5000);
      } else if (ev.type === 'zpower') this.tone({ pan: 0 }, 'sawtooth', 50, 120, 2, 0.12, 600);
      else if (ev.type === 'zpickup') this.tone({ pan: 0 }, 'triangle', 880, 1320, 0.6, 0.1, 7000);
      else if (ev.type === 'zdog') this.tone({ pan: 0 }, 'sawtooth', 80, 40, 0.6, 0.08, 900);
      else if (ev.type === 'zspit' || ev.type === 'zacid') {
        const s = this.spatial(world, ev.x, ev.y, p, 18);
        if (s) this.burst({ ...s, vol: s.vol * 0.5, cutoff: ev.type === 'zspit' ? 1800 : 900 }, ev.type === 'zspit' ? 0.25 : 0.35, 0.01);
      }
      else if (ev.type === 'zover') this.tone({ pan: 0 }, 'sine', ev.won ? 440 : 110, ev.won ? 880 : 55, 2.5, 0.2, 1500);
      else if (ev.type === 'hit' && ev.bounced) {
        if (ev.by === p.id || ev.id === p.id) bounce++;
      } else if (ev.type === 'hit') {
        if (ev.by === p.id && ev.id !== p.id && !ev.fire) {
          confirm++;
          confirmHead = confirmHead || ev.headshot || ev.crit;
        }
        if (ev.id === p.id) hurt++;
        if (ev.melee && (ev.by === p.id || ev.id === p.id)) this.chop();
      } else if (ev.type === 'dryfire' && ev.id === p.id) this.click(0.25);
      else if (ev.type === 'reloaded' && ev.id === p.id) this.racked();
      else if (ev.type === 'reveal' && ev.id === p.id) this.reveal(ev.rarity);
      else if ((ev.type === 'pickup' || ev.type === 'equip' || ev.type === 'moved') && ev.id === p.id) this.click(0.15);
      else if (ev.type === 'useStart' && ev.id === p.id) this.burst({ vol: 0.12, pan: 0, cutoff: 2500 }, 0.35, 0.02);
      else if (ev.type === 'healed' && ev.id === p.id) this.tone({ pan: 0 }, 'sine', 520, 780, 0.25, 0.08, 3000);
      else if (ev.type === 'bleedStart' && ev.id === p.id) this.tone({ pan: 0 }, 'sine', 70, 55, 0.3, 0.3, 300);
      else if (ev.type === 'noise' && ev.noise.echo && ev.noise.sourceId === p.id) {
        // 自己的聲音從大門、其他樓層傳出去的回音：自己不用再聽一次
      } else if (ev.type === 'noise') {
        // 別人的聲音：玩家聽得比 NPC 遠（base 是原本的範圍，算音量用）
        const mul = ev.noise.sourceId === p.id ? 1 : playerHearMul(ev.noise.kind);
        const n = mul === 1 ? ev.noise : { ...ev.noise, radius: ev.noise.radius * mul, base: ev.noise.radius };
        if (n.kind === 'step') this.step(world, n, p);
        else if (n.kind === 'door') this.door(world, n, p);
        else if (n.kind === 'reload') n.sourceId === p.id ? this.reload() : this.remoteReload(world, n, p);
        else if (n.kind === 'impact') this.impact(world, n, p);
        else if (n.kind === 'shout') this.shout(world, n, p);
        else if (n.kind === 'generator') this.hum(world, n, p);
        else if (n.kind === 'bark') this.bark(world, n, p);
        else if (n.kind === 'groan') this.groan(world, n, p);
        else if (n.kind === 'shriek') this.shriek(world, n, p);
        else if (n.kind === 'roar') this.roar(world, n, p);
        else if (n.kind === 'thud') this.thud(world, n, p);
        else if (n.kind === 'search' && n.sourceId === p.id) this.burst({ vol: 0.06, pan: 0, cutoff: 1800 }, 0.15, 0.02);
      }
    }
    if (bounce) this.tone({ pan: 0 }, 'triangle', 2400, 1900, 0.09, 0.07, 9000);
    if (confirm) this.hitConfirm(confirmHead);
    if (hurt) this.hurt(Math.min(1, 0.7 + 0.1 * (hurt - 1)));
  }

  // 依距離、方向、有沒有隔牆，算出音量、左右聲道、悶的程度
  //   左右聲道：看聲音在哪個方向（在右邊就是右邊，不管遠近），貼身的才比較置中
  //   前後：在背後（面向的反方向）的聲音比較悶、稍微小聲，聽得出是前面還是後面
  //   音量：隨距離慢慢變小（不要一下子就聽不到）
  spatial(world, x, y, p, radius) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) return null;
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > radius) return null;
    const clear = lineClear(world.map, SOUNDPROOF, x, y, p.x, p.y);
    const eff = clear ? radius : radius * 0.5;
    if (d > eff) return null;
    const behind = d > 1 && Math.abs(angleDiff(Math.atan2(y - p.y, x - p.x), p.angle)) > (110 * Math.PI) / 180;
    return {
      vol: Math.pow(1 - d / eff, 0.9) * (behind ? 0.85 : 1),
      pan: Math.max(-1, Math.min(1, ((x - p.x) / Math.max(d, 1.5)) * 0.95)),
      cutoff: ((clear ? 9000 : 1400) * (1 - (0.7 * d) / eff) + 300) * (behind ? 0.55 : 1),
      dist: d,
    };
  }

  out(pan) {
    const pn = this.ctx.createStereoPanner();
    pn.pan.value = pan;
    pn.connect(this.master);
    return pn;
  }

  envelope(gain, t, vol, attack, dur) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  burst(s, dur, attack = 0.002, cutoff = s.cutoff) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    this.envelope(g, t, s.vol, attack, dur);
    src.connect(f).connect(g).connect(this.out(s.pan));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  tone(s, type, f0, f1, dur, vol, cutoff = 4000) {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    this.envelope(g, t, vol, 0.003, dur);
    o.connect(f).connect(g).connect(this.out(s.pan));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  gunshot(world, ev, p) {
    const w = Object.hasOwn(WEAPONS, ev.weapon) ? WEAPONS[ev.weapon] : null;
    if (!w) return;
    const own = ev.id === p.id;
    // 實際的槍聲範圍（消聲詞條會比較小）
    const noise = Number.isFinite(ev.noise) && ev.noise > 0 ? Math.min(w.noise * ATT_NOISE_MAX, ev.noise) : w.noise;
    const s = own ? { vol: 1, pan: 0, cutoff: 9000, dist: 0 } : this.spatial(world, ev.sx, ev.sy, p, noise);
    if (!s) return;
    if (!own) s.vol = Math.min(1, s.vol * 1.25);
    if (w.type === 'bow') {
      this.tone(s, 'triangle', 320, 170, 0.14, s.vol * 0.35, 2500);
      this.burst({ ...s, vol: s.vol * 0.15 }, 0.06, 0.002, 3000);
      return;
    }
    // 榴彈發射器：低沉的「咚」
    if (w.type === 'launcher') {
      this.tone(s, 'sine', 150, 55, 0.22, s.vol * 0.9, 700);
      this.burst({ ...s, vol: s.vol * 0.45 }, 0.12, 0.004, 1400);
      return;
    }
    const heavy = w.type === 'sniper' || w.type === 'shotgun' || w.type === 'lmg';
    // 消音武器、裝了滅音器：比較悶、比較小聲
    if (noise < 20 || ev.sup) {
      this.burst({ ...s, vol: s.vol * 0.35 }, 0.1, 0.002, 1800);
      return;
    }
    this.burst(s, heavy ? 0.45 : 0.25);
    // 低音的「砰」：槍聲有份量
    this.tone(s, 'sine', heavy ? 85 : 130, 38, heavy ? 0.3 : 0.16, s.vol, 600);
    // 遠處的槍聲：延遲一點的回音（山谷、樹林），一聽就知道很遠
    if (s.dist > 20) {
      const echo = { ...s, vol: s.vol * 0.35, cutoff: Math.min(s.cutoff, 1200) };
      setTimeout(() => this.burst(echo, 0.35, 0.02), 120 + s.dist * 4);
    }
  }

  // 揮砍的破風聲（很小聲，貼近才聽得到）
  slash(world, ev, p) {
    const m = Object.hasOwn(MELEE, ev.weapon) ? MELEE[ev.weapon] : null;
    if (!m) return;
    const s = ev.id === p.id ? { vol: 0.22, pan: 0, cutoff: 3200 } : this.spatial(world, ev.x, ev.y, p, m.noise * 2);
    if (!s) return;
    this.burst(s, 0.13, 0.03, s.cutoff);
  }

  // ---------- 投擲物 ----------
  // 爆炸：很大聲的低音加上一陣雜音，遠的有回音
  explosion(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 110);
    if (!s) return;
    s.vol = Math.min(1, s.vol * 1.4);
    this.burst(s, 0.9, 0.003, Math.min(s.cutoff, 2500));
    this.tone(s, 'sine', 70, 28, 0.8, s.vol, 400);
    this.tone(s, 'sawtooth', 110, 40, 0.4, s.vol * 0.3, 600);
    if (s.dist > 20) {
      const echo = { ...s, vol: s.vol * 0.4, cutoff: Math.min(s.cutoff, 900) };
      setTimeout(() => this.burst(echo, 0.6, 0.03), 150 + s.dist * 4);
    }
  }

  // 丟出去的破風聲
  whoosh(world, ev, p) {
    const s = ev.id === p.id ? { vol: 0.18, pan: 0, cutoff: 2500 } : this.spatial(world, ev.x, ev.y, p, 8);
    if (!s) return;
    this.burst(s, 0.18, 0.05, s.cutoff);
  }

  // 掉在地上：鐵殼叮一聲（聽到就要跑）
  clink(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 12);
    if (!s) return;
    this.tone(s, 'triangle', 1800, 1500, 0.06, s.vol * 0.25, 7000);
    setTimeout(() => this.tone(s, 'triangle', 1600, 1400, 0.05, s.vol * 0.15, 7000), 90);
  }

  // 閃光彈：很尖的一聲巨響
  flashbang(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 70);
    if (!s) return;
    s.vol = Math.min(1, s.vol * 1.3);
    this.burst(s, 0.3, 0.001, Math.min(s.cutoff, 8000));
    this.tone(s, 'triangle', 2600, 1200, 0.05, s.vol * 0.4, 9000);
    this.tone(s, 'sine', 160, 50, 0.2, s.vol, 600);
    if (s.dist > 20) {
      const echo = { ...s, vol: s.vol * 0.35, cutoff: Math.min(s.cutoff, 1200) };
      setTimeout(() => this.burst(echo, 0.3, 0.02), 120 + s.dist * 4);
    }
  }

  // 汽油彈摔破：玻璃碎掉的聲音
  shatter(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    for (let i = 0; i < 5; i++) setTimeout(() => this.tone(s, 'triangle', 2500 + Math.random() * 2500, 2000, 0.03 + Math.random() * 0.04, s.vol * 0.18, 9000), Math.random() * 60);
    this.burst({ ...s, vol: s.vol * 0.4 }, 0.12, 0.002, Math.min(s.cutoff, 7000));
  }

  // 汽油彈燒起來：「轟」的一聲
  whoomp(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.burst(s, 0.7, 0.08, Math.min(s.cutoff, 900));
    this.tone(s, 'sine', 70, 40, 0.5, s.vol * 0.6, 400);
  }

  // 被閃光彈閃到：耳鳴（越近越大聲、越久）
  tinnitus(k) {
    const v = Math.max(0.05, Math.min(1, Number(k) || 0));
    this.tone({ vol: 1, pan: 0, cutoff: 9000, dist: 0 }, 'sine', 3800, 3700, 1 + 2 * v, 0.06 * v, 9000);
  }

  // 骨折：喀一聲
  snap() {
    const s = { vol: 0.4, pan: 0, cutoff: 3000, dist: 0 };
    this.burst(s, 0.04, 0.001, 3000);
    this.tone(s, 'square', 300, 120, 0.06, 0.15, 1500);
  }

  // 煙霧彈噴出來的嘶嘶聲
  hiss(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 20);
    if (!s) return;
    this.burst({ ...s, vol: s.vol * 0.35 }, 1.6, 0.1, Math.min(s.cutoff, 6000));
  }

  // ---------- 野獸 ----------
  // 狗叫：兩聲短促的吠叫
  bark(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const once = () => {
      this.tone(s, 'sawtooth', 520, 300, 0.09, s.vol * 0.3, Math.min(s.cutoff, 2400));
      this.burst({ ...s, vol: s.vol * 0.2 }, 0.06, 0.003, Math.min(s.cutoff, 1800));
    };
    once();
    setTimeout(once, 170);
  }

  // 霧屍的低吼：低沉、拖很長，聽到就知道附近有
  groan(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const f = 95 + Math.random() * 30;
    this.tone(s, 'sawtooth', f, f * 0.7, 0.9, s.vol * 0.22, Math.min(s.cutoff, 520));
    this.tone(s, 'square', f * 0.5, f * 0.4, 0.8, s.vol * 0.06, Math.min(s.cutoff, 300));
  }

  // 巨熊的吼聲：發現你、要衝過來了（很低、很長）
  roar(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 120, 70, 0.9, s.vol * 0.4, Math.min(s.cutoff, 700));
    this.tone(s, 'square', 60, 45, 0.8, s.vol * 0.15, Math.min(s.cutoff, 400));
    this.burst({ ...s, vol: s.vol * 0.25 }, 0.7, 0.05, Math.min(s.cutoff, 900));
  }

  // 巨熊撞上牆：悶悶的一聲
  thud(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 30);
    if (!s) return;
    this.tone(s, 'sine', 90, 35, 0.4, s.vol * 0.7, 500);
    this.burst({ ...s, vol: s.vol * 0.4 }, 0.25, 0.003, Math.min(s.cutoff, 1200));
  }

  // 霧中人的尖嘯：發現你、要撲過來了
  shriek(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 780, 1500, 0.55, s.vol * 0.25, Math.min(s.cutoff, 5000));
    this.tone(s, 'triangle', 1180, 1900, 0.5, s.vol * 0.18, Math.min(s.cutoff, 7000));
    this.burst({ ...s, vol: s.vol * 0.25 }, 0.5, 0.05, Math.min(s.cutoff, 4000));
  }

  // 撲過來之前的一聲低吼（很近才聽得到）：聽到就要閃
  lunge(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 12);
    if (!s) return;
    if (ev.beast === 'dog') this.tone(s, 'sawtooth', 160, 120, 0.2, s.vol * 0.3, 900);
    else if (ev.beast === 'mistman') this.tone(s, 'sawtooth', 300, 600, 0.25, s.vol * 0.3, 3000);
    else this.tone(s, 'sawtooth', 110, 80, 0.35, s.vol * 0.3, 600);
  }

  // 咬下去（沒咬到就是一聲空咬）
  bite(world, ev, p) {
    const s = this.spatial(world, ev.x, ev.y, p, 10);
    if (!s) return;
    this.burst({ ...s, vol: s.vol * (ev.hit ? 0.4 : 0.25) }, 0.05, 0.001, Math.min(s.cutoff, 2200));
    if (!ev.hit) this.tone(s, 'square', 900, 700, 0.03, s.vol * 0.12, 3000);
  }

  // 火車汽笛：全圖都聽得到（遠的比較小聲、比較悶）
  whistle(world, ev, p) {
    const d = Math.hypot(ev.x - p.x, ev.y - p.y);
    const s = { vol: Math.max(0.06, 0.3 * (1 - d / 300)), pan: Math.max(-1, Math.min(1, ((ev.x - p.x) / Math.max(d, 1.5)) * 0.95)) };
    this.tone(s, 'triangle', 620, 600, 1.4, s.vol, d < 60 ? 5000 : 1500);
    this.tone(s, 'triangle', 780, 760, 1.4, s.vol * 0.7, d < 60 ? 5000 : 1500);
  }

  // 發電機運轉的低鳴
  hum(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 58, 56, 1.9, s.vol * 0.12, 400);
  }

  // 砍中肉的悶響
  chop() {
    this.tone({ pan: 0 }, 'sine', 150, 55, 0.12, 0.35, 900);
    this.burst({ vol: 0.25, pan: 0, cutoff: 700 }, 0.08, 0.002);
  }

  // 腳步聲：別人的腳步要聽得清楚（方向、遠近），跑步比走路大聲很多；地面不同聲音也不同
  step(world, n, p) {
    const own = n.sourceId === p.id;
    let s;
    if (own) {
      s = { vol: 0.07 * Math.min(1.6, n.radius / 8), pan: 0, cutoff: 1800 };
    } else {
      s = this.spatial(world, n.x, n.y, p, n.radius);
      if (!s) return;
      s.vol *= Math.max(0.5, Math.min(1.3, (n.base ?? n.radius) / 12)) * 0.85;
    }
    this.footstep(s, world.map.getFloor(Math.floor(n.x), Math.floor(n.y)));
  }

  footstep(s, floor) {
    const c = (max) => Math.min(s.cutoff, max);
    switch (floor) {
      case F.GRAVEL:
      case F.RAIL:
        // 碎石：沙沙兩聲
        this.burst({ ...s, vol: s.vol * 0.8 }, 0.05, 0.002, c(4500));
        setTimeout(() => this.burst({ ...s, vol: s.vol * 0.5 }, 0.04, 0.002, c(3500)), 35);
        break;
      case F.WOOD:
      case F.PLANK:
        // 木頭：比較空的「咚」
        this.tone(s, 'sine', 170, 90, 0.08, s.vol * 0.7, 900);
        this.burst({ ...s, vol: s.vol * 0.4 }, 0.05, 0.003, c(1500));
        break;
      case F.WATER:
        // 踩水：比較長的嘩啦聲
        this.burst({ ...s, vol: s.vol * 0.9 }, 0.14, 0.01, c(3000));
        break;
      case F.CONCRETE:
      case F.ASPHALT:
        // 水泥：短而清脆
        this.burst({ ...s, vol: s.vol * 0.7 }, 0.035, 0.001, c(5000));
        this.tone(s, 'sine', 120, 70, 0.05, s.vol * 0.4, 700);
        break;
      default:
        // 草地、泥土：悶悶的
        this.burst({ ...s, vol: s.vol * 0.8 }, 0.08, 0.006, c(1200));
        this.tone(s, 'sine', 90, 55, 0.07, s.vol * 0.5, 400);
    }
  }

  door(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 210, 150, 0.3, s.vol * 0.12, 1200);
    this.burst({ ...s, vol: s.vol * 0.3 }, 0.12, 0.005, 900);
  }

  shout(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sawtooth', 240, 170, 0.35, s.vol * 0.18, 900);
  }

  click(vol) {
    this.burst({ vol, pan: 0, cutoff: 5000 }, 0.03, 0.001);
  }

  reload() {
    this.click(0.2);
    setTimeout(() => this.click(0.25), 350);
  }

  // 換彈完成：槍機歸位的「喀－嚓」，比開始換彈的聲音清楚
  racked() {
    this.burst({ vol: 0.3, pan: 0, cutoff: 3500 }, 0.04, 0.001);
    this.tone({ pan: 0 }, 'square', 900, 600, 0.03, 0.05, 3000);
    setTimeout(() => {
      this.burst({ vol: 0.42, pan: 0, cutoff: 6000 }, 0.05, 0.001);
      this.tone({ pan: 0 }, 'square', 1500, 1100, 0.035, 0.06, 5000);
    }, 110);
  }

  // 聽到別人在換彈：這是反擊的好機會
  remoteReload(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    const q = { ...s, vol: s.vol * 0.3 };
    this.burst(q, 0.03, 0.001, Math.min(q.cutoff, 5000));
    setTimeout(() => this.burst(q, 0.03, 0.001, Math.min(q.cutoff, 5000)), 350);
  }

  // 有人倒地：低沉的一聲悶響
  thud(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.tone(s, 'sine', 90, 45, 0.18, s.vol * 0.35, Math.min(s.cutoff, 900));
    this.burst({ ...s, vol: s.vol * 0.15 }, 0.08, 0.01, Math.min(s.cutoff, 700));
  }

  impact(world, n, p) {
    const s = this.spatial(world, n.x, n.y, p, n.radius);
    if (!s) return;
    this.burst({ ...s, vol: s.vol * 0.35 }, 0.05, 0.001, Math.min(s.cutoff, 3000));
  }

  // 搜到東西：稀有度越高，音效越明顯
  reveal(rarity) {
    const s = { pan: 0 };
    const table = { common: [880], uncommon: [880, 1175], rare: [880, 1175, 1480], epic: [784, 1047, 1319, 1568], legendary: [659, 880, 1109, 1319, 1760] };
    const notes = Object.hasOwn(table, rarity) ? table[rarity] : table.common;
    const vol = rarity === 'common' ? 0.03 : 0.06;
    notes.forEach((f, i) => setTimeout(() => this.tone(s, 'triangle', f, f, rarity === 'legendary' ? 0.5 : 0.18, vol, 6000), i * 70));
  }

  hitConfirm(head) {
    const s = { pan: 0 };
    this.tone(s, 'square', head ? 2600 : 1700, head ? 2000 : 1500, 0.05, 0.08, 6000);
    if (head) setTimeout(() => this.tone(s, 'triangle', 3200, 3000, 0.12, 0.08, 8000), 40);
  }

  hurt(k = 1) {
    const s = { vol: 0.5 * k, pan: 0, cutoff: 700 };
    this.burst(s, 0.18, 0.003);
    this.tone(s, 'sine', 110, 50, 0.2, 0.4 * k, 400);
  }
}
