// 路線圖（美術實驗）：像殺戮尖塔的地圖，但橫著走（火車往右開），路線畫成鐵軌，背景是一張舊的地形圖。
// 左邊是追上來的霧；現在停在第 2 站（事件），下一站可以選戰鬥或救援。
import { hash2 } from '/src/sim/rng.js';
import { W, H, OUT, Buf, mix, ramp, bayer, clamp, fbm, vnoise, STEEL } from './art.js';

const PAPER = ['#6e5a3c', '#8a7450', '#a48c62', '#b8a274', '#c8b488', '#d6c49c', '#e2d4b0'];
const INK = '#3a2a1a';

// ---------- 圖示（12×12，一個字一個像素） ----------
const IC = {
  k: '#2a1e14', w: '#ece2c8', W: '#b8ac90', r: '#b8322a', R: '#6a1e18', y: '#e8b84a', Y: '#a87a28', o: '#e07a2a',
  n: '#8a5a32', N: '#5a3a1e', g: '#a4a8a8', G: '#5e6262', s: '#c0c6cc', S: '#7a8088', b: '#4a7aaa', B: '#2a4a6a',
  p: '#e6d8b4', v: '#8a6aa8',
};
const ICONS = {
  fight: ['............', '...kkkkkk...', '..kwwwwwwk..', '.kwwwwwwwWk.', '.kwkkwwkkWk.', '.kwkkwwkkWk.', '.kwwwwwwwWk.', '..kwwkkwWk..', '...kwwwWk...', '...kwkwkk...', '....kkkk....', '............'],
  elite: ['.R........R.', '.Rr.kkkk.rR.', '..rkwwwwkr..', '.kwwwwwwwWk.', '.kwrrwwrrWk.', '.kwrrwwrrWk.', '.kwwwwwwwWk.', '..kwwkkwWk..', '...kwwwWk...', '...kwkwkk...', '....kkkk....', '............'],
  event: ['....kkkk....', '...kyyyyk...', '..kyyYYyyk..', '..kyk..kyk..', '..kk..kyyk..', '.....kyyk...', '....kyyk....', '....kyk.....', '....kkk.....', '............', '....kyk.....', '....kkk.....'],
  unknown: ['............', '.kkk...kkk..', 'kvvvk.kvvvk.', 'kvkvk.kvkvk.', '..kvk...kvk.', '.kvk...kvk..', '.kvk...kvk..', '.kk....kk...', '............', '.kvk...kvk..', '.kk....kk...', '............'],
  rest: ['.....k......', '....kok.....', '....kyok....', '...koyyok...', '...kywyyk...', '..koyyyyok..', '...kooook...', '.kNnk..kNnk.', '..kNnnnnNk..', '..knNNNNnk..', '.kNnk..kNnk.', '............'],
  loot: ['............', '.kkkkkkkkkk.', '.knnnnnnnnk.', '.knNnnnnNnk.', '.knnNnnNnnk.', '.kkkkkkkkkk.', '.knnnyynnnk.', '.knnnYYnnnk.', '.knnnnnnnnk.', '.kNNNNNNNNk.', '.kkkkkkkkkk.', '............'],
  supply: ['..kkkkkkkk..', '.kbbbbbbbbk.', '.kbBbbbbBbk.', '.kbbbbbbbbk.', '.kkkkkkkkkk.', '..kn....nk..', '..knkkkknk..', '..kn....nkk.', '..knkkkknkbk', '..kn....nk..', '.kkk....kkk.', '............'],
  shop: ['....k..k....', '.....kk.....', '....kYYk....', '...kyyyyk...', '..kyyyyyyk..', '.kyyykkyyyk.', '.kyykyyyyyk.', '.kyyykkyyyk.', '.kyyyyykyyk.', '.kyyykkyyyk.', '..kYYYYYYk..', '...kkkkkk...'],
  depot: ['.kk.....kk..', 'ksk....kSk..', 'kssk..kssk..', '.kssksssk...', '..ksssssk...', '...kssSk....', '...kssSk....', '...kssSk....', '...kssSk....', '...kssSk....', '...kssSk....', '....kkk.....'],
  rescue: ['.....kk.....', '....kwwk..k.', '....kwwk.kwk', '.....kk..kwk', '...kkbbkkbk.', '..kbbbbbbk..', '..kbkbbbk...', '....kbbk....', '....kbbk....', '...kbkkbk...', '...kbk.kbk..', '...kk...kk..'],
  drive: ['...kkkkkk...', '..kGGGGGGk..', '.kGGkkkkGGk.', 'kGGk....kGGk', 'kGk......kGk', 'kGk..yy..kGk', 'kGk.ywwy.kGk', 'kGk.ywwy.kGk', 'kGk..yy..kGk', 'kGk......kGk', 'kGk.k..k.kGk', 'kkkkkkkkkkkk'],
  wreck: ['............', '........kk..', '......kkrrk.', '....kkrrrrk.', '..kkrrkrrrk.', '.krrkrrrrk..', '.krrrrrrk...', '..kkrrrk....', '...kgkkgk...', '....k..k....', 'kNNNNNNNNNNk', '............'],
  fog: ['............', '....kkkk....', '...kggggk...', '.kkgggggGkk.', 'kgggggggggGk', 'kGggggggGGGk', '.kkkkkkkkkk.', '............', '..kkkkkkkk..', '.kgggggggGk.', '..kkkkkkkk..', '............'],
  start: ['.....kk.....', '....kRRk....', '...kRrrRk...', '..kRrrrrRk..', '.kkkkkkkkkk.', '..kppppppk..', '..kpkkpkkk..', '..kpkkpkpk..', '..kppppppk..', '..kkkkkkkk..', '............', '............'],
};
const NAMES = { fight: '戰鬥', elite: '精英', event: '事件', unknown: '未知', rest: '休息', loot: '搜刮', supply: '補給', shop: '商人', depot: '機廠', rescue: '救援', drive: '行駛戰', wreck: '殘骸', fog: '霧區', boss: 'Boss' };

function icon(b, x, y, rows, s = 1, fade = 0) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = IC[row[i]];
      if (!c) continue;
      const col = fade ? mix(c, PAPER[5], fade) : c;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) b.set(x + i * s + dx, y + j * s + dy, col);
    }
  });
}

// ---------- 背景：舊地形圖 ----------
function parchment(b) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = 4.3 + (fbm(x / 50, y / 50, 301) - 0.5) * 2 + (hash2(x, y, 302) - 0.5) * 0.7 + (bayer(x, y) - 0.5) * 0.5;
      if (fbm(x / 22, y / 22, 304) > 0.7) v -= 1.1; // 污漬
      const dx = (x - W / 2) / (W / 2);
      const dy = (y - H / 2) / (H / 2);
      v -= Math.max(0, Math.hypot(dx, dy) - 0.75) * 4;
      if (x === 213 || x === 426 || y === 180) v -= 0.9; // 摺痕
      else if (x === 214 || x === 427 || y === 181) v += 0.6;
      b.set(x, y, PAPER[clamp(Math.round(v), 0, 6)]);
    }
  }
  // 等高線
  const lv = (x, y) => Math.floor(fbm(x / 70, y / 70, 303) * 11);
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const a = lv(x, y);
      if (a !== lv(x + 1, y) || a !== lv(x, y + 1)) b.blend(x, y, '#7a6040', 0.55);
    }
  }
  // 河、湖
  for (let y = 0; y < H; y++) {
    const cx = 336 + Math.sin(y / 45) * 22 + Math.sin(y / 17) * 5;
    for (let k = -2; k <= 2; k++) b.set(cx + k, y, Math.abs(k) === 2 ? '#4a6470' : k === 0 ? '#8aa6b0' : '#6a8894');
  }
  for (let y = 300; y < 352; y++) {
    for (let x = 470; x < 560; x++) {
      const d = Math.hypot((x - 515) / 40, (y - 328) / 20) + (vnoise(x / 6, y / 6, 307) - 0.5) * 0.3;
      if (d < 1) b.set(x, y, d > 0.9 ? '#4a6470' : (x + y) % 7 === 0 ? '#8aa6b0' : '#6a8894');
    }
  }
  // 樹林的符號
  for (let y = 26; y < H - 26; y += 7) {
    for (let x = 6; x < W - 6; x += 8) {
      const px = x + Math.floor(hash2(x, y, 308) * 5);
      const py = y + Math.floor(hash2(x, y, 309) * 4);
      if (fbm(px / 40, py / 40, 305) < 0.58) continue;
      b.set(px, py, '#4a5a34');
      b.set(px - 1, py + 1, '#4a5a34');
      b.set(px + 1, py + 1, '#4a5a34');
      b.set(px, py + 2, '#5a4a30');
    }
  }
}

// ---------- 路線 ----------
// [欄, y, 種類]
const COLS = [
  [[180, 'start']],
  [[100, 'fight'], [182, 'loot'], [262, 'event']],
  [[78, 'supply'], [160, 'event'], [238, 'fight'], [300, 'unknown']],
  [[70, 'shop'], [140, 'fight'], [216, 'rescue'], [292, 'unknown']],
  [[100, 'elite'], [182, 'rest'], [270, 'loot']],
  [[70, 'drive'], [150, 'event'], [230, 'wreck'], [300, 'fight']],
  [[90, 'loot'], [170, 'unknown'], [250, 'fight'], [305, 'fog']],
  [[112, 'depot'], [200, 'event'], [285, 'elite']],
  [[142, 'rest'], [246, 'supply']],
  [[190, 'boss']],
];
const LINKS = [
  [[0, 1, 2]],
  [[0, 1], [1, 2], [2, 3]],
  [[0], [1, 2], [2], [3]],
  [[0], [0, 1], [1, 2], [2]],
  [[0, 1], [1, 2], [2, 3]],
  [[0], [0, 1], [2], [2, 3]],
  [[0], [0, 1], [1, 2], [2]],
  [[0], [0, 1], [1]],
  [[0], [0]],
];
const PATH = [[0, 0], [1, 1], [2, 1]]; // 走過的
const HERE = [2, 1];
const NEXT = [[3, 1, 1], [3, 2, 2]]; // 可以選的下一站：[欄, 第幾個, 燃料]
const HOVER = [3, 2];

function nodePos(c, i) {
  const [y] = COLS[c][i];
  if (c === 0 || c === 9) return [40 + c * 62, y];
  return [40 + c * 62 + (hash2(c, i, 311) - 0.5) * 12, y + (hash2(c, i, 312) - 0.5) * 8];
}

function railLine(b, x0, y0, x1, y1, col, tie, w = 1) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / L;
  const uy = (y1 - y0) / L;
  for (let t = 0; t <= L; t += 0.5) {
    const x = x0 + ux * t;
    const y = y0 + uy * t;
    for (let k = 0; k < w; k++) b.set(x - uy * k, y + ux * k, col);
    if (Math.round(t * 2) % 10 === 0) for (let k = -2.5; k <= 2.5; k += 0.5) b.set(x - uy * k, y + ux * k, tie);
  }
}

const isPath = (c, i) => PATH.some(([pc, pi]) => pc === c && pi === i);
const isNext = (c, i) => NEXT.some(([nc, ni]) => nc === c && ni === i);

function badge(b, x, y, kind, state) {
  const big = kind === 'boss';
  const r = big ? 15 : 10;
  if (state === 'next') {
    for (let a = 0; a < 90; a++) {
      const t = (a / 90) * Math.PI * 2;
      for (const rr of [r + 2.5, r + 3.5]) b.set(x + Math.cos(t) * rr, y + Math.sin(t) * rr, rr > r + 3 ? '#a87a28' : '#ffd060');
    }
  }
  b.shade(x + 1.5, y + 2, r, r, ['#5a4630']);
  b.shade(x, y, r + 0.8, r + 0.8, [INK]);
  const fill = state === 'past' ? ramp('#b8a882', 4, 0.3, 0.15) : big ? ramp('#c86a50', 4, 0.5, 0.25) : ramp('#e8dcbc', 4, 0.35, 0.15);
  b.shade(x, y, r, r, fill);
  const fade = state === 'past' ? 0.45 : state === 'far' ? 0.12 : 0;
  if (big) icon(b, Math.round(x - 12), Math.round(y - 12), ICONS.elite, 2, fade);
  else icon(b, Math.round(x - 6), Math.round(y - 6), ICONS[kind], 1, fade);
  if (state === 'visited') {
    // 走過的：紅墨水畫的圈
    for (let a = 0; a < 70; a++) {
      const t = (a / 70) * Math.PI * 2;
      if (a > 62) continue;
      const rr = r + 3 + Math.sin(t * 3) * 0.6;
      b.set(x + Math.cos(t) * rr, y + Math.sin(t) * rr, '#9a2a20');
    }
  }
}

function fogOverlay(b) {
  for (let y = 0; y < H; y++) {
    const edge = 78 + Math.sin(y / 23) * 8 + (fbm(0, y / 18, 313) - 0.5) * 22;
    for (let x = 0; x < Math.min(W, edge + 18); x++) {
      const d = edge - x;
      let a = d > 0 ? 0.82 : 0.82 * (1 + d / 18);
      if (a <= 0) continue;
      a = Math.floor(a * 5 + bayer(x, y) * 0.999) / 5;
      const swirl = fbm(x / 14, y / 14, 315);
      const c = swirl > 0.62 ? '#8a9094' : swirl < 0.35 ? '#d6dadc' : '#b4babc';
      b.blend(x, y, c, a);
    }
  }
}

function trainMark(b, x, y) {
  const rows = ['..kkk.........', '..kGk.........', '.kkkkkkkkkk...', '.kGGGGGGGkrkk.', 'kGGGGGGGGkrrrk', 'kGGyGGGGGkrrrk', 'kkkkkkkkkkkkkk', '.kGk.kGk..kGk.', '..k...k....k..'];
  const col = { k: OUT, G: '#2e4a3a', r: '#a8322a', y: '#ffe9a0' };
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (col[row[i]]) b.set(x + i, y + j, col[row[i]]);
  });
}

function smallIcon(b, x, y, kind) {
  if (kind === 'coal') {
    for (const [cx, cy, r] of [[x + 3, y + 5, 2.6], [x + 6, y + 4, 2.4], [x + 4.5, y + 2.5, 2]]) b.shade(cx, cy, r, r, ['#0c0d0f', '#1c1e22', '#3a3e46', '#6a707a']);
  } else if (kind === 'gear') {
    for (let a = 0; a < 8; a++) {
      const t = (a / 8) * Math.PI * 2;
      b.rect(Math.round(x + 4 + Math.cos(t) * 4) - 1, Math.round(y + 4 + Math.sin(t) * 4) - 1, 2, 2, STEEL[3]);
    }
    b.shade(x + 4, y + 4, 3.4, 3.4, STEEL);
    b.set(x + 4, y + 4, '#16140f');
    b.set(x + 3, y + 4, '#16140f');
  } else if (kind === 'person') {
    b.shade(x + 4, y + 2, 1.8, 1.8, ['#c8a080', '#e0c0a0']);
    b.shade(x + 4, y + 7, 3, 2.6, ['#2a4a6a', '#4a7aaa', '#6a9aca']);
  } else if (kind === 'heart') {
    ['.kk.kk.', 'krrkrrk', 'krrrrrk', '.krrrk.', '..krk..', '...k...'].forEach((row, j) => {
      for (let i = 0; i < 7; i++) if (row[i] !== '.') b.set(x + i, y + 1 + j, row[i] === 'k' ? OUT : '#d8483a');
    });
  } else if (kind === 'wagon') {
    b.rect(x, y + 1, 10, 6, OUT);
    b.rect(x + 1, y + 2, 8, 4, '#7a3a2c');
    b.rect(x + 2, y + 3, 2, 2, '#6a8a94');
    b.rect(x + 6, y + 3, 2, 2, '#6a8a94');
  }
}

export function render() {
  const b = new Buf(W, H);
  parchment(b);
  // 路線
  for (let c = 0; c < LINKS.length; c++) {
    LINKS[c].forEach((outs, i) => {
      const [x0, y0] = nodePos(c, i);
      for (const j of outs) {
        const [x1, y1] = nodePos(c + 1, j);
        let col = '#8a7254';
        let tie = '#9a8464';
        let w = 1;
        if (isPath(c, i) && isPath(c + 1, j)) {
          col = '#8a2a1e';
          tie = '#8a2a1e';
          w = 2;
        } else if (c === HERE[0] && i === HERE[1] && isNext(c + 1, j)) {
          col = INK;
          tie = '#c88a2a';
          w = 2;
        } else if (c < HERE[0]) {
          col = '#a8946c';
          tie = '#b4a07a';
        }
        railLine(b, x0, y0, x1, y1, col, tie, w);
      }
    });
  }
  // 節點
  COLS.forEach((col, c) => {
    col.forEach(([, kind], i) => {
      const [x, y] = nodePos(c, i);
      let state = 'far';
      if (isPath(c, i)) state = 'visited';
      else if (c <= HERE[0]) state = 'past';
      else if (isNext(c, i)) state = 'next';
      else if (c === HERE[0] + 1) state = 'far';
      else state = 'normal';
      badge(b, x, y, kind, state);
    });
  });
  const [hx, hy] = nodePos(HERE[0], HERE[1]);
  trainMark(b, Math.round(hx - 7), Math.round(hy - 24));
  fogOverlay(b);
  // 上面的資源列、下面的圖例
  for (let y = 0; y < 21; y++) for (let x = 0; x < W; x++) b.set(x, y, y === 20 ? '#4a4030' : '#16140f');
  for (let y = 334; y < H; y++) for (let x = 0; x < W; x++) b.blend(x, y, '#16140f', y === 334 ? 1 : 0.9);
  smallIcon(b, 8, 6, 'coal');
  smallIcon(b, 92, 6, 'gear');
  smallIcon(b, 162, 6, 'person');
  smallIcon(b, 226, 6, 'wagon');
  smallIcon(b, 290, 6, 'heart');
  // 圖例的圖示（位置跟著字寬算，畫完字再補）
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.font = '11px Cubic';
  const legend = ['fight', 'elite', 'event', 'unknown', 'rest', 'loot', 'supply', 'shop', 'depot', 'rescue', 'drive', 'wreck', 'fog', 'boss'];
  let lx = 8;
  const lpos = [];
  for (const k of legend) {
    lpos.push([k, lx]);
    lx += 15 + g.measureText(NAMES[k]).width + 9;
  }
  for (const [k, x] of lpos) icon(b, x, 341, k === 'boss' ? ICONS.elite : ICONS[k]);

  const img = g.createImageData(W, H);
  img.data.set(b.d);
  g.putImageData(img, 0, 0);
  g.textBaseline = 'top';
  // 資源列
  const txt = (s, x, y, c = '#e8e0c8') => {
    g.fillStyle = c;
    g.fillText(s, x, y);
  };
  txt('燃料', 20, 5, '#a89c84');
  txt('7 / 12', 46, 5);
  txt('零件', 104, 5, '#a89c84');
  txt('46', 130, 5);
  txt('乘客', 174, 5, '#a89c84');
  txt('2', 200, 5);
  txt('車廂', 240, 5, '#a89c84');
  txt('4', 266, 5);
  txt('車體', 300, 5, '#a89c84');
  txt('82%', 326, 5);
  const day = '第 2 天 · 下午';
  txt(day, W - 8 - g.measureText(day).width, 5, '#c8b890');
  // 標題、霧的警告
  g.fillStyle = 'rgba(22,20,15,0.85)';
  g.fillRect(452, 26, 180, 30);
  txt('第一段 · 林場線', 460, 29, '#e8d8a8');
  txt('終點：舊礦場的 Boss 站', 460, 42, '#a89c84');
  g.fillStyle = 'rgba(22,20,15,0.8)';
  g.fillRect(8, 26, 112, 15);
  txt('霧：再 2 站追上你', 12, 28, '#ff8a70');
  // 地名（舊地圖上的字）
  g.globalAlpha = 0.7;
  txt('霧嵐林場', 176, 318, '#5a4630');
  txt('黑沼', 268, 36, '#5a4630');
  txt('北溪', 348, 112, '#3a5a68');
  txt('舊礦場', 556, 300, '#5a4630');
  g.globalAlpha = 1;
  // 可以選的路：要燒多少燃料
  for (const [c, i, cost] of NEXT) {
    const [x0, y0] = nodePos(HERE[0], HERE[1]);
    const [x1, y1] = nodePos(c, i);
    const mx = Math.round((x0 + x1) / 2);
    const my = Math.round((y0 + y1) / 2);
    g.fillStyle = 'rgba(22,20,15,0.85)';
    g.fillRect(mx - 4, my - 7, 24, 13);
    g.fillStyle = '#ffb060';
    g.fillText(`−${cost}`, mx + 6, my - 6);
    g.fillStyle = '#d8883a';
    g.fillRect(mx - 1, my - 3, 5, 5);
  }
  // 滑鼠指著的節點：說明
  const [tx, ty] = nodePos(HOVER[0], HOVER[1]);
  const bx = Math.round(tx + 18);
  const by = Math.round(ty - 34);
  g.fillStyle = 'rgba(20,18,14,0.94)';
  g.fillRect(bx, by, 146, 72);
  g.fillStyle = '#c8a050';
  g.fillRect(bx, by, 146, 1);
  g.fillRect(bx, by + 71, 146, 1);
  g.fillRect(bx, by, 1, 72);
  g.fillRect(bx + 145, by, 1, 72);
  txt('救援：被困的小站', bx + 6, by + 4, '#ffd060');
  txt('倖存者在月台等車，', bx + 6, by + 19, '#d8d0b8');
  txt('守住 90 秒讓他們上車。', bx + 6, by + 31, '#d8d0b8');
  txt('獎勵：乘客 1～3 人', bx + 6, by + 45, '#9ad08a');
  txt('燃料 −2　霧 +1', bx + 6, by + 57, '#ff9a70');
  // 圖例的字
  for (const [k, x] of lpos) txt(NAMES[k], x + 15, 342, '#c8c0a8');
  return cv;
}
