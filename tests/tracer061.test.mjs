import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { makeItem } from '../src/sim/inventory.js';
import { fire, applyDamage, dealDamage } from '../src/sim/combat.js';
import { WEAPONS, AMMO, CALIBERS } from '../src/data/items.js';
import { TRACER_COLOR, BOLT_HEAD, TRACER_CALS, tracerTail } from '../src/data/tracers.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';

// 0.61：曳光照子彈的階級變色、拖尾照口徑；打在護甲上的聲音分五種（打穿、勉強打穿、大部分擋住、擦傷、彈開）

const field = () => createWorld(1, { map: new GameMap(40, 40), spawn: { x: 10.5, y: 10.5 }, npcSpawns: [] });

test('開槍：子彈記住子彈的階級、口徑；消音的記得是消音', () => {
  const w = field();
  const p = w.player;
  for (const [gun, ammo, quiet] of [['rifle_ar', 'ammo_556_hap', false], ['pistol_old', 'ammo_9mm', false], ['pistol_silenced', 'ammo_9mm_ap', true]]) {
    const it = makeItem(w, gun);
    it.ammoId = ammo;
    it.mag = 10;
    p.weapons[0] = it;
    p.slot = 0;
    p.fireCd = 0;
    w.bullets.length = 0;
    assert.ok(fire(w, p, 0, false, false), gun);
    const b = w.bullets[0];
    assert.equal(b.tier, AMMO[ammo].tier);
    assert.equal(b.cal, AMMO[ammo].caliber);
    assert.equal(Boolean(b.quiet), quiet, `${gun} 消音`);
  }
});

test('曳光的樣子：每一階都有顏色（彼此不一樣）、弩箭的箭頭也是；拖尾手槍短、步槍中、.308 長，金色的再長一點；口徑都認得', () => {
  const cols = [1, 2, 3, 4].map((t) => TRACER_COLOR[t]);
  assert.equal(new Set(cols).size, 4);
  for (const t of [1, 2, 4]) assert.ok(BOLT_HEAD[t]);
  assert.ok(tracerTail('9mm', 1) < tracerTail('556', 1) && tracerTail('556', 1) < tracerTail('308', 1));
  assert.ok(tracerTail('762', 4) > tracerTail('762', 3));
  assert.equal(tracerTail('nope', 1), 0.9);
  for (const cal of Object.keys(CALIBERS)) if (cal !== '40mm') assert.ok(TRACER_CALS.includes(cal), cal);
  for (const a of Object.values(AMMO)) if (!a.zombieOnly && a.caliber !== '40mm') assert.ok(Object.hasOwn(TRACER_COLOR, a.tier), `${a.name} 的階級有顏色`);
});

test('連線：房主送子彈的階級、口徑、消音；加入的人不認得的數字不採用', () => {
  const host = new GameHost({ seed: 5, code: '123456' });
  const sess = host.connect(() => {}, () => {});
  host.hello(sess, { t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' });
  const me = sess.player;
  host.world.bullets.push({ x: me.x + 2, y: me.y, px: me.x + 1.5, py: me.y, dx: 1, dy: 0, speed: 80, left: 30, traveled: 1, weapon: 'rifle_ar', tier: 3, cal: '762', quiet: true });
  const mirror = createMirror(5, me.id);
  applySnapshot(mirror, host.snapshot(sess, [], []));
  assert.equal(mirror.bullets.length, 1);
  assert.deepEqual([mirror.bullets[0].tier, mirror.bullets[0].cal, mirror.bullets[0].quiet], [3, '762', true]);
  const bad = createMirror(5, me.id);
  applySnapshot(bad, { t: 's', k: 1, b: [[1, 1, 1, 1, 1, 0, 0, 0, 9, '__proto__', 'x'], [1, 1, 1, 1, 1, 0, 0, 0, 2.5, 99, 1], [1, 1, 1, 1, 1, 0, 0, 0]] });
  assert.deepEqual(bad.bullets.map((b) => [b.tier, b.cal, b.quiet]), [[0, null, false], [0, null, true], [0, null, false]]);
});

test('打在護甲上：命中的結果（4 級甲：穿甲 6 打穿、4 勉強打穿、3 大部分擋住、2 擦傷、1 彈開；沒穿甲 0；近戰 -1）；護甲打壞跳一次', () => {
  const w = field();
  const p = w.player;
  const src = { id: 999, kind: 'npc', name: '傭兵', x: 14, y: 10.5 };
  const ar = (pen, head = false) => {
    w.events.length = 0;
    p.hp = p.maxHp = 1e6;
    applyDamage(w, p, 30, pen, head, 1, src, WEAPONS.rifle_ar);
    return w.events.find((e) => e.type === 'hit').ar;
  };
  p.armor = makeItem(w, 'armor_heavy');
  assert.equal(p.armor.cls, 4);
  assert.deepEqual([6, 4, 3, 2, 1].map((pen) => ar(pen)), [1, 2, 3, 4, 5]);
  // 頭：照頭盔（沒戴就是肉）
  p.helmet = null;
  assert.equal(ar(1, true), 0);
  p.helmet = makeItem(w, 'helmet_police');
  assert.equal(ar(1, true), 3, '2 級頭盔、穿甲 1：大部分擋住');
  // 沒穿甲
  p.armor = null;
  assert.equal(ar(1), 0);
  // 爆炸：不算子彈的命中結果（爆炸本來就有聲音）
  w.events.length = 0;
  applyDamage(w, p, 30, 3, false, 1, src, WEAPONS.rifle_ar, 1, 0, false, true);
  assert.equal(w.events.find((e) => e.type === 'hit').ar, -1);
  // 近戰：沒有算護甲
  w.events.length = 0;
  dealDamage(w, p, 10, src, WEAPONS.rifle_ar, { melee: true });
  assert.equal(w.events.find((e) => e.type === 'hit').ar, -1);
  // 打壞：最後一下才跳，之後不再跳（還好好的時候不跳）
  p.armor = makeItem(w, 'armor_police');
  w.events.length = 0;
  applyDamage(w, p, 30, 6, false, 1, src, WEAPONS.rifle_ar);
  assert.ok(p.armor.dur > 0 && !w.events.some((e) => e.type === 'armorBreak'), '還沒壞');
  p.armor.dur = 0.5;
  w.events.length = 0;
  applyDamage(w, p, 30, 6, false, 1, src, WEAPONS.rifle_ar);
  assert.deepEqual(w.events.filter((e) => e.type === 'armorBreak').map((e) => [e.id, e.head]), [[p.id, false]]);
  w.events.length = 0;
  applyDamage(w, p, 30, 6, false, 1, src, WEAPONS.rifle_ar);
  assert.equal(w.events.filter((e) => e.type === 'armorBreak').length, 0);
});

test('連線的事件：命中的結果只認得 0～5（不認得的當成沒有算護甲），護甲打壞的事件認得', () => {
  const evs = cleanEvents([
    { type: 'hit', id: 1, by: 2, damage: 5, x: 3, y: 3, ar: 2 },
    { type: 'hit', id: 1, by: 2, damage: 5, x: 3, y: 3, ar: 9 },
    { type: 'hit', id: 1, by: 2, damage: 5, x: 3, y: 3, ar: '__proto__' },
    { type: 'armorBreak', id: 1, head: true, x: 3, y: 3 },
  ], 100, 100);
  assert.deepEqual(evs.slice(0, 3).map((e) => e.ar), [2, -1, -1]);
  assert.deepEqual([evs[3].type, evs[3].head], ['armorBreak', true]);
});
