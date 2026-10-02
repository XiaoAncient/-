import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { makeItem, addItem, capacity, ammoCount, BASE_SLOTS, extraSlots } from '../src/sim/inventory.js';
import { findInteractable, addContainer } from '../src/sim/containers.js';
import { applyDamage } from '../src/sim/combat.js';
import { ITEMS, WEAPONS, RARITY } from '../src/data/items.js';
import { CONTAINERS, NPC_CARRY } from '../src/data/loot.js';
import { DEFAULT_SEED } from '../src/config.js';

function arena(npcs = [], build) {
  const map = new GameMap(40, 30);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: npcs });
  const p = world.player;
  p.angle = 0;
  // 測試用固定裝備（不受開局裝備調整影響）
  p.weapons = [makeItem(world, 'rifle_ar'), makeItem(world, 'pistol_old')];
  p.inv = [makeItem(world, 'ammo_762', 60), makeItem(world, 'ammo_9mm', 30), makeItem(world, 'med_bandage', 2), makeItem(world, 'med_firstaid', 1)];
  p.armor = makeItem(world, 'armor_police');
  p.helmet = makeItem(world, 'helmet_hard');
  return world;
}

const uidOf = (list, id) => list.find((s) => s.id === id).uid;

function step(world, input = {}, n = 1) {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
}

const act = (world, ...actions) => step(world, { actions });

test('物品總數與每件資料完整', () => {
  const all = Object.values(ITEMS);
  assert.ok(all.length >= 40, `物品 ${all.length} 件`);
  for (const d of all) {
    assert.ok(d.name && RARITY[d.rarity] && d.stack >= 1 && d.value > 0 && d.desc, `${d.id} 資料不完整`);
  }
  for (const r of Object.keys(RARITY)) assert.ok(all.some((d) => d.rarity === r), `沒有 ${r} 稀有度的物品`);
});

test('掉落表用到的每個類別都真的有物品；貴重品和素材都能賣錢', () => {
  for (const t of [...Object.values(CONTAINERS), NPC_CARRY]) {
    for (const [cat, w] of Object.entries(t.cats)) {
      if (w > 0) assert.ok(Object.values(ITEMS).some((d) => d.cat === cat), `掉落表的類別 ${cat} 沒有任何物品`);
    }
  }
  const valuables = Object.values(ITEMS).filter((d) => d.cat === 'valuable');
  assert.ok(valuables.length >= 15);
  for (const r of Object.keys(RARITY)) assert.ok(valuables.some((d) => d.rarity === r), `貴重品沒有 ${r} 稀有度`);
  assert.ok(Object.values(ITEMS).filter((d) => d.cat === 'material').every((d) => d.value > 0));
});

test('背包：同種會疊起來，滿了就放不進去', () => {
  const world = arena();
  const p = world.player;
  p.inv = [];
  p.backpack = null;
  p.armor = null; // 防彈衣的插袋也算格子：這裡只看口袋
  assert.equal(capacity(p), BASE_SLOTS);
  assert.equal(addItem(world, p, makeItem(world, 'loot_screws', 7)), 0);
  assert.equal(addItem(world, p, makeItem(world, 'loot_screws', 7)), 0);
  assert.deepEqual(p.inv.map((s) => s.n), [10, 4], '螺絲一疊最多 10 個');
  for (let i = 0; i < BASE_SLOTS - 2; i++) addItem(world, p, makeItem(world, 'loot_camera'));
  assert.equal(p.inv.length, BASE_SLOTS);
  const extra = makeItem(world, 'loot_camera');
  assert.equal(addItem(world, p, extra), 1, '滿了要放不進去');
  assert.equal(addItem(world, p, makeItem(world, 'loot_screws', 5)), 0, '還能疊在原本那疊上');
});

test('換彈用背包裡的子彈；沒子彈就換不了', () => {
  const world = arena();
  const p = world.player;
  const w = p.weapons[0];
  w.mag = 0;
  p.inv = [makeItem(world, 'ammo_762', 12)];
  step(world, { reloadPressed: true }, 1);
  step(world, {}, Math.ceil(WEAPONS.rifle_ar.reload * 60) + 2);
  assert.equal(w.mag, 12);
  assert.equal(ammoCount(p, '762'), 0);
  w.mag = 0;
  step(world, { reloadPressed: true }, 1);
  assert.equal(p.reloadT, 0, '沒子彈不能換彈');
});

test('切換子彈種類：彈匣裡剩下的退回背包', () => {
  const world = arena();
  const p = world.player;
  const w = p.weapons[0];
  w.mag = 20;
  w.ammoId = 'ammo_762';
  p.inv = [makeItem(world, 'ammo_762_ap', 40)];
  step(world, { ammoPressed: true }, 1);
  step(world, {}, Math.ceil(WEAPONS.rifle_ar.reload * 60) + 2);
  assert.equal(w.ammoId, 'ammo_762_ap');
  assert.equal(w.mag, 30);
  assert.equal(p.inv.find((s) => s.id === 'ammo_762').n, 20, '原本的 20 發退回背包');
  assert.equal(p.inv.find((s) => s.id === 'ammo_762_ap').n, 10);
});

test('地圖上每個可搜刮的地物都有容器，內容由種子決定', () => {
  const a = createWorld(DEFAULT_SEED);
  const b = createWorld(DEFAULT_SEED);
  const kinds = new Set(a.containers.map((c) => c.kind));
  for (const k of ['crate', 'cabinet', 'medbox', 'gunbox', 'safe']) assert.ok(kinds.has(k), `地圖上沒有 ${k}`);
  const sig = (w) => JSON.stringify(w.containers.map((c) => [c.kind, c.items.map((i) => [i.id, i.n])]));
  assert.equal(sig(a), sig(b));
  const safe = a.containers.find((c) => c.kind === 'safe');
  for (const it of safe.items) assert.ok(['rare', 'epic', 'legendary'].includes(ITEMS[it.id].rarity), '保險箱只出稀有以上');
});

test('搜刮：要花時間一件件揭露，還沒搜到的拿不走，搜到的可以拿', () => {
  const world = arena([], (m) => m.setBlock(12, 15, B.CRATE));
  const p = world.player;
  const c = addContainer(world, { kind: 'crate', x: 12.5, y: 15.5, tile: 15 * 40 + 12, items: [makeItem(world, 'loot_can', 2), makeItem(world, 'loot_ring')] });
  p.x = 11.3; // 貼著箱子
  assert.equal(findInteractable(world, p).c, c);
  step(world, { interactPressed: true });
  assert.equal(p.looting, c.id);
  act(world, { op: 'take', c: c.id, uid: c.items[0].uid });
  assert.equal(c.items.length, 2, '還沒揭露就拿不走');
  step(world, {}, 60 * RARITY.common.reveal + 2);
  assert.equal(c.revealed, 1);
  act(world, { op: 'take', c: c.id, uid: c.items[0].uid });
  assert.ok(p.inv.some((s) => s.id === 'loot_can'));
  step(world, {}, 60 * RARITY.rare.reveal + 2);
  act(world, { op: 'takeAll', c: c.id });
  assert.equal(c.items.length, 0);
  assert.ok(p.inv.some((s) => s.id === 'loot_ring'));
});

test('搜刮中間被牆隔開就停止；放東西進箱子要指定對的箱子', () => {
  const world = arena();
  const p = world.player;
  const c = addContainer(world, { kind: 'pile', x: 12.5, y: 15.5, items: [makeItem(world, 'loot_can')], revealed: 1 });
  p.x = 11.4;
  step(world, { interactPressed: true });
  assert.equal(p.looting, c.id);
  const can = p.inv[0].uid;
  act(world, { op: 'store', c: c.id + 1, uid: can });
  assert.ok(p.inv.some((s) => s.uid === can), '箱子編號不對就不能放');
  act(world, { op: 'store', c: c.id, uid: can });
  assert.ok(!p.inv.some((s) => s.uid === can));
  world.map.setBlock(12, 15, B.WALL);
  world.map.setBlock(12, 14, B.WALL);
  world.map.setBlock(12, 16, B.WALL);
  c.x = 12.9;
  step(world);
  assert.equal(p.looting, null, '隔著牆就不能繼續搜');
});

test('走開就停止搜刮', () => {
  const world = arena();
  const p = world.player;
  const c = addContainer(world, { kind: 'pile', x: 11.5, y: 15.5, items: [makeItem(world, 'loot_can')], revealed: 1 });
  step(world, { interactPressed: true });
  assert.equal(p.looting, c.id);
  step(world, { moveX: -1 }, 60);
  assert.equal(p.looting, null);
});

test('隔著牆或窗戶不能搜刮', () => {
  for (const wall of [B.WALL, B.WINDOW]) {
    const world = arena([], (m) => {
      for (let y = 0; y < 30; y++) m.setBlock(11, y, wall);
      m.setBlock(12, 15, B.CRATE);
    });
    addContainer(world, { kind: 'crate', x: 12.5, y: 15.5, tile: 15 * 40 + 12, items: [makeItem(world, 'loot_can')] });
    world.player.x = 10.6;
    assert.equal(findInteractable(world, world.player), null);
  }
});

test('裝備：武器、防彈衣、背包可以換；換下來的回到背包', () => {
  const world = arena();
  const p = world.player;
  p.inv = [makeItem(world, 'rifle_battle'), makeItem(world, 'armor_heavy')];
  const oldArmor = p.armor;
  act(world, { op: 'equip', uid: uidOf(p.inv, 'armor_heavy') });
  assert.equal(p.armor.id, 'armor_heavy');
  assert.ok(p.inv.includes(oldArmor));
  act(world, { op: 'equip', uid: uidOf(p.inv, 'rifle_battle') });
  assert.equal(p.weapons[p.slot].id, 'rifle_battle');
  assert.ok(p.inv.some((s) => s.id === 'rifle_ar'));
  // 新的護甲真的會擋子彈
  const hp = p.hp;
  applyDamage(world, p, 28, 3, false, 1, p, WEAPONS.rifle_ar);
  assert.ok(Math.abs(hp - p.hp - 28 * 0.25) < 1e-9, '4 級護甲擋 3 級穿甲 → 傷害 ×0.25');
});

test('背包裡東西太多時卸不下背包', () => {
  const world = arena();
  const p = world.player;
  p.inv = [];
  // 卸下背包後剩下的格子（口袋＋防彈衣的插袋）剛好塞滿
  while (p.inv.length < capacity(p) - extraSlots(p.backpack)) p.inv.push(makeItem(world, 'loot_camera'));
  act(world, { op: 'unequip', slot: 'backpack' });
  assert.ok(p.backpack, '口袋放不下背包本身');
  p.inv.pop();
  act(world, { op: 'unequip', slot: 'backpack' });
  assert.equal(p.backpack, null);
});

test('醫療：繃帶止血、急救包回血；開槍會中斷治療', () => {
  const world = arena();
  const p = world.player;
  p.hp = 40;
  p.bleeding = true;
  p.inv = [makeItem(world, 'med_bandage', 1), makeItem(world, 'med_firstaid', 1)];
  act(world, { op: 'use', uid: uidOf(p.inv, 'med_bandage') });
  step(world, {}, 60 * 2 + 2);
  assert.equal(p.bleeding, false);
  assert.ok(!p.inv.some((s) => s.id === 'med_bandage'), '繃帶用掉了');
  const before = p.hp;
  const kit = uidOf(p.inv, 'med_firstaid');
  act(world, { op: 'use', uid: kit });
  step(world, {}, 30);
  step(world, { fireHeld: true, aimX: 20, aimY: 15.5 }, 1);
  assert.equal(p.using, null, '開槍中斷治療');
  assert.ok(p.inv.some((s) => s.id === 'med_firstaid'), '中斷就不會用掉');
  act(world, { op: 'use', uid: kit });
  step(world, {}, 60 * 3 + 2);
  assert.ok(p.hp >= before + 34, `hp ${before} → ${p.hp}`);
});

test('H 鍵自動挑醫療品：只流血用繃帶，重傷用醫療包', () => {
  const world = arena();
  const p = world.player;
  p.inv = [makeItem(world, 'med_bandage', 2), makeItem(world, 'med_military', 1)];
  p.hp = 95;
  p.bleeding = true;
  step(world, { healPressed: true });
  assert.equal(p.using.id, 'med_bandage');
  p.using = null;
  p.hp = 20;
  step(world, { healPressed: true });
  assert.equal(p.using.id, 'med_military');
});

test('流血不處理會死，死因是失血過多', () => {
  const world = arena();
  const p = world.player;
  p.hp = 1;
  p.bleeding = true;
  step(world, {}, 60 * 2);
  assert.equal(p.dead, false, '每 3 秒才掉 1 點');
  step(world, {}, 60 * 2);
  assert.equal(p.dead, true);
  assert.equal(world.over.killer, '失血過多');
});

test('拾荒者死後變成可以搜的屍體：武器、子彈、身上的東西', () => {
  const world = arena([{ x: 15.5, y: 15.5, angle: 0, weapon: 'smg_worn', noArmor: true }]);
  const npc = world.entities.find((e) => e.kind === 'npc');
  applyDamage(world, npc, 500, 3, false, 1, world.player, WEAPONS.rifle_ar);
  const c = world.containerById.get(npc.corpse);
  assert.ok(c && c.kind === 'corpse');
  assert.ok(c.items.some((i) => i.id === 'smg_worn'));
  assert.ok(c.items.some((i) => i.id === 'ammo_9mm'));
  assert.equal(c.revealed, 0, '屍體也要搜');
});

test('丟在地上的東西不用搜，拿光就消失', () => {
  const world = arena();
  const p = world.player;
  p.inv = [makeItem(world, 'loot_goldbar')];
  const gold = p.inv[0].uid;
  act(world, { op: 'drop', uid: gold });
  const pile = world.containers.find((c) => c.kind === 'pile');
  assert.ok(pile && pile.revealed === 1);
  step(world, { interactPressed: true });
  act(world, { op: 'take', c: pile.id, uid: gold });
  assert.ok(p.inv.some((s) => s.id === 'loot_goldbar'));
  assert.ok(!world.containers.includes(pile));
});

test('不合法的指令會被忽略（之後區網連線不能相信對方送來的東西）', () => {
  const world = arena();
  const p = world.player;
  const inv = JSON.stringify(p.inv);
  const piles = world.containers.length;
  act(world,
    { op: 'take', c: 999, uid: 1 }, { op: 'equip', uid: 99999 }, { op: 'drop', uid: -1 }, { op: 'store', c: 1, uid: p.inv[0].uid },
    { op: 'unequip', slot: 'nothing' }, { op: 'hack' }, null, 42, 'drop', { op: 'drop', i: 'length' }, { op: 'drop', uid: 'constructor' },
    { op: 'equip', uid: '__proto__' }, { op: 'use', uid: 1.5 }, { op: 'unequip', slot: { toString: () => 'armor' } });
  assert.equal(JSON.stringify(p.inv), inv);
  assert.equal(world.containers.length, piles, '不能憑空產生地上的物品');
  // 輸入的其他欄位也會被整理：奇怪的武器欄位不會造成換槍
  stepWorld(world, { ...emptyInput(), slot: '1', actions: 'nope', moveX: Infinity });
  assert.equal(p.slot, 0);
  assert.ok(Number.isFinite(p.x));
});

test('同一步裡換彈用完一疊子彈，丟東西也不會丟錯（用 uid 指定物品）', () => {
  const world = arena();
  const p = world.player;
  const w = p.weapons[0];
  w.mag = 0;
  p.inv = [makeItem(world, 'ammo_762', 10), makeItem(world, 'loot_can'), makeItem(world, 'loot_goldbar', 2)];
  const can = uidOf(p.inv, 'loot_can');
  step(world, { reloadPressed: true });
  while (p.reloadT > 1 / 60 + 1e-9) step(world);
  act(world, { op: 'drop', uid: can });
  assert.ok(p.inv.some((s) => s.id === 'loot_goldbar'), '金條還在');
  assert.ok(!p.inv.some((s) => s.id === 'loot_can'), '丟掉的是罐頭');
});

test('按 R 只補同種子彈；彈匣還有子彈時不會自動換種類', () => {
  const world = arena();
  const p = world.player;
  const w = p.weapons[0];
  w.mag = 20;
  w.ammoId = 'ammo_762_ap';
  p.inv = [makeItem(world, 'ammo_762', 40)];
  step(world, { reloadPressed: true });
  assert.equal(p.reloadT, 0, '沒有同種子彈就不換彈');
  w.mag = 0;
  step(world, { reloadPressed: true });
  assert.ok(p.reloadT > 0, '彈匣空了就換成別種');
});

test('背包滿格也能換子彈種類：先裝新的，舊的剛好放回空出來的格子', () => {
  const world = arena();
  const p = world.player;
  p.backpack = null;
  const w = p.weapons[0];
  w.mag = 20;
  w.ammoId = 'ammo_762';
  p.inv = [makeItem(world, 'ammo_762_ap', 30)];
  while (p.inv.length < BASE_SLOTS) p.inv.push(makeItem(world, 'loot_camera'));
  step(world, { ammoPressed: true });
  step(world, {}, Math.ceil(WEAPONS.rifle_ar.reload * 60) + 2);
  assert.equal(w.ammoId, 'ammo_762_ap');
  assert.equal(w.mag, 30);
  assert.equal(p.inv.find((s) => s.id === 'ammo_762')?.n, 20, '舊子彈回到背包，不會掉在地上');
  assert.ok(!world.containers.some((c) => c.kind === 'pile'));
});

test('連吃兩顆止痛藥，回血會累加不會被蓋掉', () => {
  const world = arena();
  const p = world.player;
  p.hp = 20;
  p.inv = [makeItem(world, 'med_painkiller', 2)];
  const pk = p.inv[0].uid;
  act(world, { op: 'use', uid: pk });
  step(world, {}, 60 * 1 + 2);
  act(world, { op: 'use', uid: pk });
  step(world, {}, 60 * 1 + 2);
  step(world, {}, 60 * 13);
  assert.ok(p.hp >= 20 + 49, `hp ${p.hp.toFixed(1)}`);
});

test('丟掉正在用的醫療品會中斷治療', () => {
  const world = arena();
  const p = world.player;
  p.hp = 50;
  const kit = uidOf(p.inv, 'med_firstaid');
  act(world, { op: 'use', uid: kit });
  step(world, {}, 20);
  act(world, { op: 'drop', uid: kit });
  assert.equal(p.using, null);
});

test('基礎拾荒者的護甲最多 2 級', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const world = createWorld(seed);
    for (const e of world.entities) {
      if (e.kind !== 'npc' || e.type !== 'scav') continue; // 傭兵、Boss 的裝備比較好
      assert.ok(!e.armor || e.armor.cls <= 2, `種子 ${seed}：${e.armor?.id}`);
      assert.ok(!e.helmet || e.helmet.cls <= 2);
    }
  }
});
