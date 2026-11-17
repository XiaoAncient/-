import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMine } from '../src/sim/mapgen_mine.js';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B, CONTAINER_KIND } from '../src/sim/tiles.js';
import { MINE_SPAWNS, MINE_EXTRACTS } from '../src/data/raid_mine.js';
import { MAPS, MAP_IDS, mapDef, cleanMapId } from '../src/data/maps.js';
import { ENEMIES } from '../src/data/enemies.js';
import { ITEMS } from '../src/data/items.js';
import { makeItem } from '../src/sim/inventory.js';
import { extractDefs, raidTime } from '../src/sim/raid.js';
import { GameHost } from '../src/net/host.js';
import { createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

function reach(map, sx, sy, keys = true) {
  const pass = (x, y) => map.inBounds(x, y) && (!map.isSolid(x, y) || map.getBlock(x, y) === B.DOOR || (keys && map.getBlock(x, y) === B.LOCKED));
  const seen = new Uint8Array(map.w * map.h);
  const q = [[Math.floor(sx), Math.floor(sy)]];
  assert.ok(pass(...q[0]), `起點 (${sx},${sy}) 在牆裡`);
  seen[q[0][1] * map.w + q[0][0]] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!pass(nx, ny) || seen[ny * map.w + nx]) continue;
      seen[ny * map.w + nx] = 1;
      q.push([nx, ny]);
    }
  }
  return (x, y) => seen[Math.floor(y) * map.w + Math.floor(x)] === 1;
}

test('地圖清單：三張一般的地圖＋殭屍模式的療養院＋搶劫模式的銀樓、銀行、百貨公司、公司大樓、運鈔車、警察局＋火車模式的林場站，不認得的 id 當成霧嵐林場', () => {
  assert.deepEqual(Object.keys(MAPS), ['forest', 'mine', 'city', 'asylum', 'heist_jewelry', 'heist_bank', 'heist_mall', 'heist_tower', 'heist_truck', 'heist_police', 'train_station']);
  assert.deepEqual(MAP_IDS, ['forest', 'mine', 'city']); // 出發、輪流、地圖桌不含殭屍模式、搶劫模式
  assert.equal(mapDef('mine').name, '黑石礦場');
  assert.equal(cleanMapId('__proto__'), 'forest');
  assert.equal(cleanMapId(5), 'forest');
});

test('黑石礦場：每個出生點都走得到每一扇門、每個容器、每個撤離點和敵人', () => {
  for (const seed of [7331, 1, 2, 3, 99]) {
    const g = generateMine(seed);
    const { map } = g;
    assert.equal(map.w, 200);
    for (const s of MINE_SPAWNS) {
      const seen = reach(map, s.x + 0.5, s.y + 0.5);
      for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
          const b = map.getBlock(x, y);
          if (b === B.DOOR) assert.ok(seen(x, y), `種子 ${seed} ${s.id}：門 (${x},${y}) 走不到`);
          if (CONTAINER_KIND[b]) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen(x + dx, y + dy)), `種子 ${seed}：容器 (${x},${y}) 摸不到`);
        }
      }
      for (const e of MINE_EXTRACTS) assert.ok(seen(e.x, e.y), `種子 ${seed} ${s.id}：撤離點 ${e.id} 走不到`);
      for (const n of g.npcSpawns) assert.ok(seen(n.x, n.y), `種子 ${seed}：${n.type} (${n.x},${n.y}) 走不到`);
    }
  }
});

test('黑石礦場：出生點彼此至少 30 格、離撤離點至少 35 格', () => {
  for (let i = 0; i < MINE_SPAWNS.length; i++) {
    const a = MINE_SPAWNS[i];
    for (const b of MINE_SPAWNS.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 30, `${a.id} ${b.id}`);
    for (const e of MINE_EXTRACTS) assert.ok(Math.hypot(a.x - e.x, a.y - e.y) >= 35, `${a.id} 離 ${e.id} 太近`);
  }
});

test('黑石礦場：兩間上鎖的房間（工頭辦公室、火藥庫），沒鑰匙進不去，鑰匙都有地方拿', () => {
  const g = generateMine(7331);
  assert.deepEqual(g.locks.map((l) => l.lock).sort(), ['magazine', 'office']);
  const withKey = reach(g.map, g.spawn.x, g.spawn.y);
  const noKey = reach(g.map, g.spawn.x, g.spawn.y, false);
  for (const l of g.locks) {
    const inside = [[l.x + 1, l.y], [l.x - 1, l.y], [l.x, l.y + 1], [l.x, l.y - 1]].filter(([x, y]) => !g.map.isSolid(x, y));
    assert.ok(inside.some(([x, y]) => withKey(x, y)));
    assert.ok(inside.some(([x, y]) => !noKey(x, y)), `${l.lock} 沒鑰匙也進得去`);
  }
  assert.ok(ENEMIES.foreman.drops.some((d) => d.id === 'key_office' && d.chance === 1));
  assert.ok(g.npcSpawns.some((n) => (n.drops ?? []).some((d) => d.id === 'key_magazine')));
  assert.ok(g.npcSpawns.some((n) => (n.drops ?? []).some((d) => d.id === 'key_tunnel')));
});

test('黑石礦場的世界：Boss 工頭、巨熊、坑道裡的霧屍；撤離點、局時照這張地圖', () => {
  const world = createWorld(7331, null, { map: 'mine' });
  assert.equal(world.mapId, 'mine');
  assert.equal(extractDefs(world), MINE_EXTRACTS);
  assert.equal(raidTime(world), MAPS.mine.raidTime);
  const types = {};
  for (const e of world.entities) if (e.kind === 'npc') types[e.type] = (types[e.type] ?? 0) + 1;
  assert.equal(types.foreman, 1);
  assert.equal(types.bear, 1);
  assert.ok(types.zombie >= 10);
  const foreman = world.entities.find((e) => e.type === 'foreman');
  assert.equal(foreman.weapons[0].id, 'shotgun_foreman');
  assert.ok(foreman.carry.some((it) => it.id === 'key_office'));
  const bear = world.entities.find((e) => e.type === 'bear');
  assert.ok(bear.carry.some((it) => it.id === 'loot_bearbile'));
  // 箱子裡搜不到 Boss 才有的東西
  for (const c of world.containers) for (const it of c.items) assert.ok(!ITEMS[it.id].special, it.id);
});

test('坑道閘門：要帶著坑道閘門鑰匙才能撤離', () => {
  const run = (withKey) => {
    const world = createWorld(7331, null, { map: 'mine' });
    const p = world.player;
    const e4 = MINE_EXTRACTS.find((e) => e.type === 'key');
    for (const e of world.entities) if (e.kind === 'npc') e.dead = true; // 敵人先拿開
    if (withKey) p.inv.push(makeItem(world, 'key_tunnel'));
    p.x = p.px = e4.x + 0.5;
    p.y = p.py = e4.y + 0.5;
    for (let i = 0; i < 60 * 10 && !p.result; i++) stepWorld(world, emptyInput());
    return { p, world };
  };
  const a = run(false);
  assert.equal(a.p.result, null);
  assert.ok(a.world.events.some((ev) => ev.type === 'notice' && ev.text.includes('坑道閘門鑰匙')), '提醒要鑰匙');
  const b = run(true);
  assert.ok(b.p.result && b.p.result.extracted);
  assert.equal(b.p.result.extractId, 'E4');
});

test('巨熊衝撞：撞到人很痛；往旁邊閃開牠會撞牆暈一下（暈的時候硬皮沒有用）', () => {
  // 開闊的場地：熊在東邊 10 格
  const map = new GameMap(60, 30);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: [{ type: 'bear', x: 20.5, y: 15.5, angle: Math.PI }] });
  const p = world.player;
  const bear = world.entities.find((e) => e.type === 'bear');
  bear.targetId = p.id;
  bear.state = 'hunt';
  bear.lastSeen = { x: p.x, y: p.y };
  let charged = false;
  for (let i = 0; i < 60 * 3 && p.hp === p.maxHp; i++) {
    stepWorld(world, emptyInput());
    if (bear.charge) charged = true;
  }
  assert.ok(charged, '有衝撞');
  assert.ok(p.hp <= p.maxHp - ENEMIES.bear.charge.damage + 1, `被撞到（剩 ${p.hp}）`);

  // 背後是牆：準備衝的時候往旁邊閃開，牠撞上牆
  const map2 = new GameMap(60, 30);
  for (let y = 0; y < 30; y++) map2.setBlock(6, y, B.WALL);
  const w2 = createWorld(1, { map: map2, spawn: { x: 8.5, y: 15.5 }, npcSpawns: [{ type: 'bear', x: 15.5, y: 15.5, angle: Math.PI }] });
  const q = w2.player;
  const b2 = w2.entities.find((e) => e.type === 'bear');
  b2.targetId = q.id;
  b2.state = 'hunt';
  b2.lastSeen = { x: q.x, y: q.y };
  let stunned = false;
  for (let i = 0; i < 60 * 4 && !stunned; i++) {
    // 牠一鎖定方向開始衝，就往北閃
    const dodge = b2.charge && b2.charge.phase === 'run' ? -1 : 0;
    stepWorld(w2, { ...emptyInput(), moveY: dodge, sprint: dodge !== 0 });
    if (b2.charge && b2.charge.phase === 'stun') stunned = true;
  }
  assert.ok(stunned, '撞牆暈了');
  assert.equal(b2.hide, 0, '暈的時候硬皮沒有用');
});

test('連線：房主開黑石礦場，加入的人的鏡像世界也是黑石礦場；輪流模式每一局換一張', () => {
  const h = new GameHost({ seed: 77, code: '123456', map: 'mine' });
  assert.equal(h.world.mapId, 'mine');
  const inbox = [];
  const sess = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  const w = inbox.find((m) => m.t === 'w');
  assert.equal(w.mapId, 'mine');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  assert.equal(mirror.mapId, 'mine');
  assert.equal(mirror.map.w, 200);
  // 查詢：看得到是哪張地圖
  const info = [];
  const s2 = h.connect((t) => info.push(JSON.parse(t)), () => {});
  h.message(s2, JSON.stringify({ t: 'info', v: GAME_VERSION, code: '123456' }));
  assert.equal(info[0].map, 'mine');
  assert.equal(info[0].mapName, '黑石礦場');

  const r = new GameHost({ seed: 5, code: '123456', map: 'rotate' });
  assert.equal(r.world.mapId, 'forest');
  r.newRaid(6);
  assert.equal(r.world.mapId, 'mine');
  r.newRaid(7);
  assert.equal(r.world.mapId, 'city');
  r.newRaid(8);
  assert.equal(r.world.mapId, 'forest');
  // 亂給的地圖：霧嵐林場
  assert.equal(new GameHost({ seed: 5, code: '123456', map: { x: 1 } }).world.mapId, 'forest');
});
