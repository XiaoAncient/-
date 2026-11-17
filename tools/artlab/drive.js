// 行駛中的畫面（美術實驗）：火車不動、地面往後捲。地面、枕木、碎石、路邊的東西沿著行進方向糊成一條一條的，
// 和行進方向平行的東西（鋼軌、電線）不會糊。殭屍從後面、兩邊追上來，跳上平車、爬沙包、扒著車窗。
import { hash2 } from '/src/sim/rng.js';
import {
  W, H, CY, TY, OUT, Buf, rgb, mix, ramp, bayer, clamp, fbm, GRASS, DIRT, BALLAST, WOOD, PLANK, SMOKE, BLOOD,
  grass, ballast, track, bush, trainShadow, wagonLiving, gangway, flatcar, tender, diamondPlate, locomotive, lighting, STEEL,
  motionBlur, dust, speedLines, muzzle, tracer, splat, trail, smokeTrail, panel,
} from './art.js';

function pole(b, x, y) {
  b.rectA(x + 3, y + 4, 4, 4, '#000000', 0.4);
  b.bar(x - 9, y, x + 9, y, 2, WOOD);
  b.shade(x, y, 2.6, 2.6, [OUT]);
  b.shade(x, y, 2, 2, WOOD);
}

function tree(b, cx, cy, r, seed) {
  const L = ramp('#243424', 6, 0.7, 0.3);
  b.shade(cx + 5, cy + 6, r, r * 0.9, ['#0c100b'], 0, 0.5, seed);
  for (let i = 0; i < 7; i++) {
    const a = hash2(i, seed, 3) * Math.PI * 2;
    const d = r * 0.5 * hash2(i, seed, 4);
    b.shade(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 0.6, r * 0.58, L, 0, 0.6, seed + i);
  }
}

function dirtRoad(b, y0, y1) {
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < b.w; x++) {
      const edge = Math.min(y - y0, y1 - 1 - y);
      if (edge < 2 && bayer(x, y) < 0.5) continue;
      let k = 2 + (fbm(x / 8, y / 8, 213) - 0.5) * 2.4;
      if (y === y0 + 5 || y === y0 + 6 || y === y1 - 6 || y === y1 - 7) k -= 1; // 車轍
      b.set(x, y, DIRT[clamp(Math.round(k), 0, 4)]);
    }
  }
}

function hud(g) {
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  // 左上：燃料、速度
  panel(g, 6, 6, 124, 60);
  g.fillStyle = '#c8c0a8';
  g.fillText('燃料', 11, 9);
  // 檔位：慢（走路的殭屍也追得上，省燃料）、中（只有跑屍、狗、跳屍追得上）、快（追不上，燃料兩倍）
  g.fillText('檔位', 11, 37);
  ['慢', '中', '快'].forEach((s, i) => {
    const x = 36 + i * 30;
    g.fillStyle = i === 1 ? '#c8a050' : '#2a2620';
    g.fillRect(x, 36, 26, 13);
    g.fillStyle = i === 1 ? '#16140f' : '#8a8270';
    g.fillText(s, x + 8, 37);
  });
  g.fillStyle = '#8a8270';
  g.fillText('只有跑屍追得上', 11, 51);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i < 5 ? '#d8883a' : '#2a2620';
    g.fillRect(36 + i * 11, 11, 9, 7);
    if (i < 5) {
      g.fillStyle = '#ffc070';
      g.fillRect(36 + i * 11, 11, 9, 1);
    }
  }
  g.fillStyle = '#c8c0a8';
  g.fillText('速度', 11, 23);
  g.fillStyle = '#e8e0c8';
  g.fillText('18 km/h', 36, 23);
  g.fillStyle = '#8a8270';
  g.fillText('5/8', 104, 23);
  // 上面中間：這一段路
  const x0 = 200;
  const x1 = 440;
  panel(g, x0, 6, x1 - x0, 32);
  g.fillStyle = '#c8c0a8';
  g.fillText('林場站', x0 + 6, 9);
  const t = '舊礦場';
  g.fillText(t, x1 - 6 - g.measureText(t).width, 9);
  g.fillStyle = '#8a8270';
  g.fillText('還有 1.4 km', 286, 9);
  const ry = 29;
  g.fillStyle = '#5a5244';
  g.fillRect(x0 + 8, ry, x1 - x0 - 16, 2);
  for (let x = x0 + 8; x < x1 - 8; x += 6) g.fillRect(x, ry - 1, 1, 4);
  g.fillStyle = '#c8a050';
  g.fillRect(x0 + 8, ry, (x1 - x0 - 16) * 0.62, 2);
  // 霧（從後面追上來）
  const grad = g.createLinearGradient(x0 + 2, 0, x0 + 64, 0);
  grad.addColorStop(0, 'rgba(190,196,200,0.9)');
  grad.addColorStop(1, 'rgba(190,196,200,0)');
  g.fillStyle = grad;
  g.fillRect(x0 + 2, ry - 6, 62, 10);
  g.fillStyle = '#1a1c1e';
  g.fillText('霧', x0 + 10, ry - 7);
  // 火車的小圖示
  const tx = Math.round(x0 + 8 + (x1 - x0 - 16) * 0.62);
  g.fillStyle = OUT;
  g.fillRect(tx - 7, ry - 6, 12, 7);
  g.fillStyle = '#3a5a48';
  g.fillRect(tx - 6, ry - 5, 6, 5);
  g.fillStyle = '#8a2a22';
  g.fillRect(tx, ry - 5, 4, 5);
  g.fillStyle = '#ffe9a0';
  g.fillRect(tx + 3, ry - 4, 1, 2);
  // 警告
  g.font = '11px Cubic';
  const warn = '殭屍上車了！平車';
  const ww = g.measureText(warn).width;
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(320 - ww / 2 - 6, 44, ww + 12, 15);
  g.fillStyle = '#ff7060';
  g.fillText(warn, 320 - ww / 2, 46);
}

export function render(sprites, time) {
  const b = new Buf(W, H);
  grass(b, 0, 0, W, H);
  dirtRoad(b, 300, 322);
  ballast(b, 0, CY - 58, W, CY + 62);
  track(b, -4, W, CY, true, false);
  for (let x = 30; x < W; x += 96) pole(b, x, 96);
  tree(b, 70, 34, 18, 1);
  tree(b, 250, 26, 20, 2);
  tree(b, 420, 40, 16, 3);
  tree(b, 600, 22, 22, 4);
  bush(b, 160, 70, 10, 5);
  bush(b, 520, 330, 12, 6);
  bush(b, 300, 344, 10, 7);
  tree(b, 130, 350, 18, 8);
  // 地面都在往後跑：糊掉
  motionBlur(b, 0, H, 5, [...GRASS, ...DIRT, ...BALLAST, ...WOOD.slice(0, 4), '#0c100b', '#1a2418', '#243424', '#2e4030']);
  // 和行進方向平行的不會糊：鋼軌、電線
  track(b, -4, W, CY, false, true);
  for (const wy of [92, 97, 101]) for (let x = 0; x < W; x++) b.set(x, wy, hash2(x, wy, 223) < 0.5 ? '#141614' : '#1e211e');
  trail(b, 60, 252, 60);
  trail(b, 300, 266, 40);

  trainShadow(b);
  wagonLiving(b);
  gangway(b, 192, 208);
  flatcar(b, 1.29);
  // 平車上：被扯掉的沙包、血
  b.rect(244, TY + 2, 18, 14, '#2a2418');
  b.shade(252, TY + 10, 5, 3, ramp('#6a5f48', 5), 0, 0.2, 9);
  splat(b, 252, TY + 22, 1.6, 11);
  gangway(b, 384, 400);
  tender(b);
  b.rect(480, CY - 13, 9, 26, OUT);
  diamondPlate(b, 480, CY - 12, 9, 24);
  locomotive(b);

  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  const img = g.createImageData(W, H);
  img.data.set(b.d);
  g.putImageData(img, 0, 0);

  const put = (spr, x, y, a, s = 1) => {
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.rotate(a);
    g.scale(s, s);
    g.drawImage(spr, -10, -10);
    g.restore();
  };
  const shadowAt = (x, y, s = 1, al = 1) => {
    g.globalAlpha = al;
    g.drawImage(sprites.charShadow, Math.round(x - 7 * s + 2), Math.round(y - 5 * s + 3), 14 * s, 10 * s);
    g.globalAlpha = 1;
  };
  // 被甩下車的
  g.drawImage(sprites.corpse.zombie, 30, 244);
  // 外面追車的（往右跑）
  const chasers = [
    ['runner', 150, 262, -0.35], ['runner', 206, 288, -0.5], ['runner', 372, 300, -0.75], ['dog', 452, 272, -0.6],
    ['runner', 540, 256, -1.4], ['runner', 186, 104, 0.35], ['runner', 470, 112, 0.6], ['jumper', 588, 120, 1.1],
    // 走路的追不上：落在後面（左邊）
    ['zombie', 18, 282, -0.1], ['zombie', 44, 318, 0], ['zombie', 10, 110, 0.1], ['crawler', 70, 338, 0],
  ];
  for (const [k, x, y, a] of chasers) {
    shadowAt(x, y);
    put(sprites.beast[k][hash2(x, y, 1) < 0.5 ? 0 : 1], x, y, a);
  }
  // 扒在生活車廂窗戶上的（腳拖在地上）
  shadowAt(64, 232);
  put(sprites.beast.runner[0], 64, 231, -Math.PI / 2);
  // 爬過沙包的
  put(sprites.beast.zombie[1], 252, TY + 9, Math.PI / 2 + 0.2);
  // 半空中跳上平車的（比較大＝比較高，影子掉在後面的地上）
  shadowAt(326, 262, 0.8, 0.6);
  put(sprites.beast.jumper[1], 320, 238, -1.75, 1.3);
  // 玩家
  shadowAt(66, 196);
  put(sprites.soldier.pc0.rifle, 66, 194, Math.PI / 2);
  shadowAt(287, 164);
  put(sprites.soldier.pc1.rifle, 287, 162, 1.29);
  shadowAt(240, TY + 30);
  put(sprites.soldier.pc2.shotgun, 240, TY + 30, -1.25);
  shadowAt(506, CY - 2);
  put(sprites.soldier.pc3.pistol, 506, CY - 2, 0);

  const after = new Buf(W, H, g.getImageData(0, 0, W, H).data);
  for (const [, x, y] of chasers) if (y > 200) dust(after, x - 6, y + 4, 4, x);
  dust(after, 56, 238, 6, 3);
  for (const [k, x, y] of chasers) if (k !== 'zombie' && k !== 'crawler') speedLines(after, x - 4, y, 3, 10, y);
  speedLines(after, 310, 238, 4, 22, 9);
  // 開槍：砲塔打跳上來的、窗邊的打扒窗的、霰彈打爬沙包的
  const ta = 1.29;
  const mx = 300 + Math.cos(ta) * 25;
  const my = CY + Math.sin(ta) * 25;
  tracer(after, mx, my, 370, 296);
  tracer(after, mx, my, 318, 236);
  muzzle(after, mx, my, ta, 1.2);
  tracer(after, 66, 206, 64, 226);
  muzzle(after, 66, 205, Math.PI / 2, 0.9);
  muzzle(after, 246, TY + 22, -1.25, 1.1);
  splat(after, 64, 228, Math.PI / 2, 21);
  splat(after, 318, 240, 1.2, 23);
  splat(after, 252, TY + 12, -1.3, 25);
  smokeTrail(after, 604, CY);
  lighting(after, time, [
    { x: 96, y: CY, r: 52, c: '#ffb35c', k: 0.95 },
    { x: 112, y: TY + 29, r: 26, c: '#ff7a2a', k: 0.9 },
    { x: 534, y: CY, r: 30, c: '#ff8a30', k: 1.1 },
    { x: 621, y: CY, r: 170, c: '#fff0c8', k: 1, a: 0, w: 0.3 },
    { x: mx, y: my, r: 40, c: '#ffd080', k: 1.1, day: 0.45 },
    { x: 66, y: 206, r: 30, c: '#ffd080', k: 1, day: 0.45 },
    { x: 246, y: TY + 22, r: 30, c: '#ffd080', k: 1, day: 0.45 },
  ]);
  const img2 = g.createImageData(W, H);
  img2.data.set(after.d);
  g.putImageData(img2, 0, 0);
  hud(g);
  return cv;
}
