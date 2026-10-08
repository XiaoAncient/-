import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { ITEMS, RARITY_ORDER } from '../src/data/items.js';

// 武器箱一定有槍；好槍的機率照地圖：林場低、礦場中間、市區高（但不會太高）。
// 警察局軍械室的武器箱、公司大樓的保險箱：抽一次，抽中才是好東西，沒抽中是很一般的東西（武器箱還是一把槍）

const RANK = Object.fromEntries(RARITY_ORDER.map((r, i) => [r, i]));

test('武器箱一定有槍；好槍：林場 < 礦場 < 市區，市區也不會太多', () => {
  const good = {};
  for (const map of ['forest', 'mine', 'city']) {
    let guns = 0;
    let rarePlus = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const w = createWorld(seed, null, { map, players: 0 });
      for (const c of w.containers) {
        if (c.kind !== 'gunbox') continue;
        const first = c.items.find((it) => ITEMS[it.id].cat === 'weapon');
        assert.ok(first, `${map} 種子 ${seed}：武器箱 (${c.x},${c.y}) 沒有槍`);
        for (const it of c.items) {
          if (ITEMS[it.id].cat !== 'weapon') continue;
          guns++;
          if (RANK[ITEMS[it.id].rarity] >= RANK.rare) rarePlus++;
        }
      }
    }
    good[map] = rarePlus / guns;
  }
  assert.ok(good.forest < good.mine && good.mine < good.city, JSON.stringify(good));
  assert.ok(good.forest < 0.3, `林場稀有以上的槍 ${good.forest}`);
  assert.ok(good.city < 0.6, `市區稀有以上的槍 ${good.city}`);
});

test('軍械室的武器箱、公司大樓的保險箱：好東西是機率出現；沒抽中時武器箱是普通的槍、保險箱是一般的東西', () => {
  const GOOD = { police: ['shotgun_police', 'pistol_45'], tower: ['loot_laptop', 'loot_luxwatch', 'loot_art', 'rifle_mil'] };
  const n = { police: 0, tower: 0 };
  const hit = { police: 0, tower: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const w = createWorld(seed, null, { map: 'city', players: 0 });
    for (const c of w.containers) {
      const b = w.buildings.find((s) => s.inside && c.x > s.x && c.x < s.x + s.w && c.y > s.y && c.y < s.y + s.h);
      const key = b?.name === 'police' && c.kind === 'gunbox' ? 'police' : b?.name === 'tower' && c.kind === 'safe' ? 'tower' : null;
      if (!key) continue;
      n[key]++;
      assert.ok(c.items.length >= 1 && c.items.length <= 2, '一兩樣');
      const good = c.items.some((it) => GOOD[key].includes(it.id));
      if (good) hit[key]++;
      if (key === 'police') assert.ok(c.items.some((it) => ITEMS[it.id].cat === 'weapon'), '武器箱一定有槍');
      if (key === 'tower' && !good) for (const it of c.items) assert.ok(RANK[ITEMS[it.id].rarity] <= RANK.uncommon, `一般的東西：${it.id}`);
    }
  }
  assert.ok(n.police > 50 && n.tower > 50);
  for (const k of ['police', 'tower']) {
    const r = hit[k] / n[k];
    assert.ok(r > 0.15 && r < 0.5, `${k} 抽中好東西 ${r}`);
  }
});
