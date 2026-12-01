// 火車模式（1.37.0）：陣營的好感度（數字、等級在 data/trainfaction.js）。只在房主那邊算；加入的人照 tn[32]
import { AFF, FAC_IDS, cleanAff, tierFor } from '../data/trainfaction.js';
import { TOP } from '../data/train.js';
import { Rng } from './rng.js';
import { makeItem } from './inventory.js';
import { dropToGround } from './containers.js';
import { stationSeed, addFuel, giveAmmo } from './trainrun.js';

// f 陣營的好感度加 n（負的是扣）；拉攏教團：其他四個各降一點。world.events：taff（f 第幾個、n 實際加了多少、v 現在、s 其他陣營降了多少）
export function addAff(world, f, n) {
  const run = world.zm?.train?.run;
  const i = FAC_IDS.indexOf(f);
  if (!run || i < 0 || !Number.isFinite(n) || n === 0) return 0;
  const aff = cleanAff(run.aff);
  const was = aff[i];
  aff[i] = Math.max(AFF.min, Math.min(AFF.max, Math.round(was + n)));
  const got = aff[i] - was;
  let spill = 0;
  if (f === 'cult' && got > 0) {
    spill = Math.round(got * AFF.cultSpill);
    for (let j = 0; j < aff.length; j++) if (j !== i) aff[j] = Math.max(AFF.min, aff[j] - spill);
  }
  run.aff = aff;
  if (got || spill) world.events.push({ type: 'taff', f: i, n: got, v: aff[i], s: spill });
  return got;
}

// 每到一站（trainpass.js 的 passArrive，開車途中不算）：盟友有機會送東西（照這一站的種子：房主、加入的人一樣）
export function factionGifts(world) {
  const T = world.zm.train;
  const run = T.run;
  const rng = new Rng((stationSeed(run) + 9311) >>> 0);
  let k = 0;
  for (const [i, f] of FAC_IDS.entries()) {
    const roll = rng.float();
    if (tierFor(run, f) !== 'ally' || roll >= AFF.gift) continue;
    const g = AFF.gifts[f];
    if (g.parts) run.parts = (run.parts ?? 0) + g.parts;
    if (g.fuel) addFuel(run, g.fuel);
    if (g.tammo) run.tammo = (run.tammo ?? 0) + g.tammo;
    if (g.ammo) for (const p of world.players) if (!p.dead && !p.result) giveAmmo(world, p, g.ammo);
    if (g.bless) run.bless = true;
    for (const [id, n] of g.items ?? []) {
      for (let j = 0; j < n; j++) {
        dropToGround(world, 19.5 + (k % 3) * 0.5, TOP + 3.3, makeItem(world, id, 1)); // 跟乘客下車給的放在同一個地方（生活車廂門邊的地上）
        k++;
      }
    }
    world.events.push({ type: 'tgift', f: i });
  }
}
