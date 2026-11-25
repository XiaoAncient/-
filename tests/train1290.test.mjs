import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorldMulti, emptyInput } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { SIM_HZ } from '../src/config.js';
import { WRECK, WRECK_SITE, TRAIN_LOOT, NODE_NAMES, ROUTE } from '../src/data/train.js';
import { newRun, routeMap, stationSeed, stationOf, resolveNode } from '../src/sim/trainrun.js';
import { rollTrainLoot } from '../src/sim/trainloot.js';
import { containerName } from '../src/sim/containers.js';
import { openDoor } from '../src/sim/doors.js';
import { scoutAt } from '../src/sim/trainscout.js';
import { B } from '../src/sim/tiles.js';
import { Rng } from '../src/sim/rng.js';

// 1.29.0 殘骸（企劃書：出軌的列車，有好東西也有陷阱）

const idle = (w) => new Map(w.players.map((p) => [p.id, emptyInput()]));
const steps = (w, n) => {
  for (let i = 0; i < n; i++) stepWorldMulti(w, idle(w));
};
function wreckRuns(max = 6) {
  const out = [];
  for (let seed = 1; seed < 400 && out.length < max; seed++) {
    const m = routeMap(seed);
    for (let c = 1; c < m.cols.length - 1; c++) {
      for (let j = 0; j < m.cols[c].length; j++) {
        if (m.cols[c][j].type === 'wreck' && out.length < max) out.push({ ...newRun(seed), col: c, node: j, path: [...Array(c).fill(0), j], station: c, mist: c - 4 });
      }
    }
  }
  return out;
}

test('路線圖：殘骸第 3 欄開始才有（從搜刮站分出來，大約 4%）；到站照搜刮站的規則；瞭望車廂看得到是出軌的列車', () => {
  let n = 0;
  let all = 0;
  for (let s = 1; s <= 300; s++) {
    const m = routeMap(s);
    for (let c = 1; c < m.cols.length - 1; c++) {
      for (const node of m.cols[c]) {
        all++;
        if (node.type !== 'wreck') continue;
        n++;
        assert.ok(c >= 3, '第 3 欄開始');
      }
    }
  }
  assert.ok(n / all > 0.02 && n / all < 0.07, `${n} / ${all}`);
  assert.equal(NODE_NAMES.wreck, '殘骸');
  assert.deepEqual(resolveNode('wreck', 5), { type: 'loot', reward: null });
  const run = wreckRuns(1)[0];
  const st = stationOf(run);
  assert.equal(st.type, 'loot');
  assert.equal(st.wreck, true);
  const prev = { ...run, col: run.col - 1, node: run.path[run.col - 1], station: run.station - 1, path: run.path.slice(0, run.col) };
  assert.equal(scoutAt(prev, run.col, run.node, []).site, WRECK_SITE.name);
});

test('地圖：幾節生鏽的車廂（一節一個關著的門），裡面有貨物箱；有的車廂門後面躲著殭屍；加入的人擲出來一樣', () => {
  let traps = 0;
  let cars = 0;
  for (const run of wreckRuns(6)) {
    const w = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    const L = w.zm.train.lootMap;
    assert.equal(L.site, WRECK_SITE.id);
    const rust = L.buildings.filter((b) => b.mat === 'rust');
    assert.ok(rust.length >= WRECK.cars[0] - 1 && rust.length <= WRECK.cars[1], `車廂 ${rust.length}`);
    for (const b of rust) {
      let doors = 0;
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (w.map.getBlock(x, y) === B.DOOR) doors++;
      assert.equal(doors, 1, '一節一個門（關著）');
    }
    assert.ok(L.boxes.some(([, , k]) => k === 'cargo'), '有貨物箱');
    assert.ok(L.props.some(([k]) => k === 'locowreck' || k === 'bogie'));
    traps += L.traps.length;
    cars += rust.length;
    const mirror = createWorld(w.seed, null, { map: TRAIN_MAP, players: 0, run });
    assert.deepEqual(mirror.zm.train.lootMap.traps, L.traps, '加入的人一樣');
    assert.deepEqual(mirror.containers.map((c) => c.items.map((it) => it.id)), w.containers.map((c) => c.items.map((it) => it.id)));
  }
  assert.ok(traps > 0 && traps < cars, `陷阱 ${traps} / ${cars}`);
});

test('陷阱：門後面的殭屍關著的時候出不來（看不到人、在睡）；開門的聲音吵醒牠們', () => {
  let w = null;
  for (const run of wreckRuns(12)) {
    const x = createWorld(stationSeed(run), null, { map: TRAIN_MAP, players: 2, run });
    if (x.zm.train.lootMap.traps.length) {
      w = x;
      break;
    }
  }
  assert.ok(w, '有陷阱的殘骸');
  for (const p of w.players) p.hp = p.maxHp = 1e6;
  steps(w, 2);
  const R = w.zm.train.lootMap.traps[0];
  const inside = (e) => e.x >= R.x0 && e.x <= R.x1 + 1 && e.y >= R.y0 && e.y <= R.y1 + 1;
  const zs = w.entities.filter((e) => e.wreckTrap && !e.dead && inside(e));
  assert.equal(zs.length, R.n, '躲在車廂裡');
  assert.ok(zs.every((e) => e.blind && e.blind.mode !== 'chase' && e.noDoors));
  steps(w, SIM_HZ * 5);
  assert.ok(zs.every((e) => inside(e)), '門關著出不來');
  // 找這一節的門，有人在門口開門
  let door = null;
  for (let y = R.y0 - 1; y <= R.y1 + 1 && !door; y++) for (let x = R.x0 - 1; x <= R.x1 + 1 && !door; x++) if (w.map.getBlock(x, y) === B.DOOR) door = { x, y };
  assert.ok(door);
  const p = w.players[0];
  const outY = door.y < R.y0 ? door.y - 1 : door.y + 1;
  Object.assign(p, { x: door.x + 0.5, y: outY + 0.5 });
  assert.equal(openDoor(w, door.x, door.y, p), true);
  steps(w, 2);
  assert.ok(zs.every((e) => !e.blind || e.blind.mode === 'go' || e.blind.mode === 'chase'), '開門吵醒了：往門口過來（近的直接撲）');
  let out = false;
  for (let i = 0; i < SIM_HZ * 8 && !out; i++) {
    steps(w, 1);
    out = zs.some((e) => Math.hypot(e.x - (door.x + 0.5), e.y - (door.y + 0.5)) < 1.2 || !inside(e));
  }
  assert.ok(out, '走到門口了');
});

test('貨物箱：比一般的木箱好（零件、鐵板、砲塔彈藥多）；名字是「貨物箱」', () => {
  const w = { zm: { train: { lootMap: { station: false, site: 'wreck' }, run: newRun(1) } }, nextId: 1 };
  const rng = new Rng(5);
  const tally = (kind) => {
    const out = {};
    for (let i = 0; i < 3000; i++) for (const it of rollTrainLoot(w, rng, kind)) out[it.id] = (out[it.id] ?? 0) + it.n;
    return out;
  };
  const cargo = tally('cargo');
  const crate = tally('crate');
  assert.ok((cargo.train_parts ?? 0) > (crate.train_parts ?? 0) * 1.5, '零件多');
  assert.ok((cargo.train_steel ?? 0) > 300, '鐵板');
  assert.ok((cargo.train_tammo ?? 0) > (crate.train_tammo ?? 0) * 2, '砲塔彈藥多');
  assert.ok(TRAIN_LOOT.cargo.count[0] >= 2);
  assert.equal(containerName({ kind: 'cargo' }), '貨物箱');
  assert.ok(ROUTE.cols > 3);
});
