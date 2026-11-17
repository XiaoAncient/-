// 機務段（美術實驗）：全滅或通關之後回到這裡，用「里程」買永久升級。
// 背景：轉車台上的車頭，四周的扇形車庫；左邊是分類，右邊是這一類的升級（這張是「車頭」）。
import { hash2 } from '/src/sim/rng.js';
import { W, H, CY, OUT, Buf, ramp, fbm, bayer, clamp, locomotive, composite, canvasOf, panel, text, CONC, STEEL, WOOD } from './art.js';

const CX = 236;
const CYY = 206;
const PIT = 96;

function floor(b) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let k = 2.4 + (fbm(x / 16, y / 16, 701) - 0.5) * 2 + (hash2(x, y, 703) - 0.5) * 0.8;
      if (fbm(x / 20, y / 20, 705) > 0.68) k -= 1.4; // 油漬
      if (x % 48 === 0 || y % 48 === 0) k -= 0.8;
      b.set(x, y, CONC[clamp(Math.round(k), 0, 6)]);
    }
  }
}

// 從轉車台往外放射的鐵軌
function radialTrack(b, ang, r0, r1) {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  for (let r = r0; r < r1; r += 9) {
    const x = CX + ca * r;
    const y = CYY + sa * r;
    b.bar(x - sa * 14, y + ca * 14, x + sa * 14, y - ca * 14, 3, WOOD);
  }
  for (const off of [-9, 9]) b.bar(CX + ca * r0 - sa * off, CYY + sa * r0 + ca * off, CX + ca * r1 - sa * off, CYY + sa * r1 + ca * off, 1.6, ['#33373c', '#626870', '#a3aab2']);
}

function turntable(b) {
  for (let y = CYY - PIT - 6; y <= CYY + PIT + 6; y++) {
    for (let x = CX - PIT - 6; x <= CX + PIT + 6; x++) {
      const d = Math.hypot(x + 0.5 - CX, y + 0.5 - CYY);
      if (d > PIT + 5) continue;
      if (d > PIT) {
        b.set(x, y, d > PIT + 4 ? '#0c0c0e' : ramp('#5a5a56', 5)[clamp(Math.round(2 + ((CYY - y) / PIT) * 1.5), 0, 4)]);
        continue;
      }
      let k = 1 + (fbm(x / 10, y / 10, 707) - 0.5) * 1.4 + (bayer(x, y) - 0.5) * 0.4;
      if (d > PIT - 6) k -= 1; // 坑邊的陰影
      b.set(x, y, ramp('#2a2a28', 5)[clamp(Math.round(k), 0, 4)]);
      if (Math.abs(d - (PIT - 10)) < 0.7) b.set(x, y, '#7a8088'); // 環形的軌道
    }
  }
  // 轉台的橋（橫跨直徑）
  b.rect(CX - PIT - 1, CYY - 30, PIT * 2 + 2, 60, OUT);
  for (let y = CYY - 29; y < CYY + 29; y++) {
    for (let x = CX - PIT; x < CX + PIT; x++) {
      let k = y < CYY - 24 || y > CYY + 23 ? (y < CYY ? 4 : 1) : 2;
      if ((x - CX) % 12 === 0 && Math.abs(y - CYY) < 24) k = 1;
      b.set(x, y, STEEL[k]);
    }
  }
  for (let x = CX - PIT + 2; x < CX + PIT - 2; x += 9) b.bevel(x, CYY - 22, 4, 44, WOOD, 2);
  for (const ry of [CYY - 14, CYY + 12]) for (let x = CX - PIT; x < CX + PIT; x++) {
    b.set(x, ry, '#a3aab2');
    b.set(x, ry + 1, '#626870');
  }
  // 控制室（橋的一頭）
  b.rect(CX + PIT - 14, CYY - 46, 18, 16, OUT);
  b.bevel(CX + PIT - 13, CYY - 45, 16, 14, ramp('#7a3a2c', 5), 2);
}

function roundhouse(b) {
  for (let y = 0; y < 34; y++) {
    for (let x = 0; x < W; x++) {
      const r = Math.floor(y / 5);
      let k = 2.6 + (hash2(Math.floor((x + (r & 1) * 6) / 12), r, 709) - 0.5) * 1.2;
      if (y % 5 === 4 || (x + (r & 1) * 6) % 12 === 0) k = 0.8;
      if (y > 30) k = 0;
      b.set(x, y, ramp('#6a3a2c', 5)[clamp(Math.round(k), 0, 4)]);
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = 20 + i * 88;
    b.rect(x, 10, 50, 26, '#0c0a08');
    for (let j = 0; j < 50; j += 6) b.rect(x + j, 10, 1, 3, '#2a1e16');
  }
  for (let i = 0; i < 10; i++) for (let x = 0; x < W; x++) b.blend(x, 34 + i, '#000000', 0.45 * (1 - i / 10));
}

function locoIcon(b, x, y, body, front) {
  b.rect(x, y + 2, 26, 10, OUT);
  b.rect(x + 1, y + 3, 8, 8, body);
  b.rect(x + 9, y + 4, 14, 6, body);
  b.rect(x + 23, y + 3, 2, 8, front);
  b.shade(x + 16, y + 7, 2, 2, ['#0c0c0e']);
  b.set(x + 11, y + 5, '#ffffff');
}

export function render() {
  const b = new Buf(W, H);
  floor(b);
  for (const a of [-2.6, -2.15, -1.7, -1.25, -0.8]) radialTrack(b, a, PIT + 6, 260);
  radialTrack(b, Math.PI, PIT + 6, 260);
  radialTrack(b, 0, PIT + 6, 200);
  roundhouse(b);
  turntable(b);
  // 車頭停在轉台上
  const t = new Buf(W, H);
  locomotive(t);
  composite(b, t, CX - 564, CYY - CY);
  // 卡片的小圖示
  const cards = [
    ['舊蒸汽車頭', '已經有了', '什麼都普通。最多 5 節。', '#2e4a3a', '#8a2a22', 'own'],
    ['輕便車頭', '60', '快、省燃料，只能掛 3 節。', '#5a6a3a', '#c8a040', 'buy'],
    ['裝甲車頭', '100', '耐久 1.5 倍、有鐵門；慢。', '#3a3e44', '#5a5e64', 'sel'],
    ['柴油車頭', '100', '燒柴油不冒煙；很吵招屍。', '#6a5a2a', '#c8a040', 'buy'],
    ['工程車頭', '80', '開車時慢慢修車廂。', '#a87a28', '#3a3a3a', 'buy'],
    ['破障車頭', '120', '大犁：撞屍撞樹不傷車。', '#4a2a2a', '#b8b8b0', 'lock'],
  ];
  const ib = new Buf(28, 42 * cards.length);
  cards.forEach(([, , , body, front], i) => locoIcon(ib, 1, 6 + i * 42, body, front));
  const [icv] = canvasOf(ib);
  const [cv, g] = canvasOf(b);
  g.font = '11px Cubic';
  g.textBaseline = 'top';
  // 上面
  g.fillStyle = 'rgba(16,14,11,0.92)';
  g.fillRect(0, 0, W, 22);
  text(g, '機務段', 8, 5, '#ffd060');
  text(g, '里程', 70, 5, '#a89c84');
  text(g, '128', 96, 5, '#ffe9a0');
  text(g, '最遠：第二段 第 6 站', 140, 5, '#a89c84');
  text(g, '通關 0 次', 270, 5, '#a89c84');
  text(g, 'ESC 回到選擇模式', W - 104, 5, '#8a8270');
  // 左邊：分類
  const cats = ['出發', '車頭', '車廂藍圖', '乘客', '天賦', '情報', '霧濃度（鎖）'];
  panel(g, 6, 28, 96, 8 + cats.length * 18);
  cats.forEach((c, i) => {
    const y = 32 + i * 18;
    if (i === 1) {
      g.fillStyle = 'rgba(200,160,80,0.28)';
      g.fillRect(8, y, 92, 16);
      g.fillStyle = '#c8a050';
      g.fillRect(8, y, 2, 16);
    }
    text(g, c, 16, y + 3, i === 1 ? '#ffd060' : i === 6 ? '#6a6458' : '#d8d0b8');
  });
  // 右邊：卡片
  cards.forEach(([name, price, desc, , , st], i) => {
    const x = 432;
    const y = 40 + i * 42;
    g.fillStyle = st === 'sel' ? 'rgba(52,44,28,0.95)' : 'rgba(20,18,14,0.9)';
    g.fillRect(x, y, 202, 38);
    g.fillStyle = st === 'sel' ? '#ffd060' : st === 'own' ? '#6aa84a' : '#4a4436';
    g.fillRect(x, y, 202, 1);
    g.fillRect(x, y + 37, 202, 1);
    g.fillRect(x, y, 1, 38);
    g.fillRect(x + 201, y, 1, 38);
    g.globalAlpha = st === 'lock' ? 0.5 : 1;
    text(g, name, x + 36, y + 5, '#e8e0c8');
    text(g, st === 'own' ? price : st === 'lock' ? '先通關第二段' : `${price} 里程`, x + 200 - 4 - g.measureText(st === 'own' ? price : st === 'lock' ? '先通關第二段' : `${price} 里程`).width, y + 5, st === 'own' ? '#6aa84a' : st === 'lock' ? '#8a6a5a' : '#ffe9a0');
    text(g, desc, x + 36, y + 21, '#a89c84');
    g.drawImage(icv, 0, i * 42, 28, 42, x + 4, y - 2, 28, 42);
    g.globalAlpha = 1;
  });
  // 選到的：數值
  panel(g, 6, 186, 150, 104);
  text(g, '裝甲車頭', 12, 190, '#ffd060');
  const stats = [['速度', 0.45, 0.6], ['耐久', 0.9, 0.6], ['省燃料', 0.35, 0.6], ['車廂', 0.8, 1]];
  stats.forEach(([s, v, base], i) => {
    const y = 208 + i * 14;
    text(g, s, 12, y, '#c8c0a8');
    g.fillStyle = '#2a2620';
    g.fillRect(56, y + 3, 92, 6);
    g.fillStyle = v >= base ? '#6aa84a' : '#c86a4a';
    g.fillRect(56, y + 3, 92 * v, 6);
    g.fillStyle = '#e8e0c8';
    g.fillRect(56 + 92 * base, y + 1, 1, 10);
  });
  text(g, '白線：舊蒸汽車頭', 12, 266, '#6a6458');
  // 出發
  g.fillStyle = '#c8a050';
  g.fillRect(470, 310, 164, 40);
  g.fillStyle = '#ffd060';
  g.fillRect(470, 310, 164, 2);
  g.font = '22px Cubic';
  text(g, '出發', 530, 318, '#16140f');
  g.font = '11px Cubic';
  text(g, '帶：舊蒸汽車頭', 300, 314, '#c8c0a8');
  text(g, '出發獎勵：三選一', 300, 330, '#c8c0a8');
  return cv;
}
