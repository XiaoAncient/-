import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { MOB_HUNT, MOB_SEARCH, BOSS_HUNT } from '../src/sim/ai.js';
import { MOB_GIVE_UP } from '../src/sim/beasts.js';
import { B } from '../src/sim/tiles.js';

// 0.55：小怪也會循著打過來的方向找人反擊，但時間短、比較笨（Boss 的見 boss054.test.mjs）

const steps = (world, sec, each) => {
  for (let i = 0; i < 60 * sec; i++) {
    stepWorld(world, emptyInput());
    if (each) each();
  }
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const shots = (world, id) => world.events.filter((ev) => ev.type === 'muzzle' && ev.id === id).length;

// 空曠的場地：玩家在西邊。西北角有一間四面都是牆的小房間（把玩家藏起來）
function field(npcSpawns) {
  const map = new GameMap(130, 40);
  for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) if (x !== 3 || y !== 3) map.setBlock(x, y, B.WALL);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns });
  world.player.hp = world.player.maxHp = 1e6; // 不要被打死（只看敵人怎麼走）
  return world;
}
function hide(p) {
  p.x = p.px = 3.5;
  p.y = p.py = 3.5;
}

for (const type of ['scav', 'merc', 'elite']) {
  test(`人類小怪（${type}）：哨兵被遠處打到也離開崗位，循著打過來的方向找人；時間比 Boss 短，找不到就回崗位`, () => {
    const world = field([{ type, x: 50.5, y: 20.5, angle: Math.PI / 2, guard: true }]);
    const p = world.player;
    const m = world.entities.find((e) => e.type === type);
    steps(world, 1);
    dealDamage(world, m, 1, p, WEAPONS.sniper_bolt);
    stepWorld(world, emptyInput());
    assert.ok(m.huntUntil > world.time && m.huntUntil - world.time <= MOB_HUNT + 0.01 && MOB_HUNT < BOSS_HUNT, '時間比 Boss 短');
    steps(world, 8);
    assert.ok(m.x < 40, `往打過來的方向走（在 ${m.x.toFixed(1)}）`);
    hide(p);
    steps(world, MOB_HUNT + 30);
    assert.ok(dist(m, m.home) < 2, `回崗位了（離崗位 ${dist(m, m.home).toFixed(1)} 格）`);
  });
}

test('人類小怪：看不到人也朝子彈打過來的地方還擊，但只撐一下就過去找；走到了只找一下', () => {
  const world = field([{ type: 'merc', x: 45.5, y: 20.5, angle: Math.PI / 2, weapon: 'rifle_556' }]); // 射程夠遠的槍（不靠隨機抽）
  const p = world.player;
  const m = world.entities.find((e) => e.type === 'merc');
  steps(world, 1);
  dealDamage(world, m, 1, p, WEAPONS.sniper_bolt);
  steps(world, 1.5);
  assert.ok(shots(world, m.id) >= 1, `還擊（${shots(world, m.id)} 槍）`);
  steps(world, 1.5);
  assert.equal(m.state, 'chase', '1.5 秒之後就不站著打了，跑過去找');
  // 打他的人躲起來了：走到了只找一下
  hide(p);
  let searchT = null;
  steps(world, 20, () => {
    if (m.state === 'search' && searchT === null) searchT = m.stateT;
  });
  assert.ok(searchT !== null && searchT <= MOB_SEARCH[1], `只找一下（${searchT?.toFixed(1)} 秒）`);
});

test('人類小怪：看得到人照平常的打法（追丟了照原本找比較久）', () => {
  const world = field([{ type: 'merc', x: 20.5, y: 20.5, angle: Math.PI }]);
  const p = world.player;
  const m = world.entities.find((e) => e.type === 'merc');
  steps(world, 3); // 面對面：看到了
  assert.equal(m.state, 'combat');
  dealDamage(world, m, 1, p, WEAPONS.sniper_bolt);
  hide(p);
  let searchT = null;
  steps(world, 20, () => {
    if (m.state === 'search' && searchT === null) searchT = m.stateT;
  });
  assert.ok(searchT !== null && searchT > MOB_SEARCH[1], `看過他：照原本找比較久（${searchT?.toFixed(1)} 秒）`);
});

for (const type of ['zombie', 'dog', 'patient']) {
  test(`野獸小怪（${type}）：被看不到的人打到，往打過來的地方衝；沒有新的消息幾秒就放棄、只找一下`, () => {
    const world = field([{ type, x: 60.5, y: 20.5, angle: 0 }]);
    const p = world.player;
    hide(p); // 打完就躲起來（聞不到、看不到）
    const b = world.entities.find((e) => e.type === type);
    steps(world, 1);
    dealDamage(world, b, 1, { ...p, x: 30.5, y: 20.5 }, WEAPONS.sniper_bolt);
    steps(world, 2);
    assert.equal(b.state, 'hunt');
    assert.ok(b.x < 58, `往打過來的地方衝（在 ${b.x.toFixed(1)}）`);
    let gaveUp = null;
    let searchT = null;
    steps(world, MOB_GIVE_UP + 15, () => {
      if (b.state === 'search' && gaveUp === null) {
        gaveUp = world.time;
        searchT = b.stateT;
      }
    });
    assert.ok(gaveUp !== null, '放棄了');
    assert.ok(searchT <= 3, `只找一下（${searchT.toFixed(1)} 秒）`);
  });
}

test('審查後：盲射時整個散佈範圍裡有同伴就不打（不會打到自己人）', () => {
  // 被打的傭兵前面有兩個同伴（偏射線 10～20 度），12 種亂數各打 4 秒
  let hits = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const map = new GameMap(130, 40);
    const world = createWorld(seed, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: [
      { type: 'merc', x: 50.5, y: 20.5, angle: Math.PI, guard: true, weapon: 'rifle_556' },
      { type: 'merc', x: 44.5, y: 23, angle: Math.PI / 2, guard: true },
      { type: 'merc', x: 40.5, y: 18.5, angle: Math.PI / 2, guard: true },
    ] });
    world.player.hp = world.player.maxHp = 1e6;
    const [m, a1, a2] = world.entities.filter((e) => e.type === 'merc');
    steps(world, 1);
    dealDamage(world, m, 1, world.player, WEAPONS.sniper_bolt);
    steps(world, 4);
    hits += world.events.filter((ev) => ev.type === 'hit' && (ev.id === a1.id || ev.id === a2.id) && ev.by === m.id).length;
  }
  assert.equal(hits, 0);
});

test('審查後：哨兵找人的時間過了，追的時候不再跟著別人的槍聲走', async () => {
  const { emitNoise } = await import('../src/sim/noise.js');
  const world = field([{ type: 'scav', x: 50.5, y: 20.5, angle: Math.PI, guard: true }]);
  const m = world.entities.find((e) => e.type === 'scav');
  hide(world.player);
  steps(world, 1);
  m.state = 'chase';
  m.goal = { x: 45.5, y: 20.5 };
  m.huntUntil = world.time - 1; // 時間過了
  emitNoise(world, 70.5, 20.5, 60, 'gun', world.player.id);
  stepWorld(world, emptyInput());
  assert.ok(Math.abs(m.goal.x - 45.5) < 0.01, '不跟著槍聲走');
  m.huntUntil = world.time + 10; // 還在找人：跟著槍聲走
  emitNoise(world, 70.5, 20.5, 60, 'gun', world.player.id);
  stepWorld(world, emptyInput());
  assert.ok(m.goal.x > 60);
});

test('審查後：野獸每次開始追都重來（「看不到是誰打的」不會留到下一次）；倒地的人打到的不轉過去', async () => {
  const { startHunt, beastDef } = await import('../src/sim/beasts.js');
  const world = field([{ type: 'patient', x: 60.5, y: 20.5, angle: 0 }, { type: 'merc', x: 30.5, y: 30.5, angle: 0 }]);
  const p = world.player;
  const b = world.entities.find((e) => e.type === 'patient');
  b.blindHunt = true;
  startHunt(world, b, beastDef(b), p);
  assert.equal(b.blindHunt, false);
  // 倒地的人打到的（子彈在他倒地之後才打到）：不轉過去打、咬他
  const m = world.entities.find((e) => e.type === 'merc');
  p.downed = { t: 60, revive: 0 };
  world.coop = true;
  dealDamage(world, m, 1, p, WEAPONS.sniper_bolt);
  dealDamage(world, b, 1, p, WEAPONS.sniper_bolt);
  b.state = 'idle';
  stepWorld(world, emptyInput());
  assert.notEqual(m.targetId, p.id);
  assert.notEqual(b.targetId, p.id);
});
