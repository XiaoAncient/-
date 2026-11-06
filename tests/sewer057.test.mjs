import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput, addPlayer } from '../src/sim/world.js';
import { inSewer, zoneOf } from '../src/sim/zones.js';
import { nextPortal, portalLocked } from '../src/sim/portals.js';
import { makeItem } from '../src/sim/inventory.js';
import { B } from '../src/sim/tiles.js';
import { ITEMS, RARITY_ORDER } from '../src/data/items.js';
import { CITY_EXTRACTS, SEWER_ORIGIN } from '../src/data/raid_city.js';
import { SEWER_EXIT } from '../src/sim/mapgen_sewer.js';
import { generateCity, CITY_W } from '../src/sim/mapgen_city.js';
import { STOCK_TABLE } from '../src/sim/trader.js';

// 0.57：城市下水道（市區的地下）。街上的人孔蓋要下水道鑰匙，裡面很暗、箱子比較好，排水口可以撤離（有菁英傭兵守著）

const sewerZone = (w) => w.zones.findIndex((z) => z.building === 'sewer') + 1;
const face = (p, q) => {
  p.x = p.px = q.ax;
  p.y = p.py = q.ay;
  p.angle = Math.atan2(q.y + 0.5 - p.y, q.x + 0.5 - p.x);
};
const press = (w, p) => {
  stepWorldMulti(w, new Map([[p.id, { ...emptyInput(), interactPressed: true }]]));
  const n = w.events.filter((e) => e.type === 'notice' && e.id === p.id).map((e) => e.text);
  w.events.length = 0;
  return n;
};
const wait = (w, sec) => {
  for (let i = 0; i < 60 * sec; i++) stepWorld(w, emptyInput());
};

test('市區有城市下水道：三個鎖著的人孔蓋接三個爬梯；爬梯、撤離點、每個箱子都走得到；排水口有菁英傭兵', () => {
  for (const seed of [1, 2, 7, 12345]) {
    const g = generateCity(seed);
    assert.equal(g.map.w, CITY_W);
    const w = createWorld(seed, null, { map: 'city' });
    const m = w.map;
    const sz = sewerZone(w);
    assert.ok(sz > 0);
    const out = w.portals.filter((p) => p.kind === 'manhole' && p.zone === 0);
    const inn = w.portals.filter((p) => p.kind === 'manhole' && p.zone === sz);
    assert.equal(out.length, 3);
    assert.equal(inn.length, 3);
    for (const p of out) {
      assert.equal(m.getBlock(p.x, p.y), B.MANHOLE_LOCKED, '開局是鎖著的');
      assert.equal(w.portals[p.link].zone, sz);
      assert.ok(!m.isSolid(Math.floor(p.ax), Math.floor(p.ay)), '人孔蓋旁邊站得住');
    }
    // 從第一個爬梯走得到的地方
    const seen = new Uint8Array(m.w * m.h);
    const q = [[Math.floor(inn[0].ax), Math.floor(inn[0].ay)]];
    seen[q[0][1] * m.w + q[0][0]] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (seen[ny * m.w + nx] || !inSewer(w, nx + 0.5, ny + 0.5) || (m.isSolid(nx, ny) && m.getBlock(nx, ny) !== B.DOOR)) continue;
        seen[ny * m.w + nx] = 1;
        q.push([nx, ny]);
      }
    }
    const reach = (x, y) => seen[Math.floor(y) * m.w + Math.floor(x)] === 1;
    for (const p of inn) assert.ok(reach(p.ax, p.ay), `種子 ${seed}：爬梯走得到`);
    const e7 = w.mapDef.extracts.find((e) => e.id === 'E7');
    assert.ok(reach(e7.x, e7.y), `種子 ${seed}：排水口走得到`);
    const conts = w.containers.filter((c) => inSewer(w, c.x, c.y));
    assert.ok(conts.length >= 25, `種子 ${seed}：下水道有 ${conts.length} 個箱子`);
    for (const c of conts) {
      const tx = Math.floor(c.x);
      const ty = Math.floor(c.y);
      assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(ty + dy) * m.w + tx + dx]), `種子 ${seed}：箱子 (${tx}, ${ty}) 拿得到`);
    }
    const elites = w.entities.filter((e) => e.type === 'elite' && inSewer(w, e.x, e.y));
    assert.ok(elites.length >= 4 && elites.filter((e) => Math.hypot(e.x - e7.x, e.y - e7.y) < 10).length >= 2, '排水口有菁英傭兵守著');
  }
  // 排水口的位置：資料和地圖產生的一樣
  const e7 = CITY_EXTRACTS.find((e) => e.id === 'E7');
  assert.deepEqual([e7.x, e7.y], [SEWER_ORIGIN.x + SEWER_EXIT.x + 0.5, SEWER_ORIGIN.y + SEWER_EXIT.y + 0.5]);
});

test('下水道鑰匙：沒有下不去；有就打開人孔蓋下去（鑰匙用掉），之後這一局大家都不用鑰匙；從下面推得開鎖著的；敵人不會走鎖著的人孔', () => {
  const w = createWorld(7, null, { map: 'city' });
  const p = w.player;
  p.hp = p.maxHp = 1e9;
  const sz = sewerZone(w);
  const hole = w.portals.find((q) => q.kind === 'manhole' && q.zone === 0);
  assert.equal(nextPortal(w, 0, sz), null, '鎖著：敵人找不到路下去');
  face(p, hole);
  assert.deepEqual(press(w, p), ['人孔蓋鎖住了，要「下水道鑰匙」']);
  assert.ok(!inSewer(w, p.x, p.y));
  p.inv.push(makeItem(w, 'key_sewer', 1));
  wait(w, 1);
  face(p, hole);
  press(w, p);
  assert.ok(inSewer(w, p.x, p.y), '下去了');
  assert.ok(!p.inv.some((i) => i.id === 'key_sewer'), '鑰匙用掉了');
  assert.equal(w.map.getBlock(hole.x, hole.y), B.MANHOLE);
  assert.ok(w.map.changes.length > 0, '地圖的改動（連線的人也看得到人孔蓋開了）');
  assert.ok(nextPortal(w, 0, sz), '打開之後敵人也走得過去');
  const b = addPlayer(w, { name: 'B', spawn: { x: hole.ax, y: hole.ay } });
  face(b, hole);
  press(w, b);
  assert.ok(inSewer(w, b.x, b.y), '別人不用鑰匙');
  // 從下面爬上另一個鎖著的人孔：推得開
  const other = w.portals.find((q) => q.kind === 'manhole' && q.zone === sz && portalLocked(w, q));
  wait(w, 1);
  face(p, other);
  press(w, p);
  assert.equal(zoneOf(w, p.x, p.y), 0, '爬上去了');
  assert.ok(!portalLocked(w, other));
});

test('鑰匙從哪裡來：傭兵指揮官一定有；市區地上的保險箱大約 3%（下水道裡的沒有）；商人不賣', () => {
  let safes = 0;
  let keys = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const w = createWorld(seed, null, { map: 'city' });
    assert.ok(w.entities.find((e) => e.type === 'commander').carry.some((i) => i.id === 'key_sewer'));
    for (const c of w.containers) {
      if (c.kind !== 'safe') continue;
      const has = c.items.some((i) => i.id === 'key_sewer');
      if (inSewer(w, c.x, c.y)) assert.ok(!has, '下水道裡的保險箱沒有');
      else {
        safes++;
        if (has) keys++;
      }
    }
  }
  assert.ok(keys > 0 && keys / safes < 0.07, `地上的保險箱 ${keys}/${safes}`);
  assert.ok(!STOCK_TABLE.some((s) => s.id === 'key_sewer'), '商人不賣');
  for (const map of ['forest', 'mine']) assert.ok(!createWorld(3, null, { map }).containers.some((c) => c.items.some((i) => i.id === 'key_sewer')), `${map} 沒有`);
});

test('下水道的箱子比地上的好、比較多、很少是空的', () => {
  const rank = (id) => RARITY_ORDER.indexOf(ITEMS[id].rarity);
  const stat = { sewer: { n: 0, items: 0, empty: 0, rank: 0 }, city: { n: 0, items: 0, empty: 0, rank: 0 } };
  for (let seed = 1; seed <= 6; seed++) {
    const w = createWorld(seed, null, { map: 'city' });
    for (const c of w.containers) {
      if (c.tile === undefined || !['crate', 'cabinet', 'medbox', 'gunbox'].includes(c.kind)) continue;
      const s = stat[inSewer(w, c.x, c.y) ? 'sewer' : 'city'];
      s.n++;
      if (!c.items.length) s.empty++;
      s.items += c.items.length;
      for (const it of c.items) s.rank += rank(it.id);
    }
  }
  const avg = (s) => s.rank / s.items;
  assert.ok(avg(stat.sewer) > avg(stat.city) + 0.6, `平均稀有度：下水道 ${avg(stat.sewer).toFixed(2)}、地上 ${avg(stat.city).toFixed(2)}`);
  assert.ok(stat.sewer.items / stat.sewer.n > stat.city.items / stat.city.n, '比較多');
  assert.ok(stat.sewer.empty / stat.sewer.n < stat.city.empty / stat.city.n, '比較少空的');
});

test('從下水道的排水口撤離（0.60 起要先拉電閘：見 power060）', async () => {
  const { powerOn } = await import('../src/sim/power.js');
  const w = createWorld(7, null, { map: 'city' });
  const p = w.player;
  p.hp = p.maxHp = 1e9;
  for (const e of w.entities) if (e.kind === 'npc') e.frozen = true;
  const e7 = w.mapDef.extracts.find((e) => e.id === 'E7');
  p.x = p.px = e7.x;
  p.y = p.py = e7.y;
  for (let i = 0; i < 60 * 12; i++) stepWorld(w, emptyInput());
  assert.ok(!p.result, '沒有電撤離不了');
  powerOn(w);
  for (let i = 0; i < 60 * 15 && !w.player.result; i++) stepWorld(w, emptyInput());
  assert.equal(w.player?.result?.extractId ?? p.result?.extractId, 'E7');
});

test('審查後：下水道裡的聲音只從附近、打開的人孔傳上去（照距離變小）；鎖著的人孔蓋不傳', async () => {
  const { emitNoise } = await import('../src/sim/noise.js');
  const w = createWorld(7, null, { map: 'city' });
  const sz = sewerZone(w);
  const inn = w.portals.filter((p) => p.kind === 'manhole' && p.zone === sz);
  const street = (n) => n.echo && n.zone === 0;
  // 鎖著：爬梯旁邊開槍，街上也聽不到
  w.noises.length = 0;
  emitNoise(w, inn[0].ax + 2, inn[0].ay, 60, 'gun', -1);
  assert.equal(w.noises.filter(street).length, 0, '鎖著的人孔蓋不傳');
  // 打開第一個：爬梯旁邊開槍傳上去（變小），很遠的地方開槍傳不到
  w.map.setBlock(w.portals[inn[0].link].x, w.portals[inn[0].link].y, B.MANHOLE);
  w.noises.length = 0;
  emitNoise(w, inn[0].ax + 2, inn[0].ay, 60, 'gun', -1);
  const up = w.noises.filter(street);
  assert.equal(up.length, 1);
  assert.ok(Math.abs(up[0].x - w.portals[inn[0].link].ax) < 0.01 && up[0].radius < 30, '從那個人孔傳上去、小一半以上');
  w.noises.length = 0;
  const e7 = w.mapDef.extracts.find((e) => e.id === 'E7');
  emitNoise(w, e7.x, e7.y, 60, 'gun', -1);
  assert.equal(w.noises.filter(street).length, 0, '排水口離打開的人孔很遠：街上聽不到');
});
