import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, emptyCmd } from '../demo/fps/fsim.js';
import { DT, NET, STACKS, TUNE } from '../demo/fps/fdata.js';
import { ROOMS } from '../demo/fps/fcity.js';
import { STYLE, CHUNK, buildChunk } from '../demo/fps/fgeo.js';
import { buildWell } from '../demo/fps/fwell.js';
import { canSee, headOf, rayBody, rayWorld } from '../demo/fps/fray.js';
import { floorOf, nearWell, seenFrom, stackCity, streetPos, wellAt } from '../demo/fps/fstack.js';
import { B } from '../src/sim/tiles.js';
import { emitNoise } from '../src/sim/noise.js';
import { FpsHost } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION } from '../src/config.js';

// 市區的六棟大樓（demo/fps/fstack.js、fwell.js）：1 樓就在街上，樓梯用走的，2 樓以上的畫面疊在 1 樓正上方

const NAMES = Object.keys(STACKS);
const city = (seed = 5) => createWorld(seed, { map: 'city' });
const alone = (w) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc');
  w.enemies = [];
  return w;
};
const go = (w, x, y) => Object.assign(w.player, { x, y, px: x, py: y, vx: 0, vy: 0 });
// 整棟大樓裡的位置：從大樓左上角算，高度從 1 樓的地板算
const spot = (w, e) => {
  const q = streetPos(w, e.x, e.y);
  const at = floorOf(w, e.x, e.y);
  return [q.x - at?.stack.x, q.y - at?.stack.y, (at?.f ?? 0) * (at?.stack.floor ?? 0) + (e.lift ?? 0)];
};
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

test('大樓：六棟都能從 1 樓一路走到頂樓再走下來，不用按 F，換層的時候位置不會跳', () => {
  for (const name of NAMES) {
    const w = alone(city());
    const p = w.player;
    const s = w.stacks.find((q) => q.name === name);
    const W = s.wells[0];
    const [X, E, D, L] = [W.x - s.x, W.edge - s.y, W.dir, W.run + 0.5];
    go(w, W.x + 0.5, W.edge - D * 0.5);
    step(w, emptyCmd());
    let last = spot(w, p);
    let jump = 0;
    const to = (x, y) => {
      for (let i = 0; i < 400; i++) {
        const c = spot(w, p);
        if (Math.hypot(x - c[0], y - c[1]) < 0.12) return;
        step(w, { ...emptyCmd(), yaw: Math.atan2(y - c[1], x - c[0]), fwd: 1 });
        const n = spot(w, p);
        jump = Math.max(jump, far(n, last));
        last = n;
      }
      assert.fail(`${name} 卡在 ${last}`);
    };
    const flight = (a, b) => {
      to(X + a, E - D * 0.4);
      to(X + a, E + D * L);
      to(X + b, E + D * L);
      to(X + b, E - D * 0.4);
    };
    for (let f = 1; f < s.at.length; f++) {
      flight(0.5, 2.5);
      assert.equal(floorOf(w, p.x, p.y).f, f, name);
      assert.ok(Math.abs(p.lift) < 1e-9 && Math.abs(last[2] - f * s.floor) < 1e-9);
    }
    for (let f = s.at.length - 2; f >= 0; f--) {
      flight(2.5, 0.5);
      assert.equal(floorOf(w, p.x, p.y).f, f, name);
    }
    assert.ok(jump < 0.1, `${name} 一步最多 ${jump}`);
  }
});

test('大樓：1 樓的窗戶看得穿，關著的大門、牆看不穿；2 樓以上看不到外面', () => {
  const w = alone(city());
  const { map } = w;
  for (const s of w.stacks) {
    const at = (x, y) => map.getBlock(s.x + x, s.y + y);
    const edge = [];
    for (let x = 1; x < s.w - 1; x++) edge.push([x, 0, 0, -1], [x, s.h - 1, 0, 1]);
    for (let y = 1; y < s.h - 1; y++) edge.push([0, y, -1, 0], [s.w - 1, y, 1, 0]);
    const n = { window: 0, door: 0 };
    for (const [x, y, dx, dy] of edge) {
      const from = { x: s.x + x + 0.5 + dx, y: s.y + y + 0.5 + dy, z: 1.5 };
      const to = { x: s.x + x + 0.5 - dx, y: s.y + y + 0.5 - dy, z: 1.5 };
      const see = canSee(w, from, to) && canSee(w, to, from);
      if (at(x, y) === B.WINDOW) n.window++, assert.ok(see, `${s.name} 窗戶 ${x},${y}`);
      else assert.ok(!see, `${s.name} ${x},${y} 不該看得穿`);
      if (at(x, y) === B.DOOR) n.door++;
    }
    assert.ok(n.window >= 4 && n.door >= 1, `${s.name} ${JSON.stringify(n)}`);
    // 樓上：四面都是實心的
    for (const q of s.at.slice(1)) for (let x = 0; x < s.w; x++) for (const y of [0, s.h - 1]) assert.ok([B.WALL, B.VOID, B.ROOF].includes(map.getBlock(q.x + x, q.y + y)) || q.label.endsWith('屋頂'), `${q.label} ${x},${y}`);
  }
});

test('大樓：用槍的敵人會走樓梯追上來，不會瞬移', () => {
  for (const name of ['tower', 'psych']) {
    const w = city();
    const p = w.player;
    const s = w.stacks.find((q) => q.name === name);
    const W = s.wells[0];
    const D = W.dir;
    const m = w.enemies.find((e) => e.type === 'merc' && !e.guard);
    w.enemies = [m];
    w.entities = [p, m];
    w.byId = new Map(w.entities.map((e) => [e.id, e]));
    const spots = [];
    for (let y = 1; y < s.h - 1; y++) for (let x = 1; x < s.w - 1; x++) {
      const q = { x: s.x + x + 0.5, y: s.y + y + 0.5, z: 1.5 };
      const d = Math.hypot(q.x - W.x - 0.5, q.y - W.edge);
      if (d > 1.5 && d < 9 && !w.map.isSolid(s.x + x, s.y + y) && !wellAt(w, q.x, q.y) && canSee(w, q, { x: W.x + 0.5, y: W.edge - D * 0.5, z: 1.5 })) spots.push([d, q]);
    }
    const { x, y } = spots.sort((a, b) => b[0] - a[0])[0][1];
    Object.assign(m, { x, y, px: x, py: y });
    go(w, W.x + 0.5, W.edge - D * 0.5);
    m.angle = Math.atan2(p.y - y, p.x - x);
    const tick = (cmd = emptyCmd()) => {
      p.hp = p.maxHp = 1e9;
      step(w, cmd);
      w.out.length = 0;
    };
    for (let i = 0; i < 400 && m.state !== 'combat'; i++) tick();
    assert.equal(m.state, 'combat', name);
    const path = [[W.x + 0.5, W.edge + D * (W.run + 0.5)], [W.x + 2.5, W.edge + D * (W.run + 0.5)], [W.x + 2.5, W.edge - D * 1.5]];
    let last = spot(w, m);
    let jump = 0;
    let up = false;
    for (let t = 0; t < 40 / DT && !up; t++) {
      const a = streetPos(w, p.x, p.y);
      const [q] = path;
      if (q && Math.hypot(q[0] - a.x, q[1] - a.y) < 0.12) path.shift();
      tick(path.length ? { ...emptyCmd(), yaw: Math.atan2(path[0][1] - a.y, path[0][0] - a.x), fwd: 1 } : undefined);
      const n = spot(w, m);
      jump = Math.max(jump, far(n, last));
      last = n;
      up = floorOf(w, m.x, m.y)?.f === 1;
    }
    assert.ok(up, `${name} 沒有追上來 ${m.state}`);
    assert.ok(jump < 0.2, `${name} 一步 ${jump}`);
  }
});

test('大樓：街上的聲音傳到樓上每層剩一半，在同一個位置；1 樓就在街上，不用再傳', () => {
  const w = alone(city());
  const s = w.stacks.find((q) => q.name === 'tower');
  const hear = (x, y, r) => {
    w.noises.length = 0;
    emitNoise(w, x, y, r, 'gun', 1);
    return w.noises.filter((n) => (floorOf(w, n.x, n.y)?.stack ?? s) === s).map((n) => [floorOf(w, n.x, n.y)?.f ?? -1, n.radius, n.dz ?? 0, n.x, n.y]);
  };
  const inside = hear(s.x + 5, s.y + 10, 40);
  for (const [f, r, dz, x, y] of inside.filter((n) => n[0] > 0)) {
    assert.ok(Math.abs(r - 40 / 2 ** f) < 1e-9 && Math.abs(dz + f * s.floor) < 1e-9);
    assert.ok(Math.abs(x - s.at[f].x - 5) < 1e-9 && Math.abs(y - s.at[f].y - 10) < 1e-9, '正上方');
  }
  assert.deepEqual(inside.map((n) => n[0]).sort(), [0, 1, 2, 3]);
  // 開門、關門：樓上聽到的也分得出是哪一種
  for (const b of [B.DOOR, B.DOOR_OPEN]) {
    w.noises.length = 0;
    w.map.setBlock(s.x + 5, s.y + 10, b);
    emitNoise(w, s.x + 5.5, s.y + 10.5, 40, 'door', 1);
    const up = w.noises.filter((n) => n.dz);
    assert.ok(up.length && up.every((n) => n.shut === (b === B.DOOR)));
  }
  w.map.setBlock(s.x + 5, s.y + 10, B.NONE);
  const out = hear(s.x + 14.5, s.y + s.h + 5, 40);
  const second = out.find((n) => n[0] === 1);
  assert.ok(second[1] > 14 && second[1] < 20, `二樓聽得到街上 ${second[1]}`);
  assert.ok(second[4] > s.at[1].y + s.h - 2, '從靠街的那一邊');
  assert.ok(!hear(s.x + 14.5, s.y + s.h + 60, 40).some((n) => n[0] > 0), '太遠了傳不到');
  // 消音槍（15 公尺）在馬路對面，樓上聽不到
  assert.ok(!hear(s.x + 14.5, s.y + s.h + 12, 15).some((n) => n[0] > 0));
});

test('大樓：站在樓梯上的人，看到的頭、身體在哪裡就打得到哪裡（站著、趴著、狗）', () => {
  const shoot = (e, z) => rayBody(e, { x: e.x + 5, y: e.y, z }, { x: -1, y: 0, z: 0 }, 9);
  const man = { kind: 'npc', type: 'merc', x: 10, y: 10, yaw: 0, stance: 0, lift: 1.4 };
  assert.ok(shoot(man, headOf(man).z)?.head && shoot(man, 1.4 + 0.9) && !shoot(man, 0.9));
  const flat = { ...man, prone: true };
  assert.ok(shoot(flat, 1.4 + 0.25) && !shoot(flat, 0.25));
  const dog = { kind: 'npc', type: 'dog', beast: true, x: 10, y: 10, yaw: Math.PI / 2, lift: 1.4 };
  assert.ok(shoot(dog, 1.4 + 0.5) && !shoot(dog, 0.5));
});

test('大樓：別層的隊友、標記照真正的方向和高度畫', () => {
  const w = alone(city());
  const s = w.stacks.find((q) => q.name === 'tower');
  const up = { x: s.at[1].x + 5, y: s.at[1].y + 6, z: 1.7 };
  assert.deepEqual(seenFrom(w, up, { x: s.x + 9, y: s.y + 9 }), { x: s.x + 5, y: s.y + 6, z: 1.7 + s.floor });
  const back = seenFrom(w, { x: s.x + 5, y: s.y + 6, z: 1 }, { x: s.at[2].x + 3, y: s.at[2].y + 3 });
  assert.deepEqual(back, { x: s.at[2].x + 5, y: s.at[2].y + 6, z: 1 - 2 * s.floor });
  const same = { x: 5, y: 6, z: 1 };
  assert.equal(seenFrom(w, same, { x: 8, y: 8 }), same);
  assert.equal(seenFrom({ map: w.map }, same, { x: 8, y: 8 }), same, '別的地圖不管');
});

// 模型的三角形（座標：世界）
const tris = (g, dx = 0, dz = 0, dy = 0) => {
  const out = [];
  for (let i = 0; i < g.n; i += 3) out.push([0, 1, 2].map((j) => [g.f[(i + j) * 8] + dx, g.f[(i + j) * 8 + 1] + dz, g.f[(i + j) * 8 + 2] + dy]));
  return out;
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const pierce = (T, o, d, max = 1) => T.some(([a, b, c]) => {
  const e = sub(b, a);
  const f = sub(c, a);
  const h = cross(d, f);
  const k = dot(e, h);
  if (Math.abs(k) < 1e-9) return false;
  const s = sub(o, a);
  const u = dot(s, h) / k;
  if (u < 0 || u > 1) return false;
  const q = cross(s, e);
  const v = dot(d, q) / k;
  if (v < 0 || u + v > 1) return false;
  const t = dot(f, q) / k;
  return t > 1e-6 && t < max;
});

test('大樓：樓梯間的模型沒有洞：從樓梯上往四面八方看，除了樓梯口都是牆、地板、天花板', () => {
  const w = alone(city());
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const s of w.stacks) {
    const W = s.wells[0];
    const [X, E, D] = [W.x - s.x, W.edge - s.y, W.dir];
    const T = tris(buildWell(s, STYLE[ROOMS[s.name]], s.at.at(-1).label.endsWith('屋頂') ? 'R' : null));
    let leak = 0;
    let n = 0;
    while (n < 500) {
      // 眼睛：某一層的平台上
      const f = Math.floor(rnd() * (s.at.length - 1));
      const o = [X + 0.3 + rnd() * 2.4, (f + 0.5) * s.floor + 1.6, E + D * (W.run + 0.3 + rnd() * 0.4)];
      const a = rnd() * Math.PI * 2;
      const b = (rnd() - 0.5) * 2.6;
      const d = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)];
      if (d[2] * D < -0.02) continue; // 往樓梯口的那一邊本來就是通的
      n++;
      if (!pierce(T, o, d, 30)) leak++;
    }
    assert.equal(leak, 0, `${s.name} ${leak} 條`);
  }
});

test('大樓：外牆的窗戶遠遠看是黑的、走近看得到裡面；樓上的窗戶是貼在牆上的', () => {
  const w = alone(city());
  const s = w.stacks.find((q) => q.name === 'tower');
  const c = buildChunk(w, Math.floor((s.x + 8) / CHUNK), Math.floor((s.y + 8) / CHUNK));
  assert.ok(c.inner.n > 300 && c.panes, '裡面另外放，走近才畫');
  // 窗戶中間：外牆是空的，黑玻璃擋住
  let x = s.x + 1;
  while (w.map.getBlock(x, s.y + s.h - 1) !== B.WINDOW) x++;
  const e = buildChunk(w, Math.floor(x / CHUNK), Math.floor((s.y + s.h - 1) / CHUNK));
  const o = [x + 0.32, 1.3, s.y + s.h + 1.5];
  const d = [0, 0, -2.4];
  assert.ok(!pierce(tris(e.solid), o, d), '看得穿');
  assert.ok(pierce(tris(e.panes), o, d), '遠的時候是黑的');
  assert.ok(pierce(tris(e.solid), [x + 0.32, 1.3 + 2.8, o[2]], d), '二樓的窗戶看不進去');
  const wood = buildChunk(createWorld(5), 1, 1);
  assert.ok(!wood.inner && !wood.panes, '別的地圖不用');
});

test('大樓：站在樓梯附近才準備隔壁那一層；從樓梯看得到對面平台上的人，直直隔著地板看不到', () => {
  const w = alone(city());
  const s = w.stacks.find((q) => q.name === 'tower');
  const W = s.wells[0];
  const D = W.dir;
  assert.ok(nearWell(w, W.x + 0.5, W.edge - D * 2) && !nearWell(w, s.x + 3, s.y + 20));
  const land = { x: W.x + 0.5, y: W.edge + D * (W.run + 0.5), z: s.floor / 2 + 1.6 };
  assert.ok(canSee(w, { x: W.x + 0.5, y: W.edge - D * 0.5, z: 1.6 }, land));
  assert.ok(!canSee(w, { x: s.x + 8, y: s.y + 12, z: 1.6 }, { x: s.at[1].x + 8, y: s.at[1].y + 12, z: 1.6 }));
  const hit = rayWorld(w, land, { x: 0, y: 0, z: -1 }, 9, 'bullet');
  assert.ok(Math.abs(hit.t - 1.6) < 0.05, `平台的地板 ${hit.t}`);
});

test('大樓連線：來回延遲 0.4 秒走上樓，自己畫面上不會被拉回來', () => {
  const code = '123456';
  const lag = 12;
  const host = new FpsHost({ seed: 5, code, map: 'city' });
  const down = [];
  const upq = [];
  let m = null;
  let q = 0;
  let sn = 0;
  const sess = host.connect((t) => down.push([host.ticks + lag, t]), () => {});
  host.message(sess, JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code, name: '甲' }));
  const tick = (n, cmd = {}, each = () => {}) => {
    for (let i = 0; i < n; i++) {
      while (upq.length && upq[0][0] <= host.ticks) host.message(sess, upq.shift()[1]);
      host.tick();
      while (down.length && down[0][0] <= host.ticks) {
        const msg = JSON.parse(down.shift()[1]);
        if (msg.t === 'w') {
          const w = stackCity(createMirror(msg.seed, msg.id, msg.mapId));
          applyMapChanges(w, msg.map, 1 << 16);
          m = new Mirror(w, msg.seed, { ...TUNE }, (c) => upq.push([host.ticks + lag, JSON.stringify({ t: 'in', i: c, q: q++, a: sn })]));
        } else if (msg.t === 's') {
          sn = msg.sn;
          m.receive(msg);
        }
      }
      m?.step({ ...emptyCmd(), yaw: 0, ...cmd });
      m?.w.out.splice(0);
      each();
    }
  };
  tick(50);
  alone(host.world);
  const p = host.world.byId.get(sess.id);
  const s = host.world.stacks.find((k) => k.name === 'mall');
  const W = s.wells[0];
  const D = W.dir;
  Object.assign(p, { x: W.x + 0.5, y: W.edge - D * 0.8, px: W.x + 0.5, py: W.edge - D * 0.8 });
  tick(60);
  const me = m.w;
  let last = spot(me, me.player);
  let jump = 0;
  const each = () => {
    const n = spot(me, me.player);
    jump = Math.max(jump, far(n, last));
    last = n;
  };
  const away = (D * Math.PI) / 2;
  tick(Math.round(((W.run + 1.2) / 2.2) * 60), { yaw: away, fwd: 1 }, each);
  tick(100, { yaw: 0, fwd: 1 }, each);
  assert.equal(floorOf(me, me.player.x, me.player.y).f, 1, '自己這邊先上去');
  tick(Math.round(((W.run + 1.6) / 2.2) * 60), { yaw: -away, fwd: 1 }, each);
  tick(60, {}, each);
  assert.equal(floorOf(host.world, p.x, p.y).f, 1);
  assert.ok(far(spot(me, me.player), spot(host.world, p)) < 0.05);
  assert.ok(jump < 0.15, `一步最多 ${jump}`);
});
