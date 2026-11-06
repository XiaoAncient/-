import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { craftAmmo } from '../src/sim/bench.js';
import { usedSlots, freeStacks, FREE_STACKS } from '../src/sim/stash.js';
import { buyUpgrade } from '../src/sim/upgrades.js';
import { rollItem } from '../src/sim/containers.js';
import { Rng } from '../src/sim/rng.js';
import { AMMO_RECIPES } from '../src/data/workbench.js';
import { AMMO, ITEMS } from '../src/data/items.js';
import { CONTAINERS, CARRY } from '../src/data/loot.js';
import { STOCK_TABLE, SELL_RATE, rollStock } from '../src/sim/trader.js';
import { UPGRADES } from '../src/data/upgrades.js';

// 做子彈（裝彈台）：配方、不能拿來賺錢、素材從哪裡來、工作檯的操作

const shopPrice = (id) => {
  const s = STOCK_TABLE.find((x) => x.id === id);
  return Math.ceil(ITEMS[id].value * s.markup);
};
const matValue = (mats) => Object.entries(mats).reduce((v, [id, n]) => v + ITEMS[id].value * n, 0);

test('配方：除了 .308 高穿甲彈、40mm 榴彈都做得出來；幾階就要幾個火藥，高穿甲彈另外要 1 個彈芯', () => {
  const ids = Object.keys(AMMO).filter((id) => id !== 'ammo_308_hap' && id !== 'ammo_40mm' && !AMMO[id].zombieOnly && AMMO[id].tier < 4); // 殭屍模式專用的電池、氣罐、0.60 金色的子彈做不出來
  assert.deepEqual(Object.keys(AMMO_RECIPES).sort(), ids.sort());
  assert.ok(!AMMO_RECIPES.ammo_308_hap);
  for (const [id, r] of Object.entries(AMMO_RECIPES)) {
    const tier = AMMO[id].tier;
    assert.equal(r.mats.loot_powder, tier, `${id} 火藥`);
    assert.equal(r.mats.loot_core ?? 0, tier === 3 ? 1 : 0, `${id} 彈芯`);
    assert.deepEqual(Object.keys(r.mats).filter((m) => m !== 'loot_powder' && m !== 'loot_core'), [], '配方不吃子彈或其他素材');
  }
});

test('做子彈不能拿來賺錢；比跟商人買便宜一點（1、2 階約 75%，3 階約 85%）', () => {
  for (const [id, r] of Object.entries(AMMO_RECIPES)) {
    // 光是錢就比做出來的子彈全部賣給商人拿到的多（素材當作免費也一樣）
    assert.ok(r.money > Math.floor(AMMO[id].value * r.n * SELL_RATE.default), `${id} 不能印錢`);
    const ratio = (r.money + matValue(r.mats)) / (shopPrice(id) * r.n);
    const [lo, hi] = AMMO[id].tier === 3 ? [0.8, 0.9] : [0.7, 0.8];
    assert.ok(ratio >= lo && ratio <= hi, `${id} 成本是商人價的 ${ratio.toFixed(2)}`);
    // 階級順序：每發付的現金比同口徑低一階的商人價貴
    if (AMMO[id].tier > 1) {
      const lower = Object.keys(AMMO).find((x) => AMMO[x].caliber === AMMO[id].caliber && AMMO[x].tier === AMMO[id].tier - 1);
      assert.ok(r.money / r.n > shopPrice(lower), `${id} 每發 ${r.money / r.n} 要比 ${lower} 的 ${shopPrice(lower)} 貴`);
    }
  }
});

test('商人不賣火藥和彈芯；箱子的類別抽籤也抽不到（其他素材的掉落率不變）', () => {
  assert.ok(!STOCK_TABLE.some((s) => s.id === 'loot_powder' || s.id === 'loot_core'));
  for (let seed = 1; seed < 200; seed++) assert.ok(!rollStock(seed).some((s) => s.id === 'loot_powder' || s.id === 'loot_core'));
  const world = createWorld(1, null, { players: 0, map: 'forest' });
  const rng = new Rng(9);
  for (const t of [...Object.values(CONTAINERS), ...Object.values(CARRY)]) {
    for (let i = 0; i < 400; i++) assert.ok(!ITEMS[rollItem(world, rng, t.cats, t.rarity).id].noPool);
  }
});

test('素材從哪裡來：炸藥庫、火藥庫裡一定有火藥；Boss 身上一定有彈芯；原本的東西不受影響', () => {
  for (const map of ['forest', 'mine']) {
    let powder = 0;
    let core = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const w = createWorld(seed * 31, null, { players: 0, map });
      const count = (list, id) => list.filter((s) => s.id === id).reduce((n, s) => n + s.n, 0);
      for (const c of w.containers) {
        powder += count(c.items, 'loot_powder');
        core += count(c.items, 'loot_core');
      }
      for (const e of w.entities) {
        if (e.kind !== 'npc') continue;
        powder += count(e.carry ?? [], 'loot_powder');
        core += count(e.carry ?? [], 'loot_core');
        if (e.type === 'boss' || e.type === 'foreman') assert.ok(e.carry.some((s) => s.id === 'loot_core'), `${e.name} 一定有彈芯`);
      }
      const site = w.buildings.find((b) => b.name === (map === 'forest' ? 'bunker' : 'magazine'));
      const inSite = w.containers.filter((c) => c.tile !== undefined && c.kind !== 'safe' && c.x > site.x && c.x < site.x + site.w && c.y > site.y && c.y < site.y + site.h);
      assert.ok(inSite.length >= 3);
      for (const c of inSite) assert.ok(c.items.some((s) => s.id === 'loot_powder'), `${map} ${c.kind} 裡有火藥`);
      // 新素材都排在原本的東西後面（原本的內容完全不變）
      for (const c of w.containers) {
        const i = c.items.findIndex((s) => ITEMS[s.id].noPool);
        if (i >= 0) assert.ok(c.items.slice(i).every((s) => ITEMS[s.id].noPool));
      }
    }
    powder /= 6;
    core /= 6;
    assert.ok(powder >= 30 && powder <= 100, `${map} 火藥約 ${powder.toFixed(1)}`);
    assert.ok(core >= 1 && core <= 6, `${map} 彈芯約 ${core.toFixed(1)}`); // 0.57：多三成、一般的武器箱也有
  }
  // 同一個種子產生兩次，結果一樣
  const a = createWorld(77, null, { players: 0 });
  const b = createWorld(77, null, { players: 0 });
  assert.deepEqual(a.containers.map((c) => c.items.map((s) => [s.id, s.n])), b.containers.map((c) => c.items.map((s) => [s.id, s.n])));
});

function bench(level, extra = []) {
  const profile = newProfile();
  profile.money = 100000;
  profile.upgrades.reloader = level;
  const world = createSafehouse(profile);
  world.player.inv = extra.map(([id, n]) => makeItem(world, id, n));
  world.stash.items = [];
  return { profile, world, p: world.player, stash: world.stash };
}
const total = (list, id) => list.filter((s) => s.id === id).reduce((n, s) => n + s.n, 0);

test('做子彈：裝彈台的等級決定做得出幾階；錢、素材不夠就什麼都不扣', () => {
  let t = bench(0, [['loot_powder', 5]]);
  assert.match(craftAmmo(t.world, t.profile, 'ammo_9mm').err, /裝彈台/);
  assert.equal(t.profile.money, 100000);
  assert.equal(total(t.p.inv, 'loot_powder'), 5);

  t = bench(1, [['loot_powder', 5]]);
  const ok = craftAmmo(t.world, t.profile, 'ammo_9mm');
  assert.equal(ok.err, undefined);
  assert.equal(t.profile.money, 100000 - 70);
  assert.equal(total(t.p.inv, 'loot_powder'), 4);
  assert.equal(total(t.p.inv, 'ammo_9mm'), 20);
  assert.match(craftAmmo(t.world, t.profile, 'ammo_9mm_ap').err, /2 級/);

  t = bench(3, [['loot_powder', 9]]);
  assert.match(craftAmmo(t.world, t.profile, 'ammo_762_hap').err, /碳化鎢彈芯不夠/);
  assert.equal(total(t.p.inv, 'loot_powder'), 9, '失敗時素材不扣');
  t.profile.money = 10;
  assert.match(craftAmmo(t.world, t.profile, 'ammo_9mm').err, /錢不夠/);
  assert.equal(craftAmmo(t.world, t.profile, 'ammo_308_hap').err, '沒有這個配方');
});

test('做子彈：素材先從背包拿、不夠再從倉庫拿；背包滿了放倉庫，都滿了就不做', () => {
  let t = bench(2, [['loot_powder', 1]]);
  t.stash.items.push(makeItem(t.world, 'loot_powder', 2));
  assert.equal(craftAmmo(t.world, t.profile, 'ammo_9mm_ap').err, undefined);
  assert.equal(total(t.p.inv, 'loot_powder'), 0);
  assert.equal(total(t.stash.items, 'loot_powder'), 1);
  assert.equal(total(t.p.inv, 'ammo_9mm_ap'), 10);

  t = bench(1, [['loot_powder', 3]]);
  while (t.p.inv.length < capacity(t.p)) t.p.inv.push(makeItem(t.world, 'loot_screws', 10));
  const r = craftAmmo(t.world, t.profile, 'ammo_762');
  assert.equal(r.toStash, true);
  assert.equal(total(t.stash.items, 'ammo_762'), 20);
  // 倉庫的格子滿了也放得下子彈（子彈不佔格）
  while (usedSlots(t.stash.items) < t.stash.capacity) t.stash.items.push(makeItem(t.world, 'loot_screws', 10));
  assert.equal(craftAmmo(t.world, t.profile, 'ammo_45').toStash, true);
  // 不佔格的也有上限（FREE_STACKS 疊）：都滿了就不做
  while (freeStacks(t.stash.items) < FREE_STACKS) t.stash.items.push(makeItem(t.world, 'loot_coins', 10));
  const money = t.profile.money;
  assert.equal(craftAmmo(t.world, t.profile, 'ammo_9mm').err, '背包和倉庫都放不下');
  assert.equal(t.profile.money, money);
});

test('裝彈台：舊存檔當 0 級；在工作檯升級扣錢和素材', () => {
  const old = newProfile();
  delete old.upgrades.reloader;
  assert.equal(sanitizeProfile(old).upgrades.reloader, 0);
  const profile = newProfile();
  profile.money = 50000;
  const world = createSafehouse(profile);
  for (const [id, n] of Object.entries(UPGRADES.reloader.levels[0].mats)) world.stash.items.push(makeItem(world, id, n));
  assert.equal(buyUpgrade(world, profile, 'reloader'), null);
  assert.equal(profile.upgrades.reloader, 1);
  assert.equal(profile.money, 50000 - UPGRADES.reloader.levels[0].money);
  assert.equal(UPGRADES.reloader.labels.length, UPGRADES.reloader.levels.length + 1);
});
