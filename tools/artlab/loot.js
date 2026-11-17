// 搜刮站（美術實驗）：火車停在白石鎮的小站（上面），大家下車搜鎮上的房子、車子、雜貨店。
// 走進去的房子屋頂會掀開（看得到裡面）。汽笛倒數到 0 屍潮就來了，要趕快回車上。
import { hash2 } from '/src/sim/rng.js';
import {
  W, H, CY, TY, OUT, Buf, ramp, mix, fbm, bayer, clamp, grass, ballast, track, bush, lampPost, crate, barrel, trainParts, composite,
  canvasOf, grab, putBack, spritePen, lighting, smoke, splat, blood, panel, text, CONC, PLANK, WOOD, STEEL, BLACK, GLASS, OLIVE,
} from './art.js';

const DY = -112; // 火車往上移
const ASPH = ramp('#303235', 6, 0.5, 0.25);

function platformStrip(b, y0, y1) {
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      let k = 3 + (hash2(Math.floor(x / 40), 0, 601) - 0.5) + (fbm(x / 10, y / 10, 603) - 0.5) * 1.6 + (hash2(x, y, 605) - 0.5) * 0.8;
      if (x % 40 === 0) k = 1;
      if (y - y0 < 6) {
        b.set(x, y, (x % 4 === 1 || x % 4 === 2) && (y - y0 === 2 || y - y0 === 4) ? '#d8b448' : '#b8942e');
        continue;
      }
      b.set(x, y, CONC[clamp(Math.round(k), 0, 6)]);
    }
  }
}

function road(b, y0, y1) {
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      let k = 2.6 + (fbm(x / 12, y / 12, 611) - 0.5) * 2 + (hash2(x, y, 613) - 0.5) * 1.1;
      if (fbm(x / 30, y / 6, 615) > 0.7) k -= 1; // 補過的柏油
      let c = ASPH[clamp(Math.round(k), 0, 5)];
      const mid = Math.floor((y0 + y1) / 2);
      if ((y === mid || y === mid + 1) && Math.floor(x / 14) % 2 === 0) c = hash2(x, y, 617) < 0.2 ? '#7a6a30' : '#b8a040'; // 中線（舊了）
      if (y === y0 + 2 || y === y1 - 3) c = hash2(x, y, 619) < 0.3 ? ASPH[4] : '#a8a8a0';
      b.set(x, y, c);
    }
  }
  // 裂縫、坑洞、人孔蓋
  for (let i = 0; i < 9; i++) {
    let x = 20 + hash2(i, 1, 621) * 600;
    let y = y0 + 4 + hash2(i, 2, 621) * (y1 - y0 - 8);
    for (let k = 0; k < 14; k++) {
      b.set(x, y, ASPH[0]);
      x += 1;
      y += hash2(i, k, 623) < 0.5 ? 1 : -1;
    }
  }
  for (const [x, y] of [[250, y0 + 30], [470, y0 + 12]]) {
    b.shade(x, y, 6, 3.5, ['#121314'], 0, 0.4, x);
    b.shade(x, y + 1, 4, 2, ['#1c2a30', '#2a3a40']);
  }
  b.shade(330, y0 + 16, 5.6, 5.6, [OUT]);
  b.shade(330, y0 + 16, 5, 5, STEEL);
  for (let k = -3; k <= 3; k += 2) for (let j = -3; j <= 3; j++) if (k * k + j * j < 16) b.set(330 + k, y0 + 16 + j, STEEL[1]);
}

function sidewalk(b, y0, y1) {
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      let k = 3 + (hash2(Math.floor(x / 10), Math.floor((y - y0) / 10), 625) - 0.5) + (hash2(x, y, 627) - 0.5) * 0.7;
      if (x % 10 === 0 || (y - y0) % 10 === 0) k = 1.5;
      b.set(x, y, CONC[clamp(Math.round(k), 0, 6)]);
    }
  }
}

// 斜屋頂：屋脊橫的，上半面亮、下半面暗；瓦片一排一排；煙囪
function gableRoof(b, x0, y0, x1, y1, base, opts = {}) {
  const R = ramp(base, 6, 0.6, 0.3);
  b.rectA(x0 + 5, y0 + 6, x1 - x0, y1 - y0, '#000000', 0.42);
  b.rect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2, OUT);
  const ridge = Math.floor((y0 + y1) / 2);
  for (let y = y0; y < y1; y++) {
    const top = y < ridge;
    const r = Math.floor(Math.abs(y - ridge) / 5);
    const ry = Math.abs(y - ridge) % 5;
    for (let x = x0; x < x1; x++) {
      const ox = x + (r & 1) * 4;
      let k = (top ? 3.6 : 1.8) + (hash2(Math.floor(ox / 8), r + (top ? 0 : 50), 631) - 0.5) * 1.2;
      if (ry === 4) k -= 1.2;
      if (ox % 8 === 0) k -= 0.8;
      if (fbm(x / 10, y / 10, 633 + x0) > 0.7) k -= 1; // 青苔、髒
      if (y === ridge || y === ridge - 1) k = top ? 4.5 : 0.5;
      if (opts.hole && Math.hypot(x - opts.hole[0], (y - opts.hole[1]) * 1.3) < opts.hole[2] + (hash2(x, y, 635) - 0.5) * 3) {
        b.set(x, y, '#0c0a08');
        continue;
      }
      b.set(x, y, R[clamp(Math.round(k), 0, 5)]);
    }
  }
  if (opts.chimney) {
    const [cx, cy] = opts.chimney;
    b.rect(cx - 1, cy - 1, 10, 10, OUT);
    b.bevel(cx, cy, 8, 8, ramp('#6a4a3a', 5), 2);
    b.rect(cx + 2, cy + 2, 4, 4, '#0c0a08');
  }
}

// 掀開屋頂的房子：牆、木地板、家具
function openHouse(b, x0, y0, x1, y1) {
  const WALL = ramp('#8a7a64', 6, 0.6, 0.3);
  b.rectA(x0 + 4, y0 + 5, x1 - x0, y1 - y0, '#000000', 0.4);
  // 地板（橫的木板）
  for (let y = y0; y < y1; y++) {
    const row = Math.floor((y - y0) / 4);
    for (let x = x0; x < x1; x++) {
      let k = 2 + (hash2(row, Math.floor((x + row * 13) / 30), 641) < 0.3 ? 1 : 0);
      if ((y - y0) % 4 === 3 || (x + row * 13) % 30 === 0) k = 0;
      else if ((y - y0) % 4 === 0) k++;
      b.set(x, y, PLANK[clamp(k, 0, 5)]);
    }
  }
  // 地毯、桌子、椅子、床、櫃子、冰箱
  for (let y = y0 + 40; y < y0 + 70; y++) for (let x = x0 + 40; x < x0 + 90; x++) b.set(x, y, (x + y) % 6 === 0 ? '#5a6a7a' : (x < x0 + 42 || x > x0 + 87 || y < y0 + 42 || y > y0 + 67) ? '#2a3442' : '#3e4c5c');
  b.rectA(x0 + 54, y0 + 47, 24, 16, '#000000', 0.35);
  b.rect(x0 + 51, y0 + 45, 24, 16, OUT);
  b.bevel(x0 + 52, y0 + 46, 22, 14, ramp('#7a5a3a', 6, 0.6, 0.3), 3);
  for (const [cx, cy] of [[x0 + 47, y0 + 50], [x0 + 79, y0 + 56]]) {
    b.rect(cx - 1, cy - 1, 8, 8, OUT);
    b.bevel(cx, cy, 6, 6, WOOD, 3);
  }
  b.rect(x0 + 104, y0 + 70, 32, 20, OUT);
  b.bevel(x0 + 105, y0 + 71, 30, 18, ramp('#4a5560', 5), 2);
  b.shade(x0 + 110, y0 + 80, 3, 6, ramp('#c8c4b4', 5));
  for (let y = y0 + 72; y < y0 + 88; y++) for (let x = x0 + 116; x < x0 + 134; x++) b.set(x, y, (x + y) % 5 === 0 ? '#4a6a3a' : '#5e8048');
  // 櫃子（正在搜的）
  b.rect(x0 + 12, y0 + 9, 26, 12, OUT);
  b.bevel(x0 + 13, y0 + 10, 24, 10, ramp('#6a4a32', 6, 0.6, 0.3), 3);
  b.rect(x0 + 24, y0 + 10, 1, 10, WOOD[0]);
  b.set(x0 + 22, y0 + 15, '#c8a860');
  b.set(x0 + 26, y0 + 15, '#c8a860');
  // 冰箱、醫藥箱
  b.rect(x0 + 112, y0 + 9, 18, 16, OUT);
  b.bevel(x0 + 113, y0 + 10, 16, 14, ramp('#c8c8c0', 5, 0.4, 0.15), 2);
  b.rect(x0 + 127, y0 + 13, 1, 6, STEEL[1]);
  b.rect(x0 + 8, y0 + 70, 14, 12, OUT);
  b.bevel(x0 + 9, y0 + 71, 12, 10, ramp('#d0ccc0', 5, 0.4, 0.15), 2);
  b.rect(x0 + 14, y0 + 73, 2, 6, '#c8453a');
  b.rect(x0 + 12, y0 + 75, 6, 2, '#c8453a');
  // 地上的碎玻璃、翻倒的椅子
  for (let i = 0; i < 12; i++) b.set(x0 + 60 + hash2(i, 1, 643) * 30, y1 - 4 - hash2(i, 2, 643) * 8, GLASS[3]);
  // 牆（8 像素厚）：上面有門口、窗戶
  const wall = (x, y, w, h) => {
    b.rect(x - 1, y - 1, w + 2, h + 2, OUT);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let k = 3;
      if (j === 0 || i === 0) k = 5;
      else if (j === h - 1 || i === w - 1) k = 1;
      if (hash2(x + i, y + j, 645) < 0.08) k--;
      b.set(x + i, y + j, WALL[k]);
    }
  };
  wall(x0 - 8, y0 - 8, 48, 8);
  wall(x0 + 66, y0 - 8, x1 - x0 - 58, 8); // 門口在 x0+40～x0+66
  wall(x0 - 8, y1, x1 - x0 + 16, 8);
  wall(x0 - 8, y0, 8, y1 - y0);
  wall(x1, y0, 8, y1 - y0);
  wall(x0 + 92, y0, 6, 40); // 隔間
  for (const [x, y, w, h] of [[x0 + 100, y0 - 7, 18, 6], [x0 + 6, y1 + 1, 18, 6], [x1 + 1, y0 + 40, 6, 18]]) {
    b.rect(x, y, w, h, GLASS[1]);
    for (let i = 0; i < w; i++) b.set(x + i, y + (i % 4 === 0 ? 1 : 0), GLASS[3]);
  }
  // 地板靠牆的陰影
  for (let i = 0; i < 4; i++) for (let x = x0; x < x1; x++) b.blend(x, y0 + i, '#05060a', 0.4 * (1 - i / 4));
}

// 平的屋頂（雜貨店）：碎石、女兒牆、冷氣機、遮雨棚
function shop(b, x0, y0, x1, y1) {
  b.rectA(x0 + 5, y0 + 6, x1 - x0, y1 - y0, '#000000', 0.42);
  b.rect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2, OUT);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const edge = x - x0 < 4 || x1 - x < 5 || y - y0 < 4 || y1 - y < 5;
      let k = edge ? (x - x0 < 2 || y - y0 < 2 ? 5 : 4) : 2.4 + (hash2(x, y, 651) - 0.5) * 1.6;
      if (!edge && fbm(x / 12, y / 12, 653) > 0.68) k -= 1;
      b.set(x, y, CONC[clamp(Math.round(k), 0, 6)]);
    }
  }
  b.rect(x0 + 20, y0 + 20, 22, 16, OUT);
  b.bevel(x0 + 21, y0 + 21, 20, 14, STEEL, 3);
  b.shade(x0 + 31, y0 + 28, 5, 5, BLACK);
  for (let a = 0; a < 6; a++) b.bar(x0 + 31, y0 + 28, x0 + 31 + Math.cos(a) * 4, y0 + 28 + Math.sin(a) * 4, 1, STEEL);
  b.rect(x0 + 90, y0 + 50, 10, 10, OUT);
  b.bevel(x0 + 91, y0 + 51, 8, 8, STEEL, 2);
  // 遮雨棚（紅白條紋，朝馬路）
  for (let y = y0 - 12; y < y0; y++) {
    for (let x = x0 + 8; x < x1 - 8; x++) {
      const s = Math.floor((x - x0) / 8) % 2;
      let c = s ? '#b83a30' : '#d8d0c0';
      if (y === y0 - 12) c = OUT;
      else if (y === y0 - 11) c = s ? '#d85a48' : '#f0eadc';
      else if (y === y0 - 1) c = s ? '#7a2420' : '#a8a090';
      b.set(x, y, c);
    }
  }
  b.rectA(x0 + 8, y0, x1 - x0 - 16, 4, '#000000', 0.4);
}

// 車（俯視，面向右）：畫在小畫布上，之後旋轉貼上去
function car(color, burnt = false) {
  const b = new Buf(36, 20);
  const R = burnt ? ramp('#2a2420', 5, 0.5, 0.2) : ramp(color, 6, 0.6, 0.3);
  for (const [x, y] of [[6, 1], [6, 16], [25, 1], [25, 16]]) b.rect(x, y, 6, 3, '#121214');
  b.rect(1, 2, 34, 16, OUT);
  for (let y = 3; y < 17; y++) {
    for (let x = 2; x < 34; x++) {
      if ((x === 2 || x === 33) && (y === 3 || y === 16)) continue;
      const n = (y - 9.5) / 7;
      let k = Math.round(2.6 - n * 1.6 + (bayer(x, y) - 0.5) * 0.6);
      if (burnt && hash2(x, y, 661) < 0.3) k = 0;
      if (burnt && fbm(x / 3, y / 3, 663) > 0.62) {
        b.set(x, y, hash2(x, y, 665) < 0.5 ? '#6a3a1e' : '#4a2a16');
        continue;
      }
      b.set(x, y, R[clamp(k, 0, R.length - 1)]);
    }
  }
  // 車頂、擋風玻璃、後窗
  for (let y = 5; y < 15; y++) {
    for (let x = 11; x < 25; x++) {
      if (x < 15) b.set(x, y, burnt ? '#0c0a08' : (x + y) % 6 === 0 ? GLASS[3] : GLASS[1]);
      else if (x > 21) b.set(x, y, burnt ? '#0c0a08' : GLASS[1]);
      else b.set(x, y, R[clamp(Math.round(3.2 - ((y - 9.5) / 5) * 1.2), 0, R.length - 1)]);
    }
  }
  if (!burnt) {
    b.set(33, 4, '#e8e0b0');
    b.set(33, 15, '#e8e0b0');
    b.set(2, 4, '#a8322a');
    b.set(2, 15, '#a8322a');
    b.set(14, 2, OUT);
    b.set(14, 17, OUT);
  }
  return canvasOf(b)[0];
}

function jerrycan() {
  const b = new Buf(8, 10);
  b.rect(0, 1, 8, 9, OUT);
  b.bevel(1, 2, 6, 7, ramp('#8a2a22', 5), 2);
  b.rect(2, 0, 3, 2, OUT);
  b.set(3, 4, '#c84a3a');
  b.set(4, 5, '#c84a3a');
  return canvasOf(b)[0];
}

export function render(sprites) {
  const b = new Buf(W, H);
  grass(b, 0, 0, W, H);
  ballast(b, 0, CY + DY - 58, W, CY + DY + 62);
  track(b, -4, W, CY + DY);
  platformStrip(b, 122, 146);
  sidewalk(b, 146, 158);
  road(b, 158, 206);
  sidewalk(b, 206, 216);
  for (let x = 0; x < W; x++) for (let j = 0; j < 3; j++) b.blend(x, 146 + j, '#000000', 0.3 - j * 0.1);
  // 房子
  gableRoof(b, 14, 236, 132, 330, '#7a3a2c', { chimney: [100, 248] });
  openHouse(b, 164, 236, 300, 330);
  gableRoof(b, 330, 238, 450, 334, '#4a5058', { hole: [380, 300, 9] });
  shop(b, 476, 236, 630, 324);
  // 籬笆、樹叢、垃圾、信箱
  bush(b, 150, 346, 10, 31);
  bush(b, 316, 228, 8, 32);
  bush(b, 462, 346, 11, 33);
  for (let i = 0; i < 5; i++) {
    const x = 22 + i * 9;
    b.shade(x, 222, 4, 3.4, [OUT]);
    b.shade(x, 222, 3.4, 2.8, ramp('#2a2c2a', 5));
  }
  b.rect(140, 218, 6, 5, OUT);
  b.bevel(141, 219, 4, 3, ramp('#3a5a8a', 5), 2);
  lampPost(b, 60, 152);
  lampPost(b, 400, 152);
  crate(b, 600, 214, 14, 11);
  barrel(b, 486, 216, 5, ramp('#3a5468', 5));
  blood(b, 230, 190, 6, 671);
  blood(b, 520, 176, 5, 673);
  // 火車（往上移）
  const t = new Buf(W, H);
  trainParts(t, 1.7);
  composite(b, t, 0, DY);

  const [cv, g] = canvasOf(b);
  const pen = spritePen(g, sprites);
  // 車子（轉一個角度貼上去）
  for (const [spr, x, y, a] of [[car('#8a3a32'), 92, 172, 0.08], [car('#4a5a6a'), 382, 190, -0.35], [car('', true), 566, 172, 3.0]]) {
    g.drawImage(sprites.charShadow, x - 14, y - 4, 32, 16);
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.drawImage(spr, -18, -10);
    g.restore();
  }
  // 站牌
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  g.fillStyle = OUT;
  g.fillRect(279, 129, 54, 13);
  g.fillStyle = '#2a4a72';
  g.fillRect(280, 130, 52, 11);
  text(g, '白石鎮', 288, 130, '#e8e4d8');
  // 殭屍（在鎮上晃）
  for (const [k, x, y, a] of [['zombie', 200, 176, 0.4], ['zombie', 300, 196, 2.8], ['runner', 434, 178, -2.6], ['crawler', 380, 210, -1.2], ['zombie', 470, 300, 1.6], ['bloater', 600, 196, 3.4], ['zombie', 40, 350, -1.2], ['spitter', 340, 350, -1.6]]) {
    pen.both(sprites.beast[k][x & 1], x, y, a);
  }
  // 玩家：屋裡搜櫃子的、提著油桶跑回去的、月台上守著的、平車上的砲塔
  pen.both(sprites.soldier.pc0.unarmed, 189, 262, -Math.PI / 2);
  pen.both(sprites.soldier.pc1.pistol, 258, 196, -Math.PI / 2 - 0.4);
  g.drawImage(jerrycan(), 262, 200);
  pen.both(sprites.soldier.pc2.rifle, 180, 134, 0.9);
  pen.both(sprites.soldier.pc3.rifle, 290, CY + DY - 14, 1.7);
  const after = grab(g);
  smoke(after, 604, CY + DY);
  splat(after, 434, 178, 0.5, 677);
  lighting(after, 'day', [{ x: 621, y: CY + DY, r: 120, c: '#fff0c8', k: 0.9, a: 0, w: 0.3 }]);
  putBack(g, after);
  // 搜櫃子的進度、可以搜的東西（閃一下）
  g.strokeStyle = '#2a2620';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(189, 246, 6, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#ffd060';
  g.beginPath();
  g.arc(189, 246, 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.65);
  g.stroke();
  g.lineWidth = 1;
  for (const [x, y] of [[178, 255], [282, 251], [178, 312], [420, 186], [500, 212]]) {
    g.fillStyle = '#ffe9a0';
    g.fillRect(x, y - 2, 1, 5);
    g.fillRect(x - 2, y, 5, 1);
  }
  // 介面
  panel(g, 232, 6, 176, 34);
  text(g, '汽笛還有', 240, 9, '#c8c0a8');
  g.font = '22px Cubic';
  text(g, '0:42', 300, 12, '#ff8a70');
  g.font = '11px Cubic';
  text(g, '響了屍潮就來了', 350, 26, '#8a8270');
  panel(g, 6, 6, 150, 46);
  text(g, '白石鎮', 12, 9, '#e8d8a8');
  text(g, '燃料 ●●○　零件 ●○○', 12, 23, '#c8b890');
  text(g, '搜到：燃料 +2　零件 +6', 12, 37, '#9ad08a');
  return cv;
}
