import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { MYSTERY, PARTS, ROUTE, NODE_NAMES } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, stationOf, mysteryOf, fightOf, stationWin, publicRun, cleanRun } from '../src/sim/trainrun.js';
import { scoutAt } from '../src/sim/trainscout.js';

// 1.5.0 路線圖的新節點：未知 ？？（到了才知道，照這一站的種子）、霧區（一定在霧裡，獎勵加倍）

const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
// 第 c 欄是這一種的站（走第一條路到那一欄）
function runAt(type, pick = () => true) {
  for (let seed = 1; seed < 3000; seed++) {
    const m = routeMap(seed);
    const path = [0];
    for (let c = 1; c < m.cols.length - 1; c++) {
      for (const [j] of m.links[c - 1][path[c - 1]]) {
        if (m.cols[c][j].type !== type) continue;
        const run = { ...newRun(seed), col: c, node: j, path: [...path, j], station: c, mist: c - 3 };
        if (pick(run)) return run;
      }
      path.push(m.links[c - 1][path[c - 1]][0][0]);
    }
  }
  return null;
}

test('路線圖：未知第 2 欄開始、霧區第 3 欄開始；都會出現', () => {
  let mys = 0;
  let fz = 0;
  let all = 0;
  for (let seed = 1; seed <= 600; seed++) {
    routeMap(seed).cols.forEach((col, c) => col.forEach((n) => {
      if (c === 0 || c === ROUTE.cols - 1) return;
      all++;
      if (n.type === 'mystery') {
        mys++;
        assert.ok(c >= 2, `未知在第 ${c} 欄`);
      }
      if (n.type === 'fogzone') {
        fz++;
        assert.ok(c >= 3, `霧區在第 ${c} 欄`);
      }
    }));
  }
  assert.ok(mys / all > 0.03 && mys / all < 0.09, `未知 ${(mys / all * 100).toFixed(1)}%`);
  assert.ok(fz / all > 0.015 && fz / all < 0.06, `霧區 ${(fz / all * 100).toFixed(1)}%`);
  assert.equal(NODE_NAMES.mystery, '未知');
  assert.equal(NODE_NAMES.fogzone, '霧區');
});

test('未知：照種子決定（一樣的種子一樣），大約照企劃書的比例', () => {
  const n = {};
  for (let s = 1; s <= 6000; s++) n[mysteryOf(s)] = (n[mysteryOf(s)] ?? 0) + 1;
  const total = MYSTERY.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of MYSTERY) assert.ok(Math.abs((n[k] ?? 0) / 6000 - w / total) < 0.025, `${k} ${n[k]}`);
  assert.equal(mysteryOf(77), mysteryOf(77));
});

test('未知的站：到了就是那一種（蓋的地圖、屍群、商人都照它）；瞭望車廂偵察到的跟到站的一樣；加入的人一樣', () => {
  for (const want of ['trade', 'loot', 'event', 'fight']) {
    const run = runAt('mystery', (r) => mysteryOf(stationSeed(r)) === want);
    assert.ok(run, `找得到是${want}的未知`);
    const st = stationOf(run);
    assert.equal(st.type, want);
    assert.equal(st.mystery, true);
    assert.equal(st.raw, 'mystery');
    const w = worldOf(run);
    if (want === 'trade') assert.ok(w.zm.train.shop, '商人');
    if (want === 'loot') assert.ok(w.zm.train.lootMap && !w.zm.train.lootMap.station, '搜刮站的地圖');
    if (want === 'fight') assert.ok(w.zm.train.lootMap?.station, '車站的地圖');
    if (want === 'event') assert.ok(w.zm.train.event, '事件');
    // 偵察（從前一站看）
    const prev = { ...run, col: run.col - 1, node: run.path[run.col - 1], path: run.path.slice(0, -1), station: run.station - 1 };
    assert.equal(scoutAt(prev, run.col, run.node).reveal, want);
    // 加入的人照旅程蓋：一樣
    const mir = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 0, run: cleanRun(publicRun(run)) });
    assert.equal(mir.map.w, w.map.w);
    assert.equal(Boolean(mir.zm.train.shop), Boolean(w.zm.train.shop));
  }
});

test('霧區：一定在霧裡的車站（殭屍多三成、強一級）；守住了零件、材料兩倍，每個人多一張稀有的', () => {
  const run = runAt('fogzone');
  assert.ok(run);
  const st = stationOf(run);
  assert.equal(st.type, 'fight');
  assert.equal(st.fogzone, true);
  assert.equal(st.misty, true, '一定在霧裡');
  const plain = runAt('fight', (r) => r.col === run.col);
  const f0 = fightOf({ ...plain, mist: plain.col - 3 });
  const f1 = fightOf(run);
  assert.ok(f1.count[0] > f0.count[0], `${f0.count[0]} → ${f1.count[0]}`);
  assert.equal(f1.diff[0], f0.diff[0] + 1);
  const w = worldOf(run);
  for (const e of w.entities) if (e.horde) e.dead = true;
  stationWin(w);
  const T = w.zm.train;
  assert.ok(T.won.parts >= PARTS.win[0] * 2 && T.won.parts <= PARTS.win[1] * 2, `零件 ${T.won.parts}`);
  for (const r of Object.values(T.rewards)) assert.ok(r.opts.length >= 3, '每個人多一張稀有的');
  assert.ok(w.zm.train.lootMap?.station, '一樣是車站（守完下車搜）');
});
