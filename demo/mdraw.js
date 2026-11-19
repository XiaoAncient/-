// 近戰手感 Demo 的畫面：用遊戲本身的角色圖、武器圖（src/render/sprites.js），解析度、格子大小也跟遊戲一樣（640 × 360、1 格 16 像素）
import { buildSprites } from '/src/render/sprites.js';
import { WEAPONS, ZTYPES, MELEE, CLASSES, clsOf } from './mdata.js';
import { ease, easeOf } from './msim.js';

export const TILE = 16;
export const VW = 640;
export const VH = 360;
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
const hash = (x, y, k) => {
  let n = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
// 平滑的雜訊（地上的泥土一塊一塊自然的形狀）
const vnoise = (x, y, s, k) => {
  const gx = x / s;
  const gy = y / s;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const sm = (t) => t * t * (3 - 2 * t);
  const u = sm(gx - x0);
  const v = sm(gy - y0);
  const a = hash(x0, y0, k);
  const b = hash(x0 + 1, y0, k);
  const c = hash(x0, y0 + 1, k);
  const d = hash(x0 + 1, y0 + 1, k);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const dirtAt = (x, y, k) => vnoise(x, y, 6, k) * 0.7 + vnoise(x, y, 2.5, k + 1) * 0.3 > 0.6;
const BLOOD = [[150, 20, 18], [118, 12, 12], [170, 30, 24]];
const FONT = '11px Cubic, monospace';

export class Draw {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.S = buildSprites();
    this.whites = new Map();
    this.frameNo = 0;
    this.reset(null);
  }

  reset(world) {
    this.world = world;
    this.particles = [];
    this.trails = [];
    this.rings = [];
    this.numbers = [];
    this.bolts = [];
    this.notes = [];
    this.kick = { x: 0, y: 0 };
    this.trauma = 0;
    this.hurt = 0;
    this.anim = new Map();
    this.flash = new Map();
    this.cam = null;
    this.ox = 0;
    this.oy = 0;
    this.chargeFlash = 0;
    this.poseRot = 0;
    if (world) this.buildGround(world);
  }

  // ---------- 地面（血跡、屍體停下來之後畫進去，不用每一幀重畫） ----------
  buildGround(w) {
    const m = w.map;
    const S = this.S;
    const cv = document.createElement('canvas');
    cv.width = m.W * TILE;
    cv.height = m.H * TILE;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    const car = m.car;
    for (let y = 0; y < m.H; y++) {
      for (let x = 0; x < m.W; x++) {
        let set;
        if (car) {
          const inCar = x > car.x0 && x < car.x1 && y > car.y0 && y < car.y1;
          const near = x >= car.x0 - 1 && x <= car.x1 + 1 && y >= car.y0 - 1 && y <= car.y1 + 1;
          set = inCar ? S.floor[3] : near ? S.floor[2] : y > car.y1 + 4 && y < car.y1 + 7 ? S.floor[4] : dirtAt(x, y, 7) ? S.floor[1] : S.floor[0];
        } else set = dirtAt(x, y, 3) ? S.floor[1] : S.floor[0];
        g.drawImage(set[Math.floor(hash(x, y, 1) * set.length)], x * TILE, y * TILE);
      }
    }
    for (let y = 0; y < m.H; y++) {
      for (let x = 0; x < m.W; x++) {
        const t = m.t[y * m.W + x];
        const px = x * TILE;
        const py = y * TILE;
        if (t === 1) {
          const carWall = car && x >= car.x0 && x <= car.x1 && y >= car.y0 && y <= car.y1;
          g.fillStyle = carWall ? '#3a4047' : '#22252a';
          g.fillRect(px, py, TILE, TILE);
          g.fillStyle = carWall ? '#59616a' : '#33373d';
          g.fillRect(px, py, TILE, 3);
          g.fillStyle = carWall ? '#262a2f' : '#17191c';
          g.fillRect(px, py + TILE - 2, TILE, 2);
        } else if (t === 3) g.drawImage(S.crate, px, py);
      }
    }
    this.ground = cv;
    this.g = g;
  }

  whiteOf(spr) {
    let w = this.whites.get(spr);
    if (!w) {
      w = document.createElement('canvas');
      w.width = spr.width;
      w.height = spr.height;
      const g = w.getContext('2d');
      g.drawImage(spr, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w.width, w.height);
      this.whites.set(spr, w);
    }
    return w;
  }

  // ---------- 事件 → 特效 ----------
  handle(ev, w, tune) {
    const sh = tune.shake;
    const p = w.player;
    switch (ev.type) {
      case 'hit': {
        const heavy = ev.heavy;
        this.flash.set(ev.id, { t: performance.now(), k: heavy ? 1 : 0.85 });
        const n = Math.round((heavy ? 14 : 6) + ev.weight * (heavy ? 4 : 3) + (ev.kill ? 10 : 0));
        if (ev.sound === 'zap') this.sparks(ev.x, ev.y, 10, [160, 220, 255]);
        if (ev.sound === 'fire') this.sparks(ev.x, ev.y, 8, [255, 160, 60]);
        this.blood(ev.x, ev.y, ev.bang, n, 3.5 + ev.weight * 1.2 + (heavy ? 2 : 0), heavy ? 0.45 : 0.6);
        this.decal(ev.x, ev.y, ev.bang, heavy ? 3 : 1);
        const C = CLASSES[ev.cls] ?? CLASSES.medium;
        const k = (heavy ? C.kickHeavy : C.kick) * (ev.kill ? 1.3 : 1) * sh;
        this.kick.x += Math.cos(ev.ang) * k;
        this.kick.y += Math.sin(ev.ang) * k;
        if (C.trauma) this.trauma = Math.min(1, this.trauma + C.trauma * (heavy ? 1.5 : 1) * sh);
        if (C.trauma && heavy) this.dust(ev.x, ev.y, 6, 2.5);
        this.number(ev.x, ev.y, ev.dmg, ev.kill ? [255, 120, 90] : heavy ? [255, 214, 90] : [240, 236, 220], heavy || ev.kill);
        break;
      }
      case 'death':
        if (ev.gib) {
          this.blood(ev.x, ev.y, ev.ang, 26, 7, 0.9);
          for (let i = 0; i < 6; i++) {
            const a = ev.ang + rand(-0.9, 0.9);
            const s = rand(3, 8);
            this.particles.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: 9, drag: 5, spr: this.S.gib[i % this.S.gib.length], rot: rand(0, TAU), vr: rand(-12, 12), bake: true });
          }
        } else if (!ev.fire) this.blood(ev.x, ev.y, ev.ang, 8, 3, 0.8);
        break;
      case 'oldHit': {
        // 遊戲現在的打中效果：閃白、12 滴血往四面八方、一灘血
        this.flash.set(ev.id, { t: performance.now(), k: 0.75 });
        this.burst(ev.x, ev.y, 12, [140, 18, 18], 2.5, 0.45);
        this.decal(ev.x, ev.y, ev.ang, 1, true);
        this.number(ev.x, ev.y, ev.dmg, [240, 236, 220], false);
        break;
      }
      case 'slash':
        this.trails.push({ old: true, x: ev.x, y: ev.y, a0: ev.a, reach: ev.reach, age: 0, life: 0.14 });
        this.kick.x += Math.cos(ev.a) * 1.5 * sh;
        this.kick.y += Math.sin(ev.a) * 1.5 * sh;
        break;
      case 'whoosh': {
        const a = p.act?.a0 ?? p.angle;
        const C = clsOf(WEAPONS[p.weapon]);
        this.kick.x += Math.cos(a) * C.whoosh * (ev.heavy ? 1.4 : 1) * sh;
        this.kick.y += Math.sin(a) * C.whoosh * (ev.heavy ? 1.4 : 1) * sh;
        break;
      }
      case 'strikeEnd': {
        const C = clsOf(ev.w);
        this.trails.push({ ...ev, color: ev.w.color, cls: ev.w.cls, age: 0, life: C.trailLife * (ev.heavy ? 1.4 : 1) });
        break;
      }
      case 'whiff':
        // 重的揮空：腳下一陣灰（被武器帶過去）
        this.dust(ev.x + Math.cos(ev.a0) * 0.4, ev.y + Math.sin(ev.a0) * 0.4, ev.cls === 'massive' ? 10 : 6, 2);
        break;
      case 'slam':
        this.rings.push({ x: ev.x, y: ev.y, r0: 0.3, r1: ev.r + 0.3, age: 0, life: 0.28, c: [230, 220, 200], width: 3 });
        this.dust(ev.x, ev.y, 34, ev.r * 4);
        this.trauma = Math.min(1, this.trauma + 0.45 * sh);
        this.g.fillStyle = 'rgba(30,26,20,0.35)';
        this.g.beginPath();
        this.g.ellipse(ev.x * TILE, ev.y * TILE, ev.r * TILE * 0.55, ev.r * TILE * 0.45, 0, 0, TAU);
        this.g.fill();
        break;
      case 'burst':
        this.rings.push({ x: ev.x, y: ev.y, r0: 0.4, r1: ev.r, age: 0, life: 0.2, c: [150, 215, 255], width: 2, a0: ev.a0, arc: ev.arc });
        for (const [x, y] of ev.to) this.bolts.push({ x0: ev.x, y0: ev.y, x1: x, y1: y, age: 0, life: 0.25 });
        this.sparks(ev.x + Math.cos(ev.a0) * 0.6, ev.y + Math.sin(ev.a0) * 0.6, 16, [170, 225, 255]);
        break;
      case 'shove':
        this.rings.push({ x: ev.x, y: ev.y, r0: 0.6, r1: 1.4, age: 0, life: 0.16, c: [235, 232, 220], width: 2, a0: ev.a0, arc: (150 * Math.PI) / 180 });
        if (ev.n) {
          this.kick.x += Math.cos(ev.a0) * 1.6 * sh;
          this.kick.y += Math.sin(ev.a0) * 1.6 * sh;
        }
        if (ev.weak) this.note(ev.x, ev.y - 1, '沒力，推不太動', [255, 140, 110]);
        break;
      case 'shoveHit':
        this.dust(ev.x, ev.y, 6, 2);
        break;
      case 'charged':
        this.chargeFlash = 1;
        break;
      case 'chargeLost':
        this.note(p.x, p.y - 1.1, '被咬，蓄力散了', [255, 140, 110]);
        break;
      case 'tired':
        this.note(p.x, p.y - 1.1, '沒力了！', [255, 120, 100]);
        break;
      case 'hurt':
        this.hurt = 1;
        this.kick.x -= Math.cos(ev.from) * 2 * sh;
        this.kick.y -= Math.sin(ev.from) * 2 * sh;
        this.flash.set(0, { t: performance.now(), k: 0.6 });
        this.blood(ev.x, ev.y, ev.from + Math.PI, 5, 2.5, 0.8);
        break;
      case 'pdown':
        this.note(p.x, p.y - 1.2, '倒地了（不會死：生命補滿）', [255, 120, 100]);
        break;
      case 'board':
        this.dust(ev.x, ev.y, ev.fix ? 4 : 8, 2.5, [120, 90, 56]);
        break;
      case 'fallOut':
        this.dust(ev.x, ev.y, 8, 2.5);
        break;
      case 'vest':
        this.sparks(ev.x, ev.y, 12, [120, 140, 170]);
        this.note(ev.x, ev.y - 0.9, '防彈衣壞了', [200, 210, 230]);
        break;
      case 'notice':
        this.note(p.x, p.y - 1.2, ev.text, [255, 220, 120], 2.2);
        break;
      default:
        break;
    }
  }

  blood(x, y, ang, n, speed, spread) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() < 0.2 ? rand(0, TAU) : ang + rand(-spread, spread);
      const s = speed * rand(0.35, 1.2);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.22, 0.5), c: BLOOD[i % 3], size: Math.random() < 0.25 ? 2 : 1, drag: 6, bake: Math.random() < 0.55 });
    }
  }

  burst(x, y, n, c, speed, life) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = speed * rand(0.3, 1.3);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: life * rand(0.6, 1.2), c, size: 1, drag: 6 });
    }
  }

  sparks(x, y, n, c) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = rand(3, 9);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.1, 0.25), c, size: 1, drag: 8, glow: true });
    }
  }

  dust(x, y, n, speed, c = [150, 140, 122]) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = speed * rand(0.4, 1.1);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.3, 0.6), c, size: Math.random() < 0.3 ? 2 : 1, drag: 5 });
    }
  }

  // 地上的血（直接畫進地面）：往噴的方向拉長
  decal(x, y, ang, n, round = false) {
    const g = this.g;
    if (!g) return;
    for (let i = 0; i < n; i++) {
      const d = round ? rand(-0.3, 0.3) : rand(0.15, 0.9);
      const cx = (x + Math.cos(ang) * d) * TILE + (round ? rand(-4, 4) : 0);
      const cy = (y + Math.sin(ang) * d) * TILE + (round ? rand(-4, 4) : 0);
      g.fillStyle = `rgba(${62 + Math.floor(rand(0, 20))},6,6,${rand(0.35, 0.6).toFixed(2)})`;
      g.beginPath();
      g.ellipse(cx, cy, round ? rand(1.5, 3) : rand(2, 4.5), rand(1, 2), ang, 0, TAU);
      g.fill();
    }
  }

  number(x, y, dmg, c, big) {
    this.numbers.push({ x: x + rand(-0.25, 0.25), y: y - 0.55, text: String(dmg), c, age: 0, life: big ? 1.0 : 0.75, big });
  }

  note(x, y, text, c, life = 1.2) {
    if (this.notes.some((n) => n.text === text && n.age < 0.6)) return;
    this.notes.push({ x, y, text, c, age: 0, life });
  }

  update(dt) {
    const cap = (list, n) => {
      if (list.length > n) list.splice(0, list.length - n);
    };
    cap(this.particles, 900);
    cap(this.numbers, 30);
    cap(this.trails, 16);
    const g = this.g;
    let k = 0;
    for (const q of this.particles) {
      q.age += dt;
      const f = Math.exp(-(q.drag ?? 6) * dt);
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vx *= f;
      q.vy *= f;
      if (q.spr) q.rot += q.vr * dt * f;
      const done = q.spr ? Math.hypot(q.vx, q.vy) < 0.2 : q.age >= q.life;
      if (done) {
        if (q.bake && g) {
          if (q.spr) {
            g.save();
            g.translate(Math.round(q.x * TILE), Math.round(q.y * TILE));
            g.drawImage(q.spr, -Math.floor(q.spr.width / 2), -Math.floor(q.spr.height / 2));
            g.restore();
          } else {
            g.fillStyle = `rgba(${q.c[0] - 40},${Math.max(0, q.c[1] - 10)},${Math.max(0, q.c[2] - 10)},0.7)`;
            g.fillRect(Math.round(q.x * TILE), Math.round(q.y * TILE), q.size, q.size);
          }
        }
        continue;
      }
      this.particles[k++] = q;
    }
    this.particles.length = k;
    const age = (list) => {
      let j = 0;
      for (const it of list) {
        it.age += dt;
        if (it.age < it.life) list[j++] = it;
      }
      list.length = j;
    };
    age(this.trails);
    age(this.rings);
    age(this.numbers);
    age(this.bolts);
    age(this.notes);
    const d = Math.exp(-18 * dt);
    this.kick.x *= d;
    this.kick.y *= d;
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    this.hurt = Math.max(0, this.hurt - dt * 2.5);
    this.chargeFlash = Math.max(0, this.chargeFlash - dt * 4);
  }

  // ---------- 一幀 ----------
  frame(w, dt, st, mouse) {
    this.frameNo++;
    this.update(dt);
    const ctx = this.ctx;
    const p = w.player;
    const m = w.map;
    const MW = m.W * TILE;
    const MH = m.H * TILE;
    // 鏡頭：跟著玩家，稍微往滑鼠那邊看
    const lookX = mouse.inside ? (mouse.cx - VW / 2) * 0.12 : 0;
    const lookY = mouse.inside ? (mouse.cy - VH / 2) * 0.12 : 0;
    const tx = p.x * TILE - VW / 2 + lookX;
    const ty = p.y * TILE - VH / 2 + lookY;
    if (!this.cam) this.cam = { x: tx, y: ty };
    const f = 1 - Math.exp(-10 * dt);
    this.cam.x += (tx - this.cam.x) * f;
    this.cam.y += (ty - this.cam.y) * f;
    const cx = MW <= VW ? (MW - VW) / 2 : clamp(this.cam.x, 0, MW - VW);
    const cy = MH <= VH ? (MH - VH) / 2 : clamp(this.cam.y, 0, MH - VH);
    const tr = this.trauma * this.trauma * 6;
    this.ox = Math.round(cx - this.kick.x + rand(-tr, tr));
    this.oy = Math.round(cy - this.kick.y + rand(-tr, tr));
    const ox = this.ox;
    const oy = this.oy;

    ctx.fillStyle = '#0b0c0e';
    ctx.fillRect(0, 0, VW, VH);
    ctx.drawImage(this.ground, -ox, -oy);
    for (const wd of m.windows) this.drawWindow(wd, ox, oy);
    // 屍體：滑動中的畫出來，停下來就畫進地面
    for (const c of w.corpses) {
      if (c.settled && !c.baked) {
        this.bakeCorpse(c);
        c.baked = true;
        continue;
      }
      if (!c.baked) this.drawCorpse(c, -ox, -oy, this.ctx);
    }
    // 倒在地上的殭屍、站著的殭屍、玩家
    for (const z of w.zombies) if (z.down > 0) this.drawZombie(w, z, ox, oy);
    for (const z of w.zombies) if (!(z.down > 0)) this.drawZombie(w, z, ox, oy);
    if (!p.dead) this.drawPlayer(w, st, ox, oy, dt);
    this.drawTrails(w, ox, oy);
    this.drawParticles(ox, oy);
    this.drawRings(ox, oy);
    this.drawBolts(ox, oy);
    if (!p.dead) this.drawPlayerUi(w, st, ox, oy);
    this.drawNumbers(ox, oy);
    if (this.hurt > 0) {
      const gr = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.85);
      gr.addColorStop(0, 'rgba(160,0,0,0)');
      gr.addColorStop(1, `rgba(160,0,0,${(0.45 * this.hurt).toFixed(3)})`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, VW, VH);
    }
    this.drawHud(w, st);
    if (mouse.inside) this.drawCrosshair(mouse.cx, mouse.cy);
  }

  drawWindow(wd, ox, oy) {
    const ctx = this.ctx;
    const x = wd.x * TILE - ox;
    const y = wd.y * TILE - oy;
    ctx.fillStyle = '#121418';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = '#59616a';
    ctx.fillRect(x, y, 2, TILE);
    ctx.fillRect(x + TILE - 2, y, 2, TILE);
    for (let i = 0; i < wd.boards; i++) {
      ctx.fillStyle = i % 2 ? '#7a5a36' : '#8a6a42';
      ctx.fillRect(x + 2, y + 2 + i * 2, TILE - 4, 2);
      ctx.fillStyle = '#2a1e12';
      ctx.fillRect(x + 3 + ((i * 5) % 9), y + 2 + i * 2, 1, 1);
    }
  }

  drawCorpse(c, dx, dy, g) {
    const S = this.S;
    const x = c.x * TILE + dx;
    const y = c.y * TILE + dy;
    if (c.gib) {
      g.fillStyle = S.bodyColor[c.type] ?? '#4a4f44';
      g.fillRect(Math.round(x + Math.cos(c.a) * 4) - 2, Math.round(y + Math.sin(c.a) * 4) - 1, 4, 3);
      return;
    }
    const body = S.corpse[c.type] ?? S.corpse.zombie;
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.rotate(c.a);
    g.drawImage(body, -(body.cx ?? 13), -(body.cy ?? 13));
    g.restore();
  }

  bakeCorpse(c) {
    const g = this.g;
    g.fillStyle = 'rgba(62,6,6,0.6)';
    g.beginPath();
    g.ellipse(c.x * TILE + Math.cos(c.a) * 4, c.y * TILE + Math.sin(c.a) * 4, rand(5, 8), rand(4, 6), c.a, 0, TAU);
    g.fill();
    this.drawCorpse(c, 0, 0, g);
  }

  animOf(e) {
    let s = this.anim.get(e.id);
    if (!s) {
      s = { x: e.x, y: e.y, ph: 0, mv: 0, v: 0, f: -1, moving: false };
      this.anim.set(e.id, s);
    }
    if (s.f !== this.frameNo) {
      const d = Math.hypot(e.x - s.x, e.y - s.y) * TILE;
      if (d < TILE * 1.5) {
        s.ph += d * 0.32;
        s.v += (d - s.v) * 0.3;
        if (d > 0.02) s.mv = Math.atan2(e.y - s.y, e.x - s.x);
      }
      s.x = e.x;
      s.y = e.y;
      s.f = this.frameNo;
      s.moving = s.v > 0.12;
    }
    return s;
  }

  drawFeet(x, y, s, scale = 1) {
    const ctx = this.ctx;
    const stride = Math.sin(s.ph) * 7 * scale;
    const c = Math.cos(s.mv);
    const sn = Math.sin(s.mv);
    for (const k of [-1, 1]) {
      const side = 2 * k * scale;
      const bx = x - sn * side;
      const by = y + c * side;
      const fx = bx + c * stride * k;
      const fy = by + sn * stride * k;
      ctx.strokeStyle = '#25231b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.fillStyle = '#121009';
      ctx.fillRect(Math.round(fx - 1.5), Math.round(fy - 1.5), 3, 3);
    }
  }

  flashOf(id) {
    const f = this.flash.get(id);
    if (!f) return 0;
    const v = Math.max(0, 1 - (performance.now() - f.t) / 130) * f.k;
    if (v <= 0) this.flash.delete(id);
    return v;
  }

  drawSprite(spr, x, y, angle, scale, flash) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(angle);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.drawImage(spr, -(spr.cx ?? 10), -(spr.cy ?? 10));
    if (flash > 0) {
      ctx.globalAlpha = flash;
      ctx.drawImage(this.whiteOf(spr), -(spr.cx ?? 10), -(spr.cy ?? 10));
    }
    ctx.restore();
  }

  drawZombie(w, z, ox, oy) {
    const S = this.S;
    const ctx = this.ctx;
    const type = z.type === 'armored' && z.vest <= 0 ? 'armoredBare' : z.type;
    let x = z.x * TILE - ox;
    let y = z.y * TILE - oy;
    const fl = this.flashOf(z.id);
    const big = type === 'tank';
    if (z.down > 0) {
      // 被打倒在地：躺著，偶爾抽一下
      const spr = S.corpse[type] ?? S.corpse.zombie;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.rotate(z.downA + Math.sin(this.frameNo * 0.6 + z.id) * 0.03);
      ctx.drawImage(spr, -(spr.cx ?? 13), -(spr.cy ?? 13));
      ctx.globalAlpha = Math.max(0.22, fl); // 比屍體亮一點（還活著）
      ctx.drawImage(this.whiteOf(spr), -(spr.cx ?? 13), -(spr.cy ?? 13));
      ctx.restore();
      // 頭上轉圈的星星：被打昏了，等一下會爬起來
      const hx = x + Math.cos(z.downA) * 6;
      const hy = y + Math.sin(z.downA) * 6 - 5;
      for (let i = 0; i < 3; i++) {
        const a = this.frameNo * 0.15 + (i * TAU) / 3;
        ctx.fillStyle = i ? '#f0d860' : '#fff4b0';
        ctx.fillRect(Math.round(hx + Math.cos(a) * 5), Math.round(hy + Math.sin(a) * 2), 1, 1);
      }
      return;
    }
    const s = this.animOf(z);
    const frames = S.beast[type] ?? S.beast.zombie;
    const spr = frames[s.moving ? (Math.floor(this.frameNo / 7) + z.id) % frames.length : 0];
    let ang = z.angle;
    let scale = 1;
    // 咬：準備時往後縮、撲下去往前衝
    if (z.bite) {
      const Z = ZTYPES[z.type];
      const t = z.bite.t;
      let lunge;
      if (t < Z.windup) lunge = -2 * (t / Z.windup);
      else {
        const k = (t - Z.windup) / 0.08;
        lunge = k < 1 ? -2 + 7 * k : 5 * Math.max(0, 1 - (t - Z.windup - 0.08) / Math.max(0.01, Z.recover * 0.6));
      }
      x += Math.cos(ang) * lunge;
      y += Math.sin(ang) * lunge;
    }
    // 被打中：往後仰、往被打的方向退一點（打斷）
    if (z.flinch > 0 && z.flinchMax > 0) {
      const k = clamp(z.flinch / z.flinchMax, 0, 1);
      ang += (z.hitSide || 1) * 0.38 * k;
      x += Math.cos(z.hitAng) * 2.5 * k;
      y += Math.sin(z.hitAng) * 2.5 * k;
    }
    if (z.up > 0) scale = 0.86 + 0.14 * (1 - z.up / 0.45); // 爬起來
    if (z.stun > 0) {
      x += rand(-0.7, 0.7);
      y += rand(-0.7, 0.7);
    }
    ctx.drawImage(S.charShadow, Math.round(x) - 6, Math.round(y) - 3);
    if (s.moving && z.zstate !== 'climb') this.drawFeet(Math.round(x), Math.round(y), s, big ? 1.3 : 1);
    this.drawSprite(spr, x, y, ang, scale, fl);
    if (z.burn > 0) this.drawFire(x, y);
    if (z.stun > 0 && this.frameNo % 3 === 0) this.drawZap(x, y);
  }

  drawFire(x, y) {
    if (Math.random() < 0.5) this.particles.push({ x: (x + this.ox) / TILE + rand(-0.2, 0.2), y: (y + this.oy) / TILE + rand(-0.2, 0.2), vx: rand(-0.4, 0.4), vy: rand(-1.2, -0.4), age: 0, life: rand(0.2, 0.4), c: Math.random() < 0.5 ? [255, 160, 50] : [255, 220, 90], size: 1, drag: 2, glow: true });
  }

  drawZap(x, y) {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(170,225,255,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    let px = x + rand(-6, 6);
    let py = y + rand(-6, 6);
    ctx.moveTo(px, py);
    for (let i = 0; i < 3; i++) {
      px += rand(-4, 4);
      py += rand(-4, 4);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // 玩家的動作：揮刀（左右交替）、戳、劈、砸地、轉一圈、放電、推、蓄力
  pose(w, p, dt) {
    const a = p.act;
    const h = p.hold;
    let base = p.angle;
    let rot = 0;
    let fwd = 0;
    let scale = 1;
    let jx = 0;
    let jy = 0;
    let snap = false;
    if (w.opts.feel === 'old') {
      // 遊戲現在的 swingAngle：整個人往後轉、0.07 秒轉到另一邊、再慢慢轉回來
      if (a) {
        const def = a.w;
        if (a.t < def.windup) rot = -0.9 * (a.t / def.windup);
        else {
          const k = (a.t - def.windup) / 0.07;
          if (k < 1) rot = -0.9 + 1.7 * k;
          else rot = 0.8 * (1 - Math.min(1, (a.t - def.windup - 0.07) / Math.max(0.01, def.recover - 0.07)));
        }
      }
      return { base, rot, fwd, scale, jx, jy };
    }
    if (a && a.kind === 'attack') {
      const C = clsOf(a.w);
      const wk = clamp(a.t / Math.max(0.01, a.windup), 0, 1);
      const sk = a.struck ? easeOf(a.ez, a.k) : 0;
      const rk = a.done ? clamp((a.t - a.windup - a.strike) / Math.max(0.01, a.recover), 0, 1) : 0;
      const free = a.done && C.aimFree < 1 && rk >= C.aimFree; // 輕的：收招到一半就可以轉身
      base = a.struck && !free ? a.a0 : p.angle;
      snap = a.struck && !a.done;
      if (a.type === 'sweep') {
        const half = a.arc / 2;
        const from = -(half + C.pull);
        const to = half + C.over;
        if (!a.struck) {
          const k = a.heavy ? 1 : ease(wk);
          rot = from * k;
          fwd = -1.5 * k * (C.pull / 0.22);
        } else if (!a.done) {
          rot = from + (to - from) * sk;
          fwd = 1.5;
        } else {
          const k = rk < C.hold ? 0 : easeInOut((rk - C.hold) / (1 - C.hold));
          rot = to * (1 - k);
          fwd = 1.5 * (1 - k) + (a.whiff ? 2.5 * Math.sin(Math.min(1, rk * 2) * Math.PI) : 0);
        }
        rot *= a.dir;
      } else if (a.type === 'spin') {
        if (!a.struck) rot = -0.5 * a.dir;
        else if (!a.done) rot = a.dir * (-0.5 + (TAU + 0.5) * sk);
      } else if (a.type === 'thrust') {
        if (!a.struck) fwd = -4 * (a.heavy ? 1 : ease(wk));
        else if (!a.done) fwd = -4 + 10 * sk;
        else fwd = 6 * (1 - easeInOut(rk));
      } else if (a.type === 'chop' || a.type === 'slam') {
        const big = a.type === 'slam' ? 1.2 : 1.13;
        if (!a.struck) {
          const k = a.heavy ? 1 : ease(wk);
          scale = 1 + (big - 1) * k;
          fwd = -2.5 * k;
          rot = -a.dir * 0.3 * k;
        } else if (!a.done) {
          const k = sk;
          scale = big - (big - 0.94) * k;
          fwd = -2.5 + 8 * k;
          rot = a.dir * (-0.3 + 0.4 * k);
        } else {
          const k = rk < C.hold ? 0 : easeInOut((rk - C.hold) / (1 - C.hold));
          scale = 0.94 + 0.06 * k;
          fwd = 5.5 * (1 - k) + (a.whiff ? 2 : 0) * (1 - k);
          rot = a.dir * 0.1 * (1 - k);
        }
      } else if (a.type === 'burst') {
        if (!a.struck) {
          fwd = -1.5;
          jx = rand(-0.6, 0.6);
        } else fwd = a.done ? 3 * (1 - easeInOut(rk)) : 3;
      }
    } else if (a && a.kind === 'shove') {
      base = a.a0;
      if (!a.struck) fwd = -1.5 * clamp(a.t / a.windup, 0, 1);
      else {
        const k = clamp((a.t - a.windup) / (a.strike + a.recover), 0, 1);
        fwd = k < 0.25 ? -1.5 + 6.5 * (k / 0.25) : 5 * (1 - easeInOut((k - 0.25) / 0.75));
      }
      snap = true;
    } else if (h && h.charging) {
      // 蓄力：舉著（重擊的準備姿勢），蓄滿了在抖
      const wpn = WEAPONS[p.weapon];
      const H = wpn.heavy;
      const k = ease(clamp(h.t / Math.max(wpn.windup, MELEE.tap), 0, 1));
      const half = ((H.arc ?? wpn.arc) * Math.PI) / 360;
      const dir = p.swingDir;
      const C = clsOf(wpn);
      if (H.kind === 'sweep') {
        rot = -dir * (half + C.pull) * k;
        fwd = -1.5 * k * (C.pull / 0.22);
      } else if (H.kind === 'spin') rot = -0.5 * dir * k;
      else if (H.kind === 'thrust') fwd = -4 * k;
      else if (H.kind === 'chop' || H.kind === 'slam') {
        scale = 1 + (H.kind === 'slam' ? 0.2 : 0.13) * k;
        fwd = -2.5 * k;
        rot = -dir * 0.3 * k;
      } else fwd = -1.5 * k;
      if (h.full) {
        jx = rand(-0.5, 0.5);
        jy = rand(-0.5, 0.5);
      }
    }
    // 不是在揮的時候：動作平滑一點（蓄力、收招接得起來）
    if (snap) this.poseRot = rot;
    else this.poseRot += (rot - this.poseRot) * (1 - Math.exp(-28 * dt));
    return { base, rot: this.poseRot, fwd, scale, jx, jy };
  }

  drawPlayer(w, st, ox, oy, dt) {
    const p = w.player;
    const S = this.S;
    const wpn = WEAPONS[p.weapon];
    const spr = S.soldier.pc0[wpn.art] ?? S.soldier.pc0.unarmed;
    const ps = this.pose(w, p, dt);
    const x = p.x * TILE - ox + Math.cos(ps.base) * ps.fwd + ps.jx;
    const y = p.y * TILE - oy + Math.sin(ps.base) * ps.fwd + ps.jy;
    const s = this.animOf(p);
    this.ctx.drawImage(S.charShadow, Math.round(p.x * TILE - ox) - 6, Math.round(p.y * TILE - oy) - 3);
    if (s.moving) this.drawFeet(Math.round(p.x * TILE - ox), Math.round(p.y * TILE - oy), s);
    this.drawSprite(spr, x, y, ps.base + ps.rot, ps.scale, this.flashOf(0));
    if (wpn.art === 'torch' && Math.random() < 0.6) {
      const a = ps.base + ps.rot;
      this.particles.push({ x: (x + ox + Math.cos(a) * 11) / TILE, y: (y + oy + Math.sin(a) * 11) / TILE, vx: rand(-0.3, 0.3), vy: rand(-0.9, -0.3), age: 0, life: rand(0.15, 0.3), c: [255, 180, 70], size: 1, drag: 2, glow: true });
    }
  }

  // ---------- 刀光 ----------
  drawTrails(w, ox, oy) {
    const ctx = this.ctx;
    const p = w.player;
    const px = p.x * TILE - ox;
    const py = p.y * TILE - oy;
    for (const t of this.trails) {
      const fade = 1 - t.age / t.life;
      if (t.old) {
        // 遊戲現在的刀光：一條細細的白弧
        const k = t.age / t.life;
        ctx.strokeStyle = `rgba(235,235,225,${(0.6 * (1 - k)).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(t.x * TILE - ox, t.y * TILE - oy, t.reach * TILE * 0.85, t.a0 - 0.8 + k * 0.4, t.a0 + 0.6 + k * 0.4);
        ctx.stroke();
        continue;
      }
      this.drawSmear(px, py, t, clamp(t.age / t.life, 0, 1), 1, fade, true); // 尾巴慢慢追上來、變淡
    }
    const a = p.act;
    if (a && a.kind === 'attack' && a.struck && !a.done && w.opts.feel !== 'old') this.drawSmear(px, py, { kind: a.type, heavy: a.heavy, a0: a.a0, dir: a.dir, arc: a.arc, reach: a.reach, color: a.w.color, w: a.w, cls: a.w.cls, ez: a.ez }, 0, a.k, 1);
  }

  // 刀光：k0～k1 是刀劃過的那一段（越新越亮）
  // fading：揮完之後慢慢消失的那一段（k0 是尾巴追上來的進度，照時間算）
  drawSmear(px, py, t, k0, k1, alpha, fading = false) {
    const ctx = this.ctx;
    const c = t.color;
    const C = CLASSES[t.cls] ?? CLASSES.medium;
    const R = t.reach * TILE + (t.heavy ? 2 : 1);
    const ez = (k) => (fading ? ease(k) : easeOf(t.ez, k));
    if (t.kind === 'sweep' || t.kind === 'spin') {
      const spin = t.kind === 'spin';
      const span = spin ? TAU : t.arc;
      const start = spin ? 0 : -t.arc / 2;
      const b0 = start + span * ez(k0);
      const b1 = start + span * (fading ? 1 : ez(k1));
      if (b1 - b0 < 0.02) return;
      const rIn = R * Math.max(0.22, C.trail - (t.heavy ? 0.12 : 0));
      const segs = clamp(Math.ceil((b1 - b0) / 0.09), 3, 60);
      for (let i = 0; i < segs; i++) {
        const f0 = b0 + ((b1 - b0) * i) / segs;
        const f1 = b0 + ((b1 - b0) * (i + 1)) / segs + 0.01;
        const k = (i + 1) / segs;
        const A0 = t.a0 + t.dir * f0;
        const A1 = t.a0 + t.dir * f1;
        ctx.fillStyle = rgba(c, alpha * (t.heavy ? 0.8 : 0.6) * k ** 1.1);
        ctx.beginPath();
        ctx.arc(px, py, R, A0, A1, t.dir < 0);
        ctx.arc(px, py, rIn, A1, A0, t.dir > 0);
        ctx.closePath();
        ctx.fill();
        // 外緣一條亮線（刀尖劃過的路）
        ctx.strokeStyle = rgba([255, 255, 250], alpha * (t.heavy ? 0.95 : 0.75) * k ** 1.4);
        ctx.lineWidth = t.heavy ? 2 : 1;
        ctx.beginPath();
        ctx.arc(px, py, R - (t.heavy ? 1 : 0.5), A0, A1, t.dir < 0);
        ctx.stroke();
      }
      const A = t.a0 + t.dir * b1;
      ctx.strokeStyle = rgba([255, 255, 255], alpha * 0.85);
      ctx.lineWidth = t.heavy ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(A) * rIn, py + Math.sin(A) * rIn);
      ctx.lineTo(px + Math.cos(A) * R, py + Math.sin(A) * R);
      ctx.stroke();
      return;
    }
    if (t.kind === 'thrust') {
      const r0 = 5;
      const r1 = t.reach * TILE * (0.35 + 0.65 * (fading ? 1 : ez(k1)));
      const ca = Math.cos(t.a0);
      const sa = Math.sin(t.a0);
      ctx.strokeStyle = rgba(c, alpha * (t.heavy ? 0.45 : 0.3));
      ctx.lineWidth = t.heavy ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(px + ca * r0, py + sa * r0);
      ctx.lineTo(px + ca * r1, py + sa * r1);
      ctx.stroke();
      ctx.strokeStyle = rgba([255, 255, 255], alpha * 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + ca * (r0 + (r1 - r0) * 0.4), py + sa * (r0 + (r1 - r0) * 0.4));
      ctx.lineTo(px + ca * r1, py + sa * r1);
      ctx.stroke();
      ctx.fillStyle = rgba([255, 255, 255], alpha);
      ctx.fillRect(Math.round(px + ca * r1) - 1, Math.round(py + sa * r1) - 1, 2, 2);
      return;
    }
    if (t.kind === 'chop' || t.kind === 'slam') {
      const half = t.kind === 'slam' ? 0.3 : 0.2;
      const rIn = R * 0.25;
      const reachK = 0.3 + 0.7 * (fading ? 1 : ez(k1));
      ctx.fillStyle = rgba(c, alpha * 0.5);
      ctx.beginPath();
      ctx.arc(px, py, R * reachK, t.a0 - half, t.a0 + half);
      ctx.arc(px, py, rIn, t.a0 + half, t.a0 - half, true);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba([255, 255, 255], alpha * 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(t.a0) * rIn, py + Math.sin(t.a0) * rIn);
      ctx.lineTo(px + Math.cos(t.a0) * R * reachK, py + Math.sin(t.a0) * R * reachK);
      ctx.stroke();
      return;
    }
    if (t.kind === 'burst') {
      const r = (t.w?.heavy?.radius ?? 1.8) * TILE + 5;
      ctx.fillStyle = rgba(c, alpha * 0.25);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, r * (0.4 + 0.6 * (fading ? 1 : ez(k1))), t.a0 - t.arc / 2, t.a0 + t.arc / 2);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawParticles(ox, oy) {
    const ctx = this.ctx;
    for (const q of this.particles) {
      if (q.spr) {
        ctx.save();
        ctx.translate(Math.round(q.x * TILE - ox), Math.round(q.y * TILE - oy));
        ctx.rotate(q.rot);
        ctx.drawImage(q.spr, -Math.floor(q.spr.width / 2), -Math.floor(q.spr.height / 2));
        ctx.restore();
        continue;
      }
      const a = 1 - q.age / q.life;
      ctx.fillStyle = rgba(q.c, q.glow ? a : Math.min(1, a * 1.4));
      ctx.fillRect(Math.round(q.x * TILE - ox), Math.round(q.y * TILE - oy), q.size, q.size);
    }
  }

  drawRings(ox, oy) {
    const ctx = this.ctx;
    for (const r of this.rings) {
      const k = r.age / r.life;
      const rad = (r.r0 + (r.r1 - r.r0) * ease(k)) * TILE;
      ctx.strokeStyle = rgba(r.c, 0.8 * (1 - k));
      ctx.lineWidth = r.width;
      ctx.beginPath();
      if (r.arc) ctx.arc(r.x * TILE - ox, r.y * TILE - oy, rad, r.a0 - r.arc / 2, r.a0 + r.arc / 2);
      else ctx.arc(r.x * TILE - ox, r.y * TILE - oy, rad, 0, TAU);
      ctx.stroke();
    }
  }

  drawBolts(ox, oy) {
    const ctx = this.ctx;
    for (const b of this.bolts) {
      const k = b.age / b.life;
      ctx.strokeStyle = `rgba(190,228,255,${(1 - k).toFixed(3)})`;
      ctx.lineWidth = k < 0.3 ? 2 : 1;
      ctx.beginPath();
      const n = 5;
      for (let i = 0; i <= n; i++) {
        const x = (b.x0 + ((b.x1 - b.x0) * i) / n) * TILE - ox + (i && i < n ? rand(-4, 4) : 0);
        const y = (b.y0 + ((b.y1 - b.y0) * i) / n) * TILE - oy + (i && i < n ? rand(-4, 4) : 0);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  }

  drawNumbers(ox, oy) {
    const ctx = this.ctx;
    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const n of this.numbers) {
      const k = n.age / n.life;
      const x = Math.round(n.x * TILE - ox);
      const y = Math.round(n.y * TILE - oy - 12 * ease(Math.min(1, k * 1.5)));
      ctx.fillStyle = `rgba(0,0,0,${(0.8 * (1 - k)).toFixed(3)})`;
      ctx.fillText(n.text, x + 1, y + 1);
      ctx.fillStyle = rgba(n.c, 1 - k * k);
      ctx.fillText(n.text, x, y);
    }
    for (const n of this.notes) {
      const k = n.age / n.life;
      const x = Math.round(n.x * TILE - ox);
      const y = Math.round(n.y * TILE - oy - 8 * k);
      ctx.fillStyle = `rgba(0,0,0,${(0.8 * (1 - k)).toFixed(3)})`;
      ctx.fillText(n.text, x + 1, y + 1);
      ctx.fillStyle = rgba(n.c, 1 - k * k);
      ctx.fillText(n.text, x, y);
    }
    ctx.textAlign = 'left';
  }

  // 玩家身邊：攻擊範圍的淡弧線（遊戲本來就有）、蓄力圈、腳下的體力條
  drawPlayerUi(w, st, ox, oy) {
    const ctx = this.ctx;
    const p = w.player;
    const wpn = WEAPONS[p.weapon];
    const x = Math.round(p.x * TILE - ox);
    const y = Math.round(p.y * TILE - oy);
    const r = (p.radius + wpn.reach) * TILE;
    const half = (wpn.arc / 2) * (Math.PI / 180);
    const a0 = p.act?.a0 ?? p.angle;
    ctx.strokeStyle = p.act ? 'rgba(235,228,200,0.24)' : 'rgba(235,228,200,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r, a0 - half, a0 + half);
    ctx.stroke();
    if (st.showReach && w.opts.feel !== 'old') {
      const H = wpn.heavy;
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(255,214,90,0.45)';
      ctx.beginPath();
      if (H.kind === 'slam') ctx.arc(x + Math.cos(a0) * H.ahead * TILE, y + Math.sin(a0) * H.ahead * TILE, H.radius * TILE, 0, TAU);
      else if (H.kind === 'spin') ctx.arc(x, y, (p.radius + wpn.reach + (H.reach ?? 0)) * TILE, 0, TAU);
      else if (H.kind === 'burst') ctx.arc(x, y, (p.radius + H.radius) * TILE, a0 - (H.arc * Math.PI) / 360, a0 + (H.arc * Math.PI) / 360);
      else {
        const hh = ((H.arc ?? wpn.arc) * Math.PI) / 360;
        ctx.arc(x, y, (p.radius + wpn.reach + (H.reach ?? 0)) * TILE, a0 - hh, a0 + hh);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (w.opts.feel === 'old') return;
    // 蓄力圈
    const h = p.hold;
    if (h && h.charging) {
      const c = h.c;
      const col = h.blocked ? [255, 110, 90] : h.full ? [255, 214, 90] : [235, 232, 220];
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(col, h.full ? 0.7 + 0.3 * Math.sin(this.frameNo * 0.5) : 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 13, -Math.PI / 2, -Math.PI / 2 + TAU * c);
      ctx.stroke();
      if (h.blocked && c > 0.9) this.note(p.x, p.y - 1.2, '體力不夠重擊', [255, 140, 110], 0.8);
    }
    if (this.chargeFlash > 0) {
      ctx.strokeStyle = rgba([255, 240, 170], this.chargeFlash);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 13 + (1 - this.chargeFlash) * 8, 0, TAU);
      ctx.stroke();
    }
    // 腳下的體力條（沒滿才畫）；白色的小刻度：重擊要花多少
    const max = MELEE.stamina.max;
    if (p.stamina < max - 0.01 || (h && h.charging)) {
      const bw = 18;
      const bx = x - bw / 2;
      const by = y + 12;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
      const blink = p.tired && this.frameNo % 20 < 10;
      ctx.fillStyle = p.tired ? (blink ? '#ff6a50' : '#a83a2a') : '#e8c84a';
      ctx.fillRect(bx, by, Math.round((bw * p.stamina) / max), 2);
      const need = (wpn.cost * MELEE.heavyCost * w.opts.tune.cost) / max;
      if (need > 0 && need <= 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillRect(bx + Math.round(bw * need), by - 1, 1, 4);
      }
    }
  }

  drawHud(w, st) {
    const ctx = this.ctx;
    const p = w.player;
    const wpn = WEAPONS[p.weapon];
    ctx.font = FONT;
    ctx.textBaseline = 'top';
    const text = (s, x, y, c = '#e8e4d8') => {
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillText(s, x + 1, y + 1);
      ctx.fillStyle = c;
      ctx.fillText(s, x, y);
    };
    const old = w.opts.feel === 'old';
    text(old ? '現在的手感（遊戲現在的樣子）' : '新的手感（照武器輕重）', 8, 6, old ? '#f0a060' : '#7af098');
    text(`${wpn.name}（${clsOf(wpn).name}）　回合 ${w.opts.diff}　打死 ${w.kills}`, 8, 20);
    // 左下：生命、體力
    const bar = (label, y, v, max, col) => {
      text(label, 8, y - 2);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(38, y, 102, 7);
      ctx.fillStyle = col;
      ctx.fillRect(39, y + 1, Math.round((100 * clamp(v, 0, max)) / max), 5);
    };
    bar('生命', VH - 34, p.hp, p.maxHp, '#c0392b');
    bar('體力', VH - 20, p.stamina, MELEE.stamina.max, p.tired ? '#ff6a50' : '#e8c84a');
    if (p.tired) text('沒力了：揮得慢、不能重擊', 146, VH - 22, '#ff8a70');
    if (p.downs) text(`倒地 ${p.downs} 次`, 146, VH - 36, '#ff8a70');
    if (p.dead) {
      ctx.textAlign = 'center';
      text('倒下了　按 R 重來', VW / 2, VH / 2 - 6, '#ff8a70');
      ctx.textAlign = 'left';
    }
    if (st.paused) {
      ctx.textAlign = 'center';
      text('暫停（P）', VW / 2, 40, '#e8c84a');
      ctx.textAlign = 'left';
    }
    if (st.slow) text('慢動作', VW - 52, 6, '#e8c84a');
  }

  drawCrosshair(x, y) {
    const ctx = this.ctx;
    const cx = Math.round(x);
    const cy = Math.round(y);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(cx - 4, cy - 1, 9, 3);
    ctx.fillRect(cx - 1, cy - 4, 3, 9);
    ctx.fillStyle = '#e8e4d8';
    ctx.fillRect(cx - 3, cy, 7, 1);
    ctx.fillRect(cx, cy - 3, 1, 7);
  }
}
