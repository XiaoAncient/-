import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, stepWorld, emptyInput, spawnEnemy } from '../src/sim/world.js';
import { findPath } from '../src/sim/pathfind.js';
import { B, BLOCK_INFO, SOLID } from '../src/sim/tiles.js';
import { bulletRay, coveredFrom } from '../src/sim/cover.js';
import { coverHides } from '../src/sim/visibility.js';
import { breakGlass, glassAlong } from '../src/sim/glass.js';
import { STARTER, HEIST_LAYOUTS, HEIST_MAPS, CLIMB, DEPLOYS } from '../src/data/heist.js';
import { soundAlarm, addBag, throwBag, placeDeploy } from '../src/sim/heist.js';
import { generateHeist } from '../src/sim/mapgen_heist.js';
import { SIM_DT } from '../src/config.js';

// 0.70：搶劫地圖可以周旋：花台、大理石櫃台（矮掩體）、柱子、側門、對街的小店；窗戶打破了翻得過去（玩家、警察）

const secs = (s) => Math.ceil(s / SIM_DT);
const heist = (map = 'heist_bank', pick = {}, seed = 4242) => {
  const w = createWorld(seed, null, { map, heist: { ...STARTER, ...pick } });
  w.player.hsMasked = true;
  return w;
};
const put = (p, x, y, fx = x, fy = y - 1) => {
  p.x = p.px = x;
  p.y = p.py = y;
  p.vx = p.vy = 0;
  p.angle = Math.atan2(fy - y, fx - x);
};
const only = (w) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
};
// 跑 n 步，收集這段時間的事件
const run = (w, n = 1, inp = emptyInput()) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    stepWorld(w, inp);
    out.push(...w.events);
  }
  return out;
};
const count = (map, b) => {
  let n = 0;
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) if (map.getBlock(x, y) === b) n++;
  return n;
};

test('新地物：花台、大理石櫃台擋路擋子彈但看得穿；打破的窗戶走得過去（比較慢）', () => {
  for (const b of [B.PLANTER, B.TELLER]) {
    assert.deepEqual([BLOCK_INFO[b].solid, BLOCK_INFO[b].opaque, BLOCK_INFO[b].bulletproof], [true, false, true], BLOCK_INFO[b].name);
  }
  const g = BLOCK_INFO[B.WINDOW_BROKEN];
  assert.deepEqual([g.solid, g.opaque, g.bulletproof], [false, false, false]);
  assert.ok(g.speedMul < 1, '警察翻過去比較慢');
  const w = heist();
  assert.equal(w.map.getBlock(40, 18), B.TELLER, '銀行的櫃台擋子彈');
  assert.ok(count(w.map, B.PLANTER) >= 10, '大廳有花台');
});

test('每張地圖：大樓多了側門、對街有兩間穿得過去的小店，每一格空地都走得到', () => {
  for (const id of HEIST_MAPS) {
    const L = HEIST_LAYOUTS[id];
    const g = generateHeist(id, 4242);
    const m = g.map;
    assert.ok((L.shops ?? []).length >= 2, `${id}：小店`);
    for (const s of L.shops) {
      const doors = s.rows.join('').split('D').length - 1;
      assert.ok(doors >= 3, `${id} ${s.name}：前門兩格加一個側門`);
    }
    assert.ok(g.buildings.length === 1 + L.shops.length, '小地圖上有店名');
    // 大樓外牆上的門（不算前門以外只有一個的舊格局）
    const rows = L.building.rows;
    const ring = [...rows[0], ...rows[rows.length - 1], ...rows.map((r) => r[0]), ...rows.map((r) => r[r.length - 1])].join('');
    if (id !== 'heist_truck') assert.ok(ring.split('D').length - 1 >= 5, `${id}：外牆的門（前門、側門）`);
    // 從出生點走得到每一格（門、門禁門、金庫門當作過得去）
    const pass = (x, y) => m.inBounds(x, y) && (!SOLID[m.getBlock(x, y)] || [B.DOOR, B.CARDDOOR, B.VAULT].includes(m.getBlock(x, y)));
    const seen = new Uint8Array(m.w * m.h);
    const q = [[Math.floor(g.spawn.x), Math.floor(g.spawn.y)]];
    seen[q[0][1] * m.w + q[0][0]] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!pass(nx, ny) || seen[ny * m.w + nx]) continue;
        seen[ny * m.w + nx] = 1;
        q.push([nx, ny]);
      }
    }
    const lost = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (!SOLID[m.getBlock(x, y)] && !seen[y * m.w + x]) lost.push([x, y]);
    assert.deepEqual(lost, [], `${id}：走不到的地方`);
    // 花台一律只有一格厚（躲在後面才打得出去，像沙包）
    for (let y = 0; y < m.h - 1; y++) for (let x = 0; x < m.w; x++) assert.ok(!(m.getBlock(x, y) === B.PLANTER && m.getBlock(x, y + 1) === B.PLANTER), `${id}：花台 (${x}, ${y}) 兩格厚`);
  }
});

test('矮掩體：躲在花台後面往外打飛得過去，對面打過來被擋住（警察會想辦法繞過去）；袋子丟得過去；砲塔放在後面也打得出去', () => {
  const w = heist();
  only(w);
  const p = w.player;
  // 大廳西南邊的花台：(21..23, 26)
  assert.equal(w.map.getBlock(22, 26), B.PLANTER);
  put(p, 22.5, 27.5);
  const out = bulletRay(w, { x: p.x, y: p.y, dx: 0, dy: -1, ox: p.x, oy: p.y, aim: null, shooter: p.id }, 2.5);
  assert.ok(!out.hit, '自己的花台：飛過去');
  const cop = spawnEnemy(w, 'cop', 22.5, 24.5, Math.PI / 2);
  const inn = bulletRay(w, { x: cop.x, y: cop.y, dx: 0, dy: 1, ox: cop.x, oy: cop.y, aim: null, shooter: cop.id }, 3);
  assert.ok(inn.hit && inn.barrier && inn.ty === 26, '打過來：被花台擋住');
  assert.ok(coveredFrom(w, cop, p), '警察知道你躲在掩體後面');
  // 袋子丟過花台
  const b = addBag(w, 'money', 0, 0);
  b.carrier = p.id;
  p.hsBag = b.id;
  throwBag(w, p, 22.5, 20);
  run(w, secs(1));
  assert.ok(b.y < 26 && !w.map.isSolid(Math.floor(b.x), Math.floor(b.y)), `飛過花台：${b.y}`);
  // 砲塔放在花台後面：打得到另一邊的警察
  const t = heist('heist_bank', { cls: 'technician' });
  only(t);
  soundAlarm(t);
  put(t.player, 22.5, 28.5, 22.5, 26);
  placeDeploy(t, t.player);
  const s = t.hs.deps[0];
  Object.assign(s, { x: 22.5, y: 27.4, angle: -Math.PI / 2 });
  put(t.player, 2.5, 34.5);
  const c2 = spawnEnemy(t, 'cop', 22.5, 24.5, Math.PI / 2);
  Object.assign(c2, { police: true, frozen: true });
  run(t, secs(2));
  assert.ok(s.ammo < DEPLOYS.sentry.ammo, '砲塔開槍了');
  assert.ok(c2.dead || c2.hp < c2.maxHp, '打到警察');
});

test('窗戶：子彈飛過去就打破（玻璃聲、聽得到），手榴彈震破附近的；不是搶劫模式不會破', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  assert.equal(w.map.getBlock(23, 29), B.WINDOW);
  put(p, 23.5, 33.5, 23.5, 24);
  const ev = run(w, secs(0.5), { ...emptyInput(), firePressed: true, fireHeld: true, aimX: 23.5, aimY: 24 });
  assert.equal(w.map.getBlock(23, 29), B.WINDOW_BROKEN, '打破了');
  assert.ok(ev.some((e) => e.type === 'hsGlass'), '玻璃聲');
  assert.ok(ev.some((e) => e.type === 'noise' || e.type === 'hsGlass'));
  // 手榴彈
  const g = heist();
  only(g);
  soundAlarm(g);
  put(g.player, 45.5, 35.5, 45.5, 31);
  run(g, 1, { ...emptyInput(), throw: 'frag', aimX: 45.5, aimY: 30.6 });
  run(g, secs(4.5));
  const broken = [46, 47, 48].filter((x) => g.map.getBlock(x, 29) === B.WINDOW_BROKEN);
  assert.ok(broken.length >= 2, `震破附近的窗戶：${broken}`);
  // 不是搶劫模式
  const fake = { hs: null, map: w.map, events: [] };
  w.map.setBlock(24, 29, B.WINDOW);
  glassAlong(fake, 24.5, 33, 0, -1, 6, 1);
  assert.equal(breakGlass(fake, 24, 29, 1), false);
  assert.equal(w.map.getBlock(24, 29), B.WINDOW, '一般地圖：窗戶不會破');
});

test('翻窗戶：沒背袋子大約 0.6 秒、背著袋子大約 1.2 秒（不能跑）；沒打破的窗戶過不去；警察的路會走打破的窗戶', () => {
  const cross = (bag) => {
    const w = heist();
    only(w);
    soundAlarm(w);
    const p = w.player;
    breakGlass(w, 23, 29, p.id);
    if (bag) {
      const b = addBag(w, 'money', 0, 0);
      b.carrier = p.id;
      p.hsBag = b.id;
    }
    put(p, 23.5, 31);
    let inside = 0;
    for (let i = 0; i < secs(4) && p.y > 28.3; i++) {
      run(w, 1, { ...emptyInput(), moveY: -1, sprint: true });
      if (Math.floor(p.y) === 29) inside++;
    }
    assert.ok(p.y < 28.5, '翻進去了');
    return inside * SIM_DT;
  };
  const t0 = cross(false);
  const t1 = cross(true);
  assert.ok(t0 > 0.45 && t0 < 0.85, `沒背袋子：${t0.toFixed(2)} 秒`);
  assert.ok(t1 > 1 && t1 < 1.6, `背著袋子：${t1.toFixed(2)} 秒`);
  assert.ok(Math.abs(1 / CLIMB.speed - 0.6) < 0.05);
  // 沒打破的窗戶：過不去
  const w = heist();
  only(w);
  const p = w.player;
  put(p, 22.5, 31);
  run(w, secs(1.5), { ...emptyInput(), moveY: -1 });
  assert.ok(p.y > 29.6, '窗戶還在：擋住');
  // 警察找路：從大廳到外面，打破的窗戶最近
  const far = findPath(w.map, 23, 27, 23, 31);
  assert.ok(!far.some(([x, y]) => x === 23.5 && y === 29.5), '還沒打破：繞前門');
  breakGlass(w, 23, 29, p.id);
  const near = findPath(w.map, 23, 27, 23, 31);
  assert.ok(near.some(([x, y]) => x === 23.5 && y === 29.5), '打破了：走窗戶');
  assert.ok(near.length < far.length);
});

test('審查修正：警察不會一直打打不壞的花台（會繞過去）；蹲在花台後面躲得住；運鈔車的後門通到倉庫', () => {
  const w = heist();
  only(w);
  soundAlarm(w);
  const p = w.player;
  put(p, 22.5, 27.4);
  p.hp = p.maxHp = 1e6;
  const cop = spawnEnemy(w, 'cop', 22.5, 21.5, Math.PI / 2);
  Object.assign(cop, { police: true, huntUntil: 1e9 });
  let wasted = 0;
  for (let i = 0; i < secs(15) && p.hp === p.maxHp && p.hsArmor === p.hsArmorMax; i++) {
    w.hs.spawnT = 1e9;
    stepWorld(w, { ...emptyInput(), aimX: cop.x, aimY: cop.y });
    for (const e of w.events) if (e.type === 'bulletEnd' && e.hit === 'wall' && w.map.getBlock(Math.floor(e.x), Math.floor(e.y + 0.01)) === B.PLANTER) wasted++;
  }
  assert.ok(p.hp < p.maxHp || p.hsArmor < p.hsArmorMax, '警察繞過去打到人');
  assert.ok(wasted < 5, `沒有一直打花台（${wasted}）`);
  // 蹲在花台後面：遠處看不到
  p.crouching = true;
  assert.ok(coverHides(w.map, 22.5, 20.5, p), '蹲在花台後面');
  p.crouching = false;
  assert.ok(!coverHides(w.map, 22.5, 20.5, p));
  // 運鈔車：便利商店的後門進得去（以前對著牆）
  const t = generateHeist('heist_truck', 4242).map;
  assert.equal(t.getBlock(8, 7), B.LOCKED, '0.74：後門鎖著（戴面具撬得開）');
  assert.ok(!t.isSolid(8, 8) && !t.isSolid(8, 6), '後門兩邊都走得過去');
});
