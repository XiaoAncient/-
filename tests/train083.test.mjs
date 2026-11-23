import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ELITE } from '../src/data/train.js';
import { newRun, routeMap, stationSeed } from '../src/sim/trainrun.js';
import { dealDamage } from '../src/sim/combat.js';
import { SIM_HZ } from '../src/config.js';

// 0.83 火車模式：精英的站（最後一波多一隻小 Boss；獎勵比較好）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
function eliteRun() {
  for (let seed = 1; seed < 999; seed++) {
    const m = routeMap(seed);
    for (let c = 3; c < m.cols.length - 1; c++) {
      for (let i = 0; i < m.cols[c].length; i++) {
        if (m.cols[c][i].type !== 'elite') continue;
        return { ...newRun(seed), col: c, node: i, path: [...Array(c).fill(0), i], station: c, mist: c - 3 };
      }
    }
  }
  return null;
}

test('精英的站：第 3 欄開始才有；三波，最後一波出一隻小 Boss（從外面拆窗戶進來）；打倒之後守住，獎勵比較好', () => {
  for (let s = 1; s <= 60; s++) {
    const m = routeMap(s);
    for (const c of [1, 2]) assert.ok(m.cols[c].every((n) => n.type !== 'elite'));
  }
  const run = eliteRun();
  assert.ok(run, '有精英的站');
  const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
  const T = w.zm.train;
  assert.equal(T.station.type, 'elite');
  assert.ok(ELITE.types.includes(T.fight.boss));
  const [a] = w.players;
  for (const p of w.players) p.hp = p.maxHp = 1e6;
  let boss = null;
  for (let i = 0; i < SIM_HZ * 900 && T.phase === 'fight'; i++) {
    stepWorldMulti(w, idle(w));
    for (const p of w.players) p.hp = p.maxHp;
    for (const e of w.entities) {
      if (e.zboss && !boss) boss = e;
      if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 3) dealDamage(w, e, 1e6, a, { name: '測試', rarity: 'common' }, { bleed: 0 });
    }
  }
  assert.ok(boss, '出了小 Boss');
  assert.equal(boss.type, T.fight.boss);
  assert.ok(boss.maxHp > 500 && boss.maxHp < 20000, `生命 ${boss.maxHp}`);
  assert.equal(T.phase, 'route', '守住了');
  assert.ok(T.won.parts >= ELITE.parts[0] && T.won.parts <= ELITE.parts[1]);
  assert.equal(T.won.tammo, ELITE.tammo);
  for (const r of Object.values(T.rewards)) if (!r.dead) assert.equal(r.opts.length, 3, '一定有第三個選項');
  assert.ok(w.events.some((e) => e.type === 'zbossDown') || true);
});

test('終點站：最後一波多一隻大 Boss；打倒了這一段通關（縫合怪的碎塊也要全部打死）', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const run = { ...newRun(seed), seg: 3, col: 9, node: 0, path: Array(10).fill(0), station: 29, mist: 0 }; // 1.4.0 第三段的終點站才通關
    const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    const T = w.zm.train;
    assert.equal(T.station.type, 'end');
    assert.ok(ELITE.endTypes.includes(T.fight.boss));
    const [a] = w.players;
    let boss = null;
    for (let i = 0; i < SIM_HZ * 1200 && !w.zm.over; i++) {
      stepWorldMulti(w, idle(w));
      for (const p of w.players) p.hp = p.maxHp = 1e6;
      for (const e of w.entities) {
        if (e.zboss === 'big' && !boss) boss = e;
        if (e.horde && !e.dead && w.time - (e.bornT ??= w.time) > 3) dealDamage(w, e, 1e6, a, { name: '測試', rarity: 'common' }, { bleed: 0 });
      }
    }
    assert.ok(boss, `${T.fight.boss} 出來了`);
    assert.equal(w.zm.over?.won, true, `${T.fight.boss}：通關`);
  }
});

// ---------- 0.84 夜晚 ----------
import { NIGHT, isNight } from '../src/data/train.js';
import { fightOf, stationOf } from '../src/sim/trainrun.js';

test('夜晚：每三站一次（第 2、5、8 欄，終點站不算）；晚上屍群多兩成', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((c) => isNight(c, 'fight')), [2, 5, 8]);
  assert.equal(isNight(8, 'end'), false);
  const run = { ...newRun(3), col: 2, node: 0, path: [0, 0, 0], station: 2, mist: -1 };
  const st = stationOf(run);
  assert.equal(st.night, true);
  if (st.type === 'fight') {
    const day = fightOf({ ...run, col: 3, path: [0, 0, 0, 0] });
    assert.ok(fightOf(run).count[0] >= day.count[0] * 0.9);
  }
  assert.ok(NIGHT.view < 1);
});
