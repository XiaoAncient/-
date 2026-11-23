import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { MYSTERY, REWARD_STAGE, REWARD_STAGE_INFO, REWARD_CAR, LOOT_DOOR, ROUTE, fuelCap } from '../src/data/train.js';
import { newRun, stationSeed, routeMap, stationOf, resolveNode, rewardKindOf, nextChoices, trainVote } from '../src/sim/trainrun.js';
import { rewardOpen } from '../src/sim/trainreward.js';
import { scoutAt } from '../src/sim/trainscout.js';
import { findInteractable } from '../src/sim/containers.js';
import { B } from '../src/sim/tiles.js';
import { cleanEvents } from '../src/net/events.js';

// 1.8.0 獎勵關卡（未知 ？？ 的「稀有」，8%）：沒有殭屍，下車打開被丟下的車廂，只給一種

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const worldOf = (run, players = 2) => createWorld(stationSeed(run), null, { map: TRAIN_MAP, players, run });
function rewardRun(want) {
  for (let seed = 1; seed < 20000; seed++) {
    const m = routeMap(seed);
    for (let c = 2; c < m.cols.length - 1; c++) {
      for (let j = 0; j < m.cols[c].length; j++) {
        if (m.cols[c][j].type !== 'mystery') continue;
        const r = { ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 };
        if (stationOf(r).reward === want) return r;
      }
    }
  }
  return null;
}

test('未知開出獎勵關卡 8%；獎勵照使用者的表；藏著的機廠就是機廠', () => {
  assert.equal(MYSTERY.find(([k]) => k === 'reward')[1], 8);
  assert.equal(MYSTERY.reduce((s, [, w]) => s + w, 0), 100);
  const n = {};
  for (let s = 1; s <= 8000; s++) n[rewardKindOf(s)] = (n[rewardKindOf(s)] ?? 0) + 1;
  const total = REWARD_STAGE.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of REWARD_STAGE) assert.ok(Math.abs((n[k] ?? 0) / 8000 - w / total) < 0.02, `${k} ${n[k]}`);
  assert.deepEqual(resolveNode('fight', 3), { type: 'fight', reward: null });
  assert.equal(resolveNode('fogzone', 3).type, 'fight');
  const dep = rewardRun('depot');
  assert.equal(stationOf(dep).type, 'depot', '藏著的機廠：整站就是機廠（不是獎勵關卡）');
  for (let s = 1; s < 3000; s++) {
    const r = resolveNode('mystery', s);
    if (r.reward === 'depot') {
      assert.equal(r.type, 'depot');
      break;
    }
  }
});

test('獎勵關卡的站：沒有屍群、可以投票；車門打得開；被丟下的車廂擋路、按 E 打得開；瞭望車廂看得到是哪一種', () => {
  const run = rewardRun('ammo');
  const w = worldOf(run);
  const T = w.zm.train;
  assert.equal(T.station.type, 'reward');
  assert.equal(T.fight, null);
  assert.equal(T.phase, 'route');
  assert.deepEqual(T.rwd, { k: 'ammo', open: false });
  assert.equal(w.map.getBlock(LOOT_DOOR.x, LOOT_DOOR.y), B.DOOR);
  assert.equal(w.entities.filter((e) => e.horde && !e.dead).length, 0, '沒有殭屍');
  const C = REWARD_CAR;
  assert.notEqual(w.map.getBlock(C.x + 1, C.y + 1), 0, '擋路');
  const p = w.players[0];
  p.x = C.x + 2.5;
  p.y = C.y + C.h + 0.6;
  p.angle = -Math.PI / 2;
  assert.equal(findInteractable(w, p)?.kind, 'trwd');
  const prev = { ...run, col: run.col - 1, node: 0, path: run.path.slice(0, -1), station: run.station - 1 };
  assert.equal(scoutAt(prev, run.col, run.node).reward, 'ammo');
});

test('打開：每一種只給那一種東西；只能打開一次', () => {
  const ammo = worldOf(rewardRun('ammo'));
  const count = (p, id) => p.inv.filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
  const a0 = ammo.players.map((p) => count(p, 'ammo_9mm'));
  assert.equal(rewardOpen(ammo, ammo.players[0]), true);
  ammo.players.forEach((p, i) => assert.ok(count(p, 'ammo_9mm') > a0[i] + 60, '每個人一大盒'));
  assert.equal(rewardOpen(ammo, ammo.players[1]), false, '只能一次');
  assert.ok(ammo.events.some((e) => e.type === 'trwd'));

  const parts = worldOf(rewardRun('parts'));
  const p0 = parts.zm.train.run.parts;
  rewardOpen(parts, parts.players[0]);
  assert.equal(parts.zm.train.run.parts - p0, REWARD_STAGE_INFO.parts.n);

  const wood = worldOf(rewardRun('wood'));
  const w0 = wood.zm.train.wood;
  rewardOpen(wood, wood.players[0]);
  assert.equal(wood.zm.train.wood - w0, REWARD_STAGE_INFO.wood.n);

  const coal = worldOf(rewardRun('coal'));
  rewardOpen(coal, coal.players[0]);
  assert.equal(coal.zm.train.run.fuel, fuelCap(coal.zm.train.run));
  for (const p of coal.players) assert.equal(count(p, 'train_coal'), 2);

  const med = worldOf(rewardRun('med'));
  rewardOpen(med, med.players[1]);
  for (const p of med.players) assert.ok(count(p, 'med_firstaid') >= 1);
  assert.equal(count(med.players[1], 'med_military'), 1);

  const bag = worldOf(rewardRun('bag'));
  rewardOpen(bag, bag.players[0]);
  const ground = bag.containers.flatMap((c) => c.items).filter((it) => it.id === 'bag_military' || it.id === 'bag_gold');
  assert.equal(ground.length, 1, '一個背包放在車廂旁邊');

  const camp = worldOf(rewardRun('camp'));
  rewardOpen(camp, camp.players[0]);
  const hid = camp.entities.filter((e) => e.tpass && e.tpass.s === 'hide');
  assert.equal(hid.length, 2);
  const R = camp.zm.train.run;
  for (const e of hid) assert.ok(e.tpass.dest > R.station && e.tpass.dest <= R.station + (ROUTE.cols - 1 - R.col));
  assert.ok(cleanEvents([{ type: 'trwd', id: 2, k: 3 }], 100, 100).some((e) => e.type === 'trwd'));
});

test('大家都回到車上才開車（還在外面的不會被丟下）', () => {
  const w = worldOf(rewardRun('wood'));
  const T = w.zm.train;
  const out = w.players[0];
  out.x = REWARD_CAR.x + 2.5;
  out.y = REWARD_CAR.y + REWARD_CAR.h + 0.6;
  const c = nextChoices(T.run)[0].node;
  for (const p of w.players) trainVote(w, p.id, c);
  for (let i = 0; i < 60 * 15; i++) stepWorldMulti(w, idle(w));
  assert.equal(T.phase, 'depart', '還在等');
  assert.equal(T.swap, false);
});
