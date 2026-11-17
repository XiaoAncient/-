// Boss 站（美術實驗）：巨屍站在鐵橋上擋住去路，橋下是暴漲的河，暴風雨。火車停在橋頭，全隊在車頭、平車、地上打牠。
import { hash2 } from '/src/sim/rng.js';
import {
  W, H, CY, TY, OUT, Buf, ramp, fbm, bayer, clamp, grass, ballast, track, bush, trainParts, composite, canvasOf, grab, putBack,
  spritePen, lighting, muzzle, tracer, splat, blood, panel, text, STEEL, WOOD, BLACK,
} from './art.js';

const WATER = ['#16242a', '#1c2e34', '#24383e', '#2e4448', '#3c5458', '#6a8486'];
const DX = -260; // 火車往左移：車頭停在橋頭
const R0 = 392; // 河的兩岸（橋的兩頭）
const R1 = 540;

function river(b) {
  for (let y = 0; y < H; y++) {
    const w0 = R0 + Math.sin(y / 30) * 6 + (fbm(0, y / 12, 501) - 0.5) * 8;
    const w1 = R1 + Math.sin(y / 26 + 2) * 7 + (fbm(9, y / 12, 501) - 0.5) * 8;
    for (let x = Math.floor(w0) - 8; x < w1 + 8; x++) {
      if (x < w0 || x > w1) {
        b.set(x, y, hash2(x, y, 503) < 0.5 ? '#2a241c' : '#342c22'); // 泥岸
        continue;
      }
      // 往下流：一條一條直的水紋
      const v = 2 + (fbm(x / 5, y / 22 - x * 0.02, 505) - 0.5) * 4 + (bayer(x, y) - 0.5) * 0.8;
      let k = clamp(Math.round(v), 0, 4);
      if (x < w0 + 2 || x > w1 - 2) k = 5; // 岸邊的白浪
      b.set(x, y, WATER[k]);
    }
  }
  // 橋墩下游的白色水花
  for (const px of [432, 500]) {
    for (let y = CY + 46; y < CY + 120; y++) {
      for (let x = px - 8; x < px + 8; x++) {
        const d = Math.abs(x - px) / 8 + (y - CY - 46) / 80;
        if (d < 1 && hash2(x, y, 507) < 0.6 * (1 - d)) b.set(x, y, '#9ab4b6');
      }
    }
  }
}

function bridge(b) {
  const x0 = R0 - 12;
  const x1 = R1 + 12;
  // 橋面：枕木之間看得到下面的水
  for (let sx = x0; sx < x1; sx += 8) {
    if (sx > 468 && sx < 500) continue; // 被巨屍踩斷的地方
    b.rect(sx, CY - 40, 5, 80, OUT);
    b.bevel(sx, CY - 39, 4, 78, WOOD, 2);
  }
  // 鋼樑（兩邊）＋欄杆柱子
  for (const y of [CY - 50, CY + 40]) {
    b.rect(x0 - 1, y - 1, x1 - x0 + 2, 12, OUT);
    b.bevel(x0, y, x1 - x0, 10, STEEL, 2);
    for (let x = x0 + 2; x < x1; x += 14) {
      b.set(x, y + 2, STEEL[5]);
      b.set(x, y + 7, STEEL[0]);
      b.bar(x, y + 1, x + 7, y + 8, 1.4, STEEL);
      b.bar(x + 7, y + 8, x + 14, y + 1, 1.4, STEEL);
    }
  }
  // 鋼軌：中間被扯斷、往上翹
  for (const ry of [CY - 27, CY + 25]) {
    for (let x = x0; x < x1; x++) {
      if (x > 466 && x < 504) continue;
      b.set(x, ry, '#a3aab2');
      b.set(x, ry + 1, '#626870');
      b.set(x, ry + 2, '#33373c');
    }
    b.bar(466, ry + 1, 484, ry - 14 + (ry > CY ? 26 : 0), 2.4, STEEL);
    b.bar(504, ry + 1, 492, ry + 12 - (ry > CY ? 24 : 0), 2.4, STEEL);
  }
}

function rain(b) {
  for (let i = 0; i < 900; i++) {
    const x = hash2(i, 1, 511) * W;
    const y = hash2(i, 2, 511) * H;
    for (let k = 0; k < 5; k++) b.blend(x - k * 0.6, y + k, '#c8d4dc', 0.28);
  }
}

export function render(sprites) {
  const b = new Buf(W, H);
  grass(b, 0, 0, W, H);
  river(b);
  ballast(b, 0, CY - 58, R0 - 6, CY + 62);
  ballast(b, R1 + 6, CY - 58, W, CY + 62);
  track(b, -4, R0 - 8, CY);
  track(b, R1 + 10, W, CY);
  bridge(b);
  bush(b, 600, 300, 14, 21);
  bush(b, 590, 50, 12, 22);
  bush(b, 300, 40, 12, 23);
  bush(b, 40, 300, 13, 24);
  // 巨屍丟過來的石頭
  for (const [x, y, r] of [[350, CY - 70, 7], [290, CY + 86, 5], [372, CY + 70, 4]]) {
    b.shade(x + 2, y + 3, r, r * 0.8, ['#0c0d0a']);
    b.shade(x, y, r + 0.6, r * 0.8 + 0.6, [OUT]);
    b.shade(x, y, r, r * 0.8, ramp('#5a5a56', 5), 0, 0.3, x);
  }
  const t = new Buf(W, H);
  trainParts(t, 0.05);
  composite(b, t, DX, 0);
  blood(b, 486, CY + 4, 9, 513);
  const [cv, g] = canvasOf(b);
  const pen = spritePen(g, sprites);
  // 巨屍（比平常再大一點）和牠後面過橋的
  for (const [k, x, y] of [['zombie', 560, CY - 16], ['runner', 590, CY + 18], ['zombie', 612, CY - 34], ['bloater', 628, CY + 6]]) pen.both(sprites.beast[k][x & 1], x, y, Math.PI);
  pen.shadow(486, CY + 6, 4.6, 0.8);
  pen.put(sprites.beast.giant[0], 484, CY, Math.PI, 1.4);
  // 河裡被沖走的
  for (const [x, y] of [[420, 300], [500, 60]]) {
    g.save();
    g.globalAlpha = 0.65;
    g.translate(x, y);
    g.rotate(1.6);
    g.drawImage(sprites.beast.zombie[0], -10, -10);
    g.restore();
  }
  // 玩家：車頭前面的走道、平車的砲塔、地上的
  const turretX = 300 + DX;
  pen.both(sprites.soldier.pc0.rifle, 600 + DX, TY + 20, 0.25);
  pen.both(sprites.soldier.pc1.rifle, turretX - 14, CY - 4, 0.05);
  pen.both(sprites.soldier.pc2.shotgun, 360, CY + 88, -0.6);
  pen.both(sprites.soldier.pc3.rifle, 330, CY - 84, 0.5);

  const after = grab(g);
  const mx = turretX + 25;
  const my = CY + 1;
  muzzle(after, mx, my, 0.05, 1.2);
  tracer(after, mx, my, 470, CY + 6);
  muzzle(after, 600 + DX + 12, TY + 23, 0.25, 1);
  tracer(after, 352, TY + 25, 466, CY - 10);
  muzzle(after, 340, CY - 79, 0.5, 1);
  tracer(after, 340, CY - 79, 470, CY - 4);
  // 手榴彈（飛在半空中）
  after.shade(430, CY + 44, 2.2, 2.2, ['#1c2016', '#3a4228', '#5a6440']);
  for (let k = 1; k < 12; k++) after.blend(430 - k * 5, CY + 44 + k * 3 - k * k * 0.12, '#d8d0b8', 0.35 * (1 - k / 12));
  splat(after, 476, CY - 6, Math.PI, 41);
  splat(after, 474, CY + 8, Math.PI, 43);
  rain(after);
  lighting(after, 'storm', [
    { x: 621 + DX, y: CY, r: 200, c: '#fff0c8', k: 1, a: 0, w: 0.3 },
    { x: 534 + DX, y: CY, r: 30, c: '#ff8a30', k: 1.1 },
    { x: mx, y: my, r: 40, c: '#ffd080', k: 1.2, day: 0.6 },
    { x: 352, y: TY + 25, r: 30, c: '#ffd080', k: 1, day: 0.6 },
    { x: 340, y: CY - 79, r: 30, c: '#ffd080', k: 1, day: 0.6 },
  ]);
  putBack(g, after);
  // Boss 的血條
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  panel(g, 170, 6, 300, 38);
  text(g, '巨屍', 178, 9, '#ff8a70');
  text(g, '把牠打下橋，火車才過得去', 236, 9, '#a89c84');
  g.fillStyle = '#2a1412';
  g.fillRect(178, 26, 284, 9);
  g.fillStyle = '#b8322a';
  g.fillRect(178, 26, 284 * 0.64, 9);
  g.fillStyle = '#e8584a';
  g.fillRect(178, 26, 284 * 0.64, 2);
  for (const f of [0.25, 0.5, 0.75]) {
    g.fillStyle = '#0c0c0e';
    g.fillRect(178 + 284 * f, 26, 1, 9);
  }
  return cv;
}
