import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { B } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';
import { findInteractable } from '../src/sim/containers.js';
import { ITEMS, KEYS } from '../src/data/items.js';
import { STOCK_TABLE } from '../src/sim/trader.js';
import { DEFAULT_SEED } from '../src/config.js';

let shared = null;
const world0 = () => (shared ??= createWorld(DEFAULT_SEED));

// 站到某一扇上鎖的門外面、面向門
function standAt(world, lock) {
  const tile = [...world.locks].find(([, l]) => l === lock)[0];
  const x = tile % world.map.w;
  const y = Math.floor(tile / world.map.w);
  const p = world.player;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (world.map.isSolid(x + dx, y + dy)) continue;
    p.x = p.px = x + dx + 0.5;
    p.y = p.py = y + dy + 0.5;
    p.angle = Math.atan2(-dy, -dx);
    break;
  }
  // 附近的敵人先拿開，不要干擾
  for (const e of world.entities) if (e.kind === 'npc' && Math.hypot(e.x - p.x, e.y - p.y) < 40) e.dead = true;
  return { x, y, p };
}

const press = (world) => {
  stepWorld(world, { ...emptyInput(), interactPressed: true, aimX: NaN, aimY: NaN });
};

test('沒有鑰匙打不開，會告訴你要哪一把', () => {
  const world = createWorld(DEFAULT_SEED);
  const { x, y, p } = standAt(world, 'radar');
  const t = findInteractable(world, p);
  assert.equal(t.kind, 'locked');
  assert.equal(t.key, null);
  world.events.length = 0;
  press(world);
  assert.equal(world.map.getBlock(x, y), B.LOCKED);
  assert.ok(world.events.some((e) => e.type === 'notice' && e.text.includes(KEYS.key_radar.name)));
});

test('有鑰匙按 E 就打開，之後是一般的門；鑰匙用一次就沒了（0.51）', () => {
  const world = createWorld(DEFAULT_SEED);
  const { x, y, p } = standAt(world, 'radar');
  p.inv.push(makeItem(world, 'key_radar'));
  const t = findInteractable(world, p);
  assert.equal(t.key, 'key_radar');
  press(world);
  assert.equal(world.map.getBlock(x, y), B.DOOR_OPEN);
  assert.ok(!p.inv.some((it) => it.id === 'key_radar'), '鑰匙用掉了');
  assert.ok(world.events.some((e) => e.type === 'notice' && e.text.includes('用掉了')));
});

test('拿錯鑰匙打不開', () => {
  const world = createWorld(DEFAULT_SEED);
  const { x, y, p } = standAt(world, 'bunker');
  p.inv.push(makeItem(world, 'key_radar'));
  press(world);
  assert.equal(world.map.getBlock(x, y), B.LOCKED);
});

test('上鎖的房間裡有保險箱或武器箱', () => {
  const world = world0();
  for (const lock of ['radar', 'bunker', 'sanatorium', 'shrine']) {
    const tile = [...world.locks].find(([, l]) => l === lock)[0];
    const x = tile % world.map.w;
    const y = Math.floor(tile / world.map.w);
    let good = 0;
    for (const c of world.containers) {
      if ((c.kind === 'safe' || c.kind === 'gunbox') && Math.hypot(c.x - x, c.y - y) < 5) good++;
    }
    assert.ok(good >= 1, `${lock} 的房間沒有好箱子`);
  }
});

test('祠主一定帶著偏殿的鑰匙；其他鑰匙可以跟商人買（不一定有貨）', () => {
  const world = world0();
  const boss = world.entities.find((e) => e.type === 'boss');
  assert.ok(boss.carry.some((it) => it.id === 'key_shrine'));
  for (const id of ['key_radar', 'key_bunker', 'key_sanatorium']) {
    const s = STOCK_TABLE.find((t) => t.id === id);
    assert.ok(s && s.chance < 1);
  }
  assert.ok(!STOCK_TABLE.some((t) => t.id === 'key_shrine'));
  for (const id of Object.keys(KEYS)) assert.equal(ITEMS[id].special, true, '鑰匙不會出現在箱子裡');
});
