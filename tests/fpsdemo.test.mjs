import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, STUBS } from '../tools/webdemo.mjs';
import { MouseFilter, edgeOf, lockMouse } from '../demo/fps/fmouse.js';
import { Watch, bearing, marks } from '../demo/fps/fwatch.js';
import { REC, Sfx, hearing, soundFiles, tail } from '../demo/fps/faudio.js';
import { linesOf } from '../src/data/voices.js';
import { HOLDS, buildHand, drawHand } from '../demo/fps/fhand.js';
import { LOOK } from '../demo/fps/fshader.js';
import { createWorld, step, emptyCmd, makeScav, setDoor, seesPlayer, hitBody, shoot, eyeOf, kickDeg, deathOf, partOf, goneOf, say } from '../demo/fps/fsim.js';
import { rayWorld, rayBody, canSee, headOf } from '../demo/fps/fray.js';
import { SOLIDS, BODY, WALL_H, TUNE, TUNE_INFO, QUALITY, SCAV, RECOIL, RELOAD, LOADOUT, GORE, SMOKE, GUNPLAY, DT, NIGHT, AWARE, LINES, SAY } from '../demo/fps/fdata.js';
import { buildChunk, houseStyles, lightField, CHUNK, BORDER } from '../demo/fps/fgeo.js';
import { Geo, STRIDE, MATS, LEAVES, GUNTEX } from '../demo/fps/fshape.js';
import { buildProps, PROPS } from '../demo/fps/fplants.js';
import { buildGuns, fist } from '../demo/fps/fguns.js';
import { buildGore, buildOutfit, OUTFIT_COUNT } from '../demo/fps/fsoldier.js';
import { files, readModels, unpack } from '../demo/fps/fassets.js';
import { Parts, cyclePose, drawViewGun, feedStep, gunModel, magPose, shellPose } from '../demo/fps/fmodel.js';
import { DEATHS, DEATH_TIME, animate, drawScav, glide, livePose, newAnim } from '../demo/fps/fbody.js';
import { muzzleSmoke, severed, splash, stepGib } from '../demo/fps/fgore.js';
import { viewProj } from '../demo/fps/fdraw.js';
import { B, F, SOLID } from '../src/sim/tiles.js';
import { WEAPONS } from '../src/data/items.js';
import { NPC, VISION } from '../src/config.js';

// 第一人稱原型（demo/fps.html）：有高度的射線、瞄到頭才爆頭、敵人、地圖的模型

// 一塊空地：玩家在 (130.5, 130.5) 往東看，敵人在正前方 d 公尺（不會動、不會開槍）
function arena(d = 10, seed = 7) {
  const w = createWorld(seed);
  for (let y = 110; y < 150; y++) {
    for (let x = 110; x < 190; x++) {
      w.map.setBlock(x, y, B.NONE);
      w.map.setFloor(x, y, F.GRASS);
      w.roof[y * w.map.w + x] = 0;
    }
  }
  const p = w.player;
  Object.assign(p, { x: 130.5, y: 130.5, px: 130.5, py: 130.5, yaw: 0, pitch: 0 });
  const e = makeScav(w, 1, { x: 130.5 + d, y: 130.5, angle: 0, guard: true }); // 背對玩家
  w.enemies = d ? [e] : [];
  return { w, p, e };
}
const run = (w, n, f = () => ({})) => {
  const all = [];
  for (let i = 0; i < n; i++) {
    step(w, { ...emptyCmd(), ...f(i) });
    all.push(...w.events.splice(0));
  }
  return all;
};
const EAST = { x: 1, y: 0, z: 0 };

test('第一人稱：瞄到頭就是爆頭，瞄身體不會', () => {
  for (const [z, head] of [[BODY.stand.head, true], [1.1, false], [0.4, false]]) {
    const { w, e } = arena(10);
    e.hp = 1e9;
    shoot(w, w.player, 'rifle_ar', { x: 130.5, y: 130.5, z }, 0, 0, 0);
    const hits = run(w, 30).filter((v) => v.type === 'hit');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].head, head, `高度 ${z}`);
    assert.equal(hits[0].dmg, WEAPONS.rifle_ar.damage * (head ? 2 : 1));
  }
});

test('第一人稱：從頭頂上面、旁邊飛過去的打不到', () => {
  const { e } = arena(10);
  const o = (z, y = 130.5) => ({ x: 130.5, y, z });
  assert.equal(rayBody(e, o(BODY.stand.head + BODY.headR + 0.02), EAST, 50), null);
  assert.equal(rayBody(e, o(1.62, 130.5 + BODY.headR + 0.02), EAST, 50), null);
  assert.equal(rayBody(e, o(1, 130.5 + BODY.r + 0.02), EAST, 50), null);
  assert.equal(rayBody(e, o(1.62), EAST, 5), null, '還沒飛到');
  assert.equal(rayBody(e, { x: 135, y: 130.5, z: 1 }, { x: -1, y: 0, z: 0 }, 50), null, '往反方向');
});

test('第一人稱：瞄準（右鍵）對著頭開一槍會爆頭，一直打會打死', () => {
  const { w, e } = arena(12);
  const ev = run(w, 200, (i) => ({ yaw: 0, pitch: 0, aiming: true, fire: i > 30 }));
  assert.ok(ev.find((v) => v.type === 'hit' && v.id === e.id)?.head, '第一發打在頭上');
  assert.ok(e.dead);
  assert.equal(w.kills, 1);
});

test('第一人稱：敵人打你照機率爆頭，不看打到哪裡', () => {
  const { w, p } = arena(10);
  let heads = 0;
  for (let i = 0; i < 2000; i++) {
    p.hp = 100;
    p.dead = false;
    hitBody(w, { by: 1, gun: 'pistol_old', d: EAST, gone: 5, x: p.x, y: p.y, z: 1.6 }, p, true);
    if (w.events.splice(0).find((v) => v.type === 'hit').head) heads++;
  }
  assert.ok(heads > 2000 * SCAV.headChance * 0.6 && heads < 2000 * SCAV.headChance * 1.5, `${heads}`);
});

test('第一人稱：沙包擋住低的子彈，高的飛過去；蹲在後面看不到', () => {
  const { w, p, e } = arena(10);
  w.map.setBlock(132, 130, B.BARRIER);
  const ray = (z) => rayWorld(w, { x: 131.5, y: 130.5, z }, EAST, 5, 'bullet');
  assert.equal(ray(0.5)?.b, B.BARRIER);
  assert.ok(Math.abs(ray(0.5).t - 0.5) < 1e-9);
  assert.equal(ray(1.5), null);
  e.yaw = Math.PI;
  e.state = 'fight';
  assert.equal(seesPlayer(w, e), 2, '站著看得到身體');
  p.crouching = true;
  assert.equal(seesPlayer(w, e) < 2, true, '蹲著最多看到頭頂');
});

test('第一人稱：窗戶中間打得過去、上下打不過去；門擋視線不擋子彈；屋頂擋得住', () => {
  const { w } = arena(0);
  const ray = (z, mode) => rayWorld(w, { x: 131.5, y: 130.5, z }, EAST, 5, mode);
  w.map.setBlock(133, 130, B.WINDOW);
  assert.equal(ray(1.5, 'bullet'), null);
  assert.equal(ray(1.5, 'sight'), null);
  assert.equal(ray(0.5, 'bullet').b, B.WINDOW);
  assert.equal(ray(2.4, 'bullet').b, B.WINDOW);
  w.map.setBlock(133, 130, B.DOOR);
  assert.equal(ray(1.5, 'bullet'), null);
  assert.equal(ray(1.5, 'sight').b, B.DOOR);
  w.roof[130 * w.map.w + 131] = 1;
  const up = rayWorld(w, { x: 131.5, y: 130.5, z: 1.6 }, { x: 0, y: 0, z: 1 }, 50, 'bullet');
  assert.equal(up.b, -2);
  assert.ok(Math.abs(up.t - (WALL_H - 1.6)) < 1e-9);
});

test('第一人稱：灌木擋視線；自己站在裡面往外看不擋', () => {
  const { w } = arena(0);
  w.map.setBlock(133, 130, B.BUSH);
  const a = { x: 131.5, y: 130.5, z: 1 };
  const b = { x: 136.5, y: 130.5, z: 1 };
  assert.equal(canSee(w, a, b), false);
  assert.equal(canSee(w, { ...a, z: 1.62 }, { ...b, z: 1.62 }), true, '站著看得過去');
  assert.equal(canSee(w, { ...a, x: 133.5 }, b), true);
});

test('第一人稱：F 開門、關門；有人站在門口關不起來；門板改了畫面要重畫', () => {
  const { w, p } = arena(0);
  w.map.setBlock(132, 130, B.DOOR);
  run(w, 1, () => ({ use: true, yaw: 0 }));
  assert.equal(w.map.getBlock(132, 130), B.DOOR_OPEN);
  assert.deepEqual(w.dirty, [[132, 130]]);
  p.x = 132.5;
  assert.equal(setDoor(w, 132, 130, false), false);
  p.x = 130.5;
  run(w, 1, () => ({ use: true, yaw: 0 }));
  assert.equal(w.map.getBlock(132, 130), B.DOOR);
});

test('第一人稱：前後左右照看的方向走，跑步要往前、會累', () => {
  const { w, p } = arena(0);
  run(w, 60, () => ({ side: 1, yaw: 0 })); // 往東看、按 D：往南
  assert.ok(p.y > 132.5 && Math.abs(p.x - 130.5) < 0.05);
  const y = p.y;
  run(w, 60, () => ({ fwd: 1, yaw: -Math.PI / 2 })); // 往北看、按 W：往北
  assert.ok(p.y < y - 2.5);
  run(w, 420, (i) => ({ fwd: 1, sprint: true, yaw: i % 120 < 60 ? 0 : Math.PI }));
  assert.ok(p.tired);
});

test('第一人稱：拾荒者看到你會開槍；聽到槍聲會過來找', () => {
  const { w, p, e } = arena(14);
  e.yaw = e.look = Math.PI;
  p.maxHp = p.hp = 1e9;
  const ev = run(w, 600);
  assert.ok(ev.some((v) => v.type === 'spot'));
  assert.ok(ev.some((v) => v.type === 'shot' && v.id === e.id));
  assert.ok(ev.some((v) => v.type === 'hurt'), '打得中');

  const b = arena(25);
  b.w.player.y = 118; // 他背對這裡，看不到
  shoot(b.w, b.p, 'rifle_ar', eyeOf(b.p), -Math.PI / 2, 0.5, 0);
  assert.equal(b.e.state, 'search');
});

test('第一人稱：被打死就不能動；沒受傷一陣子會回血', () => {
  const { w, p } = arena(0);
  p.hp = 50;
  p.hurtT = 0;
  run(w, 300);
  assert.equal(p.hp, 50);
  run(w, 400);
  assert.equal(p.hp, 100);
  hitBody(w, { by: 1, gun: 'sniper_bolt', d: EAST, gone: 1, x: p.x, y: p.y, z: 1 }, Object.assign(p, { hp: 1 }), false);
  assert.ok(p.dead);
  const x = p.x;
  run(w, 60, () => ({ fwd: 1, fire: true, firePressed: true }));
  assert.equal(p.x, x);
});

test('第一人稱：地圖上每一種會擋路的地物都有高度（不然畫面上看不到、撞得到）', () => {
  const w = createWorld(7331);
  for (const id of new Set(w.map.block)) if (SOLID[id]) assert.ok(SOLIDS[id] || id === B.DEEP, `地物 ${id}`);
  assert.ok(w.roof.some((v) => v), '房子有屋頂');
  assert.ok(w.enemies.length > 30);
  for (const e of w.enemies) assert.ok(!w.map.isSolid(Math.floor(e.x), Math.floor(e.y)));
});

// 一個模型：頂點都是正常的數字、三個一組、法線長度是 1、貼圖編號對得到；回傳最低和最高
function checkGeo(g, name, layers) {
  assert.ok(g.n > 0 && g.n % 3 === 0, `${name} ${g.n} 個頂點`);
  const lo = [9e9, 9e9, 9e9];
  const hi = [-9e9, -9e9, -9e9];
  for (let i = 0; i < g.n; i++) {
    for (let k = 0; k < 6; k++) if (k !== 3 && !Number.isFinite(g.f[i * 8 + k])) assert.fail(`${name} 第 ${i} 個頂點不是數字`);
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], g.f[i * 8 + k]);
      hi[k] = Math.max(hi[k], g.f[i * 8 + k]);
    }
    const b = i * STRIDE;
    const n = Math.hypot(g.i8[b + 12], g.i8[b + 13], g.i8[b + 14]) / 127;
    if (n < 0.6 || n > 1.5) assert.fail(`${name} 第 ${i} 個頂點的法線長度 ${n}`);
    if (g.u8[b + 28] >= layers) assert.fail(`${name} 沒有第 ${g.u8[b + 28]} 張貼圖`);
  }
  return { lo, hi };
}
const ART = new URL('../assets/fps/', import.meta.url);
const models = () => readModels(unpack(JSON.parse(fs.readFileSync(new URL('models.json', ART), 'utf8'))));

test('第一人稱：地圖的模型頂點都正常、貼圖編號對得到、不會跑出那一塊太遠', () => {
  const w = createWorld(7331);
  for (let cy = -BORDER; cy < 16 + BORDER; cy += 3) {
    for (let cx = -BORDER; cx < 16 + BORDER; cx += 3) {
      const { solid, ground, props } = buildChunk(w, cx, cy);
      for (const [name, g] of [['地上的東西', solid], ['地面', ground]]) {
        if (!g.n) continue;
        const { lo, hi } = checkGeo(g, `(${cx},${cy}) ${name}`, MATS.length);
        for (const [k, c] of [[0, cx], [2, cy]]) assert.ok(lo[k] > c * CHUNK - 3 && hi[k] < (c + 1) * CHUNK + 3, `(${cx},${cy}) ${name}跑出去`);
        assert.ok(lo[1] > -3 && hi[1] < 14, `(${cx},${cy}) ${name} 高度 ${lo[1]}～${hi[1]}`);
      }
      for (const [id, ...v] of props) {
        assert.ok(PROPS[id], `(${cx},${cy}) 沒有第 ${id} 種東西`);
        assert.ok(v.length === 8 && v.every(Number.isFinite), `(${cx},${cy}) ${PROPS[id]}`);
      }
    }
  }
});

test('第一人稱：美術素材都在、都不是空的、出處有寫、伺服器認得', () => {
  const list = files();
  assert.equal(new Set(list).size, (MATS.length + LEAVES.length + GUNTEX.length) * 2 + 1);
  const credits = fs.readFileSync(new URL('../assets/CREDITS.md', import.meta.url), 'utf8');
  const serve = fs.readFileSync(new URL('../tools/serve.mjs', import.meta.url), 'utf8');
  for (const f of list) {
    assert.ok(fs.statSync(new URL(f, ART)).size > 500, f);
    assert.match(f, /\.(webp|jpg|json)$/, `${f}：公開連結的人拿不到這種檔案`);
    assert.ok(credits.includes(`\`${f.replace(/_[cn]\.(webp|jpg)$/, '')}\``), `${f} 沒有寫在 CREDITS.md`);
    assert.ok(serve.includes(`'${path.extname(f)}':`), `serve.mjs 不認得 ${f}`);
  }
  assert.deepEqual(fs.readdirSync(ART).sort(), [...list].sort(), '沒有用不到的檔案');
  assert.match(fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8'), /polyhaven\.com/);
});

test('第一人稱：樹、草、石頭、士兵、槍的模型都正常，遠處用的比較省', () => {
  const m = models();
  const props = buildProps(m);
  assert.deepEqual(Object.keys(props), PROPS);
  for (const [k, p] of Object.entries(props)) {
    for (const part of ['solid', 'leaf', 'crate', 'farSolid', 'farLeaf']) {
      if (!p[part]?.n) continue;
      const { lo, hi } = checkGeo(p[part], `${k}.${part}`, { crate: GUNTEX, leaf: LEAVES, farLeaf: LEAVES }[part]?.length ?? MATS.length);
      assert.ok(lo[1] > -1 && hi[1] < 18, `${k}.${part} 高度 ${lo[1]}～${hi[1]}`);
    }
    // 草不能擋住準星（站著眼睛 1.6 公尺、蹲著 1 公尺）
    if (p.fade) assert.ok(checkGeo(p.leaf, k, LEAVES.length).hi[1] < 0.8, `${k} 太高`);
  }
  const total = (o) => Object.values(o).reduce((n, g) => n + g.n, 0);
  for (let i = 0; i < OUTFIT_COUNT; i++) {
    const near = buildOutfit(i);
    Geo.lod = 2;
    const far = buildOutfit(i);
    Geo.lod = 1;
    for (const [k, g] of Object.entries(near)) checkGeo(g, `第 ${i} 套 ${k}`, MATS.length);
    for (const [k, g] of Object.entries(far)) checkGeo(g, `第 ${i} 套遠的 ${k}`, MATS.length);
    assert.ok(total(far) < total(near) * 0.5, `第 ${i} 套 ${total(near)} → ${total(far)}`);
  }
  const near = buildGuns(m);
  const far = buildGuns();
  for (const [k, g] of Object.entries(near)) {
    assert.deepEqual(Object.keys(far[k]).sort(), Object.keys(g).sort(), `${k} 遠近的零件要一樣`);
    for (const set of [g, far[k]]) for (const [n, l] of Object.entries(set)) for (const q of l) checkGeo(q.geo, `${k}.${n}`, q.tex === 'mats' ? MATS.length : GUNTEX.length);
  }
});

test('第一人稱：室內比外面暗、越裡面越暗，沒有屋頂的地方是全亮', () => {
  const w = createWorld(7331);
  const L = lightField(w);
  assert.equal(houseStyles(w).length, L.length);
  let inside = 0;
  let sum = 0;
  for (let i = 0; i < L.length; i++) {
    assert.ok(L[i] > 0.1 && L[i] <= 1);
    if (!w.roof[i]) assert.equal(L[i], 1);
    else {
      inside++;
      sum += L[i];
    }
  }
  assert.ok(inside > 100 && sum / inside < 0.7, `平均 ${sum / inside}`);
});

test('第一人稱：畫質越低，每一項都不會比較重；看多遠的預設在範圍裡', () => {
  const [a, b, c] = [QUALITY.high, QUALITY.medium, QUALITY.low];
  for (const k of ['scale', 'msaa', 'shadow', 'layers', 'rays', 'near', 'grass']) assert.ok(a[k] >= b[k] && b[k] >= c[k] && a[k] > c[k], k);
  for (const [k, v] of Object.entries(TUNE_INFO)) assert.ok(TUNE[k] >= v[0] && TUNE[k] <= v[1], k);
});

test('第一人稱：正前方的東西在畫面中間，右邊的在右邊，高的在上面', () => {
  const m = viewProj([10, 1.6, 10], 0, 0, 1, 1.6, 0.05, 100); // 往東看：南邊在右手邊
  const at = (x, h, y) => {
    const c = [0, 1, 3].map((r) => m[r] * x + m[4 + r] * h + m[8 + r] * y + m[12 + r]);
    return [c[0] / c[2], c[1] / c[2], c[2]];
  };
  const mid = at(20, 1.6, 10);
  assert.ok(Math.abs(mid[0]) < 1e-5 && Math.abs(mid[1]) < 1e-5 && mid[2] > 0);
  assert.ok(at(20, 1.6, 12)[0] > 0.05);
  assert.ok(at(20, 3, 10)[1] > 0.05);
  assert.ok(at(0, 1.6, 10)[2] < 0, '背後');
});

test('第一人稱：調整的數字會用到（爆頭倍率）', () => {
  const { w, e } = arena(5);
  w.tune = { ...TUNE, headMul: 3 };
  e.hp = 1e9;
  hitBody(w, { by: 0, gun: 'rifle_ar', d: EAST, gone: 5, x: e.x, y: e.y, z: 1.62 }, e, true);
  assert.equal(w.events.find((v) => v.type === 'hit').dmg, WEAPONS.rifle_ar.damage * 2 * 3);
});

test('第一人稱的網頁版：只帶用得到的檔案，產生的地圖和遊戲一模一樣', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'webfps-'));
  try {
    fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}');
    const list = build(out);
    // 其他模式、同事的資料不能放到網頁上
    for (const f of list) assert.ok(!/train|heist|zombie|overtime|faces|players|voices|raid_/.test(f) || STUBS.includes(f), f);
    for (const f of list) if (f.endsWith('.js')) assert.doesNotMatch(fs.readFileSync(path.join(out, f), 'utf8'), /wang|同事/i, f);
    for (const f of STUBS) if (list.includes(f)) assert.ok(fs.statSync(path.join(out, f)).size < 1000, f);
    const web = await import(pathToFileURL(path.join(out, 'demo/fps/fsim.js')));
    for (const seed of [7331, 5]) {
      const a = createWorld(seed);
      const b = web.createWorld(seed);
      assert.deepEqual(b.map.block, a.map.block);
      assert.deepEqual(b.map.floor, a.map.floor);
      assert.equal(b.enemies.length, a.enemies.length);
    }
    // 網頁裡不能有從最上層開始的路徑（放到網頁上會找不到）
    for (const f of ['index.html', 'demo/fps.css', 'demo/fps/faudio.js']) assert.doesNotMatch(fs.readFileSync(path.join(out, f), 'utf8'), /(url\(|src="|href="|fetch\(['"`])\//, f);
    for (const m of fs.readFileSync(path.join(out, 'index.html'), 'utf8').matchAll(/(?:src|href)="(?!data:|https:)([^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, m[1])), m[1]);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('第一人稱：Z 趴下，眼睛很低、爬得慢；趴下的過程不能開槍；再按 Z 爬起來', () => {
  const { w, p } = arena(0);
  const ev = run(w, 20, (i) => ({ prone: i === 0, fire: true, firePressed: true }));
  assert.ok(p.prone && !p.crouching);
  assert.ok(!ev.some((v) => v.type === 'shot'), '趴下去的時候不能開槍');
  run(w, 60);
  assert.ok(p.eye < 0.45);
  const x = p.x;
  run(w, 60, () => ({ fwd: 1 }));
  assert.ok(p.x - x > 0.4 && p.x - x < 0.9, `${p.x - x}`);
  assert.ok(run(w, 5, () => ({ firePressed: true })).some((v) => v.type === 'shot'));
  run(w, 90, (i) => ({ prone: i === 0 }));
  assert.ok(!p.prone && p.eye > 1.5);
  run(w, 90, (i) => ({ crouch: i === 0 }));
  run(w, 90, (i) => ({ prone: i === 0 }));
  assert.ok(p.prone && !p.crouching, '蹲著直接趴下');
});

test('第一人稱：趴著，胸口高度的子彈飛過去；沙包後面完全看不到', () => {
  const { w, p, e } = arena(10);
  p.prone = true;
  const at = (z) => rayBody(p, { x: 140, y: 130.5, z }, { x: -1, y: 0, z: 0 }, 50);
  assert.equal(at(1), null);
  assert.equal(at(0.35).head, true);
  const top = rayBody(p, { x: 129.8, y: 130.5, z: 3 }, { x: 0, y: 0, z: -1 }, 5);
  assert.equal(top?.head, false, '身體在頭的後面');
  e.yaw = Math.PI;
  e.state = 'fight';
  assert.ok(seesPlayer(w, e) > 0);
  w.map.setBlock(132, 130, B.BARRIER);
  assert.equal(seesPlayer(w, e), 0);
});

test('第一人稱：趴著比較難被發現（還沒發現你的敵人）', () => {
  const { w, p, e } = arena(13);
  e.yaw = Math.PI;
  assert.ok(seesPlayer(w, e) > 0);
  p.prone = true;
  assert.equal(seesPlayer(w, e), 0);
  e.state = 'fight';
  assert.ok(seesPlayer(w, e) > 0, '已經在打的還是看得到');
});

test('第一人稱：Q／E 探頭，頭伸出去、身體留在牆後面，敵人只打得到頭', () => {
  const { w, p, e } = arena(10);
  // 玩家在牆角後面：正前方是牆，右手邊（南）是空的
  for (let y = 120; y <= 130; y++) w.map.setBlock(132, y, B.WALL);
  Object.assign(p, { x: 131.2, y: 130.85 });
  Object.assign(e, { x: 142.5, y: 131.1, yaw: Math.PI, state: 'fight' });
  assert.equal(seesPlayer(w, e), 0, '沒探頭看不到');
  e.state = 'idle';
  run(w, 30, () => ({ lean: 1, yaw: 0 }));
  assert.ok(p.leanOff > 0.35);
  assert.ok(Math.abs(p.y - 130.85) < 0.01, '人沒有走動');
  assert.ok(eyeOf(p).y > 131.2);
  Object.assign(e, { x: 142.5, y: 131.1, yaw: Math.PI, state: 'fight' });
  assert.equal(seesPlayer(w, e), 1, '只看得到頭');
  const h = headOf(p);
  assert.equal(rayBody(p, { x: 140, y: h.y, z: h.z }, { x: -1, y: 0, z: 0 }, 50).head, true);
  run(w, 30);
  assert.equal(p.leanOff, 0);
});

test('第一人稱：旁邊是牆，頭不會伸進牆裡；跑步不能探頭', () => {
  const { w, p } = arena(0);
  for (let x = 128; x < 134; x++) w.map.setBlock(x, 131, B.WALL);
  p.y = 130.6;
  run(w, 30, () => ({ lean: 1, yaw: 0 }));
  assert.ok(p.y + p.leanOff < 130.95, `${p.y + p.leanOff}`);
  run(w, 30, () => ({ lean: -1, yaw: 0 }));
  assert.ok(p.leanOff < -0.4);
  run(w, 30, () => ({ lean: -1, yaw: 0, fwd: 1, sprint: true }));
  assert.equal(p.leanOff, 0);
});

test('第一人稱：後座力照槍的種類不同；趴著比較小；會彈回來，但有一部分要自己拉', () => {
  const k = Object.fromEntries(['smg_worn', 'rifle_556', 'rifle_ar', 'pistol_service', 'sniper_bolt', 'shotgun_pump'].map((id) => [id, kickDeg(id)]));
  assert.ok(k.smg_worn < k.rifle_556 && k.rifle_556 < k.rifle_ar && k.rifle_ar < k.pistol_service && k.pistol_service < k.sniper_bolt && k.sniper_bolt < k.shotgun_pump, JSON.stringify(k));
  const peak = (slot, prone) => {
    const { w, p } = arena(0);
    Object.assign(p, { slot, prone, aim: 1 });
    let top = 0;
    let turn = 0;
    run(w, 120, (i) => {
      top = Math.max(top, p.kick);
      turn += p.turn[0];
      p.turn[0] = 0;
      return { aiming: true, firePressed: i === 1 };
    });
    return { top: (top * 180) / Math.PI, turn: (turn * 180) / Math.PI, end: p.kick };
  };
  const gun = peak(2, false);
  const want = k.shotgun_pump;
  assert.ok(gun.top > want * 0.7 * 0.7 && gun.top < want * 0.7 * 1.2, `${gun.top} / ${want}`);
  assert.ok(gun.turn > want * 0.3 * 0.8 && gun.turn < want * 0.3 * 1.2);
  assert.ok(Math.abs(gun.end) < 1e-3, '彈回來了');
  assert.ok(peak(2, true).top < gun.top * 0.7);
  for (const t of new Set(LOADOUT.map((id) => WEAPONS[id].type))) assert.ok(RECOIL[t], t);
});

test('第一人稱：換彈匣，打光了比較久；霰彈一發一發塞，塞到一半可以開槍', () => {
  const { w, p } = arena(0);
  const g = p.guns[1];
  const time = (mag) => {
    g.mag = mag;
    let n = 0;
    run(w, 1, () => ({ reload: true }));
    while (p.reloadT > 0 && n++ < 1000) run(w, 1);
    assert.equal(g.mag, WEAPONS.rifle_ar.mag);
    return n / 60;
  };
  const part = time(10);
  assert.ok(Math.abs(part - WEAPONS.rifle_ar.reload) < 0.05);
  assert.ok(time(0) > part * 1.2);

  run(w, 40, () => ({ slot: 2 }));
  const s = p.guns[2];
  s.mag = 0;
  const ev = run(w, 90, (i) => ({ reload: i === 0 }));
  assert.ok(s.mag >= 1 && s.mag < 5 && p.reloadT > 0, `${s.mag}`);
  assert.ok(ev.filter((v) => v.type === 'shell').length >= 2);
  const had = s.mag;
  assert.ok(run(w, 3, (i) => ({ firePressed: i === 0 })).some((v) => v.type === 'shot'));
  assert.equal(s.mag, had - 1);
  run(w, 60);
  const all = run(w, 300, (i) => ({ reload: i === 0 }));
  assert.equal(s.mag, 5);
  assert.ok(all.every((v) => v.type !== 'reload'));
});

test('第一人稱：怎麼倒下去看打到哪裡、從哪邊打、什麼槍', () => {
  const kind = (o) => {
    const { w, e } = arena(6);
    Object.assign(e, { hp: 1, yaw: o.back ? 0 : Math.PI, speed: o.speed ?? 0 });
    return deathOf(w, e, { d: EAST, gun: o.gun ?? 'rifle_ar', gone: 5 }, Boolean(o.head));
  };
  assert.ok(['crumple', 'sitback'].includes(kind({ head: true }).type));
  assert.equal(kind({ gun: 'shotgun_pump' }).type, 'thrown');
  assert.equal(kind({ back: true }).type, 'front');
  assert.equal(kind({ speed: 4 }).type, 'stumble');
  assert.ok(['back', 'spin', 'slow'].includes(kind({}).type));
  // 背後有牆：不會倒進牆裡
  const { w, e } = arena(6);
  for (let y = 128; y < 134; y++) w.map.setBlock(137, y, B.WALL);
  e.yaw = Math.PI;
  assert.equal(deathOf(w, e, { d: EAST, gun: 'shotgun_pump', gone: 5 }, false).type, 'crumple');
  for (let y = 128; y < 134; y++) w.map.setBlock(135, y, B.WALL);
  assert.equal(deathOf(w, e, { d: EAST, gun: 'shotgun_pump', gone: 5 }, false).type, 'slump');
});

test('第一人稱：每一種死法從站著開始、躺在地上（不會浮在空中，也不會埋進地裡）', () => {
  const { e } = arena(6);
  const guns = buildGuns(models());
  const hand = (trigger) => {
    const g = new Geo();
    fist(g, 0.02, trigger);
    return [g];
  };
  const made = { 'hand.trigger': hand(true), 'hand.grip': hand(false) };
  const geoOf = (name) => (made[name] ??= name.startsWith('gun.') ? guns[name.split('.')[1]][name.split('.')[2]].map((v) => v.geo) : [buildOutfit(Number(name.split('.')[1]))[name.split('.')[2]]]);
  // 只看身體，槍掉在旁邊不算
  const span = () => {
    const out = new Parts();
    drawScav(out, e, 1);
    let lo = 9;
    let hi = -9;
    for (const [name, M] of out.list) {
      assert.ok([...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite), name);
      for (const g of geoOf(name)) {
        assert.ok(g, name);
        if (!name.startsWith('man.')) continue;
        for (let i = 0; i < g.n; i += 3) {
          const y = M.o[1] + M.r[1] * g.f[i * 8] + M.u[1] * g.f[i * 8 + 1] + M.f[1] * g.f[i * 8 + 2];
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
      }
    }
    return [lo, hi];
  };
  const [lo, hi] = span();
  assert.ok(Math.abs(lo) < 0.02 && hi > 1.7 && hi < 1.85, `站著 ${lo}～${hi}`);
  e.dead = true;
  for (const type of Object.keys(DEATHS)) {
    e.death = { type, yaw: 0, from: 0, side: 1 };
    for (let t = 0; t <= DEATH_TIME(type) + 0.1; t += 0.05) {
      e.deadT = t;
      const [a, b] = span();
      assert.ok(a > -0.13, `${type} ${t.toFixed(2)} 秒埋進地裡 ${a}`);
      assert.ok(a < 0.12, `${type} ${t.toFixed(2)} 秒浮在空中 ${a}`);
      if (t === 0) assert.ok(b > 1.6);
    }
    e.deadT = 60;
    assert.ok(span()[1] < (type === 'slump' ? 1.1 : 0.62), `${type} 沒躺平 ${span()[1]}`);
  }
});

test('第一人稱：換彈的動作從扶槍開始、回到扶槍，中間彈匣會離開槍', () => {
  for (const id of LOADOUT) {
    const g = gunModel(id);
    for (const empty of [false, true]) {
      for (const u of [0, 1]) magPose(g, u, empty, false).hand.forEach((v, i) => assert.ok(Math.abs(v - g.fore[i]) < 1e-9, `${id} ${u}`));
      assert.ok(magPose(g, 1, empty, false).mag.every((v) => Math.abs(v) < 1e-9));
      assert.equal(magPose(g, 0.5 * (empty ? 0.72 : 1), empty, false).mag, null);
    }
  }
});

test('第一人稱：塞霰彈的動作從頭到尾沒有跳一下（開始、每一發之間、塞滿、塞到一半開槍）', () => {
  const def = WEAPONS.shotgun_pump;
  const g = gunModel('shotgun_pump');
  const lead = RELOAD.first / (def.reload / def.mag);
  const play = (fireAt) => {
    const { w, p } = arena(0);
    Object.assign(p, { slot: 2 });
    p.guns[2].mag = 1;
    let f = { k: 0, u: 0, first: false, on: false };
    let old = null;
    let seen = 0;
    let end = 0;
    for (let i = 0; i < 480; i++) {
      run(w, 1, () => ({ reload: i === 5, firePressed: i === fireAt }));
      const on = p.reloadT > 0;
      f = feedStep(f, on, 1 - p.reloadT / p.reloadDur, p.shellFirst, p.fireCd > 0, 1 / 60);
      const q = shellPose(g, f.u, f.k, f.first, lead);
      const now = [...(f.k > 0 ? q.hand : g.fore), q.tilt * 0.1, q.push * 0.022, q.reach * 0.016];
      const max = fireAt > 0 && i >= fireAt ? 0.08 : 0.045;
      if (old) now.forEach((v, j) => assert.ok(Math.abs(v - old[j]) < max, `第 ${i} 格 第 ${j} 個 ${old[j].toFixed(3)} → ${v.toFixed(3)}`));
      old = now;
      if (on && q.shell) seen++;
      if (on) end = i;
    }
    assert.equal(f.k, 0, '最後擺正');
    return { seen, end, mag: p.guns[2].mag };
  };
  const full = play(-1);
  assert.equal(full.mag, 5);
  assert.ok(full.seen > 60);
  assert.ok(Math.abs((full.end - 5) / 60 - (RELOAD.first + (def.reload / def.mag) * 4)) < 0.05, '時間和原本一樣');
  play(90);
});

test('第一人稱：塞霰彈的手每繞一圈接回原來的地方，中間不會停', () => {
  const g = gunModel('shotgun_pump');
  const at3 = (u) => shellPose(g, u, 1).hand;
  at3(0).forEach((v, i) => assert.ok(Math.abs(v - at3(1)[i]) < 1e-6));
  const v = (u) => Math.hypot(...at3(u + 0.005).map((x, i) => (x - at3(u - 0.005)[i]) / 0.01));
  for (const u of [0.01, 0.2, 0.55, 0.72, 0.99]) assert.ok(v(u) > 0.1, `${u} 停住了 ${v(u)}`);
});

test('第一人稱：每個程式檔都讀得懂（main.js 要瀏覽器才跑得起來，至少語法要對）', () => {
  const dir = new URL('../demo/fps/', import.meta.url);
  for (const f of fs.readdirSync(dir)) execFileSync(process.execPath, ['--check', fileURLToPath(new URL(f, dir))], { stdio: 'pipe' });
});

test('第一人稱：換彈匣、拉槍栓的動作每一格都接得起來，手中途不會停住', () => {
  const dt = 1 / 144;
  const speed = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])) / dt;
  for (const id of LOADOUT.filter((v) => !RELOAD.shell.includes(v))) {
    const def = WEAPONS[id];
    const g = gunModel(id);
    for (const empty of [false, true]) {
      const T = def.reload * (empty ? RELOAD.empty : 1);
      let old = null;
      let still = 0; // 停了幾秒（在最低點折返的那一瞬間不算）
      for (let t = 0; t <= T; t += dt) {
        const q = magPose(g, t / T, empty, def.type === 'pistol');
        const now = { 手: q.hand, 彈匣: q.mag, 槍機: [q.bolt], 翻: [q.tilt * 0.2], 轉: [q.turn * 0.2] };
        if (old) for (const k in now) if (now[k] && old[k]) assert.ok(speed(now[k], old[k]) < 2, `${id} ${k} 在 ${(t / T).toFixed(2)} 跳了一下`);
        still = old && t > 0.05 && T - t > 0.05 && speed(now.手, old.手) < 0.02 ? still + dt : 0;
        assert.ok(still < 0.03, `${id} 手在 ${(t / T).toFixed(2)} 停住`);
        old = now;
      }
    }
    if (def.auto || def.rpm >= 100) continue;
    const T = 60 / def.rpm;
    let old = null;
    for (let t = 0; t <= T; t += dt) {
      const q = cyclePose(def.type, t / T);
      const now = [q.grab * 0.12, q.lift * 0.03, q.bolt];
      if (old) assert.ok(speed(now, old) < 2, `${id} 拉槍栓在 ${(t / T).toFixed(2)} 跳了一下`);
      old = now;
    }
    assert.equal(cyclePose(def.type, 1).grab, 0);
  }
});

test('第一人稱：開槍的煙一發只有幾小團、很淡、馬上散掉，瞄準時更淡（不能擋住目標）', () => {
  for (const id of LOADOUT) {
    const { type, rpm } = WEAPONS[id];
    const hip = muzzleSmoke(type, 0, [0, 0, 0], [1, 0, 0], [0, 0, 1]);
    const ads = muzzleSmoke(type, 1, [0, 0, 0], [1, 0, 0], [0, 0, 1]);
    assert.equal(hip.length, SMOKE.puffs[type]);
    for (const q of hip) {
      assert.ok(q.s * (1 + q.grow) < 0.09, `${type} 最大 ${q.s * (1 + q.grow)} 公尺`);
      assert.ok(Math.abs(q.vx) > 0.9 && q.vz > 0.4, '往旁邊、往上散開');
    }
    assert.ok(ads[0].a < hip[0].a * 0.6);
    // 一直連發，同時疊在一起的煙加起來也很淡
    const stack = Math.max(1, (SMOKE.life * rpm) / 60) * hip.length;
    assert.ok(stack * SMOKE.a < 0.25, `${type} 疊起來 ${stack * SMOKE.a}`);
  }
});

test('第一人稱：狙擊槍的彈匣拔掉之後，槍身上沒有另一個彈匣', () => {
  const g = buildGuns(models()).sniper;
  const count = (list) => list.reduce((n, { tex, geo }) => {
    for (let i = 0; tex === 'guns' && i < geo.n; i += 3) {
      const c = [0, 1, 2].map((a) => (geo.f[i * 8 + a] + geo.f[(i + 1) * 8 + a] + geo.f[(i + 2) * 8 + a]) / 3);
      if (Math.abs(c[0]) < 0.0096 && c[1] < -0.045 && c[1] > -0.073 && c[2] > 0.08 && c[2] < 0.158) n++;
    }
    return n;
  }, 0);
  assert.ok(count(g.mag) > 200, '彈匣是切下來的那一塊');
  assert.equal(count(g.body), 0);
});

test('第一人稱：打到哪一節看高度和左右；斷肢看槍和距離', () => {
  const { w, e } = arena(6);
  e.yaw = Math.PI; // 面向玩家（往西看）：他的右手在北邊
  const hit = (dy, z) => partOf(e, { x: e.x - 0.2, y: e.y + dy, z });
  assert.equal(hit(0, 1.2), 'torso');
  assert.equal(hit(-0.22, 1.3), 'upperR');
  assert.equal(hit(0.22, 1.3), 'upperL');
  assert.equal(hit(0.22, 0.95), 'lowerL');
  assert.equal(hit(0.1, 0.7), 'thighL');
  assert.equal(hit(-0.1, 0.2), 'shinR');
  const rate = (gun, part, gone = 5) => {
    let n = 0;
    for (let i = 0; i < 400; i++) if (goneOf(w, { gun, gone }, part).length) n++;
    return n / 400;
  };
  assert.ok(rate('shotgun_pump', 'shinL') > 0.85);
  assert.equal(rate('shotgun_pump', 'shinL', GORE.near + 1), 0, '太遠打不斷');
  assert.ok(rate('sniper_bolt', 'head') > 0.8);
  assert.equal(rate('sniper_bolt', 'torso'), 0);
  assert.ok(rate('rifle_ar', 'lowerR') > 0.2 && rate('rifle_ar', 'lowerR') < 0.5);
  assert.equal(rate('pistol_service', 'head'), 0);
  for (const id of LOADOUT) assert.ok(GORE.cut[WEAPONS[id].type], id);
});

test('第一人稱：斷掉的那一節不畫、畫斷口，飛出去的肢體落地躺平、不會穿牆', () => {
  const gore = buildGore();
  for (const [k, g] of Object.entries(gore)) checkGeo(g, `gore.${k}`, MATS.length);
  for (const gone of ['head', 'upperL', 'upperR', 'lowerL', 'lowerR', 'thighL', 'thighR', 'shinL', 'shinR']) {
    const { w, e } = arena(6);
    const A = newAnim(e);
    drawScav(new Parts(), e, 1, A);
    Object.assign(e, { dead: true, deadT: 0, death: { type: 'crumple', yaw: 0, from: 0, side: 1, gone: [] } });
    const all = new Parts();
    const bones = drawScav(all, e, 1, A);
    e.death.gone = [gone];
    const cut = new Parts();
    drawScav(cut, e, 1, A);
    const tags = cut.list.map((v) => v[3]);
    assert.ok(!tags.includes(gone), `${gone} 還在`);
    assert.ok(tags.includes(`cut.${gone}`), `${gone} 沒有斷口`);
    for (let y = 126; y < 136; y++) w.map.setBlock(138, y, B.WALL);
    let s = 1;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const list = severed(bones, { gone: [gone], dir: EAST }, 'man.0', gone === 'head', rnd);
    assert.ok(list.length >= 1);
    for (const g of list) {
      let old = g.M.o;
      for (let i = 0; i < 144 * 5; i++) {
        stepGib(w, g, 1 / 144);
        assert.ok(Math.hypot(...g.M.o.map((v, k) => v - old[k])) < 0.12, `${gone} 跳了一下`);
        old = g.M.o;
      }
      assert.ok(g.M.o[0] < 138, `${gone} 穿過牆`);
      assert.ok(g.M.o[1] > 0 && g.M.o[1] < 0.12, `${gone} 停在 ${g.M.o[1]}`);
      if (g.long) assert.ok(Math.abs(g.M[g.long][1]) < 0.05, `${gone} 沒有躺平`);
      assert.ok(g.rest, `${gone} 五秒了還在動`);
    }
  }
});

test('第一人稱：血濺在牆上、地上，不會浮在半空', () => {
  const { w } = arena(0);
  w.map.setBlock(133, 130, B.WALL);
  const o = { x: 131.5, y: 130.5, z: 1.2 };
  const a = splash(w, o, EAST, 3, 0.1);
  assert.ok(a.c[0] < 133 && a.c[0] > 132.95 && a.a[2] === 0.1 && a.b[1] === 0.1);
  assert.equal(splash(w, o, EAST, 1, 0.1), null, '太遠濺不到');
  w.map.setBlock(133, 130, B.WRECK);
  assert.equal(splash(w, o, EAST, 3, 0.1), null);
  const g = splash(w, o, { x: 0.6, y: 0, z: -0.8 }, 3, 0.1);
  assert.ok(g.c[1] < 0.05 && g.b[1] === 0);
});

test('第一人稱：敵人起步、停下、舉槍、中彈，動作都是慢慢變的', () => {
  const { w, e } = arena(10);
  const A = newAnim(e);
  const dt = 1 / 144;
  let acc = 0;
  let old = null;
  let v = null;
  let top = 0;
  for (let i = 0; i < 144 * 5; i++) {
    const t = i * dt;
    acc += dt;
    while (acc >= DT) {
      acc -= DT;
      e.px = e.x;
      e.py = e.y;
      e.pwalk = e.walk;
      if (t > 0.5 && t < 2) e.y += 3 * DT;
      if (t > 2.5 && t < 3.5) e.x += 4 * DT;
      e.walk += Math.hypot(e.x - e.px, e.y - e.py);
      e.state = t > 1 ? 'fight' : 'idle';
      if (e.hitN === 0 && t > 4) Object.assign(e, { hitN: 1, hitDir: 0, hitPow: 1 });
    }
    animate(A, e, dt);
    const q = livePose(e, A, acc / DT);
    if (old) {
      const now = q.map((n, j) => (n - old[j]) / dt);
      q.forEach((n, j) => assert.ok(Math.abs(n - old[j]) < 8, `第 ${j} 個 ${t.toFixed(2)} 秒 ${old[j].toFixed(1)} → ${n.toFixed(1)}`));
      if (v && t > 4) top = Math.max(top, Math.abs(q[2]));
      v = now;
    }
    old = q;
  }
  assert.ok(top > 3 && top < 25, `中彈晃 ${top} 度`);
  assert.ok(Math.abs(A.pit) < 1, '站穩了');
  assert.ok(w);
});

test('第一人稱：倒下去從當時的姿勢接過去，速度連續，也不會衝過頭', () => {
  for (const [type, k] of Object.entries(DEATHS)) {
    const h = 1e-4;
    for (const [t] of k.slice(1, -1)) {
      const [a, b, c] = [glide(k, t - h), glide(k, t), glide(k, t + h)];
      b.forEach((n, j) => assert.ok(Math.abs((c[j] - n) / h - (n - a[j]) / h) < 5, `${type} ${t} 第 ${j} 個頓了一下`));
    }
    for (let t = 0; t < k.at(-1)[0]; t += 0.02) {
      const i = k.findIndex((q) => q[0] > t);
      glide(k, t).forEach((n, j) => {
        const [lo, hi] = [k[i - 1][1][j], k[i][1][j]].sort((p, q) => p - q);
        assert.ok(n >= lo - 1e-6 && n <= hi + 1e-6, `${type} ${t}`);
      });
    }
    // 活著的最後一格和死掉的第一格：每一節的位置接得起來
    for (const side of [1, -1]) {
      const { e } = arena(8);
      e.state = 'fight';
      const A = newAnim(e);
      A.fwd = 2;
      A.lat = side;
      e.walk = e.pwalk = 0.4;
      const live = drawScav(new Parts(), e, 1, A);
      Object.assign(e, { dead: true, deadT: 0, death: { type, yaw: e.yaw, from: e.yaw, side, gone: [] } });
      const dead = drawScav(new Parts(), e, 1, A);
      for (const n of ['torso', 'head', 'thighL', 'thighR', 'shinL', 'shinR', 'upperL', 'upperR', 'lowerL', 'lowerR']) {
        const d = Math.hypot(...live[n].o.map((q, i) => q - dead[n].o[i]));
        assert.ok(d < 0.06, `${type} ${n} 跳了 ${d.toFixed(3)} 公尺`);
      }
    }
  }
});

test('第一人稱：蹲下、站起來、探頭、換槍都是慢慢加速、慢慢停', () => {
  const { w, p } = arena(0);
  let old = p.eye;
  let v = 0;
  let off = 0;
  for (let i = 0; i < 240; i++) {
    run(w, 1, () => ({ crouch: i === 10 || i === 90, prone: i === 150, lean: i > 60 && i < 90 ? 1 : 0 }));
    const n = (p.eye - old) / DT;
    assert.ok(Math.abs(n - v) < 2.2, `第 ${i} 步 眼睛的速度 ${v.toFixed(2)} → ${n.toFixed(2)}`);
    assert.ok(Math.abs(p.leanOff - off) < 0.075);
    [old, v, off] = [p.eye, n, p.leanOff];
  }
  assert.ok(p.eye < 0.4);
  assert.ok(p.was && 'aim' in p.was && 'kick' in p.was);
  assert.ok(GUNPLAY.switchTime > 0.3 && GUNPLAY.switchTime < 0.6);
});

test('第一人稱：瀏覽器送來的假移動量不會讓視角亂跳，真的甩很快還是轉得動', () => {
  const W = 1920;
  const H = 1080;
  // 往右甩，中間插一筆假的
  const play = (list) => {
    const m = new MouseFilter();
    return list.map(([dx, dy, t]) => m.take(dx, dy, t, W, H));
  };
  const sweep = (bad) => Array.from({ length: 40 }, (_, i) => (i === 20 ? [...bad, i * 8] : [30 + (i % 3), 2, i * 8]));
  for (const bad of [[-900, 0], [1100, 3], [-300, 40], [12, -700], [-120, 0]]) {
    const out = play(sweep(bad));
    assert.deepEqual(out[20], [0, 0], `${bad}`);
    out.forEach(([x], i) => i === 20 || assert.ok(x >= 30, `${bad} 之後第 ${i} 筆還是要轉`));
  }
  // 真的甩：從停住開始越來越快、再慢下來，然後往回甩，一點都不能少
  const real = [];
  for (let i = 0; i < 24; i++) real.push([Math.round(260 * Math.sin((i / 24) * Math.PI)), 5, i * 16]);
  for (let i = 0; i < 24; i++) real.push([-Math.round(260 * Math.sin((i / 24) * Math.PI)), -5, (24 + i) * 16]);
  assert.deepEqual(play(real), real.map(([x, y]) => [x, y]));
  // 畫面很慢（一秒 10 格，一筆就很大）：最多少一筆，不會卡住
  const slow = play(Array.from({ length: 10 }, (_, i) => [1000, 0, i * 100]));
  assert.ok(slow.filter(([x]) => x === 0).length <= 1, JSON.stringify(slow));
  // 剛鎖住滑鼠的第一筆不算
  const m = new MouseFilter();
  m.reset(1);
  assert.deepEqual(m.take(500, 300, 0, W, H), [0, 0]);
  assert.deepEqual(m.take(5, 3, 8, W, H), [5, 3]);
});

test('第一人稱：自己的兩隻手臂各從自己那一邊伸過來，手肘在畫面外，手指真的握著東西', () => {
  const base = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, slide: 0, reload: null, feed: null, cycle: null };
  const shots = [['', {}], ['瞄準', { aim: 1 }]];
  for (let u = 0; u <= 1; u += 0.1) shots.push([`換彈 ${u.toFixed(1)}`, { reload: { u, empty: true } }], [`塞 ${u.toFixed(1)}`, { feed: { k: 1, u, first: false, lead: 0.3, on: true } }], [`拉 ${u.toFixed(1)}`, { cycle: u }]);
  for (const id of LOADOUT) {
    for (const [name, v] of shots) {
      const out = new Parts();
      drawViewGun(out, id, { ...base, ...v });
      const arms = out.list.filter((q) => q[0] === 'sleeve').map((q) => q[1]);
      const palms = out.list.filter((q) => q[0] === 'hand.palm').map((q) => q[1]);
      assert.equal(arms.length, 2, id);
      const elbow = arms.map((M) => M.o.map((q, i) => q - M.f[i] * 0.47));
      assert.ok(elbow[0][0] > 0.15 && elbow[1][0] < -0.12, `${id} ${name} 右手肘 ${elbow[0]} 左手肘 ${elbow[1]}`);
      for (const e of elbow) assert.ok(e[2] > -0.02 || e[1] < e[2] * 0.6, `${id} ${name} 手肘跑進畫面 ${e}`);
      arms.forEach((M, i) => assert.ok(Math.hypot(...M.o.map((q, k) => q - palms[i].o[k])) < 0.01, `${id} ${name} 手和手臂要接著`));
      // 手和手臂的角度：手腕彎不到 90 度
      arms.forEach((M, i) => {
        const l = Math.hypot(...M.f);
        const c = M.f.reduce((t, q, k) => t + (q / l) * palms[i].f[k], 0);
        assert.ok(c > 0.1, `${id} ${name} 第 ${i} 隻手腕折到 ${((Math.acos(c) * 180) / Math.PI).toFixed(0)} 度`);
      });
    }
  }
  // 每個手勢：最後握起來的手指都貼著東西，不會穿進去也不會懸空
  for (const [k, h] of Object.entries(HOLDS)) {
    if (k === 'open') continue;
    assert.equal(h.v.length, 18);
    const out = new Parts();
    const H = { o: [0, 0, 0], r: h.r, u: h.u, f: h.f };
    drawHand(out, H, h);
    const R = { grip: 0.0175, wrist: 0.02, bolt: 0.009, fore: 0.026, cup: 0.034, mag: 0.021, hook: 0.01, slide: 0.015, shell: 0.0105 }[k];
    const tips = out.list.filter((q) => q[0] === 'hand.f2').slice(1); // 食指不一定（扳機）
    for (const [, M] of tips) {
      const to = (a) => M.o.reduce((t, q, i) => t + q * a[i], 0);
      const d = Math.hypot(to(h.r) - h.at[0], to(h.f) - h.at[1]) - R;
      assert.ok(d > 0 && d < 0.034, `${k} 手指離東西 ${d.toFixed(3)}`);
    }
    for (const g of [h.r, h.u, h.f]) assert.ok(Math.abs(Math.hypot(...g) - 1) < 1e-6);
  }
  for (const g of Object.values(buildHand())) assert.ok(g.n > 100 && [...g.f.subarray(0, g.n * 8)].every(Number.isFinite));
});

test('第一人稱：晚上的燈照原版的視野規則；敵人看得到你的距離和原版一樣', () => {
  assert.equal(NIGHT.range, VISION.range);
  assert.equal(NIGHT.aimRange, VISION.aimRange);
  assert.equal(NIGHT.cone, VISION.coneDeg);
  assert.equal(SCAV.sight, NPC.visionRange);
  assert.ok(SCAV.sight <= NIGHT.range, '敵人不能從你看不到的黑暗裡先看到你');
  const lum = (v) => v[0] * 0.21 + v[1] * 0.72 + v[2] * 0.07;
  // 原版視野外蓋 74% 的黑（螢幕上剩 26%，換成亮度大約 5%）：月光不能比燈亮太多
  const moon = lum(LOOK.sunCol) * 0.32 + lum(LOOK.skyUp);
  assert.ok(moon / lum(LOOK.lamp) < 0.1, `${moon / lum(LOOK.lamp)}`);
  const { w, e } = arena(16);
  e.yaw = Math.PI;
  assert.ok(seesPlayer(w, e) > 0);
  const far = arena(19);
  far.e.yaw = Math.PI;
  assert.equal(seesPlayer(far.w, far.e), 0);
});

// 一個空曠的地方，前面 d 公尺站一個面對你的拾荒者（AI 會動，但不會走開）
function watched(d, set = {}) {
  const { w, e } = arena(d);
  Object.assign(e, { state: 'idle', guard: true, yaw: Math.PI, look: Math.PI, home: { x: e.x, y: e.y }, reactT: 0 });
  Object.assign(w.player, set);
  return { w, e };
}
const spotTime = (d, set, cmd = {}) => {
  const { w, e } = watched(d, set);
  let t = 0;
  while (e.state !== 'fight' && t < 20) {
    step(w, { ...emptyCmd(), yaw: 0, pitch: 0, ...cmd });
    e.yaw = Math.PI; // 一直看著你
    e.x = e.home.x;
    e.y = e.home.y;
    t += 1 / 60;
  }
  return t;
};

test('第一人稱：慢慢被發現，越遠、越低、不動越慢；貼著他馬上被發現', () => {
  const near = spotTime(6);
  const far = spotTime(14);
  assert.ok(near > 0.3 && near < 1.5, `6 公尺 ${near.toFixed(2)} 秒`);
  assert.ok(far > near * 1.3, `14 公尺 ${far.toFixed(2)} 秒`);
  assert.ok(spotTime(6, { crouching: true }) > near * 1.4, '蹲著比較慢');
  assert.ok(spotTime(6, { prone: true }) > spotTime(6, { crouching: true }), '趴著更慢');
  assert.ok(spotTime(1.4) < 0.4, '貼著他');
});

test('第一人稱：起疑會走過來看，看不到就慢慢忘記；被打到馬上知道', () => {
  const { w, e } = watched(12, { crouching: true });
  for (let i = 0; i < 600 && e.state === 'idle'; i++) step(w, { ...emptyCmd(), yaw: 0, pitch: 0 });
  assert.equal(e.state, 'search');
  assert.ok(e.aware >= AWARE.look && e.aware < 1, `${e.aware}`);
  w.player.x += 60; // 躲到看不到的地方
  const was = e.aware;
  for (let i = 0; i < 60; i++) step(w, { ...emptyCmd(), yaw: 0, pitch: 0 });
  assert.ok(e.aware < was, '看不到就退回去');
  const b = watched(12);
  hitBody(b.w, { by: 0, gun: 'pistol_service', d: EAST, gone: 5, x: b.e.x, y: b.e.y, z: 1 }, b.e, false);
  assert.equal(b.e.state, 'fight');
  assert.equal(b.e.aware, 1);
  assert.ok(b.w.events.some((v) => v.type === 'spot' && v.hit));
});

test('第一人稱：被發現的提示指對方向，白、黃、紅；發現之後一下子就收掉', () => {
  const foe = (id, a, aware, state = 'idle') => ({ id, x: Math.cos(a) * 9, y: Math.sin(a) * 9, aware, state });
  const w = { player: { x: 0, y: 0 }, enemies: [foe(1, 0, 0.2), foe(2, Math.PI / 2, 0.6, 'search'), foe(3, Math.PI, 1, 'fight'), foe(4, 1, 0), { ...foe(5, 1, 0.9), dead: true }] };
  const list = marks(w, 0);
  assert.deepEqual(list.map((m) => [m.id, m.level]), [[2, 1], [1, 0]], '最快發現你的排前面，沒事的、死掉的、已經在打的不畫');
  assert.ok(Math.abs(list[0].a - Math.PI / 2) < 1e-9, '在右邊');
  assert.deepEqual([0, 1, 2, 3, -1].map((q) => bearing((q * Math.PI) / 2)), ['前面', '右邊', '後面', '左邊', '左邊']);
  assert.ok(Math.abs(marks(w, Math.PI / 2)[0].a) < 1e-9, '轉過去就在正前方');
  const h = new Watch(null);
  h.spotted(3);
  h.update(w, 0, 0.1);
  assert.equal(marks(w, 0, h.red)[0].level, 2);
  assert.ok(Math.abs(h.top - 0.6) < 1e-9, '聲音看最快發現你的人');
  for (let i = 0; i < 20; i++) h.update(w, 0, 0.1);
  assert.equal(marks(w, 0, h.red).length, 2);
});

test('第一人稱：敵人說的話和原版一樣，不會一直講、不會搶話；打中頭來不及叫', () => {
  for (const [k, list] of Object.entries(LINES)) assert.deepEqual(list, linesOf('scav', k, false), `${k} 和原版不一樣：改了要重錄`);
  const { w, e } = watched(8);
  assert.ok(say(w, e, 'hear'));
  assert.equal(say(w, e, 'search'), false, '剛講過');
  assert.ok(say(w, e, 'spot'), '發現你一定會喊');
  const s = w.events.filter((v) => v.type === 'say').at(-1);
  assert.ok(LINES[s.line][s.v]);
  const die = (head) => {
    const a = watched(8);
    a.e.hp = 1;
    hitBody(a.w, { by: 0, gun: 'pistol_service', d: EAST, gone: 5, x: a.e.x, y: a.e.y, z: 1 }, a.e, head);
    return a.w.events.some((v) => v.type === 'say' && v.line === 'die');
  };
  assert.equal(die(false), true);
  assert.equal(die(true), false);
  // 打一場：會喊「發現了」，同一個人叫痛隔兩秒以上
  const f = watched(8);
  f.e.hp = 1e9;
  let last = -9;
  const said = new Set();
  for (let i = 0; i < 900; i++) {
    f.w.player.hp = 100;
    step(f.w, { ...emptyCmd(), yaw: 0, pitch: 0 });
    if (i % 20 === 0) hitBody(f.w, { by: 0, gun: 'pistol_service', d: EAST, gone: 5, x: f.e.x, y: f.e.y, z: 1 }, f.e, false);
    for (const v of f.w.events.splice(0)) if (v.type === 'say') {
      said.add(v.line);
      if (v.line === 'hurt') {
        assert.ok(f.w.time - last > SAY.hurtCd - 0.02);
        last = f.w.time;
      }
    }
  }
  assert.ok(said.has('hurt'));
});

test('第一人稱：子彈從耳朵旁邊飛過去聽得到，離很遠的、你自己開的不算', () => {
  const pass = (off, by) => {
    const { w, e } = arena(20);
    e.x += 40;
    const p = w.player;
    w.bullets.push({ x: p.x + 10, y: p.y + off, z: 1.6, px: 0, py: 0, pz: 0, d: { x: -1, y: 0, z: 0 }, speed: 300, left: 60, gone: 0, by, gun: 'rifle_carbine', shot: 1 });
    const out = [];
    for (let i = 0; i < 12; i++) {
      step(w, { ...emptyCmd(), yaw: 0, pitch: 0 });
      out.push(...w.events.splice(0).filter((v) => v.type === 'whiz'));
    }
    return out;
  };
  const near = pass(1, 9);
  assert.equal(near.length, 1);
  assert.ok(Math.abs(near[0].y - 1) > 0 && near[0].gun === 'rifle_carbine');
  assert.equal(pass(5, 9).length, 0);
  assert.equal(pass(1, 0).length, 0);
});

test('第一人稱：聲音檔都在、沒有多的、出處有寫；越遠越小聲、越悶、越晚聽到，隔牆更悶', () => {
  const dir = new URL('../assets/fps-audio/', import.meta.url);
  const list = soundFiles().map((f) => `${f}.mp3`);
  assert.equal(new Set(list).size, list.length);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...list].sort());
  for (const f of list) assert.ok(fs.statSync(new URL(f, dir)).size > 400, f);
  assert.match(fs.readFileSync(new URL('../assets/CREDITS.md', import.meta.url), 'utf8'), /assets\/fps-audio\//);
  for (const g of [...LOADOUT, ...SCAV.guns.map((v) => v[0])]) assert.ok(REC[g], g);
  const [a, b, wall] = [hearing(5, 190, false), hearing(80, 190, false), hearing(5, 190, true)];
  assert.ok(a.vol > b.vol * 2 && a.lp > b.lp * 2 && b.wet > a.wet);
  assert.ok(Math.abs(b.delay - 80 / 343) < 1e-9);
  assert.ok(wall.vol < a.vol && wall.lp < a.lp / 5);
  assert.equal(hearing(200, 190, false).vol, 0);
});

test('第一人稱：鎖滑鼠被拒絕會自己再試；真的不給鎖就講原因；滑出畫面往那一邊繼續轉', async () => {
  const wait = () => Promise.resolve();
  const make = (fails, msg) => {
    const doc = { pointerLockElement: null, addEventListener() {}, removeEventListener() {} };
    const el = { n: 0, async requestPointerLock() {
      if (this.n++ < fails) throw new Error(msg);
      doc.pointerLockElement = el;
    } };
    return [el, doc];
  };
  let [el, doc] = make(0);
  assert.equal(await lockMouse(el, doc, wait), '');
  [el, doc] = make(2, 'The user has exited the lock before this request was completed.');
  assert.equal(await lockMouse(el, doc, wait), '');
  assert.equal(el.n, 3);
  [el, doc] = make(99, "frame is sandboxed and the 'allow-pointer-lock' permission is not set");
  assert.match(await lockMouse(el, doc, wait), /sandbox/);
  assert.equal(el.n, 1, '框不給鎖就不用一直試');
  assert.equal(await lockMouse({}, doc, wait), '瀏覽器不支援');
  assert.deepEqual(edgeOf(500, 300, 1000, 600), [0, 0]);
  assert.deepEqual(edgeOf(995, 300, 1000, 600), [1, 0]);
  assert.deepEqual(edgeOf(3, 598, 1000, 600), [-1, 1]);
  assert.deepEqual(edgeOf(1003, 300, 1000, 600, true), [1, 0]);
  assert.deepEqual(edgeOf(-2, 10, 1000, 600, true), [-1, 0]);
  assert.deepEqual(edgeOf(500, -1, 1000, 600, true), [0, -1]);
});

test('第一人稱：戶外的回音是一條慢慢散掉的尾巴，沒有第二聲；同一句話不會前後腳放兩次', () => {
  const sr = 12000;
  let s = 7;
  const d = tail(sr, 2.4, false, () => (s = (s * 16807) % 2147483647) / 2147483647);
  const n = sr / 25; // 40 毫秒一段
  const e = Array.from({ length: 40 }, (_, k) => 10 * Math.log10(d.subarray(k * n, (k + 1) * n).reduce((a, v) => a + v * v, 0)));
  let low = e[1];
  for (let k = 2; k < 25; k++) {
    assert.ok(e[k] - low < 4, `${k * 40} 毫秒又大聲起來 ${(e[k] - low).toFixed(1)} dB`);
    low = Math.min(low, e[k]);
  }
  const x = new Sfx();
  const played = [];
  Object.assign(x, { ctx: { currentTime: 1 }, w: { enemies: [] }, file: (f) => void played.push(f) });
  x.say({ id: 1, line: 'spot', v: 0, x: 0, y: 0 });
  x.ctx.currentTime = 1.2;
  x.say({ id: 5, line: 'spot', v: 0, x: 0, y: 0 }); // 5 號和 1 號是同一種人聲
  x.say({ id: 2, line: 'spot', v: 0, x: 0, y: 0 });
  assert.deepEqual(played, ['v2_spot_0', 'v3_spot_0']);
  x.ctx.currentTime = 4;
  x.say({ id: 5, line: 'spot', v: 0, x: 0, y: 0 });
  assert.equal(played.length, 3);
});
