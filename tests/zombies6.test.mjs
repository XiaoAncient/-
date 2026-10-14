import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { openBuyDoor, skipToRound, bossRound, bossHp, BOSS, MINI_BOSSES, ZM, roundHp, aliveCount, zombiesLeft } from '../src/sim/zombies.js';
import { BUY_DOORS, ASYLUM_SPAWNS } from '../src/data/asylum.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { Rng } from '../src/sim/rng.js';
import { ENEMIES } from '../src/data/enemies.js';
import { dealDamage } from '../src/sim/combat.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 殭屍模式 0.35：小 Boss（第 5、15、25、35、45 回合：屠夫、毒婦、喚屍者）

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  return world;
}
function stand(p, cell, face) {
  p.x = p.px = cell.x + 0.5;
  p.y = p.py = cell.y + 0.5;
  p.angle = Math.atan2(face.y - cell.y, face.x - cell.x);
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 3, aimY: p.y + Math.sin(p.angle) * 3, ...input });
}
function lobby(world) {
  const s = ASYLUM_SPAWNS[0];
  stand(world.player, s, { x: s.x + 1, y: s.y });
}
function spawnAt(world, type, x, y, extra = {}) {
  const def = ENEMIES[type];
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, zboss: def.zboss, hp: 5000, maxHp: 5000, lastHp: 5000, dmg: def.attack.damage, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = extra.speed ?? def.speed;
  return e;
}
// 跳到第 r 回合，等 Boss 出來（玩家不會死）
function bossFight(r, seed = 5) {
  const world = calm(seed);
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  world.zm.timer = 0;
  skipToRound(world, r);
  steps(world, 1);
  return world;
}

test('Boss 回合：第 5、15、25、35、45 回合有小 Boss（三種隨機），其他回合沒有；野狗回合不會撞在一起', () => {
  for (const r of [5, 15, 25, 35, 45]) assert.equal(bossRound(r), 'mini', `第 ${r} 回合`);
  for (const r of [1, 4, 6, 9, 11, 14, 16]) assert.equal(bossRound(r), null, `第 ${r} 回合`);
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const world = bossFight(5, seed);
    const zm = world.zm;
    assert.equal(zm.round, 5);
    assert.ok(zm.bossPending && MINI_BOSSES.includes(zm.bossPending.type));
    assert.equal(zm.dogs, false, '不是野狗回合');
    seen.add(zm.bossPending.type);
  }
  assert.equal(seen.size, 3, '三種都會出現');
  const w6 = bossFight(6);
  assert.equal(w6.zm.bossPending, null);
});

test('小 Boss：幾秒後出現在開著的區域裡，生命照回合和人數算；畫面上方有血條', () => {
  const world = bossFight(15);
  const zm = world.zm;
  const type = zm.bossPending.type;
  steps(world, (BOSS.delay + 0.2) * SIM_HZ);
  assert.equal(zm.bossPending, null);
  assert.ok(world.events.some((ev) => ev.type === 'zboss' && ev.kind === type) || zm.bossId !== null);
  const b = world.byId.get(zm.bossId);
  assert.ok(b && b.zboss === 'mini' && b.type === type);
  assert.equal(b.maxHp, bossHp(15, 1));
  assert.equal(b.maxHp, Math.round(roundHp(15) * BOSS.miniHp));
  assert.equal(zm.bossBar.type, type);
  assert.equal(zm.bossBar.max, b.maxHp);
  assert.ok(Math.abs(bossHp(15, 2) / bossHp(15, 1) - (1 + BOSS.perMate)) < 0.01, '多一個人生命多幾成');
});

test('小 Boss：沒死回合不會結束；打死了掉彈藥補滿、打死的人 +500；一擊必殺、全場爆炸、誘餌娃娃對牠沒用', () => {
  const world = bossFight(5);
  const zm = world.zm;
  const p = world.player;
  steps(world, (BOSS.delay + 0.2) * SIM_HZ);
  const b = world.byId.get(zm.bossId);
  // 一般的殭屍都清掉
  zm.toSpawn = 0;
  for (const e of world.entities) if (e.horde && e !== b) e.despawn = true;
  steps(world, 30);
  assert.equal(zm.state, 'active', 'Boss 還活著：回合沒結束');
  assert.equal(aliveCount(world), 1);
  // 一擊必殺：只扣一般的傷害
  zm.insta = 10;
  const hp = b.hp;
  dealDamage(world, b, 30, p, { name: '測試', rarity: 'common' });
  assert.ok(Math.abs(b.hp - (hp - 30)) < 1e-6, '一擊必殺不會一下打死 Boss');
  zm.insta = 0;
  // 全場爆炸
  zm.drops.push({ kind: 'nuke', x: p.x, y: p.y, t: 10 });
  steps(world, 2);
  assert.ok(!b.dead, '全場爆炸炸不死');
  // 打死：站到牠面前開槍
  lobby(world);
  b.x = b.px = p.x + 2;
  b.y = b.py = p.y;
  b.hp = 1;
  b.speed = b.baseSpeed = 0;
  const pts = p.pts;
  steps(world, 40);
  for (let i = 0; i < SIM_HZ && !b.dead; i++) steps(world, 1, { firePressed: true, fireHeld: true, aimX: b.x, aimY: b.y });
  assert.ok(b.dead);
  assert.ok(world.events.some((ev) => ev.type === 'zbossDown' && ev.by === p.id));
  assert.ok(p.pts - pts >= ZM.kill + BOSS.kill, `拿到 ${p.pts - pts} 分`);
  assert.ok(zm.drops.some((d) => d.kind === 'ammo' && Math.hypot(d.x - b.x, d.y - b.y) < 0.01), '掉彈藥補滿');
  assert.equal(zm.bossBar, null);
  steps(world, 2);
  assert.equal(zm.state, 'break', '打死 Boss 回合就結束了');
});

test('小 Boss：卡住很久（附近也沒有人）會換到別的空地，不會被拿掉；還沒出來的 Boss 也算在剩幾隻裡', () => {
  const world = calm();
  world.zm.state = 'active';
  const p = world.player;
  lobby(world);
  const b = spawnAt(world, 'butcher', p.x + 12, p.y, { speed: 0 });
  b.prog = { x: b.x, y: b.y, t: world.time - ZM.stuck - 1 };
  const x0 = b.x;
  const y0 = b.y;
  steps(world, 1);
  assert.ok(!b.despawn && !b.dead, '還在');
  assert.ok(Math.hypot(b.x - x0, b.y - y0) > 0.5, '換了位置');
  assert.ok(Math.hypot(b.x - p.x, b.y - p.y) >= 4, '離玩家有一段距離');
  // 還沒出來的 Boss
  const w2 = bossFight(5);
  w2.zm.toSpawn = 0;
  for (const e of w2.entities) if (e.horde) e.despawn = true;
  steps(w2, 2);
  assert.ok(w2.zm.bossPending);
  assert.equal(zombiesLeft(w2), 1);
});

test('屠夫：中距離會蓄力衝撞；撞牆暈倒的時候受到的傷害加倍', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  lobby(world);
  const b = spawnAt(world, 'butcher', p.x + 8, p.y);
  let charged = false;
  for (let i = 0; i < 3 * SIM_HZ && !charged; i++) {
    steps(world, 1);
    charged = world.events.some((ev) => ev.type === 'charge' && ev.id === b.id);
  }
  assert.ok(charged, '衝撞了');
  const b2 = spawnAt(world, 'butcher', p.x - 4, p.y + 3);
  b2.charge = { phase: 'stun', t: 0, dx: 1, dy: 0 };
  const hp = b2.hp;
  dealDamage(world, b2, 100, p, { name: '測試', rarity: 'common' });
  assert.equal(hp - b2.hp, 200, '暈倒的時候傷害加倍');
});

test('毒婦：幾格外停下來，一次吐 3 口酸液', () => {
  const world = calm();
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  lobby(world);
  const b = spawnAt(world, 'plague', p.x + 7, p.y);
  let most = 0;
  for (let i = 0; i < 3 * SIM_HZ; i++) {
    steps(world, 1);
    most = Math.max(most, world.zm.spits.filter((s) => s.owner === b.id).length);
  }
  assert.equal(most, ENEMIES.plague.spit.n);
});

test('喚屍者：每隔幾秒叫 4 隻殭屍從地上爬出來；你靠太近牠會往後退', () => {
  const world = calm();
  world.zm.round = 15;
  const p = world.player;
  p.hp = p.maxHp = 1e9;
  lobby(world);
  const b = spawnAt(world, 'summoner', p.x + 8, p.y);
  let called = false;
  for (let i = 0; i < 12 * SIM_HZ && !called; i++) {
    steps(world, 1);
    called = world.events.some((ev) => ev.type === 'zsummon' && ev.id === b.id);
  }
  assert.ok(called, '叫了');
  const minions = world.entities.filter((e) => e.horde && !e.dead && e !== b);
  assert.equal(minions.length, ENEMIES.summoner.summon.n);
  for (const m of minions) assert.ok(Math.hypot(m.x - b.x, m.y - b.y) < 3, '從牠身邊爬出來');
  // 往後退：牠在你面前 3 格
  for (const m of minions) m.despawn = true;
  b.x = b.px = p.x + 3;
  b.y = b.py = p.y;
  b.summonT = 99;
  steps(world, SIM_HZ);
  assert.ok(Math.hypot(b.x - p.x, b.y - p.y) > 4, `退開了（${Math.hypot(b.x - p.x, b.y - p.y).toFixed(1)} 格）`);
});

test('連線：Boss 的血條、位置送給加入的人（照表檢查）', () => {
  const h = new GameHost({ seed: 83, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  const b = spawnAt(h.world, 'butcher', me.x + 5, me.y, { hp: 3000, maxHp: 4000 });
  h.world.zm.bossId = b.id;
  h.world.zm.state = 'active';
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.bossBar.type, 'butcher');
  assert.equal(mirror.zm.bossBar.max, 4000);
  assert.ok(mirror.zm.bossBar.hp <= 3000 && mirror.zm.bossBar.hp > 2900);
  // 壞掉的、不是 Boss 的種類：不要
  for (const bs of [['zombie', 1, 2, 3, 4], ['__proto__', 1, 1, 1, 1], 'x', [5]]) {
    applySnapshot(mirror, { t: 's', k: 1, tm: 1, e: [], b: [], c: [], ev: [], zm: { bs } });
    assert.equal(mirror.zm.bossBar, null);
  }
  applySnapshot(mirror, { t: 's', k: 1, tm: 1, e: [], b: [], c: [], ev: [], zm: { bs: ['plague', 1e12, -5, 'a', 1e9] } });
  assert.ok(mirror.zm.bossBar.max >= 1 && mirror.zm.bossBar.hp <= mirror.zm.bossBar.max);
  const ev = cleanEvents([
    { type: 'zboss', kind: 'butcher', x: 1, y: 2 }, { type: 'zboss', kind: 'nope', x: 1, y: 2 },
    { type: 'zbossDown', kind: 'plague', by: 3 }, { type: 'zsummon', id: 4, x: 1, y: 1 },
  ], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zboss', 'zbossDown', 'zsummon']);
});
