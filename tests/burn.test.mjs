import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B, F } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';
import { BURN } from '../src/sim/throwables.js';
import { THROWABLES } from '../src/data/items.js';
import { NPC_THROW_MIX } from '../src/data/loot.js';
import { ENEMIES } from '../src/data/enemies.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { GAME_VERSION, DEFAULT_SEED } from '../src/config.js';
import { EXTRACTS, EXTRACT_HOLD } from '../src/data/raid.js';
import { findNearest } from '../src/sim/pathfind.js';

// 著火（離開火之後再燒幾秒、水裡熄掉）、敵人身上的投擲物（種類隨機）和怎麼丟、火裡的敵人走得出來

function arena(npcs = [], build, seed = 1) {
  const map = new GameMap(60, 40);
  if (build) build(map);
  const world = createWorld(seed, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  return world;
}
const step = (world, input = {}, n = 1) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
const fireAt = (world, x, y, owner = -1, extra = {}) => world.fires.push({ x, y, t: 0, dur: 8, radius: 2.5, tick: 0, item: 'throw_molotov', owner, ownerName: '', ox: x - 5, oy: y, ...extra });
const hitsOn = (world, id, steps) => {
  const out = [];
  for (let i = 0; i < steps; i++) {
    world.events.splice(0);
    step(world);
    out.push(...world.events.filter((ev) => ev.type === 'hit' && ev.id === id));
  }
  return out;
};

test('著火：離開火之後再燒 3 秒、每秒 5；站在火裡會重新點著', () => {
  const world = arena();
  const p = world.player;
  p.hp = p.maxHp = 1000;
  fireAt(world, p.x, p.y, -1, { tick: 0.99 });
  world.events.splice(0);
  step(world, {}, 2);
  assert.ok(p.burn, '燒到就著火');
  // 離開火
  p.x = p.px = 40.5;
  const hits = hitsOn(world, p.id, 60 * 4);
  assert.equal(hits.length, BURN.time, `離開後燒 ${hits.length} 次`);
  assert.ok(hits.every((h) => h.fire && h.damage === BURN.dmg));
  assert.equal(p.burn, null, '燒完就熄');
});

test('著火：走進水裡馬上熄；倒地、撤離也熄；燒死算丟汽油彈的人', () => {
  const world = arena([{ type: 'scav', x: 40.5, y: 30.5 }], (map) => {
    for (let y = 5; y < 10; y++) for (let x = 30; x < 40; x++) map.setFloor(x, y, F.WATER);
  });
  const p = world.player;
  p.burn = { t: 3, tick: 0, item: 'throw_molotov', src: { id: -1, kind: 'npc', name: '拾荒者', x: 0, y: 0 } };
  p.x = p.px = 35.5;
  p.y = p.py = 7.5;
  world.events.splice(0);
  step(world);
  assert.equal(p.burn, null);
  assert.ok(world.events.some((ev) => ev.type === 'extinguish' && ev.id === p.id));
  // 撤離：真的站在撤離點裡撤離成功（被閃到、著火也一樣），撤離之後就清掉
  const real = createWorld(DEFAULT_SEED);
  real.entities = real.entities.filter((e) => e.kind !== 'npc');
  const e1 = EXTRACTS.find((e) => e.id === 'E1');
  const q = real.player;
  q.x = q.px = e1.x;
  q.y = q.py = e1.y;
  q.hp = q.maxHp = 1000;
  const hold = Math.round(EXTRACT_HOLD * 60);
  step(real, {}, hold - 90);
  q.burn = { t: 30, tick: 0, item: 'throw_molotov', src: { id: -1, kind: 'npc', name: '拾荒者', x: 0, y: 0 } };
  q.blind = { t: 30, max: 30 };
  step(real, {}, 60);
  assert.ok(q.burn && q.blind && !q.result, '撤離前還在燒、還被閃到');
  step(real, {}, 60);
  assert.equal(real.over?.extracted, true);
  assert.equal(q.burn, null, '撤離之後身上沒有火');
  assert.equal(q.blind, null, '撤離之後畫面不會一直白著');
  // 燒死：算丟汽油彈的人（玩家撤離之後這一局就停了，換一個世界）
  const w2 = arena([{ type: 'scav', x: 40.5, y: 30.5 }]);
  const npc = w2.entities.find((e) => e.kind === 'npc');
  npc.hp = 4;
  npc.burn = { t: 3, tick: 0.99, item: 'throw_molotov', src: { id: w2.player.id, kind: 'player', name: '你', x: 0, y: 0 } };
  w2.events.splice(0);
  step(w2, {}, 2);
  assert.ok(npc.dead);
  assert.ok(w2.events.some((ev) => ev.type === 'death' && ev.id === npc.id && ev.by === w2.player.id));
});

test('連線：自己著火幾秒送給自己；別人身上有沒有火（看得到才送）', () => {
  const h = new GameHost({ seed: 5, code: '123456' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  const inboxB = [];
  const b = h.connect((t) => inboxB.push(JSON.parse(t)), () => {});
  h.message(b, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'B' }));
  for (const e of h.world.entities) if (e.kind === 'npc') e.x = e.y = 2;
  const pa = a.player;
  const pb = b.player;
  pb.x = pa.x + 3;
  pb.y = pa.y;
  pa.burn = { t: 2.5, tick: 0, item: 'throw_molotov', src: { id: -1, kind: 'npc', name: '', x: 0, y: 0 } };
  const w = inbox.find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id);
  h.message(a, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.message(b, JSON.stringify({ t: 'in', i: emptyInput() }));
  h.tick();
  applySnapshot(mirror, inbox.at(-1));
  assert.ok(mirror.player.burn && mirror.player.burn.t > 0);
  const aInB = (inboxB.at(-1).e ?? []).find((o) => o.i === pa.id);
  assert.ok(aInB);
  assert.equal(aInB.bn, 1, 'B 看得到 A 身上有火');
  // 亂的資料不會壞
  applySnapshot(mirror, { ...inbox.at(-1), me: { ...inbox.at(-1).me, bn: 'x' } });
  assert.equal(mirror.player.burn, null);
});

test('敵人身上的投擲物：個數照以前的手榴彈，種類隨機（同一個種子一樣；傭兵可能帶好幾種）', () => {
  const ids = Object.keys(NPC_THROW_MIX);
  let mixed = 0;
  const seen = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w1 = createWorld(seed, null, { map: 'forest' });
    const w2 = createWorld(seed, null, { map: 'forest' });
    const inv = (w) => w.entities.filter((e) => e.kind === 'npc').map((e) => (e.inv ?? []).filter((s) => ids.includes(s.id)).map((s) => `${s.id}:${s.n}`).join(','));
    assert.deepEqual(inv(w1), inv(w2));
    for (const e of w1.entities.filter((x) => x.type === 'merc')) {
      const kinds = e.inv.filter((s) => ids.includes(s.id));
      assert.equal(kinds.reduce((n, s) => n + s.n, 0), 2);
      if (kinds.length > 1) mixed++;
      for (const k of kinds) seen.add(k.id);
    }
  }
  assert.ok(mixed > 0, '有傭兵同時帶兩種');
  assert.deepEqual([...seen].sort(), [...ids].sort(), '三種都看得到');
});

test('敵人丟投擲物：你躲在沙袋後面會丟汽油彈；閃光彈只在 11 格外丟（不會閃到自己）', () => {
  // 只帶汽油彈的傭兵，你躲在沙袋後面
  const world = arena([{ type: 'merc', x: 20.5, y: 20.5 }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  p.hp = p.maxHp = 1e9;
  for (const y of [19, 20, 21]) world.map.setBlock(11, y, B.BARRIER);
  n.inv = [Object.assign(makeItem(world, 'throw_molotov', 2), { n: 2 })];
  let threw = null;
  for (let i = 0; i < 60 * 8 && !threw; i++) {
    world.events.splice(0);
    step(world);
    threw = world.events.find((ev) => ev.type === 'throw' && ev.id === n.id)?.kind ?? null;
    if (n.flank) break;
  }
  assert.ok(threw === 'molotov' || n.flank, `丟了 ${threw}`);
  // 只帶閃光彈：你在 8 格（太近）不丟；在 12 格才丟，而且自己不會被閃到
  const blindTry = (dist, seed = 1) => {
    const w = arena([{ type: 'merc', x: 10.5 + dist, y: 20.5 }], undefined, seed);
    const q = w.entities.find((e) => e.kind === 'npc');
    w.player.hp = w.player.maxHp = 1e9;
    q.inv = [Object.assign(makeItem(w, 'throw_flash', 2), { n: 2 })];
    let kind = null;
    for (let i = 0; i < 60 * 10 && !kind; i++) {
      w.events.splice(0);
      step(w);
      kind = w.events.find((ev) => ev.type === 'throw' && ev.id === q.id)?.kind ?? null;
    }
    step(w, {}, Math.ceil(THROWABLES.throw_flash.fuse * 60) + 30);
    return { kind, selfBlind: q.blindT ?? 0 };
  };
  assert.equal(blindTry(8).kind, null, '太近不丟閃光彈');
  let thrown = 0;
  for (let k = 0; k < 10; k++) {
    const r = blindTry(12 + (k % 4) * 0.4, k + 1);
    if (r.kind === 'flash') {
      thrown++;
      assert.equal(r.selfBlind, 0, '丟的人沒被閃到');
    }
  }
  assert.ok(thrown > 0, '夠遠的時候會丟閃光彈');
});

test('火裡的敵人：牆角、兩團火中間也走得出來，出來之後會還手', () => {
  const corner = arena([{ type: 'scav', x: 21.4, y: 21.4 }], (map) => {
    for (let x = 10; x < 30; x++) map.setBlock(x, 20, B.WALL);
    for (let y = 10; y < 30; y++) map.setBlock(20, y, B.WALL);
  });
  const npc = corner.entities.find((e) => e.kind === 'npc');
  npc.angle = Math.PI * 1.25;
  npc.hp = 80;
  fireAt(corner, 22.3, 21.4, corner.player.id);
  step(corner, {}, 60 * 9);
  assert.ok(!npc.dead, '沒有被燒死在牆角');
  // 兩團火排成一直線、敵人在中間
  const two = arena([{ type: 'scav', x: 30.5, y: 20.5 }]);
  const m = two.entities.find((e) => e.kind === 'npc');
  m.hp = 80;
  fireAt(two, 28.5, 20.5, two.player.id);
  fireAt(two, 32.5, 20.5, two.player.id);
  step(two, {}, 60 * 3);
  const out = !two.fires.some((f) => Math.hypot(m.x - f.x, m.y - f.y) <= f.radius);
  assert.ok(out, `走出火外（${m.x.toFixed(2)}, ${m.y.toFixed(2)}）`);
});

test('火裡的敵人：唯一的出口是關著的門也會開門出來；尋路只算走得到的地方', () => {
  // 小房間（裡面 2×3），整個在火裡，東邊一扇關著的門
  const world = arena([{ type: 'scav', x: 21.5, y: 20.5 }], (map) => {
    for (let x = 20; x <= 23; x++) {
      map.setBlock(x, 18, B.WALL);
      map.setBlock(x, 22, B.WALL);
    }
    for (let y = 18; y <= 22; y++) {
      map.setBlock(20, y, B.WALL);
      map.setBlock(23, y, B.WALL);
    }
    map.setBlock(23, 20, B.DOOR);
  });
  const npc = world.entities.find((e) => e.kind === 'npc');
  npc.hp = 80;
  fireAt(world, 21.5, 20.5, world.player.id);
  step(world, {}, 60 * 3);
  assert.ok(!npc.dead);
  assert.notEqual(world.map.getBlock(23, 20), B.DOOR, '門開了');
  assert.ok(!world.fires.some((f) => Math.hypot(npc.x - f.x, npc.y - f.y) <= f.radius), `走出火外（${npc.x.toFixed(2)}, ${npc.y.toFixed(2)}）`);
  // 直線最近的格子被牆圍起來走不到：找走得到的；全部都走不到就是 null
  const map = new GameMap(30, 30);
  for (let x = 13; x <= 17; x++) {
    map.setBlock(x, 6, B.WALL);
    map.setBlock(x, 10, B.WALL);
  }
  for (let y = 6; y <= 10; y++) {
    map.setBlock(13, y, B.WALL);
    map.setBlock(17, y, B.WALL);
  }
  const sealed = (x, y) => x > 13 && x < 17 && y > 6 && y < 10;
  const path = findNearest(map, 15, 12, (x, y) => sealed(x, y) || (x === 15 && y === 20));
  assert.deepEqual(path.at(-1), [15.5, 20.5]);
  assert.equal(findNearest(map, 15, 12, sealed), null);
});

test('敵人隔著窗戶看得到你：閃光彈丟不過窗戶，不會丟在自己腳邊閃到自己', () => {
  let tried = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const world = arena([{ type: 'merc', x: 26.5, y: 20.5 }], (map) => {
      for (let y = 0; y < 40; y++) map.setBlock(24, y, B.WINDOW);
    }, seed);
    const p = world.player;
    p.x = p.px = 14.5;
    p.hp = p.maxHp = 1e9;
    const n = world.entities.find((e) => e.kind === 'npc');
    n.inv = [Object.assign(makeItem(world, 'throw_flash', 2), { n: 2 })];
    for (let i = 0; i < 60 * 6; i++) {
      world.events.splice(0);
      step(world);
      assert.ok(!world.events.some((ev) => ev.type === 'throw' && ev.id === n.id), `種子 ${seed} 丟了`);
      if (n.flashTried) tried++;
    }
    assert.equal(n.blindT ?? 0, 0);
    assert.equal(n.inv[0].n, 2, '沒丟掉');
  }
  assert.ok(tried > 0, '有考慮要丟');
});

test('敵人身上的投擲物：固定位置的傭兵、Boss，每一局帶的種類也不一樣', () => {
  const ids = Object.keys(NPC_THROW_MIX);
  const kits = new Map();
  for (let seed = 1; seed <= 12; seed++) {
    const w = createWorld(seed, null, { map: 'forest' });
    for (const e of w.entities) {
      if (e.kind !== 'npc' || e.type === 'scav' || !e.inv || ENEMIES[e.type].kit) continue; // 野獸沒有；狙擊手帶的是固定的（kit，0.56）
      const key = `${e.type}@${Math.round(e.x)},${Math.round(e.y)}`;
      const kit = e.inv.filter((s) => ids.includes(s.id)).map((s) => `${s.id}:${s.n}`).sort().join(',');
      if (!kits.has(key)) kits.set(key, new Set());
      kits.get(key).add(kit);
    }
  }
  const varied = [...kits.values()].filter((k) => k.size > 1).length;
  assert.ok(varied > kits.size / 2, `${varied}/${kits.size} 個位置每局不一樣`);
});

test('合作：被火燒倒地的那一下不會再著火（不會跳「身上著火了」蓋掉倒地提示）', () => {
  const world = arena();
  const p = world.player;
  addPlayer(world, { name: 'B', spawn: { x: 40.5, y: 35.5 } });
  world.coop = true;
  p.hp = 4;
  fireAt(world, p.x, p.y, -1, { tick: 0.99 });
  world.events.splice(0);
  step(world, {}, 2);
  const mine = world.events.filter((ev) => ev.id === p.id).map((ev) => ev.type);
  assert.ok(p.downed, '倒地');
  assert.ok(mine.includes('downed'));
  assert.ok(!mine.includes('burnStart'), mine.join(','));
  assert.equal(p.burn, null);
});
