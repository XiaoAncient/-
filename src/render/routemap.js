// 火車模式的路線圖（0.77）：像殺戮尖塔的地圖，但橫著走（火車往右開），路線畫成鐵軌，背景是一張舊的地形圖（樣本 tools/artlab/shots/v2_路線圖.png）。
// 畫在 640 × 360 的畫布上（介面再放大）。背景每一趟畫一次；路線、站、投票變了才重畫。
//   draw(ctx, view)：view = { run, phase, votes（[{ node, color }]）, hover（滑鼠指著哪一站）, next（決定去哪一站）, timer, fuel, wood, misty }
//   hit(x, y, run)：畫布座標 → 指到下一欄的哪一站（可以選的才算），沒有是 -1
import { hash2 } from '../sim/rng.js';
import { Buf, mix, ramp, bayer, clamp, fbm, vnoise, toCanvas, OUT, STEEL } from './trainart.js';
import { routeMap, nextChoices, nodeName, stationSeed } from '../sim/trainrun.js';
import { legSecs } from '../sim/traindrive.js'; // 1.10.0
import { stationSiteOf } from '../sim/mapgen_stations.js';
import { ROUTE, isNight, SEG_NAMES, SEGS, fuelCap, REWARD_STAGE_INFO } from '../data/train.js';
import { fogLv } from '../data/trainmeta.js';
import { scoutAt, SCOUT_COLS } from '../sim/trainscout.js';
import { ENEMIES } from '../data/enemies.js';

export const RW = 640;
export const RH = 360;
const PAPER = ['#6e5a3c', '#8a7450', '#a48c62', '#b8a274', '#c8b488', '#d6c49c', '#e2d4b0'];
const INK = '#3a2a1a';
const FONT = "11px 'Cubic 11'";

const IC = {
  k: '#2a1e14', w: '#ece2c8', W: '#b8ac90', r: '#b8322a', R: '#6a1e18', y: '#e8b84a', Y: '#a87a28', o: '#e07a2a',
  n: '#8a5a32', N: '#5a3a1e', b: '#4a7aaa', B: '#2a4a6a', p: '#e6d8b4', G: '#5e6262',
};
const ICONS = {
  fight: ['............', '...kkkkkk...', '..kwwwwwwk..', '.kwwwwwwwWk.', '.kwkkwwkkWk.', '.kwkkwwkkWk.', '.kwwwwwwwWk.', '..kwwkkwWk..', '...kwwwWk...', '...kwkwkk...', '....kkkk....', '............'],
  end: ['.R........R.', '.Rr.kkkk.rR.', '..rkwwwwkr..', '.kwwwwwwwWk.', '.kwrrwwrrWk.', '.kwrrwwrrWk.', '.kwwwwwwwWk.', '..kwwkkwWk..', '...kwwwWk...', '...kwkwkk...', '....kkkk....', '............'],
  rest: ['.....k......', '....kok.....', '....kyok....', '...koyyok...', '...kywyyk...', '..koyyyyok..', '...kooook...', '.kNnk..kNnk.', '..kNnnnnNk..', '..knNNNNnk..', '.kNnk..kNnk.', '............'],
  supply: ['..kkkkkkkk..', '.kbbbbbbbbk.', '.kbBbbbbBbk.', '.kbbbbbbbbk.', '.kkkkkkkkkk.', '..kn....nk..', '..knkkkknk..', '..kn....nkk.', '..knkkkknkbk', '..kn....nk..', '.kkk....kkk.', '............'],
  horde: ['..kkk..kkk..', '.kwwwkkwwwk.', '.kwkwkkwkwk.', '.kwwwkkwwwk.', '..kwk..kwk..', '.....kkk....', 'oo..kwwwk...', '.oo.kwkwk...', 'oo..kwwwk...', '.....kwk....', '.rrrrrrrrrr.', '............'],
  loot: ['............', '..kkkkkkkk..', '.knnnnnnnnk.', '.knNnnnnNnk.', '.kkkkkkkkkk.', '.knnnnnnnnk.', '.knnnyynnnk.', '.knnnYYnnnk.', '.knnnnnnnnk.', '.kkkkkkkkkk.', '.kk......kk.', '............'],
  trade: ['............', '....kkkk....', '...kyyyyk...', '..kyYyyYyk..', '..kyyyyyyk..', '..kykkkkyk..', '..kyyyyyyk..', '..kyYyyYyk..', '...kyyyyk...', '....kkkk....', '............', '............'],
  event: ['............', '...kkkkkk...', '..kwwwwwwk..', '..kwkkkkwk..', '..kkk..kwk..', '.....kkwk...', '....kwwk....', '....kwk.....', '....kkk.....', '....kwk.....', '....kkk.....', '............'],
  elite: ['.R........R.', '.Rr......rR.', '..rkkkkkkr..', '.kwwwwwwwWk.', '.kwrrwwrrWk.', '.kwrrwwrrWk.', '.kwwwwwwwWk.', '..kwwkkwWk..', '...kwwwWk...', '...kwkwkk...', '....kkkk....', '............'],
  depot: ['............', '.kk.....kk..', '.kWk...kWk..', '..kWkkkWk...', '...kWWWk....', '....kWk.....', '....kGk.....', '....kWk.....', '....kGk.....', '....kWk.....', '....kkk.....', '............'], // 0.97 機廠：扳手
  mystery: ['............', '.kkk...kkk..', 'kwwwk.kwwwk.', 'kkkwk.kkkwk.', '..kwk...kwk.', '.kwk...kwk..', '.kwk...kwk..', '.kk....kk...', '.kwk...kwk..', '.kk....kk...', '............', '............'], // 1.5.0 未知 ？？
  wreck: ['............', '.......kk...', '......knnk..', '.....knNnnk.', '....knnnNk..', '...knNnnk...', '..knnnNk.r..', '.knnnnk..r..', '.kkkkk......', '..kk.kk..r..', '............', '............'], // 1.29.0 殘骸：歪倒的車廂
  fogzone: ['............', '..kkkk......', '.kwwwwk.kk..', 'kwwGGwwkwwk.', 'kwGkkGwwwGk.', '.kkWWkkwGk..', '..kWWWWkk...', '.kWWkkWWWk..', 'kWWk..kWWWk.', '.kk....kkk..', '............', '............'], // 1.5.0 霧區
  tunnel: ['..kkk..', '.kGGGk.', 'kGkkkGk', 'kGkkkGk', 'kGk.kGk'], // 1.10.0 隧道
  bridge: ['kkkkkkk', 'k.k.k.k', 'kkkkkkk', 'bBbbBbb', '.bBb.bB'], // 1.10.0 長橋
  start: ['.....kk.....', '....kRRk....', '...kRrrRk...', '..kRrrrrRk..', '.kkkkkkkkkk.', '..kppppppk..', '..kpkkpkkk..', '..kpkkpkpk..', '..kppppppk..', '..kkkkkkkk..', '............', '............'],
};

const colX = (c) => 40 + c * 62;
const nodeY = (n) => 40 + n.y * 270;

// 每一站在畫布上的位置（照種子微微錯開，不會每一欄都對齊）
export function nodePos(run, c, i) {
  const m = routeMap(run.seed, run.seg);
  const n = m.cols[c][i];
  if (c === 0 || c === m.cols.length - 1) return [colX(c), nodeY(n)];
  return [colX(c) + (hash2(c, i, run.seed & 0xffff) - 0.5) * 12, nodeY(n)];
}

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

// ---------- 背景：舊地形圖（每一趟的種子畫一次） ----------
const paperCache = new Map();
function paper(seed) {
  if (paperCache.has(seed)) return paperCache.get(seed);
  const b = new Buf(RW, RH);
  const s = seed & 0xffff;
  for (let y = 0; y < RH; y++) {
    for (let x = 0; x < RW; x++) {
      let v = 4.3 + (fbm(x / 50, y / 50, 301 + s) - 0.5) * 2 + (hash2(x, y, 302) - 0.5) * 0.7 + (bayer(x, y) - 0.5) * 0.5;
      if (fbm(x / 22, y / 22, 304 + s) > 0.7) v -= 1.1; // 污漬
      const dx = (x - RW / 2) / (RW / 2);
      const dy = (y - RH / 2) / (RH / 2);
      v -= Math.max(0, Math.hypot(dx, dy) - 0.75) * 4;
      if (x === 213 || x === 426 || y === 180) v -= 0.9; // 摺痕
      else if (x === 214 || x === 427 || y === 181) v += 0.6;
      b.set(x, y, PAPER[clamp(Math.round(v), 0, 6)]);
    }
  }
  const lv = (x, y) => Math.floor(fbm(x / 70, y / 70, 303 + s) * 11);
  for (let y = 0; y < RH - 1; y++) for (let x = 0; x < RW - 1; x++) {
    const a = lv(x, y);
    if (a !== lv(x + 1, y) || a !== lv(x, y + 1)) b.blend(x, y, '#7a6040', 0.55);
  }
  // 河（照種子換位置）
  const rx = 200 + (s % 240);
  for (let y = 0; y < RH; y++) {
    const cx = rx + Math.sin(y / 45 + s) * 22 + Math.sin(y / 17) * 5;
    for (let k = -2; k <= 2; k++) b.set(cx + k, y, Math.abs(k) === 2 ? '#4a6470' : k === 0 ? '#8aa6b0' : '#6a8894');
  }
  // 樹林的符號
  for (let y = 26; y < RH - 26; y += 7) {
    for (let x = 6; x < RW - 6; x += 8) {
      const px = x + Math.floor(hash2(x, y, 308) * 5);
      const py = y + Math.floor(hash2(x, y, 309) * 4);
      if (fbm(px / 40, py / 40, 305 + s) < 0.58) continue;
      b.set(px, py, '#4a5a34');
      b.set(px - 1, py + 1, '#4a5a34');
      b.set(px + 1, py + 1, '#4a5a34');
      b.set(px, py + 2, '#5a4a30');
    }
  }
  const cv = toCanvas(b);
  paperCache.clear(); // 只留一張（一次只有一趟）
  paperCache.set(seed, cv);
  return cv;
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

function badge(b, x, y, kind, state) {
  const big = kind === 'end';
  const r = big ? 15 : 10;
  if (state === 'next' || state === 'picked') {
    const ring = state === 'picked' ? ['#ffe9a0', '#c8a050'] : ['#ffd060', '#a87a28'];
    for (let a = 0; a < 90; a++) {
      const t = (a / 90) * Math.PI * 2;
      for (const rr of [r + 2.5, r + 3.5]) b.set(x + Math.cos(t) * rr, y + Math.sin(t) * rr, rr > r + 3 ? ring[1] : ring[0]);
    }
  }
  b.shade(x + 1.5, y + 2, r, r, ['#5a4630']);
  b.shade(x, y, r + 0.8, r + 0.8, [INK]);
  const fill = state === 'past' ? ramp('#b8a882', 4, 0.3, 0.15) : big ? ramp('#c86a50', 4, 0.5, 0.25) : ramp('#e8dcbc', 4, 0.35, 0.15);
  b.shade(x, y, r, r, fill);
  const fade = state === 'past' ? 0.45 : state === 'far' ? 0.12 : 0;
  if (big) icon(b, Math.round(x - 12), Math.round(y - 12), ICONS.end, 2, fade);
  else icon(b, Math.round(x - 6), Math.round(y - 6), ICONS[kind] ?? ICONS.fight, 1, fade);
  if (state === 'visited') {
    for (let a = 0; a < 62; a++) {
      const t = (a / 70) * Math.PI * 2;
      const rr = r + 3 + Math.sin(t * 3) * 0.6;
      b.set(x + Math.cos(t) * rr, y + Math.sin(t) * rr, '#9a2a20');
    }
  }
}

function fog(b, edge) {
  for (let y = 0; y < RH; y++) {
    const e = edge + Math.sin(y / 23) * 8 + (fbm(0, y / 18, 313) - 0.5) * 22;
    for (let x = 0; x < Math.min(RW, e + 18); x++) {
      const d = e - x;
      let a = d > 0 ? 0.82 : 0.82 * (1 + d / 18);
      if (a <= 0) continue;
      a = Math.floor(a * 5 + bayer(x, y) * 0.999) / 5;
      const swirl = fbm(x / 14, y / 14, 315);
      b.blend(x, y, swirl > 0.62 ? '#8a9094' : swirl < 0.35 ? '#d6dadc' : '#b4babc', a);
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

// 路線、站、霧（變了才重畫）
let layerKey = '';
let layerCv = null;
function layer(view) {
  const { run } = view;
  const key = JSON.stringify([run.seed, run.seg ?? 1, run.col, run.node, run.path, run.mist, view.next, view.choosing, run.fog ?? 0]); // 1.7.1 審查：段數 // 1.2.0 霧濃度（晚上的月亮）
  if (key === layerKey && layerCv) return layerCv;
  const m = routeMap(run.seed, run.seg);
  const b = new Buf(RW, RH);
  const here = [run.col, run.node];
  const onPath = (c, i) => run.path[c] === i && c <= run.col;
  const next = new Set(view.choosing ? nextChoices(run).map((o) => o.node) : []);
  for (let c = 0; c < m.links.length; c++) {
    m.links[c].forEach((outs, i) => {
      const [x0, y0] = nodePos(run, c, i);
      for (const [j] of outs) {
        const [x1, y1] = nodePos(run, c + 1, j);
        let col = '#8a7254';
        let tie = '#9a8464';
        let w = 1;
        if (onPath(c, i) && onPath(c + 1, j)) {
          col = '#8a2a1e';
          tie = '#8a2a1e';
          w = 2;
        } else if (c === here[0] && i === here[1] && (next.has(j) || view.next === j)) {
          col = INK;
          tie = view.next === j ? '#ffd060' : '#c88a2a';
          w = 2;
        } else if (c < here[0]) {
          col = '#a8946c';
          tie = '#b4a07a';
        }
        railLine(b, x0, y0, x1, y1, col, tie, w);
      }
    });
  }
  // 1.7.1 審查：轉轍器走過的那一段（沒有連線）照樣畫成走過的路；選好要走轉轍器的時候也畫出來
  for (let c = 0; c < run.col; c++) {
    const i = run.path[c];
    const j = run.path[c + 1];
    if (i === undefined || j === undefined || (m.links[c]?.[i] ?? []).some(([k]) => k === j)) continue;
    const [x0, y0] = nodePos(run, c, i);
    const [x1, y1] = nodePos(run, c + 1, j);
    railLine(b, x0, y0, x1, y1, '#8a2a1e', '#8a2a1e', 2);
  }
  if (Number.isInteger(view.next) && !(m.links[here[0]]?.[here[1]] ?? []).some(([k]) => k === view.next) && m.cols[here[0] + 1]?.[view.next]) {
    const [x0, y0] = nodePos(run, here[0], here[1]);
    const [x1, y1] = nodePos(run, here[0] + 1, view.next);
    railLine(b, x0, y0, x1, y1, INK, '#ffd060', 2);
  }
  // 1.10.0 從這一站出去的路上有隧道、長橋：路的中間畫小圖示
  for (const [j] of m.links[here[0]]?.[here[1]] ?? []) {
    const [x0, y0] = nodePos(run, here[0], here[1]);
    const [x1, y1] = nodePos(run, here[0] + 1, j);
    for (const s of legSecs(run.seed, run.seg, here[0], here[1], j, m.cols[here[0] + 1]?.[j]?.type === 'horde')) {
      const f = (s.a + s.b) / 2;
      icon(b, Math.round(x0 + (x1 - x0) * f - 3), Math.round(y0 + (y1 - y0) * f - 7), ICONS[s.k]);
    }
  }
  m.cols.forEach((col, c) => {
    col.forEach((n, i) => {
      const [x, y] = nodePos(run, c, i);
      let state = 'normal';
      if (onPath(c, i)) state = 'visited';
      else if (c <= here[0]) state = 'past';
      else if (view.next === i && c === here[0] + 1) state = 'picked';
      else if (next.has(i) && c === here[0] + 1) state = 'next';
      else if (c === here[0] + 1) state = 'far';
      badge(b, x, y, n.type, state);
      if (c === ROUTE.cols - 2 && state !== 'past') icon(b, Math.round(x + 4), Math.round(y - 1), ICONS.depot, 1, state === 'far' ? 0.12 : 0); // 1.17.0 終點前一欄順便有機廠：右下角一個扳手
    });
  });
  // 0.84 晚上的那幾欄：上面畫一個月亮
  m.cols.forEach((col, c) => {
    if (!isNight(c, col[0]?.type, fogLv(run))) return; // 1.2.0 霧濃度 9 級起晚上比較多
    const mx = colX(c);
    b.shade(mx, 31, 5.2, 5.2, [INK]);
    b.shade(mx, 31, 4.4, 4.4, ['#e8d890', '#f4e8b0']);
    b.shade(mx + 2.6, 29.6, 4, 4, [PAPER[4]]);
  });
  const [hx, hy] = nodePos(run, here[0], here[1]);
  trainMark(b, Math.round(hx - 7), Math.round(hy - 24));
  // 霧：蓋住霧追到的那一欄（還沒追到的話在火車後面）
  fog(b, colX(run.mist) + 30);
  layerKey = key;
  layerCv = toCanvas(b);
  return layerCv;
}

// 畫在 ctx（640 × 360）上
export function drawRouteMap(ctx, view) {
  const { run } = view;
  const m = routeMap(run.seed, run.seg);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(paper(((run.seed >>> 0) + ((run.seg ?? 1) - 1) * 7919) >>> 0), 0, 0); // 1.7.1 每一段的紙不一樣
  ctx.drawImage(layer(view), 0, 0);
  ctx.font = FONT;
  ctx.textBaseline = 'top';
  const text = (s, x, y, c = '#e8e0c8') => {
    ctx.fillStyle = c;
    ctx.fillText(s, x, y);
  };
  // 上面：燃料、木板、霧、第幾站
  ctx.fillStyle = 'rgba(22,20,15,0.92)';
  ctx.fillRect(0, 0, RW, 20);
  const gap = run.col - run.mist;
  text('燃料', 8, 5, '#a89c84');
  text(`${Math.round(view.fuel * 10) / 10}/${fuelCap(run)}`, 34, 5); // 1.7.0 煤水車擴充 // 0.78：開車的時候慢慢燒，有小數；0.88 有上限
  text('木板', 64, 5, '#a89c84');
  text(String(view.wood), 90, 5);
  text(`第 ${run.station + 1} 站`, 124, 5, '#c8b890');
  text(gap <= 0 ? '霧追上來了！' : `霧：再 ${gap} 站追上`, 180, 5, gap <= 1 ? '#ff8a70' : '#c8c0a8');
  const seg = `${SEG_NAMES[(run.seg ?? 1) - 1] ?? '第一段'}（共 ${SEGS} 段）· ${m.line}　終點：${m.cols[m.cols.length - 1][0].name}`; // 1.4.0 三段
  text(seg, RW - 8 - ctx.measureText(seg).width, 5, '#e8d8a8');
  // 站名（現在這一站、可以去的站）
  ctx.globalAlpha = 0.85;
  m.cols.forEach((col, c) => col.forEach((n, i) => {
    const [x, y] = nodePos(run, c, i);
    const w = ctx.measureText(n.name).width;
    text(n.name, Math.round(x - w / 2), Math.round(y + (n.type === 'end' ? 18 : 13)), '#3a2a1a');
  }));
  ctx.globalAlpha = 1;
  // 投票：每一票一個點（投的人的顏色）
  const byNode = new Map();
  for (const v of view.votes) {
    if (!byNode.has(v.node)) byNode.set(v.node, []);
    byNode.get(v.node).push(v.color);
  }
  for (const [node, cols] of byNode) {
    if (node < 0 || node >= (m.cols[run.col + 1]?.length ?? 0)) continue;
    const [x, y] = nodePos(run, run.col + 1, node);
    cols.forEach((c, k) => {
      ctx.fillStyle = OUT;
      ctx.fillRect(Math.round(x - cols.length * 4 + k * 8), Math.round(y - 22), 7, 7);
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x - cols.length * 4 + k * 8 + 1), Math.round(y - 21), 5, 5);
    });
  }
  // 0.99 瞭望車廂（view.scout）：前面兩欄有人躲著的站，右上角畫一個小人（黃色）
  if (view.scout) {
    for (let c = run.col + 1; c <= run.col + SCOUT_COLS && c < m.cols.length; c++) {
      m.cols[c].forEach((n, i) => {
        if (!scoutAt(run, c, i, view.riders)?.pass) return;
        const [x, y] = nodePos(run, c, i);
        const px = Math.round(x + 8);
        const py = Math.round(y - 15);
        ctx.fillStyle = OUT;
        ctx.fillRect(px - 1, py - 1, 7, 10);
        ctx.fillStyle = '#ffd060';
        ctx.fillRect(px + 1, py, 3, 3); // 頭
        ctx.fillRect(px, py + 3, 5, 3); // 身體
        ctx.fillRect(px + 1, py + 6, 1, 2); // 腳
        ctx.fillRect(px + 3, py + 6, 1, 2);
      });
    }
  }
  // 可以選的路：要燒多少燃料
  if (view.choosing) {
    const [x0, y0] = nodePos(run, run.col, run.node);
    for (const o of nextChoices(run)) {
      const [x1, y1] = nodePos(run, run.col + 1, o.node);
      const mx = Math.round((x0 + x1) / 2);
      const my = Math.round((y0 + y1) / 2);
      if (o.sw) {
        // 1.6.0 轉轍器：虛線（先畫，標籤蓋在上面）
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = (view.parts ?? 0) >= o.sw ? '#d8a050' : '#8a6a50';
        ctx.beginPath();
        ctx.moveTo(x0 + 0.5, y0 + 0.5);
        ctx.lineTo(x1 + 0.5, y1 + 0.5);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(22,20,15,0.85)';
      ctx.fillRect(mx - 4, my - 7, 24, 13);
      ctx.fillStyle = '#d8883a';
      ctx.fillRect(mx - 1, my - 3, 5, 5);
      const need = Math.round(o.cost * (view.fuelMul ?? 1) * 10) / 10; // 0.94 乘客多燒的燃料
      text(`−${need}`, mx + 6, my - 6, view.fuel >= need ? '#ffb060' : '#ff6a50');
      if (o.sw) {
        ctx.fillStyle = 'rgba(22,20,15,0.85)';
        ctx.fillRect(mx - 4, my + 7, Math.ceil(ctx.measureText(`轉轍 ${o.sw} 零件`).width) + 8, 13);
        text(`轉轍 ${o.sw} 零件`, mx - 1, my + 8, (view.parts ?? 0) >= o.sw ? '#ffd060' : '#ff6a50');
      }
    }
  }
  // 滑鼠指著的站：說明
  if (view.hover >= 0 && view.choosing) {
    const o = nextChoices(run).find((q) => q.node === view.hover);
    if (o) {
      const [tx, ty] = nodePos(run, run.col + 1, o.node);
      const site = o.type === 'fight' || o.type === 'fogzone' ? stationSiteOf(stationSeed({ seed: run.seed, station: run.station + 1, col: run.col + 1, node: o.node }), run.seg ?? 1) : null; // 0.92 哪一種車站
      const lines = [
        [`${o.name}（${nodeName(o.type)}）`, '#ffd060'],
        ...(o.sw ? [[`轉轍器：付 ${o.sw} 個零件換軌（全隊有 ${view.parts ?? 0} 個）`, (view.parts ?? 0) >= o.sw ? '#ffd060' : '#ff6a50']] : []), // 1.6.0
        ...(o.type === 'fogzone' ? [['霧區：一定在霧裡（看不清楚、殭屍多三成、強一級）', '#ff9a70'], ['守住了獎勵加倍：零件、材料兩倍，每個人多一張稀有的', '#9ad08a']] : []), // 1.5.0
        ...(o.type === 'mystery' ? [['到了才知道：事件、戰鬥、商人、搜刮、精英，很少是獎勵關卡', '#d8d0b8'], ['瞭望車廂看得清楚是什麼', '#a89c84']] : []), // 1.5.0（1.8.0 獎勵關卡）
        ...(site ? [[`${site.name}（${site.big ? '大站' : '小站'}）：進站守一波，守住了選一個獎勵`, '#d8d0b8'], [`清完下車偷偷搜：材料、武器（下車才倒數 ${site.time} 秒）`, '#9ad08a'], ['殭屍看不到、聽聲音；有警報屍', '#ff9a70']]
          : o.type === 'elite' ? [['三波屍群，最後一波有小 Boss', '#ff9a70'], ['零件 20～30、砲塔彈藥、稀有選項', '#9ad08a']]
          : o.type === 'horde' ? [['開過去的路上被屍潮追：只能慢慢開', '#ff9a70'], ['撐過去了選一個獎勵', '#9ad08a']]
            : o.type === 'loot' ? [['下車搜：煤袋、木板、子彈、布、藥', '#9ad08a'], ['殭屍看不到、聽聲音；時間到屍潮', '#ff9a70']]
            : o.type === 'wreck' ? [['出軌的列車：車廂裡的貨物箱比一般的箱子好（零件、鐵板、砲塔彈藥、藥）', '#9ad08a'], ['有的車廂門後面躲著殭屍；跟搜刮站一樣，時間到屍潮', '#ff9a70']] // 1.29.0
              : o.type === 'trade' ? [['流動商人：用零件買子彈、藥', '#9ad08a'], ['燃料、木板、砲塔彈藥箱', '#9ad08a']]
                : o.type === 'event' ? [['到了才知道會遇到什麼', '#d8d0b8'], ['大家投票決定怎麼做', '#d8d0b8']]
          : o.type === 'rest' ? [['休息：全隊回五成生命', '#d8d0b8'], ['睡覺：回滿，霧追近一站', '#d8d0b8']]
            : o.type === 'depot' ? [['鍋爐修好、窗戶的木板補滿', '#9ad08a'], ['用零件升級窗戶、加固鍋爐', '#9ad08a']] // 0.97
            : o.type === 'supply' ? [[`拿燃料 +${ROUTE.supply.fuel}、木板 +${ROUTE.supply.wood}`, '#9ad08a']]
              : o.type === 'end' ? [[(run.seg ?? 1) < SEGS ? '終點站：兩波，最後有 Boss；守住了換到下一段' : '終點站：兩波，最後有大 Boss；守住就通關', '#ff9a70']] : []), // 1.7.1 三段
        ...(run.col + 1 === ROUTE.cols - 2 ? [['＋機廠：鍋爐修好、窗戶的木板補滿；升級窗戶、加固鍋爐、加掛車廂、車頭升級（零件）', '#9ad08a']] : []), // 1.17.0
        ...scoutLines(view.scout ? scoutAt(run, run.col + 1, o.node, view.riders) : null), // 0.99 瞭望車廂的偵察
        [view.fuel >= Math.round(o.cost * (view.fuelMul ?? 1) * 10) / 10 ? `燃料 −${Math.round(o.cost * (view.fuelMul ?? 1) * 10) / 10}（中速；慢速一半、快速兩倍${(view.fuelMul ?? 1) !== 1 ? `；乘客、車廂、車頭 ×${view.fuelMul.toFixed(2).replace(/0$/, '')}` : ''}）` : `燃料不夠：開到一半會燒完，只能慢慢開（霧多追近 ${ROUTE.crawlMist} 站）`, '#ff9a70'],
      ];
      // 1.31.4 使用者：說明會超出畫面看不到。太長的一行折成好幾行（最寬 TIP_W），放在站的右邊或左邊（哪邊放得下），上下左右都夾在畫面裡
      const rows = lines.flatMap(([s, c]) => wrapText(ctx, s, TIP_W).map((t) => [t, c]));
      const w = Math.ceil(Math.max(...rows.map(([s]) => ctx.measureText(s).width))) + 14;
      const h = rows.length * 13 + 8;
      const top = 24; // 上面的標題列
      const bottom = RH - 26; // 下面的圖例
      const side = tx + 18 + w <= RW - 4 ? tx + 18 : tx - 18 - w >= 4 ? tx - 18 - w : RW - 4 - w;
      const bx = Math.round(Math.max(4, Math.min(RW - 4 - w, side)));
      const by = Math.round(Math.max(top, Math.min(bottom - h, ty - h / 2)));
      ctx.fillStyle = 'rgba(20,18,14,0.94)';
      ctx.fillRect(bx, by, w, h);
      ctx.strokeStyle = '#c8a050';
      ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
      rows.forEach(([s, c], k) => text(s, bx + 7, by + 5 + k * 13, c));
    }
  }
  // 下面：圖例
  ctx.fillStyle = 'rgba(22,20,15,0.9)';
  ctx.fillRect(0, RH - 22, RW, 22);
  let lx = 8;
  for (const k of ['fight', 'elite', 'horde', 'loot', 'wreck', 'trade', 'event', 'mystery', 'fogzone', 'rest', 'supply', 'depot', 'end']) { // 1.29.0 殘骸 // 1.17.0 機廠：終點前一站（休息、補給上的扳手）
    const b = new Buf(12, 12);
    icon(b, 0, 0, k === 'end' ? ICONS.end : ICONS[k]);
    ctx.drawImage(toCanvas(b), lx, RH - 17);
    text(nodeName(k), lx + 15, RH - 17, '#c8c0a8');
    lx += 15 + ctx.measureText(nodeName(k)).width + 7; // 1.29.0 多了殘骸：間距小一點（不然最後一個「終點站」被切掉）
  }
}

// 0.99 偵察到的（說明框多幾行）
// 1.31.4 滑鼠指著的站的說明：一行最寬幾像素（太長的折行）
export const TIP_W = 300;
const BREAK_AFTER = '、，；：。）)　 ';

// 太長的一行折成好幾行（盡量折在標點後面；折下來的那一行前面空一格）
export function wrapText(ctx, s, max) {
  const out = [];
  let rest = s;
  while (ctx.measureText(rest).width > max) {
    let n = 1;
    while (n < rest.length && ctx.measureText(rest.slice(0, n + 1)).width <= max) n++;
    let cut = n;
    for (let i = n; i > n * 0.5; i--) if (BREAK_AFTER.includes(rest[i - 1])) {
      cut = i;
      break;
    }
    out.push(rest.slice(0, cut));
    rest = `　${rest.slice(cut).replace(/^[ 　]+/, '')}`;
  }
  out.push(rest);
  return out;
}

function scoutLines(s) {
  if (!s) return [];
  const out = [];
  if (s.reveal) out.push([`偵察：未知的站其實是${nodeName(s.reveal)}${s.reward && s.reveal === 'reward' ? `（${REWARD_STAGE_INFO[s.reward]?.name ?? ''}）` : ''}`, '#ffd060']); // 1.5.0（1.8.0 獎勵關卡是哪一種）
  if (s.pass) out.push(['偵察：有人躲在這一站（帶上車有報酬）', '#ffd060']);
  if (s.boss) out.push([`偵察：Boss 是${ENEMIES[s.boss]?.name ?? s.boss}`, '#ff9a70']);
  if (s.site) out.push([`偵察：搜刮站是${s.site}`, '#ffd060']);
  if (s.event) out.push([`偵察：事件「${s.event}」`, '#ffd060']);
  if (!out.length) out.push(['偵察：沒看到什麼特別的', '#a89c84']);
  return out;
}

// 畫布座標 → 下一欄可以選的哪一站（沒有是 -1）
export function hitRoute(x, y, run) {
  let best = -1;
  let bd = 16;
  for (const o of nextChoices(run)) {
    const [nx, ny] = nodePos(run, run.col + 1, o.node);
    const d = Math.hypot(nx - x, ny - y);
    if (d < bd) {
      bd = d;
      best = o.node;
    }
  }
  return best;
}
