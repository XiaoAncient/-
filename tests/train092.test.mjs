import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TOP, LOOT_DOOR, STATION_SITES, TM } from '../src/data/train.js';
import { ITEMS } from '../src/data/items.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { generateStationMap, stationSiteOf } from '../src/sim/mapgen_stations.js';
import { B } from '../src/sim/tiles.js';
import { dealDamage } from '../src/sim/combat.js';
import { SIM_HZ } from '../src/config.js';

// 0.92 火車模式的車站（C 批）：戰鬥站進站守一波 → 車門打開 → 下車偷偷搜（看不到、聽聲音的殭屍）→ 時間到屍潮

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
// 第 1 欄的一個戰鬥站（site：要哪一種車站）
function fightRun(site = null) {
  for (let seed = 1; seed < 4000; seed++) {
    const m = routeMap(seed);
    const i = m.cols[1].findIndex((n) => n.type === 'fight');
    if (i < 0) continue;
    const run = { ...newRun(seed), col: 1, node: i, path: [0, i], station: 1, mist: -2 };
    if (!site || stationSiteOf(stationSeed(run)).id === site) return run;
  }
  return null;
}
const station = (site, players = 2) => {
  const run = fightRun(site);
  return createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
};

test('六種車站：小站 84 × 60、大站 120 × 90；大站大約兩成五；每一種都有房子、箱子，車門一開始是關的（牆）', () => {
  const n = {};
  for (let s = 1; s <= 800; s++) n[stationSiteOf(s).id] = (n[stationSiteOf(s).id] ?? 0) + 1;
  const SEG1 = STATION_SITES.filter((s) => (s.seg ?? [1, 2, 3]).includes(1)); // 1.30.0 第一段的（市區線的在第二段）
  for (const site of SEG1) assert.ok(n[site.id] > 40, `${site.name} ${n[site.id]}`);
  const big = SEG1.filter((s) => s.big).reduce((a, s) => a + n[s.id], 0) / 800;
  assert.ok(big > 0.18 && big < 0.32, `大站 ${big}`);
  for (const site of STATION_SITES) {
    const seg = (site.seg ?? [1])[0];
    let seed = 1;
    while (stationSiteOf(seed, seg).id !== site.id) seed++;
    const g = generateStationMap(seed, undefined, seg);
    assert.equal(g.map.w, site.w);
    assert.equal(g.map.h, site.h);
    assert.ok(g.loot.station && g.loot.buildings.length >= 2 && g.loot.boxes.length >= 8, site.id);
    assert.equal(g.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.WALL);
  }
});

test('戰鬥站：進站一波（1.12.0 第一站「起點」也是一波）；守住了：全隊的獎勵（不選卡）、車門打開、開始下車搜（小站 120 秒、下車才倒數）', () => {
  const w = station('halt');
  const T = w.zm.train;
  assert.equal(T.phase, 'fight');
  assert.equal(T.waves, 1);
  assert.equal(T.fight.count[0], TM.arrive);
  assert.equal(T.loot, undefined);
  assert.ok(w.containers.length > 0, '箱子一開始就放好了');
  const first = createWorld(7, null, { map: TRAIN_MAP, players: 2 });
  assert.equal(first.zm.train.waves, 1, '1.12.0 第一站一波');
  // 打完這一波
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  for (let i = 0; i < SIM_HZ * 600 && T.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const e of w.entities) if (e.horde && !e.dead && (e.zstate === 'tear' || e.zstate === 'climb' || e.zstate === 'in')) dealDamage(w, e, 1e9, w.players[0], { name: 't', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(T.phase, 'route');
  assert.equal(Object.keys(T.rewards ?? {}).length, 0, '1.12.0 戰鬥站守住了不選卡（選卡在到站的時候）');
  assert.ok(w.events.some((e) => e.type === 'treward' && e.noCard && e.parts > 0), '全隊的照拿');
  assert.ok(T.loot, '開始下車搜');
  assert.equal(T.loot.left, 120);
  assert.equal(T.loot.started, false);
  assert.equal(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR, '車門打開了');
  assert.ok(w.events.some((e) => e.type === 'tscavenge' && !e.big && e.left === 120));
  assert.ok(w.events.findIndex((e) => e.type === 'zroundEnd' && e.last) < w.events.findIndex((e) => e.type === 'tscavenge'), '審查：車門打開的提示在「守住了」後面（不然被蓋掉）');
  stepWorldMulti(w, idle(w));
  assert.ok(w.entities.filter((e) => e.horde && !e.dead && e.blind).length >= 8, '外面有看不到的殭屍在晃');
  assert.equal(w.entities.filter((e) => e.type === 'zalarm').length, 1, '小站一隻警報屍');
});

test('車站的箱子：材料多、一點零件、很少子彈；武器櫃有時候有近戰武器，沒有就是材料；沒有藥、沒有煤袋；材料照車站的種類', () => {
  const count = (site) => {
    const got = {};
    for (let k = 0; k < 12; k++) {
      const run = fightRun(site);
      let seed = stationSeed(run) + k * 7;
      while (stationSiteOf(seed).id !== site) seed++;
      const w = createWorld(seed, null, { map: TRAIN_MAP, players: 2, run });
      for (const c of w.containers) for (const it of c.items) got[it.id] = (got[it.id] ?? 0) + it.n;
    }
    return got;
  };
  const sig = count('signal');
  const min = count('mining');
  const ids = Object.keys({ ...sig, ...min });
  assert.ok(!ids.some((id) => ITEMS[id].cat === 'med' || id === 'train_coal'), ids.join());
  assert.ok(ids.some((id) => ITEMS[id].cat === 'melee'), '武器櫃有近戰武器');
  const mats = (g) => Object.entries(g).filter(([id]) => id.startsWith('train_') && !['train_parts', 'train_planks', 'train_tammo'].includes(id)).reduce((s, [, n]) => s + n, 0);
  const ammo = (g) => Object.entries(g).filter(([id]) => ITEMS[id].cat === 'ammo').length;
  assert.ok(mats(sig) > ammo(sig) * 3, '材料比子彈多很多');
  assert.ok((sig.train_spike ?? 0) > (min.train_spike ?? 0), '號誌站道釘多');
  assert.ok((min.train_battery ?? 0) > (sig.train_battery ?? 0), '礦工村站電池多');
});

test('大站：180 秒、兩隻警報屍、外面比較多', () => {
  const w = station('yard');
  const T = w.zm.train;
  assert.equal(w.map.w, 120);
  for (const p of w.players) p.hp = p.maxHp = 1e9;
  for (let i = 0; i < SIM_HZ * 600 && T.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const e of w.entities) if (e.horde && !e.dead && (e.zstate === 'tear' || e.zstate === 'climb' || e.zstate === 'in')) dealDamage(w, e, 1e9, w.players[0], { name: 't', rarity: 'common' }, { bleed: 0 });
  }
  assert.equal(T.loot.left, 180);
  stepWorldMulti(w, idle(w));
  assert.equal(w.entities.filter((e) => e.type === 'zalarm' && !e.dead).length, 2);
  assert.ok(w.entities.filter((e) => e.horde && !e.dead && e.blind).length >= 16);
  assert.ok(TOP > 0);
});
