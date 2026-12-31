// 第一人稱原型：槍裝了配件之後的樣子——每一把槍 × 每一個裝得上的配件
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Parts, at, drawGun, drawViewGun, gunModel, sightOf, tipOf } from '../demo/fps/fmodel.js';
import { attGeo, buildGun } from '../demo/fps/fguns.js';
import { cleanBody, packBody } from '../demo/fps/fproto.js';
import { readModels, unpack } from '../demo/fps/fassets.js';
import { ATTACHMENTS, WEAPONS } from '../src/data/items.js';
import { attFits } from '../src/data/attachments.js';

const RAID_GUNS = Object.keys(WEAPONS).filter((id) => !/^(zw|train)_/.test(id));
const MODELS = readModels(unpack(JSON.parse(fs.readFileSync(new URL('../assets/fps/models.json', import.meta.url), 'utf8'))));
const ATT = attGeo();
const GEO = Object.fromEntries(RAID_GUNS.map((id) => [id, buildGun(id, MODELS)]));
const ROOT = { o: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] };
const FITS = (id) => Object.keys(ATTACHMENTS).filter((a) => attFits(id, a));
const isAtt = (n) => n.startsWith('att.') || n.endsWith('.ext');
const partsOf = (id, att, more = {}) => {
  const out = new Parts();
  drawGun(out, ROOT, id, 1, {}, { att, ...more });
  return out.list;
};
const geosOf = (n) => (n.startsWith('att.') ? [{ geo: ATT[n.slice(4)] }] : n.startsWith('gun.') ? GEO[n.split('.')[1]][n.split('.')[2]] ?? [] : []);
// 走過一個零件的每個三角形
function tris(list, fn) {
  for (const [n, M] of list) for (const { geo: g } of geosOf(n)) for (let i = 0; i < g.n; i += 3) fn([0, 1, 2].map((j) => at(M, g.f[(i + j) * 8], g.f[(i + j) * 8 + 1], g.f[(i + j) * 8 + 2])), n);
}
// 表面上的點，放進 4 公釐的格子
const CELL = 0.004;
const kept = new Map(); // 沒有在動的零件：算一次就好
function cells([part]) {
  if (kept.has(part[0]) && part[1] === ROOT) return kept.get(part[0]);
  const out = new Set();
  tris([part], ([a, b, c]) => {
    const long = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(...p.map((v, i) => v - q[i]))));
    const k = Math.max(1, Math.ceil(long / CELL));
    for (let p = 0; p <= k; p++) for (let q = 0; q <= k - p; q++) out.add(a.map((v, i) => Math.floor((v * p + b[i] * q + c[i] * (k - p - q)) / k / CELL)).join());
  });
  if (part[1] === ROOT) kept.set(part[0], out);
  return out;
}
const touch = (A, B) => {
  for (const s of A) {
    const [x, y, z] = s.split(',').map(Number);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (B.has(`${x + i},${y + j},${z + k}`)) return true;
  }
  return false;
};
const full = (id, sight = 'att_reddot', muzzle = 'att_suppressor') => Object.fromEntries(FITS(id).filter((a) => (ATTACHMENTS[a].slot !== 'sight' || a === sight) && (ATTACHMENTS[a].slot !== 'muzzle' || a === muzzle)).map((a) => [ATTACHMENTS[a].slot, a]));

test('第一人稱的配件：每一把槍、每一個裝得上的配件，都接在槍上，不會浮在空中', () => {
  let n = 0;
  for (const id of RAID_GUNS) for (const a of FITS(id)) {
    const list = partsOf(id, { [ATTACHMENTS[a].slot]: a });
    const mine = list.filter(([k]) => (a === 'att_magext' ? k.endsWith('.ext') : k === `att.${a}`));
    assert.equal(mine.length, 1, `${id} 裝了 ${a} 看不到`);
    const rest = list.filter((q) => !mine.includes(q) && (a !== 'att_magext' || !gunModel(id).parts.includes('mag') || q[0].endsWith('.mag')));
    assert.ok(rest.some((q) => touch(cells(mine), cells([q]))), `${id} 的 ${a} 沒有碰到槍`);
    n++;
  }
  assert.ok(n > 150, `${n}`);
});

test('第一人稱的配件：原廠的照門、狙擊鏡、消焰器、前握把會換掉，不會疊在一起', () => {
  for (const id of RAID_GUNS) {
    const names = (att) => partsOf(id, att).map(([k]) => k.split('.')[2]).filter(Boolean);
    const { parts } = gunModel(id);
    const [bare, all] = [names(null), names(full(id))];
    assert.ok(!bare.includes('fold') && !bare.includes('ext'), id);
    for (const k of ['iron', 'glass', 'muz', 'stub']) if (parts.includes(k)) assert.ok(bare.includes(k) && !all.includes(k), `${id} ${k}`);
    if (parts.includes('iron')) assert.ok(all.includes('fold'), `${id} 照門要摺下去`);
    if (attFits(id, 'att_reddot') && WEAPONS[id].type !== 'pistol') assert.ok(parts.includes('iron') || parts.includes('glass'), id);
    // 配件之間也不能重疊
    const on = partsOf(id, full(id)).filter(([k]) => /laser|grip|light|suppressor/.test(k));
    for (const p of on) for (const q of on) {
      if (p[0] >= q[0]) continue;
      const [A, B] = [cells([p]), cells([q])];
      let same = 0;
      for (const c of A) if (B.has(c)) same++;
      assert.ok(same < 12, `${id} 的 ${p[0]} 和 ${q[0]} 疊在一起（${same}）`);
    }
  }
});

test('第一人稱的配件：裝了瞄準器或滅音器，瞄準的正中央沒有東西擋住', () => {
  for (const id of RAID_GUNS) for (const att of [full(id), { ...full(id), sight: undefined }]) {
    const S = sightOf(id, att);
    if (S.scoped) continue;
    const eye = [0, S.sight + S.drop, -S.ads];
    // 有紅點鏡：正中央附近都要空的；用照門：準星尖端以上要空的
    const seen = (p) => [p[0] / (p[2] - eye[2]), (p[1] - eye[1]) / (p[2] - eye[2])];
    const low = att.sight ? -0.014 : 0.0008;
    const list = partsOf(id, att);
    for (const x of [-0.006, 0, 0.006]) tris(list, (t, n) => {
      if (t.some((p) => p[2] - eye[2] < 0.05)) return;
      const q = t.map(seen);
      for (let a = 0; a < 3; a++) {
        const [u, v] = [q[a], q[(a + 1) % 3]];
        if (u[0] > x === v[0] > x) continue;
        const y = u[1] + ((v[1] - u[1]) * (x - u[0])) / (v[0] - u[0]);
        assert.ok(y < low || y > 0.016, `${id} ${att.sight ?? '照門'} 被 ${n} 擋到（${x}, ${y.toFixed(4)}）`);
      }
    });
  }
});

test('第一人稱的配件：子彈和火光從裝好的槍口出來；換彈時加長彈匣跟著彈匣走', () => {
  const BASE = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, swing: null, toss: null, sway: [0, 0], strafe: 0, breath: 0, raise: null, slide: 0, feed: null, cycle: null, loaded: true, rounds: 2 };
  for (const id of RAID_GUNS) {
    for (const a of ['att_suppressor', 'att_brake']) if (attFits(id, a)) {
      let end = -9;
      tris(partsOf(id, { muzzle: a }).filter(([k]) => k.startsWith('att.')), (t) => (end = Math.max(end, ...t.map((p) => p[2]))));
      assert.ok(Math.abs(tipOf(id, { muzzle: a })[2] - end) < 0.012, `${id} ${a} 槍口 ${tipOf(id, { muzzle: a })[2]} ${end}`);
    }
    if (!attFits(id, 'att_magext') || !gunModel(id).parts.includes('mag')) continue;
    for (let i = 0; i <= 40; i++) {
      const out = new Parts();
      drawViewGun(out, id, { ...BASE, att: full(id), reload: { u: i / 40, empty: true } });
      const [m, e] = ['mag', 'ext'].map((k) => out.list.filter(([n]) => n === `gun.${id}.${k}`).map(([, M]) => M.o.map((v) => v.toFixed(5)).join()));
      assert.deepEqual(e, m, `${id} 換彈 ${i}`);
    }
  }
});

test('連線：隊友和敵人槍上的配件看得到，亂送的不會壞掉', () => {
  const e = { id: 3, kind: 'player', gun: { id: 'rifle_ar', att: { sight: 'att_reddot', muzzle: 'att_suppressor' } } };
  const v = JSON.parse(JSON.stringify(packBody(e)));
  assert.deepEqual(cleanBody(v).att, e.gun.att);
  assert.equal(cleanBody(JSON.parse(JSON.stringify(packBody({ ...e, gun: { id: 'rifle_ar' } })))).att, null);
  assert.deepEqual(cleanBody(JSON.parse(JSON.stringify(packBody({ ...e, kind: 'npc' })))).att, e.gun.att, '敵人的也要');
  for (const bad of [1, 'x', {}, [], [99], ['a', null, -1, 0.5]]) assert.equal(cleanBody([...v.slice(0, 9), bad]).att, null, JSON.stringify(bad));
  const dead = cleanBody(JSON.parse(JSON.stringify(packBody({ ...e, dead: true, deadT: 2, death: { type: 'spin', yaw: 1, from: 2, side: 1, part: 'head', gone: [] } }))));
  assert.ok(dead.deadT === 2 && dead.death.type === 'spin' && dead.att.sight === 'att_reddot');
});
