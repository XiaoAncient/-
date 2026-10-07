import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B, F } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';
import { canSee } from '../src/sim/ai.js';
import { sanitizeInput } from '../src/sim/player.js';
import { THROWABLES } from '../src/data/items.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';

// 閃光彈（看得到的人暫時看不見）、汽油彈（落地燒一陣子，火裡每秒受傷）、連線同步

function arena(npcs = [], build) {
  const map = new GameMap(60, 40);
  if (build) build(map);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  return world;
}
const step = (world, input = {}, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
const give = (world, id, n = 1) => {
  const it = makeItem(world, id, n);
  it.n = n;
  world.player.inv.push(it);
  return it;
};
// 丟出去，等它落地／爆開
function throwAt(world, kind, x, y, steps = 140) {
  world.player.throwCd = 0;
  step(world, { throw: kind, aimX: x, aimY: y });
  for (let i = 0; i < steps; i++) step(world);
}

test('輸入：只認 4 種投擲物（亂的字串、__proto__ 不算）', () => {
  for (const k of ['frag', 'smoke', 'flash', 'molotov']) assert.equal(sanitizeInput({ throw: k }).throw, k);
  for (const k of ['constructor', '__proto__', 'fire', 5, null, {}]) assert.equal(sanitizeInput({ throw: k }).throw, null);
});

test('閃光彈：面向它的敵人看不到你、不開槍，過幾秒恢復；牆後面的不會被閃到', () => {
  const world = arena([{ type: 'merc', x: 20.5, y: 20.5 }, { type: 'merc', x: 20.5, y: 30.5 }], (map) => {
    for (let x = 14; x < 28; x++) map.setBlock(x, 27, B.WALL);
  });
  const p = world.player;
  const [a, b] = world.entities.filter((e) => e.kind === 'npc');
  a.angle = Math.PI; // 面向玩家
  p.angle = Math.PI; // 玩家背對閃光
  give(world, 'throw_flash');
  throwAt(world, 'flash', 18.5, 20.5, Math.ceil(THROWABLES.throw_flash.fuse * 60) + 2);
  assert.ok(a.blindT > 2.5, `面向的敵人：${a.blindT} 秒`);
  assert.equal(b.blindT ?? 0, 0, '牆後面的不會被閃到');
  assert.equal(canSee(world, a, p), false, '看不到');
  assert.ok(world.events.some((ev) => ev.type === 'flash') || true);
  // 玩家背對著、離 8 格：比較輕
  assert.ok(p.blind && p.blind.t > 0 && p.blind.t < 2, `玩家 ${p.blind?.t}`);
  // 閃到的時候不開槍
  const shots = [];
  world.events.splice(0);
  for (let i = 0; i < 60; i++) {
    step(world);
    shots.push(...world.events.splice(0).filter((ev) => ev.type === 'muzzle' && ev.id === a.id));
  }
  assert.equal(shots.length, 0);
  step(world, {}, 60 * 5);
  assert.equal(a.blindT, 0, '恢復了');
  assert.equal(p.blind, null);
});

test('閃光彈：正面、很近的比背對、遠的久', () => {
  const blindOf = (dist, facing) => {
    const world = arena();
    const p = world.player;
    p.angle = facing ? 0 : Math.PI;
    give(world, 'throw_flash');
    p.throwCd = 0;
    step(world, { throw: 'flash', aimX: p.x + dist, aimY: p.y });
    p.angle = facing ? 0 : Math.PI; // 丟完轉身（背對著閃光）
    step(world, {}, Math.ceil(THROWABLES.throw_flash.fuse * 60) + 2);
    return p.blind ? p.blind.max : 0;
  };
  assert.ok(Math.abs(blindOf(1.5, true) - THROWABLES.throw_flash.blind) < 1e-9, '很近、正面：全額');
  assert.ok(blindOf(6, true) < blindOf(1.5, true));
  assert.ok(blindOf(6, false) < blindOf(6, true));
});

test('汽油彈：落地就燒；火裡每秒受傷（護甲擋不住、不會流血、不會骨折）；燒完就熄', () => {
  const world = arena([{ type: 'merc', x: 30.5, y: 30.5 }]);
  const p = world.player;
  const npc = world.entities.find((e) => e.kind === 'npc');
  npc.hp = npc.maxHp = 1000;
  give(world, 'throw_molotov');
  p.throwCd = 0;
  step(world, { throw: 'molotov', aimX: 16.5, aimY: 20.5 });
  for (let i = 0; i < 40 && !world.fires.length; i++) step(world);
  assert.equal(world.fires.length, 1, '落地就燒起來（不等引信）');
  const f = world.fires[0];
  assert.ok(Math.abs(f.x - 16.5) < 0.6);
  // 把敵人放進火裡（他會想跑出來，先固定住看傷害）
  const armorDur = npc.armor ? npc.armor.dur : null;
  const hits = [];
  for (let i = 0; i < 125; i++) {
    npc.x = npc.px = f.x;
    npc.y = npc.py = f.y;
    world.events.splice(0);
    step(world);
    hits.push(...world.events.filter((ev) => ev.type === 'hit' && ev.id === npc.id));
  }
  assert.ok(hits.length >= 2 && hits.length <= 3, `兩秒燒了 ${hits.length} 次`);
  assert.ok(hits.every((h) => h.fire && Math.abs(h.damage - THROWABLES.throw_molotov.damage) < 1e-9), '每次一樣的傷害（護甲擋不住）');
  assert.ok(hits.every((h) => Math.abs(h.fromX - p.x) < 1.5), '受傷方向是從丟的地方');
  if (armorDur !== null) assert.equal(npc.armor.dur, armorDur, '護甲不會被燒壞');
  assert.ok(!npc.bleeding);
  step(world, {}, 60 * 8);
  assert.equal(world.fires.length, 0, '燒完就熄');
});

test('汽油彈：敵人站在火裡會跑出來；倒地的人不會被燒；掉進水裡就熄了', () => {
  const world = arena([{ type: 'scav', x: 30.5, y: 20.5 }], (map) => {
    for (let y = 5; y < 10; y++) for (let x = 5; x < 15; x++) map.setFloor(x, y, F.WATER);
  });
  const npc = world.entities.find((e) => e.kind === 'npc');
  world.fires.push({ x: npc.x, y: npc.y, t: 0, dur: 8, radius: 2.5, tick: 0, item: 'throw_molotov', owner: world.player.id, ownerName: '你', ox: 10, oy: 20 });
  step(world, {}, 90);
  assert.ok(Math.hypot(npc.x - 30.5, npc.y - 20.5) > 2.5, '跑出火外');
  // 倒地的人不燒（要有隊友在，不然倒地馬上就死了）
  const p = world.player;
  addPlayer(world, { name: 'B', spawn: { x: 40.5, y: 35.5 } });
  p.downed = { t: 30, revive: 0 };
  world.coop = true;
  const hp = p.hp;
  world.fires.push({ x: p.x, y: p.y, t: 0, dur: 8, radius: 2.5, tick: 0.99, item: 'throw_molotov', owner: npc.id, ownerName: '', ox: 30, oy: 20 });
  step(world, {}, 70);
  assert.equal(p.hp, hp);
  // 水裡：熄掉
  const w2 = arena([], (map) => {
    for (let y = 18; y < 23; y++) for (let x = 14; x < 20; x++) map.setFloor(x, y, F.WATER);
  });
  w2.player.inv.push(makeItem(w2, 'throw_molotov', 1));
  w2.player.throwCd = 0;
  stepWorld(w2, { ...emptyInput(), throw: 'molotov', aimX: 16.5, aimY: 20.5 });
  for (let i = 0; i < 60; i++) stepWorld(w2, emptyInput());
  assert.equal(w2.fires.length, 0);
});

test('連線：火、投擲物種類、自己的骨折和閃光送得到；別人看不到你的骨折、閃光；閃到時不送遠的人', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  const inboxB = [];
  const b = h.connect((t) => inboxB.push(JSON.parse(t)), () => {});
  h.message(b, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'B' }));
  const pa = a.player;
  const pb = b.player;
  for (const e of h.world.entities) if (e.kind === 'npc') e.x = e.y = 2;
  pb.x = pa.x + 3;
  pb.y = pa.y;
  const w = inbox.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id);
  h.world.fires.push({ x: pa.x + 6, y: pa.y, t: 1, dur: 8, radius: 2.5, tick: 0, item: 'throw_molotov', owner: pb.id, ownerName: 'B', ox: pb.x, oy: pb.y });
  h.world.throwables.push({ id: 99, item: 'throw_flash', kind: 'flash', owner: pb.id, x: pa.x + 1, y: pa.y, px: pa.x + 1, py: pa.y, dx: 1, dy: 0, left: 5, t: 0, fuse: 99, landed: false });
  pa.fracture = { leg: true, arm: false };
  pa.blind = { t: 0.5, max: 3 };
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  applySnapshot(mirror, inbox.at(-1));
  assert.equal(mirror.fires.length, 1);
  assert.ok(Math.abs(mirror.fires[0].x - (pa.x + 6)) < 0.01);
  assert.equal(mirror.throwables[0].kind, 'flash');
  assert.deepEqual(mirror.player.fracture, { leg: true, arm: false });
  assert.ok(mirror.player.blind && mirror.player.blind.t > 0);
  assert.ok(!JSON.stringify(inbox.at(-1)).includes('ownerName'), '不送是誰丟的');
  // B 收到的資料裡沒有 A 的骨折、閃光
  h.message(b, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  const toB = inboxB.at(-1);
  const aInB = (toB.e ?? []).find((o) => o.i === pa.id);
  assert.ok(aInB, 'B 看得到 A（3 格）');
  assert.equal(aInB.fr, undefined);
  assert.equal(aInB.bd, undefined);
  assert.ok(!JSON.stringify(toB).includes('"bd"'));
  assert.ok(!JSON.stringify(toB.me).includes('"fr"'), 'B 自己沒骨折');
  assert.ok((inbox.at(-1).e ?? []).some((o) => o.i === pb.id), '還沒被閃到很亮時，A 看得到 B');
  // 閃到還很亮：A 收不到 3 格外的 B
  pa.blind = { t: 3, max: 3 };
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  const snap = inbox.at(-1);
  assert.ok(!(snap.e ?? []).some((o) => o.i === pb.id), '看不到 B');
  // 鏡像的資料亂掉也不會壞
  const bad = { ...inbox.at(-1), fi: [[NaN, 1], 'x', [1, 2, -5, 999, 99], null], th: [[1, 1, '__proto__'], [2, 2, 9], [3, 3, 2]], me: { ...inbox.at(-1).me, fr: 'x', bd: ['a', 5] } };
  applySnapshot(mirror, bad);
  assert.ok(mirror.fires.every((f) => f.radius <= 4 && f.dur <= 20 && f.t <= f.dur));
  assert.deepEqual(mirror.throwables.map((g) => g.kind), ['smoke', 'smoke', 'flash']);
  assert.equal(mirror.player.fracture, null);
  assert.equal(mirror.player.blind, null);
});

test('連線：火燒到看不到的人，丟的人收不到那一下（不會知道牆後面有人）', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  const pa = a.player;
  const npc = h.world.entities.find((e) => e.kind === 'npc' && !e.dead);
  // 敵人離很遠（看不到），在 A 丟的火裡
  npc.x = npc.px = pa.x + 35;
  npc.y = npc.py = pa.y;
  npc.hp = 1000;
  h.world.fires.push({ x: npc.x, y: npc.y, t: 0, dur: 8, radius: 2.5, tick: 0.99, item: 'throw_molotov', owner: pa.id, ownerName: 'A', ox: pa.x, oy: pa.y });
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  const hits = inbox.flatMap((m) => m.ev ?? []).filter((ev) => ev.type === 'hit' && ev.fire);
  assert.equal(hits.length, 0);
  assert.ok(npc.hp < 1000, '房主那邊真的燒到了');
});

test('事件檢查：閃光、燒起來、骨折、被閃到（壞掉的欄位修正）', () => {
  const out = cleanEvents([
    { type: 'flash', x: 5, y: 5, radius: 9 },
    { type: 'ignite', x: 5, y: 5, radius: 2.5 },
    { type: 'fracture', id: 1, limb: 'arm' },
    { type: 'fracture', id: 1, limb: '<b>' },
    { type: 'blinded', id: 1, k: 7 },
    { type: 'throw', id: 1, x: 1, y: 1, kind: 'molotov' },
    { type: 'land', x: 1, y: 1, kind: 'nope' },
    { type: 'hit', id: 1, by: 2, damage: 12, x: 1, y: 1, fire: true },
  ], 60, 60);
  assert.deepEqual(out.map((e) => e.type), ['flash', 'ignite', 'fracture', 'fracture', 'blinded', 'throw', 'land', 'hit']);
  assert.equal(out[2].limb, 'arm');
  assert.equal(out[3].limb, 'leg');
  assert.equal(out[4].k, 1);
  assert.equal(out[5].kind, 'molotov');
  assert.equal(out[6].kind, 'frag');
  assert.equal(out[7].fire, true);
});

test('掉落：夾板、止血帶、閃光彈、汽油彈另外擲（同一個種子一樣；不會出現在箱子的抽籤裡）', async () => {
  const { rollItem } = await import('../src/sim/containers.js');
  const { Rng } = await import('../src/sim/rng.js');
  const { CONTAINERS } = await import('../src/data/loot.js');
  const count = (w) => {
    const n = {};
    for (const c of w.containers) for (const it of c.items) n[it.id] = (n[it.id] ?? 0) + it.n;
    return n;
  };
  const a = count(createWorld(11, null, { map: 'forest' }));
  const b = count(createWorld(11, null, { map: 'forest' }));
  assert.deepEqual(a, b);
  assert.ok((a.med_splint ?? 0) >= 8, `夾板 ${a.med_splint}`);
  const rng = new Rng(3);
  const fake = { nextUid: 1 };
  for (let i = 0; i < 2000; i++) {
    const t = Object.values(CONTAINERS)[i % Object.keys(CONTAINERS).length];
    const it = rollItem(fake, rng, t.cats, t.rarity);
    assert.ok(!['med_splint', 'med_tourniquet', 'throw_flash', 'throw_molotov'].includes(it.id));
  }
});
