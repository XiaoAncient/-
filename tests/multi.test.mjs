import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput, addPlayer, removePlayer } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { applyDamage } from '../src/sim/combat.js';
import { addContainer } from '../src/sim/containers.js';
import { sanitizeLoadout, dumpLoadout, STARTER_LOADOUT } from '../src/sim/loadout.js';
import { EXTRACTS, SPAWNS, EXTRACT_HOLD } from '../src/data/raid.js';
import { ITEMS } from '../src/data/items.js';
import { DEFAULT_SEED } from '../src/config.js';

// 空曠的測試場，一開始沒有玩家
function arena(npcs = []) {
  return createWorld(1, { map: new GameMap(60, 40), spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs }, { players: 0 });
}

function step(world, inputs = {}, n = 1) {
  for (let i = 0; i < n; i++) {
    const m = new Map();
    for (const [id, inp] of Object.entries(inputs)) m.set(Number(id), { ...emptyInput(), ...inp });
    stepWorldMulti(world, m);
  }
}

test('區網開房：一開始沒有玩家，拾荒者照樣活動；有人加入時才出現', () => {
  const w = arena([{ x: 30.5, y: 20.5, angle: 0 }]);
  assert.equal(w.players.length, 0);
  assert.equal(w.player, null);
  step(w, {}, 60);
  const a = addPlayer(w, { name: '小明', spawn: { x: 10.5, y: 20.5 } });
  const b = addPlayer(w, { name: '阿華', spawn: { x: 50.5, y: 20.5 } });
  assert.equal(w.players.length, 2);
  assert.notEqual(a.id, b.id);
  assert.equal(a.name, '小明');
  assert.equal(a.weapons[0].id, 'smg_worn', '沒帶裝備就用起始裝備');
});

test('每個玩家各自的輸入：一個往東走、一個往西走', () => {
  const w = arena();
  const a = addPlayer(w, { spawn: { x: 20.5, y: 20.5 } });
  const b = addPlayer(w, { spawn: { x: 40.5, y: 20.5 } });
  step(w, { [a.id]: { moveX: 1 }, [b.id]: { moveX: -1 } }, 60);
  assert.ok(a.x > 22.5);
  assert.ok(b.x < 38.5);
});

test('中途加入：出生點離其他玩家越遠越好', () => {
  const w = createWorld(DEFAULT_SEED, null, { players: 0 });
  const a = addPlayer(w, { name: 'A' });
  const b = addPlayer(w, { name: 'B' });
  const c = addPlayer(w, { name: 'C' });
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  assert.ok(d(a, b) >= 30 && d(a, c) >= 30 && d(b, c) >= 30);
  for (const p of [a, b, c]) assert.ok(SPAWNS.some((s) => Math.hypot(s.x + 0.5 - p.x, s.y + 0.5 - p.y) < 1));
});

test('拾荒者會打看得到的人裡最近的那個，那個人死了就換打另一個', () => {
  const w = arena([{ x: 30.5, y: 20.5, angle: Math.PI, noArmor: true }]);
  const near = addPlayer(w, { spawn: { x: 24.5, y: 20.5 } });
  const far = addPlayer(w, { spawn: { x: 18.5, y: 20.5 } });
  far.hp = far.maxHp = 1e9;
  const npc = w.entities.find((e) => e.kind === 'npc');
  step(w, {}, 120);
  assert.equal(npc.state, 'combat');
  assert.equal(npc.targetId, near.id);
  applyDamage(w, near, 999, 9, false, 1, npc, ITEMS.pistol_old);
  assert.equal(near.dead, true);
  step(w, {}, 120);
  assert.equal(npc.targetId, far.id);
});

test('被誰打就對付誰', () => {
  const w = arena([{ x: 30.5, y: 20.5, angle: Math.PI, noArmor: true }]);
  const near = addPlayer(w, { spawn: { x: 26.5, y: 20.5 } });
  const shooter = addPlayer(w, { spawn: { x: 30.5, y: 32.5 } }); // 在拾荒者背後
  near.hp = near.maxHp = 1e9;
  shooter.hp = shooter.maxHp = 1e9;
  const npc = w.entities.find((e) => e.kind === 'npc');
  step(w, {}, 90);
  assert.equal(npc.targetId, near.id);
  applyDamage(w, npc, 5, 9, false, 1, shooter, ITEMS.rifle_ar);
  step(w, {}, 2);
  assert.equal(npc.targetId, shooter.id);
});

test('PvP：玩家打死玩家，屍體可以搜到他身上所有的東西', () => {
  const w = arena();
  const a = addPlayer(w, { name: '小明', spawn: { x: 20.5, y: 20.5 } });
  const b = addPlayer(w, { name: '阿華', spawn: { x: 26.5, y: 20.5 } });
  b.inv.push(makeItem(w, 'loot_goldbar', 1));
  applyDamage(w, b, 999, 9, false, 1, a, ITEMS.rifle_ar);
  assert.equal(b.dead, true);
  assert.deepEqual(b.result, { killer: '小明', weapon: ITEMS.rifle_ar.name, rarity: ITEMS.rifle_ar.rarity });
  const corpse = w.containerById.get(b.corpse);
  assert.equal(corpse.name, '阿華');
  const ids = corpse.items.map((s) => s.id);
  for (const id of ['smg_worn', 'pistol_old', 'melee_knife', 'armor_cloth', 'bag_small', 'loot_goldbar']) assert.ok(ids.includes(id), `屍體上應該有 ${id}`);
  assert.equal(a.result, null, '打死人的那個人照常玩');
});

test('一個人撤離了就離開這一局，其他人繼續', () => {
  const w = createWorld(DEFAULT_SEED, null, { players: 0 });
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
  const e1 = EXTRACTS[0];
  const a = addPlayer(w, { spawn: { x: e1.x, y: e1.y } });
  const b = addPlayer(w, { spawn: { x: e1.x, y: e1.y - 20 } });
  step(w, {}, Math.round(EXTRACT_HOLD * 60) + 5);
  assert.equal(a.result.extracted, true);
  assert.ok(!w.players.includes(a));
  assert.ok(!w.entities.includes(a));
  assert.equal(b.result, null);
  const t = w.time;
  step(w, {}, 10);
  assert.ok(w.time > t, '其他人還在，時間繼續走');
});

test('斷線（離開）的人消失；已經死掉的人屍體留著', () => {
  const w = arena();
  const a = addPlayer(w, { spawn: { x: 20.5, y: 20.5 } });
  const b = addPlayer(w, { spawn: { x: 30.5, y: 20.5 } });
  removePlayer(w, a.id);
  assert.ok(!w.entities.includes(a));
  applyDamage(w, b, 999, 9, false, 1, { id: -5, kind: 'npc', x: 0, y: 0 }, ITEMS.pistol_old);
  removePlayer(w, b.id);
  assert.ok(w.entities.includes(b), '屍體還在');
  assert.ok(w.containerById.get(b.corpse));
});

test('離開的人射出的子彈打到人也不會出錯', () => {
  const w = arena();
  const a = addPlayer(w, { spawn: { x: 10.5, y: 20.5 } });
  const b = addPlayer(w, { spawn: { x: 22.5, y: 20.5 } });
  a.angle = 0;
  step(w, { [a.id]: { firePressed: true, aimX: 22.5, aimY: 20.5 } }, 1);
  assert.ok(w.bullets.length > 0);
  removePlayer(w, a.id);
  step(w, {}, 60);
  assert.ok(b.hp < b.maxHp || b.armor.dur < b.armor.max, '子彈要打得到人');
});

test('兩個人一起搜同一個箱子：進度共用，不會比一個人搜快', () => {
  const solo = arena();
  const s = addPlayer(solo, { spawn: { x: 20.5, y: 20.5 } });
  const items = () => [makeItem(solo, 'loot_can'), makeItem(solo, 'loot_can'), makeItem(solo, 'loot_can')];
  const c1 = addContainer(solo, { kind: 'crate', x: 21.5, y: 20.5, items: items() });
  s.looting = c1.id;
  step(solo, {}, 50);
  const duo = arena();
  const a = addPlayer(duo, { spawn: { x: 20.5, y: 20.5 } });
  const b = addPlayer(duo, { spawn: { x: 22.5, y: 20.5 } });
  const c2 = addContainer(duo, { kind: 'crate', x: 21.5, y: 20.5, items: [makeItem(duo, 'loot_can'), makeItem(duo, 'loot_can'), makeItem(duo, 'loot_can')] });
  a.looting = c2.id;
  b.looting = c2.id;
  step(duo, {}, 50);
  assert.equal(c2.revealed, c1.revealed);
  // 先拿先贏：a 拿走之後 b 就拿不到
  const uid = c2.items[0].uid;
  step(duo, { [a.id]: { actions: [{ op: 'take', c: c2.id, uid }] }, [b.id]: { actions: [{ op: 'take', c: c2.id, uid }] } }, 1);
  const has = (p) => p.inv.some((it) => it.uid === uid);
  assert.ok(has(a) !== has(b), '只有一個人拿到');
});

test('帶進來的裝備：亂七八糟的資料不會出錯，只留下合理的部分', () => {
  const bad = sanitizeLoadout({
    weapons: [{ id: '__proto__' }, { id: 'armor_cloth' }, { id: 'rifle_ar' }],
    melee: { id: 'rifle_ar' },
    armor: { id: 'armor_juggernaut', dur: 1e9, max: -5 },
    helmet: 'hack',
    backpack: { id: 'constructor' },
    inv: [{ id: 'ammo_9mm', n: 1e9 }, { id: 'nope' }, null, 42, { id: 'rifle_ar', mag: 999, ammoId: 'ammo_12g' }, ...Array(200).fill({ id: 'loot_can', n: 1 })],
  });
  assert.equal(bad.weapons[0], null);
  assert.equal(bad.weapons[1], null, '防彈衣不能放在武器欄');
  assert.equal(bad.melee, null, '槍不能放在近戰欄');
  assert.equal(bad.armor.max, 1);
  assert.equal(bad.armor.dur, 1);
  assert.equal(bad.helmet, null);
  assert.equal(bad.backpack, null);
  assert.equal(bad.inv[0].n, ITEMS.ammo_9mm.stack);
  const rifle = bad.inv.find((s) => s.id === 'rifle_ar');
  assert.equal(rifle.mag, ITEMS.rifle_ar.mag);
  assert.equal(rifle.ammoId, undefined, '口徑不對的子彈不能裝');
  assert.ok(bad.inv.length <= 8 + ITEMS.armor_juggernaut.pouch, '沒有背包：口袋 8 格＋重裝護甲的插袋');
  for (const junk of [null, 42, 'x', [], { weapons: 'x', inv: {} }]) assert.doesNotThrow(() => sanitizeLoadout(junk));
});

test('裝備轉成資料再轉回來，內容一樣（撤離後存進倉庫用）', () => {
  const w = arena();
  const p = addPlayer(w, { spawn: { x: 20.5, y: 20.5 } });
  p.armor.dur = 12.34;
  const data = dumpLoadout(p);
  const again = sanitizeLoadout(JSON.parse(JSON.stringify(data)));
  assert.equal(again.armor.dur, 12.3); // 耐久保留一位小數
  assert.equal(again.weapons[0].id, STARTER_LOADOUT.weapons[0].id);
  assert.equal(again.inv.length, STARTER_LOADOUT.inv.length);
});

test('多人也是固定的結果：同樣的輸入跑兩次一模一樣', () => {
  const run = () => {
    const w = arena([{ x: 30.5, y: 20.5, angle: Math.PI }]);
    const a = addPlayer(w, { spawn: { x: 20.5, y: 18.5 } });
    const b = addPlayer(w, { spawn: { x: 20.5, y: 22.5 } });
    for (let i = 0; i < 240; i++) step(w, { [a.id]: { moveX: 1, firePressed: i % 20 === 0, aimX: 30.5, aimY: 20.5 }, [b.id]: { moveY: i < 120 ? 1 : -1 } });
    return JSON.stringify(w.entities.map((e) => [e.id, e.x.toFixed(4), e.y.toFixed(4), e.hp]));
  };
  assert.equal(run(), run());
});
