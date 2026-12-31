// 第一人稱版的門：關著看不到裡面、直接打開有聲音、慢慢打開沒有聲音、門板會轉
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, easy, emptyCmd, facingThing, step } from '../demo/fps/fsim.js';
import { CHUNK, alongX, buildChunk } from '../demo/fps/fgeo.js';
import { DOOR_PROPS, Swings, doorGeo, doorPlan, doorPose, isDoor } from '../demo/fps/fdoor.js';
import { DOORS, DOOR_H, DT, WALL_H } from '../demo/fps/fdata.js';
import { cleanCmd, cleanEvent, packCmd } from '../demo/fps/fproto.js';
import { promptText } from '../demo/fps/fhud.js';
import { MAIN_W } from '../demo/fps/fcity.js';
import { makeItem } from '../src/sim/inventory.js';
import { ITEMS } from '../src/data/items.js';
import { NOISE } from '../src/config.js';
import { B } from '../src/sim/tiles.js';

const HOLD = Math.ceil((DOORS.hold - DOORS.tap) / DT) + 1;
const run = (w, n, cmd = {}) => {
  const all = [];
  for (let i = 0; i < n; i++) {
    step(w, { ...emptyCmd(), yaw: 0, ...cmd });
    all.push(...w.out.splice(0));
  }
  return all;
};
// 空地上一面牆、一扇門，人站在門口
function porch(block = B.DOOR) {
  const w = createWorld(7331);
  const p = w.player;
  w.entities = [p];
  w.enemies = [];
  w.count = 1;
  w.containers.length = 0;
  for (let y = 120; y < 141; y++) for (let x = 120; x < 141; x++) w.map.setBlock(x, y, x === 132 ? B.WALL : B.NONE);
  w.map.setBlock(132, 130, block);
  Object.assign(p, { x: 131.2, y: 130.5, px: 131.2, py: 130.5, angle: 0, pitch: 0 });
  w.noises.length = w.dirty.length = 0;
  return w;
}
const now = (w) => w.map.getBlock(132, 130);

test('點一下 F：馬上打開，10 公尺內的敵人聽得到；按住 F：慢慢打開，沒有聲音', () => {
  const w = porch();
  run(w, 1, { use: true });
  assert.equal(now(w), B.DOOR_OPEN);
  assert.deepEqual(w.noises.map((n) => [n.kind, n.radius]), [['door', NOISE.door]]);

  const q = porch();
  const a = run(q, HOLD - 6, { ease: true });
  assert.equal(now(q), B.DOOR, '還沒按夠久');
  assert.deepEqual(a.filter((v) => v.type === 'ease').map((v) => [v.on, v.x, v.y]), [[true, 132, 130]]);
  const b = run(q, 8, { ease: true });
  assert.equal(now(q), B.DOOR_OPEN);
  assert.equal(q.noises.length, 0, '敵人聽得到的聲音一個都沒有');
  assert.ok(![...a, ...b].some((v) => v.type === 'door' || v.type === 'heard'));
  // 一直按著：不會馬上又關起來；放開再按住就慢慢關
  run(q, HOLD * 2, { ease: true });
  assert.equal(now(q), B.DOOR_OPEN);
  run(q, 1);
  run(q, HOLD + 2, { ease: true });
  assert.equal(now(q), B.DOOR);
  assert.equal(q.noises.length, 0);
});

test('慢慢開到一半放開、走開、開槍：門關回去', () => {
  for (const stop of [{}, { ease: true, fire: true }, { ease: true, yaw: Math.PI, away: true }]) {
    const w = porch();
    run(w, 20, { ease: true });
    if (stop.away) Object.assign(w.player, { x: 128, px: 128 });
    const out = run(w, HOLD, stop);
    assert.equal(now(w), B.DOOR, JSON.stringify(stop));
    assert.deepEqual(out.filter((v) => v.type === 'ease').map((v) => v.on), [false]);
  }
});

test('附近的敵人：直接打開會過來看，慢慢打開不會', () => {
  const state = (cmd, n) => {
    const w = createWorld(7331);
    const p = w.player;
    const e = w.entities.find((q) => q.type === 'scav');
    w.entities = [p, e];
    w.enemies = [e];
    w.count = 2;
    w.containers.length = 0;
    for (let y = 120; y < 141; y++) for (let x = 120; x < 146; x++) w.map.setBlock(x, y, x === 132 ? B.WALL : B.NONE);
    w.map.setBlock(132, 130, B.DOOR);
    Object.assign(p, { x: 131.2, y: 130.5, px: 131.2, py: 130.5, angle: 0, pitch: 0 });
    Object.assign(e, { x: 135, y: 130.5, px: 135, py: 130.5, angle: 0, pangle: 0, state: 'patrol', guard: true, stateT: 99, look: 0, lookT: 99 }); // 背對著門
    run(w, n, cmd);
    run(w, 6);
    return e.state;
  };
  assert.notEqual(state({ use: true }, 1), 'patrol');
  assert.equal(state({ ease: true }, HOLD), 'patrol');
});

test('有鑰匙的鎖、市區大樓的大門也可以慢慢開；沒有鑰匙的不行', () => {
  const w = porch(B.LOCKED);
  const key = Object.keys(ITEMS).find((id) => ITEMS[id].cat === 'key' && ITEMS[id].lock);
  w.locks.set(130 * w.map.w + 132, ITEMS[key].lock);
  assert.equal(easy(facingThing(w, w.player)), false);
  run(w, HOLD + 2, { ease: true });
  assert.equal(now(w), B.LOCKED);
  w.player.inv.push(makeItem(w, key, 1));
  run(w, 1);
  run(w, HOLD + 2, { ease: true });
  assert.equal(now(w), B.DOOR_OPEN);
  assert.equal(w.noises.length, 0);

  const c = createWorld(3, { map: 'city' });
  const s = c.stacks.find((q) => q.name === 'tower');
  let x = s.x;
  while (c.map.getBlock(x, s.y + s.h - 1) !== B.DOOR) x++;
  for (const e of c.enemies) e.frozen = true;
  Object.assign(c.player, { x: x + 0.5, y: s.y + s.h + 0.7, px: x + 0.5, py: s.y + s.h + 0.7 });
  const yaw = -Math.PI / 2;
  assert.ok(easy(facingThing(c, Object.assign(c.player, { angle: yaw }))));
  c.noises.length = 0;
  run(c, HOLD + 2, { ease: true, yaw });
  assert.equal(c.map.getBlock(x, s.y + s.h - 1), B.DOOR_OPEN);
  assert.ok(!c.noises.some((n) => n.kind === 'door'));
  run(c, 60, { fwd: 1, yaw });
  assert.ok(c.player.y < s.y + s.h - 1.5, '走進去了');
});

test('提示寫清楚兩種開法；連線的格式認得慢慢開', () => {
  for (const open of [false, true]) assert.match(promptText({ kind: 'door', open }), /^F.*按住.*沒有聲音/);
  assert.equal(cleanCmd(JSON.parse(JSON.stringify(packCmd({ ...emptyCmd(), yaw: 0, pitch: 0, ease: true })))).ease, true);
  assert.equal(cleanCmd({ ease: 1 }).ease, false);
  assert.equal('ease' in packCmd({ ...emptyCmd(), yaw: 0, pitch: 0 }), false);
});

// ---------- 樣子 ----------

const LEAF = doorGeo();
const tris = (g, f = (p) => p) => {
  const out = [];
  const at = (i) => f([g.f[i * 8], g.f[i * 8 + 1], g.f[i * 8 + 2]]);
  for (let i = 0; i < g.n; i += 3) out.push([at(i), at(i + 1), at(i + 2)]);
  return out;
};
const SHAPE = Object.fromEntries(Object.entries(LEAF).map(([k, v]) => [k, [tris(v.solid), tris(v.farSolid)]]));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function blocked(list, o, q) {
  const d = sub(q, o);
  for (const [a, b, c] of list) {
    const [e, f, s] = [sub(b, a), sub(c, a), sub(o, a)];
    const h = cross(d, f);
    const k = dot(e, h);
    if (Math.abs(k) < 1e-9) continue;
    const u = dot(s, h) / k;
    if (u < 0 || u > 1) continue;
    const g = cross(s, e);
    const v = dot(d, g) / k;
    const t = dot(f, g) / k;
    if (v >= 0 && u + v <= 1 && t > 1e-6 && t < 1) return true;
  }
  return false;
}

for (const map of ['forest', 'mine', 'city']) test(`${map}：每一種門關著都看不到裡面（從各種角度斜斜地看，雙開門、窗戶旁邊的也是）`, () => {
  const w = createWorld(1, { map });
  const m = w.map;
  const near = new Map();
  const done = {};
  let seed = 9;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  buildChunk(w, 0, 0);
  for (let y = 2; y < m.h - 2; y++) for (let x = 2; x < m.w - 2; x++) {
    const b = m.getBlock(x, y);
    if (b !== B.DOOR && b !== B.LOCKED) continue;
    const plan = doorPlan(w, x, y);
    const { ew } = plan;
    const beside = [-1, 1].map((k) => (ew ? m.getBlock(x + k, y) : m.getBlock(x, y + k))).map((q) => (isDoor(q) ? '門' : q === B.WINDOW ? '窗' : '牆')).sort().join('');
    const k = `${plan.kind}${beside}`;
    if (done[k]) continue;
    done[k] = true;
    const layer = w.zoneGrid && x >= MAIN_W ? 1 : 0;
    const walls = [];
    const lists = [walls, []];
    const seen = new Set();
    for (const dx of [-2, 2]) for (const dy of [-2, 2]) seen.add(`${Math.floor((x + dx) / CHUNK)},${Math.floor((y + dy) / CHUNK)}`);
    for (const c of seen) {
      const id = `${c},${layer}`;
      if (!near.has(id)) {
        const q = buildChunk(w, ...c.split(',').map(Number), layer);
        near.set(id, [[...tris(q.solid), ...(q.inner ? tris(q.inner) : [])], q.doors]); // 大樓的 1 樓：裡面的牆另外放
      }
      const [solid, doors] = near.get(id);
      const part = solid.filter((t) => t.every((p) => Math.abs(p[0] - x - 0.5) < 2.6 && Math.abs(p[2] - y - 0.5) < 2.6));
      for (const l of lists) l.push(...part);
      for (const [X, Y] of doors) if (Math.abs(X - x) < 3 && Math.abs(Y - y) < 3) {
        const q = doorPose(w, X, Y);
        const [co, si] = [Math.cos(q.shut), Math.sin(q.shut)];
        lists.forEach((l, i) => l.push(...SHAPE[q.name][i].map((t) => t.map((p) => [q.x + p[0] * co - p[2] * si, p[1], q.y + p[0] * si + p[2] * co]))));
      }
    }
    const P = (a, z, d) => (ew ? [x + a, z, y + d] : [x + d, z, y + a]);
    let n = 0;
    while (n < 250) {
      const [a, z, da, dz] = [r(), 0.03 + r() * (DOOR_H - 0.05), (r() * 2 - 1) * 1.4, (r() - 0.5) * 0.6];
      if (Math.abs(a - da - 0.5) > 1.6 || Math.abs(a + da - 0.5) > 1.6 || z - dz < 0.02 || z + dz < 0.02) continue;
      n++;
      lists.forEach((l, i) => assert.ok(blocked(l, P(a - da, z - dz, -0.5), P(a + da, z + dz, 1.5)), `${k} (${x},${y}) ${i ? '遠的' : '近的'} 從 ${a.toFixed(2)},${z.toFixed(2)} 看得過去`));
    }
  }
  assert.ok(Object.keys(done).length >= 6, Object.keys(done).join());
  assert.ok(Object.keys(done).some((k) => k.includes('門')) && Object.keys(done).some((k) => k.includes('窗')));
});

test('門板開著最多凸出牆面幾公分，也不會插進門框、另一扇門', () => {
  let n = 0;
  for (const w of ['forest', 'mine', 'city'].map((map) => createWorld(1, { map }))) {
    buildChunk(w, 0, 0);
    const { map } = w;
    for (let i = 0; i < map.block.length; i++) {
      const [x, y] = [i % map.w, (i / map.w) | 0];
      if (!isDoor(map.getBlock(x, y))) continue;
      n++;
      const q = doorPose(w, x, y);
      assert.ok(DOOR_PROPS.includes(q.name), q.name);
      const long = q.name.endsWith('2') || q.name.endsWith('3') ? DOORS.pair : DOORS.single;
      for (const k of [0, 1]) {
        const a = q.shut + q.turn * k;
        const [ex, ey] = [q.x + Math.cos(a) * long, q.y + Math.sin(a) * long];
        assert.ok(ex > x - 0.06 && ex < x + 1.06 && ey > y - 0.06 && ey < y + 1.06, `(${x},${y}) ${k} ${ex - x},${ey - y}`);
      }
      // 一對的兩扇剛好碰在一起
      const { ew, wide, far } = doorPlan(w, x, y);
      if (wide && !far) {
        const o = doorPose(w, x + (ew ? 1 : 0), y + (ew ? 0 : 1));
        assert.ok(Math.hypot(o.x - q.x, o.y - q.y) - DOORS.pair * 2 < 0.005);
      }
    }
  }
  assert.ok(n > 100);
  for (const v of Object.values(LEAF)) for (const g of [v.solid, v.farSolid]) for (let i = 0; i < g.n * 8; i += 8) assert.ok(g.f[i + 1] > 0 && g.f[i + 1] < DOOR_H && Math.abs(g.f[i + 2]) < 0.12 && g.f[i] < DOORS.pair + 0.001);
  assert.ok(DOOR_H < WALL_H);
});

test('門會轉：直接打開很快、慢慢打開先開一條縫再轉完、放開會轉回去', () => {
  const s = new Swings();
  const wait = (sec) => {
    let max = 0;
    let was = s.at(3, 4, true);
    for (let i = 0; i < sec * 60; i++) {
      s.step(1 / 60);
      const a = s.at(3, 4, true);
      max = Math.max(max, Math.abs(a - was));
      was = a;
    }
    return max; // 一格最多轉多少
  };
  assert.equal(s.at(3, 4, false), 0);
  assert.equal(s.at(3, 4, true), 1);
  s.change(3, 4, B.DOOR, B.DOOR_OPEN);
  assert.ok(s.at(3, 4, true) < 0.05, '從關著的地方開始轉');
  const fast = wait(0.35);
  assert.ok(s.at(3, 4, true) > 0.85);
  wait(1);
  assert.equal(s.on.size, 0, '轉完就不用再算');
  // 慢慢開
  s.ease(3, 4, true, false);
  wait(DOORS.latch * 0.8);
  assert.ok(s.at(3, 4, false) < 0.02, '先轉把手');
  wait(DOORS.hold - DOORS.latch * 0.8);
  const half = s.at(3, 4, false);
  assert.ok(half > 0.15 && half < 0.45);
  s.change(3, 4, B.DOOR, B.DOOR_OPEN);
  assert.ok(Math.abs(s.at(3, 4, true) - half) < 1e-6, '接著轉，不會跳');
  assert.ok(wait(1.6) < fast * 0.5, '慢慢開的比較慢');
  assert.equal(s.at(3, 4, true), 1);
  // 慢慢關到一半放開
  s.ease(3, 4, true, true);
  wait(0.8);
  assert.ok(s.at(3, 4, true) < 0.95);
  s.ease(3, 4, false, true);
  wait(1.5);
  assert.equal(s.on.size, 0);
  assert.equal(s.at(3, 4, true), 1);
});
