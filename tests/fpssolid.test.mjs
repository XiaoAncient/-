// 第一人稱原型：東西擋子彈、擋視線、擋人的範圍，要和畫出來的一樣大
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { rayWorld } from '../demo/fps/fray.js';
import { buildChunk, CHUNK } from '../demo/fps/fgeo.js';
import { buildProps, PROPS } from '../demo/fps/fplants.js';
import { readModels, unpack } from '../demo/fps/fassets.js';
import { crateLook } from '../demo/fps/fsolid.js';
import { B, SOLID } from '../src/sim/tiles.js';

const props = buildProps(readModels(unpack(JSON.parse(fs.readFileSync(new URL('../assets/fps/models.json', import.meta.url), 'utf8')))));
const w = createWorld(7331);
const { map } = w;
let seed = 1;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const where = {};
for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) (where[map.getBlock(x, y)] ??= []).push([x, y]);

// 這一格畫了哪些三角形（樹只看樹幹，草、葉子不算）
const chunks = new Map();
const cells = new Map();
function drawn(tx, ty) {
  const key = `${tx},${ty}`;
  if (cells.has(key)) return cells.get(key);
  const out = [];
  const add = (P) => {
    if (Math.max(P[1], P[4], P[7]) < 0.05 || Math.max(P[0], P[3], P[6]) < tx || Math.min(P[0], P[3], P[6]) > tx + 1 || Math.max(P[2], P[5], P[8]) < ty || Math.min(P[2], P[5], P[8]) > ty + 1) return;
    out.push(P);
  };
  for (let cy = Math.floor((ty - 3) / CHUNK); cy <= Math.floor(ty / CHUNK); cy++) for (let cx = Math.floor((tx - 3) / CHUNK); cx <= Math.floor(tx / CHUNK); cx++) {
    const id = `${cx},${cy}`;
    if (!chunks.has(id)) chunks.set(id, buildChunk(w, cx, cy));
    const c = chunks.get(id);
    const { f, n } = c.solid;
    for (let i = 0; i < n; i += 3) add([0, 1, 2].flatMap((k) => [f[(i + k) * 8], f[(i + k) * 8 + 1], f[(i + k) * 8 + 2]]));
    for (const [prop, x, z, y, yaw, s, h] of c.props) {
      const name = PROPS[prop];
      if (Math.floor(x) !== tx || Math.floor(y) !== ty || /^(grass|fern)/.test(name)) continue;
      const [co, si] = [Math.cos(yaw), Math.sin(yaw)];
      for (const part of ['solid', 'crate']) {
        const g = props[name][part];
        for (let i = 0; i < (g?.n ?? 0); i += 3) {
          const P = [0, 1, 2].flatMap((k) => {
            const [a, b, d] = [g.f[(i + k) * 8] * s, g.f[(i + k) * 8 + 1] * h, g.f[(i + k) * 8 + 2] * s];
            return [x + a * co - d * si, z + b, y + a * si + d * co];
          });
          if (!/fir|pine|oak/.test(name) || Math.min(P[1], P[4], P[7]) <= 2.2) add(P);
        }
      }
    }
  }
  cells.set(key, out);
  return out;
}
// 射線多遠碰到三角形（y 往上）
function cross(P, o, d) {
  const e1 = [P[3] - P[0], P[4] - P[1], P[5] - P[2]];
  const e2 = [P[6] - P[0], P[7] - P[1], P[8] - P[2]];
  const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
  if (Math.abs(a) < 1e-9) return Infinity;
  const s = [o[0] - P[0], o[1] - P[1], o[2] - P[2]];
  const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / a;
  if (u < 0 || u > 1) return Infinity;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / a;
  if (v < 0 || u + v > 1) return Infinity;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / a;
  return t > 0 ? t : Infinity;
}

test('第一人稱：樹、石頭、沙包、木箱擋子彈的範圍和畫出來的一樣大', () => {
  for (const [name, most] of [['ROCK', 0.07], ['TREE', 0.04], ['BARRIER', 0.04], ['CRATE', 0.05]]) {
    let n = 0;
    let air = 0; // 沒有東西卻擋住
    let ghost = 0; // 有東西卻穿過去
    const list = where[B[name]];
    for (let r = 0; r < 16; r++) {
      const [tx, ty] = list[Math.floor(rnd() * list.length)];
      for (let k = 0; k < 90; k++) {
        // 從 3 公尺外打這一格裡的一點，只看這一格裡面的那一段
        const a = rnd() * 6.283;
        const o = [tx + 0.5 + Math.cos(a) * 3, 0.4 + rnd() * 1.3, ty + 0.5 + Math.sin(a) * 3];
        const q = [tx + rnd(), rnd() * 2.1 + 0.05, ty + rnd()];
        const l = Math.hypot(...q.map((v, i) => v - o[i]));
        const d = q.map((v, i) => (v - o[i]) / l);
        let [t0, t1] = [0, 9];
        for (const [i, lo] of [[0, tx], [2, ty]]) {
          const [p, m] = [(lo - o[i]) / d[i], (lo + 1 - o[i]) / d[i]];
          t0 = Math.max(t0, Math.min(p, m));
          t1 = Math.min(t1, Math.max(p, m));
        }
        if (d[1] < 0) t1 = Math.min(t1, (0.03 - o[1]) / d[1]);
        if (t1 <= t0 + 0.01) continue;
        const near = Math.min(...drawn(tx, ty).map((P) => cross(P, o, d)).filter((t) => t >= t0 - 1e-3 && t <= t1 + 1e-3), Infinity);
        const at = (i) => o[i] + d[i] * (t0 + 1e-4);
        const hit = rayWorld(w, { x: at(0), y: at(2), z: at(1) }, { x: d[0], y: d[2], z: d[1] }, t1 - t0 - 2e-4, 'bullet');
        const stop = hit && hit.b >= 0;
        n++;
        if (stop && near > 9) air++;
        if (!stop && near < 9) ghost++;
      }
    }
    assert.ok(n > 800);
    assert.ok(air / n < most, `${name}：${((air / n) * 100).toFixed(1)}% 沒有東西卻擋住`);
    assert.ok(ghost / n < 0.08, `${name}：${((ghost / n) * 100).toFixed(1)}% 有東西卻穿過去`);
  }
});

test('第一人稱：隔著柵欄打對面，沒有東西擋住就打得過去', () => {
  let n = 0;
  let bad = 0;
  const who = {};
  while (n < 1500) {
    const [fx, fy] = where[B.FENCE][Math.floor(rnd() * where[B.FENCE].length)];
    const a = rnd() * 6.283;
    const [r1, r2] = [1 + rnd() * 4, 2 + rnd() * 9];
    const p = { x: fx + 0.5 + Math.cos(a) * r1, y: fy + 0.5 + Math.sin(a) * r1, z: 1.62 };
    const q = { x: fx + 0.5 - Math.cos(a) * r2, y: fy + 0.5 - Math.sin(a) * r2, z: 1 + rnd() * 0.6 };
    if ([p, q].some((s) => map.isSolid(Math.floor(s.x), Math.floor(s.y)))) continue;
    n++;
    const l = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l, z: (q.z - p.z) / l };
    const hit = rayWorld(w, p, d, l, 'bullet');
    if (!hit || hit.b < 0) continue;
    assert.notEqual(hit.b, B.FENCE, '柵欄不擋子彈');
    const done = new Set();
    let seen = false;
    for (let t = 0; t < l && !seen; t += 0.2) {
      const [x, y] = [Math.floor(p.x + d.x * t), Math.floor(p.y + d.y * t)];
      if (done.has(`${x},${y}`) || map.getBlock(x, y) === B.FENCE) continue;
      done.add(`${x},${y}`);
      seen = drawn(x, y).some((P) => cross(P, [p.x, p.z, p.y], [d.x, d.z, d.y]) < l);
    }
    if (!seen) {
      bad++;
      who[hit.b] = (who[hit.b] ?? 0) + 1;
    }
  }
  assert.ok(bad / n < 0.008, `${bad} / ${n} ${JSON.stringify(who)}`);
});

test('第一人稱：走路撞到東西停在畫出來的邊邊，走不進去，也不會抖', () => {
  const g = createWorld(7331);
  g.enemies = [];
  g.entities = [g.player];
  const p = g.player;
  let walls = 0;
  for (const name of ['TREE', 'ROCK', 'FENCE', 'BARRIER', 'CRATE', 'WALL']) {
    const list = where[B[name]] ?? [];
    let tried = 0;
    for (let k = 0; k < list.length && tried < 6; k += 7) {
      const [tx, ty] = list[k];
      const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => [1, 2, 3].every((i) => [-1, 0, 1].every((j) => g.map.getBlock(tx + dx * i + dy * j, ty + dy * i + dx * j) === B.NONE)));
      if (!dir || (name === 'CRATE' && crateLook(tx, ty).barrels)) continue; // 圓的油桶會沿著邊邊滑過去
      tried++;
      Object.assign(p, { x: tx + 0.5 + dir[0] * 2.5, y: ty + 0.5 + dir[1] * 2.5, vx: 0, vy: 0 });
      const yaw = Math.atan2(-dir[1], -dir[0]);
      let old = null;
      for (let i = 0; i < 100; i++) {
        old = { x: p.x, y: p.y };
        step(g, { ...emptyCmd(), yaw, pitch: 0, fwd: 1 });
        g.out.length = 0;
        const id = g.map.getBlock(Math.floor(p.x), Math.floor(p.y));
        if (SOLID[id] && id !== B.TREE && id !== B.ROCK) assert.fail(`${name} 走進去了`);
      }
      if (name === 'FENCE' || name === 'CRATE' || name === 'WALL' || name === 'BARRIER') {
        walls++;
        const gap = Math.max(Math.abs(p.x - tx - 0.5), Math.abs(p.y - ty - 0.5));
        assert.ok(gap < 1.2 && gap > 0.45, `${name} 停在 ${gap.toFixed(2)}`);
        assert.ok(Math.hypot(p.x - old.x, p.y - old.y) < 0.02, `${name} 還在抖`);
      }
    }
    assert.ok(tried > 0, name);
  }
  assert.ok(walls > 8);
});
