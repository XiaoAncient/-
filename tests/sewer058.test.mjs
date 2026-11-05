import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { applyDamage } from '../src/sim/combat.js';
import { inSewer, zoneOf } from '../src/sim/zones.js';
import { B } from '../src/sim/tiles.js';
import { WEAPONS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';

// 0.58：城市下水道的怪物和 Boss。沒有眼睛只靠聽、跑得快、皮有 3 級甲程度、會攻擊傭兵（傭兵也會打牠們）、不會爬出人孔

const SEWER = ['sewerhunter', 'sewerpouncer', 'sewerlurker', 'sewerboss'];

function field(npcSpawns, w = 60, h = 30) {
  const map = new GameMap(w, h);
  // 左上角一間密室（把玩家藏起來）
  for (let x = 1; x < 7; x++) for (let y = 1; y < 7; y++) if (x === 1 || y === 1 || x === 6 || y === 6) map.setBlock(x, y, B.WALL);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns });
  world.player.hp = world.player.maxHp = 1e6;
  return { world, p: world.player };
}

test('下水道裡有盲獵者五群、撲擊者四隻、潛伏者四隻、汙水巨獸一隻；爬梯和排水口附近沒有；都是 3 級甲以上、沒有眼睛', () => {
  for (const def of SEWER.map((k) => ENEMIES[k])) {
    assert.ok(def.sewer && def.feral && def.vision <= 2 && def.hide >= 3, def.name);
    assert.ok(def.speed >= 5, `${def.name} 跑得快`);
  }
  assert.ok(ENEMIES.sewerboss.boss && ENEMIES.sewerboss.hp > Math.max(...Object.values(ENEMIES).filter((d) => d.beast && d.boss && !d.horde && d !== ENEMIES.sewerboss).map((d) => d.hp)), '最強的非人 Boss');
  for (const seed of [1, 7, 12345]) {
    const w = createWorld(seed, null, { map: 'city' });
    const count = {};
    for (const e of w.entities) if (e.feral) count[e.type] = (count[e.type] ?? 0) + 1;
    assert.deepEqual(count, { sewerhunter: 15, sewerpouncer: 4, sewerlurker: 4, sewerboss: 1 });
    const mons = w.entities.filter((e) => e.feral);
    assert.ok(mons.every((m) => inSewer(w, m.x, m.y)));
    const sz = w.zones.findIndex((z) => z.building === 'sewer') + 1;
    const ladders = w.portals.filter((q) => q.kind === 'manhole' && q.zone === sz);
    const e7 = w.mapDef.extracts.find((e) => e.id === 'E7');
    for (const m of mons) {
      assert.ok(ladders.every((l) => Math.hypot(l.ax - m.x, l.ay - m.y) > 10), `種子 ${seed}：${m.name} 離爬梯太近`);
      assert.ok(Math.hypot(e7.x - m.x, e7.y - m.y) > 25, `種子 ${seed}：${m.name} 離排水口太近`);
    }
  }
});

test('沒有眼睛、靠聽的：走過去會被聽到、撲上來；蹲著慢慢走聽不到', () => {
  for (const crouch of [false, true]) {
    const { world, p } = field([{ type: 'sewerhunter', x: 22.5, y: 15.5, angle: Math.PI, pack: 1 }, { type: 'sewerhunter', x: 23.5, y: 16.5, angle: Math.PI, pack: 1 }]);
    let hunted = false;
    let bites = 0;
    for (let i = 0; i < 60 * 8; i++) {
      stepWorld(world, { ...emptyInput(), moveX: i < 60 * 3 ? 1 : 0, crouchPressed: crouch && i === 0 });
      for (const ev of world.events.splice(0)) if (ev.type === 'hit' && ev.id === p.id) bites++;
      if (world.entities.some((e) => e.feral && e.state === 'hunt')) hunted = true;
    }
    if (crouch) assert.ok(!hunted && bites === 0 && p.crouching, '蹲著走：沒被發現');
    else assert.ok(hunted && bites > 0, '走路：被聽到、撲上來');
  }
});

test('皮有 3 級甲程度（汙水巨獸 4 級）：普通子彈只擦傷、穿甲彈才打得動；頭的皮薄一點', () => {
  const { world, p } = field([{ type: 'sewerhunter', x: 40.5, y: 15.5, angle: 0 }, { type: 'sewerboss', x: 40.5, y: 25.5, angle: 0 }]);
  const h = world.entities.find((e) => e.type === 'sewerhunter');
  const b = world.entities.find((e) => e.type === 'sewerboss');
  const hit = (t, pen, head) => {
    const before = t.hp;
    applyDamage(world, t, 30, pen, head, 1, p, WEAPONS.rifle_ar);
    return before - t.hp;
  };
  assert.ok(hit(h, 1, false) <= 1, '1 級穿甲：擦傷');
  assert.ok(Math.abs(hit(h, 2, false) - 30 * 0.25) < 0.01, '2 級穿甲：四分之一');
  assert.ok(Math.abs(hit(h, 4, false) - 30 * 0.9) < 0.01, '4 級穿甲：打得動');
  assert.ok(hit(h, 2, true) > 30 * 0.25, '頭的皮薄一點');
  assert.ok(Math.abs(hit(b, 4, false) - 30 * 0.6) < 0.01, '汙水巨獸：4 級');
});

test('會攻擊傭兵，傭兵也會打牠們（射線上的怪物不算同伴）', async () => {
  const { world, p } = field([{ type: 'elite', x: 20.5, y: 15.5, angle: 0, weapon: 'rifle_556' }, { type: 'sewerhunter', x: 34.5, y: 15.5, angle: Math.PI, pack: 1 }]);
  p.x = p.px = 3.5; // 玩家躲在密室裡
  p.y = p.py = 3.5;
  const m = world.entities.find((e) => e.type === 'elite');
  const h = world.entities.find((e) => e.type === 'sewerhunter');
  let shots = 0;
  for (let i = 0; i < 60 * 15 && !h.dead && !m.dead; i++) {
    stepWorld(world, emptyInput());
    for (const ev of world.events.splice(0)) if (ev.type === 'muzzle' && ev.id === m.id) shots++;
  }
  assert.ok(shots > 0 && h.dead, `傭兵開槍打死了盲獵者（${shots} 槍）`);
  // 射線上的怪物不算同伴（擋在中間也照開槍）；傭兵才算
  const { allyInLine } = await import('../src/sim/ai.js');
  const g = field([{ type: 'elite', x: 20.5, y: 15.5, angle: 0 }, { type: 'sewerhunter', x: 28.5, y: 15.5, angle: Math.PI }, { type: 'merc', x: 28.5, y: 25.5, angle: 0 }]);
  const shooter = g.world.entities.find((e) => e.type === 'elite');
  shooter.angle = 0;
  assert.equal(allyInLine(g.world, shooter, 20), false, '前面是怪物：照開槍');
  const mate = g.world.entities.find((e) => e.type === 'merc');
  mate.y = 15.5;
  mate.x = 25.5;
  assert.equal(allyInLine(g.world, shooter, 20), true, '前面是傭兵：不開槍');
  // 怪物咬傭兵：傭兵看不到牠（背對），被咬到就轉過去打
  const f = field([{ type: 'elite', x: 20.5, y: 15.5, angle: Math.PI, guard: true }, { type: 'sewerlurker', x: 22.5, y: 15.5, angle: Math.PI }]);
  f.p.x = f.p.px = 3.5;
  f.p.y = f.p.py = 3.5;
  const m2 = f.world.entities.find((e) => e.type === 'elite');
  const l = f.world.entities.find((e) => e.type === 'sewerlurker');
  let bit = false;
  let turned = false;
  for (let i = 0; i < 60 * 6; i++) {
    stepWorld(f.world, emptyInput());
    for (const ev of f.world.events.splice(0)) if (ev.type === 'hit' && ev.id === m2.id && ev.by === l.id) bit = true;
    if (bit && m2.targetId === l.id) turned = true;
  }
  assert.ok(bit, '潛伏者咬了傭兵');
  assert.ok(turned, '傭兵轉過去打牠');
});

test('不會爬出人孔：追的人爬上街，牠就放棄（留在下水道）；汙水巨獸大吼，附近的怪物跟著去追', () => {
  const w = createWorld(7, null, { map: 'city' });
  const p = w.player;
  p.hp = p.maxHp = 1e9;
  const sz = w.zones.findIndex((z) => z.building === 'sewer') + 1;
  const ladder = w.portals.find((q) => q.kind === 'manhole' && q.zone === sz);
  w.map.setBlock(w.portals[ladder.link].x, w.portals[ladder.link].y, B.MANHOLE); // 人孔已經打開
  const h = w.entities.find((e) => e.type === 'sewerhunter');
  h.x = h.px = ladder.ax + 4;
  h.y = h.py = ladder.ay + 2;
  p.x = p.px = ladder.ax;
  p.y = p.py = ladder.ay;
  for (let i = 0; i < 60 * 2 && h.state !== 'hunt'; i++) stepWorld(w, { ...emptyInput(), moveX: i % 30 < 15 ? 0.5 : -0.5 });
  assert.equal(h.state, 'hunt');
  // 爬上去
  p.x = p.px = ladder.ax;
  p.y = p.py = ladder.ay;
  p.angle = Math.atan2(ladder.y + 0.5 - p.y, ladder.x + 0.5 - p.x);
  p.portalT = -99;
  stepWorldMulti(w, new Map([[p.id, { ...emptyInput(), interactPressed: true }]]));
  assert.equal(zoneOf(w, p.x, p.y), 0, '爬上去了');
  for (let i = 0; i < 60 * 10; i++) stepWorld(w, emptyInput());
  assert.ok(inSewer(w, h.x, h.y), '牠沒有跟上來');
  assert.notEqual(h.state, 'hunt');
  // 就算牠知道人在街上（聽到從人孔傳下來的聲音之類的），也不會爬上去
  h.state = 'hunt';
  h.targetId = p.id;
  h.lastSeen = { x: p.x, y: p.y };
  h.lostT = 0;
  for (let i = 0; i < 60 * 8; i++) stepWorld(w, emptyInput());
  assert.ok(inSewer(w, h.x, h.y), '一樣留在下水道');
  // 大吼：Boss 發現人，附近（聽得到）的怪物一起去追
  // 開槍的地方在 Boss 的地盤裡（22 格）；盲獵者聽不到槍聲（太遠），但聽得到 Boss 的吼聲
  const f = field([{ type: 'sewerboss', x: 28.5, y: 15.5, angle: Math.PI }, { type: 'sewerhunter', x: 66.5, y: 15.5, angle: 0, pack: 7 }], 72);
  const boss = f.world.entities.find((e) => e.type === 'sewerboss');
  const hh = f.world.entities.find((e) => e.type === 'sewerhunter');
  for (let i = 0; i < 60 * 3 && hh.state !== 'hunt'; i++) stepWorld(f.world, { ...emptyInput(), firePressed: i === 0, aimX: 20, aimY: 15.5 });
  assert.equal(boss.state, 'hunt');
  assert.equal(hh.state, 'hunt', '盲獵者跟著去追');
  assert.equal(hh.targetId, f.p.id);
});

test('審查後：沒有眼睛也會撲（撲擊者）、會衝撞（汙水巨獸）：剛聽到你在哪就往那裡撲', () => {
  for (const type of ['sewerpouncer', 'sewerboss']) {
    const { world, p } = field([{ type, x: 22.5, y: 15.5, angle: Math.PI, pack: 3 }]);
    let charges = 0;
    for (let i = 0; i < 60 * 15; i++) {
      // 在 6～8 格外左右走（一直有腳步聲），偶爾開槍
      const m = world.entities.find((e) => e.type === type);
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      stepWorld(world, { ...emptyInput(), moveX: d < 6 ? -1 : 0, moveY: Math.floor(i / 90) % 2 ? 1 : -1, sprint: d < 6, firePressed: i % 120 === 0, aimX: m.x, aimY: m.y });
      for (const ev of world.events.splice(0)) if (ev.type === 'charge') charges++;
      if (p.x < 3) p.x = p.px = 30.5;
    }
    assert.ok(charges > 0, `${ENEMIES[type].name}撲／衝撞了 ${charges} 次`);
  }
});

test('審查後：街上的聲音從打開的人孔傳下來，怪物只去爬梯底下看看（不會一直發現、放棄、尖叫）', () => {
  const w = createWorld(7, null, { map: 'city' });
  const p = w.player;
  p.hp = p.maxHp = 1e9;
  const sz = w.zones.findIndex((z) => z.building === 'sewer') + 1;
  const ladder = w.portals.find((q) => q.kind === 'manhole' && q.zone === sz);
  const top = w.portals[ladder.link];
  w.map.setBlock(top.x, top.y, B.MANHOLE);
  const h = w.entities.find((e) => e.type === 'sewerhunter');
  h.x = h.px = ladder.ax + 5;
  h.y = h.py = ladder.ay + 2;
  p.x = p.px = top.ax + 2; // 在街上、人孔旁邊開槍
  p.y = p.py = top.ay;
  let spots = 0;
  for (let i = 0; i < 60 * 20; i++) {
    stepWorld(w, { ...emptyInput(), firePressed: i % 30 === 0, aimX: p.x + 5, aimY: p.y });
    for (const ev of w.events.splice(0)) if (ev.type === 'say' && ev.id === h.id && ev.line === 'spot') spots++;
  }
  assert.equal(spots, 0, '沒有一直「發現」');
  assert.ok(inSewer(w, h.x, h.y));
  assert.ok(Math.hypot(h.x - ladder.ax, h.y - ladder.ay) < 6, '到爬梯底下看看');
});
