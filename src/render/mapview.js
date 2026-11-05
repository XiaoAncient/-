import { ENEMIES } from '../data/enemies.js';
import { TILE, PLAYER } from '../config.js';
import { B, CONTAINER_KIND } from '../sim/tiles.js';
import { raidTime, extractDefs } from '../sim/raid.js';
import { makeCanvas } from './sprites.js';
import { outsidePos } from '../sim/zones.js';

// 地圖總覽圖（企劃用）：整張地圖縮小畫出來，標上建築、容器、敵人、出生點、撤離點。
// 網址 ?autotest&mapview=1 會產生這張圖。

// 各種敵人的顏色（拾荒者紅色、哨兵橘色）
const ENEMY_COLOR = { merc: '#b060e0', boss: '#ff3050', foreman: '#ff3050', sniper: '#e0d040', sniperboss: '#ff3050', sewerhunter: '#a8b8a0', sewerpouncer: '#c0a880', sewerlurker: '#80a098', sewerboss: '#ff3050', dog: '#c08040', zombie: '#70c060', mistman: '#d0e8f0', bear: '#ff9050' };

const PAD = 28;
const LEGEND_W = 330;
const FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif';

const BUILDING_NAMES = {
  house: '民宅',
  cabin: '小屋',
  hunter: '獵人小屋',
  shed: '工具間',
  warehouse: '倉庫',
  ruin: '廢墟',
  visitor: '遊客中心',
  busstop: '公車亭',
  station: '林場車站',
  freightcar: '貨車車廂',
  sawmill: '製材所',
  school: '廢棄分校',
  shrine: '霧神祠',
  sanatorium: '療養院',
  radar: '氣象雷達站',
  cablecar: '流籠站',
  checkpoint: '檢查哨',
  marshhut: '沼澤破屋',
  marshruin: '觀測站廢墟',
  camp: '露營地',
  quarry: '採石場',
  lumbercamp: '伐木營地',
  tower: '通訊塔',
  mine: '廢棄礦坑',
  bunker: '炸藥庫',
  graveyard: '墓園',
  roadblock: '路障',
  lookout: '瞭望台',
  loggerhut: '伐木工寮',
};
const CONTAINER_COLOR = { crate: '#b07a3a', cabinet: '#d8b878', medbox: '#f0f0f0', gunbox: '#6aa84a', safe: '#f0c830', stash: '#c0d890' };
const CONTAINER_NAME = { crate: '木箱', cabinet: '櫃子', medbox: '醫療櫃', gunbox: '武器箱', safe: '保險箱', stash: '藏匿點（每局隨機）' };
const EXTRACT_TYPE = { always: '常駐', random: '隨機開放', generator: '要啟動發電機', timed: '最後 5 分鐘', train: '火車進站時', key: '要帶鑰匙' };
const extractType = (e) => e.typeText ?? EXTRACT_TYPE[e.type];

// 長句子切成好幾行
function wrap(text, n) {
  const out = [];
  for (let i = 0; i < text.length; i += n) out.push(text.slice(i, i + n));
  return out;
}

function label(g, text, x, y, color = '#f0ead8', size = 13, align = 'center') {
  g.font = `bold ${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}

// 找最近一格可以站的位置（地圖上的點可能剛好落在樹上）
function snap(map, x, y) {
  for (let r = 0; r < 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = Math.floor(x) + dx;
        const ty = Math.floor(y) + dy;
        if (!map.isSolid(tx, ty)) return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
  }
  return { x, y };
}

// opts.player：給玩家看的版本（安全屋的地圖桌）：不畫一般敵人、容器、出生點，Boss 只標名字
export function renderOverview(renderer, world, opts = {}) {
  const P = opts.player === true;
  const map = world.map;
  const MW = Math.min(map.w, world.mapDef?.w ?? map.w); // 主地圖的寬（市區東邊那一塊是大樓的室內，不畫）
  const S = MW > 160 ? 5 : 8; // 每格幾像素
  const W = MW * S;
  const H = map.h * S;
  const c = makeCanvas(W + PAD * 2 + (P ? 0 : LEGEND_W), H + PAD * 2 + 30); // 玩家版沒有右邊的圖例（撤離點寫在圖下面）
  const g = c.getContext('2d');
  g.fillStyle = '#101211';
  g.fillRect(0, 0, c.width, c.height);
  const ox = PAD;
  const oy = PAD + 30;
  label(g, P ? world.mapDef.name : `${world.mapDef.name}（${MW} × ${map.h} 格，1 格 = 1 公尺）`, ox, 20, '#e8dcb4', 16, 'left');

  // 地面與牆：直接用遊戲畫面的區塊縮小
  g.imageSmoothingEnabled = true;
  const chunkPx = 32 * TILE;
  g.save();
  g.beginPath();
  g.rect(ox, oy, W, H);
  g.clip();
  for (let cy = 0; cy * 32 < map.h; cy++) {
    for (let cx = 0; cx * 32 < MW; cx++) {
      g.drawImage(renderer.getChunk(cx, cy), ox + cx * 32 * S, oy + cy * 32 * S, (chunkPx * S) / TILE, (chunkPx * S) / TILE);
    }
  }
  // 樹、灌木（遊戲裡是每幀另外畫的）
  g.restore();
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < MW; x++) {
      const b = map.getBlock(x, y);
      if (b !== B.TREE && b !== B.BUSH) continue;
      g.fillStyle = b === B.TREE ? '#16221a' : '#3d4a28';
      g.beginPath();
      g.arc(ox + (x + 0.5) * S, oy + (y + 0.5) * S, b === B.TREE ? S * 0.62 : S * 0.45, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 可以搜刮的容器
  for (let y = 0; y < map.h && !P; y++) {
    for (let x = 0; x < MW; x++) {
      const kind = CONTAINER_KIND[map.getBlock(x, y)];
      if (!kind) continue;
      g.fillStyle = CONTAINER_COLOR[kind];
      g.strokeStyle = '#000';
      g.lineWidth = 1;
      g.fillRect(ox + x * S + 1.5, oy + y * S + 1.5, S - 3, S - 3);
      g.strokeRect(ox + x * S + 1.5, oy + y * S + 1.5, S - 3, S - 3);
    }
  }

  // 敵人的初始位置：拾荒者紅色（哨兵橘色），其他敵人依種類上色，Boss 畫大一點
  for (const e of world.entities) {
    if (e.kind !== 'npc' || e.x >= MW) continue; // 大樓裡的敵人不畫（室內不在大地圖上）
    if (P) {
      // 玩家版：只標 Boss（名字寫在旁邊）
      if (!ENEMIES[e.type]?.boss) continue;
      g.fillStyle = '#e04a3a';
      g.strokeStyle = '#000';
      g.fillRect(ox + e.x * S - 5, oy + e.y * S - 5, 10, 10);
      g.strokeRect(ox + e.x * S - 5, oy + e.y * S - 5, 10, 10);
      label(g, `Boss：${ENEMIES[e.type].name}`, ox + e.x * S, oy + e.y * S - 12, '#ff8a7a', 12);
      continue;
    }
    g.fillStyle = ENEMY_COLOR[e.type] ?? (e.guard ? '#f0903a' : '#e04a3a');
    if (e.boss) {
      g.strokeStyle = '#000';
      g.fillRect(ox + e.x * S - 6, oy + e.y * S - 6, 12, 12);
      g.strokeRect(ox + e.x * S - 6, oy + e.y * S - 6, 12, 12);
      continue;
    }
    g.strokeStyle = '#000';
    g.beginPath();
    g.arc(ox + e.x * S, oy + e.y * S, S > 6 ? 4 : 3, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  // 建築名稱（同名的只標一次，例如兩節貨車車廂）
  const named = new Set();
  for (const b of world.buildings) {
    if (b.inside) continue; // 大樓的室內
    const name = b.label ?? BUILDING_NAMES[b.name] ?? b.name;
    if (named.has(name) && b.w * b.h < 80) continue;
    named.add(name);
    label(g, name, ox + (b.x + b.w / 2) * S, oy + (b.y + b.h / 2) * S);
  }
  // 地標（溪流、橋、池塘…）
  for (const m of world.landmarks.filter((l) => l.x < MW)) label(g, m.name, ox + m.x * S, oy + m.y * S, '#a8c8d8', 12);

  // 比例尺
  const sx = ox + 8;
  const sy = oy + map.h * S - 12;
  g.fillStyle = '#f0ead8';
  g.fillRect(sx, sy, 50 * S, 3);
  g.fillRect(sx, sy - 4, 2, 10);
  g.fillRect(sx + 50 * S - 2, sy - 4, 2, 10);
  label(g, '50 公尺', sx + 25 * S, sy - 10, '#f0ead8', 12);

  // 撤離點
  for (const d of extractDefs(world)) {
    const e = { ...d, ...outsidePos(world, d.x, d.y) }; // 屋頂的撤離點：畫在大樓的大門
    const x = ox + e.x * S;
    const y = oy + e.y * S;
    g.fillStyle = 'rgba(90,220,120,0.25)';
    g.strokeStyle = '#5adc78';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, e.radius * S, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // 名字寫在圈圈下面（太靠近下緣才寫上面），不跟建築名稱疊在一起
    const ly = e.y > map.h - 12 ? y - e.radius * S - 12 : y + e.radius * S + 12;
    const align = e.x < 20 ? 'left' : e.x > MW - 20 ? 'right' : 'center';
    label(g, `${e.id} ${e.name}`, align === 'left' ? x - 6 : align === 'right' ? x + 6 : x, ly, '#7af098', 13, align);
    if (e.generator) {
      const gx = ox + e.generator.x * S;
      const gy = oy + e.generator.y * S;
      g.fillStyle = '#f0c830';
      g.fillRect(gx - 5, gy - 5, 10, 10);
      g.strokeStyle = '#000';
      g.strokeRect(gx - 5, gy - 5, 10, 10);
      g.setLineDash([4, 4]);
      g.strokeStyle = '#f0c830';
      g.beginPath();
      g.moveTo(gx, gy);
      g.lineTo(x, y);
      g.stroke();
      g.setLineDash([]);
    }
  }

  // 出生點
  for (const s of P ? [] : world.mapDef.spawns) {
    const p = snap(map, s.x, s.y);
    const x = ox + p.x * S;
    const y = oy + p.y * S;
    g.fillStyle = '#4ab8f0';
    g.strokeStyle = '#000';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y - 8);
    g.lineTo(x + 7, y + 6);
    g.lineTo(x - 7, y + 6);
    g.closePath();
    g.fill();
    g.stroke();
    const align = s.x < 20 ? 'left' : s.x > MW - 20 ? 'right' : 'center';
    label(g, `${s.id} ${s.name}`, align === 'left' ? x - 8 : align === 'right' ? x + 8 : x, s.y > map.h - 12 ? y - 16 : y + 18, '#8ad4f8', 12, align);
  }

  // 這個種子單人遊戲時的出生點（連線時每個人分到離其他人最遠的出生點）
  const cur = world.spawn;
  g.strokeStyle = P ? 'rgba(0,0,0,0)' : '#ffffff';
  g.setLineDash([3, 3]);
  g.beginPath();
  g.arc(ox + cur.x * S, oy + cur.y * S, 7, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  if (P) return c;
  // 圖例
  let lx = ox + W + 24;
  let ly = oy + 6;
  if (!P) {
  label(g, '圖例', lx, ly, '#e8dcb4', 15, 'left');
  ly += 26;
  const row = (draw, text) => {
    draw(lx + 8, ly);
    label(g, text, lx + 24, ly, '#e0dccc', 12, 'left');
    ly += 22;
  };
  row((x, y) => {
    g.fillStyle = '#4ab8f0';
    g.beginPath();
    g.moveTo(x, y - 7);
    g.lineTo(x + 6, y + 5);
    g.lineTo(x - 6, y + 5);
    g.closePath();
    g.fill();
  }, '出生點（規劃）');
  row((x, y) => {
    g.strokeStyle = '#5adc78';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.stroke();
  }, '撤離點（規劃）');
  row((x, y) => {
    g.strokeStyle = '#fff';
    g.setLineDash([3, 3]);
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }, '單人遊戲的出生點（這個種子）');
  row((x, y) => {
    g.fillStyle = '#e04a3a';
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.fill();
  }, '拾荒者初始位置');
  row((x, y) => {
    g.fillStyle = '#f0903a';
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.fill();
  }, '哨兵（固守，不巡邏）');
  for (const [type, label] of [['merc', '傭兵'], ['dog', '野狗'], ['zombie', '霧屍'], ['boss', 'Boss']]) {
    row((x, y) => {
      g.fillStyle = ENEMY_COLOR[type];
      g.beginPath();
      g.arc(x, y, 4, 0, Math.PI * 2);
      g.fill();
    }, label);
  }
  // 有發電機的地圖才畫圖例
  if (extractDefs(world).some((e) => e.generator)) {
    row((x, y) => {
      g.fillStyle = '#f0c830';
      g.fillRect(x - 5, y - 5, 10, 10);
      g.strokeStyle = '#000';
      g.strokeRect(x - 5, y - 5, 10, 10);
    }, '發電機（流籠撤離要先啟動）');
  }
  for (const [kind, color] of Object.entries(CONTAINER_COLOR)) {
    const n = world.containers.filter((k) => k.kind === kind).length;
    row((x, y) => {
      g.fillStyle = color;
      g.fillRect(x - 4, y - 4, 8, 8);
    }, `${CONTAINER_NAME[kind]} ×${n}`);
  }
  }
  ly += 10;
  label(g, '撤離點', lx, ly, '#e8dcb4', 15, 'left');
  ly += 24;
  for (const e of extractDefs(world)) {
    label(g, `${e.id} ${e.name}：${extractType(e)}`, lx, ly, '#7af098', 12, 'left');
    ly += 18;
    for (const line of wrap(e.desc ?? '', 22)) {
      label(g, line, lx + 12, ly, '#b8c8b8', 11, 'left');
      ly += 16;
    }
    ly += 4;
  }
  if (P) {
    label(g, `一局 ${raidTime(world) / 60} 分鐘，時間到還沒撤離算失蹤`, lx, ly + 10, '#e0dccc', 12, 'left');
    for (const [i, line] of (world.mapDef.notes ?? []).entries()) label(g, `・${line}`, lx, ly + 32 + i * 20, '#e0dccc', 12, 'left');
    return c;
  }
  ly += 10;
  label(g, '出生規則', lx, ly, '#e8dcb4', 15, 'left');
  ly += 24;
  const cross = (MW / PLAYER.speedWalk).toFixed(0);
  for (const line of ['每位玩家分到不同的出生點', '出生點彼此至少 30 格', '離撤離點至少 35 格', '開局時彼此看不到', `一局 ${raidTime(world) / 60} 分鐘`, `直線走過整張圖約 ${cross} 秒`, ...(world.mapDef.notes ?? [])]) {
    label(g, `・${line}`, lx, ly, '#e0dccc', 12, 'left');
    ly += 20;
  }
  return c;
}
