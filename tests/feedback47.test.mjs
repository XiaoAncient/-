import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, addPlayer } from '../src/sim/world.js';
import { openBuyDoor, skipToRound, zombieUse, updateZombieMode, pickType, speedFor, roundHp, ZM, TURRET, FLAME, TURRET_LV, turretLevel, turretLv, upgradePrice, SPECIAL_SPEED, SPECIAL_MAX } from '../src/sim/zombies.js';
import { BUY_DOORS, ASYLUM_SPAWNS, ASYLUM_BOX, TURRET_UP, FLAME_UP, TURRET_MAX_LV, TURRET_FIX, FLAME_FUEL, TRAP, DROP_KINDS } from '../src/data/asylum.js';
import { ENEMIES } from '../src/data/enemies.js';
import { SPECIALS } from '../src/data/specials.js';
import { findInteractable } from '../src/sim/containers.js';
import { makeBeast } from '../src/sim/beasts.js';
import { combatant, addEntity } from '../src/sim/entity.js';
import { dealDamage } from '../src/sim/combat.js';
import { Rng } from '../src/sim/rng.js';
import { promptText } from '../src/ui/hud.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION, SIM_HZ, SIM_DT } from '../src/config.js';

// 0.47：卡住的原因（提示文字出錯）、機槍塔／火焰塔升級、盔甲屍的防彈衣、防火屍、特殊殭屍跑快一點、鉤子快一點、
// 陷阱慢慢扣血、特殊效果少掉一點、殭屍沒有上限、停電連 3 回合（停電的測試在 zombies11）

function calm(seed = 5) {
  const world = createWorld(seed, null, { map: 'asylum' });
  world.zm.timer = 1e9;
  for (let i = 0; i < BUY_DOORS.length; i++) openBuyDoor(world, i, null);
  const p = world.player;
  const s = ASYLUM_SPAWNS[0];
  p.x = p.px = s.x + 0.5;
  p.y = p.py = s.y + 0.5;
  p.angle = 0;
  p.hp = p.maxHp = 1e9;
  return world;
}
function steps(world, n, input = {}) {
  const p = world.player;
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), aimX: p.x + Math.cos(p.angle) * 3, aimY: p.y + Math.sin(p.angle) * 3, ...input });
}
function pressE(world) {
  steps(world, 1, { interactPressed: true, interactHeld: true });
  steps(world, 1);
}
function spawnAt(world, type, x, y, extra = {}) {
  const e = addEntity(world, combatant(makeBeast(type, { x, y, angle: Math.PI }, new Rng(1))));
  Object.assign(e, { horde: true, hp: 1e6, maxHp: 1e6, lastHp: 1e6, dmg: 0, zstate: 'in', win: -1, groanT: 99, prog: { x, y, t: world.time } }, extra);
  e.speed = e.baseSpeed = extra.speed ?? 0;
  return e;
}
// 放一座（kind：1 機槍塔、2 火焰塔），lv 級
function place(world, kind = 1, lv = 1) {
  const p = world.player;
  p.zturret = kind;
  p.zturretLv = lv;
  steps(world, 1, { placePressed: true });
  const k = world.zm.turrets.at(-1);
  assert.ok(k, '放好了');
  return k;
}
const HIT = { name: '測試', rarity: 'common' };
const horde = (world) => world.entities.filter((e) => e.horde && !e.dead && !e.despawn);
function kill(world, e, by = world.player) {
  const ev0 = world.events.length;
  dealDamage(world, e, 1e9, by, HIT);
  updateZombieMode(world, SIM_DT, ev0);
}

// ---------- 卡住的原因 ----------

test('提示文字（0.47：靠近沒開的發電機、要修理／加燃料的砲塔、身上帶著砲塔時畫面會停住）：療養院每一格面前的東西都寫得出來，不會出錯', () => {
  const world = calm();
  const p = world.player;
  const mate = addPlayer(world, { name: '小華' });
  const s = ASYLUM_SPAWNS[0];
  // 自己壞掉的機槍塔、隊友燃料不夠的火焰塔、隊友 Lv3 的機槍塔、自己 Lv5 的火焰塔
  world.zm.turrets.push(
    { id: 101, owner: p.id, kind: 'mg', x: s.x + 3.5, y: s.y + 0.5, angle: 0, hp: 0, broken: true, cd: 0, level: 2 },
    { id: 102, owner: mate.id, kind: 'flame', x: s.x + 0.5, y: s.y + 3.5, angle: 0, hp: FLAME.hp, broken: false, cd: 0, fuel: FLAME.fuel * 0.3, firing: false, tickT: 0, level: 1 },
    { id: 103, owner: mate.id, kind: 'mg', x: s.x - 2.5, y: s.y + 0.5, angle: 0, hp: TURRET.hp, broken: false, cd: 0, level: 3 },
    { id: 104, owner: p.id, kind: 'flame', x: s.x + 0.5, y: s.y - 2.5, angle: 0, hp: FLAME.hp, broken: false, cd: 0, fuel: FLAME.fuel, firing: false, tickT: 0, level: 5 },
  );
  const seen = new Map();
  const sweep = (label) => {
    for (let y = ASYLUM_BOX.y; y < ASYLUM_BOX.y + ASYLUM_BOX.h; y++) {
      for (let x = ASYLUM_BOX.x; x < ASYLUM_BOX.x + ASYLUM_BOX.w; x++) {
        if (world.map.isSolid(x, y)) continue;
        p.x = p.px = x + 0.5;
        p.y = p.py = y + 0.5;
        for (let a = 0; a < 4; a++) {
          p.angle = (a * Math.PI) / 2;
          const t = findInteractable(world, p);
          if (!t) continue;
          let text;
          assert.doesNotThrow(() => (text = promptText(t, world)), `${label}：${t.kind}`);
          assert.equal(typeof text, 'string');
          if (!seen.has(t.kind)) seen.set(t.kind, text);
        }
      }
    }
  };
  sweep('平常');
  p.zturret = 2; // 身上帶著火焰塔
  sweep('身上帶著火焰塔');
  p.zturret = 0;
  world.zm.dark = 2; // 停電中
  sweep('停電');
  for (const k of ['zpower', 'zfix', 'zfuel', 'zup', 'zturret', 'zperk', 'zpap', 'ztrap', 'zbuy', 'zammo', 'zwindow']) assert.ok(seen.has(k), `看過 ${k}`);
  // 幾個會出錯的：寫對了
  assert.match(promptText({ kind: 'zpower', on: false }, { ...world, zm: { ...world.zm, dark: 0 } }), /開啟發電機/);
  assert.match(promptText({ kind: 'zpower', on: false }, world), /修不好（還要撐 2 回合）/);
  assert.match(promptText({ kind: 'zfix', owner: mate.id, price: TURRET_FIX, tkind: 'mg' }, world), /修理機槍塔（小華 的）/);
  assert.match(promptText({ kind: 'zfuel', owner: p.id, price: FLAME_FUEL, fuel: 0.3 }, world), /^E　幫火焰塔加燃料.*30%/);
  assert.match(promptText({ kind: 'zup', owner: mate.id, price: TURRET_UP[2], tkind: 'mg', level: 3 }, world), /升級機槍塔（小華 的）：Lv3 → Lv4（2000 分）/);
  p.zturret = 2;
  assert.match(promptText({ kind: 'zturret', tkind: 'mg', has: true }, world), /身上已經帶著一座火焰塔/);
  assert.match(promptText({ kind: 'zperk', perk: 'jug', power: false }, world), /停電中/);
  assert.equal(promptText(null, world), '');
  assert.doesNotThrow(() => promptText({ kind: 'zfix', owner: 1, price: 1 }), '沒有 world 也不會出錯');
});

// ---------- 砲塔升級 ----------

test('機槍塔升級（0.47）：買來是 Lv1；站在旁邊按 E 升級（1000／1500／2000／2500 分），Lv5 是原本的強度；收回再放下等級不變；隊友也可以幫忙升', () => {
  assert.equal(TURRET_MAX_LV, 5);
  assert.deepEqual(TURRET_UP, [1000, 1500, 2000, 2500]);
  assert.deepEqual(FLAME_UP, [1500, 2000, 2500, 3000]);
  for (const k of ['turn', 'rate', 'dmg']) {
    assert.equal(TURRET_LV[k].length, TURRET_MAX_LV);
    assert.equal(TURRET_LV[k][TURRET_MAX_LV - 1], 1, `Lv5 的${k}是原本的`);
    assert.ok(TURRET_LV[k][0] < 1, 'Lv1 比較弱');
    for (let i = 1; i < TURRET_MAX_LV; i++) assert.ok(TURRET_LV[k][i] > TURRET_LV[k][i - 1], '每一級都變強');
  }
  const world = calm();
  const p = world.player;
  p.pts = 100000;
  const k = place(world, 1, 1);
  assert.equal(turretLevel(k), 1);
  let t = findInteractable(world, p);
  assert.equal(t.kind, 'zup');
  assert.equal(t.level, 1);
  assert.equal(t.price, TURRET_UP[0]);
  for (let lv = 1; lv < TURRET_MAX_LV; lv++) {
    const before = p.pts;
    pressE(world);
    assert.equal(k.level, lv + 1);
    assert.equal(before - p.pts, TURRET_UP[lv - 1]);
  }
  assert.ok(world.events.some((e) => e.type === 'zturretUp' && e.id === p.id && e.level === 5));
  t = findInteractable(world, p);
  assert.ok(!t || t.kind !== 'zup', '最高級了：不再問要不要升');
  assert.equal(upgradePrice(k), 0);
  // 收回、再放下：還是 Lv5
  steps(world, 1, { placePressed: true });
  assert.equal(p.zturret, 1);
  assert.equal(p.zturretLv, 5);
  steps(world, 1, { placePressed: true });
  assert.equal(world.zm.turrets[0].level, 5);
  assert.equal(p.zturretLv, null);
  // 買新的：Lv1
  const w2 = calm();
  const q = w2.player;
  q.pts = 99999;
  zombieUse(w2, q, { kind: 'zturret', tkind: 'mg', x: 0, y: 0 });
  assert.equal(q.zturretLv, 1);
  // 隊友幫忙升：隊友付錢，砲塔還是放的人的
  const mate = addPlayer(w2, { name: '小華' });
  mate.pts = 5000;
  const k2 = place(w2, 1, 2);
  zombieUse(w2, mate, { kind: 'zup', id: k2.id });
  assert.equal(k2.level, 3);
  assert.equal(mate.pts, 5000 - TURRET_UP[1]);
  assert.equal(k2.owner, q.id);
  // 壞掉的：先修（不會問升級）；錢不夠不能升
  k2.broken = true;
  q.x = q.px = k2.x - 0.8;
  q.y = q.py = k2.y;
  q.angle = 0;
  assert.equal(findInteractable(w2, q).kind, 'zfix');
  zombieUse(w2, mate, { kind: 'zup', id: k2.id });
  assert.equal(k2.level, 3, '壞掉的不能升');
  k2.broken = false;
  mate.pts = 10;
  zombieUse(w2, mate, { kind: 'zup', id: k2.id });
  assert.equal(k2.level, 3, '分數不夠');
});

test('機槍塔等級：Lv1 轉得慢一半、射速 6 成、傷害一半；Lv5 和原本一樣', () => {
  function run(lv) {
    const world = calm();
    world.zm.round = 10;
    const k = place(world, 1, lv);
    const z = spawnAt(world, 'zombie', k.x + 6, k.y);
    k.angle = Math.atan2(z.y - k.y, z.x - k.x) + Math.PI; // 背對著
    const a0 = k.angle;
    steps(world, Math.round(SIM_HZ * 0.25));
    const turned = Math.abs(k.angle - a0);
    for (let i = 0; i < SIM_HZ * 2; i++) steps(world, 1); // 轉過去
    const ev0 = world.events.length;
    let dmg = 0;
    for (let i = 0; i < SIM_HZ * 3; i++) {
      steps(world, 1);
      const b = world.bullets.find((q) => q.turret);
      if (b) dmg = b.dmg;
    }
    const shots = world.events.slice(ev0).filter((e) => e.type === 'muzzle' && e.id === -1).length;
    return { turned, shots, dmg };
  }
  const a = run(1);
  const b = run(5);
  assert.ok(Math.abs(a.turned / b.turned - 0.5) < 0.05, `轉速 ${a.turned.toFixed(2)} / ${b.turned.toFixed(2)}`);
  assert.ok(Math.abs(a.shots / b.shots - 0.6) < 0.08, `射速 ${a.shots} / ${b.shots}`);
  assert.ok(Math.abs(a.dmg / b.dmg - 0.5) < 1e-9, `傷害 ${a.dmg} / ${b.dmg}`);
  assert.ok(Math.abs(b.shots - (TURRET.rpm / 60) * 3) <= 2, 'Lv5：原本的射速');
});

test('火焰塔等級：Lv1 燒得比較慢（6 成）、比較不痛（一半，著火也是）；升級價錢 1500／2000／2500／3000', () => {
  function run(lv) {
    const world = calm();
    world.zm.round = 10;
    const k = place(world, 2, lv);
    const z = spawnAt(world, 'zombie', k.x + 2.5, k.y);
    k.angle = Math.atan2(z.y - k.y, z.x - k.x);
    const ev0 = world.events.length;
    steps(world, SIM_HZ * 3);
    const L = turretLv(k);
    const direct = Math.max(FLAME.minDmg, roundHp(10) * FLAME.dmg) * L.dmg;
    const hits = world.events.slice(ev0).filter((e) => e.type === 'hit' && e.id === z.id && Math.abs(e.damage - direct) < 1e-6).length;
    return { hits, direct, burn: z.burn?.dps ?? 0, price: upgradePrice(k) };
  }
  const a = run(1);
  const b = run(5);
  assert.ok(Math.abs(a.hits / b.hits - 0.6) < 0.1, `燒幾次 ${a.hits} / ${b.hits}`);
  assert.ok(Math.abs(a.direct / b.direct - 0.5) < 1e-9);
  assert.ok(Math.abs(a.burn / b.burn - 0.5) < 1e-9, '著火也是一半');
  assert.equal(a.price, FLAME_UP[0]);
  assert.equal(b.price, 0);
  // 燃料不到九成：先問要不要加燃料（不是升級）
  const world = calm();
  const k = place(world, 2, 1);
  k.fuel = FLAME.fuel * 0.5;
  assert.equal(findInteractable(world, world.player).kind, 'zfuel');
  k.fuel = FLAME.fuel;
  assert.equal(findInteractable(world, world.player).kind, 'zup');
});

test('連線：砲塔的等級送給加入的人（亂的當作 Lv1）；升級、防彈衣壞掉、停電的事件、停電還剩幾回合檢查過才用', () => {
  const h = new GameHost({ seed: 81, code: '123456', map: 'asylum' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const w = msgs.find((m) => m.t === 'w');
  const me = h.world.byId.get(w.id);
  const mirror = createMirror(w.seed, w.id, w.mapId);
  h.world.zm.turrets.push({ id: 5, kind: 'mg', owner: me.id, x: me.x + 1, y: me.y, angle: 0, hp: TURRET.hp, broken: false, cd: 0, level: 4 });
  h.world.zm.dark = 2;
  const a = addEntity(h.world, combatant(makeBeast('armored', { x: me.x + 2, y: me.y, angle: 0 }, new Rng(1))));
  Object.assign(a, { horde: true, hp: 100, maxHp: 100, lastHp: 100, vest: 0, zstate: 'in', win: -1, groanT: 99, prog: { x: a.x, y: a.y, t: 0 } });
  h.tick();
  applySnapshot(mirror, msgs.at(-1));
  assert.equal(mirror.zm.turrets[0].level, 4);
  assert.equal(mirror.zm.dark, 2);
  assert.equal(mirror.byId.get(a.id)?.vestOff, true, '防彈衣壞了');
  // 加入的人看到的提示：升級的價錢
  const t = findInteractable(mirror, { ...mirror.player, x: me.x + 0.2, y: me.y, angle: 0 });
  assert.equal(t?.kind, 'zup');
  assert.equal(t.price, TURRET_UP[3]);
  // 壞掉的資料
  applySnapshot(mirror, { t: 's', k: 1, tm: 2, e: [], b: [], c: [], ev: [], zm: { dk: 99, tu: [[1, 2, 3, 0, 50, 7, 0, 0, 0, 0, 'x'], [2, 2, 3, 0, 50, 7, 0, 0, 0, 0, 99], [3, 2, 3, 0, 50, 7, 0, 0, 0, 0, -3]] } });
  assert.deepEqual(mirror.zm.turrets.map((k) => k.level), [1, 5, 1]);
  assert.ok(mirror.zm.dark <= 9);
  const ev = cleanEvents([{ type: 'zturretUp', id: 1, x: 1, y: 2, level: 3, flame: true }, { type: 'zvest', x: 1, y: 2 }, { type: 'zvest', x: 'a', y: 2 }, { type: 'zpower', by: -1, back: true, on: 1 }], 96, 76);
  assert.deepEqual(ev.map((e) => e.type), ['zturretUp', 'zvest', 'zpower']);
  assert.equal(ev[0].level, 3);
  assert.equal(ev[2].back, true);
  assert.equal(ev[2].on, false, '不是 true 就當 false');
});

// ---------- 殭屍 ----------

// 照回合正常出怪，直到出現這一種
function spawnUntil(world, r, type) {
  skipToRound(world, r);
  steps(world, 1);
  for (let i = 0; i < SIM_HZ * 20; i++) {
    const e = horde(world).find((q) => q.type === type);
    if (e) return e;
    world.zm.spawnT = Math.min(world.zm.spawnT, 0.05);
    world.zm.toSpawn = Math.max(world.zm.toSpawn, 10);
    steps(world, 1);
  }
  return null;
}

test('盔甲屍（0.47）：防彈衣先吃掉身體的傷害，吃滿跟牠的生命一樣多才壞掉（壞了子彈不再被擋）；爆頭、火燒直接扣血', () => {
  const world = calm();
  const a = spawnUntil(world, 22, 'armored');
  assert.ok(a, '出現盔甲屍');
  const max = a.maxHp;
  assert.equal(a.vest, max, '防彈衣跟生命一樣多');
  assert.equal(a.hide, ENEMIES.armored.hide);
  const p = world.player;
  const hp = a.hp;
  dealDamage(world, a, max * 0.6, p, HIT);
  assert.equal(a.hp, hp, '打身體：打在防彈衣上');
  assert.ok(Math.abs(a.vest - max * 0.4) < 1e-6);
  dealDamage(world, a, 10, p, HIT, { headshot: true });
  assert.equal(a.hp, hp - 10, '爆頭直接扣血');
  dealDamage(world, a, 5, p, HIT, { fire: true });
  assert.equal(a.hp, hp - 15, '火燒直接扣血');
  assert.ok(Math.abs(a.vest - max * 0.4) < 1e-6);
  const ev0 = world.events.length;
  dealDamage(world, a, max * 0.5, p, HIT);
  assert.equal(a.vest, 0, '防彈衣壞了');
  assert.equal(a.hide, 0, '壞了：子彈不再被擋');
  assert.ok(Math.abs(a.hp - (hp - 15 - max * 0.1)) < 1e-6, '多出來的扣在生命上');
  assert.ok(world.events.slice(ev0).some((e) => e.type === 'zvest'));
  // 一擊必殺：防彈衣還在也一下死
  const b = spawnAt(world, 'armored', p.x + 3, p.y, { hp: 500, maxHp: 500, lastHp: 500, vest: 500 });
  world.zm.insta = 5;
  dealDamage(world, b, 1, p, HIT);
  assert.ok(b.dead, '一擊必殺');
  world.zm.insta = 0;
  // 其他殭屍沒有防彈衣
  const others = horde(world).filter((q) => q.type !== 'armored');
  assert.ok(others.length > 0);
  for (const q of others) assert.ok(!(q.vest > 0), `${q.type} 沒有防彈衣`);
});

test('防火屍（0.47）：第 8 回合開始出現；不怕火（汽油彈、火牆陷阱燒不到，火焰塔一下只扣 1 點）；火焰塔先燒別的殭屍', () => {
  assert.equal(ENEMIES.fireman.name, '防火屍');
  assert.equal(ENEMIES.fireman.fireproof, true);
  const rng = new Rng(3);
  let early = 0;
  let late = 0;
  for (let i = 0; i < 4000; i++) {
    if (pickType(rng, 7) === 'fireman') early++;
    if (pickType(rng, 12) === 'fireman') late++;
  }
  assert.equal(early, 0, '第 7 回合還沒有');
  assert.ok(late > 100 && late < 400, `第 12 回合大約 4%（${late}/4000）`);
  const world = calm();
  const f = spawnUntil(world, 12, 'fireman');
  assert.ok(f, '出現防火屍');
  assert.equal(f.fireImmune, true);
  assert.ok(!f.aflame, '身上沒有著火（不是焚化爐屍）');
  const hp = f.hp;
  dealDamage(world, f, 50, world.player, { name: '汽油彈', rarity: 'common' }, { fire: true });
  assert.equal(f.hp, hp, '火燒不到');
  dealDamage(world, f, 50, world.player, HIT);
  assert.equal(f.hp, hp - 50, '子彈打得到');
  // 火焰塔：防火屍比較近，還是先燒旁邊的殭屍；只剩防火屍才燒牠（一下 1 點）
  const w2 = calm();
  w2.zm.round = 12;
  const k = place(w2, 2, 5);
  k.angle = 0;
  const fm = spawnAt(w2, 'fireman', k.x + 2, k.y, { fireImmune: true });
  const z = spawnAt(w2, 'zombie', k.x, k.y + 4);
  steps(w2, SIM_HZ * 2);
  assert.ok(z.hp < z.maxHp, '先燒會燒的');
  assert.ok(Math.abs(Math.atan2(Math.sin(k.angle - Math.PI / 2), Math.cos(k.angle - Math.PI / 2))) < FLAME.aim, '對著別的殭屍');
  z.despawn = true;
  const before = fm.hp;
  steps(w2, SIM_HZ * 2);
  assert.ok(fm.hp < before, '只剩防火屍：燒牠');
  assert.ok(before - fm.hp <= Math.ceil((SIM_HZ * 2 * SIM_DT) / FLAME.tick) + 1, '一下 1 點');
  assert.equal(fm.burn ?? null, null, '不會著火');
  assert.ok(!(fm.zslowUntil > w2.time), '不會變慢');
});

test('特殊殭屍跑快一點（0.47：× 1.1；霧屍、野狗不變）；勾人屍的鉤子飛得更快', () => {
  assert.equal(SPECIAL_SPEED, 1.1);
  const rng = new Rng(4);
  for (let i = 0; i < 200; i++) {
    const r = speedFor('runner', rng, 10);
    assert.ok(r >= 4.3 * 1.1 - 1e-9 && r <= 4.8 * 1.1 + 1e-9, `跑屍 ${r}`);
    const z = speedFor('zombie', rng, 1);
    assert.ok(z >= 1.35 * 0.92 - 1e-9 && z <= 1.35 * 1.08 + 1e-9, `霧屍 ${z}`);
    const d = speedFor('dog', rng, 10);
    assert.ok(d >= 4.8 && d <= 5.2, `野狗 ${d}`);
    const s = speedFor('snagger', rng, 10);
    assert.ok(s >= 2.4 * 1.1 - 1e-9 && s <= 2.8 * 1.1 + 1e-9, `勾人屍 ${s}`);
  }
  assert.equal(ENEMIES.snagger.hook.speed, 24);
});

test('特殊效果少掉一點（0.47：一擊必殺、雙倍分數、全場爆炸、木板全修各少一半），彈藥補滿一樣', () => {
  const each = (k) => (ZM.drop * ZM.dropW[k]) / DROP_KINDS.reduce((s, q) => s + ZM.dropW[q], 0);
  assert.ok(Math.abs(each('ammo') - 0.005) < 1e-12, '彈藥補滿：打死一隻 0.5%（和以前一樣）');
  for (const k of ['insta', 'double', 'nuke', 'carpenter']) assert.ok(Math.abs(each(k) - 0.0025) < 1e-12, `${k}：0.25%（以前 0.5%）`);
  // 一定掉的時候：彈藥大約是其他每一種的兩倍
  const world = calm();
  const drop = ZM.drop;
  const cap = ZM.dropsPerRound;
  ZM.drop = 1;
  ZM.dropsPerRound = 1e9;
  try {
    skipToRound(world, 12);
    steps(world, 1);
    world.zm.toSpawn = 1e6;
    world.zm.spawnT = 1e9;
    for (let i = 0; i < 600; i++) kill(world, spawnAt(world, 'zombie', world.player.x + 3, world.player.y));
  } finally {
    ZM.drop = drop;
    ZM.dropsPerRound = cap;
  }
  const n = Object.fromEntries(DROP_KINDS.map((k) => [k, world.zm.drops.filter((d) => d.kind === k).length]));
  const total = Object.values(n).reduce((s, v) => s + v, 0);
  assert.ok(total >= 590, `掉了 ${total} 個`);
  assert.ok(n.ammo > 150 && n.ammo < 250, `彈藥 ${n.ammo}`);
  for (const k of ['insta', 'double', 'nuke', 'carpenter']) assert.ok(n[k] > 60 && n[k] < 140, `${k} ${n[k]}`);
});

test('陷阱（0.47）：殭屍走得慢的過不去、跑的過得去；火牆燒不到防火屍；殭屍數量沒有上限（場上可以超過 40 隻）', () => {
  // 走路的霧屍（1.35 格/秒）穿過 3 格深的門口要 2 秒多：死；跑屍（約 5 格/秒）不到 1 秒：還活著
  const hp = roundHp(10);
  const walk = (3 / 1.35) * TRAP.dps * hp;
  const run = (3 / (4.5 * SPECIAL_SPEED)) * TRAP.dps * hp;
  assert.ok(walk >= hp, '走路的過不去');
  assert.ok(run < hp * 0.65, '跑屍過得去');
  assert.equal(TRAP.tick, 0.25);
  assert.equal(ZM.maxAlive, Infinity);
  // 一直出怪（沒人打）：場上超過 40 隻
  const world = calm();
  skipToRound(world, 30);
  steps(world, 1);
  world.zm.toSpawn = 200;
  for (let i = 0; i < SIM_HZ * 6; i++) {
    world.zm.spawnT = Math.min(world.zm.spawnT, 0.02);
    steps(world, 1);
  }
  assert.ok(horde(world).length > 60, `場上 ${horde(world).length} 隻`);
});

// ---------- 審查後補的 ----------

test('全場爆炸：盔甲屍（防彈衣還在）也一起炸死', () => {
  const world = calm();
  skipToRound(world, 12);
  steps(world, 1);
  world.zm.toSpawn = 0;
  for (const e of horde(world)) e.despawn = true;
  const p = world.player;
  const a = spawnAt(world, 'armored', p.x + 3, p.y, { hp: 300, maxHp: 300, lastHp: 300, vest: 300 });
  const z = spawnAt(world, 'zombie', p.x + 4, p.y, { hp: 300, maxHp: 300, lastHp: 300 });
  world.zm.drops.push({ kind: 'nuke', x: p.x, y: p.y, t: 20 });
  steps(world, 2);
  assert.ok(z.dead && a.dead, '全部死掉');
});

test('出哪一種：後面的回合特殊殭屍最多 9 成，一般霧屍至少一成（加了防火屍、合作也一樣）', () => {
  for (const coop of [false, true]) {
    for (const r of [8, 15, 22, 40]) {
      const rng = new Rng(r + (coop ? 100 : 0));
      const n = {};
      const N = 20000;
      for (let i = 0; i < N; i++) {
        const t = pickType(rng, r, coop);
        n[t] = (n[t] ?? 0) + 1;
      }
      assert.ok((n.zombie ?? 0) / N >= 0.09, `第 ${r} 回合${coop ? '（合作）' : ''}：霧屍 ${(((n.zombie ?? 0) / N) * 100).toFixed(1)}%`);
      if (r >= 12) assert.ok((n.tank ?? 0) > 0 && (n.fireman ?? 0) > 0);
    }
  }
});

test('全滅了：停電不會留在結算畫面；汽油彈點不著防火屍（看不到火苗）', () => {
  const world = calm();
  world.zm.dark = 2;
  world.player.hp = 1;
  world.player.maxHp = 100;
  dealDamage(world, world.player, 1e9, { id: -9, kind: 'env', name: '測試', x: 0, y: 0 }, HIT);
  steps(world, 2);
  assert.ok(world.zm.over, '結束了');
  assert.equal(world.zm.dark, 0);
  const w2 = calm();
  const p = w2.player;
  const f = spawnAt(w2, 'fireman', p.x + 3, p.y, { fireImmune: true });
  w2.fires.push({ x: f.x, y: f.y, t: 0, dur: 5, r: 1.5, radius: 1.5, item: 'throw_molotov', owner: p.id, ox: p.x, oy: p.y, tick: 0 });
  steps(w2, SIM_HZ);
  assert.equal(f.burn ?? null, null, '沒有著火');
  assert.equal(f.hp, f.maxHp);
});

test('停電回合的說明：連 3 回合、修不好', () => {
  assert.match(SPECIALS.blackout.hint, /3 回合/);
  assert.match(SPECIALS.blackout.hint, /修不好/);
});
