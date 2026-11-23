import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { ROUTE, REWARD, SWITCH, startMatches } from '../src/data/train.js';
import { FOG } from '../src/data/trainmeta.js';
import { newRun, stationSeed, routeMap, nextChoices, trainVote, nextSeg, stationWin, rollOffer } from '../src/sim/trainrun.js';
import { scoutAt } from '../src/sim/trainscout.js';
import { Rng } from '../src/sim/rng.js';

// 1.7.1 審查 1.4.0～1.7.0（兩個 agent）找到的：第二、三段沒有人躲著、換段的時候霧濃度的「霧近一站」不見了、換段那一站加入的人看到的站不一樣、
//   霧區的「多一張稀有的」不是真的多一張、搜刮站時間到沒人投會自己花零件走轉轍器、轉轍器零件不夠的時候不理別人的票、付里程照沒確認過的選擇扣

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });

test('第二、三段的車站也會有人躲著（下車的站在這一段的終點站以內）；瞭望車廂偵察到的跟真的一樣', () => {
  for (const seg of [2, 3]) {
    let hid = 0;
    let said = 0;
    for (let seed = 1; seed < 60; seed++) {
      const m = routeMap(seed, seg);
      m.cols[1].forEach((n, j) => {
        if (n.type !== 'fight') return;
        const station = (seg - 1) * 10 + 1;
        const run = { ...newRun(seed), seg, col: 1, node: j, path: [0, j], station, mist: -2 };
        const w = worldOf(run);
        const p = w.entities.find((e) => e.tpass && e.tpass.s === 'hide');
        const before = { ...run, col: 0, node: 0, path: [0], station: station - 1 };
        if (scoutAt(before, 1, j).pass) said++;
        if (!p) return;
        hid++;
        assert.ok(p.tpass.dest > station && p.tpass.dest <= station + (ROUTE.cols - 1 - 1), `第 ${seg} 段：到第 ${p.tpass.dest} 站下車`);
      });
    }
    assert.ok(hid > 10, `第 ${seg} 段有人躲著（${hid}）`);
    assert.equal(said, hid, '偵察到的跟真的一樣');
  }
});

test('換段：霧濃度 2 級起霧照樣近一站；這一站不算在霧裡了；換段那一站才加入的人看到的是上一段的終點站', () => {
  const w = worldOf({ ...newRun(9), seg: 1, col: ROUTE.cols - 1, node: 0, path: Array(ROUTE.cols).fill(0), station: 9, mist: 9, fog: 2 });
  const T = w.zm.train;
  assert.equal(T.misty, true);
  nextSeg(w);
  assert.equal(T.run.mist, -ROUTE.startGap + FOG.mist);
  assert.equal(T.misty, false);
  assert.equal(T.station.misty, false);
  // 這時候才加入的人：照房主送的旅程（第二段、第 0 欄）蓋
  const late = createWorld(stationSeed(T.run), null, { map: TRAIN_MAP, players: 0, run: { ...T.run } });
  assert.equal(late.zm.train.station.type, 'end');
  assert.equal(late.zm.train.station.name, T.station.name);
  assert.equal(late.zm.train.misty, false);
});

test('霧區：每個人真的多一張（照精英站的稀有選項抽）', () => {
  let run = null;
  for (let seed = 1; seed < 800 && !run; seed++) {
    const m = routeMap(seed);
    for (let c = 3; c < m.cols.length - 1 && !run; c++) {
      const j = m.cols[c].findIndex((n) => n.type === 'fogzone');
      if (j >= 0) run = { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 3 };
    }
  }
  const w = worldOf(run);
  for (const e of w.entities) if (e.horde) e.dead = true;
  stationWin(w);
  const pool = REWARD.elitePool.map(([k]) => k);
  for (const r of Object.values(w.zm.train.rewards)) {
    assert.ok(r.opts.length >= 3);
    assert.ok(pool.includes(r.opts.at(-1).k), '最後一張是精英站的稀有選項');
  }
  assert.ok(rollOffer(new Rng(1)).length <= 3, '一般的照舊');
});

function lootSwitchWorld(parts, linked = 1) {
  for (let seed = 1; seed < 800; seed++) {
    const m = routeMap(seed);
    for (let c = 2; c < m.cols.length - 2; c++) {
      for (let i = 0; i < m.cols[c].length; i++) {
        if (m.cols[c][i].type !== 'loot') continue;
        const run = { ...newRun(seed), col: c, node: i, path: [...Array(c).fill(0), i], station: c, mist: c - 3, parts };
        if (!nextChoices(run).some((o) => o.sw) || nextChoices(run).filter((o) => !o.sw).length < linked) continue;
        return worldOf(run);
      }
    }
  }
  return null;
}

test('搜刮站時間到、沒人投：不會自己花零件走轉轍器', () => {
  for (let k = 0; k < 12; k++) {
    const w = lootSwitchWorld(50);
    const T = w.zm.train;
    T.phase = 'route';
    T.loot.left = 0;
    T.votes = {};
    w.zm.rng.int = (a, b) => (k % 2 ? b : a); // 兩頭都試
    stepWorldMulti(w, idle(w));
    assert.equal(T.phase, 'depart');
    assert.equal(T.run.parts, 50, '沒花零件');
    assert.ok(!nextChoices(T.run).find((o) => o.node === T.next)?.sw);
  }
});

test('轉轍器：投了之後零件不夠了，從其他還走得了的票裡選（說一聲）；付里程只照事件跟自己確認過的一樣的', () => {
  const w = lootSwitchWorld(40, 2); // 至少兩條連過去的：「另一個人投的」不是第一條
  const T = w.zm.train;
  T.loot = null;
  T.phase = 'route';
  const ch = nextChoices(T.run);
  const sw = ch.find((o) => o.sw);
  const other = ch.filter((o) => !o.sw).at(-1);
  trainVote(w, w.players[0].id, sw.node);
  trainVote(w, w.players[1].id, other.node);
  T.run.parts = SWITCH.parts - 1;
  w.zm.rng.int = () => 0; // 抽到第一張票（轉轍器）
  stepWorldMulti(w, idle(w));
  assert.notEqual(other.node, ch[0].node);
  assert.equal(T.next, other.node, '改走另一個人投的');
  assert.ok(w.events.some((e) => e.type === 'tswitch' && e.n === 0));
  assert.equal(startMatches({ k: 'add', id: 'med' }, { k: 0, t: 1 }), true);
  assert.equal(startMatches({ k: 'add', id: 'med' }, { k: 0, t: 0 }), false);
  assert.equal(startMatches({ k: 'up', id: 'flat' }, { k: 1, t: 1 }), true);
  assert.equal(startMatches(null, { k: 0, t: 1 }), false);
});
