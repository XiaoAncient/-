import { drawSmear } from './tmfx.js';
import { TM_CLASSES, feelOf } from '../data/trainmelee.js';
import { VIEW_W, VIEW_H, TILE } from '../config.js';
import { canHear, playerHearMul, QUIET_SHOT } from '../sim/noise.js';

// 畫面特效：槍口火光、火花與血、血跡、聲音漣漪、受擊方向、命中提示。（飛行中的子彈由 renderer 直接畫）
// 只用來「看」，不影響遊戲邏輯，所以這裡可以用 Math.random。

const TAU = Math.PI * 2;
const RIPPLE_RGB = {
  step: [207, 200, 184],
  gun: [240, 160, 64],
  shout: [224, 90, 74],
  door: [201, 168, 112],
  impact: [240, 208, 128],
  reload: [170, 170, 170],
  search: [190, 170, 130],
  swing: [200, 200, 200],
  whistle: [240, 240, 200],
  generator: [240, 200, 80],
  meleeHit: [224, 110, 90],
  explosion: [255, 150, 60],
  smoke: [200, 200, 200],
  // 野獸的叫聲：狗叫、霧屍低吼、霧中人尖嘯
  bark: [224, 120, 70],
  groan: [150, 190, 120],
  shriek: [200, 220, 235],
  roar: [230, 130, 60],
};

// 傷害數字用的 3×5 像素數字
const DIGITS = {
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '.#.', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
};

// 畫一串像素數字（置中），s：放大倍數
export function drawDigits(ctx, text, cx, cy, color, s = 1) {
  const str = String(text);
  const w = str.length * 4 * s - s;
  let x = Math.round(cx - w / 2);
  const y = Math.round(cy - 2.5 * s);
  for (const pass of [0, 1]) {
    ctx.fillStyle = pass ? color : 'rgba(0,0,0,0.85)';
    let xx = x;
    for (const ch of str) {
      const rows = DIGITS[ch];
      if (rows) {
        rows.forEach((row, j) => {
          for (let i = 0; i < 3; i++) {
            if (row[i] !== '#') continue;
            if (pass) ctx.fillRect(xx + i * s, y + j * s, s, s);
            else ctx.fillRect(xx + i * s - 1, y + j * s - 1, s + 2, s + 2); // 黑框
          }
        });
      }
      xx += 4 * s;
    }
  }
}

function rand(a, b) {
  return a + Math.random() * (b - a);
}

export class Effects {
  constructor() {
    this.settings = { gore: true, shake: true, ripples: true, damageNumbers: true };
    this.reset();
  }

  reset() {
    this.flashes = [];
    this.slashes = [];
    this.particles = [];
    this.decals = [];
    this.ripples = [];
    this.hurtArcs = [];
    this.hurtFlash = 0;
    this.marker = null;
    this.kick = { x: 0, y: 0 };
    this.blasts = []; // 爆炸的火光（蓋在黑暗上面，遠處也看得到）
    this.numbers = []; // 跳出來的傷害數字
    this.bolts = []; // 雷電槍的電流（一段一段的折線）
    this.tmTrails = []; // 0.93 火車模式的近戰：揮完的刀光（慢慢消失）
    this.rings = []; // 推的波、砸地的震波、放電的電圈
    this.trauma = 0; // 畫面震（重的打中、砸地）
    this.shake = { x: 0, y: 0 };
  }

  // isVisible(x, y)：那個位置現在在不在玩家視野內
  handle(events, world, isVisible) {
    const p = world.player;
    for (const ev of events) {
      switch (ev.type) {
        case 'barrierBreak':
          this.burst(ev.x, ev.y, 14, [184, 166, 122], 4, 0.6); // 沙包被打爛：沙子噴出來
          break;
        case 'zslam': {
          // 巨屍跺地：一圈往外散的塵土；霧之母尖叫：一圈白色的霧。離得近鏡頭會晃
          const mist = ev.kind === 'mistmother';
          const r = ev.r || 3;
          for (let i = 0; i < 60; i++) {
            const a = (i / 60) * TAU;
            const s = rand(r * 2.2, r * 3);
            this.particles.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.3, 0.45), rgb: mist ? [215, 220, 230] : [150, 135, 110] });
          }
          if (!mist) this.decals.push({ x: ev.x, y: ev.y, r: r * 1.6, a: 0.35, scorch: true });
          const d = Math.hypot(ev.x - p.x, ev.y - p.y);
          if (d < r + 6 && this.settings.shake) {
            const a = rand(0, TAU);
            this.kick.x += Math.cos(a) * 5;
            this.kick.y += Math.sin(a) * 5;
          }
          break;
        }
        case 'zsplit':
          // 縫合怪裂開：一大片血
          this.burst(ev.x, ev.y, 40, [150, 30, 25], 6, 0.6);
          this.decals.push({ x: ev.x, y: ev.y, r: 3, a: 0.7, grow: 8 });
          break;
        case 'zvanish':
          this.burst(ev.x, ev.y, 20, [200, 205, 215], 3, 0.8); // 消失、出現：一陣霧
          break;
        case 'zsummon':
          this.burst(ev.x, ev.y, 22, [160, 100, 220], 5, 0.7); // 喚屍者：紫色的光散開
          break;
        case 'zboss':
          this.burst(ev.x, ev.y, 30, [120, 100, 80], 6, 0.8); // Boss 出場：塵土
          break;
        // 加班回合（彩蛋）：大餅砸下來（餅屑）、K 棒落地（綠色的火花）、高鐵撞到人（塵土、鏡頭晃）
        case 'zotHit': {
          const rgb = ev.k === 'pie' ? [230, 170, 80] : ev.k === 'crash' ? [80, 230, 120] : [200, 190, 170];
          this.burst(ev.x, ev.y, ev.k === 'train' ? 30 : 16, rgb, ev.k === 'train' ? 7 : 4, 0.5);
          const d = Math.hypot(ev.x - p.x, ev.y - p.y);
          if (ev.k === 'train' && d < 10 && this.settings.shake) {
            const a = rand(0, TAU);
            this.kick.x += Math.cos(a) * 6;
            this.kick.y += Math.sin(a) * 6;
          }
          break;
        }
        case 'zotCast':
          if (ev.k === 'turn') this.burst(ev.x, ev.y, 40, [255, 210, 80], 6, 0.9); // 轉正：金色的光
          break;
        case 'zotFine':
          this.burst(ev.x, ev.y, 14, [120, 255, 140], 3, 0.6); // 這個還好吧：回滿血
          break;
        case 'zretreat':
          this.burst(ev.x, ev.y, 10, [200, 205, 215], 2.5, 0.9); // 屍潮結束：退回霧裡
          break;
        case 'zjump':
          this.burst(ev.x, ev.y, 18, [150, 140, 120], 4, 0.6); // 跳屍從天花板掉下來：灰塵
          break;
        case 'zturretHit':
          this.burst(ev.x, ev.y, 6, [255, 220, 130], 4, 0.25); // 機槍塔被打：火花
          break;
        case 'zturretBreak':
          this.burst(ev.x, ev.y, 24, [255, 190, 90], 6, 0.5); // 打壞了：一大把火花、黑煙
          this.burst(ev.x, ev.y, 16, [60, 60, 60], 2, 1.2);
          break;
        case 'zturretFix':
          this.burst(ev.x, ev.y, 14, [140, 230, 160], 3, 0.6); // 修好了
          break;
        case 'zvest':
          this.burst(ev.x, ev.y, 16, [70, 84, 110], 3.5, 0.6); // 盔甲屍的防彈衣碎掉了
          this.burst(ev.x, ev.y, 6, [255, 220, 130], 4, 0.25);
          break;
        case 'zturretUp':
          this.burst(ev.x, ev.y, 18, [240, 210, 90], 3.5, 0.7); // 升級了：金色
          break;
        case 'tsplash': // 1.36.0 水花（掉進河裡、水鬼從海裡爬上來；原本只有聲音）
          this.burst(ev.x, ev.y, 12, [170, 214, 240], 3, 0.5);
          break;
        case 'zacidw': // 1.35.0 腐蝕屍吐窗戶：一團黃綠色的液體濺在窗戶上
          this.burst(ev.tx, ev.ty, 14, [180, 240, 70], 3, 0.6);
          this.burst((ev.x + ev.tx) / 2, (ev.y + ev.ty) / 2, 5, [150, 210, 60], 2, 0.3);
          break;
        case 'twinzap': // 1.32.0 電網：藍白色的火花
          this.sparks(ev.x, ev.y, 8, [170, 225, 255]);
          break;
        case 'tvent': // 1.28.0 蒸汽噴口：一大片白色的蒸汽從車頭兩邊噴出來
          for (let k = -6; k <= 6; k += 2) {
            this.burst(ev.x + k, ev.y - 3, 10, [235, 238, 240], 4, 1.1);
            this.burst(ev.x + k, ev.y + 3, 10, [235, 238, 240], 4, 1.1);
          }
          break;
        case 'zotRehire':
          this.burst(ev.x, ev.y, 18, [200, 205, 215], 3, 0.8); // 回聘：一陣煙冒出來
          break;
        case 'hsShield': // 0.67：子彈打在盾牌上，火星
          this.burst(ev.x, ev.y, 6, [255, 230, 160], 3.5, 0.2);
          break;
        case 'bulletEnd':
          if (ev.hit === 'wall') this.burst(ev.x, ev.y, 5, [230, 200, 120], 3, 0.25);
          break;
        case 'muzzle':
          if (ev.bow) break; // 弩沒有火光，也不晃鏡頭
          // 消音槍、裝了滅音器：沒有火光
          if (!ev.sup && !(Number.isFinite(ev.noise) && ev.noise <= QUIET_SHOT)) this.flashes.push({ x: ev.x, y: ev.y, angle: ev.angle, age: 0, own: ev.id === p.id });
          if (ev.id === p.id && this.settings.shake) {
            this.kick.x -= Math.cos(ev.angle) * 2;
            this.kick.y -= Math.sin(ev.angle) * 2;
          }
          break;
        // ---- 0.93 火車模式的近戰 ----
        case 'tmhit': {
          // 血往打的方向噴（重擊、打死更多）；自己打中的：鏡頭往打的方向推（照武器的輕重），重的畫面震
          //   0.93.1 加入的人自己先算的（pred）：先推鏡頭、冒火花；房主確認的那一份（dup）：只噴血
          const C = TM_CLASSES[ev.cls] ?? TM_CLASSES.medium;
          const w = { light: 1, medium: 1.6, heavy: 2.2, massive: 3 }[ev.cls] ?? 1.6;
          if (ev.snd === 'zap' && !ev.dup) this.sparks(ev.x, ev.y, 10, [160, 220, 255]);
          if (ev.snd === 'fire' && !ev.dup) this.sparks(ev.x, ev.y, 8, [255, 160, 60]);
          if (this.settings.gore && !ev.pred) {
            this.spray(ev.x, ev.y, ev.bang, Math.round((ev.heavy ? 14 : 6) + w * (ev.heavy ? 4 : 3) + (ev.kill ? 10 : 0)), 3.5 + w * 1.2 + (ev.heavy ? 2 : 0), ev.heavy ? 0.45 : 0.6);
            for (let i = 0; i < (ev.heavy ? 3 : 1); i++) {
              const d = rand(0.15, 0.9);
              this.decals.push({ x: ev.x + Math.cos(ev.bang) * d, y: ev.y + Math.sin(ev.bang) * d, r: rand(1.5, 3), a: 0.5 });
            }
          }
          if (ev.by === p.id && this.settings.shake && !ev.dup) {
            const k = (ev.heavy ? C.kickHeavy : C.kick) * (ev.kill ? 1.3 : 1);
            this.kick.x -= Math.cos(ev.ang) * k;
            this.kick.y -= Math.sin(ev.ang) * k;
            if (C.trauma) this.trauma = Math.min(1, this.trauma + C.trauma * (ev.heavy ? 1.5 : 1));
          }
          if (C.trauma && ev.heavy && !ev.pred) this.burst(ev.x, ev.y, 6, [150, 140, 122], 2.5, 0.5);
          break;
        }
        case 'tmswing':
          if (ev.id === p.id && this.settings.shake) {
            const C = TM_CLASSES[ev.cls] ?? TM_CLASSES.medium;
            this.kick.x -= Math.cos(ev.a0) * C.whoosh * (ev.heavy ? 1.4 : 1);
            this.kick.y -= Math.sin(ev.a0) * C.whoosh * (ev.heavy ? 1.4 : 1);
          }
          break;
        case 'tmend': {
          const F = feelOf(ev.melee);
          const C = TM_CLASSES[F.cls] ?? TM_CLASSES.medium;
          const reach = ev.kind === 'burst' ? (F.heavy.radius ?? 1.8) + 0.34 : ev.reach;
          this.tmTrails.push({ x: ev.x, y: ev.y, kind: ev.kind, heavy: ev.heavy, a0: ev.a0, dir: ev.dir, arc: ev.arc, reach, cls: F.cls, color: F.color, age: 0, life: C.trailLife * (ev.heavy ? 1.4 : 1) });
          break;
        }
        case 'tmwhiff':
          this.burst(ev.x + Math.cos(ev.a0) * 0.4, ev.y + Math.sin(ev.a0) * 0.4, ev.cls === 'massive' ? 10 : 6, [150, 140, 122], 2, 0.5); // 重的揮空：腳下一陣灰
          break;
        case 'tmshove':
          this.rings.push({ x: ev.x, y: ev.y, r0: 0.6, r1: 1.4, age: 0, life: 0.16, c: [235, 232, 220], width: 2, a0: ev.a0, arc: (150 * Math.PI) / 180 });
          if (ev.id === p.id && ev.n && this.settings.shake) {
            this.kick.x -= Math.cos(ev.a0) * 1.6;
            this.kick.y -= Math.sin(ev.a0) * 1.6;
          }
          break;
        case 'tmpush':
          this.burst(ev.x, ev.y, 6, [150, 140, 122], 2, 0.5);
          break;
        case 'tmslam': {
          this.rings.push({ x: ev.x, y: ev.y, r0: 0.3, r1: ev.r + 0.3, age: 0, life: 0.28, c: [230, 220, 200], width: 3 });
          this.burst(ev.x, ev.y, 34, [150, 140, 122], ev.r * 4, 0.5);
          this.decals.push({ x: ev.x, y: ev.y, r: ev.r * 6, a: 0.3, scorch: true });
          const d = Math.hypot(ev.x - p.x, ev.y - p.y);
          if (d < 10 && this.settings.shake) this.trauma = Math.min(1, this.trauma + 0.45 * (1 - d / 10));
          break;
        }
        case 'tmburst':
          this.rings.push({ x: ev.x, y: ev.y, r0: 0.4, r1: ev.r, age: 0, life: 0.2, c: [150, 215, 255], width: 2, a0: ev.a0, arc: ev.arc });
          if (Array.isArray(ev.pts)) for (const q of ev.pts.slice(1)) this.bolts.push({ pts: [ev.pts[0], q], age: 0 });
          this.sparks(ev.x + Math.cos(ev.a0) * 0.6, ev.y + Math.sin(ev.a0) * 0.6, 16, [170, 225, 255]);
          break;
        case 'slash':
          // 揮砍的刀光
          this.slashes.push({ x: ev.x, y: ev.y, angle: ev.angle, reach: ev.reach, age: 0 });
          if (ev.id === p.id && this.settings.shake) {
            this.kick.x += Math.cos(ev.angle) * 1.5;
            this.kick.y += Math.sin(ev.angle) * 1.5;
          }
          break;
        case 'hit':
          if (ev.fire) {
            // 被火燒：火星，沒有血
            this.burst(ev.x, ev.y, 6, [255, 140, 40], 2.5, 0.4);
          } else if (ev.bounced || ev.damage < 1.5) {
            // 彈開、擦傷：只有火花，沒有血
            this.burst(ev.x, ev.y, 5, [220, 220, 200], 3.5, 0.2);
          } else if (!ev.tm) {
            this.burst(ev.x, ev.y, ev.headshot || ev.melee ? 12 : 6, [140, 18, 18], 2.5, 0.45);
            this.decals.push({ x: ev.x + rand(-0.3, 0.3), y: ev.y + rand(-0.3, 0.3), r: rand(1.5, 3), a: 0.5 });
          }
          if (ev.id === p.id && ev.by !== p.id && !ev.fire && this.settings.damageNumbers) this.addNumber(ev); // 自己被打到（0.61）：一樣跳數字（彈開灰色的 0、擦傷 1）
          if (ev.id === p.id) {
            if (Math.hypot(ev.fromX - p.x, ev.fromY - p.y) > 0.05) this.hurtArcs.push({ angle: Math.atan2(ev.fromY - p.y, ev.fromX - p.x), age: 0 }); // 打太多針：沒有方向
            this.hurtFlash = 1;
          }
          if (ev.by === p.id && ev.id !== p.id && !ev.fire && !ev.tur) { // 機槍塔打中的不畫命中記號
            this.marker = { age: 0, head: ev.headshot && !ev.bounced, kill: false, bounced: ev.bounced };
            if (this.settings.damageNumbers) this.addNumber(ev);
          }
          break;
        case 'death':
          if (ev.gibbed && this.settings.gore) {
            // 肉塊：往中彈方向濺出一大片血
            this.burst(ev.x, ev.y, 28, [150, 20, 18], 5, 0.6);
            for (let i = 0; i < 7; i++) {
              const a = ev.angle + rand(-0.9, 0.9);
              const d = rand(0.3, 2.2);
              this.decals.push({ x: ev.x + Math.cos(a) * d, y: ev.y + Math.sin(a) * d, r: rand(1.5, 4), a: 0.6 });
            }
            this.decals.push({ x: ev.x, y: ev.y, r: 3, a: 0.7, grow: 6 });
          } else {
            // 倒地：血從身體下面慢慢擴散（屍體往中彈方向倒，血在身體中段）
            this.decals.push({ x: ev.x + Math.cos(ev.angle) * 0.3, y: ev.y + Math.sin(ev.angle) * 0.3, r: 2, a: 0.65, grow: 7 });
          }
          if (ev.by === p.id && ev.id !== p.id && this.marker && !ev.tur) this.marker.kill = true;
          break;
        case 'explode': {
          // 手榴彈爆炸：火光、火花、煙、地上燒焦的痕跡；離得近鏡頭會晃
          this.blasts.push({ x: ev.x, y: ev.y, r: ev.radius || 6, age: 0 });
          this.burst(ev.x, ev.y, 40, [255, 190, 90], 9, 0.45);
          this.burst(ev.x, ev.y, 24, [120, 115, 105], 4, 1.1);
          this.decals.push({ x: ev.x, y: ev.y, r: 7, a: 0.6, scorch: true });
          const d = Math.hypot(ev.x - p.x, ev.y - p.y);
          if (d < 18 && this.settings.shake) {
            const k = (1 - d / 18) * 6;
            const a = rand(0, TAU);
            this.kick.x += Math.cos(a) * k;
            this.kick.y += Math.sin(a) * k;
          }
          break;
        }
        case 'zap':
          // 霧光槍的能量彈爆開：一團綠光、綠色的火花
          this.blasts.push({ x: ev.x, y: ev.y, r: (ev.radius || 1.8) * 1.4, age: 0, green: true });
          this.burst(ev.x, ev.y, 18, [140, 255, 120], 5, 0.35);
          break;
        case 'zblast': {
          // 氣爆炮：往前一大片扇形的白色氣流
          for (let i = 0; i < 70; i++) {
            const a = ev.angle + rand(-0.5, 0.5);
            const s = rand(8, 20);
            this.particles.push({ x: ev.x + Math.cos(a) * 0.8, y: ev.y + Math.sin(a) * 0.8, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.25, 0.5), rgb: [220, 230, 240] });
          }
          if (ev.id === p.id && this.settings.shake) {
            this.kick.x -= Math.cos(ev.angle) * 5;
            this.kick.y -= Math.sin(ev.angle) * 5;
          }
          break;
        }
        case 'zchain':
          // 雷電槍：藍白色的電流（畫 0.25 秒，每一幀都抖一下）
          if (Array.isArray(ev.pts) && ev.pts.length >= 2) this.bolts.push({ pts: ev.pts, age: 0 });
          for (const q of ev.pts ?? []) this.burst(q[0], q[1], 6, [170, 210, 255], 4, 0.3);
          break;
        case 'stun':
          // 巨熊撞上牆：一圈碎石
          this.burst(ev.x, ev.y, 16, [150, 140, 120], 4, 0.5);
          break;
        case 'smoke':
          this.burst(ev.x, ev.y, 14, [190, 190, 185], 3, 0.8);
          break;
        case 'flash': {
          // 閃光彈：一團白光（畫在黑暗上面，遠遠就看得到）
          this.blasts.push({ x: ev.x, y: ev.y, r: Math.min(ev.radius || 9, 8), age: 0, white: true });
          this.burst(ev.x, ev.y, 20, [240, 240, 230], 6, 0.3);
          const d = Math.hypot(ev.x - p.x, ev.y - p.y);
          if (d < 12 && this.settings.shake) {
            const a = rand(0, TAU);
            this.kick.x += Math.cos(a) * 2;
            this.kick.y += Math.sin(a) * 2;
          }
          break;
        }
        case 'ignite':
          // 汽油彈燒起來：一陣火星、地上燒焦
          this.burst(ev.x, ev.y, 30, [255, 150, 50], 5, 0.6);
          this.decals.push({ x: ev.x, y: ev.y, r: 8, a: 0.55, scorch: true });
          break;
        case 'land':
          // 汽油彈的瓶子摔破：玻璃碎片
          if (ev.kind === 'molotov') this.burst(ev.x, ev.y, 12, [170, 200, 150], 4, 0.35);
          // 榴彈太近撞到東西沒爆（啞彈）：一點火星
          if (ev.kind === 'shell') this.burst(ev.x, ev.y, 5, [220, 200, 140], 3, 0.25);
          break;
        case 'noise': {
          // 聽得到、但看不到的聲音，畫成漣漪提示（位置有誤差，越遠越不準）
          const n = ev.noise;
          if (!this.settings.ripples) break;
          if (n.sourceId === p.id || p.dead || !canHear(world, n, p.x, p.y, playerHearMul(n.kind)) || isVisible(n.x, n.y)) break;
          const fuzz = Math.hypot(n.x - p.x, n.y - p.y) * 0.1;
          this.ripples.push({
            x: n.x + rand(-fuzz, fuzz),
            y: n.y + rand(-fuzz, fuzz),
            kind: n.kind,
            age: 0,
            life: n.kind === 'step' ? 0.7 : 1.2,
          });
          break;
        }
        default:
          break;
      }
    }
    if (this.decals.length > 300) this.decals.splice(0, this.decals.length - 300);
  }

  // 傷害數字：同一個人一瞬間被打好幾下（霰彈）就加在一起
  addNumber(ev) {
    const dmg = Number.isFinite(ev.damage) ? ev.damage : 0;
    const same = this.numbers.find((n) => n.id === ev.id && n.age < 0.12);
    if (same) {
      same.dmg += dmg;
      same.head = same.head || (ev.headshot && !ev.bounced);
      same.crit = same.crit || ev.crit;
      same.bounced = same.bounced && ev.bounced;
      same.age = 0;
      return;
    }
    this.numbers.push({ id: ev.id, x: ev.x + rand(-0.25, 0.25), y: ev.y - 0.5, dmg, head: ev.headshot && !ev.bounced, crit: Boolean(ev.crit), bounced: ev.bounced, age: 0, life: ev.crit ? 1.3 : 0.9 });
  }

  // 往一個方向噴（0.93 火車模式的近戰：血往打的方向）
  spray(x, y, ang, n, speed, spread) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() < 0.2 ? rand(0, TAU) : ang + rand(-spread, spread);
      const s = speed * rand(0.35, 1.2);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.22, 0.5), rgb: i % 3 === 0 ? [118, 12, 12] : [150, 20, 18] });
    }
  }

  // 火花（電、火、打在鐵上）
  sparks(x, y, n, rgb) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = rand(3, 9);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(0.1, 0.25), rgb });
    }
  }

  burst(x, y, n, rgb, speed, life) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = speed * rand(0.3, 1.3);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: life * rand(0.6, 1.2), rgb });
    }
  }

  update(dt) {
    // 數量上限：一下子來太多（例如一連串爆炸）只留最新的，畫面不會卡住
    const cap = (list, n) => {
      if (list.length > n) list.splice(0, list.length - n);
    };
    cap(this.particles, 3000);
    cap(this.blasts, 8);
    cap(this.flashes, 64);
    cap(this.slashes, 32);
    cap(this.ripples, 48);
    cap(this.hurtArcs, 8);
    cap(this.numbers, 24);
    cap(this.bolts, 12);
    cap(this.tmTrails, 16);
    cap(this.rings, 16);
    const age = (list, life) => {
      let k = 0;
      for (const it of list) {
        it.age += dt;
        if (it.age < (it.life ?? life)) list[k++] = it;
      }
      list.length = k;
    };
    age(this.flashes, 0.05);
    age(this.slashes, 0.14);
    age(this.particles);
    age(this.ripples);
    age(this.hurtArcs, 1.2);
    age(this.blasts, 0.35);
    age(this.numbers);
    age(this.bolts, 0.25);
    age(this.tmTrails);
    age(this.rings);
    // 畫面震：越大震越兇，慢慢停下來
    const tr = this.trauma * this.trauma * 6;
    this.shake = { x: rand(-tr, tr), y: rand(-tr, tr) };
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    for (const q of this.particles) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vx *= 0.9;
      q.vy *= 0.9;
    }
    for (const d of this.decals) {
      if (d.grow > 0) {
        const g = Math.min(d.grow, dt * 6);
        d.r += g;
        d.grow -= g;
      }
    }
    const k = Math.exp(-18 * dt);
    this.kick.x *= k;
    this.kick.y *= k;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
    if (this.marker) {
      this.marker.age += dt;
      if (this.marker.age > 0.3) this.marker = null;
    }
  }

  // 地上的血跡（畫在黑暗之前，所以視野外會變暗）
  //   drive（1.31.4 火車模式開車）：{ scroll 地面捲了多少像素, onTrain(x, y) 在不在車上 }：車外的血跡跟著地面往後捲，捲出地圖就拿掉
  drawDecals(ctx, ox, oy, drive = null) {
    if (drive) {
      let k = 0;
      for (const d of this.decals) {
        if (d.s0 === undefined) d.s0 = drive.onTrain(d.x, d.y) ? null : drive.scroll;
        if (d.s0 !== null && d.x * TILE - (drive.scroll - d.s0) < -d.r - 2) continue;
        this.decals[k++] = d;
      }
      this.decals.length = k;
    }
    for (const d of this.decals) {
      const sx = drive && d.s0 != null ? drive.scroll - d.s0 : 0;
      ctx.fillStyle = d.scorch ? `rgba(18,16,14,${d.a})` : `rgba(62,6,6,${d.a})`;
      ctx.beginPath();
      ctx.ellipse(d.x * TILE - ox - sx, d.y * TILE - oy, d.r, d.r * 0.75, 0, 0, TAU);
      ctx.fill();
    }
  }

  // 只在視野範圍內畫的東西（呼叫前已經裁切好）
  drawInView(ctx, ox, oy) {
    for (const q of this.particles) {
      const [r, g, b] = q.rgb;
      ctx.fillStyle = `rgba(${r},${g},${b},${1 - q.age / q.life})`;
      ctx.fillRect(Math.round(q.x * TILE - ox), Math.round(q.y * TILE - oy), 1, 1);
    }
    for (const f of this.flashes) if (!f.own) this.drawFlash(ctx, f, ox, oy);
    // 0.93 火車模式的近戰：揮完的刀光（尾巴慢慢追上來、變淡）、推的波、砸地的震波、放電的電圈
    for (const t of this.tmTrails) drawSmear(ctx, t.x * TILE - ox, t.y * TILE - oy, t, Math.min(1, t.age / t.life), 1, 1 - t.age / t.life, true);
    for (const r of this.rings) {
      const k = r.age / r.life;
      const rad = (r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k))) * TILE;
      ctx.strokeStyle = `rgba(${r.c[0]},${r.c[1]},${r.c[2]},${(0.8 * (1 - k)).toFixed(3)})`;
      ctx.lineWidth = r.width;
      ctx.beginPath();
      if (r.arc) ctx.arc(r.x * TILE - ox, r.y * TILE - oy, rad, r.a0 - r.arc / 2, r.a0 + r.arc / 2);
      else ctx.arc(r.x * TILE - ox, r.y * TILE - oy, rad, 0, TAU);
      ctx.stroke();
    }
    for (const s of this.slashes) {
      const t = s.age / 0.14;
      ctx.strokeStyle = `rgba(235,235,225,${(0.6 * (1 - t)).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x * TILE - ox, s.y * TILE - oy, s.reach * TILE * 0.85, s.angle - 0.8 + t * 0.4, s.angle + 0.6 + t * 0.4);
      ctx.stroke();
    }
  }

  drawFlash(ctx, f, ox, oy) {
    const x = Math.round(f.x * TILE - ox);
    const y = Math.round(f.y * TILE - oy);
    ctx.fillStyle = 'rgba(255,220,140,0.55)';
    ctx.fillRect(x - 2, y - 2, 5, 5);
    ctx.fillStyle = '#fff4cc';
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
  }

  // 蓋在黑暗上面的提示：自己的槍口火光、聲音漣漪、受擊方向
  drawOverlay(ctx, ox, oy, sx, sy) {
    for (const f of this.flashes) if (f.own) this.drawFlash(ctx, f, ox, oy);
    for (const b of this.blasts) {
      const t = b.age / 0.35;
      const x = b.x * TILE - ox;
      const y = b.y * TILE - oy;
      const g = ctx.createRadialGradient(x, y, 0, x, y, b.r * TILE * (0.6 + 0.6 * t));
      // 閃光彈是白光，手榴彈是橘色的火光
      // 閃光彈是白光，霧光槍是綠光，手榴彈是橘色的火光
      const [c0, c1, c2] = b.white ? ['255,255,255', '230,235,255', '220,230,255'] : b.green ? ['220,255,210', '120,255,100', '60,200,60'] : ['255,240,200', '255,170,70', '255,120,40'];
      g.addColorStop(0, `rgba(${c0},${((b.white ? 1 : 0.95) * (1 - t)).toFixed(3)})`);
      g.addColorStop(0.4, `rgba(${c1},${((b.white ? 0.7 : 0.6) * (1 - t)).toFixed(3)})`);
      g.addColorStop(1, `rgba(${c2},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - b.r * TILE * 1.3, y - b.r * TILE * 1.3, b.r * TILE * 2.6, b.r * TILE * 2.6);
    }

    // 雷電槍的電流：蓋在黑暗上面（很亮），每一段隨機抖動
    for (const b of this.bolts) {
      const t = b.age / 0.25;
      ctx.strokeStyle = `rgba(190,225,255,${(1 - t).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      b.pts.forEach(([x, y], i) => {
        const px = x * TILE - ox + (i ? rand(-3, 3) : 0);
        const py = y * TILE - oy + (i ? rand(-3, 3) : 0);
        if (i) {
          const [x0, y0] = b.pts[i - 1];
          ctx.lineTo((x0 + x) * 0.5 * TILE - ox + rand(-5, 5), (y0 + y) * 0.5 * TILE - oy + rand(-5, 5));
          ctx.lineTo(px, py);
        } else ctx.moveTo(px, py);
      });
      ctx.stroke();
    }

    for (const r of this.ripples) {
      const t = r.age / r.life;
      const [R, G, B] = Object.hasOwn(RIPPLE_RGB, r.kind) ? RIPPLE_RGB[r.kind] : RIPPLE_RGB.step;
      const color = `rgba(${R},${G},${B},${((1 - t) * 0.85).toFixed(3)})`;
      let x = r.x * TILE - ox;
      let y = r.y * TILE - oy;
      const m = 10;
      if (x < m || y < m || x > VIEW_W - m || y > VIEW_H - m) {
        // 畫面外：在螢幕邊緣畫一個指向聲音的小三角形
        const dx = x - sx;
        const dy = y - sy;
        const kx = dx > 0 ? (VIEW_W - m - sx) / dx : dx < 0 ? (m - sx) / dx : Infinity;
        const ky = dy > 0 ? (VIEW_H - m - sy) / dy : dy < 0 ? (m - sy) / dy : Infinity;
        const k = Math.min(kx, ky);
        x = sx + dx * k;
        y = sy + dy * k;
        const a = Math.atan2(dy, dx);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
        ctx.lineTo(x + Math.cos(a + 2.4) * 4, y + Math.sin(a + 2.4) * 4);
        ctx.lineTo(x + Math.cos(a - 2.4) * 4, y + Math.sin(a - 2.4) * 4);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 2 + t * (r.kind === 'gun' || r.kind === 'shout' || r.kind === 'shriek' || r.kind === 'bark' || r.kind === 'explosion' || r.kind === 'roar' ? 12 : 6), 0, TAU);
        ctx.stroke();
      }
    }

    // 傷害數字：往上飄、慢慢淡掉。黃色＝爆頭、灰色＝彈開（沒打穿）
    for (const n of this.numbers) {
      const t = n.age / n.life;
      ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const color = n.bounced ? '#9a9a9a' : n.crit ? '#ff8a3a' : n.head ? '#f0c040' : '#f4f0e6';
      drawDigits(ctx, Math.round(n.dmg), n.x * TILE - ox, n.y * TILE - oy - t * 12, color, n.head || n.crit ? 2 : 1);
    }
    ctx.globalAlpha = 1;

    // 從哪個方向被打：玩家周圍的紅色弧線
    ctx.lineWidth = 3;
    for (const h of this.hurtArcs) {
      ctx.strokeStyle = `rgba(200,30,30,${(1 - h.age / 1.2) * 0.85})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 28, h.angle - 0.35, h.angle + 0.35);
      ctx.stroke();
    }
    if (this.hurtFlash > 0) {
      ctx.fillStyle = `rgba(110,0,0,${(0.28 * this.hurtFlash).toFixed(3)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  // 準星上的命中提示：打中白色，爆頭或擊殺紅色
  drawMarker(ctx, mx, my) {
    if (!this.marker) return;
    const x = Math.round(mx);
    const y = Math.round(my);
    const big = this.marker.head || this.marker.kill;
    // 彈開是灰色：告訴你「這子彈打不穿」
    ctx.fillStyle = this.marker.bounced ? '#7a7a7a' : big ? '#e0443a' : '#f0ece0';
    const r0 = 4;
    const r1 = big ? 8 : 7;
    for (let i = r0; i <= r1; i++) {
      ctx.fillRect(x - i, y - i, 1, 1);
      ctx.fillRect(x + i, y - i, 1, 1);
      ctx.fillRect(x - i, y + i, 1, 1);
      ctx.fillRect(x + i, y + i, 1, 1);
    }
  }
}
