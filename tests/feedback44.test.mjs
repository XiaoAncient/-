import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { openBuyDoor, TURRET, ZM, applyPerks, updateZombieMode } from '../src/sim/zombies.js';
import { BUY_DOORS, ASYLUM_SPAWNS, PERKS, STAMINA_PERK } from '../src/data/asylum.js';
import { UPGRADES, perksOf } from '../src/data/upgrades.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { dealDamage } from '../src/sim/combat.js';
import { Rng } from '../src/sim/rng.js';
import { PLAYER, SIM_HZ, SIM_DT } from '../src/config.js';

// 0.44：機槍塔轉慢、射速低一點、打 Boss 一半；健身角多體力回復、5 級；耐力飲料加強；死在窗外的掉落物掉在窗戶裡面

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  const s = ASYLUM_SPAWNS[0];
  const p = world.player;
  p.x = p.px = s.x + 0.5;
  p.y = p.py = s.y + 0.5;
  p.angle = 0;
  return world;
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + 3, aimY: p.y, ...input });
}
function spawnAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 1e6, maxHp: 1e6, lastHp: 1e6, dmg: 0, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = 0;
  return e;
}

test('機槍塔：轉得比較慢、射速低一點；打 Boss（加班的 AI wang、同事也算）傷害只有一半', () => {
  assert.equal(TURRET.turn, 4);
  assert.equal(TURRET.rpm, 440);
  assert.equal(TURRET.bossMul, 0.5);
  const hitBy = (type, extra) => {
    const world = calm();
    const p = world.player;
    world.zm.round = 10;
    const z = spawnAt(world, type, p.x + 5, p.y, extra);
    z.hide = 0;
    z.headWeak = 0;
    world.zm.turrets.push({ id: 1, owner: p.id, x: p.x + 1, y: p.y, angle: 0, hp: TURRET.hp, broken: false, cd: 0, hitT: -1 });
    world.rng.float = () => 0.99; // 不要爆頭
    const hp0 = z.hp;
    for (let i = 0; i < SIM_HZ && z.hp === hp0; i++) steps(world, 1);
    return hp0 - z.hp;
  };
  const normal = hitBy('zombie');
  const boss = hitBy('butcher', { zboss: 'mini' });
  const ot = hitBy('ot_cto', { ot: true });
  assert.ok(normal > 0);
  assert.ok(Math.abs(boss - normal / 2) < 1, `一般 ${normal}、Boss ${boss}`);
  assert.ok(Math.abs(ot - normal / 2) < 1, `加班的同事 ${ot}`);
});

test('健身角：5 級，每一級體力多 1 秒、體力回復變快；舊存檔的 3 級照樣有效', () => {
  const U = UPGRADES.stamina;
  assert.equal(U.levels.length, 5);
  assert.equal(U.labels.length, 6);
  for (let i = 1; i < U.levels.length; i++) {
    assert.ok(U.levels[i].bonus > U.levels[i - 1].bonus);
    assert.ok(U.levels[i].regen > U.levels[i - 1].regen);
    assert.ok(U.levels[i].money > U.levels[i - 1].money);
  }
  assert.equal(perksOf({ stamina: 0 }).staminaRegen, 0);
  assert.equal(perksOf({ stamina: 3 }).staminaRegen, U.levels[2].regen, '舊存檔的 3 級');
  // 一局裡：體力回復比較快
  const regenOf = (lv) => {
    const world = createWorld(7, null, { upgrades: { stamina: lv } });
    const p = world.player;
    assert.equal(p.staminaMax, PLAYER.staminaMax + (lv ? U.levels[lv - 1].bonus : 0));
    p.stamina = 0;
    p.staminaDelay = 0;
    p.exhausted = true;
    stepWorld(world, { ...emptyInput(), aimX: p.x + 1, aimY: p.y });
    return p.stamina;
  };
  const r0 = regenOf(0);
  const r5 = regenOf(5);
  assert.ok(r0 > 0);
  assert.ok(Math.abs(r5 / r0 - (1 + U.levels[4].regen)) < 0.01, `回復快 ${Math.round((r5 / r0 - 1) * 100)}%`);
});

test('殭屍模式的耐力飲料：體力 2.5 倍、回復快一倍、停下來很快就開始回復、跑得快一點；價錢提高', () => {
  assert.equal(PERKS.stamina.price, 2500);
  const world = calm();
  const p = world.player;
  p.perks = ['stamina'];
  applyPerks(p);
  assert.equal(p.staminaMax, PLAYER.staminaMax * STAMINA_PERK.max);
  assert.equal(p.sprintMul, STAMINA_PERK.sprint);
  // 跑一下再停：很快就開始回復，回得比較快
  p.stamina = p.staminaMax;
  steps(world, 10, { moveX: 1, sprint: true });
  const low = p.stamina;
  steps(world, Math.ceil(PLAYER.staminaRegenDelay * STAMINA_PERK.delay * SIM_HZ) + 2);
  assert.ok(p.stamina > low, '停下來 0.3 秒就開始回復');
  // 沒喝：要等 0.8 秒
  const w2 = calm();
  const q = w2.player;
  q.stamina = q.staminaMax;
  for (let i = 0; i < 10; i++) stepWorld(w2, { ...emptyInput(), moveX: 1, sprint: true, aimX: q.x + 3, aimY: q.y });
  const low2 = q.stamina;
  for (let i = 0; i < Math.ceil(PLAYER.staminaRegenDelay * STAMINA_PERK.delay * SIM_HZ) + 2; i++) stepWorld(w2, { ...emptyInput(), aimX: q.x + 3, aimY: q.y });
  assert.equal(q.stamina, low2, '沒喝：還沒開始回復');
  // 倒地：沒了
  p.perks = [];
  applyPerks(p);
  assert.equal(p.staminaRegenMul, 1);
  assert.equal(p.staminaDelayMul, 1);
});

test('殭屍死在窗外（還沒爬進來）：掉的道具在那扇窗的裡面（撿得到）', () => {
  const world = calm();
  const p = world.player;
  const zm = world.zm;
  zm.state = 'active';
  zm.round = 3;
  zm.toSpawn = 5;
  zm.spawnT = 1e9;
  const drop = ZM.drop;
  ZM.drop = 1; // 一定掉
  try {
    const w = zm.windows[3];
    const z = spawnAt(world, 'zombie', w.sx, w.sy, { zstate: 'out', win: w.i, hp: 10, maxHp: 10, lastHp: 10 });
    const ev0 = world.events.length;
    dealDamage(world, z, 100, p, { name: '測試', rarity: 'common' });
    updateZombieMode(world, SIM_DT, ev0);
    assert.equal(zm.drops.length, 1);
    assert.ok(Math.hypot(zm.drops[0].x - w.ix, zm.drops[0].y - w.iy) < 0.01, '在窗戶裡面');
    assert.ok(!world.map.isSolid(Math.floor(zm.drops[0].x), Math.floor(zm.drops[0].y)));
    // 已經爬進來的：掉在原地
    const z2 = spawnAt(world, 'zombie', p.x + 3, p.y, { hp: 10, maxHp: 10, lastHp: 10 });
    const ev1 = world.events.length;
    dealDamage(world, z2, 100, p, { name: '測試', rarity: 'common' });
    updateZombieMode(world, SIM_DT, ev1);
    assert.equal(zm.drops.length, 2);
    assert.ok(Math.hypot(zm.drops[1].x - z2.x, zm.drops[1].y - z2.y) < 0.01);
  } finally {
    ZM.drop = drop;
  }
});
