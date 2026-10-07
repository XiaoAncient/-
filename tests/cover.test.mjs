import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { B } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';
import { SANDBAG, coveredFrom, damageBarrier } from '../src/sim/cover.js';
import { fire, updateBullets } from '../src/sim/combat.js';

// 沙袋掩體：自己的沙袋子彈飛過去；別人的沙袋擋下來、扣耐久；瞄準沙袋後面的人才打得過去；敵人會丟手榴彈、繞過去

function arena(npcs = []) {
  const map = new GameMap(60, 30);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 15.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  world.player.weapons[0] = makeItem(world, 'rifle_ar');
  world.player.weapons[0].mag = 30;
  world.player.slot = 0;
  return world;
}
// 開一槍，讓子彈飛完；回傳打中誰（事件）
function shot(world, shooter, tx, ty, aim) {
  shooter.aimPt = aim ?? null;
  shooter.fireCd = 0;
  shooter.bloom = 0;
  shooter.aimError = 0;
  world.events.splice(0);
  fire(world, shooter, Math.atan2(ty - shooter.y, tx - shooter.x), true, false);
  for (let i = 0; i < 60 && world.bullets.length; i++) updateBullets(world, 1 / 60);
  return world.events.filter((ev) => ev.type === 'hit');
}

test('沙袋：躲在後面可以往外打；對面的子彈被擋下來、扣耐久', () => {
  const world = arena([{ x: 20.5, y: 15.5, noArmor: true }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  n.hp = 1e9;
  world.map.setBlock(11, 15, B.BARRIER); // 玩家東邊緊貼的沙袋
  assert.equal(shot(world, p, n.x, n.y).length, 1, '從自己的沙袋上面打出去');
  n.weapons[0].mag = 30;
  p.hp = 1e9;
  const hits = shot(world, n, p.x, p.y);
  assert.equal(hits.length, 0, '敵人的子彈打在沙袋上');
  assert.ok(world.barrierHp.get(15 * world.map.w + 11) < SANDBAG.hp, '沙袋扣耐久');
});

test('沙袋：對方也躲在沙袋後面，準心要瞄在他身上才打得到', () => {
  const world = arena([{ x: 20.5, y: 15.5, noArmor: true }]);
  const p = world.player;
  const n = world.entities.find((e) => e.kind === 'npc');
  n.hp = 1e9;
  world.map.setBlock(19, 15, B.BARRIER); // 敵人前面的沙袋
  assert.equal(shot(world, p, n.x, n.y, { x: 15, y: 18 }).length, 0, '準心沒瞄在他身上：打在沙袋上');
  assert.equal(shot(world, p, n.x, n.y, { x: n.x, y: n.y }).length, 1, '準心瞄在他身上：打得到');
  assert.equal(coveredFrom(world, p, n), true);
});

test('沙袋：打爛就沒了（一半時變成破的樣子）；手榴彈也會炸壞', () => {
  const world = arena();
  const map = world.map;
  map.setBlock(30, 15, B.BARRIER);
  damageBarrier(world, 30, 15, SANDBAG.hp * 0.6);
  assert.equal(map.getBlock(30, 15), B.BARRIER_DMG, '破的樣子');
  damageBarrier(world, 30, 15, SANDBAG.hp);
  assert.equal(map.getBlock(30, 15), B.NONE, '沒了');
  assert.ok(map.changes.includes(15 * map.w + 30), '地圖的改動會送給連線的人');
});

test('敵人：你躲在沙袋後面，有手榴彈的會丟，沒有的會繞過去找打得到的位置', () => {
  for (const withNade of [true, false]) {
    const world = arena([{ type: 'merc', x: 22.5, y: 15.5 }]);
    const p = world.player;
    const n = world.entities.find((e) => e.kind === 'npc');
    p.hp = p.maxHp = 1e9;
    world.map.setBlock(11, 15, B.BARRIER);
    world.map.setBlock(11, 14, B.BARRIER);
    world.map.setBlock(11, 16, B.BARRIER);
    p.crouching = false;
    // 這個測試看手榴彈：身上只放手榴彈（種類是隨機的）
    n.inv = withNade ? [Object.assign(makeItem(world, 'throw_frag', 2), { n: 2 })] : [];
    assert.equal(n.inv.some((s) => s.id === 'throw_frag'), withNade);
    let threw = false;
    let flanked = false;
    for (let i = 0; i < 60 * 6 && !threw && !flanked; i++) {
      stepWorld(world, emptyInput());
      if (world.events.splice(0).some((ev) => ev.type === 'throw' && ev.id === n.id)) threw = true;
      if (n.flank) flanked = true;
    }
    if (withNade) assert.ok(threw || flanked, '丟手榴彈（或繞過去）');
    else assert.ok(flanked, '沒有手榴彈：繞過去');
  }
});

test('投擲物：傭兵帶 2 個（手榴彈、閃光彈、汽油彈隨機），死了留在屍體上；拾荒者只有少數人有', () => {
  const world = createWorld(3, null, { map: 'forest' });
  const THROWS = ['throw_frag', 'throw_flash', 'throw_molotov'];
  const count = (e) => e.inv.filter((s) => THROWS.includes(s.id)).reduce((n, s) => n + s.n, 0);
  for (const merc of world.entities.filter((e) => e.type === 'merc')) assert.equal(count(merc), 2);
  const scavs = world.entities.filter((e) => e.type === 'scav');
  const withNade = scavs.filter((e) => count(e) > 0).length;
  assert.ok(withNade > 0 && withNade < scavs.length * 0.25, `拾荒者有手榴彈的：${withNade}/${scavs.length}`);
});
