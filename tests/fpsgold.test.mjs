// 第一人稱的金色（傳說級）槍：和別的槍不一樣的外觀、按 Y 自己的動作
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildGun } from '../demo/fps/fguns.js';
import { readModels, unpack } from '../demo/fps/fassets.js';
import { DRAW, DT } from '../demo/fps/fdata.js';
import { Hands } from '../demo/fps/fhold.js';
import { lookAct, lookTime } from '../demo/fps/flook.js';
import { Parts, at, drawGun, drawViewGun, facing, gunModel, joint, sightOf } from '../demo/fps/fmodel.js';
import { SHINE, SHOWS, charmAt, showBeats, showParts, showPose, yAct, yTime } from '../demo/fps/fshow.js';
import { SPECS } from '../demo/fps/fspec.js';
import { GILT, GLOW, Geo, MAT } from '../demo/fps/fshape.js';
import { createWorld } from '../demo/fps/fsim.js';
import { WEAPONS } from '../src/data/items.js';
import { makeItem } from '../src/sim/inventory.js';

const GOLD = Object.keys(SPECS).filter((id) => !WEAPONS[id].zombieOnly && WEAPONS[id].rarity === 'legendary').sort();
const MODELS = readModels(unpack(JSON.parse(fs.readFileSync(new URL('../assets/fps/models.json', import.meta.url), 'utf8'))));
const BASE = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 1.57, move: 0, lower: 0, run: 0, lean: 0, slide: 0, reload: null, feed: null, cycle: null, sway: [0, 0], strafe: 0, breath: 0, loaded: true, rounds: 2 };
const show = (id, b, { w = 1, loaded = true, ...more } = {}) => {
  const out = new Parts();
  const view = drawViewGun(out, id, { ...BASE, loaded, raise: b === null ? null : { kind: 'sling', act: 'show', a: 1, b, w }, ...more });
  const m = {};
  for (const [n, M] of out.list) {
    let k = n;
    for (let j = 2; m[k]; j++) k = `${n}#${j}`;
    m[k] = M;
  }
  return { m, view };
};
const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
// 各種材質佔多少面積
function areas(geos) {
  const sum = { gilt: 0, glow: 0, all: 0 };
  for (const g of geos) for (let i = 0; i < g.n; i += 3) {
    const [e, f] = [1, 2].map((m) => [0, 1, 2].map((a) => g.f[(i + m) * 8 + a] - g.f[i * 8 + a]));
    const s = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
    const k = g.u8[i * 32 + 28];
    sum.all += s;
    if (k === MAT.gilt) sum.gilt += s;
    if (k === MAT.glow) sum.glow += s;
  }
  return sum;
}
const geosOf = (id) => Object.values(buildGun(id, MODELS)).flat().map((q) => q.geo);

test('第一人稱的金色槍：七把都鑲金、有會發光的零件，其他的槍一把都沒有；遠處的簡單版不畫', () => {
  assert.equal(GOLD.length, 7);
  assert.deepEqual(Object.keys(SHOWS).sort(), GOLD);
  assert.ok(MAT.gilt === MAT.gunmetal + GILT && MAT.glow === MAT.gunmetal + GLOW);
  for (const id of Object.keys(SPECS)) {
    const s = areas(geosOf(id));
    if (!GOLD.includes(id)) assert.ok(s.gilt === 0 && (s.glow === 0 || WEAPONS[id].zombieOnly), `${id} 不是金色的，不要鑲金`);
    else assert.ok(s.gilt / s.all > 0.06 && s.glow > 0.0003, `${id} 金 ${(s.gilt / s.all).toFixed(3)}、發光 ${s.glow.toFixed(5)}`);
  }
  const near = Object.fromEntries(GOLD.map((id) => [id, geosOf(id).reduce((t, g) => t + g.n, 0)]));
  Geo.lod = 2;
  try {
    for (const id of GOLD) {
      const far = Object.values(buildGun(id, MODELS)).flat().map((q) => q.geo);
      const s = areas(far);
      assert.ok(s.gilt === 0 && s.glow === 0 && far.reduce((t, g) => t + g.n, 0) < near[id], `${id} 遠處不用畫裝飾`);
    }
  } finally {
    Geo.lod = 1;
  }
});

test('第一人稱的金色槍：裝飾不會擋到瞄準線（用照門的五把，準星上方看出去是空的）', () => {
  for (const id of GOLD) {
    const S = sightOf(id);
    if (S.scoped) continue;
    const parts = new Parts();
    drawGun(parts, { o: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] }, id);
    const geo = buildGun(id, MODELS);
    const eye = [0, S.sight + S.drop, -S.ads];
    for (const [name, M] of parts.list) {
      if (/arrow|string/.test(name)) continue;
      for (const { geo: g } of geo[name.split('.')[2]]) for (let i = 0; i < g.n; i++) {
        const k = g.u8[i * 32 + 28];
        if (k !== MAT.gilt && k !== MAT.glow) continue;
        const p = at(M, g.f[i * 8], g.f[i * 8 + 1], g.f[i * 8 + 2]);
        const d = p[2] - eye[2];
        if (d < 0.05) continue;
        const [h, v] = [(p[0] - eye[0]) / d, (p[1] - eye[1]) / d];
        assert.ok(Math.abs(h) > 0.03 || v < -0.004, `${id}.${name} 擋到準星 ${h.toFixed(3)} ${v.toFixed(3)} z=${p[2].toFixed(2)}`);
      }
    }
  }
});

test('第一人稱的金色槍：按 Y 先演自己的動作，再接平常的檢視；每一格都接得起來、手腕不會折、做完回原位', () => {
  for (const id of GOLD) for (const loaded of [true, false]) {
    assert.equal(yAct(id, loaded), 'show');
    const T = yTime(id, loaded);
    const next = lookAct(id, loaded);
    assert.ok(Math.abs(T - DRAW.show[id] - lookTime(next) + DRAW.show.join) < 1e-9 && DRAW.show[id] >= 3 && T < 8, `${id} ${T}`);
    const steps = Math.round(T * 120);
    const rest = show(id, null, { loaded }).m;
    let old = rest;
    let far = 0;
    let out = 0;
    for (let i = 0; i <= steps; i++) {
      const b = i / steps;
      const { m } = show(id, b, { loaded });
      for (const k in m) if (old[k] && /palm|body|\.mag|load/.test(k)) {
        const v = gap(m[k].o, old[k].o) * 120;
        assert.ok(v < 3.6, `${id} ${b.toFixed(3)} ${k} 一秒 ${v.toFixed(1)} 公尺，跳了`);
        // 方向也不能跳（一格最多轉十幾度）
        assert.ok(gap(m[k].f, old[k].f) < 0.34, `${id} ${b.toFixed(3)} ${k} 一格轉太多`);
      }
      const B = m[`gun.${id}.body`];
      far = Math.max(far, gap(B.f, rest[`gun.${id}.body`].f));
      const P = m[`gun.${id}.mag`] ?? m[`gun.${id}.arrow`];
      if (P && showParts(id, loaded, b).s === null) out = Math.max(out, gap(P.o, B.o));
      const list = Object.entries(m);
      const [palm, arm] = ['hand.palm', 'sleeve'].map((k) => list.filter(([n]) => n.split('#')[0] === k).map(([, M]) => M.f));
      palm.forEach((f, h) => {
        const deg = (Math.acos(Math.min(1, f.reduce((t, n, a) => t + n * arm[h][a], 0) / Math.hypot(...arm[h]))) * 180) / Math.PI;
        assert.ok(deg < 62, `${id} ${b.toFixed(2)} 第 ${h} 隻手折了 ${deg.toFixed(0)} 度`);
      });
      old = m;
    }
    for (const k in rest) assert.ok(old[k] && gap(old[k].o, rest[k].o) < 0.004, `${id} 做完 ${k} 要回到原位`);
    assert.ok(far > 1.2, `${id} 動作太小 ${far.toFixed(2)}`);
    if (next === 'mag') assert.ok(out > 0.15, `${id} 後面還是要把彈匣拿出來看`);
  }
  // 別的槍照舊
  for (const id of Object.keys(SPECS)) if (!GOLD.includes(id)) assert.ok(yAct(id) === lookAct(id) && yTime(id) === lookTime(lookAct(id)));
});

test('第一人稱的金色槍：演到一半開槍，槍很快回到手上；七套動作都不一樣', () => {
  for (const id of GOLD) {
    const T = yTime(id);
    for (const s of [0.25, 0.45, 0.7]) {
      const b = (s * DRAW.show[id]) / T;
      const n = 15;
      let old = show(id, b).m;
      for (let i = 1; i <= n; i++) {
        const { m } = show(id, b + (i / 120) / T, { w: 1 - i / n });
        assert.ok(gap(m['hand.palm'].o, old['hand.palm'].o) < 0.18, `${id} ${s} 手跳了`);
        old = m;
      }
      assert.ok(gap(old[`gun.${id}.body`].f, show(id, null).m[`gun.${id}.body`].f) < 0.02, `${id} ${s} 沒有回到手上`);
    }
  }
  const looks = GOLD.map((id) => JSON.stringify([SHOWS[id].hand, SHOWS[id].spin, SHOWS[id].beats]));
  assert.equal(new Set(looks).size, 7);
  // 真的按 Y
  const w = createWorld(3);
  for (const id of GOLD) {
    const it = makeItem(w, id);
    it.mag = WEAPONS[id].mag;
    const h = new Hands();
    h.swap({ kind: 'gun', id, it }, 0);
    for (let i = 0; i < 400 && h.raise(DT, false); i++); // 先拿出來
    h.look();
    let n = 0;
    let first = null;
    for (; n < 700; n++) {
      const r = h.raise(DT, false);
      first ??= r;
      if (!r) break;
    }
    assert.ok(first.look && first.act === 'show' && Math.abs(n * DT - yTime(id)) < 0.05, `${id} ${n * DT}`);
    h.look();
    for (let i = 0; i < 60; i++) h.raise(DT, false);
    let k = 0;
    while (h.raise(DT, true)) k++;
    assert.ok(k * DT < 0.2, `${id} 開槍後 ${(k * DT).toFixed(2)} 秒才收掉`);
  }
});

test('第一人稱的金色槍：發光從暗到亮掃過去，做完和平常一樣亮；聲音對得上動作', () => {
  for (const id of GOLD) {
    let most = 0;
    let least = 9;
    for (let b = 0; b <= 1; b += 0.01) {
      const { shine } = showPose(id, b);
      assert.ok(shine.length === 4 && shine.every(Number.isFinite), id);
      most = Math.max(most, shine[0]);
      least = Math.min(least, shine[0] * shine[3]);
    }
    assert.ok(most >= 1.7 && least < 0.75, `${id} ${most} ${least}`);
    for (const b of [0, 1]) {
      const { shine } = showPose(id, b);
      assert.ok(shine[0] === SHINE[0] && shine[2] === 0 && (shine[3] === 1 || shine[1] > gunModel(id).tip[2] + 0.04), `${id} ${b} ${shine}`);
    }
    assert.deepEqual(showPose(id, 0.4, 0).shine.filter((_, i) => i !== 1), [1, 0, 1], `${id} 收掉就恢復`);
    const beats = showBeats(id);
    assert.ok(beats.length >= 3 && beats.every(([t]) => t > 0 && t < 1) && beats.every((q, i) => !i || q[0] >= beats[i - 1][0]), id);
    for (const [, , to] of SHOWS[id].spin ?? []) assert.ok(beats.some(([t, k]) => k === 'catch' && t < to && t > to - 0.05), `${id} 接住要有聲音`);
  }
  const audio = fs.readFileSync(new URL('../demo/fps/faudio.js', import.meta.url), 'utf8');
  for (const k of new Set(GOLD.flatMap((id) => showBeats(id).map((q) => q[1])))) assert.ok(audio.includes(`      ${k}: (t`), `${k} 沒有聲音`);
});

test('第一人稱的金色槍：蛇會繞著滅音器爬，鐵鍊和紙垂怎麼轉都往下垂', () => {
  const M = facing(5, 1.2, 7, 0.6);
  // 蛇：離槍管中心的距離不變
  const y = 0.034;
  for (const turn of [0, 0.3, 1.7]) {
    const J = charmAt('rifle_silenced', M, { turn });
    assert.ok(gap(at(J, 0, y, 0.4), at(M, 0, y, 0.4)) < 1e-9, '中心不動');
    if (turn === 0.3) assert.ok(gap(at(J, 0.03, y, 0.4), at(M, 0.03, y, 0.4)) > 0.02);
  }
  const lowest = (J, id) => {
    const g = buildGun(id, MODELS).charm[0].geo;
    let c = [0, 0, 0];
    for (let i = 0; i < g.n; i++) c = c.map((v, k) => v + at(J, g.f[i * 8], g.f[i * 8 + 1], g.f[i * 8 + 2])[k] / g.n);
    return c;
  };
  for (const pitch of [-0.8, 0, 0.9, 1.5, 2.6]) {
    const K = joint(M, 0, 0, 0, pitch);
    const c = lowest(charmAt('sniper_mist', K), 'sniper_mist');
    const hook = at(K, 0, 0.022, 0.789);
    assert.ok(hook[1] - c[1] > 0.02 && Math.hypot(c[0] - hook[0], c[2] - hook[2]) < 0.02, `槍抬 ${pitch}，紙垂要在下面 ${hook[1] - c[1]}`);
  }
  for (const roll of [-1.2, -0.5, 0, 0.6]) {
    const K = joint(M, 0, 0, 0, 0, 0, roll);
    const c = lowest(charmAt('shotgun_foreman', K), 'shotgun_foreman');
    const mid = at(K, -0.025, -0.01, -0.075);
    assert.ok(mid[1] - c[1] > 0.02, `槍歪 ${roll}，鐵鍊要在下面 ${(mid[1] - c[1]).toFixed(3)}`);
  }
});
