// 建造介面（美術實驗）：停站的時候按 B 進建造模式。火車以外變暗，車廂上有格子；
// 平車上第二個砲塔位放一座霰彈塔的虛影（綠色＝可以放，圈＝射程）；生活車廂的窗戶標出可以升級。
// 左邊：建造清單（砲塔／車廂／升級／陷阱）；下面：整列火車（每節的耐久，最後是加車廂）。
import { hash2 } from '/src/sim/rng.js';
import { W, H, CY, TY, OUT, Buf, ramp, bayer, stationBase, canvasOf, spritePen, panel, text, STEEL, BLACK, OLIVE } from './art.js';

const CYAN = '#6ad0e0';
const OK = '#5ae07a';

function inTrain(x, y) {
  if (y < TY || y >= TY + 96) return false;
  return x < 192 || (x >= 208 && x < 384) || (x >= 400 && x < 640);
}

function dashedRect(b, x, y, w, h, c) {
  for (let i = 0; i < w; i++) if ((i >> 1) % 2 === 0) {
    b.set(x + i, y, c);
    b.set(x + i, y + h - 1, c);
  }
  for (let j = 0; j < h; j++) if ((j >> 1) % 2 === 0) {
    b.set(x, y + j, c);
    b.set(x + w - 1, y + j, c);
  }
}

function dashedCircle(b, cx, cy, r, c, a = 0.8) {
  const n = Math.floor(r * 2 * Math.PI);
  for (let i = 0; i < n; i++) {
    if ((i >> 2) % 2) continue;
    const t = (i / n) * Math.PI * 2;
    b.blend(cx + Math.cos(t) * r, cy + Math.sin(t) * r, c, a);
  }
}

// 虛影：綠色、半透明的砲塔
function ghostTurret(b, cx, cy, a) {
  for (let y = cy - 12; y <= cy + 12; y++) {
    for (let x = cx - 12; x <= cx + 12; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d < 10) b.blend(x, y, d > 8.5 ? '#c0ffd0' : OK, d > 8.5 ? 0.8 : 0.35 + (bayer(x, y) < 0.25 ? 0.2 : 0));
    }
  }
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  for (let k = 0; k < 18; k++) for (const w of [-2, -1, 0, 1, 2]) b.blend(cx + ca * k - sa * w * (k < 8 ? 1 : 0.5), cy + sa * k + ca * w * (k < 8 ? 1 : 0.5), '#c0ffd0', 0.7);
}

// 清單的小圖示（12×12）
function miniTurret(b, x, y, kind) {
  const col = { mg: BLACK, shot: ramp('#5a4a30', 6), flame: ramp('#8a2a22', 6), bolt: ramp('#6a5a3a', 6), hmg: BLACK, gl: ramp('#4a5230', 6), light: STEEL, spike: STEEL, wire: STEEL }[kind];
  b.shade(x + 6, y + 6, 5, 5, [OUT]);
  b.shade(x + 6, y + 6, 4.4, 4.4, STEEL);
  if (kind === 'light') {
    b.shade(x + 6, y + 6, 3, 3, ['#d8d0a0', '#fff6d8']);
    return;
  }
  if (kind === 'spike') {
    for (let i = 0; i < 4; i++) b.bar(x + 1 + i * 3, y + 10, x + 2 + i * 3, y + 2, 1.4, STEEL);
    return;
  }
  b.shade(x + 6, y + 6, 2.6, 2.6, col);
  const L = kind === 'hmg' ? 7 : kind === 'shot' ? 4 : 6;
  const wd = kind === 'gl' ? 3 : kind === 'shot' ? 3 : 1.6;
  b.bar(x + 6, y + 6, x + 6 + L, y + 6 - L * 0.3, wd, col);
}

export function render(sprites) {
  const b = new Buf(W, H);
  stationBase(b, 0.62);
  // 火車以外變暗
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!inTrain(x, y)) b.blend(x, y, '#05060a', 0.58);
  // 格子（地板上）
  for (const [x0, y0, x1, y1] of [[-32, TY + 16, 176, TY + 80], [210, TY + 16, 382, TY + 80]]) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if ((x - x0) % 16 === 0 || (y - y0) % 16 === 0) b.blend(x, y, CYAN, 0.22);
  }
  // 砲塔位：一個有了，一個空的（放霰彈塔的虛影）
  dashedRect(b, 290, CY - 10, 21, 21, CYAN);
  dashedRect(b, 240, CY + 2, 21, 21, OK);
  dashedCircle(b, 251, CY + 13, 96, OK, 0.55);
  ghostTurret(b, 251, CY + 13, 1.0);
  // 窗戶可以升級：黃框
  for (const x of [52, 118]) dashedRect(b, x - 2, TY + 80, 28, 16, '#ffd060');
  const [cv, g] = canvasOf(b);
  const pen = spritePen(g, sprites);
  pen.both(sprites.soldier.pc0.unarmed, 226, CY - 20, 0.6);
  // ---------- 介面 ----------
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  // 上面的資源
  g.fillStyle = 'rgba(22,20,15,0.92)';
  g.fillRect(0, 0, W, 20);
  text(g, '建造模式', 8, 5, '#ffd060');
  text(g, '零件 46', 80, 5);
  text(g, '木板 8', 140, 5);
  text(g, '鐵板 3', 192, 5);
  text(g, '燃料 7／12', 244, 5);
  text(g, 'B 離開', W - 50, 5, '#8a8270');
  // 左邊：清單
  const px = 6;
  const py = 26;
  const pw = 178;
  panel(g, px, py, pw, 214);
  const tabs = ['砲塔', '車廂', '升級', '陷阱'];
  tabs.forEach((s, i) => {
    g.fillStyle = i === 0 ? '#c8a050' : '#2a2620';
    g.fillRect(px + 4 + i * 43, py + 4, 41, 14);
    text(g, s, px + 12 + i * 43, py + 5, i === 0 ? '#16140f' : '#a89c84');
  });
  const rows = [
    ['mg', '機槍塔', '30', true],
    ['shot', '霰彈塔', '25', true],
    ['bolt', '弩砲', '20', true],
    ['flame', '火焰塔', '40', true],
    ['light', '探照燈', '15', true],
    ['hmg', '重機槍塔', '60', false],
    ['gl', '榴彈砲', '80', false],
  ];
  const ib = new Buf(12 * rows.length, 12);
  rows.forEach(([k], i) => miniTurret(ib, i * 12, 0, k));
  const [icv] = canvasOf(ib);
  rows.forEach(([k, name, cost, ok], i) => {
    const y = py + 24 + i * 17;
    if (i === 1) {
      g.fillStyle = 'rgba(200,160,80,0.25)';
      g.fillRect(px + 3, y - 2, pw - 6, 16);
      g.fillStyle = '#c8a050';
      g.fillRect(px + 3, y - 2, 2, 16);
    }
    g.globalAlpha = ok ? 1 : 0.45;
    g.drawImage(icv, i * 12, 0, 12, 12, px + 9, y, 12, 12);
    text(g, name, px + 26, y + 1, ok ? '#e8e0c8' : '#8a8270');
    text(g, ok ? `${cost} 零件` : '要藍圖', px + pw - 56, y + 1, ok ? '#c8b890' : '#8a6a5a');
    g.globalAlpha = 1;
  });
  // 選到的那一個
  const dy = py + 24 + rows.length * 17 + 4;
  g.fillStyle = '#4a4436';
  g.fillRect(px + 4, dy - 3, pw - 8, 1);
  text(g, '霰彈塔', px + 8, dy + 1, '#ffd060');
  text(g, '近距離，打一大片。', px + 8, dy + 15, '#d8d0b8');
  text(g, '爬上車的最怕這個。', px + 8, dy + 28, '#d8d0b8');
  text(g, '射程 6 格　用 12 號霰彈', px + 8, dy + 42, '#9ac0d0');
  text(g, '（和大家共用彈藥）', px + 8, dy + 55, '#8a8270');
  // 放置的提示
  g.fillStyle = 'rgba(12,12,14,0.8)';
  g.fillRect(214, CY + 40, 150, 15);
  text(g, '左鍵放下　R 轉向　右鍵取消', 218, CY + 42, '#c0ffd0');
  // 下面：整列火車
  // 下面：整列火車（和畫面上一樣：左邊是車尾、右邊是車頭；加車廂接在車尾）
  const parts = [['生活車廂', 0.74, '#7a3a2c'], ['砲塔平車', 0.88, '#5a5248'], ['煤水車', 1, '#2e4a3a'], ['車頭', 0.92, '#3a5a48']];
  g.fillStyle = 'rgba(22,20,15,0.92)';
  g.fillRect(0, H - 40, W, 40);
  g.strokeStyle = '#c8a050';
  g.setLineDash([3, 2]);
  g.strokeRect(8.5, H - 33.5, 104, 27);
  g.setLineDash([]);
  text(g, '＋ 加車廂', 16, H - 31, '#ffd060');
  text(g, '要到機廠才能加', 16, H - 18, '#8a8270');
  let x = 120;
  for (const [name, hp, c] of parts) {
    g.fillStyle = '#2a2620';
    g.fillRect(x, H - 34, 96, 28);
    g.fillStyle = c;
    g.fillRect(x + 4, H - 30, 14, 9);
    text(g, name, x + 22, H - 31, '#e8e0c8');
    g.fillStyle = '#16140f';
    g.fillRect(x + 4, H - 15, 88, 5);
    g.fillStyle = hp > 0.8 ? '#6aa84a' : '#c8a040';
    g.fillRect(x + 4, H - 15, 88 * hp, 5);
    x += 102;
  }
  text(g, '4／5 節', x + 6, H - 25, '#8a8270');
  return cv;
}
