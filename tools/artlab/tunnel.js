// 隧道（美術實驗）：全黑，只有車頭燈、車上的燈、槍口火光、牆上一盞紅色的緊急燈。
// 隧道只比火車寬一點：殭屍從火車和牆中間的縫爬過來；前面鐵軌上的被排障器撞飛。煙散不出去，越後面越濃。
import { hash2 } from '/src/sim/rng.js';
import {
  W, H, CY, TY, OUT, Buf, ramp, fbm, bayer, clamp, ballast, track, trainParts, composite, canvasOf, grab, putBack, spritePen,
  lighting, motionBlur, muzzle, tracer, splat, panel, text, BALLAST, WOOD, SMOKE, STEEL,
} from './art.js';

const ROCK = ramp('#2c2a27', 6, 0.6, 0.25);
const BRICK = ramp('#5a4a3e', 6, 0.6, 0.3);
const DX = -120; // 整列火車往左移，前面留一段鐵軌

function rock(b, y0, y1) {
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      const v = 2.2 + (fbm(x / 10, y / 10, 401) - 0.5) * 3 + (hash2(x, y, 403) - 0.5) * 0.8;
      b.set(x, y, ROCK[clamp(Math.round(v), 0, 5)]);
    }
  }
}

// 隧道的牆：磚、灰縫、每隔一段一個避車洞、牆上的電纜
function wall(b, y0, top) {
  for (let y = y0; y < y0 + 14; y++) {
    const r = Math.floor((y - y0) / 4);
    for (let x = 0; x < W; x++) {
      const ox = x + (r & 1) * 6;
      let k = 3 + (hash2(Math.floor(ox / 12), r, 405) - 0.5) * 1.4;
      if ((y - y0) % 4 === 3 || ox % 12 === 0) k = 1;
      if (fbm(x / 9, y / 9, 407) > 0.66) k -= 1; // 水漬
      if (y === y0 || y === y0 + 13) k = 0;
      b.set(x, y, BRICK[clamp(Math.round(k), 0, 5)]);
    }
  }
  // 避車洞
  for (let x = 60; x < W; x += 170) {
    const ny = top ? y0 - 12 : y0 + 14;
    b.rect(x, ny, 26, 12, '#0a0908');
    b.rect(x - 1, top ? y0 : y0, 28, 14, '#0e0c0a');
  }
  // 電纜（靠鐵軌那一面）
  const cy = top ? y0 + 14 : y0 - 2;
  for (let x = 0; x < W; x++) {
    b.set(x, cy, '#101012');
    if (x % 24 === 0) b.rect(x, cy - 1, 2, 3, STEEL[1]);
  }
  // 壞掉的燈
  for (let x = 30; x < W; x += 120) {
    b.rect(x, top ? y0 + 10 : y0, 6, 4, OUT);
    b.rect(x + 1, top ? y0 + 11 : y0 + 1, 4, 2, '#3a3c40');
  }
}

export function render(sprites) {
  const b = new Buf(W, H);
  rock(b, 0, H);
  const f0 = CY - 70;
  const f1 = CY + 70;
  ballast(b, 0, f0, W, f1);
  track(b, -4, W, CY, true, false);
  // 牆腳的排水溝（有水）
  for (const y of [f0 + 2, f1 - 4]) for (let x = 0; x < W; x++) for (let j = 0; j < 2; j++) b.set(x, y + j, (x + j * 3) % 11 === 0 ? '#4a6470' : '#1c2a30');
  motionBlur(b, f0, f1, 3, [...BALLAST, ...WOOD.slice(0, 4), '#1c2a30', '#4a6470']);
  track(b, -4, W, CY, false, true);
  wall(b, f0 - 14, true);
  wall(b, f1, false);
  // 火車（往左移）
  const t = new Buf(W, H);
  trainParts(t, Math.PI - 0.35);
  composite(b, t, DX, 0);
  // 輪子的火花（車廂兩邊）
  for (let i = 0; i < 40; i++) {
    const x = 10 + hash2(i, 1, 409) * 480;
    const y = hash2(i, 2, 409) < 0.5 ? TY + 97 + hash2(i, 3, 409) * 3 : TY - 2 - hash2(i, 3, 409) * 3;
    b.set(x, y, hash2(i, 4, 409) < 0.5 ? '#ffc060' : '#ff8a30');
    b.set(x - 1, y, '#a84a18');
  }
  const [cv, g] = canvasOf(b);
  const pen = spritePen(g, sprites);
  // 縫裡爬過來的、後面追的、前面鐵軌上的
  for (const [k, x, y, a] of [['crawler', 40, TY - 10, 0.1], ['runner', 150, TY - 9, 0.05], ['crawler', 300, TY + 106, -0.1], ['runner', 210, TY + 107, 0], ['zombie', 20, TY + 106, 0]]) pen.both(sprites.beast[k][x & 1], x, y, a);
  for (const [k, x, y, a] of [['zombie', 560, CY - 20, Math.PI + 0.2], ['zombie', 600, CY + 24, Math.PI - 0.3], ['runner', 620, CY - 46, Math.PI + 0.5], ['shade', 590, CY + 50, Math.PI]]) pen.both(sprites.beast[k][0], x, y, a);
  g.save();
  g.translate(532, CY + 6);
  g.rotate(-1.2);
  g.drawImage(sprites.corpse.zombie, -10, -10);
  g.restore();
  // 平車上的人往後打追上來的
  pen.both(sprites.soldier.pc1.rifle, 300 + DX + 10, CY - 12, Math.PI - 0.35);
  pen.both(sprites.soldier.pc0.shotgun, 120 + DX + 100, TY + 84, Math.PI / 2 + 0.3);
  pen.both(sprites.soldier.pc3.pistol, 506 + DX, CY - 2, 0);
  pen.both(sprites.soldier.pc2.rifle, 620 + DX - 30, TY + 20, 0.25);

  const after = grab(g);
  splat(after, 532, CY + 6, 0, 31);
  splat(after, 528, CY - 2, -0.3, 33);
  // 砲塔往後打
  const ta = Math.PI - 0.35;
  const mx = 300 + DX + Math.cos(ta) * 25;
  const my = CY + Math.sin(ta) * 25;
  muzzle(after, mx, my, ta, 1.2);
  tracer(after, mx, my, 40, TY - 10);
  muzzle(after, 220 + 6, TY + 95, Math.PI / 2 + 0.3, 1);
  // 煙：散不出去，越後面越濃
  for (let y = f0 - 14; y < f1 + 14; y++) {
    for (let x = 0; x < W; x++) {
      const v = fbm(x / 26, y / 14, 411) * (1 - x / (W * 1.15));
      const a = Math.floor(clamp(v * 0.9 - 0.18, 0, 0.45) * 6 + bayer(x, y) * 0.999) / 6;
      if (a > 0) after.blend(x, y, SMOKE[1 + ((x >> 3) % 3)], a * 0.7);
    }
  }
  lighting(after, 'tunnel', [
    { x: 621 + DX, y: CY, r: 260, c: '#fff4d0', k: 1.6, a: 0, w: 0.34 },
    { x: 621 + DX, y: CY, r: 40, c: '#fff4d0', k: 0.6 },
    { x: 96 + DX, y: CY, r: 56, c: '#ffb35c', k: 1 },
    { x: 112 + DX, y: TY + 29, r: 28, c: '#ff7a2a', k: 0.9 },
    { x: 534 + DX, y: CY, r: 36, c: '#ff8a30', k: 1.2 },
    { x: 366 + DX, y: TY + 26, r: 200, c: '#e8f0ff', k: 1.1, a: 0.95, w: 0.24 },
    { x: 410, y: f1 + 6, r: 60, c: '#ff2a1a', k: 0.9 },
    { x: mx, y: my, r: 50, c: '#ffd080', k: 1.3 },
    { x: 226, y: TY + 95, r: 36, c: '#ffd080', k: 1.1 },
  ]);
  putBack(g, after);
  // 牆上的紅色緊急燈（亮著的那一盞）
  g.fillStyle = '#ff3a2a';
  g.fillRect(408, f1 + 2, 5, 3);
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  panel(g, 214, 6, 212, 32);
  text(g, '隧道', 222, 9, '#c8c0a8');
  text(g, '還有 320 m', 360, 9, '#e8e0c8');
  text(g, '看不清楚：只有燈照得到', 222, 23, '#8a8270');
  return cv;
}
