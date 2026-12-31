// 殭屍模式（療養院）：規則、數字、地圖都是原版的（src/sim/zombies.js、src/data/asylum.js），東西帶不進來、帶不出去，存檔不會動。
// 這裡只管第一人稱才有的：哪些已經做好了（ONLY）、室內在哪裡、殭屍爬窗的時候身體在多高、畫面上方要顯示什麼。
// 模型在 fasylum.js（地圖上的東西）、fhorde.js（跑屍、爬屍）；介面在 fzhud.js
import { AREAS, ASYLUM_BOX } from '../../src/data/asylum.js';
import { ITEMS } from '../../src/data/items.js';
import { B, boardsAt } from '../../src/sim/tiles.js';
import { DT, SHAPES, ZOMB } from './fdata.js';
import { perched } from './fhorde.js';

// 殭屍模式專用的武器還沒有第一人稱的模型，先買不到、抽不到
export const zGun = (id) => Boolean(ITEMS[id]?.zombieOnly);
const SKIP = Object.keys(ITEMS).filter(zGun);
const SOON = new Set(['zpower', 'zperk', 'zpap', 'zturret', 'ztrap']); // 還沒開放的機器
export const soon = (t) => SOON.has(t?.kind) || (t?.kind === 'zbuy' && zGun(t.weapon));
// 交給原版的（src/sim/zombies.js 看 zm.only）：只出這幾種殭屍，特殊回合只有野狗，Boss 回合當成一般的回合
export const ONLY = { types: ['zombie', 'runner', 'crawler'], specials: ['dogs'], boss: false, ot: false, skip: SKIP, off: soon };

// 室內：整棟都是，只有車庫院子（碎石地）是露天的
export function asylumRoof(map) {
  const roof = new Uint8Array(map.w * map.h);
  const { x, y, w, h } = ASYLUM_BOX;
  const yard = AREAS[2];
  for (let Y = y; Y < y + h; Y++) for (let X = x; X < x + w; X++) {
    if (X >= yard.x && Y >= yard.y && X < yard.x + yard.w && Y < yard.y + yard.h) continue;
    // 院子靠外面的牆上沒有屋頂
    const edge = (X >= yard.x && Y === y + h - 1) || (Y >= yard.y && X === x + w - 1);
    if (!edge) roof[Y * map.w + X] = 1;
  }
  return roof;
}
export const areaAt = (x, y) => AREAS.find((a) => x >= a.x - 1 && y >= a.y - 1 && x < a.x + a.w + 1 && y < a.y + a.h + 1) ?? null;

// 殭屍拆窗、爬窗的時候身體在哪裡（規則是平的，爬窗只是從外面滑到裡面）：lift 離地多高、climbK 爬到幾成（畫動作用）、
// hunch 頭在哪裡（畫的和打得到的要一樣）、down／prone 爬屍趴著
export function climbing(w, e) {
  const was = e.lift ?? 0;
  const crawler = e.type === 'crawler';
  if (e.dead) {
    // 爬到一半被打死：往比較近的那一邊掉下去，不會卡在牆裡
    if (e.climbK !== null && e.climbK !== undefined && e.deadT < 0.4) {
      const q = w.zm.windows[e.win];
      const [x, y] = e.climbK < 0.5 ? [q.ax, q.ay] : [q.ix, q.iy];
      const k = 1 - Math.exp(-9 * DT);
      e.x += (x - e.x) * k;
      e.y += (y - e.y) * k;
    }
    e.lift = was * Math.exp(-9 * DT);
    if (e.lift < 0.004 && e.lift > -0.004) e.lift = 0;
    return;
  }
  e.climbK = null;
  let to = 0;
  if (e.zstate === 'climb') {
    const k = Math.min(1, e.climbT / (ZOMB.climb[e.type] ?? ZOMB.climb.zombie));
    e.climbK = k;
    const up = Math.min(1, Math.sin(Math.PI * k) * 1.35);
    to = crawler ? 0.24 * up - ZOMB.hang * (1 - up) : ZOMB.sill * up;
    if (!crawler) {
      const low = perched(k);
      e.hunch = SHAPES[e.type].hunch[0].map((v, i) => v + (ZOMB.perch[i] - v) * low);
    }
  } else if (crawler && e.zstate === 'tear') to = -ZOMB.hang; // 爬屍用手撐在窗邊，只露出上半身
  if (crawler) e.down = e.prone = e.zstate !== 'tear' && e.zstate !== 'climb';
  e.lift = was + (to - was) * (1 - Math.exp(-(e.zstate === 'climb' ? 30 : 12) * DT));
  if (Math.abs(e.lift) < 0.004) e.lift = 0;
}

// 窗戶的木板：每一格現在幾片（畫面用）
export const boardsOf = (w, q) => Math.max(0, boardsAt(w.map.getBlock(q.x, q.y)));
export const isWindow = (b) => b >= B.BOARDS_0 && b <= B.BOARDS_6;
