// 火車模式的商人（0.81，第 5 批）：路線圖上的「商人」站（流動商人的火車停在旁邊）。
//   到站就可以投票（跟補給站一樣沒有屍群）；同時打開商人的畫面，用零件買東西（全隊的零件，誰買都可以）。
//   這一站有哪些東西、各有幾個：照這一站的種子擲（房主、加入的人一樣）；買掉的數量連線送（tn[13]）
//   東西：team 的是全隊的（燃料、木板、砲塔彈藥箱），其他的放進買的人的背包（放不下放腳邊）
import { TRADE, ROUTE, fuelCap, TVAL, TVAL_IDS } from '../data/train.js';
import { addMats } from './trainrun.js';
import { passHas } from './trainpass.js';
import { PASS } from '../data/trainpass.js';
import { AFF, priceOf } from '../data/trainfaction.js';
import { addAff } from './trainfaction.js';
import { Rng } from './rng.js';
import { makeItem, addItem } from './inventory.js';
import { dropToGround } from './containers.js';

// 這一站的貨（zombies.js 的 trainState）：[{ k（TRADE.goods 第幾個）, left 還有幾個 }]
// 1.44.0 shells：這一趟有榴彈塔、迫擊砲的藍圖（才賣砲彈箱；沒有的話不擲，其他的貨跟以前一樣）
export function tradeState(seed, smuggler = false, shells = false) {
  const rng = new Rng((seed + 6161) >>> 0);
  const list = [];
  TRADE.goods.forEach((g, k) => {
    if (g.shells && !shells) return;
    if (g.always || rng.float() < (g.show ?? TRADE.show)) list.push({ k, left: rng.int(g.stock[0], g.stock[1]) }); // 1.0.0 背包：照它自己的機率
  });
  // 1.38.0 走私販在車上：多一樣這一站本來沒有的貨（照種子：房主、加入的人一樣）
  if (smuggler) {
    const more = TRADE.goods.map((_, k) => k).filter((k) => !list.some((s) => s.k === k) && (shells || !TRADE.goods[k].shells));
    if (more.length) {
      const k = more[rng.int(0, more.length - 1)];
      list.push({ k, left: rng.int(TRADE.goods[k].stock[0], TRADE.goods[k].stock[1]), smug: true });
    }
  }
  return list;
}

// 買第 i 個（貨架上的順序）。不是商人站、賣完了、零件不夠、死了：不算
export function trainBuy(world, id, i) {
  const T = world.zm?.train;
  const shop = T?.shop;
  if (!shop || T.phase !== 'route' || !Number.isInteger(i) || i < 0 || i >= shop.length) return false;
  const p = world.players.find((q) => q.id === id && !q.result && !q.dead);
  if (!p) return false;
  const s = shop[i];
  const g = TRADE.goods[s.k];
  const say = (text) => world.events.push({ type: 'notice', id: p.id, text });
  if (s.left <= 0) return say('賣完了'), false;
  const price = priceOf(T.run, 'caravan', g.price); // 1.37.0 商隊的好感度
  if ((T.run.parts ?? 0) < price) return say(`要 ${price} 個零件（全隊有 ${T.run.parts ?? 0} 個）`), false;
  if (g.team === 'fuel' && T.run.fuel >= fuelCap(T.run)) return say(`煤水車滿了（燃料 ${fuelCap(T.run)}）`), false; // 0.88（1.7.0 煤水車擴充）
  T.run.parts -= price;
  addAff(world, 'caravan', AFF.buy); // 1.37.0 跟商隊做生意
  s.left--;
  if (g.team === 'fuel') T.run.fuel = Math.min(fuelCap(T.run), T.run.fuel + g.n);
  else if (g.team === 'wood') {
    T.wood += g.n;
    T.run.wood = T.wood;
  } else if (g.team === 'tammo') T.run.tammo = (T.run.tammo ?? 0) + g.n;
  else if (g.team === 'shells') T.run.shells = (T.run.shells ?? 0) + g.n; // 1.44.0 砲彈箱
  else if (g.team === 'mats') addMats(T.run, world.zm.rng, g.n); // 0.89 材料包（隨機 3 個）
  else if (g.team === 'steel') T.run.steel = (T.run.steel ?? 0) + g.n; // 1.25.0 鐵板
  else {
    const it = makeItem(world, g.item, 1);
    it.n = g.n;
    if (addItem(world, p, it) > 0) dropToGround(world, p.x, p.y, it);
  }
  world.events.push({ type: 'tbuy', id: p.id, k: s.k });
  return true;
}

// 1.25.0 賣貴重品（使用者：貴重品只拿來跟商人換東西）：背包裡同一種的全部賣掉，換全隊的零件（一個 TVAL[id][0] 個）
//   k：TVAL_IDS 的第幾種。不是商人站、身上沒有、死了：不算
export function trainSell(world, id, k) {
  const T = world.zm?.train;
  if (!T?.shop || T.phase !== 'route' || !Number.isInteger(k) || !TVAL_IDS[k]) return false;
  const p = world.players.find((q) => q.id === id && !q.result && !q.dead);
  if (!p) return false;
  const item = TVAL_IDS[k];
  const n = p.inv.filter((it) => it.id === item).reduce((s, it) => s + it.n, 0);
  if (n <= 0) return false;
  p.inv = p.inv.filter((it) => it.id !== item);
  const parts = Math.round(n * TVAL[item][0] * (passHas(world, 'accountant') ? PASS.accountant : 1)); // 1.38.0 帳房在車上：多兩成
  T.run.parts = (T.run.parts ?? 0) + parts;
  world.events.push({ type: 'tsell', id: p.id, k, n, parts });
  return true;
}
