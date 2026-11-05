import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, CITY_W, MAIN_W } from '../src/sim/mapgen_city.js';
import { createWorld } from '../src/sim/world.js';
import { B, F, CONTAINER_KIND, BLOCK_INFO } from '../src/sim/tiles.js';
import { CITY_SPAWNS, CITY_EXTRACTS } from '../src/data/raid_city.js';
import { MAPS, mapDef } from '../src/data/maps.js';
import { ITEMS } from '../src/data/items.js';
import { extractDefs, raidTime } from '../src/sim/raid.js';
import { inSewer } from '../src/sim/zones.js';
import { GameHost } from '../src/net/host.js';
import { createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

// 第三張地圖：市區（大樓這一版只有外殼，還進不去）

// 走得到的地方（大門、樓梯兩邊算連在一起：按 E 就過去了）
function reach(map, sx, sy, portals = [], keys = true) {
  const pass = (x, y) => map.inBounds(x, y) && (!map.isSolid(x, y) || map.getBlock(x, y) === B.DOOR || (keys && map.getBlock(x, y) === B.LOCKED));
  const seen = new Uint8Array(map.w * map.h);
  const flood = (fx, fy) => {
    const q = [[fx, fy]];
    seen[fy * map.w + fx] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!pass(nx, ny) || seen[ny * map.w + nx]) continue;
        seen[ny * map.w + nx] = 1;
        q.push([nx, ny]);
      }
    }
  };
  assert.ok(pass(Math.floor(sx), Math.floor(sy)), `起點 (${sx},${sy}) 在牆裡`);
  flood(Math.floor(sx), Math.floor(sy));
  for (let more = true; more; ) {
    more = false;
    for (const p of portals) {
      const q = portals[p.link];
      const [ax, ay, bx, by] = [Math.floor(p.ax), Math.floor(p.ay), Math.floor(q.ax), Math.floor(q.ay)];
      if (seen[ay * map.w + ax] && !seen[by * map.w + bx]) {
        assert.ok(pass(bx, by), `傳送點 ${q.id} 的出口 (${bx},${by}) 在牆裡`);
        flood(bx, by);
        more = true;
      }
    }
  }
  return (x, y) => seen[Math.floor(y) * map.w + Math.floor(x)] === 1;
}
// 在外面的哪裡（大樓的室內換成那棟大樓的大門外面）
const outside = (g, x, y) => {
  const z = (g.zones ?? []).find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  return z ? z.anchor : { x, y };
};

test('市區：註冊在地圖清單裡，主地圖 220 × 220（東邊另外一塊是大樓的室內）', () => {
  assert.equal(mapDef('city').name, MAPS.city.name);
  assert.equal(MAPS.city.w, MAIN_W);
  const g = generateCity(7331);
  assert.equal(g.map.w, CITY_W);
  assert.equal(g.map.h, 220);
  assert.equal(BLOCK_INFO[B.ROOF].solid && BLOCK_INFO[B.ROOF].opaque && BLOCK_INFO[B.ROOF].bulletproof, true, '大樓擋住一切');
  assert.ok(Object.values(F).includes(F.ASPHALT));
});

test('市區：每個出生點都走得到每一扇門、每個容器、每個撤離點和敵人', () => {
  for (const seed of [7331, 1, 2, 3, 99]) {
    const g = generateCity(seed);
    const { map } = g;
    for (const s of CITY_SPAWNS) {
      const seen = reach(map, s.x + 0.5, s.y + 0.5, g.portals);
      for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
          const b = map.getBlock(x, y);
          if (b === B.DOOR) assert.ok(seen(x, y), `種子 ${seed} ${s.id}：門 (${x},${y}) 走不到`);
          if (CONTAINER_KIND[b]) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen(x + dx, y + dy)), `種子 ${seed}：容器 (${x},${y}) 摸不到`);
        }
      }
      for (const e of CITY_EXTRACTS) assert.ok(seen(e.x, e.y), `種子 ${seed} ${s.id}：撤離點 ${e.id} 走不到`);
      for (const n of g.npcSpawns) assert.ok(seen(n.x, n.y), `種子 ${seed}：${n.type} (${n.x},${n.y}) 走不到`);
    }
  }
});

test('市區：出生點彼此至少 30 格、離撤離點至少 35 格；大樓的外殼都在地圖裡、互相不重疊', () => {
  for (let i = 0; i < CITY_SPAWNS.length; i++) {
    const a = CITY_SPAWNS[i];
    for (const b of CITY_SPAWNS.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 30, `${a.id} ${b.id}`);
  }
  const g = generateCity(7331);
  for (const a of CITY_SPAWNS) {
    for (const e of CITY_EXTRACTS) {
      const o = outside(g, e.x, e.y); // 屋頂的撤離點：照大樓的大門算
      assert.ok(Math.hypot(a.x - o.x, a.y - o.y) >= 35, `${a.id} 離 ${e.id} 太近`);
    }
  }
  assert.equal(g.shells.length, 6);
  for (const s of g.shells) {
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) assert.equal(g.map.getBlock(x, y), x === s.entrance.x && y === s.entrance.y ? B.ENTRANCE : B.ROOF, `${s.label} (${x},${y})`);
  }
});

test('市區的世界：撤離點、局時照這張地圖；箱子裡沒有 Boss 才有的東西；同一個種子一樣', () => {
  const a = createWorld(7331, null, { map: 'city' });
  const b = createWorld(7331, null, { map: 'city' });
  assert.equal(a.mapId, 'city');
  assert.equal(extractDefs(a), CITY_EXTRACTS);
  assert.equal(raidTime(a), MAPS.city.raidTime);
  for (const c of a.containers) for (const it of c.items) assert.ok(!ITEMS[it.id].special || it.id === 'key_sewer' || inSewer(a, c.x, c.y), it.id); // 0.57：保險箱偶爾有下水道鑰匙；0.59：下水道的箱子有下水道才有的素材、管鉗
  const sig = (w) => w.containers.map((c) => c.items.map((it) => it.id).join(',')).join('|') + w.entities.map((e) => `${e.type}@${e.x},${e.y}`).join('|');
  assert.equal(sig(a), sig(b));
  const types = {};
  for (const e of a.entities) if (e.kind === 'npc') types[e.type] = (types[e.type] ?? 0) + 1;
  assert.ok(types.scav >= 40 && types.merc >= 8, JSON.stringify(types));
});

test('連線：房主可以開市區', () => {
  const h = new GameHost({ seed: 5, code: '123456', map: 'city' });
  const inbox = [];
  const a = h.connect((t) => inbox.push(JSON.parse(t)), () => {});
  h.message(a, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' }));
  assert.equal(h.world.mapId, 'city');
  const w = inbox.find((m) => m.t === 'w');
  assert.equal(w.mapId, 'city');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  assert.equal(mirror.map.w, CITY_W);
  assert.deepEqual(Array.from(mirror.map.block), Array.from(h.world.map.block), '鏡像的地圖和房主一樣');
});

test('出生點附近沒有敵人：市區至少 24 格（看得到的距離＋閒晃的範圍），林場、礦場至少看得到的距離外', async () => {
  const { NPC } = await import('../src/config.js');
  const { generateMap } = await import('../src/sim/mapgen.js');
  const { generateMine } = await import('../src/sim/mapgen_mine.js');
  const { SPAWNS } = await import('../src/data/raid.js');
  const { MINE_SPAWNS } = await import('../src/data/raid_mine.js');
  const check = (gen, spawns, min, name) => {
    for (const seed of [1, 2, 3, 7331, 42, 99]) {
      const g = gen(seed);
      for (const n of g.npcSpawns) {
        const o = outside(g, n.x, n.y); // 大樓裡的敵人：照大樓的大門算（隔著大樓看不到、聽不到）
        for (const s of spawns) {
          const d = Math.hypot(o.x - (s.x + 0.5), o.y - (s.y + 0.5));
          assert.ok(d >= min, `${name} 種子 ${seed}：${n.type ?? 'scav'} (${n.x},${n.y}) 離 ${s.id} 只有 ${d.toFixed(1)} 格`);
        }
      }
    }
  };
  check(generateCity, CITY_SPAWNS, 24, '市區');
  check(generateMap, SPAWNS, NPC.visionRange, '林場');
  check(generateMine, MINE_SPAWNS, NPC.visionRange, '礦場');
});

test('市區的上鎖房間（軍械室、藥局、機房）：沒鑰匙進不去，鑰匙都有地方拿；三隻 Boss 帶著該帶的東西', async () => {
  const { ENEMIES } = await import('../src/data/enemies.js');
  const { STOCK_TABLE } = await import('../src/sim/trader.js');
  const g = generateCity(7331);
  assert.deepEqual(g.locks.map((l) => l.lock).sort(), ['armory', 'pharmacy', 'server']);
  const s0 = CITY_SPAWNS[0];
  const withKey = reach(g.map, s0.x + 0.5, s0.y + 0.5, g.portals);
  const noKey = reach(g.map, s0.x + 0.5, s0.y + 0.5, g.portals, false);
  for (const l of g.locks) {
    const inside = [[l.x + 1, l.y], [l.x - 1, l.y], [l.x, l.y + 1], [l.x, l.y - 1]].filter(([x, y]) => !g.map.isSolid(x, y));
    assert.ok(inside.some(([x, y]) => withKey(x, y)));
    assert.ok(inside.some(([x, y]) => !noKey(x, y)), `${l.lock} 沒鑰匙也進得去`);
  }
  const keyOf = (lock) => Object.values(ITEMS).find((d) => d.cat === 'key' && d.lock === lock).id;
  const dropsKey = (id) => g.npcSpawns.some((n) => (n.drops ?? []).some((d) => d.id === id)) || Object.values(ENEMIES).some((e) => (e.drops ?? []).some((d) => d.id === id));
  for (const lock of ['armory', 'pharmacy', 'server', 'subway']) assert.ok(dropsKey(keyOf(lock)), `${lock} 的鑰匙拿不到`);
  assert.ok(!STOCK_TABLE.some((t) => t.id === 'key_server'), '機房鑰匙商人不賣');
  const w = createWorld(7331, null, { map: 'city' });
  const one = (type) => w.entities.filter((e) => e.type === type);
  assert.equal(one('commander').length, 1);
  assert.equal(one('director').length, 1);
  assert.equal(one('mutant').length, 1);
  assert.equal(one('commander')[0].weapons[0].id, 'rifle_mil');
  assert.ok(one('commander')[0].carry.some((it) => it.id === 'key_server'));
  assert.ok(one('director')[0].carry.some((it) => it.id === 'key_pharmacy'));
  assert.ok(one('mutant')[0].carry.some((it) => it.id === 'key_subway'));
  // 都在大樓、隧道裡（各自的 zone）
  for (const t of ['commander', 'director', 'mutant']) {
    const e = one(t)[0];
    const o = outside(g, e.x, e.y);
    assert.ok(o.x !== e.x || o.y !== e.y, `${t} 在大樓、隧道裡`);
  }
  // 市區的傭兵 3～5 級甲，精英傭兵 5、6 級
  for (const e of one('merc')) assert.ok(e.armor && e.armor.cls >= 3 && e.armor.cls <= 5, `傭兵 ${e.armor?.cls}`);
  for (const e of one('elite')) assert.ok(e.armor && e.armor.cls >= 5, `精英 ${e.armor?.cls}`);
});

test('捷運：大廳的樓梯下到月台；隧道盡頭要捷運隧道鑰匙才能撤離', async () => {
  const { stepWorld, emptyInput } = await import('../src/sim/world.js');
  const { makeItem } = await import('../src/sim/inventory.js');
  const run = (withKey) => {
    const w = createWorld(7331, null, { map: 'city' });
    for (const e of w.entities) if (e.kind === 'npc') e.dead = true;
    const p = w.player;
    const e6 = CITY_EXTRACTS.find((e) => e.id === 'E6');
    if (withKey) p.inv.push(makeItem(w, 'key_subway'));
    p.x = p.px = e6.x;
    p.y = p.py = e6.y;
    for (let i = 0; i < 60 * 10 && !p.result; i++) stepWorld(w, emptyInput());
    return p;
  };
  assert.equal(run(false).result, null);
  assert.equal(run(true).result?.extractId, 'E6');
  const g = generateCity(7331);
  const top = g.portals.find((p) => p.zone === 0 && p.kind === 'stairs');
  assert.ok(top, '捷運站大廳有樓梯');
  const z = g.zones[g.portals[top.link].zone - 1];
  assert.equal(z.building, 'subway');
});
