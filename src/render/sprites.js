import { VIEW_W, VIEW_H } from '../config.js';
import { hash2 } from '../sim/rng.js';
import { PLAYER_COLORS } from '../data/players.js';
import { PASS_IDS } from '../data/trainpass.js';

// 所有像素圖都在這裡用程式畫出來，不需要外部圖檔。
// 之後要換成手繪或素材包，只要替換這個檔案回傳的圖。

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// '#rrggbb' → ImageData 用的 32 位元顏色（小端序：AABBGGRR）
export function hex(c, a = 255) {
  const n = parseInt(c.slice(1), 16);
  return (((a & 255) << 24) | ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255)) >>> 0;
}

export class Pix {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.d = new Uint32Array(w * h);
  }
  set(x, y, c) {
    x |= 0;
    y |= 0;
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c;
  }
  get(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : 0;
  }
  rect(x, y, w, h, c) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
  ellipse(cx, cy, rx, ry, c) {
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const dx = (i + 0.5 - cx) / rx;
        const dy = (j + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(i, j, c);
      }
    }
  }
  // 自動描邊：透明像素只要貼著有顏色的像素就塗上外框色
  outline(c) {
    const src = this.d.slice();
    const at = (x, y) => (x >= 0 && y >= 0 && x < this.w && y < this.h ? src[y * this.w + x] : 0);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (src[y * this.w + x] !== 0) continue;
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) this.d[y * this.w + x] = c;
      }
    }
  }
  toCanvas() {
    const cv = makeCanvas(this.w, this.h);
    const g = cv.getContext('2d');
    const img = g.createImageData(this.w, this.h);
    new Uint32Array(img.data.buffer).set(this.d);
    g.putImageData(img, 0, 0);
    return cv;
  }
}

// 依機率撒雜點：specks = [[顏色, 機率], ...]
function speckle(p, specks, seed) {
  const cols = specks.map(([c, prob]) => [hex(c), prob]);
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      let h = hash2(x, y, seed);
      for (const [c, prob] of cols) {
        if (h < prob) {
          p.set(x, y, c);
          break;
        }
        h -= prob;
      }
    }
  }
}

function floorTile(base, specks, seed, extra) {
  const p = new Pix(16, 16);
  p.rect(0, 0, 16, 16, hex(base));
  speckle(p, specks, seed);
  if (extra) extra(p, seed);
  return p.toCanvas();
}

// 地面的小裝飾（0.49）：落葉、小花、石子、樹枝、裂痕、污漬、紙屑。透明底的 16×16，照格子位置隨機放（renderer.js 的 renderChunk）
function decal(fn) {
  const p = new Pix(16, 16);
  fn(p);
  return p.toCanvas();
}
const dots = (p, pts, c) => {
  for (const [x, y] of pts) p.set(x, y, hex(c));
};
function buildDecor() {
  const grass = [
    decal((p) => { dots(p, [[4, 5], [6, 4], [5, 7], [10, 11], [12, 11]], '#3e4e2c'); dots(p, [[5, 5]], '#d8d0a0'); dots(p, [[11, 10]], '#c8b850'); }), // 小花
    decal((p) => { dots(p, [[3, 9], [4, 9], [4, 10]], '#7a5a2a'); dots(p, [[10, 4], [11, 5]], '#8a6a30'); dots(p, [[12, 12], [13, 12]], '#6a4a24'); }), // 落葉
    decal((p) => { dots(p, [[6, 6], [7, 5], [8, 6], [7, 7], [9, 8], [5, 8]], '#3a4a2a'); dots(p, [[7, 6]], '#4a5c34'); }), // 一叢草
    decal((p) => { p.rect(9, 9, 2, 2, hex('#55524a')); dots(p, [[9, 9]], '#6a665c'); dots(p, [[4, 12]], '#4a4740'); }), // 小石頭
  ];
  const dirt = [
    decal((p) => { p.rect(5, 6, 2, 2, hex('#5a5048')); dots(p, [[5, 6]], '#6e6458'); dots(p, [[11, 11]], '#4e463e'); dots(p, [[12, 4]], '#564c42'); }), // 石子
    decal((p) => { dots(p, [[4, 9], [5, 9], [6, 9], [7, 10], [8, 10], [9, 10], [7, 8]], '#3a2c1e'); }), // 小樹枝
    decal((p) => p.ellipse(8, 8, 3, 2, hex('#2f261c', 150))), // 濕的一塊
  ];
  const gravel = [decal((p) => { p.rect(4, 4, 2, 2, hex('#6a675e')); p.rect(10, 9, 3, 2, hex('#5e5b54')); dots(p, [[10, 9]], '#77746a'); })];
  const wood = [
    decal((p) => p.ellipse(8, 9, 4, 2.5, hex('#2e2218', 110))), // 污漬
    decal((p) => dots(p, [[3, 3], [12, 7]], '#8a8a86')), // 釘子
    decal((p) => { dots(p, [[6, 6], [7, 6], [8, 6], [9, 6], [6, 7]], '#d8d0b8'); }), // 紙屑
  ];
  const concrete = [
    decal((p) => dots(p, [[3, 4], [4, 5], [5, 5], [6, 6], [7, 7], [7, 8], [8, 9], [9, 9]], '#333636')), // 裂痕
    decal((p) => p.ellipse(9, 8, 4, 3, hex('#262828', 120))), // 油漬
    decal((p) => { p.rect(5, 10, 3, 2, hex('#c8c0a8')); dots(p, [[6, 10]], '#e0d8c0'); }), // 紙
  ];
  // 照地面的編號（sim/tiles.js 的 F）：草地、泥土、碎石、木地板、水泥、淺水、鐵軌、木板橋、柏油路
  return [grass, dirt, gravel, wood, concrete, null, null, wood, concrete];
}
// 每一種地面有幾成的格子放裝飾
export const DECOR_CHANCE = [0.14, 0.12, 0.08, 0.07, 0.09, 0, 0, 0.05, 0.08];

function woodPlanks(p, seed) {
  const seam = hex('#3a2c1f');
  for (let row = 0; row < 4; row++) {
    const y0 = row * 4;
    for (let x = 0; x < 16; x++) p.set(x, y0 + 3, seam);
    const jx = Math.floor(hash2(row, seed, 555) * 16);
    for (let y = y0; y < y0 + 3; y++) p.set(jx, y, seam);
  }
}

function concreteCrack(p, seed) {
  if (hash2(seed, 3, 77) > 0.5) return;
  const c = hex('#393b3b');
  let x = Math.floor(hash2(seed, 1, 77) * 12) + 2;
  let y = Math.floor(hash2(seed, 2, 77) * 12) + 2;
  for (let i = 0; i < 6; i++) {
    p.set(x, y, c);
    x += hash2(i, seed, 78) < 0.5 ? 1 : 0;
    y += hash2(i, seed, 79) < 0.6 ? 1 : -1;
  }
}

function waterRipples(p, seed) {
  const c = hex('#2f454c');
  for (let i = 0; i < 3; i++) {
    const x = Math.floor(hash2(i, seed, 91) * 12);
    const y = Math.floor(hash2(i, seed, 92) * 15);
    for (let k = 0; k < 3; k++) p.set(x + k, y, c);
  }
}

// 鐵軌：碎石道床 + 橫的枕木 + 一條鋼軌（兩格寬的軌道剛好是一對鋼軌）
function railTrack(p, seed) {
  const tie = hex('#3b2e22');
  const tieHi = hex('#4a3a2b');
  const off = Math.floor(hash2(seed, 5, 31) * 2);
  for (let x = off; x < 16; x += 5) {
    for (let y = 0; y < 16; y++) p.set(x, y, tie);
    for (let y = 0; y < 16; y++) p.set(x + 1, y, y % 5 === 0 ? tie : tieHi);
  }
  const rail = hex('#6b6d70');
  const railLo = hex('#2c2d30');
  for (let x = 0; x < 16; x++) {
    p.set(x, 7, rail);
    p.set(x, 8, railLo);
  }
}

// 木板橋：橫過橋面的木板，縫隙透出下面的水
function bridgePlanks(p, seed) {
  const gap = hex('#10191d');
  const dark = hex('#4a3826');
  for (let x = 0; x < 16; x += 4) {
    for (let y = 0; y < 16; y++) p.set(x, y, gap);
    if (hash2(x, seed, 44) < 0.35) for (let y = 0; y < 16; y++) p.set(x + 1, y, dark);
  }
}

// 藏匿點：半埋在落葉裡的舊背包
function stashSprite() {
  const p = new Pix(16, 16);
  p.ellipse(8, 9.5, 4.2, 3.4, hex('#4a4a2e'));
  p.rect(5, 6, 6, 2, hex('#5a5a36'));
  p.rect(7, 9, 2, 3, hex('#3a3a24'));
  p.set(4, 11, hex('#3b2e22'));
  p.set(12, 8, hex('#3b2e22'));
  p.set(11, 12, hex('#5a4a2a'));
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}

function variants(n, fn) {
  return Array.from({ length: n }, (_, v) => fn(v));
}

// 各種武器的像素（面向右，槍管沿著 y=10）。hands：左右手握的位置；short：單手短槍的姿勢
const GUN = '#1d1d20';
const GUN_HI = '#34343a';
const WOOD = '#6a4a2e';
export const WEAPON_ART = {
  unarmed: { short: true, hands: [[14, 9], [14, 11]], px: [] },
  pistol: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, GUN], [16, 10, GUN], [17, 10, GUN], [16, 9, GUN_HI], [15, 11, GUN]],
  },
  smg: {
    hands: [[14, 11], [17, 11]],
    px: [[12, 10, GUN_HI], ...row(13, 19, 10, GUN), [15, 11, GUN], [15, 12, GUN], [18, 9, GUN_HI]],
  },
  shotgun: {
    hands: [[14, 11], [17, 11]],
    px: [...row(11, 13, 10, WOOD), ...row(11, 12, 11, WOOD), ...row(14, 21, 10, GUN), ...row(14, 21, 9, GUN_HI), ...row(16, 18, 11, WOOD)],
  },
  rifle: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 12, 10, GUN_HI), [11, 11, GUN_HI], ...row(13, 21, 10, GUN), [16, 11, GUN], [16, 12, GUN], [17, 11, GUN], ...row(18, 19, 9, GUN_HI)],
  },
  // ---------- 第二批的槍 ----------
  revolver: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, GUN], [16, 10, '#4a4a52'], [17, 10, GUN], [18, 10, GUN], [16, 9, '#4a4a52'], [16, 11, '#4a4a52'], [15, 11, WOOD]],
  },
  machinepistol: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, GUN], [16, 10, GUN], [17, 10, GUN], [18, 10, GUN_HI], [16, 9, GUN_HI], [15, 11, GUN], [15, 12, GUN], [15, 13, GUN]],
  },
  smg45: {
    hands: [[14, 11], [17, 11]],
    px: [[12, 10, WOOD], [12, 11, WOOD], ...row(13, 19, 10, GUN), [16, 11, GUN], [16, 12, GUN], [16, 13, GUN], [19, 9, GUN_HI]],
  },
  // 消音手槍：手槍前面接一截滅音器
  pistolsil: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, GUN], [16, 10, GUN], [17, 10, GUN], [16, 9, GUN_HI], [15, 11, GUN], ...row(18, 21, 10, '#3a3a40')],
  },
  // 消音步槍：槍管換成粗的滅音器
  riflesil: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 12, 10, GUN_HI), [11, 11, GUN_HI], ...row(13, 19, 10, GUN), [16, 11, GUN], [16, 12, GUN], [17, 11, GUN], ...row(20, 24, 10, '#3a3a40'), ...row(20, 24, 9, '#2a2a30')],
  },
  smgsil: {
    hands: [[14, 11], [17, 11]],
    px: [[12, 10, GUN_HI], ...row(13, 18, 10, GUN), ...row(19, 22, 10, '#3a3a40'), ...row(19, 22, 9, '#2a2a30'), [15, 11, GUN], [15, 12, GUN]],
  },
  doublebarrel: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 14, 10, WOOD), ...row(11, 13, 11, WOOD), ...row(15, 21, 10, GUN), ...row(15, 21, 9, '#2a2a30')],
  },
  sawnoff: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, WOOD], [15, 11, WOOD], ...row(16, 19, 10, GUN), ...row(16, 19, 9, '#2a2a30')],
  },
  rifle556: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 12, 10, GUN), [11, 11, GUN], ...row(13, 22, 10, GUN), [16, 11, GUN], [16, 12, GUN], [17, 12, GUN], ...row(17, 18, 9, '#4a4a52')],
  },
  carbine: {
    hands: [[14, 11], [18, 11]],
    px: [...row(10, 13, 10, WOOD), ...row(10, 12, 11, WOOD), ...row(14, 21, 10, GUN), ...row(14, 18, 9, WOOD), [15, 11, GUN]],
  },
  dmr: {
    hands: [[13, 12], [19, 11]],
    px: [...row(10, 12, 11, GUN), ...row(11, 13, 10, GUN), ...row(14, 22, 10, GUN), ...row(15, 18, 9, '#2d2d34'), [16, 8, '#7fb0c0'], [16, 11, GUN], [16, 12, GUN]],
  },
  singleshot: {
    hands: [[13, 12], [18, 11]],
    px: [...row(10, 13, 11, WOOD), ...row(11, 14, 10, WOOD), ...row(15, 22, 10, GUN), [15, 9, GUN_HI]],
  },
  lmg: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 12, 10, GUN), [11, 11, GUN], ...row(13, 23, 10, GUN), ...row(14, 17, 11, '#3b3b2e'), ...row(14, 17, 12, '#3b3b2e'), [21, 11, GUN], [22, 12, GUN], ...row(18, 20, 9, GUN_HI)],
  },
  crossbow: {
    hands: [[14, 11], [17, 11]],
    px: [
      ...row(12, 19, 10, WOOD), [20, 10, '#9a9ca0'],
      [19, 7, GUN], [19, 8, GUN], [19, 9, GUN], [19, 11, GUN], [19, 12, GUN], [19, 13, GUN],
      [18, 8, '#cfc8b0'], [17, 9, '#cfc8b0'], [17, 11, '#cfc8b0'], [18, 12, '#cfc8b0'],
    ],
  },
  // ---------- 0.25 的新槍 ----------
  // 新款 .45 手槍：比一般手槍長一點、握把比較厚（雙排彈匣）
  pistol45: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, GUN], [16, 10, GUN], [17, 10, GUN], [18, 10, GUN], [16, 9, GUN_HI], [17, 9, GUN_HI], [15, 11, GUN], [15, 12, '#2a2a30']],
  },
  // 警用霰彈槍：黑色的槍托和護木，槍管下面一條管狀彈匣
  shotgunpolice: {
    hands: [[14, 11], [17, 11]],
    px: [...row(11, 13, 10, '#26262a'), ...row(11, 12, 11, '#26262a'), ...row(14, 22, 10, GUN), ...row(14, 21, 9, GUN_HI), ...row(16, 20, 11, '#3a3a40')],
  },
  // 新款衝鋒槍：短、方，彈匣在握把前面
  smgrapid: {
    hands: [[14, 11], [17, 11]],
    px: [[12, 10, GUN_HI], [12, 11, GUN_HI], ...row(13, 18, 10, GUN), ...row(13, 17, 9, '#2a2a30'), [16, 11, GUN], [16, 12, GUN], [16, 13, GUN], [14, 11, GUN]],
  },
  // 新款精準步槍：長槍管、上面有瞄準鏡、沙色的槍身
  marksman: {
    hands: [[13, 12], [19, 11]],
    px: [...row(10, 12, 11, '#7a6a48'), ...row(11, 13, 10, '#7a6a48'), ...row(14, 23, 10, GUN), ...row(15, 18, 9, '#2d2d34'), [16, 11, '#7a6a48'], [16, 12, '#7a6a48']],
  },
  // 軍規突擊步槍：橄欖色、槍管下面有護木和握把
  riflemil: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 12, 10, '#5a5440'), [11, 11, '#5a5440'], ...row(13, 22, 10, GUN), ...row(15, 19, 9, '#5a5440'), [16, 11, GUN], [16, 12, GUN], [19, 11, '#5a5440'], [19, 12, '#5a5440']],
  },
  // 霧光槍：銀色的短槍身，槍口一顆綠色的發光球
  raygun: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#8a9096'], [16, 10, '#8a9096'], [17, 10, '#8a9096'], [16, 9, '#b4bac0'], [17, 9, '#b4bac0'], [15, 11, '#5a6066'], [18, 10, '#7af068'], [19, 10, '#b8ffb0'], [18, 9, '#4ac040'], [18, 11, '#4ac040']],
  },
  // 氣爆炮：很粗的喇叭口、銅色的管子
  thundergun: {
    hands: [[14, 11], [17, 11]],
    px: [...row(11, 13, 10, '#5a4a3a'), ...row(14, 19, 10, '#a8783a'), ...row(14, 19, 9, '#c8984a'), ...row(15, 19, 11, '#8a6030'), [20, 8, '#c8984a'], [20, 9, '#a8783a'], [20, 10, '#a8783a'], [20, 11, '#a8783a'], [20, 12, '#8a6030'], [21, 7, '#c8984a'], [21, 13, '#8a6030']],
  },
  // 雷電槍：步槍身、前面兩圈銅線圈，尖端藍白色
  teslagun: {
    hands: [[14, 11], [18, 11]],
    px: [...row(11, 12, 10, GUN_HI), ...row(13, 21, 10, GUN), [16, 9, '#c8984a'], [16, 11, '#c8984a'], [19, 9, '#c8984a'], [19, 11, '#c8984a'], [22, 10, '#a8d8ff'], [16, 12, GUN]],
  },
  // ---------- 殭屍模式專用的一般槍（0.32） ----------
  // 氣動釘槍：黃色的機身、黑色的槍頭，下面一排釘條
  nailgun: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#d8a020'], [16, 10, '#d8a020'], [17, 10, '#2a2a2e'], [18, 10, '#2a2a2e'], [19, 10, '#8a8e92'], [16, 9, '#e8b830'], [17, 9, '#d8a020'], [15, 11, '#2a2a2e'], ...row(16, 19, 11, '#9a9ea2')],
  },
  // 槓桿步槍：木頭槍托和護木，握把下面一個槓桿的圈
  leverrifle: {
    hands: [[14, 11], [18, 11]],
    px: [...row(10, 13, 10, WOOD), ...row(10, 12, 11, WOOD), ...row(14, 22, 10, GUN), ...row(14, 16, 9, '#4a4a52'), ...row(17, 20, 11, WOOD), [15, 11, GUN], [15, 12, GUN], [16, 12, GUN]],
  },
  // 彈鼓霰彈槍：黑色的槍身，下面一個圓圓的大彈鼓
  drumshotgun: {
    hands: [[14, 11], [19, 11]],
    px: [...row(11, 13, 10, '#26262a'), ...row(11, 12, 11, '#26262a'), ...row(14, 21, 10, GUN), ...row(14, 20, 9, GUN_HI), ...row(16, 18, 11, '#4a4a52'), ...row(15, 19, 12, '#3a3a40'), ...row(16, 18, 13, '#3a3a40')],
  },
  // 彈鏈機槍：長槍管、有散熱孔的護套、左邊垂下一條黃銅色的彈鏈、槍口下面有腳架
  beltmg: {
    hands: [[14, 11], [19, 11]],
    px: [...row(10, 12, 10, GUN), [10, 11, GUN], ...row(13, 24, 10, GUN), ...row(14, 18, 9, GUN_HI), ...row(14, 18, 11, '#2a2a30'), [20, 10, '#4a4a52'], [22, 10, '#4a4a52'], [15, 12, '#c8a040'], [16, 12, '#a88030'], [14, 13, '#c8a040'], [15, 13, '#a88030'], [23, 11, GUN], [24, 12, GUN]],
  },
  // 雙槍：兩隻手各拿一把銀色的手槍（銀色才看得出是兩把）
  dualpistol: {
    short: true,
    hands: [[14, 9], [14, 11]],
    px: [...row(15, 18, 9, '#6a6a72'), [16, 8, '#9a9ea2'], [17, 8, '#9a9ea2'], ...row(15, 18, 11, '#6a6a72'), [16, 12, '#9a9ea2'], [17, 12, '#9a9ea2']],
  },
  // 反器材狙擊槍：很長的槍管、大瞄準鏡、槍口的制退器、腳架
  amr: {
    hands: [[13, 12], [19, 11]],
    px: [...row(9, 12, 11, '#4a4638'), ...row(10, 13, 10, '#4a4638'), ...row(14, 23, 10, GUN), ...row(15, 19, 9, '#2d2d34'), [15, 8, '#2d2d34'], [19, 8, '#7fb0c0'], [24, 9, GUN_HI], [24, 10, GUN_HI], [24, 11, GUN_HI], [21, 11, GUN], [22, 12, GUN], [16, 11, '#4a4638'], [16, 12, '#4a4638']],
  },
  // 榴彈發射器：粗短的大口徑槍管
  launcher: {
    hands: [[14, 11], [17, 11]],
    px: [...row(11, 13, 10, WOOD), [11, 11, WOOD], ...row(14, 21, 10, '#3e4a2e'), ...row(14, 21, 9, '#3e4a2e'), ...row(15, 21, 11, '#2e3822'), [21, 9, '#1d1d20'], [21, 10, '#1d1d20'], [21, 11, '#1d1d20']],
  },
  // 近戰武器：單手握在身體右前方，刀刃往前
  knife: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#3a2a1e'], [16, 10, '#8e9296'], [17, 10, '#a6aaae'], [18, 10, '#8e9296']],
  },
  machete: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#3a2a1e'], ...row(16, 20, 10, '#83878b'), ...row(17, 20, 9, '#adb1b5')],
  },
  axe: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 20, 10, WOOD), ...row(19, 21, 9, '#a8322a'), ...row(19, 21, 8, '#a8322a'), ...row(19, 21, 7, '#c8cacc'), [20, 11, '#6e211b']],
  },
  wrench: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 19, 10, '#a3392b'), ...row(15, 19, 11, '#7a2a20'), [20, 8, '#6e7276'], [20, 9, '#6e7276'], [20, 10, '#6e7276'], [20, 11, '#6e7276'], [20, 12, '#6e7276'], [21, 7, '#9aa0a6'], [22, 7, '#9aa0a6'], [23, 7, '#b4b8bc'], [21, 8, '#6e7276'], [22, 8, '#6e7276'], [23, 8, '#55595e'], [21, 9, '#c8a040'], [21, 10, '#a88030'], [21, 11, '#9aa0a6'], [22, 11, '#9aa0a6'], [21, 12, '#6e7276']],
  },
  hunting: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#7a4a2a'], [16, 9, '#c8a040'], [16, 10, '#c8a040'], [16, 11, '#c8a040'], ...row(17, 20, 10, '#d4d8dc'), ...row(17, 19, 9, '#8e9296'), [18, 8, '#6f7377']],
  },
  katana: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[13, 10, '#26262e'], [15, 10, '#26262e'], [16, 9, '#c8a040'], [16, 10, '#c8a040'], [16, 11, '#c8a040'], ...row(17, 21, 10, '#e8eef2'), ...row(21, 24, 9, '#e8eef2'), ...row(17, 20, 9, '#9aa4ae')],
  },
  sawknife: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#7d5a3a'], [16, 10, '#a8a8a0'], ...row(17, 20, 10, '#9a9ea2'), ...row(17, 20, 9, '#6e7276'), [17, 11, '#d0d4d8'], [19, 11, '#d0d4d8']],
  },
  ritual: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 10, '#2a1a14'], [16, 9, '#c8a24a'], [16, 10, '#c8a24a'], [16, 11, '#c8a24a'], ...row(17, 22, 10, '#aebcc6'), ...row(17, 21, 9, '#e2ecf0')],
  },
  // 0.89 火車模式的近戰武器（搜到的：球棒、鐵鏟、撬棍、十字鎬、大錘；自己做的：釘板棍、長矛、連枷、鋸片斧、道釘大錘、電擊棍、火把）
  bat: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 17, 10, '#8a6a42'), ...row(18, 21, 10, '#a8814f'), ...row(19, 21, 9, '#a8814f'), [22, 10, '#93703f']],
  },
  nailbat: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 17, 10, '#8a6a42'), ...row(18, 22, 10, '#b08a5a'), ...row(18, 22, 9, '#b08a5a'), [19, 8, '#d0d2d4'], [21, 8, '#d0d2d4'], [20, 11, '#d0d2d4'], [22, 11, '#d0d2d4']],
  },
  shovel: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 19, 10, WOOD), [20, 8, '#7a7e82'], [20, 9, '#7a7e82'], [20, 10, '#7a7e82'], [20, 11, '#7a7e82'], [20, 12, '#7a7e82'], [21, 9, '#9aa0a4'], [21, 10, '#9aa0a4'], [21, 11, '#9aa0a4']],
  },
  crowbar: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [[15, 11, '#4a4e56'], ...row(15, 20, 10, '#4a4e56'), [21, 9, '#5a5e66'], [21, 8, '#6a6e76']],
  },
  pickaxe: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 19, 10, WOOD), [20, 7, '#8a8e92'], [20, 8, '#6e7276'], [20, 9, '#6e7276'], [20, 10, '#6e7276'], [20, 11, '#6e7276'], [20, 12, '#6e7276'], [20, 13, '#8a8e92'], [21, 7, '#9aa0a4'], [21, 13, '#9aa0a4']],
  },
  sledge: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 19, 10, WOOD), ...row(20, 22, 8, '#55595e'), ...row(20, 22, 9, '#55595e'), ...row(20, 22, 10, '#55595e'), ...row(20, 22, 11, '#55595e'), ...row(20, 22, 12, '#55595e'), [21, 8, '#7a7e84'], [21, 9, '#7a7e84']],
  },
  spikehammer: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 19, 10, '#5a5e66'), ...row(20, 22, 8, '#4a3e36'), ...row(20, 22, 9, '#4a3e36'), ...row(20, 22, 10, '#4a3e36'), ...row(20, 22, 11, '#4a3e36'), ...row(20, 22, 12, '#4a3e36'), [23, 8, '#8a6a4a'], [23, 10, '#8a6a4a'], [23, 12, '#8a6a4a'], [21, 7, '#8a6a4a'], [21, 13, '#8a6a4a']],
  },
  spear: {
    hands: [[13, 12], [17, 10]],
    px: [...row(10, 20, 10, '#8a6a42'), [19, 10, '#c8c0a0'], ...row(21, 23, 10, '#a6aaae'), [22, 9, '#c8cacc']],
  },
  pipespear: {
    hands: [[13, 12], [17, 10]],
    px: [...row(10, 20, 10, '#6a6e76'), ...row(21, 23, 10, '#b4b8bc'), [22, 9, '#d0d4d8'], [22, 11, '#8e9296'], [24, 10, '#d0d4d8']],
  },
  flail: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 17, 10, '#5a5e66'), [18, 9, '#8a8e96'], [19, 8, '#8a8e96'], [20, 8, '#8a8e96'], [21, 7, '#55595e'], [22, 7, '#55595e'], [21, 6, '#55595e'], [22, 6, '#55595e'], [23, 6, '#8a8e96']],
  },
  sawaxe: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 20, 10, WOOD), [19, 8, '#b0b4b8'], [20, 8, '#b0b4b8'], [21, 8, '#b0b4b8'], [19, 9, '#b0b4b8'], [21, 9, '#b0b4b8'], [20, 9, '#55595e'], [19, 7, '#d0d4d8'], [21, 7, '#d0d4d8'], [22, 8, '#d0d4d8'], [20, 11, '#b0b4b8'], [21, 11, '#b0b4b8'], [21, 12, '#d0d4d8']],
  },
  baton: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 17, 10, '#2a2a30'), ...row(18, 21, 10, '#3a3a44'), [22, 10, '#7ad0ff'], [22, 9, '#bfe8ff'], [23, 10, '#bfe8ff']],
  },
  torch: {
    short: true,
    hands: [[14, 10], [14, 11]],
    px: [...row(15, 19, 10, WOOD), [20, 10, '#6a5a48'], [21, 9, '#ffb040'], [21, 10, '#ffd060'], [21, 11, '#ff9a40'], [22, 10, '#ff7a30'], [22, 9, '#ff7a30'], [23, 10, '#ff5a20']],
  },
  sniper: {
    hands: [[13, 12], [19, 11]],
    px: [...row(10, 13, 11, WOOD), ...row(11, 13, 10, WOOD), ...row(14, 23, 10, GUN), ...row(14, 17, 9, '#2d2d34'), [18, 9, '#7fb0c0'], [15, 11, GUN]],
  },
};

function row(x0, x1, y, c) {
  const out = [];
  for (let x = x0; x <= x1; x++) out.push([x, y, c]);
  return out;
}

// 俯視角色拿著某種武器，面向右（+x），中心在 (10,10)
// crouch：蹲下的樣子（從上面看：肩膀縮起來、背包露得比較多、頭往前低）
function soldier(pal, weaponType, crouch = false) {
  const art = WEAPON_ART[weaponType];
  const p = new Pix(25, 20);
  const body = hex(pal.body);
  const dark = hex(pal.bodyDark);
  if (crouch) {
    p.rect(5, 7, 4, 6, hex(pal.pack)); // 背包
    p.ellipse(9.6, 10, 3.6, 4.3, body); // 縮起來的肩膀
  } else {
    p.rect(5, 7, 3, 6, hex(pal.pack)); // 背包
    p.ellipse(10, 10, 3.2, 5.4, body); // 肩膀
  }
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 25; x++) {
      if (p.get(x, y) === body && x - 10 + (y - 10) > 2.5) p.set(x, y, dark);
    }
  }
  // 手臂：短槍兩手往前伸到一起；長槍一手在後面握把、一手在前面托著
  const arms = art.short
    ? [[12, 7], [13, 8], [14, 9], [12, 13], [13, 12], [14, 11]]
    : [[12, 7], [13, 7], [14, 8], [15, 9], [16, 10], [12, 13], [13, 12]];
  for (const [x, y] of arms) p.set(x, y, body);
  for (const [x, y, c] of art.px) p.set(x, y, hex(c));
  for (const [x, y] of art.hands) p.set(x, y, hex(pal.skin));
  if (crouch) {
    p.ellipse(11.2, 10, 2.2, 2.2, hex(pal.hair)); // 低頭往前
    p.set(10, 9, hex(pal.hairHi));
  } else {
    p.ellipse(10.5, 10, 2.4, 2.4, hex(pal.hair)); // 頭
    p.set(9, 9, hex(pal.hairHi));
    p.set(10, 8, hex(pal.hairHi));
  }
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}

// ---------- 1.38.0 火車模式的乘客：14 種一般的＋4 種搗蛋的，每一種長得不一樣（面向右，中心在 (10,10)） ----------
//   body 衣服（深的那一半自己算）、skin、hair、size：small 小孩／big 壯、hat：帽子（hard 安全帽、cap 鴨舌帽、beret 貝雷帽、chef 廚師帽、bun 髮髻、
//   bald 光頭、hood 兜帽、prop 竹蜻蜓帽、nurse 護士帽）、hatC 帽子的顏色、apron 圍裙、stripe 反光條、glasses 眼鏡（顏色）、shades 墨鏡、soot 臉上的煤灰、
//   nose 紅鼻子、tie 領帶、pack 背在後面的（包包的顏色）、item 手上的（bag 藥箱、shovel 鏟子、lamp 號誌燈、ledger 帳本、cane 柺杖、rifle 長槍、pistol 手槍、
//   machete 柴刀、selfie 自拍棒、bottle 酒瓶、dbag 名牌包）
export const PASS_LOOKS = {
  doctor: { body: '#e6e4dc', skin: '#d0a888', hair: '#3a2e24', glasses: '#bcd8e8', item: 'bag' },
  tech: { body: '#e07a20', skin: '#c89a78', hair: '#2a221a', hat: 'hard', hatC: '#f0c020', stripe: '#f0f0a0' },
  hunter: { body: '#5a6a3a', skin: '#c08a68', hair: '#3a2a1a', hat: 'cap', hatC: '#4a5a2e', item: 'rifle', camo: '#3a4626' },
  veteran: { body: '#5a6040', skin: '#b88a6a', hair: '#2a2a22', hat: 'beret', hatC: '#3a4a1e', item: 'machete' },
  smith: { body: '#7a5a3a', skin: '#c08868', hair: '#c08868', hat: 'bald', size: 'big', apron: '#3e2a1a' },
  stoker: { body: '#3a3a3c', skin: '#a07a60', hair: '#1e1a16', soot: '#1e1a18', item: 'shovel' },
  child: { body: '#c83a30', skin: '#e0b090', hair: '#3a2a1e', size: 'small' },
  granny: { body: '#7a4a8a', skin: '#d8b8a0', hair: '#c8c8c4', hat: 'bun', hatC: '#c8c8c4', item: 'cane' },
  dispatcher: { body: '#2a3a6a', skin: '#c89a78', hair: '#2a2218', hat: 'cap', hatC: '#1e2a50', item: 'lamp' },
  smuggler: { body: '#1e1e22', skin: '#a8846a', hair: '#141416', hat: 'hood', hatC: '#26262c', pack: '#4a3a2a' },
  accountant: { body: '#2a2e3a', skin: '#d0a888', hair: '#2a2420', glasses: '#bcd8e8', tie: '#a02a2a', item: 'ledger' },
  cook: { body: '#e6e4dc', skin: '#c89a78', hair: '#2a221a', hat: 'chef', hatC: '#f4f4f0', apron: '#c8c4b8' },
  police: { body: '#2a4a8a', skin: '#c89a78', hair: '#1e1a16', hat: 'cap', hatC: '#1a2a5a', badge: '#e8c040', item: 'pistol' },
  nurse: { body: '#8ac8e8', skin: '#e0b898', hair: '#3a2a20', hat: 'nurse', hatC: '#f4f4f0' },
  influencer: { body: '#30e0c8', skin: '#e0b898', hair: '#e8508a', item: 'selfie' },
  brat: { body: '#3a8ad8', skin: '#e8b890', hair: '#3a2a1a', size: 'small', hat: 'prop', hatC: '#d83a3a' },
  drunk: { body: '#6a5a46', skin: '#c89070', hair: '#8a8478', nose: '#e04040', item: 'bottle' },
  karen: { body: '#d8a8b8', skin: '#e0b898', hair: '#e0c070', shades: true, item: 'dbag' },
};

function passenger(L, crouch = false) {
  const p = new Pix(25, 20);
  const k = L.size === 'small' ? 0.78 : L.size === 'big' ? 1.18 : 1;
  const body = hex(L.body);
  const dark = hex(shade(L.body, -0.25));
  if (L.pack) p.rect(4, 6, 4, 8, hex(L.pack)); // 背在後面的大包包（走私販）
  if (crouch) p.ellipse(9.6, 10, 3.5 * k, 4.4 * k, body); // 坐著：縮起來
  else p.ellipse(10, 10, 3.2 * k, 5.4 * k, body);
  for (let y = 0; y < 20; y++) for (let x = 0; x < 25; x++) if (p.get(x, y) === body && x - 10 + (y - 10) > 2.5) p.set(x, y, dark);
  if (L.camo) for (const [x, y] of [[8, 7], [9, 12], [11, 6], [8, 13], [11, 14]]) if (p.get(x, y)) p.set(x, y, hex(L.camo)); // 迷彩
  if (L.stripe) for (let y = 5; y <= 15; y++) if (p.get(10, y)) p.set(10, y, hex(L.stripe)); // 反光背心
  if (L.apron) for (let y = 7; y <= 13; y++) for (const x of [12, 13]) if (p.get(x, y)) p.set(x, y, hex(L.apron)); // 圍裙（前面）
  // 手臂、手
  const arms = [[12, 7], [13, 8], [14, 9], [12, 13], [13, 12], [14, 11]];
  for (const [x, y] of arms) p.set(x, y, body);
  const skin = hex(L.skin);
  p.set(14, 9, skin);
  p.set(14, 11, skin);
  // 手上的東西
  const I = {
    bag: [[15, 11, '#e8e6de'], [16, 11, '#e8e6de'], [17, 11, '#e8e6de'], [15, 12, '#e8e6de'], [16, 12, '#c83030'], [17, 12, '#e8e6de']],
    shovel: [[15, 10, '#6a5a44'], [16, 10, '#6a5a44'], [17, 10, '#6a5a44'], [18, 10, '#6a5a44'], [19, 9, '#8a8e92'], [19, 10, '#8a8e92'], [19, 11, '#8a8e92'], [20, 10, '#8a8e92']],
    lamp: [[15, 9, '#3a3a3a'], [16, 9, '#e04030'], [16, 8, '#f0d040']],
    ledger: [[15, 10, '#6a4a2a'], [16, 10, '#6a4a2a'], [15, 11, '#6a4a2a'], [16, 11, '#e8e0c8']],
    cane: [[15, 12, '#7a5a3a'], [16, 12, '#7a5a3a'], [17, 13, '#7a5a3a'], [18, 13, '#7a5a3a'], [19, 14, '#7a5a3a']],
    rifle: [[14, 10, '#4a3420'], [15, 10, '#4a3420'], [16, 10, '#2a2a2a'], [17, 10, '#2a2a2a'], [18, 10, '#2a2a2a'], [19, 10, '#2a2a2a'], [20, 10, '#2a2a2a']],
    pistol: [[15, 10, '#2a2a2e'], [16, 10, '#2a2a2e']],
    machete: [[15, 11, '#5a4030'], [16, 11, '#b8bcc0'], [17, 12, '#b8bcc0'], [18, 12, '#b8bcc0']],
    selfie: [[15, 9, '#9a9a9a'], [16, 8, '#9a9a9a'], [17, 7, '#9a9a9a'], [18, 6, '#9a9a9a'], [19, 5, '#1a1a1e'], [19, 4, '#60c8ff']],
    bottle: [[15, 11, '#2e7a3a'], [16, 11, '#2e7a3a'], [17, 11, '#9ad0a0']],
    dbag: [[15, 12, '#e070a0'], [16, 12, '#e070a0'], [17, 12, '#e070a0'], [15, 13, '#e070a0'], [16, 13, '#f0d060'], [17, 13, '#e070a0']],
  }[L.item];
  for (const [x, y, c] of I ?? []) p.set(x, y, hex(c));
  // 頭（坐著：低頭往前）
  const hx = crouch ? 11 : 10.5;
  const hr = (crouch ? 2.2 : 2.4) * (L.size === 'small' ? 0.85 : 1);
  const hair = hex(L.hair);
  const hat = L.hatC ? hex(L.hatC) : hair;
  if (L.hat === 'chef') {
    p.ellipse(hx - 0.5, 10, hr + 0.6, hr + 0.6, hat); // 高高的廚師帽（從上面看是一團白的）
    p.set(Math.round(hx) - 2, 9, hex('#d8d8d0'));
    p.set(Math.round(hx) - 2, 11, hex('#d8d8d0'));
  } else if (L.hat === 'hood') {
    p.ellipse(hx - 0.3, 10, hr + 0.4, hr + 0.4, hat); // 兜帽
    p.set(Math.round(hx) + 2, 10, skin); // 臉從兜帽前面露出來
  } else {
    p.ellipse(hx, 10, hr, hr, L.hat === 'bald' ? skin : hair);
    if (L.hat === 'bald') p.set(Math.round(hx) - 1, 9, hex(shade(L.skin, 0.25))); // 光頭的反光
    if (L.hat === 'hard') {
      p.ellipse(hx, 10, hr, hr, hat);
      p.set(Math.round(hx) + 2, 9, hat);
      p.set(Math.round(hx) + 3, 10, hat); // 帽緣
      p.set(Math.round(hx) + 2, 11, hat);
      p.set(Math.round(hx) - 1, 9, hex(shade(L.hatC, 0.3)));
    } else if (L.hat === 'cap') {
      p.ellipse(hx - 0.2, 10, hr - 0.3, hr - 0.3, hat);
      for (const y of [9, 10, 11]) p.set(Math.round(hx) + 2, y, hat); // 帽舌往前
      if (L.badge) p.set(Math.round(hx), 10, hex(L.badge)); // 警徽
    } else if (L.hat === 'beret') {
      p.ellipse(hx - 0.6, 9.5, hr - 0.2, hr - 0.4, hat); // 歪一邊的貝雷帽
    } else if (L.hat === 'bun') {
      p.ellipse(hx - 2.2, 10, 1.2, 1.2, hat); // 後面的髮髻
    } else if (L.hat === 'prop') {
      p.ellipse(hx, 10, hr - 0.2, hr - 0.2, hat);
      for (const [x, y] of [[0, -2], [0, 2], [-1, -2], [-1, 2]]) p.set(Math.round(hx) + x, 10 + y, hex('#f0d040')); // 竹蜻蜓
      p.set(Math.round(hx), 10, hex('#3a8ad8'));
    } else if (L.hat === 'nurse') {
      p.set(Math.round(hx) - 1, 9, hat);
      p.set(Math.round(hx), 9, hat);
      p.set(Math.round(hx), 10, hex('#e04040')); // 紅十字
    }
  }
  const fx = Math.round(hx) + 2; // 臉（前面那一排）
  if (L.glasses) {
    p.set(fx, 9, hex(L.glasses));
    p.set(fx, 11, hex(L.glasses));
  }
  if (L.shades) {
    p.set(fx, 9, hex('#101014'));
    p.set(fx, 10, hex('#101014'));
    p.set(fx, 11, hex('#101014'));
  }
  if (L.soot) {
    p.set(fx, 10, hex(L.soot));
    p.set(9, 7, hex(L.soot));
    p.set(11, 13, hex(L.soot));
  }
  if (L.nose) p.set(fx + 1, 10, hex(L.nose));
  if (L.tie) {
    p.set(12, 9, hex('#e8e4dc'));
    p.set(12, 11, hex('#e8e4dc'));
    p.set(13, 10, hex(L.tie));
  }
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}
// 顏色變亮（k > 0）、變暗（k < 0）
function shade(c, k) {
  const n = parseInt(c.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `#${[f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// ---------- 野獸（面向右，中心在 (10,10)，和角色一樣大） ----------
// 野狗：frame 0/1 是跑步時腳前後擺動
function dog(frame) {
  const p = new Pix(25, 20);
  const fur = hex('#5e4a34');
  const dark = hex('#433427');
  const light = hex('#7a6246');
  const off = frame ? 1 : -1;
  for (const [x, y] of [[6 + off, 7], [6 + off, 6], [6 - off, 13], [6 - off, 14], [12 - off, 7], [12 - off, 6], [12 + off, 13], [12 + off, 14]]) p.set(x, y, dark);
  p.ellipse(9, 10, 5.4, 2.6, fur);
  for (let x = 5; x <= 12; x++) p.set(x, 10, dark); // 背上的深色毛
  p.set(3, 10, fur);
  p.set(2, frame ? 9 : 11, fur);
  p.set(1, frame ? 9 : 11, dark);
  p.ellipse(15, 10, 2.4, 2.2, fur);
  p.rect(17, 9, 2, 2, light);
  p.set(19, 10, hex('#16110e')); // 鼻子
  p.set(14, 7, dark);
  p.set(14, 13, dark);
  p.set(16, 9, hex('#c8a040')); // 眼睛反光
  p.set(16, 11, hex('#c8a040'));
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}

// 霧屍：灰綠色的皮膚、破爛的衣服，兩手往前伸。frame 0/1：搖搖晃晃
// shape：'fat' 胖（殭屍模式的爆屍，身上長著膿包）、'thin' 瘦（尖叫者、跳屍）、'long' 手很長（纏人屍）。
// pal.helmet：戴著頭盔（盔甲屍）、pal.drool：嘴邊的酸液（吐酸屍）、pal.tie：領帶（加班回合的同事；頭是照片，畫在上面）
function zombie(pal, frame, shape = '') {
  const fat = shape === 'fat';
  const thin = shape === 'thin';
  const reach = shape === 'long' ? 3 : 0;
  const p = new Pix(25, 20);
  const body = hex(pal.body);
  const dark = hex(pal.bodyDark);
  const skin = hex(pal.skin);
  p.ellipse(10, 10, fat ? 4.8 : thin ? 2.6 : 3.2, fat ? 7.2 : thin ? 4.6 : 5.4, body);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 25; x++) if (p.get(x, y) === body && x - 10 + (y - 10) > 2.5) p.set(x, y, dark);
  }
  p.set(8, 6, skin); // 衣服破洞
  p.set(9, 14, skin);
  p.set(7, 11, skin);
  const a = frame ? 1 : 0;
  for (let x = 11; x <= 16 + reach; x++) {
    p.set(x, 6 + (x > 14 ? a : 0), body);
    p.set(x, 14 - (x > 14 ? 1 - a : 0), body);
  }
  p.set(17 + reach, 6 + a, skin);
  p.set(18 + reach, 6 + a, skin);
  p.set(17 + reach, 13 + a, skin);
  p.set(18 + reach, 13 + a, skin);
  if (reach) {
    // 纏人屍：手指很長，張開的
    p.set(19 + reach, 5 + a, skin);
    p.set(19 + reach, 14 + a, skin);
  }
  p.ellipse(10.5, 10, 2.4, 2.4, pal.helmet ? hex(pal.helmet) : skin); // 光禿禿的頭（盔甲屍：頭盔）
  p.set(9, 9, hex(pal.hair));
  p.set(10, 11, hex(pal.hair));
  p.set(12, 9, hex('#2a0e0c'));
  if (fat) for (const [x, y] of [[7, 5], [6, 13], [9, 16], [8, 3], [12, 15]]) p.set(x, y, hex(pal.blister ?? '#b8c040')); // 膿包（1.36.0 浸水屍：泡出來的水泡）
  if (pal.helmet) for (let y = 9; y <= 11; y++) p.set(12, y, hex('#9ab0c0')); // 面罩
  if (pal.tie) {
    // 白襯衫的領口、領帶（往前垂）
    p.set(13, 9, hex('#e8e4dc'));
    p.set(13, 11, hex('#e8e4dc'));
    for (let x = 13; x <= 15; x++) p.set(x, 10, hex(pal.tie));
  }
  if (pal.hook) {
    // 勾人屍：前面那隻手上綁著鐵鍊，垂下一個肉鉤
    const m = hex(pal.hook);
    for (const [x, y] of [[19, 13], [20, 14], [21, 14], [22, 13], [22, 12], [21, 11]]) p.set(x, y + a, m);
    p.set(19, 12 + a, hex('#5a5a60'));
  }
  if (pal.stripe) {
    // 防火屍：肩膀上一條反光條、背上的氧氣瓶
    for (let y = 5; y <= 15; y++) if (p.get(9, y) === body || p.get(9, y) === dark) p.set(9, y, hex(pal.stripe));
    for (let y = 8; y <= 12; y++) {
      p.set(5, y, hex(pal.tank));
      p.set(6, y, hex(pal.tank));
    }
    p.set(5, 8, hex('#d8d8d0'));
  }
  if (pal.weed) for (const [x, y] of [[8, 6], [9, 7], [8, 13], [9, 14], [11, 6], [14, 6], [12, 14]]) p.set(x, y + (x > 12 ? a : 0), hex(pal.weed)); // 1.36.0 水鬼：身上、手上掛著海草
  if (pal.drip) for (const [x, y] of [[6, 7], [7, 14], [12, 4], [13, 15]]) p.set(x, y, hex(pal.drip)); // 1.36.0 浸水屍：一直在滴水（亮亮的水）
  if (pal.drool) {
    p.set(13, 10, hex(pal.drool));
    p.set(14, 10, hex(pal.drool));
    p.set(14, 11, hex(pal.drool));
  }
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}

// 大隻的殭屍（重屍、Boss）：霧屍的畫法放大 k 倍（像素一樣大，輪廓比較細），兩隻粗手臂、拳頭。
// deco(p, cx, cy, k, frame)：描邊之前再畫上去的東西（屠夫的圍裙和刀、毒婦的膿包、喚屍者的兜帽）
function bigZombie(pal, frame, k, deco) {
  const W = Math.round(25 * k);
  const H = Math.round(20 * k);
  const p = new Pix(W, H);
  const cx = 10 * k;
  const cy = H / 2;
  const body = hex(pal.body);
  const dark = hex(pal.bodyDark);
  const skin = hex(pal.skin);
  p.ellipse(cx, cy, 4 * k, 6 * k, body);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) if (p.get(x, y) === body && x - cx + (y - cy) > 2.5 * k) p.set(x, y, dark);
  }
  for (const [dx, dy] of [[-2, -4], [-1, 4], [-3, 1], [-2.5, -1.5]]) p.set(Math.round(cx + dx * k), Math.round(cy + dy * k), skin); // 衣服破洞
  const a = frame ? 1 : 0;
  const thick = Math.max(2, Math.round(1.6 * k));
  const x1 = Math.round(cx + 6.5 * k);
  const top = Math.round(cy - 4.8 * k);
  const bot = Math.round(cy + 4.8 * k);
  for (let x = Math.round(cx + 1 * k); x <= x1; x++) {
    const far = x > cx + 4.5 * k;
    for (let t = 0; t < thick; t++) {
      p.set(x, top + t + (far ? a : 0), body);
      p.set(x, bot - t - (far ? 1 - a : 0), body);
    }
  }
  p.rect(x1 + 1, top + a, thick, thick, skin); // 拳頭
  p.rect(x1 + 1, bot - thick + 1 - (1 - a), thick, thick, skin);
  p.ellipse(cx + 0.6 * k, cy, 2.6 * k, 2.6 * k, skin); // 頭
  p.set(Math.round(cx - 0.6 * k), Math.round(cy - 0.8 * k), hex(pal.hair));
  p.set(Math.round(cx + 0.2 * k), Math.round(cy + 1 * k), hex(pal.hair));
  p.set(Math.round(cx + 2.4 * k), Math.round(cy - 0.9 * k), hex('#2a0e0c')); // 眼睛
  p.set(Math.round(cx + 2.4 * k), Math.round(cy + 0.9 * k), hex('#2a0e0c'));
  if (deco) deco(p, cx, cy, k, frame);
  p.outline(hex('#0c0c0e'));
  const c = p.toCanvas();
  c.cx = Math.round(cx);
  c.cy = Math.round(cy);
  return c;
}

// AI wang（加班回合）：深色西裝、白襯衫、紅領帶（頭是照片，畫在上面）
function officeDeco(p, cx, cy, k) {
  const shirt = hex('#e8e4dc');
  const tie = hex('#b02a2a');
  for (let y = Math.round(cy - 1.2 * k); y <= Math.round(cy + 1.2 * k); y++) {
    for (let x = Math.round(cx + 2.2 * k); x <= Math.round(cx + 3.2 * k); x++) if (p.get(x, y)) p.set(x, y, shirt);
  }
  for (let x = Math.round(cx + 2.2 * k); x <= Math.round(cx + 4.4 * k); x++) {
    p.set(x, Math.round(cy), tie);
    p.set(x, Math.round(cy) + 1, tie);
  }
}

// 屠夫：沾血的白圍裙，右手一把大剁肉刀
function butcherDeco(p, cx, cy, k, frame) {
  const apron = hex('#c8c0a8');
  for (let y = Math.round(cy - 3.5 * k); y <= Math.round(cy + 3.5 * k); y++) {
    for (let x = Math.round(cx - 2.2 * k); x <= Math.round(cx + 0.4 * k); x++) if (p.get(x, y)) p.set(x, y, apron);
  }
  for (const [dx, dy] of [[-1.5, -1], [-0.6, 1.4], [-1.9, 2.2], [-0.4, -2.4], [-1.2, 0.3]]) p.set(Math.round(cx + dx * k), Math.round(cy + dy * k), hex('#8a1a14'));
  const a = frame ? 1 : 0;
  const bx = Math.round(cx + 7.6 * k);
  const by = Math.round(cy - 4.8 * k) + a;
  p.rect(bx, by - 2, Math.round(2.2 * k), 3, hex('#9aa0a4')); // 刀刃
  p.rect(bx, by - 2, Math.round(2.2 * k), 1, hex('#d0d4d8'));
  p.set(bx - 1, by, hex('#3a2a1e')); // 刀柄
}

// 毒婦：身上一顆顆黃綠色的膿包，嘴邊滴著酸液
function plagueDeco(p, cx, cy, k) {
  for (const [dx, dy] of [[-2.6, -3.4], [-1, 4], [-3.2, 1.2], [0.2, -4.6], [-1.8, -0.4], [-2.4, 3], [1, 3.6]]) {
    p.set(Math.round(cx + dx * k), Math.round(cy + dy * k), hex('#c8d040'));
    p.set(Math.round(cx + dx * k) + 1, Math.round(cy + dy * k), hex('#9aa830'));
  }
  for (const [dx, dy] of [[3.2, -0.3], [3.6, 0.3], [3.4, 0.9]]) p.set(Math.round(cx + dx * k), Math.round(cy + dy * k), hex('#a8e040'));
}

// 喚屍者：深紫色的兜帽蓋住頭，兩顆發光的眼睛
function summonerDeco(p, cx, cy, k) {
  const hood = hex('#2a1e34');
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const dx = (x + 0.5 - (cx + 0.2 * k)) / (2.9 * k);
      const dy = (y + 0.5 - cy) / (2.9 * k);
      if (dx * dx + dy * dy <= 1 && x < cx + 1.6 * k) p.set(x, y, hood);
    }
  }
  p.set(Math.round(cx + 2.2 * k), Math.round(cy - 0.9 * k), hex('#d8a0ff'));
  p.set(Math.round(cx + 2.2 * k), Math.round(cy + 0.9 * k), hex('#d8a0ff'));
}

// ---------- 大 Boss 的裝飾 ----------
// 身體範圍內（已經畫了東西的地方）才塗
function onBody(p, x, y, c) {
  if (p.get(x, y)) p.set(x, y, c);
}

// 巨屍：灰白色的大塊頭，胸口露出幾根肋骨，身上幾個發黑的傷口
function giantDeco(p, cx, cy, k) {
  const bone = hex('#d8d0b8');
  for (let i = -2; i <= 2; i++) {
    const y = Math.round(cy + i * 1.1 * k);
    for (let x = Math.round(cx - 2.6 * k); x <= Math.round(cx - 0.6 * k); x++) onBody(p, x, y, bone);
  }
  for (const [dx, dy] of [[-3, -3.4], [-1.4, 3.8], [-3.4, 2.4], [0.4, -4.6]]) {
    onBody(p, Math.round(cx + dx * k), Math.round(cy + dy * k), hex('#3a1210'));
    onBody(p, Math.round(cx + dx * k) + 1, Math.round(cy + dy * k), hex('#5a1a14'));
  }
}

// 縫合怪：好幾塊不同顏色的皮，中間是黑色的縫線
function stitchDeco(p, cx, cy, k) {
  const tones = ['#8a7a6a', '#6a7a5a', '#9a8070'];
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (!p.get(x, y) || x > cx + 0.8 * k) continue;
      const band = Math.floor((y - cy + 6 * k) / (2.2 * k));
      if (band % 2 === 0) p.set(x, y, hex(tones[((band / 2) | 0) % tones.length]));
    }
  }
  for (let i = -2; i <= 2; i++) {
    const y = Math.round(cy + i * 2.2 * k - 1.1 * k);
    for (let x = Math.round(cx - 3.6 * k); x <= Math.round(cx + 0.6 * k); x += 2) {
      onBody(p, x, y, hex('#141010'));
      onBody(p, x + 1, y + 1, hex('#141010'));
    }
  }
}

// 焚化爐屍：燒焦的黑色身體，裂縫裡透出橘紅色的火光
function burnerDeco(p, cx, cy, k) {
  const glow = [hex('#ff8a2a'), hex('#ffc84a')];
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (!p.get(x, y)) continue;
      const v = Math.sin(x * 1.7 + y * 0.9) + Math.sin(x * 0.6 - y * 1.3);
      if (v > 1.35) p.set(x, y, glow[v > 1.7 ? 1 : 0]);
    }
  }
  p.set(Math.round(cx + 2.4 * k), Math.round(cy - 0.9 * k), hex('#ffe08a')); // 眼睛也在燒
  p.set(Math.round(cx + 2.4 * k), Math.round(cy + 0.9 * k), hex('#ffe08a'));
}

// 瘋院長：沾血的白袍、圓眼鏡
function wardenDeco(p, cx, cy, k) {
  const coat = hex('#d8d6cc');
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (!p.get(x, y)) continue;
      const dx = (x + 0.5 - cx) / (4 * k);
      const dy = (y + 0.5 - cy) / (6 * k);
      if (dx * dx + dy * dy <= 1 && x < cx + 0.6 * k) p.set(x, y, coat);
    }
  }
  for (const [dx, dy] of [[-1.6, -2], [-0.8, 2.6], [-2.6, 0.6], [-0.4, -4]]) p.set(Math.round(cx + dx * k), Math.round(cy + dy * k), hex('#8a1a14'));
  for (const s of [-1, 1]) {
    p.set(Math.round(cx + 2.4 * k), Math.round(cy + s * 0.9 * k), hex('#a8d0e0')); // 眼鏡
    p.set(Math.round(cx + 2.4 * k) + 1, Math.round(cy + s * 0.9 * k), hex('#6a8a98'));
  }
}

// 霧之母：蒼白的大身體，背後拖著一把一把灰白色的長頭髮，身邊一圈霧
function motherDeco(p, cx, cy, k, frame) {
  const hair = [hex('#c8ccd0'), hex('#9aa0a6')];
  for (let i = -3; i <= 3; i++) {
    const y0 = cy + i * 0.9 * k;
    for (let t = 0; t < 4.5 * k; t++) {
      const x = Math.round(cx - 1 * k - t);
      const y = Math.round(y0 + Math.sin(t * 0.5 + i + frame) * 0.8);
      if (x >= 0) p.set(x, y, hair[(i + t) & 1]);
    }
  }
  p.set(Math.round(cx + 2.4 * k), Math.round(cy - 0.9 * k), hex('#e8f0ff'));
  p.set(Math.round(cx + 2.4 * k), Math.round(cy + 0.9 * k), hex('#e8f0ff'));
}

// 霧之母身邊的霧（描邊之後再加，才不會被描黑）
function withMist(c, frame) {
  const g = c.getContext('2d');
  const r = Math.min(c.width, c.height) * 0.5;
  for (let i = 0; i < 40; i++) {
    const a = hash2(i, frame, 91) * Math.PI * 2;
    const d = r * (0.6 + 0.4 * hash2(i, frame, 37));
    g.fillStyle = 'rgba(200,205,212,0.22)';
    g.fillRect(Math.round(c.cx + Math.cos(a) * d), Math.round(c.cy + Math.sin(a) * d), 2, 2);
  }
  return c;
}

// 爬屍（殭屍模式）：趴在地上，下半身沒了，兩隻手往前抓（身體沿著前進的方向拉長）
function crawler(pal, frame) {
  const p = new Pix(25, 20);
  const body = hex(pal.body);
  const skin = hex(pal.skin);
  p.ellipse(8, 10, 4.2, 2.6, body);
  p.set(5, 10, hex('#5a1a14')); // 斷掉的地方
  p.set(4, 10, hex('#5a1a14'));
  const a = frame ? 1 : 0;
  for (let x = 11; x <= 16; x++) {
    p.set(x, 7 + (x > 14 ? a : 0), skin);
    p.set(x, 13 - (x > 14 ? 1 - a : 0), skin);
  }
  p.ellipse(12.5, 10, 2.2, 2.2, skin);
  p.set(11, 9, hex(pal.hair));
  p.set(14, 10, hex('#2a0e0c'));
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}

// 霧中人：又瘦又長、蒼白的身體，很長的手和爪子，身邊飄著一圈霧
function mistman(frame) {
  const p = new Pix(25, 20);
  const skin = hex('#a9aea8');
  const shade = hex('#878c86');
  const claw = hex('#e4e4dc');
  p.ellipse(9.5, 10, 2.8, 5.8, skin);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 25; x++) if (p.get(x, y) === skin && x - 9.5 + (y - 10) > 2) p.set(x, y, shade);
  }
  const a = frame ? 1 : 0;
  for (let x = 11; x <= 19; x++) {
    p.set(x, 5 - (x > 15 ? a : 0), skin);
    p.set(x, 15 + (x > 15 ? 1 - a : 0), skin);
  }
  for (const [x, y] of [[20, 4 - a], [21, 4 - a], [20, 3 - a], [20, 16 + 1 - a], [21, 16 + 1 - a], [20, 17 + 1 - a]]) p.set(x, y, claw);
  p.ellipse(11, 10, 2.2, 2.0, hex('#bfc4be'));
  p.set(12, 9, hex('#0a0a0e')); // 眼窩
  p.set(12, 11, hex('#0a0a0e'));
  p.outline(hex('#1a1c1e'));
  // 身邊的霧
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 25; x++) {
      if (p.get(x, y) !== 0) continue;
      const d = Math.hypot(x + 0.5 - 10, y + 0.5 - 10);
      if (d < 9.5 && hash2(x, y, 71 + frame) < 0.3 * (1 - d / 9.5) + 0.05) p.set(x, y, hex('#c8ccd0', 45));
    }
  }
  return p.toCanvas();
}

// 巨熊：比人大一號（32×24，中心在 (13,12)），frame 0/1 是走路時腳前後擺動
const BEAR_COL = { fur: '#3a2a1e', dark: '#271b12', light: '#56402c', eye: '#c8a040' };
// 隧道變異體：灰綠色、沒有毛的皮，紅眼睛
const MUTANT_COL = { fur: '#4a5640', dark: '#2e3828', light: '#6a7656', eye: '#e04030' };
const SEWERBOSS_COL = { fur: '#3e4c46', dark: '#24302c', light: '#5e7268', eye: '#d8f060' }; // 汙水巨獸（0.58）
function bear(frame, col = BEAR_COL) {
  const p = new Pix(32, 24);
  const fur = hex(col.fur);
  const dark = hex(col.dark);
  const light = hex(col.light);
  const off = frame ? 1 : -1;
  for (const [x, y] of [[7 + off, 5], [8 + off, 5], [7 - off, 18], [8 - off, 18], [17 - off, 5], [18 - off, 5], [17 + off, 18], [18 + off, 18]]) {
    p.set(x, y, dark);
    p.set(x, y + (y < 12 ? 1 : -1), dark);
  }
  p.ellipse(12, 12, 9, 6.2, fur);
  p.ellipse(10, 12, 5, 3.5, light); // 背上比較亮的毛
  p.ellipse(22, 12, 4.2, 3.8, fur); // 頭
  p.ellipse(25.5, 12, 2, 1.8, light); // 嘴
  p.set(27, 12, hex('#0e0a08'));
  p.set(20, 8, dark); // 耳朵
  p.set(20, 16, dark);
  p.set(23, 10, hex(col.eye));
  p.set(23, 14, hex(col.eye));
  p.outline(hex('#0a0806'));
  const c = p.toCanvas();
  c.cx = 13;
  c.cy = 12;
  return c;
}

function bearCorpse(col = BEAR_COL) {
  const p = new Pix(34, 34);
  const fur = hex(col.fur);
  const dark = hex(col.dark);
  for (const [x, y] of [[11, 23], [11, 24], [11, 25], [20, 23], [21, 24], [21, 25]]) p.set(x, y, dark);
  p.ellipse(16, 17, 9, 6, fur);
  p.ellipse(26, 16, 4, 3.6, fur);
  p.set(29, 16, hex(col.light));
  p.outline(hex('#0a0806'));
  const c = darken(p.toCanvas(), 0.25);
  c.cx = 17;
  c.cy = 17;
  return c;
}

// 野狗的屍體：側躺，腳伸直
function dogCorpse() {
  const p = new Pix(26, 26);
  const fur = hex('#5e4a34');
  const dark = hex('#433427');
  for (const [x, y] of [[9, 16], [9, 17], [9, 18], [15, 16], [15, 17], [16, 18]]) p.set(x, y, dark);
  p.ellipse(12, 13, 5.5, 3, fur);
  p.ellipse(18.5, 12, 2.4, 2.2, fur);
  p.rect(20, 11, 2, 2, hex('#7a6246'));
  p.set(6, 12, fur);
  p.set(5, 11, fur);
  p.outline(hex('#0c0c0e'));
  return darken(p.toCanvas(), 0.25);
}

// 霧中人的屍體：長長的手腳攤開
function mistmanCorpse() {
  const p = new Pix(26, 26);
  const skin = hex('#a9aea8');
  const claw = hex('#e4e4dc');
  for (let i = 0; i < 6; i++) {
    p.set(7 - i, 11 - Math.floor(i / 2), skin);
    p.set(7 - i, 15 + Math.floor(i / 2), skin);
    p.set(15 + i, 9 - i, skin);
    p.set(14 + Math.floor(i / 2), 17 + i, skin);
  }
  p.set(21, 3, claw);
  p.set(17, 23, claw);
  p.ellipse(12, 13, 4.5, 2.8, skin);
  p.ellipse(18.5, 13, 2.2, 2, hex('#bfc4be'));
  p.set(19, 12, hex('#0a0a0e'));
  p.outline(hex('#1a1c1e'));
  return darken(p.toCanvas(), 0.2);
}

// 掉在地上的武器（中心在 (10,10)）
function droppedWeapon(weaponType) {
  const p = new Pix(25, 20);
  for (const [x, y, c] of WEAPON_ART[weaponType].px) p.set(x - 4, y, hex(c));
  p.outline(hex('#0c0c0e'));
  return p.toCanvas();
}

// 倒在地上的屍體：身體沿著 +x 躺，頭在 +x 那一端（往中彈方向倒），中心在 (13,13)
function corpse(pal) {
  const p = new Pix(26, 26);
  const body = hex(pal.body);
  const pants = hex('#2a2a26');
  const skin = hex(pal.skin);
  // 腿張開
  for (const [x, y] of [[9, 11], [8, 11], [7, 10], [6, 10], [5, 9], [9, 12], [8, 12], [7, 11]]) p.set(x, y, pants);
  for (const [x, y] of [[9, 15], [8, 15], [7, 16], [6, 16], [5, 17], [9, 14], [8, 14], [7, 15]]) p.set(x, y, pants);
  p.rect(9, 11, 2, 5, pants);
  // 身體
  p.ellipse(13.5, 13, 3.6, 3.4, body);
  // 手臂攤開
  for (const [x, y] of [[15, 10], [16, 9], [17, 8], [17, 7], [15, 16], [14, 17], [13, 18], [12, 19]]) p.set(x, y, body);
  p.set(18, 6, skin);
  p.set(11, 20, skin);
  // 頭（仰躺，看得到一點臉）
  p.ellipse(19.2, 13, 2.3, 2.3, hex(pal.hair));
  p.set(20, 13, skin);
  p.set(20, 12, skin);
  p.outline(hex('#0c0c0e'));
  return darken(p.toCanvas(), 0.25);
}

// 肉塊：幾種大小不同的碎塊
function gib(v) {
  const size = 5 + (v % 3);
  const p = new Pix(size + 2, size + 2);
  const c = (size + 2) / 2;
  const meat = [hex('#8a2a24'), hex('#b0443a'), hex('#6a1a16')];
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      const r = size / 2 - 0.2 + (hash2(x, y, v * 7 + 3) - 0.5) * 1.2;
      if (d <= r) p.set(x, y, meat[Math.floor(hash2(x, y, v * 13) * 3)]);
    }
  }
  if (v % 2 === 0) p.set(Math.floor(c), Math.floor(c) - 1, hex('#d8cfc0')); // 骨頭
  p.outline(hex('#2a0a08'));
  return p.toCanvas();
}

function blob(size, r0, wobble, colors, seed, outlineColor) {
  const p = new Pix(size, size);
  const c = size / 2;
  const s1 = hash2(seed, 1, 99) * 6.28;
  const s2 = hash2(seed, 2, 99) * 6.28;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const a = Math.atan2(dy, dx);
      const r = r0 + Math.sin(a * 3 + s1) * wobble + Math.sin(a * 5 + s2) * wobble * 0.6;
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const n = hash2(x, y, seed * 31 + 7);
      let col = colors.base;
      if (dx + dy < -r * 0.45 && n < 0.6) col = colors.hi;
      else if (dx + dy > r * 0.55) col = colors.low;
      else if (n < 0.22) col = colors.mid;
      else if (d < r - 1 && n > 0.94) col = colors.low;
      p.set(x, y, col);
    }
  }
  p.outline(hex(outlineColor));
  return p.toCanvas();
}

function shadow(w, h, rx, ry, alpha) {
  const p = new Pix(w, h);
  p.ellipse(w / 2, h / 2, rx, ry, hex('#000000', alpha));
  return p.toCanvas();
}

// 其他可以搜刮的家具（16×16）
function furniture(kind) {
  const p = new Pix(16, 16);
  if (kind === 'cabinet') {
    p.rect(1, 3, 14, 11, hex('#5a4230'));
    p.rect(1, 8, 14, 1, hex('#3a2a1c'));
    p.rect(7, 5, 2, 1, hex('#b89a5a'));
    p.rect(7, 10, 2, 1, hex('#b89a5a'));
    p.rect(1, 3, 14, 1, hex('#6e533c'));
  } else if (kind === 'medbox') {
    p.rect(2, 3, 12, 11, hex('#c8c4b8'));
    p.rect(7, 5, 2, 7, hex('#c8453a'));
    p.rect(5, 7, 6, 2, hex('#c8453a'));
    p.rect(2, 3, 12, 1, hex('#e0dcd0'));
  } else if (kind === 'gunbox') {
    p.rect(1, 4, 14, 9, hex('#4b5a34'));
    p.rect(1, 8, 14, 1, hex('#343f24'));
    p.rect(3, 7, 2, 3, hex('#8a8a7a'));
    p.rect(11, 7, 2, 3, hex('#8a8a7a'));
    p.rect(1, 4, 14, 1, hex('#5d6c44'));
  } else {
    p.rect(2, 2, 12, 12, hex('#3a3c40'));
    p.ellipse(8, 8, 3, 3, hex('#8a8c90'));
    p.set(8, 6, hex('#2a2c30'));
    p.rect(12, 6, 1, 4, hex('#6a6c70'));
    p.rect(2, 2, 12, 1, hex('#4e5054'));
  }
  p.outline(hex('#1a140e'));
  return p.toCanvas();
}

// 地上的物品堆：一個小布袋
function sack() {
  const p = new Pix(12, 12);
  p.ellipse(6, 7, 4.5, 3.8, hex('#6a5a3e'));
  p.rect(5, 2, 2, 2, hex('#5a4a30'));
  p.set(4, 6, hex('#7e6c4a'));
  p.outline(hex('#1a140e'));
  return p.toCanvas();
}

function crate() {
  const p = new Pix(16, 16);
  p.rect(2, 2, 12, 12, hex('#6b5236'));
  p.rect(2, 5, 12, 1, hex('#57412a'));
  p.rect(2, 9, 12, 1, hex('#57412a'));
  p.rect(2, 2, 12, 1, hex('#806443'));
  for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) p.set(x, y, hex('#9a8058'));
  p.outline(hex('#2e2217'));
  return p.toCanvas();
}

// 屍體：同一張圖再壓暗
function darken(src, alpha) {
  const c = makeCanvas(src.width, src.height);
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(20,8,8,${alpha})`;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function vignette() {
  const c = makeCanvas(VIEW_W, VIEW_H);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.3, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.62);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = grad;
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  return c;
}

// 底片顆粒：畫面上的細微雜訊，讓黑暗不會是死板的純色
function grain() {
  const c = makeCanvas(VIEW_W, VIEW_H);
  const g = c.getContext('2d');
  const img = g.createImageData(VIEW_W, VIEW_H);
  const d = new Uint32Array(img.data.buffer);
  for (let i = 0; i < d.length; i++) {
    const r = Math.random();
    if (r < 0.25) d[i] = ((Math.floor(Math.random() * 16) << 24) | 0xffffff) >>> 0;
    else if (r < 0.5) d[i] = (Math.floor(Math.random() * 28) << 24) >>> 0;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// 玩家的頭髮、皮膚、背包（多人每個人只有衣服顏色不一樣）
const PAL_PLAYER_BASE = { pack: '#3b3427', hair: '#2a2119', hairHi: '#3e3226', skin: '#a8836a' };

export function buildSprites() {
  // 多人：每種顏色一套（pc0、pc1…），只換衣服的顏色
  const pcPal = (c) => ({ ...PAL_PLAYER_BASE, body: c.body, bodyDark: c.bodyDark });
  const PC = PLAYER_COLORS.map((c, i) => [`pc${i}`, pcPal(c)]);
  const floor = [
    variants(4, (v) => floorTile('#2d3826', [['#26301f', 0.16], ['#35422c', 0.1], ['#3d4a30', 0.02]], 100 + v)),
    variants(4, (v) => floorTile('#433829', [['#3a3024', 0.18], ['#4d4131', 0.1], ['#57493a', 0.02]], 200 + v)),
    variants(4, (v) => floorTile('#47453f', [['#55534c', 0.18], ['#3a3834', 0.16], ['#63605a', 0.03]], 300 + v)),
    variants(4, (v) => floorTile('#4d3b2a', [['#57432f', 0.08], ['#463526', 0.08]], 400 + v, woodPlanks)),
    variants(4, (v) => floorTile('#474a4a', [['#505353', 0.14], ['#3f4242', 0.12]], 500 + v, concreteCrack)),
    variants(4, (v) => floorTile('#1c2a30', [['#233439', 0.2], ['#2c4047', 0.05]], 600 + v, waterRipples)),
    variants(4, (v) => floorTile('#403e39', [['#4d4b45', 0.2], ['#33312d', 0.16]], 700 + v, railTrack)),
    variants(4, (v) => floorTile('#665036', [['#6f5a3e', 0.1], ['#5a4630', 0.1]], 800 + v, bridgePlanks)),
    variants(4, (v) => floorTile('#2e3033', [['#35373a', 0.16], ['#27292c', 0.14], ['#3d3f42', 0.03]], 900 + v, concreteCrack)), // 柏油路
  ];
  // 樹：深、偏藍綠，比較大；灌木：偏黃綠，比較小——一眼分得出來
  const leaf = { base: hex('#1e2b1f'), mid: hex('#253526'), hi: hex('#32472f'), low: hex('#151f16') };
  const bushCol = { base: hex('#3a4526'), mid: hex('#424e2b'), hi: hex('#4f5c32'), low: hex('#2b341d') };
  const stone = { base: hex('#55565a'), mid: hex('#4c4d51'), hi: hex('#6c6d71'), low: hex('#3d3e42') };
  const PAL = {
    player: { body: '#5d6541', bodyDark: '#474d31', pack: '#3b3427', hair: '#2a2119', hairHi: '#3e3226', skin: '#a8836a' },
    npc: { body: '#6b4c36', bodyDark: '#533a29', pack: '#2d2b28', hair: '#48423d', hairHi: '#5a534c', skin: '#9a7760' },
    rival: { body: '#3f5670', bodyDark: '#2f4155', pack: '#2a2a2a', hair: '#1e1e1e', hairHi: '#333333', skin: '#b08a70' }, // 別的玩家
    trader: { body: '#8a6a3a', bodyDark: '#6a5028', pack: '#5a4630', hair: '#b8b0a0', hairHi: '#d8d0c0', skin: '#b08a70' }, // 安全屋的商人（白頭髮、圍裙）
    foreman: { body: '#b8862a', bodyDark: '#8a6420', pack: '#3a2a1a', hair: '#e0c040', hairHi: '#f0d860', skin: '#9a7760' }, // 工頭（橘黃色的工作服、黃色安全帽）
    merc: { body: '#3a4034', bodyDark: '#2a2f26', pack: '#1d1f1a', hair: '#161616', hairHi: '#2c2c2c', skin: '#8a6a55' }, // 傭兵（深色戰術服、頭套）
    tbandit: { body: '#6e3e2a', bodyDark: '#522d1e', pack: '#2c2420', hair: '#9a2424', hairHi: '#b83a34', skin: '#9a7760' }, // 1.19.0 火車模式的搶匪（舊皮夾克、紅頭巾）
    tmerc: { body: '#7a6c48', bodyDark: '#5a4f34', pack: '#3a3226', hair: '#3a3a2c', hairHi: '#4e4e3c', skin: '#a8836a' }, // 1.19.0 武裝商隊的護衛（卡其工作服、毛帽）
    tcult: { body: '#6c6c66', bodyDark: '#50504c', pack: '#3a3a36', hair: '#8e8e88', hairHi: '#a6a6a0', skin: '#b4b4ac' }, // 1.20.0 霧之教徒（灰布、灰兜帽、臉上抹灰）
    tcrew: { body: '#3e5468', bodyDark: '#2e3e4e', pack: '#2a2a2a', hair: '#6a4a2a', hairHi: '#8a6a44', skin: '#a8836a' }, // 1.20.0 別的車隊（藍色工作褲）
    boss: { body: '#5a2226', bodyDark: '#421a1d', pack: '#2a1612', hair: '#d6ceb8', hairHi: '#f0e8d4', skin: '#9a7760' }, // 祠主（暗紅色的袍子、白色面具）
    zombie: { body: '#4a4f44', bodyDark: '#373b32', pack: '#2e2a24', hair: '#26261e', hairHi: '#3a3a30', skin: '#7f8f6c' }, // 霧屍
    elite: { body: '#24282d', bodyDark: '#191c20', pack: '#101214', hair: '#0c0c0c', hairHi: '#202020', skin: '#8a6a55' }, // 精英傭兵（黑色戰術服、頭套）
    commander: { body: '#3e3a2c', bodyDark: '#2c2920', pack: '#1a1814', hair: '#8a1e1e', hairHi: '#a83030', skin: '#9a7760' }, // 傭兵指揮官（紅色貝雷帽）
    // 搶劫模式（0.64～0.66）：保全（灰藍制服）、巡警（深藍、警帽）、特警（黑）、重裝特警（鼓鼓的橄欖灰、面罩）、警察狙擊手；平民（便服，四種）
    guard: { body: '#55606a', bodyDark: '#3e464e', pack: '#262a2e', hair: '#2a2420', hairHi: '#3a3430', skin: '#a8836a' },
    cop: { body: '#26365a', bodyDark: '#1b2742', pack: '#141a26', hair: '#1a2236', hairHi: '#2c3854', skin: '#a8836a' },
    swat: { body: '#202429', bodyDark: '#15181c', pack: '#0e1013', hair: '#30363f', hairHi: '#434b56', skin: '#8a6a55' },
    heavy: { body: '#3d4436', bodyDark: '#2c3127', pack: '#1b1d18', hair: '#5c6252', hairHi: '#707866', skin: '#55575a' },
    hsniper: { body: '#2a3650', bodyDark: '#1e283c', pack: '#161c28', hair: '#20283a', hairHi: '#32405a', skin: '#a8836a' },
    // 0.67 特殊警察：盾牌特警（深藍黑）、電擊特警（黑底黃）、隱形人（全黑）、推土機（墨綠的防爆裝）
    hshield: { body: '#1c2638', bodyDark: '#141c2a', pack: '#0c1018', hair: '#283246', hairHi: '#3a465c', skin: '#8a6a55' },
    htaser: { body: '#24261e', bodyDark: '#1a1c16', pack: '#c8b030', hair: '#30322a', hairHi: '#44463c', skin: '#8a6a55' },
    hcloaker: { body: '#121416', bodyDark: '#0a0b0c', pack: '#060708', hair: '#0e1012', hairHi: '#1a1d20', skin: '#16181a' },
    hdozer: { body: '#2e3a28', bodyDark: '#202a1c', pack: '#121810', hair: '#3a4434', hairHi: '#4e5a46', skin: '#262a24' },
    civ0: { body: '#8a3a36', bodyDark: '#6a2c28', pack: '#3a2a22', hair: '#2a1e16', hairHi: '#3e2e22', skin: '#b08a70' },
    civ1: { body: '#3a6a8a', bodyDark: '#2c526a', pack: '#2a2e32', hair: '#5a4632', hairHi: '#6e5840', skin: '#c49a7c' },
    civ2: { body: '#c8b890', bodyDark: '#a29470', pack: '#5a5040', hair: '#141210', hairHi: '#2a2622', skin: '#a8836a' },
    civ3: { body: '#5a7a4a', bodyDark: '#44603a', pack: '#2e3a26', hair: '#8a7a6a', hairHi: '#a09080', skin: '#b89070' },
    // 城市下水道的怪物（0.58）：蒼白、溼溼的皮（沒有眼睛）
    sewerhunter: { body: '#7a8278', bodyDark: '#5a6158', pack: '#3a3f38', hair: '#4a5048', hairHi: '#5a6258', skin: '#b4bca8' },
    sewerpouncer: { body: '#6a6458', bodyDark: '#4c473e', pack: '#33302a', hair: '#3e3a32', hairHi: '#4e4a40', skin: '#a8a088' },
    sewerlurker: { body: '#4a5250', bodyDark: '#343b39', pack: '#262b2a', hair: '#2e3432', hairHi: '#3e4644', skin: '#8a9690' },
    sniper: { body: '#4f5a3a', bodyDark: '#3b4429', pack: '#2c3220', hair: '#5d6a40', hairHi: '#727f4e', skin: '#8a6a55' }, // 狙擊手（偽裝服、草綠色的兜帽）
    sniperboss: { body: '#3c4148', bodyDark: '#2b2f34', pack: '#191c20', hair: '#7a8a5a', hairHi: '#93a46c', skin: '#8a6a55' }, // 王牌狙擊手（灰色戰術服、偽裝兜帽）
    director: { body: '#d8d6cc', bodyDark: '#a8a69c', pack: '#7a2828', hair: '#9a9a96', hairHi: '#bcbcb8', skin: '#c8b0a0' }, // 發瘋的院長（沾血的白袍、白頭髮）
    patient: { body: '#8aa0b0', bodyDark: '#687e8e', pack: '#4a5a64', hair: '#3a3a36', hairHi: '#4a4a44', skin: '#b8a898' }, // 病患（淺藍色的病人服）
    // 殭屍模式
    runner: { body: '#5c3430', bodyDark: '#45231f', pack: '#2e2a24', hair: '#1a1410', hairHi: '#2a2018', skin: '#8f8a6a' }, // 跑屍（沾滿血）
    crawler: { body: '#3e4238', bodyDark: '#2e3129', pack: '#2e2a24', hair: '#26261e', hairHi: '#3a3a30', skin: '#7a8868' }, // 爬屍
    bloater: { body: '#6a7048', bodyDark: '#525836', pack: '#2e2a24', hair: '#3a3a28', hairHi: '#4a4a34', skin: '#9aa070' }, // 爆屍（腫脹、黃綠色）
    spitter: { body: '#4e5a30', bodyDark: '#3a4424', pack: '#2e2a24', hair: '#2a3018', hairHi: '#3a4020', skin: '#8a9a58', drool: '#a8e040' }, // 吐酸屍（嘴邊滴著酸液）
    armored: { body: '#2a3448', bodyDark: '#1e2636', pack: '#14181f', hair: '#1a1e26', hairHi: '#2a303a', skin: '#7f8f6c', helmet: '#3a4458' }, // 盔甲屍（防暴裝甲、頭盔）
    armoredBare: { body: '#5c6052', bodyDark: '#45483d', pack: '#14181f', hair: '#1a1e26', hairHi: '#2a303a', skin: '#7f8f6c', helmet: '#3a4458' }, // 盔甲屍：防彈衣被打壞了（裡面破破的灰色上衣）
    zalarm: { body: '#8a8456', bodyDark: '#6a6440', pack: '#2e2a24', hair: '#3a3628', hairHi: '#4a4634', skin: '#c8b890', tie: '#d0302a' }, // 0.91 警報屍（灰黃色、紅色腫起來的喉嚨）
    zwater: { body: '#2e4a4c', bodyDark: '#203638', pack: '#1a2422', hair: '#1e2e2a', hairHi: '#2c403a', skin: '#8fa8a8', weed: '#3c6e2c' }, // 1.36.0 水鬼（破布濕透、青灰色的皮膚、掛著海草）
    zsoak: { body: '#6a7a80', bodyDark: '#52606a', pack: '#2e3438', hair: '#3a4648', hairHi: '#4a5658', skin: '#a8b8b8', blister: '#c8dce4', drip: '#9ad4f4' }, // 1.36.0 浸水屍（泡得腫腫的灰藍色、水泡、滴水）
    zacid: { body: '#5a7a2e', bodyDark: '#42601e', pack: '#2e2a24', hair: '#2a3a14', hairHi: '#3a4c1e', skin: '#9ab860', drool: '#c8ff50' }, // 1.35.0 腐蝕屍（黃綠色、嘴邊滴著腐蝕液）
    zriot: { body: '#1e2632', bodyDark: '#141a24', pack: '#0c1018', hair: '#1a1e26', hairHi: '#2a303a', skin: '#7f8f6c', helmet: '#2a3240' }, // 1.35.0 防暴屍（黑色防暴裝、頭盔；盾牌另外畫）
    zcop: { body: '#2c3a5c', bodyDark: '#202a44', pack: '#151b2a', hair: '#1a2236', hairHi: '#2c3854', skin: '#7f8f6c', tie: '#c8a23a' }, // 0.90 警察殭屍（深藍制服、金色的徽章）
    zsoldier: { body: '#4c5a34', bodyDark: '#384426', pack: '#2a3020', hair: '#26261e', hairHi: '#3a3a30', skin: '#7f8f6c', helmet: '#56603c' }, // 0.90 軍人殭屍（迷彩綠、鋼盔）
    fireman: { body: '#8a6a2c', bodyDark: '#6a5020', pack: '#2e2a24', hair: '#26261e', hairHi: '#3a3a30', skin: '#7f8f6c', helmet: '#d0a42a', stripe: '#d8e04a', tank: '#a8382a' }, // 防火屍（消防衣、反光條、黃色頭盔、紅色氧氣瓶）
    screamer: { body: '#b8b4a8', bodyDark: '#94908a', pack: '#2e2a24', hair: '#d8d4cc', hairHi: '#e8e4dc', skin: '#c8c0b0' }, // 尖叫者（蒼白、很瘦）
    tank: { body: '#4a4038', bodyDark: '#342c26', pack: '#2e2a24', hair: '#2a241e', hairHi: '#3a3028', skin: '#7a8462' }, // 重屍（很大、深色的破衣服）
    jumper: { body: '#3a5a58', bodyDark: '#2a4442', pack: '#2e2a24', hair: '#1a2624', hairHi: '#263432', skin: '#9ab0a0' }, // 跳屍（又瘦又長、灰藍綠色）
    grabber: { body: '#4a3a50', bodyDark: '#36293c', pack: '#2e2a24', hair: '#241c28', hairHi: '#30263a', skin: '#8a8a7a' }, // 纏人屍（灰紫色、手很長）
    shade: { body: '#a8b4c4', bodyDark: '#8894a4', pack: '#2e2a24', hair: '#c8d0dc', hairHi: '#dce2ea', skin: '#d0d8e2' }, // 隱形屍（現形的時候：蒼白、半透明的藍灰色）
    snagger: { body: '#5a4434', bodyDark: '#443226', pack: '#2e2a24', hair: '#2a1e16', hairHi: '#3a2a1e', skin: '#8a8a6a', hook: '#a8acb4' }, // 勾人屍（屠宰場的皮圍裙、手上一條鐵鍊和肉鉤）
    // 小 Boss
    butcher: { body: '#5a4a40', bodyDark: '#40342c', pack: '#2e2a24', hair: '#2a201a', hairHi: '#3a2e24', skin: '#8a8a6a' }, // 屠夫
    plague: { body: '#5a6a34', bodyDark: '#424e26', pack: '#2e2a24', hair: '#2e3418', hairHi: '#3a4220', skin: '#a0aa6a' }, // 毒婦
    summoner: { body: '#3a2e44', bodyDark: '#2a2032', pack: '#2e2a24', hair: '#1e1626', hairHi: '#2a2034', skin: '#8a8890' }, // 喚屍者
    // 大 Boss
    giant: { body: '#7a7e72', bodyDark: '#5a5e54', pack: '#2e2a24', hair: '#3a3c34', hairHi: '#4a4c44', skin: '#9a9e8a' }, // 巨屍
    stitch: { body: '#7a6a5a', bodyDark: '#5a4c40', pack: '#2e2a24', hair: '#2a221c', hairHi: '#3a3026', skin: '#9a8a78' }, // 縫合怪
    burner: { body: '#2a2220', bodyDark: '#1a1414', pack: '#2e2a24', hair: '#140e0c', hairHi: '#201814', skin: '#4a3a32' }, // 焚化爐屍
    warden: { body: '#5a5a58', bodyDark: '#40403e', pack: '#2e2a24', hair: '#bcbcb8', hairHi: '#d8d8d4', skin: '#c0b0a0' }, // 瘋院長
    mistmother: { body: '#b8bcc0', bodyDark: '#9a9ea4', pack: '#2e2a24', hair: '#d8dce0', hairHi: '#e8ecf0', skin: '#d0d2d4' }, // 霧之母
    // 加班回合（彩蛋）：上班的衣服（頭是照片）
    aiwang: { body: '#23283a', bodyDark: '#191d2a', pack: '#2e2a24', hair: '#161616', hairHi: '#262626', skin: '#c89a7a' }, // 深色西裝
    ot_ccw: { body: '#5a6670', bodyDark: '#434d55', pack: '#2e2a24', hair: '#1a1a1a', hairHi: '#2a2a2a', skin: '#c8a080', tie: '#2a4a8a' },
    ot_cto: { body: '#3a3c40', bodyDark: '#2a2c30', pack: '#2e2a24', hair: '#1a1a1a', hairHi: '#2a2a2a', skin: '#c8a080', tie: '#7a2a2a' },
    ot_maran: { body: '#8a8a86', bodyDark: '#6a6a66', pack: '#2e2a24', hair: '#1a1a1a', hairHi: '#2a2a2a', skin: '#8a6040' }, // 灰色連帽衫
    ot_sch: { body: '#6a5440', bodyDark: '#4e3e2e', pack: '#2e2a24', hair: '#5a3a20', hairHi: '#6a4a2a', skin: '#c8a080' },
    ot_zhu: { body: '#2e3e5e', bodyDark: '#222e46', pack: '#2e2a24', hair: '#1a1a1a', hairHi: '#2a2a2a', skin: '#c8a080', tie: '#c0a040' },
    ot_boss: { body: '#1e1e22', bodyDark: '#141416', pack: '#2e2a24', hair: '#1a1a1a', hairHi: '#2a2a2a', skin: '#c8a080', tie: '#8a1a1a' },
  };
  const OT_STAFF = ['ot_ccw', 'ot_cto', 'ot_maran', 'ot_sch', 'ot_zhu', 'ot_boss'];
  const types = Object.keys(WEAPON_ART);
  const byType = (fn) => Object.fromEntries(types.map((t) => [t, fn(t)]));
  return {
    floor,
    decor: buildDecor(),
    // soldier.player.rifle、soldier.npc.pistol…：角色拿著不同武器的樣子
    soldier: {
      ...Object.fromEntries(PC.map(([k, pal]) => [k, byType((t) => soldier(pal, t))])),
      npc: byType((t) => soldier(PAL.npc, t)),
      merc: byType((t) => soldier(PAL.merc, t)),
      boss: byType((t) => soldier(PAL.boss, t)),
      foreman: byType((t) => soldier(PAL.foreman, t)),
      elite: byType((t) => soldier(PAL.elite, t)),
      commander: byType((t) => soldier(PAL.commander, t)),
      tbandit: byType((t) => soldier(PAL.tbandit, t)), // 1.19.0
      tmerc: byType((t) => soldier(PAL.tmerc, t)),
      tcult: byType((t) => soldier(PAL.tcult, t)), // 1.20.0
      tcrew: byType((t) => soldier(PAL.tcrew, t)),
      ...Object.fromEntries(['guard', 'cop', 'swat', 'heavy', 'hsniper', 'hshield', 'htaser', 'hcloaker', 'hdozer'].map((k) => [k, byType((t) => soldier(PAL[k], t))])),
      ...Object.fromEntries(['civ0', 'civ1', 'civ2', 'civ3'].map((k) => [k, { unarmed: soldier(PAL[k], 'unarmed') }])),
      ...Object.fromEntries(PASS_IDS.map((id) => [`pass_${id}`, { unarmed: passenger(PASS_LOOKS[id]) }])), // 1.38.0 火車模式的乘客
      sniper: byType((t) => soldier(PAL.sniper, t)),
      sniperboss: byType((t) => soldier(PAL.sniperboss, t)),
      trader: { unarmed: soldier(PAL.trader, 'unarmed') },
    },
    // 蹲下的玩家（自己、別的玩家）
    soldierCrouch: {
      ...Object.fromEntries(PC.map(([k, pal]) => [k, byType((t) => soldier(pal, t, true))])),
      ...Object.fromEntries(PASS_IDS.map((id) => [`pass_${id}`, { unarmed: passenger(PASS_LOOKS[id], true) }])), // 1.38.0 乘客坐著
    },
    // 野獸：每種兩格（走路、跑步時輪流）
    beast: { dog: [dog(0), dog(1)], zombie: [zombie(PAL.zombie, 0), zombie(PAL.zombie, 1)], mistman: [mistman(0), mistman(1)], bear: [bear(0), bear(1)], director: [zombie(PAL.director, 0), zombie(PAL.director, 1)], patient: [zombie(PAL.patient, 0), zombie(PAL.patient, 1)], mutant: [bear(0, MUTANT_COL), bear(1, MUTANT_COL)],
      sewerhunter: [zombie(PAL.sewerhunter, 0, 'thin'), zombie(PAL.sewerhunter, 1, 'thin')], sewerpouncer: [zombie(PAL.sewerpouncer, 0, 'long'), zombie(PAL.sewerpouncer, 1, 'long')],
      sewerlurker: [zombie(PAL.sewerlurker, 0, 'fat'), zombie(PAL.sewerlurker, 1, 'fat')], sewerboss: [bear(0, SEWERBOSS_COL), bear(1, SEWERBOSS_COL)],
      runner: [zombie(PAL.runner, 0), zombie(PAL.runner, 1)], crawler: [crawler(PAL.crawler, 0), crawler(PAL.crawler, 1)], bloater: [zombie(PAL.bloater, 0, 'fat'), zombie(PAL.bloater, 1, 'fat')],
      spitter: [zombie(PAL.spitter, 0), zombie(PAL.spitter, 1)], armored: [zombie(PAL.armored, 0), zombie(PAL.armored, 1)], screamer: [zombie(PAL.screamer, 0, 'thin'), zombie(PAL.screamer, 1, 'thin')],
      tank: [bigZombie(PAL.tank, 0, 1.4), bigZombie(PAL.tank, 1, 1.4)], jumper: [zombie(PAL.jumper, 0, 'thin'), zombie(PAL.jumper, 1, 'thin')], grabber: [zombie(PAL.grabber, 0, 'long'), zombie(PAL.grabber, 1, 'long')],
      shade: [zombie(PAL.shade, 0, 'thin'), zombie(PAL.shade, 1, 'thin')], snagger: [zombie(PAL.snagger, 0), zombie(PAL.snagger, 1)],
      armoredBare: [zombie(PAL.armoredBare, 0), zombie(PAL.armoredBare, 1)], fireman: [zombie(PAL.fireman, 0), zombie(PAL.fireman, 1)], zcop: [zombie(PAL.zcop, 0), zombie(PAL.zcop, 1)], zacid: [zombie(PAL.zacid, 0), zombie(PAL.zacid, 1)], zwater: [zombie(PAL.zwater, 0, 'thin'), zombie(PAL.zwater, 1, 'thin')], zsoak: [zombie(PAL.zsoak, 0, 'fat'), zombie(PAL.zsoak, 1, 'fat')], zriot: [zombie(PAL.zriot, 0), zombie(PAL.zriot, 1)], zalarm: [zombie(PAL.zalarm, 0, 'thin'), zombie(PAL.zalarm, 1, 'thin')], zsoldier: [zombie(PAL.zsoldier, 0), zombie(PAL.zsoldier, 1)],
      butcher: [bigZombie(PAL.butcher, 0, 1.55, butcherDeco), bigZombie(PAL.butcher, 1, 1.55, butcherDeco)],
      plague: [bigZombie(PAL.plague, 0, 1.4, plagueDeco), bigZombie(PAL.plague, 1, 1.4, plagueDeco)],
      summoner: [bigZombie(PAL.summoner, 0, 1.3, summonerDeco), bigZombie(PAL.summoner, 1, 1.3, summonerDeco)],
      giant: [bigZombie(PAL.giant, 0, 2.1, giantDeco), bigZombie(PAL.giant, 1, 2.1, giantDeco)],
      stitch: [bigZombie(PAL.stitch, 0, 1.75, stitchDeco), bigZombie(PAL.stitch, 1, 1.75, stitchDeco)],
      stitchling: [bigZombie(PAL.stitch, 0, 1.1, stitchDeco), bigZombie(PAL.stitch, 1, 1.1, stitchDeco)],
      burner: [bigZombie(PAL.burner, 0, 1.6, burnerDeco), bigZombie(PAL.burner, 1, 1.6, burnerDeco)],
      warden: [bigZombie(PAL.warden, 0, 1.25, wardenDeco), bigZombie(PAL.warden, 1, 1.25, wardenDeco)],
      mistmother: [withMist(bigZombie(PAL.mistmother, 0, 2.1, motherDeco), 0), withMist(bigZombie(PAL.mistmother, 1, 2.1, motherDeco), 1)],
      aiwang: [bigZombie(PAL.aiwang, 0, 1.5, officeDeco), bigZombie(PAL.aiwang, 1, 1.5, officeDeco)],
      ...Object.fromEntries(OT_STAFF.map((k) => [k, [zombie(PAL[k], 0), zombie(PAL[k], 1)]])) },
    dropped: Object.fromEntries(types.filter((t) => t !== 'unarmed').map((t) => [t, droppedWeapon(t)])),
    corpse: {
      ...Object.fromEntries(PC.map(([k, pal]) => [k, corpse(pal)])),
      ...Object.fromEntries(PASS_IDS.map((id) => [`pass_${id}`, corpse({ body: PASS_LOOKS[id].body, skin: PASS_LOOKS[id].skin, hair: PASS_LOOKS[id].hatC ?? PASS_LOOKS[id].hair })])), // 1.38.0
      player: corpse(PAL.player), npc: corpse(PAL.npc), rival: corpse(PAL.rival), merc: corpse(PAL.merc), boss: corpse(PAL.boss),
      zombie: corpse(PAL.zombie), dog: dogCorpse(), mistman: mistmanCorpse(), bear: bearCorpse(), foreman: corpse(PAL.foreman),
      ...Object.fromEntries(['guard', 'cop', 'swat', 'heavy', 'hsniper', 'hshield', 'htaser', 'hcloaker', 'hdozer', 'civ0', 'civ1', 'civ2', 'civ3'].map((k) => [k, corpse(PAL[k])])),
      tbandit: corpse(PAL.tbandit), tmerc: corpse(PAL.tmerc), tcult: corpse(PAL.tcult), tcrew: corpse(PAL.tcrew), // 1.19.0；1.20.0
      elite: corpse(PAL.elite), commander: corpse(PAL.commander), sniper: corpse(PAL.sniper), sniperboss: corpse(PAL.sniperboss), director: corpse(PAL.director), patient: corpse(PAL.patient), mutant: bearCorpse(MUTANT_COL),
      sewerhunter: corpse(PAL.sewerhunter), sewerpouncer: corpse(PAL.sewerpouncer), sewerlurker: corpse(PAL.sewerlurker), sewerboss: bearCorpse(SEWERBOSS_COL),
      runner: corpse(PAL.runner), crawler: corpse(PAL.crawler), bloater: corpse(PAL.bloater),
      spitter: corpse(PAL.spitter), armored: corpse(PAL.armored), screamer: corpse(PAL.screamer),
      tank: corpse(PAL.tank), jumper: corpse(PAL.jumper), grabber: corpse(PAL.grabber), shade: corpse(PAL.shade), snagger: corpse(PAL.snagger),
      armoredBare: corpse(PAL.armoredBare), fireman: corpse(PAL.fireman), zcop: corpse(PAL.zcop), zacid: corpse(PAL.zacid), zwater: corpse(PAL.zwater), zsoak: corpse(PAL.zsoak), zriot: corpse(PAL.zriot), zalarm: corpse(PAL.zalarm), zsoldier: corpse(PAL.zsoldier),
      butcher: corpse(PAL.butcher), plague: corpse(PAL.plague), summoner: corpse(PAL.summoner),
      giant: corpse(PAL.giant), stitch: corpse(PAL.stitch), stitchling: corpse(PAL.stitch), burner: corpse(PAL.burner), warden: corpse(PAL.warden), mistmother: corpse(PAL.mistmother),
      aiwang: corpse(PAL.aiwang), ...Object.fromEntries(OT_STAFF.map((k) => [k, corpse(PAL[k])])),
    },
    gib: variants(6, gib),
    bodyColor: { ...Object.fromEntries(PC.map(([k, pal]) => [k, pal.body])), tbandit: PAL.tbandit.body, tmerc: PAL.tmerc.body, tcult: PAL.tcult.body, tcrew: PAL.tcrew.body, player: PAL.player.body, npc: PAL.npc.body, rival: PAL.rival.body, merc: PAL.merc.body, boss: PAL.boss.body, ...Object.fromEntries(['guard', 'cop', 'swat', 'heavy', 'hsniper', 'hshield', 'htaser', 'hcloaker', 'hdozer', 'civ0', 'civ1', 'civ2', 'civ3'].map((k) => [k, PAL[k].body])), zombie: PAL.zombie.body, dog: '#5e4a34', mistman: '#a9aea8', bear: '#3a2a1e', foreman: '#b8862a', elite: PAL.elite.body, commander: PAL.commander.body, sniper: PAL.sniper.body, sniperboss: PAL.sniperboss.body, director: PAL.director.body, patient: PAL.patient.body, mutant: MUTANT_COL.fur, sewerhunter: PAL.sewerhunter.body, sewerpouncer: PAL.sewerpouncer.body, sewerlurker: PAL.sewerlurker.body, sewerboss: SEWERBOSS_COL.fur, runner: PAL.runner.body, crawler: PAL.crawler.body, bloater: PAL.bloater.body, spitter: PAL.spitter.body, armored: PAL.armored.body, screamer: PAL.screamer.body, tank: PAL.tank.body, jumper: PAL.jumper.body, grabber: PAL.grabber.body, shade: PAL.shade.body, snagger: PAL.snagger.body, armoredBare: PAL.armoredBare.body, fireman: PAL.fireman.body, zcop: PAL.zcop.body, zalarm: PAL.zalarm.body, zsoldier: PAL.zsoldier.body, butcher: PAL.butcher.body, plague: PAL.plague.body, summoner: PAL.summoner.body, giant: PAL.giant.body, stitch: PAL.stitch.body, stitchling: PAL.stitch.body, burner: PAL.burner.body, warden: PAL.warden.body, mistmother: PAL.mistmother.body, aiwang: PAL.aiwang.body, ...Object.fromEntries(OT_STAFF.map((k) => [k, PAL[k].body])) },
    charShadow: shadow(14, 10, 5.5, 3.5, 80),
    tree: variants(4, (v) => blob(24, 9.4, 1.0, leaf, v + 1, '#0b100b')),
    treeShadow: shadow(24, 20, 10, 8, 90),
    bush: variants(4, (v) => blob(18, 6.3, 0.8, bushCol, v + 11, '#141c11')),
    rock: variants(3, (v) => blob(16, 6.3, 0.5, stone, v + 21, '#1c1c1f')),
    crate: crate(),
    furniture: { cabinet: furniture('cabinet'), medbox: furniture('medbox'), gunbox: furniture('gunbox'), safe: furniture('safe') },
    stash: stashSprite(),
    sack: sack(),
    vignette: vignette(),
    grain: variants(3, () => grain()),
  };
}
