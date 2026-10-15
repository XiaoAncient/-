import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, addPlayer, removePlayer, teamList } from '../src/sim/world.js';
import { PLAYER_COLORS, colorOf, freeColor } from '../src/data/players.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

// 0.46：多人時每個人不一樣的顏色；合作時左上角的隊友欄（名字、顏色、血）

test('顏色：單人是第一個（綠）；多人照順序挑還沒人用的，離開的人的顏色會再用', () => {
  const world = createWorld(5);
  assert.equal(world.player.color, 0);
  const a = addPlayer(world, { name: 'A' });
  const b = addPlayer(world, { name: 'B' });
  assert.deepEqual([world.player.color, a.color, b.color], [0, 1, 2]);
  removePlayer(world, a.id); // a 離開了（活著離開：人也不見了）
  const c = addPlayer(world, { name: 'C' });
  assert.equal(c.color, 1, '用 a 空出來的顏色');
  assert.equal(freeColor(PLAYER_COLORS.map((_, i) => ({ color: i }))), PLAYER_COLORS.length % PLAYER_COLORS.length, '都用完了：輪回來');
  assert.equal(colorOf(99), 0);
  assert.equal(colorOf('x', 1), 1);
  assert.equal(colorOf(3), 3);
  // 死掉離開的人留下屍體：那個顏色不會給新來的人（不會和屍體撞色）
  b.dead = true;
  removePlayer(world, b.id);
  const d = addPlayer(world, { name: 'D' });
  assert.notEqual(d.color, 2, '屍體的顏色不給新來的人');
});

test('合作的隊友欄：撤離了的人還列著（寫撤離了）', () => {
  const world = createWorld(5);
  world.coop = true;
  const a = addPlayer(world, { name: 'A' });
  a.hp = a.maxHp / 2;
  let t = teamList(world);
  assert.equal(t.length, 2);
  assert.ok(Math.abs(t.find((q) => q.id === a.id).hp - 0.5) < 1e-9);
  a.result = { extracted: true };
  removePlayer(world, a.id);
  t = teamList(world);
  assert.equal(t.length, 2, '撤離了還在名單上');
  assert.equal(t.find((q) => q.id === a.id).state, 3);
  assert.equal(t.find((q) => q.id === a.id).color, a.color);
});

function room(mode) {
  const h = new GameHost({ seed: 31, code: '123456', map: 'forest', mode });
  const msgs = [[], []];
  const sess = [0, 1].map((k) => h.connect((t) => msgs[k].push(JSON.parse(t)), () => {}));
  sess.forEach((s, k) => h.message(s, JSON.stringify({ t: 'hello', v: GAME_VERSION, code: '123456', name: k ? '小華' : '小明' })));
  const w = msgs[0].find((m) => m.t === 'w');
  const mirror = createMirror(w.seed, w.id, w.mapId);
  if (w.coop) mirror.coop = true;
  return { h, msgs, w, mirror };
}

test('連線：每個人的顏色送給大家；合作才送隊友欄（各自為戰不送別人的血）', () => {
  const coop = room('coop');
  const me = coop.h.world.byId.get(coop.w.id);
  const mate = coop.h.world.players.find((q) => q !== me);
  assert.notEqual(me.color, mate.color, '兩個人不一樣的顏色');
  mate.hp = mate.maxHp * 0.4;
  mate.x = me.x + 1;
  mate.y = me.y;
  coop.h.tick();
  const snap = coop.msgs[0].at(-1);
  applySnapshot(coop.mirror, snap);
  assert.equal(coop.mirror.player.color, me.color, '自己的顏色');
  assert.equal(coop.mirror.byId.get(mate.id)?.color, mate.color, '看得到的隊友的顏色');
  assert.equal(coop.mirror.team.length, 2);
  const t = coop.mirror.team.find((q) => q.id === mate.id);
  assert.equal(t.name, '小華');
  assert.equal(t.color, mate.color);
  assert.ok(Math.abs(t.hp - 0.4) < 0.02, '隊友剩 4 成血');
  // 壞掉的資料
  applySnapshot(coop.mirror, { ...snap, tm: snap.tm + 1, team: [[1, { x: 1 }, 99, 1e9, 7], ['x', 'a', 0, 50, 0], [2, '<b>壞</b>', -1, -50, 2]] });
  assert.equal(coop.mirror.team.length, 2);
  assert.equal(coop.mirror.team[0].color, 0);
  assert.equal(coop.mirror.team[0].hp, 1);
  assert.equal(coop.mirror.team[0].state, 0);
  assert.equal(coop.mirror.team[1].hp, 0);
  assert.equal(coop.mirror.team[1].state, 2);
  assert.equal(coop.mirror.team[0].name, '玩家', '名字不是字串：當作「玩家」（顯示時都用純文字）');
  assert.ok([...coop.mirror.team[1].name].length <= 12);
  // 各自為戰：不送隊友欄
  const ffa = room('ffa');
  ffa.h.tick();
  const s2 = ffa.msgs[0].at(-1);
  assert.equal(s2.team, undefined, '各自為戰不送別人的血');
  applySnapshot(ffa.mirror, s2);
  assert.deepEqual(ffa.mirror.team ?? [], []);
});
