// 1.8.0 獎勵關卡（未知 ？？ 的「稀有」，2026-11-23 使用者定的表）：沒有殭屍，生活車廂車門下面的田裡停著一節被丟下的車廂，
//   按 E 打開（全隊的，只能打開一次），只給一種：乘客、背包、子彈、藥、零件、燃料、木板、砲塔彈藥（藏著的機廠：整站就是機廠）
//   數量照第幾段（零件的倍率）。哪一種照這一站的種子（trainrun.js 的 rewardKindOf；房主、加入的人、瞭望車廂一樣）
import { REWARD_CAR, REWARD_AMMO, REWARD_STAGE_INFO, ROUTE, segOf, fuelCap } from '../data/train.js';
import { PASS, PASS_TYPES } from '../data/trainpass.js';
import { Rng } from './rng.js';
import { makeItem } from './inventory.js';
import { dropToGround } from './containers.js';
import { addFuel, giveAmmo, addStack } from './trainrun.js';
import { spawnPassenger, passList } from './trainpass.js';

// 車廂旁邊（下面）站得到的格子
function besideCar(world, k) {
  const C = REWARD_CAR;
  const spots = [];
  for (let x = C.x - 1; x <= C.x + C.w; x++) spots.push({ x: x + 0.5, y: C.y + C.h + 0.5 });
  for (let y = C.y; y < C.y + C.h; y++) spots.push({ x: C.x - 0.5, y: y + 0.5 }, { x: C.x + C.w + 0.5, y: y + 0.5 });
  const ok = spots.filter((s) => world.map.getBlock(Math.floor(s.x), Math.floor(s.y)) === 0);
  return ok[k % Math.max(1, ok.length)] ?? { x: C.x + C.w / 2, y: C.y + C.h + 0.5 };
}

// 有人按 E 打開。回傳 true：打開了（之前打開過、不是獎勵關卡：false）
export function rewardOpen(world, p) {
  const T = world.zm?.train;
  const R = T?.rwd;
  if (!R || R.open || world.zm.over || !p || p.dead || p.result) return false;
  R.open = true;
  const run = T.run;
  const mul = segOf(run).parts;
  const live = world.players.filter((q) => !q.dead && !q.result);
  const rng = new Rng(((world.seed >>> 0) + 5113) >>> 0);
  let k = R.k;
  if (k === 'camp') {
    // 兩個人在等（車上坐滿了：換成零件堆）
    const n = Math.min(2, PASS.max - passList(world).filter((r) => r.s === 'aboard' || r.s === 'follow' || r.s === 'wait').length);
    if (n <= 0) k = 'parts';
    else {
      const used = new Set(passList(world).map((r) => r.t));
      for (let i = 0; i < n; i++) {
        const free = PASS_TYPES.map((_, j) => j).filter((j) => !used.has(j));
        const t = free[rng.int(0, free.length - 1)] ?? 0;
        used.add(t);
        const dest = Math.min(run.station + (ROUTE.cols - 1 - run.col), run.station + rng.int(PASS.ride[0], PASS.ride[1]));
        if (dest <= run.station) continue;
        const s = besideCar(world, i * 3);
        spawnPassenger(world, { t, dest }, s.x, s.y, 'hide');
      }
    }
  }
  if (k === 'bag') {
    const s = besideCar(world, 0);
    dropToGround(world, s.x, s.y, makeItem(world, rng.float() < 0.1 ? 'bag_gold' : 'bag_military', 1));
  } else if (k === 'ammo') {
    for (const q of live) giveAmmo(world, q, Math.round(REWARD_AMMO * mul));
  } else if (k === 'med') {
    for (const q of live) addStack(world, q, 'med_firstaid', 1);
    addStack(world, p, 'med_military', 1);
    if (rng.float() < 0.1) addStack(world, p, 'med_surgery', 1);
  } else if (k === 'parts') {
    run.parts = (run.parts ?? 0) + Math.round(REWARD_STAGE_INFO.parts.n * mul);
  } else if (k === 'coal') {
    addFuel(run, fuelCap(run));
    for (const q of live) addStack(world, q, 'train_coal', 2);
  } else if (k === 'wood') {
    T.wood += Math.round(REWARD_STAGE_INFO.wood.n * mul);
    run.wood = T.wood;
  } else if (k === 'tammo') {
    run.tammo = (run.tammo ?? 0) + REWARD_STAGE_INFO.tammo.n;
  } else if (k === 'steel') {
    run.steel = (run.steel ?? 0) + REWARD_STAGE_INFO.steel.n; // 1.25.0 鐵板車
  }
  world.events.push({ type: 'trwd', id: p.id, k: Object.keys(REWARD_STAGE_INFO).indexOf(k) });
  return true;
}
