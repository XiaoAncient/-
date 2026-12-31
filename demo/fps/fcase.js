// G胖的私密箱箱：哪些保險箱裡有、買鑰匙打開會拿到什麼（純計算，畫面在 fcaseui.js）
import { Rng } from '../../src/sim/rng.js';
import { makeItem } from '../../src/sim/inventory.js';
import { slotsLeft } from '../../src/sim/stash.js';
import { CASE } from './fitems.js';

// 每一局開始的時候擲：地圖上的保險箱各自有 CASE.safe 的機率多一個箱子。用自己的亂數，原本的東西不受影響
export function hideCases(w, seed) {
  const rng = new Rng((seed ^ 0x6abe) >>> 0);
  for (const c of w.containers) if (c.kind === 'safe' && c.tile !== undefined && rng.chance(CASE.safe)) c.items.push(makeItem(w, CASE.id));
}

const pick = (table, r) => {
  let k = r * Object.values(table).reduce((a, b) => a + b, 0);
  for (const [id, n] of Object.entries(table)) if ((k -= n) < 0) return id;
  return Object.keys(table).at(-1);
};
// 抽一次：先看是不是稀有刀，再看是哪一把。rnd 回傳 0～1（不含 1）
export function rollCase(rnd = Math.random) {
  const rare = rnd() < CASE.rare;
  return { rare, id: pick(rare ? CASE.rares : CASE.junk, rnd()) };
}
// 每一把實際的機率（給畫面寫的）
export const oddsOf = (id) => (id in CASE.rares ? CASE.rare * CASE.rares[id] : (1 - CASE.rare) * CASE.junk[id]) / 100;

// 身上和倉庫裡的箱子。回傳 [{ it, list }]
export const casesOf = (w) => [w.player.inv, w.stash?.items ?? []].flatMap((list) => list.filter((it) => it?.id === CASE.id).map((it) => ({ it, list })));

// 下一把鑰匙多少錢：見面禮送的那一把免費
export const keyPrice = (profile) => (profile.gift > 0 ? 0 : CASE.key);
// 現在能不能開。可以是 null，不行是為什麼
export function openNo(w, profile) {
  const [one] = casesOf(w);
  if (!w.safehouse || !w.stash) return '要在安全屋才能開';
  if (!one) return '沒有箱子。地圖上的保險箱裡偶爾會有';
  if (keyPrice(profile) > profile.money) return `錢不夠，鑰匙一把 ${CASE.key.toLocaleString()} 元`;
  // 從背包拿出來的箱子空出一格，刀就放那裡；倉庫裡的箱子不佔格，刀會佔一格
  if (one.list !== w.player.inv && slotsLeft(w.stash, 'melee_knife') <= 0) return '倉庫滿了，刀沒有地方放';
  return null;
}
// 買鑰匙、開箱：扣錢、箱子不見、刀放在箱子原來的地方。結果當場就決定好，轉盤只是演給你看
export function openCase(w, profile, rnd) {
  const no = openNo(w, profile);
  if (no) return { no };
  const [{ it, list }] = casesOf(w);
  const free = profile.gift > 0;
  profile.money -= keyPrice(profile);
  if (free) profile.gift--;
  const { id, rare } = rollCase(rnd);
  const knife = makeItem(w, id);
  list.splice(list.indexOf(it), 1, knife);
  w.stash.revealed = w.stash.items.length;
  return { id, rare, free, knife, inBag: list === w.player.inv };
}

// 轉盤上的一排：第 stop 個是真的開到的。其他是演給你看的：照真的機率排，四次會有一次整條都沒有金色問號，
// 所以爛刀中間固定插幾個，每一段 pass 裡面一個，一定看得到它跑過去。開到什麼、機率都不受影響
// 不放在停下來那一格的旁邊：不要故意演成「差一點就中」
export const REEL = { n: 46, stop: 40, time: 6.2, pass: [[6, 14], [17, 25], [28, 35]] };
export function reelOf(id, rnd = Math.random) {
  const list = Array.from({ length: REEL.n }, (_, i) => (i === REEL.stop ? id : pick(CASE.junk, rnd())));
  for (const [from, to] of REEL.pass) list[from + Math.floor(rnd() * (to - from + 1))] = pick(CASE.rares, rnd());
  return list;
}
// 轉到第幾格（可以是小數）：一開始很快，最後慢慢停。off：停在那一格的哪裡（−0.4～0.4）
export function reelAt(t, off = 0) {
  const u = Math.min(1, Math.max(0, t / REEL.time));
  return 2 + (REEL.stop + off - 2) * (1 - (1 - u) ** 4);
}
