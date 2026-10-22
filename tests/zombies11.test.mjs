import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { openBuyDoor, skipToRound, roundCount, dogCount, zombiesLeft, zombieUse, updateZombieMode } from '../src/sim/zombies.js';
import { BUY_DOORS, ASYLUM_SPAWNS, AREAS } from '../src/data/asylum.js';
import { SPECIALS, SPECIAL_KINDS, SILENT } from '../src/data/specials.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { dealDamage } from '../src/sim/combat.js';
import { emitNoise } from '../src/sim/noise.js';
import { Rng } from '../src/sim/rng.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ, SIM_DT } from '../src/config.js';

// 殭屍模式 0.43：特殊回合（野狗、跳屍、毒氣、爆屍、濃霧、靜音、屍潮、停電）

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  const p = world.player;
  p.hp = p.maxHp = 1e9; // 不會死
  return world;
}
function lobby(world, p = world.player) {
  const s = ASYLUM_SPAWNS[0];
  p.x = p.px = s.x + 0.5;
  p.y = p.py = s.y + 0.5;
  p.angle = 0;
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 3, aimY: p.y + Math.sin(p.angle) * 3, ...input });
}
// 開始第 r 回合，這一回合是 sp 這種特殊回合（測試開關）
function begin(world, r, sp = null) {
  world.zm.spForce = sp;
  skipToRound(world, r);
  steps(world, 1);
  assert.equal(world.zm.round, r);
  assert.equal(world.zm.state, 'active');
}
function spawnAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 1000, maxHp: 1000, lastHp: 1000, dmg: 20, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = extra.speed ?? 3;
  return e;
}
const HIT = { name: '測試', rarity: 'common' };
const horde = (world) => world.entities.filter((e) => e.horde && !e.dead && !e.despawn);
function runSpawns(world, sec) {
  for (let i = 0; i < sec * SIM_HZ; i++) {
    world.zm.spawnT = Math.min(world.zm.spawnT, 0.05);
    steps(world, 1);
  }
}
function kill(world, e, by = world.player) {
  const ev0 = world.events.length;
  dealDamage(world, e, 1e9, by, HIT);
  updateZombieMode(world, SIM_DT, ev0);
}
function killAll(world) {
  world.zm.toSpawn = 0;
  for (let k = 0; k < 60 && horde(world).length; k++) {
    for (const e of horde(world)) kill(world, e);
    steps(world, 1);
  }
  steps(world, 2);
}

test('特殊回合：第一次一定是野狗；之後從解鎖的裡面挑，不會連續兩次一樣，停電回合要先開過發電機', () => {
  const world = calm(11);
  const zm = world.zm;
  const first = zm.dogRound;
  begin(world, first);
  assert.equal(zm.sp, 'dogs');
  const seen = new Set();
  for (let i = 0; i < 120; i++) {
    zm.dogRound = 22;
    zm.spLast = 'fog';
    begin(world, 22);
    assert.ok(zm.sp, '輪到了就一定有');
    assert.notEqual(zm.sp, 'fog', '不會連續兩次一樣');
    assert.notEqual(zm.sp, 'blackout', '沒開過發電機不會停電');
    seen.add(zm.sp);
  }
  for (const k of SPECIAL_KINDS) if (k !== 'fog' && k !== 'blackout') assert.ok(seen.has(k), k);
  // 還沒解鎖的不會出現（第 7 回合：只有野狗、跳屍、毒氣）
  for (let i = 0; i < 60; i++) {
    zm.dogRound = 7;
    zm.spLast = null;
    begin(world, 7);
    assert.ok(SPECIALS[zm.sp].from <= 7, zm.sp);
  }
  zm.power = true;
  let black = false;
  for (let i = 0; i < 120 && !black; i++) {
    zm.dogRound = 22;
    zm.power = true;
    zm.spLast = null;
    begin(world, 22);
    black = zm.sp === 'blackout';
  }
  assert.ok(black, '有電之後會停電');
});

test('特殊回合：測試開關（暫停選單）下一回合一定是選的那一種，Boss 回合也一樣（這一回合沒有 Boss）；原本排好的特殊回合不變', () => {
  const world = calm();
  const zm = world.zm;
  const planned = zm.dogRound;
  begin(world, 2, 'fog');
  assert.equal(zm.sp, 'fog');
  killAll(world);
  assert.equal(zm.dogRound, planned, '原本排好的不變');
  begin(world, 10, 'silent');
  assert.equal(zm.sp, 'silent');
  assert.equal(zm.bossPending, null, '沒有 Boss');
  assert.ok(world.events.some((e) => e.type === 'zround' && e.sp === 'silent'));
});

test('跳屍回合：全部是跳屍，直接出現在屋子裡；毒氣回合：全部是爬屍，死掉留下一團毒氣（扣血、不會變慢）', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  begin(world, 9, 'jumper');
  assert.equal(world.zm.toSpawn, Math.round(dogCount(9, 1) * SPECIALS.jumper.count));
  runSpawns(world, 4);
  const js = horde(world);
  assert.ok(js.length >= 3);
  for (const e of js) {
    assert.equal(e.type, 'jumper');
    assert.equal(e.zstate, 'in');
    assert.ok(AREAS.some((a) => e.x >= a.x && e.x < a.x + a.w + 1 && e.y >= a.y && e.y < a.y + a.h + 1), '在屋子裡');
  }
  assert.ok(world.events.some((e) => e.type === 'zjump'));
  killAll(world);
  assert.ok(world.zm.drops.some((d) => d.kind === 'ammo'), '結束掉彈藥補滿');
  // 毒氣
  const w2 = calm();
  const q = w2.player;
  lobby(w2);
  begin(w2, 9, 'crawler');
  assert.equal(w2.zm.toSpawn, Math.round(roundCount(9, 1) * SPECIALS.crawler.count));
  runSpawns(w2, 3);
  assert.ok(horde(w2).every((e) => e.type === 'crawler'));
  for (const e of horde(w2)) e.despawn = true;
  const c = spawnAt(w2, 'crawler', q.x, q.y, { speed: 0 });
  kill(w2, c, q);
  const gas = w2.zm.acids.find((a) => a.gas);
  assert.ok(gas, '留下一團毒氣');
  q.hp = q.maxHp = 100;
  w2.zm.toSpawn = 0;
  steps(w2, SIM_HZ * 2);
  assert.ok(q.hp < 100, '站在毒氣裡扣血');
  assert.ok(!(q.zslow > w2.time), '不會變慢');
});

test('爆屍回合：全部是爆屍、走得比較快、數量比較少；濃霧回合：全部是隱形屍', () => {
  const world = calm();
  lobby(world);
  begin(world, 12, 'bloater');
  assert.equal(world.zm.toSpawn, Math.round(roundCount(12, 1) * SPECIALS.bloater.count));
  runSpawns(world, 4);
  const bs = horde(world);
  assert.ok(bs.length >= 3);
  assert.ok(bs.every((e) => e.type === 'bloater'));
  assert.ok(bs.some((e) => e.baseSpeed > 2.4), '比平常的爆屍快（平常最快 2.4）');
  assert.ok(bs.every((e) => e.baseSpeed <= SPECIALS.bloater.maxSpeed));
  killAll(world);
  begin(world, 13, 'fog');
  runSpawns(world, 4);
  assert.ok(horde(world).length >= 3);
  assert.ok(horde(world).every((e) => e.type === 'shade'));
});

test('屍潮回合：不算隻數，殭屍一直來；撐過 60 秒，場上的全部退回霧裡（不算分數），這一回合結束、掉彈藥補滿', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  begin(world, 11, 'horde');
  const zm = world.zm;
  assert.ok(zm.toSpawn > 1000);
  assert.equal(zm.hordeT, SPECIALS.horde.dur);
  for (let i = 0; i < SIM_HZ * 30; i++) steps(world, 1);
  const mid = horde(world).length;
  assert.ok(mid >= 10, `場上 ${mid} 隻`);
  assert.equal(zombiesLeft(world), mid, '剩幾隻只算場上的');
  const pts = p.pts;
  for (let i = 0; i < SIM_HZ * 31 && zm.state === 'active'; i++) steps(world, 1);
  assert.equal(zm.state, 'break', '時間到就結束');
  assert.equal(p.pts, pts, '退走的不算分數');
  assert.ok(world.events.some((e) => e.type === 'zroundEnd' && e.sp === 'horde'), '回合結束的事件帶著屍潮（提示不一樣）');
  assert.ok(world.events.filter((e) => e.type === 'zretreat').length >= mid - 5);
  assert.ok(zm.drops.some((d) => d.kind === 'ammo'));
  assert.equal(zm.sp, null);
});

test('停電回合（0.47）：連 3 回合沒有電、發電機修不好（能力飲料機連自救、強化台、陷阱都不能用），撐過第 3 回合自動恢復', () => {
  const world = calm();
  const p = world.player;
  const zm = world.zm;
  zm.power = true;
  begin(world, 11, 'blackout');
  assert.equal(zm.power, false, '停電了');
  assert.equal(zm.dark, SPECIALS.blackout.rounds);
  assert.equal(SPECIALS.blackout.rounds, 3);
  assert.ok(world.events.some((e) => e.type === 'zpowerOff'));
  p.pts = 99999;
  zombieUse(world, p, { kind: 'zperk', perk: 'jug' });
  assert.ok(!(p.perks ?? []).includes('jug'), '沒有電不能喝');
  zombieUse(world, p, { kind: 'zperk', perk: 'revive' });
  assert.ok(!(p.perks ?? []).includes('revive'), '停電：連自救也不能買');
  zombieUse(world, p, { kind: 'zpower' });
  assert.equal(zm.power, false, '發電機修不好');
  assert.equal(p.pts, 99999);
  for (let r = 0; r < 3; r++) {
    assert.equal(zm.round, 11 + r);
    assert.ok(zm.dark > 0 && !zm.power, `第 ${11 + r} 回合還在停電`);
    killAll(world);
    assert.equal(zm.state, 'break');
    if (r === 2) break;
    assert.ok(zm.dark > 0 && !zm.power, '中間休息還是停電');
    zm.timer = 0;
    steps(world, 1);
    assert.equal(zm.sp, null, '後面兩回合是一般的回合（只是停電）');
  }
  assert.equal(zm.dark, 0);
  assert.equal(zm.power, true, '撐過第 3 回合：電來了');
  assert.ok(world.events.some((e) => e.type === 'zpower' && e.back && e.on));
  zombieUse(world, p, { kind: 'zperk', perk: 'jug' });
  assert.ok(p.perks.includes('jug'), '又可以喝了');
  // 停電前沒有電（測試開關叫出來的）：停完只是燈亮，發電機還要自己開
  const w2 = calm(7);
  begin(w2, 11, 'blackout');
  assert.equal(w2.zm.dark, 3);
  for (let r = 0; r < 3; r++) {
    killAll(w2);
    if (r < 2) {
      w2.zm.timer = 0;
      steps(w2, 1);
    }
  }
  assert.equal(w2.zm.dark, 0);
  assert.equal(w2.zm.power, false);
  zombieUse(w2, w2.player, { kind: 'zpower' });
  assert.equal(w2.zm.power, true, '停完可以自己開發電機');
});

test('靜音回合：殭屍看不見，站著不動就不會被發現；開槍、走路的聲音會被聽到（蹲著走不會）；貼得很近就知道', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  begin(world, 9, 'silent');
  const zm = world.zm;
  zm.toSpawn = 0;
  for (const e of horde(world)) e.despawn = true;
  const z = spawnAt(world, 'zombie', p.x + 8, p.y, { speed: 2 });
  steps(world, SIM_HZ * 3);
  assert.equal(z.rageId, null, '站著不動：沒發現');
  assert.ok(Math.hypot(z.x - p.x, z.y - p.y) > SILENT.touch, '沒有走過來');
  // 蹲著走：不會被聽到
  p.crouching = true;
  for (let i = 0; i < SIM_HZ * 2; i++) steps(world, 1, { moveY: i < SIM_HZ ? -1 : 1 });
  assert.equal(z.heard ?? null, null, '蹲著走不會被聽到');
  // 開槍：被聽到，追過來
  p.crouching = false;
  emitNoise(world, p.x, p.y, 40, 'gun', p.id);
  steps(world, 1);
  assert.equal(z.rageId, p.id, '聽到槍聲：追過來');
  // 走遠了、沒再出聲：忘掉，走到聽到的地方找
  p.x = p.px = p.x - 14;
  steps(world, Math.ceil(SIM_HZ * (SILENT.chase + 0.5)));
  assert.equal(z.rageId, null, '追丟了');
  // 貼得很近：知道
  z.x = z.px = p.x + 1.5;
  z.y = z.py = p.y;
  steps(world, 1);
  assert.equal(z.rageId, p.id, '貼得很近就知道');
});

test('連線：特殊回合的種類、屍潮的倒數、毒氣送給加入的人；測試開關誰都按不了（0.53）；新的事件檢查過才用', () => {
  const KEY = 'k'.repeat(24);
  const h = new GameHost({ seed: 81, code: '123456', map: 'asylum', hostKey: KEY });
  const msgs = [[], []];
  const sess = [0, 1].map((k) => h.connect((t) => msgs[k].push(JSON.parse(t)), () => {}));
  sess.forEach((s, k) => h.message(s, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: k ? '小華' : '小明', ...(k ? {} : { hostKey: KEY }) })));
  const w = msgs[0].find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  const zm = h.world.zm;
  // 只有房主（第一個進來的）按得到
  const host = sess.find((s) => s.isHost);
  const guest = sess.find((s) => !s.isHost);
  h.message(guest, JSON.stringify({ t: 'sp', k: 'fog' }));
  assert.equal(zm.spForce, null, '不是房主：不理');
  h.message(host, JSON.stringify({ t: 'sp', k: 'nope' }));
  assert.equal(zm.spForce, null, '不認得的種類：不理');
  h.message(host, JSON.stringify({ t: 'sp', k: 'horde' }));
  assert.equal(zm.spForce, null, '0.53：房主送也沒有用（測試只在測試房間）');
  zm.sp = 'horde';
  zm.state = 'active';
  zm.hordeT = 42;
  zm.toSpawn = 100; // 回合不要結束
  zm.spawnT = 1e9;
  zm.acids.push({ x: 10, y: 10, t: 0, dur: 6, r: 1.3, dps: 8, owner: -1, type: 'crawler', gas: true });
  h.tick();
  applySnapshot(mirror, msgs[0].at(-1));
  assert.equal(mirror.zm.sp, 'horde');
  assert.ok(Math.abs(mirror.zm.hordeT - 42) < 0.1);
  assert.ok(mirror.zm.acids.some((a) => a.gas));
  // 壞掉的資料
  applySnapshot(mirror, { t: 's', k: 1, tm: 3, e: [], b: [], c: [], ev: [], zm: { sk: 99, ht: 1e9 } });
  assert.equal(mirror.zm.sp, null);
  assert.equal(mirror.zm.hordeT, 0);
  applySnapshot(mirror, { t: 's', k: 1, tm: 4, e: [], b: [], c: [], ev: [], zm: { sk: 6, ht: 1e9 } });
  assert.equal(mirror.zm.sp, SPECIAL_KINDS[6]);
  if (mirror.zm.sp === 'horde') assert.equal(mirror.zm.hordeT, SPECIALS.horde.dur);
  const ev = cleanEvents([
    { type: 'zround', round: 3, dogs: false, ot: false, sp: 'fog' }, { type: 'zround', round: 4, sp: 'x' },
    { type: 'zpowerOff' }, { type: 'zroundEnd', round: 5, sp: 'horde' }, { type: 'zretreat', x: 1, y: 2 }, { type: 'zjump', x: 'a', y: 1 },
  ], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zround', 'zround', 'zpowerOff', 'zroundEnd', 'zretreat']);
  assert.equal(ev[3].sp, 'horde');
  assert.equal(ev[0].sp, 'fog');
  assert.equal(ev[1].sp ?? null, null, '不認得的種類：當作沒有');
});

// ---------- 審查後補的 ----------

test('特殊回合：最後一隻死在窗外，彈藥補滿掉在那扇窗的裡面（撿得到）', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  begin(world, 9, 'crawler');
  const zm = world.zm;
  zm.toSpawn = 0;
  for (const e of horde(world)) e.despawn = true; // 不要先走一步（場上沒有殭屍，回合就結束了）
  const w = zm.windows[0];
  const z = spawnAt(world, 'crawler', w.sx, w.sy, { zstate: 'out', win: w.i, speed: 0 });
  kill(world, z);
  steps(world, 3);
  assert.equal(zm.state, 'break');
  const d = zm.drops.find((k) => k.kind === 'ammo');
  assert.ok(d, '掉了彈藥補滿');
  assert.ok(Math.hypot(d.x - w.ix, d.y - w.iy) < 0.01, '在窗戶裡面');
  assert.ok(!world.map.isSolid(Math.floor(d.x), Math.floor(d.y)));
});

test('靜音回合：在晃的殭屍旁邊有機槍塔會打它；機槍塔的槍聲引牠們過去，不是直接去追放的人', () => {
  const world = calm();
  const p = world.player;
  lobby(world);
  begin(world, 9, 'silent');
  const zm = world.zm;
  zm.toSpawn = 0;
  for (const e of horde(world)) e.despawn = true;
  const k = { id: 77, owner: p.id, x: p.x + 4, y: p.y, angle: 0, hp: 1200, broken: false, cd: 1e9, hitT: -1 };
  zm.turrets.push(k);
  const z = spawnAt(world, 'zombie', k.x + 1.2, k.y, { speed: 2, dmg: 40 });
  for (let i = 0; i < SIM_HZ * 4; i++) steps(world, 1);
  assert.ok(k.hp < 1200, '打機槍塔');
  assert.equal(z.rageId, null, '沒有發現人');
  // 槍聲：記在機槍塔的位置，不會直接追放的人
  z.heard = null;
  const n = emitNoise(world, k.x, k.y, 40, 'gun', p.id);
  n.turret = true;
  steps(world, 1);
  assert.equal(z.rageId, null);
  assert.equal(z.heard?.id, -1);
});

test('測試開關：選的特殊回合不會被加班換掉；第 50 回合（最終 Boss）不換；停電時開著的陷阱也停', () => {
  // 加班的 2% 抽中也一樣是選的那一種（第 10 回合、種子 13 會抽中加班）
  const world = calm(13);
  const zm = world.zm;
  begin(world, 10, 'silent');
  assert.equal(zm.sp, 'silent');
  assert.equal(zm.ot, null);
  begin(world, 50, 'fog');
  assert.equal(zm.sp, null, '最終 Boss 回合不換');
  assert.equal(zm.bossPending?.type, 'mistmother');
  // 停電
  const w2 = calm();
  w2.zm.power = true;
  w2.zm.traps[0].left = 20;
  begin(w2, 11, 'blackout');
  assert.equal(w2.zm.traps[0].left, 0, '陷阱停了');
  assert.ok(w2.events.some((e) => e.type === 'ztrap' && e.on === false));
});
