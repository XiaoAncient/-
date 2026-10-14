import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem, capacity } from '../src/sim/inventory.js';
import { dealDamage, currentSpread, FRACTURE, fractureChance } from '../src/sim/combat.js';
import { quickHealChoice, startUse } from '../src/sim/medical.js';
import { createSafehouse } from '../src/sim/safehouse.js';
import { newProfile } from '../src/sim/profile.js';
import { claimAid, rollStock, AID } from '../src/sim/trader.js';
import { MEDS, WEAPONS } from '../src/data/items.js';
import { PLAYER } from '../src/config.js';

// 骨折、夾板、止血帶：中彈有機率骨折（腳不能跑、手開槍不準），夾板治好；H 鍵不會亂用

function arena() {
  const map = new GameMap(60, 40);
  const world = createWorld(1, { map, spawn: { x: 10.5, y: 20.5 }, npcSpawns: [{ x: 40.5, y: 20.5, angle: Math.PI }] });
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

test('骨折：機率照傷害算（有上限）；爆頭、火燒、敵人不會骨折；霰彈一槍只算一次', () => {
  assert.equal(fractureChance(FRACTURE.min - 1), 0);
  assert.equal(fractureChance(1000), FRACTURE.max);
  assert.ok(fractureChance(40, true) > fractureChance(40));
  const world = arena();
  const p = world.player;
  const npc = world.entities.find((e) => e.kind === 'npc');
  let n = 0;
  const trials = 4000;
  for (let i = 0; i < trials; i++) {
    p.fracture = null;
    p.hp = 1000;
    dealDamage(world, p, 40, npc, WEAPONS.rifle_ar);
    if (p.fracture) n++;
  }
  const rate = n / trials;
  assert.ok(Math.abs(rate - fractureChance(40)) < 0.03, `40 傷害骨折率 ${rate}`);
  // 爆頭、火燒不會；敵人不會
  for (let i = 0; i < 300; i++) {
    p.fracture = null;
    p.hp = 1000;
    dealDamage(world, p, 80, npc, WEAPONS.rifle_ar, { headshot: true });
    dealDamage(world, p, 80, npc, WEAPONS.rifle_ar, { fire: true, bleed: 0 });
    assert.equal(p.fracture, null);
    npc.hp = 1000;
    dealDamage(world, npc, 80, p, WEAPONS.rifle_ar);
    assert.ok(!npc.fracture);
  }
  // 霰彈：8 顆彈丸合起來只擲一次（和一發合計傷害一樣）
  let pellets = 0;
  for (let i = 0; i < trials; i++) {
    p.fracture = null;
    p.hp = 1000;
    for (let k = 0; k < 8; k++) dealDamage(world, p, 5, npc, WEAPONS.shotgun_pump, { shot: 1000 + i });
    if (p.fracture) pellets++;
  }
  assert.ok(Math.abs(pellets / trials - fractureChance(40)) < 0.03, `霰彈骨折率 ${pellets / trials}`);
});

test('骨折：腳不能跑、走得慢；手開槍比較不準；死掉就清掉', () => {
  const speedOf = (fracture, sprint) => {
    const world = arena();
    world.player.fracture = fracture;
    step(world, { moveX: 1, sprint }, 40);
    return { v: Math.hypot(world.player.vx, world.player.vy), sprinting: world.player.sprinting };
  };
  const ok = speedOf(null, true);
  const leg = speedOf({ leg: true, arm: false }, true);
  assert.equal(ok.sprinting, true);
  assert.equal(leg.sprinting, false, '腳骨折不能跑');
  assert.ok(Math.abs(leg.v - PLAYER.speedWalk * FRACTURE.legSpeed) < 0.05, `走路速度 ${leg.v}`);
  const world = arena();
  const p = world.player;
  const def = WEAPONS.rifle_ar;
  const base = currentSpread(p, def, false, false);
  p.fracture = { leg: false, arm: true };
  assert.ok(Math.abs(currentSpread(p, def, false, false) - base * FRACTURE.armSpread) < 1e-9, '手骨折：散佈變大');
  const npc = world.entities.find((e) => e.kind === 'npc');
  p.hp = 1;
  dealDamage(world, p, 50, npc, def);
  assert.ok(p.dead);
  assert.equal(p.fracture, null);
});

test('夾板：腳、手一次治好；沒骨折不能用（不會浪費）；止血帶沒流血不能用', () => {
  const world = arena();
  const p = world.player;
  p.inv = [];
  const splint = give(world, 'med_splint', 2);
  assert.equal(startUse(world, p, splint.uid), false);
  assert.ok(world.events.some((ev) => ev.type === 'notice' && /沒有骨折/.test(ev.text)));
  p.fracture = { leg: true, arm: true };
  assert.equal(startUse(world, p, splint.uid), true);
  step(world, {}, Math.ceil(MEDS.med_splint.use * 60) + 2);
  assert.equal(p.fracture, null);
  assert.equal(splint.n, 1, '用掉一個');
  const tq = give(world, 'med_tourniquet', 1);
  world.events.splice(0);
  assert.equal(startUse(world, p, tq.uid), false);
  assert.ok(world.events.some((ev) => ev.type === 'notice' && /沒有流血/.test(ev.text)));
  p.bleeding = true;
  assert.equal(startUse(world, p, tq.uid), true);
  step(world, {}, Math.ceil(MEDS.med_tourniquet.use * 60) + 2);
  assert.equal(p.bleeding, false, '止血帶止血');
});

test('H 快速治療：流血先止血（沒有繃帶就用止血帶）、骨折用夾板；回血不會挑止血帶、夾板', () => {
  const world = arena();
  const p = world.player;
  p.inv = [];
  const splint = give(world, 'med_splint');
  const tq = give(world, 'med_tourniquet');
  // 少一點血、沒流血、沒骨折：不會拿止血帶、夾板去回血
  p.hp = p.maxHp - 5;
  assert.equal(quickHealChoice(p), null);
  const bandage = give(world, 'med_bandage');
  assert.equal(quickHealChoice(p), bandage.uid);
  // 流血：繃帶；沒有繃帶：止血帶
  p.bleeding = true;
  assert.equal(quickHealChoice(p), bandage.uid);
  p.inv = p.inv.filter((s) => s !== bandage);
  assert.equal(quickHealChoice(p), tq.uid);
  // 沒流血、骨折：夾板
  p.bleeding = false;
  p.fracture = { leg: true, arm: false };
  assert.equal(quickHealChoice(p), splint.uid);
  // 骨折、只有繃帶、血是滿的：提示沒有夾板
  p.inv = [];
  give(world, 'med_bandage');
  p.hp = p.maxHp;
  world.events.splice(0);
  step(world, { healPressed: true });
  assert.ok(world.events.some((ev) => ev.type === 'notice' && ev.text === '沒有夾板'));
  // 又流血又骨折、身上只有夾板：用夾板（至少把骨折治好）
  p.inv = [];
  const only = give(world, 'med_splint');
  p.bleeding = true;
  p.hp = 95;
  assert.equal(quickHealChoice(p), only.uid);
  // 流血、只有夾板、沒骨折：提示沒有能止血的東西
  p.fracture = null;
  world.events.splice(0);
  step(world, { healPressed: true });
  assert.ok(world.events.some((ev) => ev.type === 'notice' && ev.text === '沒有能止血的東西'));
});

test('夾板很好拿：商人一定有賣、免費補給送一個（背包倉庫要有 4 格）', () => {
  for (const seed of [1, 2, 3, 42, 999]) assert.ok(rollStock(seed).some((s) => s.id === 'med_splint' && s.n >= 3), `種子 ${seed}`);
  const profile = newProfile();
  profile.aidOk = true;
  const world = createSafehouse(profile);
  const p = world.player;
  p.inv = [];
  assert.equal(claimAid(world, profile), null);
  assert.ok(p.inv.some((s) => s.id === AID.splint && s.n === AID.splints));
  // 背包滿了、倉庫剩 3 格：放得下（槍、繃帶、夾板佔 3 格，子彈不佔倉庫的格子）
  profile.aidOk = true;
  p.inv = [];
  while (p.inv.length < capacity(p)) p.inv.push(makeItem(world, 'helmet_hard'));
  world.stash.items = [];
  while (world.stash.items.length < world.stash.capacity - 3) world.stash.items.push(makeItem(world, 'helmet_hard'));
  assert.equal(claimAid(world, profile), null);
  assert.ok(world.stash.items.some((s) => s.id === AID.ammo), '子彈放進倉庫');
  // 只剩 2 格：領不了（不會有東西憑空消失）
  profile.aidOk = true;
  world.stash.items = [];
  while (world.stash.items.length < world.stash.capacity - 2) world.stash.items.push(makeItem(world, 'helmet_hard'));
  const n = world.stash.items.length;
  assert.match(claimAid(world, profile), /滿了/);
  assert.equal(world.stash.items.length, n);
  // 背包剛好 3 格、倉庫還有一般格子，但不佔格的已經放滿 200 疊：子彈沒地方放，領不了（不能說領到了結果子彈不見）
  p.inv = [];
  while (p.inv.length < capacity(p) - 3) p.inv.push(makeItem(world, 'helmet_hard'));
  world.stash.items = [];
  while (world.stash.items.length < 200) world.stash.items.push(makeItem(world, 'loot_vase'));
  assert.match(claimAid(world, profile), /滿了/);
  assert.equal(profile.aidOk, true);
  assert.equal(profile.aidOk, true, '沒領到，還可以再領');
});
