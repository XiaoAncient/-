import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile, sanitizeProfile } from '../src/sim/profile.js';
import { syncProfile } from '../src/sim/safehouse.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { putInStash } from '../src/sim/containers.js';
import { inSewer } from '../src/sim/zones.js';
import { GOLD_AMMO } from '../src/data/loot.js';
import { usedSlots, freeStacks, isFree, slotsLeft, FREE_STACKS } from '../src/sim/stash.js';
import { craftMed, medbayLevel } from '../src/sim/bench.js';
import { MED_RECIPES } from '../src/data/workbench.js';
import { MED_LOOT, MED_SITE, MED_DROPS } from '../src/data/loot.js';
import { ITEMS } from '../src/data/items.js';
import { UPGRADES } from '../src/data/upgrades.js';
import { STOCK_TABLE, sellPrice, rollStock } from '../src/sim/trader.js';

// 0.39：倉庫裡的子彈、貴重品不佔格；工作檯做醫療品

const act = (world, ...actions) => stepWorld(world, { ...emptyInput(), actions });
const total = (list, id) => list.filter((s) => s.id === id).reduce((n, s) => n + s.n, 0);
function fullStash(world) {
  while (usedSlots(world.stash.items) < world.stash.capacity) world.stash.items.push(makeItem(world, 'helmet_hard'));
  world.stash.revealed = world.stash.items.length;
}
function openStash(world) {
  const p = world.player;
  p.x = p.px = world.stash.x;
  p.y = p.py = world.stash.y + 1;
  p.looting = world.stash.id;
}

test('倉庫：子彈、貴重品（賣錢用的）、醫療品（0.60）不佔格數，其他東西（素材也是）照格數；不佔格的另外最多 200 疊', () => {
  assert.ok(isFree('ammo_9mm') && isFree('loot_goldbar') && isFree('loot_can') && isFree('med_bandage') && isFree('med_regen'));
  assert.ok(!isFree('loot_tape') && !isFree('loot_powder') && !isFree('rifle_ar') && !isFree('nope'));
  const world = createSafehouse(newProfile());
  fullStash(world);
  assert.equal(slotsLeft(world.stash, 'helmet_hard'), 0);
  // 格子滿了：子彈、金條還放得進去，頭盔放不進去
  const ammo = makeItem(world, 'ammo_762', 30);
  ammo.n = 30;
  assert.equal(putInStash(world.stash, ammo), true);
  assert.equal(putInStash(world.stash, makeItem(world, 'loot_goldbar', 1)), true);
  assert.equal(putInStash(world.stash, makeItem(world, 'helmet_hard')), false);
  // 放進倉庫（打開倉庫、點背包的東西）也一樣
  const p = world.player;
  openStash(world);
  const gold = makeItem(world, 'loot_diamond', 1);
  const helm = makeItem(world, 'helmet_hard');
  p.inv = [gold, helm];
  act(world, { op: 'store', c: world.stash.id, uid: gold.uid });
  assert.ok(world.stash.items.includes(gold), '貴重品放得進去');
  act(world, { op: 'store', c: world.stash.id, uid: helm.uid });
  assert.ok(p.inv.includes(helm), '頭盔放不進去');
  // 互換：拿背包裡佔格的換倉庫裡不佔格的，倉庫多佔一格：滿了就不行
  const coins = world.stash.items.find((s) => isFree(s.id));
  act(world, { op: 'swap', from: 'inv', to: 'loot', c: world.stash.id, uid: helm.uid, with: coins.uid });
  assert.ok(p.inv.includes(helm) && world.stash.items.includes(coins), '換不了');
  // 佔格的換佔格的可以
  const other = world.stash.items.find((s) => s.id === 'helmet_hard');
  const vest = makeItem(world, 'armor_cloth');
  p.inv = [vest];
  act(world, { op: 'swap', from: 'inv', to: 'loot', c: world.stash.id, uid: vest.uid, with: other.uid });
  assert.ok(world.stash.items.includes(vest) && p.inv.includes(other), '換得了');
  // 不佔格的也有上限
  while (freeStacks(world.stash.items) < FREE_STACKS) world.stash.items.push(makeItem(world, 'loot_coins', 10));
  assert.equal(putInStash(world.stash, makeItem(world, 'loot_vase', 1)), false);
});

test('倉庫：存檔讀回來一樣（佔格的照格數、不佔格的另外算）', () => {
  const profile = newProfile();
  const world = createSafehouse(profile);
  fullStash(world);
  for (let i = 0; i < 30; i++) world.stash.items.push(makeItem(world, 'loot_goldbar', 2), makeItem(world, 'ammo_556', 60));
  syncProfile(world, profile);
  const back = sanitizeProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(back.stash.length, world.stash.items.length, '一件都沒少');
  assert.equal(usedSlots(back.stash), 60);
});

test('做醫療品：配方不能拿來賺錢（光是錢就比賣回去多），加上素材比跟商人買便宜', () => {
  for (const [id, r] of Object.entries(MED_RECIPES)) {
    assert.equal(ITEMS[id].cat, 'med', id);
    assert.ok([1, 2, 3].includes(r.lv) && r.n >= 1, id);
    assert.ok(r.money >= sellPrice({ id, n: r.n }), `${id}：錢 ${r.money} 要比賣回去的多`);
    for (const m of Object.keys(r.mats)) assert.ok(ITEMS[m], `${id} 的素材 ${m}`);
    const shop = STOCK_TABLE.find((s) => s.id === id);
    const cost = r.money + Object.entries(r.mats).reduce((v, [m, n]) => v + ITEMS[m].value * n, 0);
    if (shop) assert.ok(cost < Math.ceil(ITEMS[id].value * shop.markup) * r.n, `${id}：做的（${cost}）要比買的便宜`);
  }
  // 醫療站的說明照等級寫
  assert.equal(UPGRADES.medbay.labels.length, UPGRADES.medbay.levels.length + 1);
});

test('做醫療品：要先蓋醫療站，等級夠才做得出；素材先從背包拿、不夠再從倉庫拿；放不下就不做（什麼都不扣）', () => {
  const profile = newProfile();
  profile.money = 1e6;
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [makeItem(world, 'loot_cloth', 1)];
  world.stash.items.push(makeItem(world, 'loot_cloth', 5), makeItem(world, 'loot_herb', 3));
  assert.equal(medbayLevel(profile), 0);
  assert.match(craftMed(world, profile, 'med_bandage').err, /要先蓋醫療站/);
  profile.upgrades.medbay = 1;
  assert.match(craftMed(world, profile, 'med_regen').err, /要升到 2 級/);
  assert.match(craftMed(world, profile, 'nope').err, /沒有這個配方/);
  assert.match(craftMed(world, profile, 'loot_cloth').err, /沒有這個配方/);
  const money = profile.money;
  const res = craftMed(world, profile, 'med_bandage');
  assert.equal(res.n, MED_RECIPES.med_bandage.n);
  assert.equal(profile.money, money - MED_RECIPES.med_bandage.money);
  assert.equal(total(p.inv, 'loot_cloth'), 0, '背包的先用');
  assert.equal(total(world.stash.items, 'loot_cloth'), 4);
  assert.equal(total(p.inv, 'med_bandage'), 2);
  // 用醫療品當素材：急救包（2 個繃帶＋醫用酒精）
  profile.upgrades.medbay = 2;
  assert.match(craftMed(world, profile, 'med_firstaid').err, /醫用酒精不夠/);
  world.stash.items.push(makeItem(world, 'loot_alcohol', 1));
  assert.equal(craftMed(world, profile, 'med_firstaid').err, undefined);
  assert.equal(total(p.inv, 'med_bandage'), 0);
  assert.equal(total(p.inv, 'med_firstaid'), 1);
  // 背包、倉庫都滿了（醫療品不佔格：不佔格的也放滿了）：不做、不扣
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'helmet_hard'));
  fullStash(world);
  while (freeStacks(world.stash.items) < FREE_STACKS) world.stash.items.push(makeItem(world, 'loot_vase'));
  const before = [profile.money, total(world.stash.items, 'loot_herb')];
  assert.equal(craftMed(world, profile, 'med_energy').err, '背包和倉庫都放不下');
  assert.deepEqual([profile.money, total(world.stash.items, 'loot_herb')], before);
});

test('做醫療品的素材：箱子、醫院這些建築、敵人身上另外擲（原本的東西完全不變）；商人有賣布、醫用酒精', () => {
  const NEW = new Set(['loot_cloth', 'loot_alcohol', 'loot_herb', 'loot_chem']);
  for (const id of NEW) assert.ok(ITEMS[id].noPool && ITEMS[id].cat === 'material', id);
  const LATER = new Set(['med_regen', 'med_morphine', 'med_adrenaline', 'med_guard', 'med_focus', 'med_undying', 'key_sewer', ...GOLD_AMMO, 'bag_gold', 'att_headlamp', 'att_nvg']); // 0.48 的針劑、0.57 保險箱的下水道鑰匙、下水道的箱子在這之後才擲（編號會跟著前面的變）：不比
  const sig = (w, keepNew) => {
    const out = [];
    for (const c of w.containers) if (!inSewer(w, c.x, c.y)) out.push(c.items.filter((it) => !LATER.has(it.id) && (keepNew || !NEW.has(it.id))).map((it) => `${it.uid}:${it.id}:${it.n}`).join(','));
    for (const e of w.entities) if (e.kind === 'npc') out.push((e.carry ?? []).filter((it) => !LATER.has(it.id) && (keepNew || !NEW.has(it.id))).map((it) => `${it.uid}:${it.id}:${it.n}`).join(','));
    return out.join('|');
  };
  const found = new Set();
  for (const map of ['forest', 'mine', 'city']) {
    const a = createWorld(42, null, { players: 0, map });
    const saved = [{ ...MED_LOOT }, { ...MED_SITE }, { ...MED_DROPS }];
    for (const t of [MED_LOOT, MED_SITE, MED_DROPS]) for (const k of Object.keys(t)) delete t[k];
    let c;
    try {
      c = createWorld(42, null, { players: 0, map });
    } finally {
      Object.assign(MED_LOOT, saved[0]);
      Object.assign(MED_SITE, saved[1]);
      Object.assign(MED_DROPS, saved[2]);
    }
    assert.equal(sig(a, false), sig(c, true), `${map}：原本的東西不變`);
    for (const w of [a]) {
      for (const k of w.containers) for (const it of k.items) if (NEW.has(it.id)) found.add(it.id);
    }
  }
  assert.deepEqual([...NEW].filter((id) => !found.has(id)), [], '都找得到');
  const stock = new Set();
  for (let seed = 0; seed < 20; seed++) for (const s of rollStock(seed)) stock.add(s.id);
  assert.ok(stock.has('loot_cloth') && stock.has('loot_alcohol'));
  assert.ok(!stock.has('loot_chem') && !stock.has('loot_herb'), '草藥、藥品原料要自己找');
});
