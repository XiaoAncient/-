import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput } from '../src/sim/world.js';
import { B } from '../src/sim/tiles.js';
import { inSewer } from '../src/sim/zones.js';
import { extractStatus, extractDefs } from '../src/sim/raid.js';
import { BREAKER, sewerPowered, sewerView, breakerHint, powerOn } from '../src/sim/power.js';
import { dealDamage } from '../src/sim/combat.js';
import { WEAPONS } from '../src/data/items.js';
import { SPECIALS } from '../src/data/specials.js';
import { GameHost } from '../src/net/host.js';
import { createMirror, applySnapshot } from '../src/net/client.js';
import { cleanEvents } from '../src/net/events.js';
import { GAME_VERSION } from '../src/config.js';

// 0.60：下水道唯一的撤離點（排水口 E7）要先到抽水站拉電閘；拉了之後下水道有電，沒有燈也看得到和關燈回合一樣遠

const E7 = (w) => extractDefs(w).findIndex((e) => e.id === 'E7');

// 站在電閘旁邊（房間裡面那一格），面向電閘；敵人都不動
function atBreaker(seed = 7) {
  const w = createWorld(seed, null, { map: 'city' });
  for (const e of w.entities) if (e.kind === 'npc') e.frozen = true;
  const p = w.player;
  p.hp = p.maxHp = 1e9;
  const b = w.breaker;
  const [dx, dy] = [[0, 1], [0, -1], [1, 0], [-1, 0]].find(([x, y]) => !w.map.isSolid(b.x + x, b.y + y) && inSewer(w, b.x + x + 0.5, b.y + y + 0.5));
  p.x = p.px = b.x + dx + 0.5;
  p.y = p.py = b.y + dy + 0.5;
  p.angle = Math.atan2(-dy, -dx);
  return { w, p, b };
}
const hold = (w, steps, extra = {}) => {
  for (let i = 0; i < steps; i++) stepWorld(w, { ...emptyInput(), interactHeld: true, ...extra });
};

test('每一局下水道都有一個電閘：在抽水站裡、走得到；提示說得出在哪一邊', () => {
  for (const seed of [1, 7, 12345, 99]) {
    const w = createWorld(seed, null, { map: 'city' });
    const b = w.breaker;
    assert.ok(b && w.map.getBlock(b.x, b.y) === B.BREAKER && inSewer(w, b.x + 0.5, b.y + 0.5), `種子 ${seed}`);
    let n = 0;
    for (const v of w.map.block) if (v === B.BREAKER || v === B.BREAKER_ON) n++;
    assert.equal(n, 1);
    // 從爬梯走得到電閘旁邊
    const sz = w.zones.findIndex((z) => z.building === 'sewer') + 1;
    const start = w.portals.find((q) => q.kind === 'manhole' && q.zone === sz);
    const m = w.map;
    const seen = new Uint8Array(m.w * m.h);
    const q = [[Math.floor(start.ax), Math.floor(start.ay)]];
    seen[q[0][1] * m.w + q[0][0]] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!m.inBounds(nx, ny) || seen[ny * m.w + nx] || (m.isSolid(nx, ny) && m.getBlock(nx, ny) !== B.DOOR)) continue;
        seen[ny * m.w + nx] = 1;
        q.push([nx, ny]);
      }
    }
    assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(b.y + dy) * m.w + b.x + dx]), `種子 ${seed}：電閘走得到`);
    assert.match(breakerHint(w), /^(西|東)?(北|南)邊$|^中間偏(北|南)$/);
    // 抽水站裡有一隻潛伏者守著
    assert.ok(w.entities.some((e) => e.type === 'sewerlurker' && Math.hypot(e.x - b.x, e.y - b.y) < 8), `種子 ${seed}：抽水站的潛伏者`);
  }
});

test('沒有電：排水口不開，站在那裡撤離不了（提醒要去拉電閘）；按住 E 拉 3 秒來電，排水口開了、撤離得了', () => {
  const { w, p, b } = atBreaker();
  const i = E7(w);
  assert.equal(extractStatus(w, i).state, 'wait');
  const e7 = extractDefs(w)[i];
  const back = { x: p.x, y: p.y };
  p.x = p.px = e7.x;
  p.y = p.py = e7.y;
  const notes = [];
  for (let k = 0; k < 60 * 12; k++) {
    w.events.length = 0;
    stepWorld(w, emptyInput());
    for (const ev of w.events) if (ev.type === 'notice' && ev.id === p.id) notes.push(ev.text);
  }
  assert.ok(!p.result, '沒有電撤離不了');
  assert.equal(notes.filter((t) => t.includes('抽水站')).length, 1, '提醒一次');
  // 拉電閘
  p.x = p.px = back.x;
  p.y = p.py = back.y;
  p.angle = Math.atan2(b.y + 0.5 - p.y, b.x + 0.5 - p.x);
  hold(w, Math.ceil(60 * (BREAKER.time - 0.3)));
  assert.ok(!sewerPowered(w), '還沒滿 3 秒');
  let on = false;
  for (let k = 0; k < 30 && !on; k++) {
    hold(w, 1);
    on = w.events.some((ev) => ev.type === 'powerOn' && ev.id === p.id);
  }
  assert.ok(on && sewerPowered(w));
  assert.equal(w.map.getBlock(b.x, b.y), B.BREAKER_ON, '電閘拉下來了');
  stepWorld(w, emptyInput());
  assert.equal(extractStatus(w, i).state, 'open');
  p.x = p.px = e7.x;
  p.y = p.py = e7.y;
  for (let k = 0; k < 60 * 12 && !p.result; k++) stepWorld(w, emptyInput());
  assert.equal(p.result?.extractId, 'E7');
});

test('拉電閘：放開、移動、被打到就重來；很大聲（附近的怪物撲過來）', () => {
  // 放開
  let { w, p, b } = atBreaker();
  hold(w, 120);
  assert.ok(w.raid.pullId === p.id && w.raid.pull > 1.9);
  stepWorld(w, emptyInput());
  assert.equal(w.raid.pull, 0, '放開就重來');
  // 移動
  hold(w, 120);
  hold(w, 1, { moveX: 1 });
  assert.equal(w.raid.pull, 0, '移動就重來');
  // 被打到
  hold(w, 60);
  const npc = w.entities.find((e) => e.kind === 'npc');
  dealDamage(w, p, 1, npc, WEAPONS.pistol_old);
  const notes = [];
  hold(w, 1);
  for (const ev of w.events) if (ev.type === 'notice' && ev.id === p.id) notes.push(ev.text);
  assert.ok(w.raid.pull < 0.1 && notes.some((t) => t.includes('電閘')), '被打到重來');
  // 聲音：拉的時候一直有，拉下來那一聲更大
  ({ w, p, b } = atBreaker());
  const noises = [];
  for (let k = 0; k < 60 * 4 && !sewerPowered(w); k++) {
    hold(w, 1);
    for (const n of w.noises) if (n.kind === 'breaker' && !noises.includes(n)) noises.push(n);
  }
  assert.ok(noises.filter((n) => n.radius === BREAKER.noise).length >= 3, '拉的時候喀喀響');
  assert.ok(noises.some((n) => n.radius === BREAKER.done), '拉下來很大一聲');
  // 抽水站的潛伏者聽到了就撲過來
  ({ w, p, b } = atBreaker());
  const lurk = w.entities.filter((e) => e.type === 'sewerlurker').sort((x, y) => Math.hypot(x.x - b.x, x.y - b.y) - Math.hypot(y.x - b.x, y.y - b.y))[0];
  lurk.frozen = false;
  hold(w, 20);
  assert.equal(lurk.state, 'hunt');
  assert.equal(lurk.targetId, p.id);
});

test('下水道看得到多遠：沒電沒燈 2 成、有燈和關燈回合一樣、夜視儀和平常一樣；來電之後沒燈也和關燈回合一樣', () => {
  const w = createWorld(7, null, { map: 'city', players: 0 });
  const bo = SPECIALS.blackout.view;
  assert.deepEqual(['dark', 'lamp', 'nvg'].map((l) => sewerView(w, l)), [0.2, bo, 1]);
  powerOn(w);
  assert.deepEqual(['dark', 'lamp', 'nvg'].map((l) => sewerView(w, l)), [bo, bo, 1]);
  powerOn(w);
  assert.equal(w.events.filter((e) => e.type === 'powerOn').length, 1, '只來電一次');
});

test('連線：房主送來電、拉電閘的進度給加入的人（壞掉的數字不採用）；事件、撤離點種類認得', () => {
  const host = new GameHost({ seed: 7, code: '123456', map: 'city' });
  const sess = host.connect(() => {}, () => {});
  host.hello(sess, { t: 'hello', v: GAME_VERSION, code: '123456', name: 'A' });
  const mirror = createMirror(7, sess.player.id, 'city');
  applySnapshot(mirror, host.snapshot(sess, [], []));
  assert.ok(!sewerPowered(mirror));
  host.world.raid.pullId = sess.player.id;
  host.world.raid.pull = 1.5;
  applySnapshot(mirror, host.snapshot(sess, [], []));
  assert.equal(mirror.raid.pullId, sess.player.id);
  assert.ok(Math.abs(mirror.raid.pull - 1.5) < 0.01);
  powerOn(host.world, sess.player);
  applySnapshot(mirror, host.snapshot(sess, [], []));
  assert.ok(sewerPowered(mirror));
  assert.equal(mirror.raid.pullId, null);
  // 壞掉的數字
  const bad = createMirror(7, 1, 'city');
  applySnapshot(bad, { t: 's', k: 1, pa: 'x', pu: { a: 1 }, pp: 1e9 });
  assert.ok(!sewerPowered(bad));
  assert.equal(bad.raid.pullId, null);
  assert.equal(bad.raid.pull, BREAKER.time);
  // 事件
  const evs = cleanEvents([{ type: 'powerOn', id: 3 }, { type: 'noise', noise: { id: 1, x: 5, y: 5, radius: 26, kind: 'breaker', sourceId: 3 } }, { type: 'extractOpen', extract: 'E7', kind: 'power', x: 5, y: 5 }], 400, 400);
  assert.deepEqual(evs.map((e) => e.type), ['powerOn', 'noise', 'extractOpen']);
  assert.equal(evs[1].noise.kind, 'breaker');
  assert.equal(evs[2].kind, 'power');
});
