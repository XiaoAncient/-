import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { dealDamage, applyDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { BOSS_HUNT } from '../src/sim/ai.js';
import { BOSS_RAGE } from '../src/sim/beasts.js';
import { B } from '../src/sim/tiles.js';

// 0.54：Boss 從遠處被打到，會循著打過來的方向找人反擊（以前躲在遠處一直打，Boss 都不會反擊）

const steps = (world, sec) => {
  for (let i = 0; i < 60 * sec; i++) stepWorld(world, emptyInput());
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// 空曠的場地：玩家在西邊，Boss 在東邊 70 格（看不到）。西北角有一間四面都是牆的小房間（把玩家藏起來：看不到、走不進去）
function field(npcSpawns) {
  const map = new GameMap(130, 40);
  for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) if (x !== 3 || y !== 3) map.setBlock(x, y, B.WALL);
  return createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns });
}
// 打他的人躲起來了（不打死他：看 Boss 自己的時間到了會不會回去）
function hide(p) {
  p.x = p.px = 3.5;
  p.y = p.py = 3.5;
}

for (const type of ['boss', 'foreman', 'commander']) {
  test(`人類 Boss（${ENEMIES[type].name}）：遠處被打到，離開崗位、帶著身邊的護衛循著打過來的方向找人；遠的哨兵不動；找不到人就回崗位`, () => {
    const world = field([
      { type, x: 80.5, y: 20.5, angle: Math.PI / 2, guard: true },
      { type: 'merc', x: 83.5, y: 22.5, angle: Math.PI / 2, guard: true }, // 護衛
      { type: 'merc', x: 120.5, y: 20.5, angle: Math.PI / 2, guard: true }, // 遠的哨兵（不是護衛）
    ]);
    const p = world.player;
    p.hp = p.maxHp = 1e6; // 不要被打死（只看 Boss 怎麼走）
    const [boss, escort, far] = world.entities.filter((e) => e.kind === 'npc');
    assert.equal(boss.type, type);
    steps(world, 1);
    assert.ok(dist(boss, boss.home) < 1 && boss.state !== 'combat', '還沒被打：站在崗位上');
    dealDamage(world, boss, 5, p, WEAPONS.sniper_bolt);
    steps(world, 14);
    assert.ok(boss.x < 50, `Boss 往打過來的方向走了 30 格以上（在 ${boss.x.toFixed(1)}）`);
    assert.ok(dist(escort, escort.home) > 10, '護衛一起來');
    assert.ok(dist(far, far.home) < 2, '遠的哨兵不動');
    // 打他的人躲起來了（還活著）：找不到人，時間到就回崗位
    hide(p);
    steps(world, BOSS_HUNT + 40);
    assert.ok(!p.dead);
    assert.ok(dist(boss, boss.home) < 2, `回崗位了（離崗位 ${dist(boss, boss.home).toFixed(1)} 格）`);
  });
}

for (const type of ['bear', 'mutant', 'director']) {
  test(`野獸 Boss（${ENEMIES[type].name}）：在地盤外面被打到，追出地盤循著打過來的方向找人；時間到、找不到人就回地盤`, () => {
    const world = field([{ type, x: 100.5, y: 20.5, angle: Math.PI }]);
    const p = world.player;
    p.hp = p.maxHp = 1e6;
    const b = world.entities.find((e) => e.type === type);
    const leash = ENEMIES[type].leash;
    steps(world, 1);
    dealDamage(world, b, 5, p, WEAPONS.sniper_bolt);
    steps(world, 12);
    assert.ok(dist(b, b.home) > leash + 10, `追出地盤（離家 ${dist(b, b.home).toFixed(1)} 格，地盤 ${leash} 格）`);
    assert.ok(b.x < 100 - leash - 10, '往打過來的方向');
    hide(p);
    steps(world, BOSS_RAGE + 40);
    assert.ok(!p.dead);
    assert.ok(dist(b, b.home) <= leash, `回地盤了（離家 ${dist(b, b.home).toFixed(1)} 格）`);
  });
}

test('人類 Boss：看不到打他的人，但打過來的地方中間沒擋住、在射程內：朝那裡還擊；中間有牆就不打（去找人）', () => {
  const shots = (world, id) => world.events.filter((ev) => ev.type === 'muzzle' && ev.id === id).length;
  // 40 格外（看不到：視線 17 格），中間空曠
  const world = field([{ type: 'boss', x: 50.5, y: 20.5, angle: Math.PI, guard: true }]);
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const boss = world.entities.find((e) => e.type === 'boss');
  steps(world, 1);
  assert.equal(shots(world, boss.id), 0, '還沒被打：不開槍');
  dealDamage(world, boss, 5, p, WEAPONS.sniper_bolt);
  steps(world, 2.5);
  assert.ok(shots(world, boss.id) >= 2, `朝打過來的地方還擊（開了 ${shots(world, boss.id)} 槍）`);
  // 中間有一道牆：不打牆，去找人
  const map = new GameMap(130, 40);
  for (let y = 0; y < 40; y++) if (y < 2 || y > 37 || Math.abs(y - 20) < 15) map.setBlock(30, y, B.WALL);
  const w2 = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: [{ type: 'boss', x: 50.5, y: 20.5, angle: Math.PI, guard: true }] });
  w2.player.hp = w2.player.maxHp = 1e6;
  const b2 = w2.entities.find((e) => e.type === 'boss');
  steps(w2, 1);
  dealDamage(w2, b2, 5, w2.player, WEAPONS.sniper_bolt);
  steps(w2, 2.5);
  assert.equal(shots(w2, b2.id), 0, '隔著牆不開槍');
  steps(w2, 5);
  assert.ok(dist(b2, b2.home) > 6, '去找人');
});

test('大隻的（巨熊）卡在 1 格寬的樹縫：縮起身子擠過去（以前會卡住放棄）', () => {
  // 中間一整排樹，樹和樹之間只有 1 格寬的縫（巨熊的身體比 1 格寬）
  const map = new GameMap(130, 40);
  for (let y = 0; y < 40; y += 2) map.setBlock(60, y, B.WALL);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 21.5 }, npcSpawns: [{ type: 'bear', x: 100.5, y: 21.5, angle: Math.PI }] });
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const bear = world.entities.find((e) => e.type === 'bear');
  assert.ok(bear.radius > 0.5);
  steps(world, 1);
  dealDamage(world, bear, 5, p, WEAPONS.sniper_bolt);
  steps(world, 25);
  assert.ok(bear.x < 55, `擠過樹縫了（在 ${bear.x.toFixed(1)}）`);
});

test('審查後：倒地的人不打（Boss 朝打過來的地方還擊時，打他的人倒地了就不打）', () => {
  const world = field([{ type: 'boss', x: 50.5, y: 20.5, angle: Math.PI, guard: true }]);
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const boss = world.entities.find((e) => e.type === 'boss');
  // 合作：隊友躲在小房間裡（有隊友站著，倒地的人才會等人扶，不會直接死）
  world.coop = true;
  const mate = addPlayer(world, { name: '隊友', spawn: { x: 3.5, y: 3.5 } });
  mate.hp = mate.maxHp = 1e6;
  steps(world, 1);
  dealDamage(world, boss, 5, p, WEAPONS.sniper_bolt);
  p.downed = { t: 60, revive: 0 }; // 倒地等人扶
  steps(world, 3);
  assert.ok(p.downed && !p.dead, '還在等人扶');
  assert.equal(world.events.filter((ev) => ev.type === 'muzzle' && ev.id === boss.id).length, 0);
});

test('審查後：被手榴彈、汽油彈打到：往丟的人大概的方向找，不朝爆炸點開槍', () => {
  const world = field([{ type: 'boss', x: 50.5, y: 20.5, angle: Math.PI, guard: true }]);
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const boss = world.entities.find((e) => e.type === 'boss');
  steps(world, 1);
  // 爆炸點在 Boss 旁邊 2 格（丟的人在 40 格外）
  applyDamage(world, boss, 20, 3, false, 1, { id: p.id, kind: 'player', name: p.name, x: boss.x + 2, y: boss.y }, WEAPONS.launcher_40, 2, 0, false, true);
  steps(world, 2);
  assert.equal(world.events.filter((ev) => ev.type === 'muzzle' && ev.id === boss.id).length, 0, '不朝爆炸點開槍');
  steps(world, 6);
  assert.ok(boss.x < 40, `往丟的人那邊去（在 ${boss.x.toFixed(1)}）`);
});

test('審查後：殭屍模式的大隻殭屍卡住不縮（療養院照原本的設計）', async () => {
  const { followPath } = await import('../src/sim/ai.js');
  const map = new GameMap(20, 20);
  for (let y = 0; y < 20; y += 2) map.setBlock(10, y, B.WALL); // 1 格寬的縫
  const world = createWorld(1, { map, spawn: { x: 2.5, y: 2.5 }, npcSpawns: [] });
  const mk = (horde) => ({ x: 6.5, y: 9.5, radius: 0.6, horde, goal: { x: 15.5, y: 9.5 }, path: null, repathT: 0, stuckT: 0, stuckCount: 0, pathFailT: 0, angle: 0, turnRate: 5, noDoors: true });
  for (const horde of [true, false]) {
    const e = mk(horde);
    for (let i = 0; i < 60 * 8; i++) {
      world.time += 1 / 60;
      followPath(world, e, 3, 1 / 60, true);
    }
    if (horde) assert.ok(e.x < 10, '殭屍模式：照原本卡住');
    else assert.ok(e.x > 10, '一般的大隻：擠過去');
  }
});

test('Boss 以外的哨兵（0.55 起）：被打到也會去找，但時間比 Boss 短、不會叫別人一起來', () => {
  const world = field([
    { type: 'merc', x: 80.5, y: 20.5, angle: Math.PI / 2, guard: true },
    { type: 'merc', x: 84.5, y: 20.5, angle: Math.PI / 2, guard: true }, // 旁邊的哨兵（Boss 才會叫護衛）
  ]);
  const p = world.player;
  p.hp = p.maxHp = 1e6;
  const [m, other] = world.entities.filter((e) => e.type === 'merc');
  steps(world, 1);
  dealDamage(world, m, 5, p, WEAPONS.sniper_bolt);
  steps(world, 1);
  assert.ok(m.huntUntil - world.time < BOSS_HUNT - 20, '時間比 Boss 短');
  assert.ok(!(other.huntUntil > world.time), '不會叫旁邊的哨兵');
});
