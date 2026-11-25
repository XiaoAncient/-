// 火車模式的偵察（0.99 瞭望車廂）：路線圖上前面兩欄的站，照種子算得出來的事（跟真的到站的時候一樣）
//   pass：有人躲在那一站（車站、搜刮站；車上已經坐滿了就不會出來）　boss：精英的小 Boss、終點站的大 Boss　site：搜刮站是哪一種
//   event：下一欄的事件是哪一個（再後面的照這一趟遇過的事件算，可能會變，所以只看下一欄）
//   企劃書的「偵察（瞭望車廂、無線電看清楚未知）」：之後有了「？？」的站，瞭望車廂也看得清楚
import { Rng } from './rng.js';
import { routeMap, stationSeed, resolveNode } from './trainrun.js';
import { lootSiteOf } from './mapgen_loot.js';
import { pickEvent } from './trainevent.js';
import { PASS } from '../data/trainpass.js';
import { ELITE, WRECK_SITE } from '../data/train.js';
import { TRAIN_EVENTS } from '../data/trainevents.js';

export const SCOUT_COLS = 2; // 看得到前面幾欄

// 第 col 欄第 node 站（前面 1～SCOUT_COLS 欄）偵察到的；看不到：null
//   riders：車上（跟著人走的也算）的乘客到第幾站下車（0.99.1：到那一站還坐滿了就沒有人躲著，跟 setupPassengers 一樣）
export function scoutAt(run, col, node, riders = []) {
  const k = col - run.col;
  const n = routeMap(run.seed, run.seg).cols[col]?.[node];
  if (!n || k < 1 || k > SCOUT_COLS) return null;
  const seed = stationSeed({ seed: run.seed, station: run.station + k, col, node });
  const out = { pass: false, boss: null, site: null, event: null, reveal: null, reward: null };
  // 1.5.0 未知 ？？：瞭望車廂看得清楚是什麼（企劃書）；霧區是車站；1.8.0 獎勵關卡是哪一種
  const { type, reward } = resolveNode(n.type, seed);
  if (n.type === 'mystery') {
    out.reveal = type;
    out.reward = reward;
  }
  const full = riders.filter((d) => d > run.station + k).length >= PASS.max; // 到了那一站還坐滿了
  if ((type === 'fight' || type === 'loot') && !full) out.pass = new Rng((seed + 9241) >>> 0).float() < PASS.chance; // 跟 trainpass.js 的 setupPassengers 一樣
  if (type === 'elite') out.boss = ELITE.types[new Rng((seed + 913) >>> 0).int(0, ELITE.types.length - 1)]; // 跟 zombies.js 的 trainState 一樣
  if (type === 'end') out.boss = ELITE.endTypes[new Rng((seed + 917) >>> 0).int(0, ELITE.endTypes.length - 1)];
  if (type === 'loot') out.site = n.type === 'wreck' ? WRECK_SITE.name : lootSiteOf(seed, run.seg ?? 1).name; // 1.29.0 殘骸；1.30.0 每一段自己的
  if (type === 'event' && k === 1) out.event = TRAIN_EVENTS[pickEvent(seed, { ...run, col, node, station: run.station + k, path: [...run.path, node], pass: riders.filter((d) => d > run.station + k).map((d) => ({ t: 0, dest: d })) })]?.title ?? null; // 1.22.0 照那一站算（晚上才有的事件）
  return out;
}
