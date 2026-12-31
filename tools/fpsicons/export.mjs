// 物品圖第一步：把第一人稱的槍、近戰、投擲物、配件模型匯出給 Blender（render.py）用
// 用法：node tools/fpsicons/export.mjs <資料夾>
import fs from 'node:fs';
import path from 'node:path';
import { readModels, unpack } from '../../demo/fps/fassets.js';
import { attGeo, buildGun, throwGeo } from '../../demo/fps/fguns.js';
import { GLOW, HANG, bladeBits, meleeGeo } from '../../demo/fps/fblades.js';
import { BITS, caseBits, caseGeo } from '../../demo/fps/fknives.js';
import { Parts, drawGun } from '../../demo/fps/fmodel.js';
import { SPECS } from '../../demo/fps/fspec.js';
import { GUNTEX, IDENT, MAT, MATS } from '../../demo/fps/fshape.js';

const out = path.resolve(process.argv[2]);
fs.mkdirSync(out, { recursive: true });
const models = readModels(unpack(JSON.parse(fs.readFileSync(new URL('../../assets/fps/models.json', import.meta.url), 'utf8'))));

// list：[{ tex, geo, M }]。一個頂點 11 個 float：位置、法線、uv、顏色；三個頂點一個三角形；材質分組
function save(id, list) {
  const groups = {};
  for (const { tex, geo, M } of list) {
    const names = tex === 'guns' ? GUNTEX : MATS;
    for (let i = 0; i < geo.n; i++) {
      const F = i * 8;
      const B = i * 32;
      const p = geo.f.subarray(F, F + 3);
      const n = [0, 1, 2].map((k) => geo.i8[B + 12 + k] / 127);
      const at = [0, 1, 2].map((a) => M.o[a] + M.r[a] * p[0] + M.u[a] * p[1] + M.f[a] * p[2]);
      const nn = [0, 1, 2].map((a) => M.r[a] * n[0] + M.u[a] * n[1] + M.f[a] * n[2]);
      const mat = geo.u8[B + 28];
      const name = mat === MAT.gilt ? 'gilt' : mat === MAT.glow ? 'glow' : names[mat]; // 金色的槍：鑲金、會發光的零件另外畫
      (groups[name] ??= []).push(...at, ...nn, geo.f[F + 4], geo.f[F + 5], ...[0, 1, 2].map((k) => geo.u8[B + 24 + k] / 128));
    }
  }
  const head = Object.entries(groups).map(([name, v]) => [name, v.length / 11]);
  fs.writeFileSync(path.join(out, `${id}.json`), JSON.stringify(head));
  fs.writeFileSync(path.join(out, `${id}.bin`), Buffer.from(new Float32Array(Object.values(groups).flat()).buffer));
}

for (const id of Object.keys(SPECS)) {
  const parts = new Parts();
  drawGun(parts, IDENT, id);
  const guns = buildGun(id, models);
  save(id, parts.list.flatMap(([name, M]) => guns[name.split('.')[2]].map((q) => ({ ...q, M }))));
}
const one = (id, geo) => save(id, [{ tex: 'mats', geo, M: IDENT }]);
for (const [id, g] of Object.entries(attGeo())) one(id, g);
// 近戰：連掛在刀尾的流蘇、鏈條和符文一起（往刀尾的方向拉直、垂一點）
const bits = bladeBits();
for (const [id, g] of Object.entries(meleeGeo())) {
  const list = [{ tex: 'mats', geo: g, M: IDENT }];
  if (GLOW[id]) list.push({ tex: 'mats', geo: bits[GLOW[id]], M: IDENT });
  let p = HANG[id]?.from;
  (HANG[id]?.parts ?? []).forEach(([name, len], i) => {
    const a = 0.35 + i * 0.16;
    const f = [0, -Math.sin(a), -Math.cos(a)];
    const u = [0, Math.cos(a), -Math.sin(a)];
    const turn = name === 'link' && i % 2;
    list.push({ tex: 'mats', geo: bits[name], M: { o: p, r: turn ? u : [1, 0, 0], u: turn ? [-1, 0, 0] : u, f: f.map((n) => n * len) } });
    p = p.map((n, k) => n + f[k] * len);
  });
  save(id, list);
}
// 開箱的刀：會動的零件擺成打開的樣子；暗影雙匕畫兩把
const knives = caseBits();
for (const [id, g] of Object.entries(caseGeo())) {
  const list = [{ tex: 'mats', geo: g, M: IDENT }];
  const from = [];
  for (const { name, at: [y, z], on } of BITS[id] ?? []) {
    const o = on === undefined ? [0, y, z] : [0, from[on][1] + y, from[on][2] + z];
    from.push(o);
    list.push({ tex: 'mats', geo: knives[name], M: { ...IDENT, o } });
  }
  if (id === 'melee_shadow') {
    const tilt = (a, o) => ({ o, r: [1, 0, 0], u: [0, Math.cos(a), Math.sin(a)], f: [0, -Math.sin(a), Math.cos(a)] });
    list[0].M = tilt(0.42, [0.01, 0, 0.052]);
    list.push({ tex: 'mats', geo: g, M: tilt(-0.42, [-0.01, 0, -0.052]) });
  }
  save(id, list);
}
for (const [id, g] of Object.entries(throwGeo())) one(id === 'grenade' ? 'ammo_40mm' : `throw_${id}`, g);
console.log(`${fs.readdirSync(out).length / 2} 個模型`);
