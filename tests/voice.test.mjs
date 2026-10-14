import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { GameMap } from '../src/sim/map.js';
import { dealDamage } from '../src/sim/combat.js';
import { say, SAY } from '../src/sim/voice.js';
import { LINES, LINE_KEYS, BY_TYPE, linesOf, lineText } from '../src/data/voices.js';
import { ENEMIES } from '../src/data/enemies.js';
import { WEAPONS } from '../src/data/items.js';
import { GameHost } from '../src/net/host.js';
import { cleanEvents } from '../src/net/events.js';
import { Speech } from '../src/render/speech.js';
import { GAME_VERSION, SIM_HZ } from '../src/config.js';

// 0.40：敵人說話（頭上跳字＋像講話的聲音）

function arena(npcs = [], w = 80, h = 40) {
  const world = createWorld(1, { map: new GameMap(w, h), spawn: { x: 10.5, y: 20.5 }, npcSpawns: npcs.map((n) => ({ angle: Math.PI, ...n })) });
  world.player.angle = 0;
  return world;
}
const step = (world, n = 1, input = {}) => {
  for (let i = 0; i < n; i++) stepWorld(world, { ...emptyInput(), ...input });
};
const saysOf = (world, id, line) => world.events.filter((e) => e.type === 'say' && (id === undefined || e.id === id) && (!line || e.line === line));

test('說話的表：每一種話都有字；特定的敵人有自己的話；野獸只有叫聲', () => {
  for (const [k, list] of Object.entries(LINES)) assert.ok(list.length && list.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 12), k);
  for (const [type, own] of Object.entries(BY_TYPE)) {
    assert.ok(ENEMIES[type], type);
    for (const k of Object.keys(own)) assert.ok(LINE_KEYS.includes(k), `${type}.${k}`);
  }
  assert.equal(linesOf('scav', 'reload', false), LINES.reload);
  assert.notEqual(linesOf('boss', 'spot', false), LINES.spot);
  assert.equal(linesOf('dog', 'reload', true), null, '狗不會換彈');
  assert.ok(linesOf('dog', 'spot', true));
  assert.equal(lineText('scav', 'spot', 999, false), LINES.spot[999 % LINES.spot.length]);
  assert.equal(lineText('scav', 'nope', 0, false), '');
});

test('說話：同一個人一陣子只說一句（死掉、丟手榴彈不管）；不用遊戲的亂數（原本的東西不會變）；殭屍模式不說話', () => {
  const world = arena([{ type: 'scav', x: 30.5, y: 20.5 }]);
  const e = world.entities.find((x) => x.kind === 'npc');
  const rng = JSON.stringify(world.rng);
  assert.equal(say(world, e, 'spot'), true);
  assert.equal(JSON.stringify(world.rng), rng, '沒有用到遊戲的亂數');
  assert.equal(say(world, e, 'hear'), false, '剛說過話');
  assert.equal(say(world, e, 'frag'), true, '丟手榴彈一定喊');
  assert.equal(say(world, e, 'nope'), false);
  world.time += SAY.cd + 0.1;
  assert.equal(say(world, e, 'calm'), true);
  const ev = saysOf(world, e.id);
  assert.deepEqual(ev.map((x) => x.line), ['spot', 'frag', 'calm']);
  assert.ok(ev.every((x) => x.kind === 'scav' && Number.isInteger(x.v) && x.v >= 0 && x.v < LINES[x.line].length));
  // 野獸只說牠有的話
  const z = createWorld(3, null, { map: 'asylum' });
  const horde = { kind: 'npc', type: 'zombie', id: 999, x: 1, y: 1, horde: true };
  assert.equal(say(z, horde, 'spot'), false, '殭屍模式不說話');
});

test('敵人說話：發現你喊一聲、被打痛了叫、死掉最後一句；打倒你說一句', () => {
  const world = arena([{ type: 'scav', x: 16.5, y: 20.5 }]);
  const e = world.entities.find((x) => x.kind === 'npc');
  e.angle = Math.PI; // 面向玩家
  step(world, SIM_HZ * 3);
  assert.ok(saysOf(world, e.id, 'spot').length >= 1, '發現了');
  // 被打：很多下之中總會叫幾聲（有機率、有冷卻）
  const p = world.player;
  for (let i = 0; i < 30; i++) {
    dealDamage(world, e, 0.5, p, WEAPONS.pistol_old);
    world.time += SAY.hurtCd + 0.01;
    world.tick++;
  }
  const hurt = saysOf(world, e.id, 'hurt').length;
  assert.ok(hurt >= 5 && hurt < 30, `叫了 ${hurt} 聲`);
  dealDamage(world, e, 1000, p, WEAPONS.pistol_old);
  assert.equal(saysOf(world, e.id, 'die').length, 1);
  // 打倒玩家
  const w2 = arena([{ type: 'merc', x: 16.5, y: 20.5 }]);
  const m = w2.entities.find((x) => x.kind === 'npc');
  m.sayAt = -99;
  dealDamage(w2, w2.player, 1000, m, WEAPONS.pistol_old);
  // 有機率：換幾個時間點，總會說到
  let said = saysOf(w2, m.id, 'kill').length;
  for (let t = 1; !said && t < 20; t++) {
    w2.tick = t;
    m.sayAt = -99;
    said = say(w2, m, 'kill', 0.8) ? 1 : 0;
  }
  assert.ok(said);
});

test('連線：看得到的人說話送編號和位置；看不到的只送大概的位置、不說是誰；加入的那一邊照表檢查', () => {
  const h = new GameHost({ seed: 5, code: '123456', mode: 'ffa' });
  const msgs = [];
  const sess = h.connect((t) => msgs.push(JSON.parse(t)), () => {});
  h.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: '小明' }));
  const me = h.world.byId.get(msgs.find((m) => m.t === 'w').id);
  const e = h.world.entities.find((x) => x.kind === 'npc' && ENEMIES[x.type].human);
  // 放在牆後面看不到的地方：只送大概的位置
  e.x = me.x + 6;
  e.y = me.y;
  h.world.events.push({ type: 'say', id: e.id, kind: e.type, line: 'reload', v: 1, x: e.x, y: e.y });
  h.tick();
  const got = msgs.filter((m) => m.t === 's').flatMap((m) => m.ev).filter((x) => x.type === 'say');
  assert.equal(got.length, 1);
  const shown = msgs.at(-1).e.some((o) => o.i === e.id);
  if (!shown) {
    assert.equal(got[0].id, -1, '看不到：不說是誰');
    assert.ok(Math.hypot(got[0].x - e.x, got[0].y - e.y) <= 0.5 + 6 * 0.08 + 0.01);
  }
  const ev = cleanEvents([
    { type: 'say', id: 3, kind: 'scav', line: 'spot', v: 2, x: 1, y: 2 },
    { type: 'say', id: 3, kind: 'scav', line: 'hello world', v: 2, x: 1, y: 2 },
    { type: 'say', id: 3, kind: 'nope', line: 'spot', v: 2, x: 1, y: 2 },
    { type: 'say', id: 3, kind: 'scav', line: 'spot', v: 'x', x: 1, y: 2, text: '<b>壞</b>' },
  ], 96, 76);
  assert.equal(ev.length, 2);
  assert.equal(ev[1].v, 0);
  assert.equal(ev[1].text, undefined, '不收任意文字');
});

test('畫面：照表找字，同一個人換成新的一句，太遠聽不到的不寫，時間到消失', () => {
  const world = { player: { x: 0, y: 0 }, viewer: null };
  const sp = new Speech();
  const vis = () => true;
  sp.handle([{ type: 'say', id: 1, kind: 'scav', line: 'spot', v: 0, x: 3, y: 0 }], world, vis);
  assert.equal(sp.list[0].text, LINES.spot[0]);
  sp.handle([{ type: 'say', id: 1, kind: 'scav', line: 'reload', v: 1, x: 3, y: 0 }], world, vis);
  assert.equal(sp.list.length, 1);
  assert.equal(sp.list[0].text, LINES.reload[1]);
  sp.handle([{ type: 'say', id: 2, kind: 'dog', line: 'reload', v: 0, x: 3, y: 0 }, { type: 'say', id: 3, kind: 'scav', line: 'spot', v: 0, x: 90, y: 0 }], world, vis);
  assert.equal(sp.list.length, 1, '狗不會說換彈、太遠的聽不到');
  sp.update(5);
  assert.equal(sp.list.length, 0);
});
