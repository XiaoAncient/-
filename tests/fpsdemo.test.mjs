import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, STUBS } from '../tools/webdemo.mjs';
import { createWorld, step, emptyCmd, makeScav, setDoor, seesPlayer, hitBody, shoot, eyeOf } from '../demo/fps/fsim.js';
import { rayWorld, rayBody, canSee } from '../demo/fps/fray.js';
import { SOLIDS, BODY, WALL_H, TUNE, SCAV } from '../demo/fps/fdata.js';
import { buildChunk, STRIDE, TEX, TEX_COUNT, CHUNK } from '../demo/fps/fgeo.js';
import { paintAll, TEX_SIZE } from '../demo/fps/ftex.js';
import { viewProj } from '../demo/fps/fdraw.js';
import { B, F, SOLID } from '../src/sim/tiles.js';
import { WEAPONS } from '../src/data/items.js';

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

test('第一人稱：E 開門、關門；有人站在門口關不起來；門板改了畫面要重畫', () => {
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

test('第一人稱：模型的頂點都是正常的數字、貼圖編號對得到、不會跑出那一塊太遠', () => {
  const w = createWorld(7331);
  for (let cy = 0; cy < 16; cy += 3) {
    for (let cx = 0; cx < 16; cx += 3) {
      const v = buildChunk(w, cx, cy);
      assert.equal(v.length % (STRIDE * 3), 0);
      for (let i = 0; i < v.length; i += STRIDE) {
        for (let k = 0; k < STRIDE; k++) if (!Number.isFinite(v[i + k])) assert.fail(`(${cx},${cy}) 第 ${i / STRIDE} 個頂點`);
        if (v[i] < cx * CHUNK - 3 || v[i] > (cx + 1) * CHUNK + 3 || v[i + 1] < 0 || v[i + 1] > 14 || v[i + 5] >= TEX_COUNT) assert.fail(`(${cx},${cy}) 頂點不對`);
      }
    }
  }
  assert.equal(Object.keys(TEX).length, TEX_COUNT);
  assert.equal(paintAll().length, TEX_SIZE * TEX_SIZE * 4 * TEX_COUNT);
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
    for (const m of fs.readFileSync(path.join(out, 'index.html'), 'utf8').matchAll(/(?:src|href)="(?!data:)([^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, m[1])), m[1]);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
