// 晚上被屍潮圍攻（美術實驗）：停在林場站，四面八方都是殭屍。只看得到燈照到的地方：
// 吊燈、火爐、火室、月台燈（壞了一盞）、探照燈、燒著的油桶、汽油彈的火、槍口的火光。
import { hash2 } from '/src/sim/rng.js';
import { W, H, CY, TY, OUT, Buf, ramp, fbm, bayer, stationBase, canvasOf, grab, putBack, spritePen, lighting, smoke, muzzle, tracer, splat, blood, panel, text, BLACK } from './art.js';

// 地上燒著的火（汽油彈）：焦黑的一片＋一舌一舌的火
export function fire(b, cx, cy, r, seed, scorch = true) {
  for (let y = Math.floor(cy - r - 3); y <= cy + r + 3; y++) {
    for (let x = Math.floor(cx - r - 3); x <= cx + r + 3; x++) {
      const d = Math.hypot(x - cx, (y - cy) * 1.3) / r;
      if (scorch && d < 1.25 + (fbm(x / 4, y / 4, seed) - 0.5) * 0.5) b.blend(x, y, '#0c0806', 0.55);
      const v = fbm(x / 3.2, y / 2.2, seed + 1) - d * 0.55;
      let c = null;
      if (v > 0.36) c = '#fff2b0';
      else if (v > 0.28) c = '#ffc040';
      else if (v > 0.2) c = '#ff7a20';
      else if (v > 0.14) c = '#a83a18';
      if (c) b.set(x, y, c);
    }
  }
}

function fireBarrel(b, cx, cy) {
  b.shade(cx + 2, cy + 3, 6, 6, ['#05060a']);
  b.shade(cx, cy, 6.6, 6.6, [OUT]);
  b.shade(cx, cy, 6, 6, ramp('#4a3a30', 5));
  b.shade(cx, cy, 4.2, 4.2, ['#1a0e08']);
  fire(b, cx, cy, 3.6, 41, false);
}

export function render(sprites) {
  const b = new Buf(W, H);
  stationBase(b, 1.25);
  // 打了很久的戰場：焦痕、血、彈殼
  fire(b, 196, 290, 16, 51);
  fire(b, 446, 300, 12, 53);
  fire(b, 120, 96, 7, 55);
  for (let i = 0; i < 14; i++) blood(b, 30 + hash2(i, 1, 61) * 580, 240 + hash2(i, 2, 61) * 110, 3 + hash2(i, 3, 61) * 5, 70 + i);
  for (let i = 0; i < 5; i++) blood(b, 40 + hash2(i, 4, 61) * 360, 60 + hash2(i, 5, 61) * 40, 3 + hash2(i, 6, 61) * 3, 90 + i);
  fireBarrel(b, 64, 76);
  // 壞掉的月台燈：燈罩碎了
  b.shade(308, 81, 2.6, 2.6, BLACK);
  const [cv, g] = canvasOf(b);
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  text(g, '林場站', 233, 50, '#e8e4d8');
  const pen = spritePen(g, sprites);
  // 屍體
  for (let i = 0; i < 18; i++) {
    const x = 20 + hash2(i, 1, 71) * 600;
    const y = i < 4 ? 56 + hash2(i, 2, 71) * 40 : 236 + hash2(i, 2, 71) * 116;
    const k = ['zombie', 'runner', 'bloater', 'crawler', 'spitter'][i % 5];
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.rotate(hash2(i, 3, 71) * 6.28);
    g.drawImage(sprites.corpse[k], -10, -10);
    g.restore();
  }
  // 屍潮：下面的田裡一大群，往火車擠；月台上也有；扒在窗戶、鋼板上的
  const kinds = ['zombie', 'zombie', 'runner', 'zombie', 'bloater', 'spitter', 'armored', 'screamer', 'crawler', 'runner', 'zombie', 'dog'];
  for (let i = 0; i < 44; i++) {
    const x = 10 + hash2(i, 1, 81) * 620;
    const y = 238 + Math.pow(hash2(i, 2, 81), 1.6) * 118;
    const k = kinds[i % kinds.length];
    pen.both(sprites.beast[k][i & 1], x, y, -Math.PI / 2 + (hash2(i, 3, 81) - 0.5) * 0.7 + (x - 320) * -0.0012);
  }
  for (let i = 0; i < 12; i++) {
    const x = 16 + hash2(i, 1, 83) * 400;
    const y = 52 + hash2(i, 2, 83) * 48;
    pen.both(sprites.beast[kinds[(i + 3) % kinds.length]][i & 1], x, y, Math.PI / 2 + (hash2(i, 3, 83) - 0.5) * 0.8);
  }
  pen.both(sprites.beast.tank[0], 360, 330, -Math.PI / 2 - 0.2);
  // 扒窗戶（生活車廂下面兩扇、上面一扇）、爬鋼板
  for (const [x, y, a] of [[64, 231, -Math.PI / 2], [128, 231, -1.4], [-4, 231, -1.7], [28, 121, Math.PI / 2], [96, 121, 1.7], [250, 229, -1.5], [338, 230, -1.65], [432, 226, -1.5]]) pen.both(sprites.beast[a < 0 ? 'runner' : 'zombie'][0], x, y, a);
  // 玩家
  pen.both(sprites.soldier.pc0.rifle, 64, 196, Math.PI / 2);
  pen.both(sprites.soldier.pc1.rifle, 294, 162, 1.25);
  pen.both(sprites.soldier.pc2.shotgun, 338, 200, Math.PI / 2);
  pen.both(sprites.soldier.pc3.rifle, 100, 156, -Math.PI / 2);

  const after = grab(g);
  const ta = 1.25;
  const mx = 300 + Math.cos(ta) * 25;
  const my = CY + Math.sin(ta) * 25;
  tracer(after, mx, my, 330, 300);
  tracer(after, mx, my, 360, 318);
  muzzle(after, mx, my, ta, 1.2);
  muzzle(after, 64, 207, Math.PI / 2, 0.9);
  tracer(after, 64, 208, 64, 226);
  muzzle(after, 338, 211, Math.PI / 2, 1.2);
  muzzle(after, 100, 145, -Math.PI / 2, 0.9);
  tracer(after, 100, 145, 96, 124);
  splat(after, 64, 228, Math.PI / 2, 21);
  splat(after, 338, 228, Math.PI / 2, 23);
  splat(after, 96, 124, -Math.PI / 2, 25);
  splat(after, 332, 300, 1.2, 27);
  smoke(after, 604, CY);
  lighting(after, 'night', [
    { x: 96, y: CY, r: 56, c: '#ffb35c', k: 1 },
    { x: 112, y: TY + 29, r: 28, c: '#ff7a2a', k: 0.9 },
    { x: 534, y: CY, r: 34, c: '#ff8a30', k: 1.1 },
    { x: 98, y: 81, r: 64, c: '#ffd890', k: 0.9 },
    { x: 366, y: TY + 26, r: 230, c: '#e8f0ff', k: 1.2, a: 1.15, w: 0.24 },
    { x: 621, y: CY, r: 170, c: '#fff0c8', k: 1, a: 0, w: 0.3 },
    { x: 64, y: 76, r: 70, c: '#ff9a40', k: 1.1 },
    { x: 196, y: 290, r: 70, c: '#ff8a30', k: 1.2 },
    { x: 446, y: 300, r: 56, c: '#ff8a30', k: 1.1 },
    { x: 120, y: 96, r: 34, c: '#ff8a30', k: 0.8 },
    { x: mx, y: my, r: 46, c: '#ffd080', k: 1.2 },
    { x: 64, y: 208, r: 34, c: '#ffd080', k: 1 },
    { x: 338, y: 212, r: 40, c: '#ffd080', k: 1.1 },
    { x: 100, y: 145, r: 30, c: '#ffd080', k: 1 },
  ]);
  putBack(g, after);
  // 介面：第幾波、還剩幾隻、撐到天亮
  g.font = '11px Cubic';
  panel(g, 214, 6, 212, 46);
  text(g, '第 3 波（最後一波）', 222, 9, '#ff9a70');
  text(g, '剩下 52 隻', 222, 23, '#e8e0c8');
  text(g, '天亮還有 2:14', 330, 23, '#c8b890');
  for (let i = 0; i < 196; i++) {
    g.fillStyle = i < 196 * 0.38 ? '#c84a3a' : '#2a2620';
    g.fillRect(222 + i, 40, 1, 5);
  }
  panel(g, 6, 6, 150, 46);
  text(g, '生活車廂', 12, 9, '#c8c0a8');
  text(g, '窗戶 2／6 被拆開', 12, 23, '#ff9a70');
  text(g, '木板剩 3 片', 12, 37, '#c8c0a8');
  return cv;
}
