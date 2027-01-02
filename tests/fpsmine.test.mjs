import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld, step, emptyCmd, eyeOf, placeName } from '../demo/fps/fsim.js';
import { DT, FREE_KIT, PLACES } from '../demo/fps/fdata.js';
import { insideSolid, wreckAt } from '../demo/fps/fsolid.js';
import { inCave, machine } from '../demo/fps/fmine.js';
import { Geo } from '../demo/fps/fshape.js';
import { headOf, rayBody } from '../demo/fps/fray.js';
import { sceneOf } from '../demo/fps/fambience.js';
import { Sfx, soundFiles, voiceFile } from '../demo/fps/faudio.js';
import { intelText, load } from '../demo/fps/fcamp.js';
import { notesOf } from '../demo/fps/fshop.js';
import { FpsHost } from '../demo/fps/fhost.js';
import { MAPS } from '../src/data/maps.js';
import { createWorld as createRaid } from '../src/sim/world.js';
import { B } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';

// 第一人稱的黑石礦場（demo/fps/fmine.js）：地圖、敵人和原版一樣；坑道、選礦廠有屋頂；巨熊、工頭；選地圖

const mine = (seed = 7331, o = {}) => createWorld(seed, { map: 'mine', ...o });
const run = (w, sec, cmd = {}) => {
  const got = [];
  for (let i = 0; i < sec / DT; i++) {
    step(w, { ...emptyCmd(), ...cmd });
    got.push(...w.out.splice(0));
  }
  return got;
};
const alone = (w, keep = () => false) => {
  w.entities = w.entities.filter((e) => e.kind !== 'npc' || keep(e));
  return w.entities.find((e) => e.kind === 'npc');
};

test('第一人稱礦場：地圖、箱子、敵人和原版同一局一模一樣，出生點和撤離點也是', () => {
  assert.deepEqual(PLACES, ['forest', 'mine', 'city']);
  const [a, b] = [mine(), createRaid(7331, null, { map: 'mine', loadout: FREE_KIT })];
  assert.deepEqual(a.map.block, b.map.block);
  assert.deepEqual(a.containers.map((c) => c.items.filter((i) => i.id !== 'loot_gabenbox')), b.containers.map((c) => c.items));
  const foes = (w) => w.entities.filter((e) => e.kind === 'npc').map((e) => [e.type, e.x, e.y, e.hp]);
  assert.deepEqual(foes(a), foes(b));
  for (const t of ['foreman', 'bear', 'zombie', 'merc', 'sniper']) assert.ok(a.enemies.some((e) => e.type === t), t);
  assert.deepEqual(a.raid.extracts.map((x) => x.id), MAPS.mine.extracts.map((x) => x.id));
});

test('第一人稱礦場：坑道、熊窟、選礦廠、裝卸塔都有屋頂；採石坑沒有', () => {
  const w = mine();
  const roofed = (x, y) => Boolean(w.roof[Math.floor(y) * w.map.w + Math.floor(x)]);
  for (const name of ['tunnels', 'bearden', 'plant']) {
    const b = w.buildings.find((q) => q.name === name);
    let [n, up] = [0, 0];
    for (let y = b.y + 1; y < b.y + b.h - 1; y++) for (let x = b.x + 1; x < b.x + b.w - 1; x++) {
      if (w.map.isSolid(x, y)) continue;
      n++;
      if (roofed(x, y)) up++;
    }
    assert.ok(up / n > 0.95, `${name} ${up}/${n}`);
  }
  assert.ok(!roofed(48, 152), '採石坑');
  assert.ok(!roofed(100, 188), '大門');
});

test('第一人稱礦場：卡車、碎石機、漏斗畫出來的都在碰撞範圍裡，碰撞範圍也不會比畫的大', () => {
  const w = mine();
  const seen = new Map();
  for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) {
    if (w.map.getBlock(x, y) !== B.WRECK) continue;
    const c = wreckAt(w.map, x, y);
    if (c.kind !== 'van' && !seen.has(c.kind)) seen.set(c.kind, c);
  }
  assert.deepEqual([...seen.keys()].sort(), ['crusher', 'hopper', 'truck']);
  for (const [kind, c] of seen) {
    const g = new Geo();
    machine(g, c, 1);
    const pts = Array.from({ length: g.n }, (_, i) => g.f.subarray(i * 8, i * 8 + 3));
    assert.ok(pts.length > 100, kind);
    let out = 0;
    for (const [px, py, pz] of pts) {
      let ok = false;
      for (const [dx, dz] of [[0, 0], [0.14, 0], [-0.14, 0], [0, 0.14], [0, -0.14]]) for (const dy of [0, 0.12, -0.12]) ok ||= insideSolid(w, px + dx, pz + dz, py + dy);
      if (!ok) out++;
    }
    assert.ok(out / pts.length < 0.1, `${kind} 有 ${out}/${pts.length} 個點在碰撞範圍外面`);
    // 反過來：擋子彈的那幾塊，旁邊都有畫出來的東西
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[2]);
    assert.ok(Math.min(...xs) < c.x + 0.2 && Math.max(...xs) > c.x + c.W - 0.2, `${kind} 左右`);
    assert.ok(Math.min(...zs) < c.y + 0.2 && Math.max(...zs) > c.y + c.H - 0.2, `${kind} 前後`);
  }
});

test('第一人稱礦場：巨熊會吼、衝過來；撞到人畫面慢慢滑過去，撞到牆會暈', () => {
  const w = mine();
  const bear = alone(w, (e) => e.type === 'bear');
  const p = w.player;
  p.hp = p.maxHp = 1e5;
  // 找一塊空地，熊和人之間沒有東西
  const free = (x, y) => [-1, 0, 1].every((j) => Array.from({ length: 14 }, (_, i) => i - 1).every((i) => !w.map.isSolid(Math.floor(x + i), Math.floor(y + j))));
  let at = null;
  for (let y = 5; y < w.map.h - 5 && !at; y++) for (let x = 5; x < w.map.w - 20; x++) if (free(x, y)) { at = [x + 0.5, y + 0.5]; break; }
  assert.ok(at, '找得到空地');
  Object.assign(bear, { x: at[0], y: at[1], angle: 0, home: { x: at[0], y: at[1] }, path: null });
  Object.assign(p, { x: at[0] + 8, y: at[1], px: at[0] + 8, py: at[1] });
  bear.targetId = p.id;
  const got = [];
  const phases = new Set();
  let slid = 0;
  let jump = 0;
  let cam = null;
  for (let i = 0; i < 20 / DT; i++) {
    const old = cam;
    step(w, emptyCmd());
    got.push(...w.out.splice(0));
    if (bear.charge) phases.add(bear.charge.phase);
    if (w.slip) slid = Math.max(slid, Math.hypot(w.slip.x, w.slip.y));
    cam = [p.x + (w.slip?.x ?? 0), p.y + (w.slip?.y ?? 0)];
    if (old) jump = Math.max(jump, Math.hypot(cam[0] - old[0], cam[1] - old[1]));
  }
  assert.ok(phases.has('windup') && phases.has('run'), [...phases].join());
  assert.ok(got.some((e) => e.type === 'noise' && e.kind === 'roar'), '衝之前會吼');
  assert.ok(got.some((e) => e.type === 'hit' && e.me), '撞得到人');
  assert.ok(slid > 1, `被撞飛 ${slid}`);
  assert.ok(jump < 0.45, `畫面一步最多移 ${jump}`);
});

test('第一人稱礦場：巨熊貼上來的時候頭還在畫面裡，看到哪裡就打得到哪裡', () => {
  const w = mine();
  const bear = alone(w, (e) => e.type === 'bear');
  const p = w.player;
  p.hp = p.maxHp = 1e5;
  let n = 0;
  for (let i = 0; i < 12 / DT; i++) {
    // 一直站在牠面前 0.9 公尺
    Object.assign(p, { x: bear.x + Math.cos(bear.angle) * 0.9, y: bear.y + Math.sin(bear.angle) * 0.9 });
    step(w, emptyCmd());
    w.out.length = 0;
    if (i < 30) continue;
    const h = headOf(bear);
    const far = (h.x - p.x) * -Math.cos(bear.angle) + (h.y - p.y) * -Math.sin(bear.angle);
    if (Math.hypot(bear.x - p.x, bear.y - p.y) > 1.1) continue;
    n++;
    assert.ok(far > 0.45, `頭在前面 ${far.toFixed(2)} 公尺`);
    const o = eyeOf(p);
    const [dx, dy, dz] = [h.x - o.x, h.y - o.y, h.z - o.z];
    const l = Math.hypot(dx, dy, dz);
    assert.ok(rayBody(bear, o, { x: dx / l, y: dy / l, z: dz / l }, 5)?.head);
  }
  assert.ok(n > 100, String(n));
  // 走遠了就回到原本的位置
  Object.assign(p, { x: bear.x + 9, y: bear.y });
  run(w, 1);
  assert.ok(bear.back < 0.05 || Math.hypot(bear.x - p.x, bear.y - p.y) < 2);
});

test('第一人稱礦場：工頭用自己的槍、聲音固定是同一個人；巨熊、工頭的聲音都有', () => {
  const w = mine();
  const boss = w.enemies.find((e) => e.type === 'foreman');
  assert.ok(boss.weapons.some((g) => g?.id === 'shotgun_foreman' || /foreman/.test(g?.id ?? '')), JSON.stringify(boss.weapons.map((g) => g?.id)));
  const who = new Set([1, 2, 3, 9].map((id) => voiceFile(id, 'foreman', 'spot', 0)));
  assert.equal(who.size, 1);
  const files = soundFiles().filter((f) => f.includes('foreman'));
  assert.ok(files.length >= 4);
  for (const f of files) assert.ok(fs.existsSync(new URL(`../assets/fps-audio/${f}.mp3`, import.meta.url)), f);
  // 巨熊的吼叫、撞牆、腳步都真的會叫到
  const said = [];
  const sfx = Object.create(Sfx.prototype);
  for (const k of ['beast', 'tone', 'noise', 'file']) sfx[k] = (...a) => said.push([k, a[0], a[1]]);
  sfx.animal({ type: 'noise', kind: 'roar', x: 0, y: 0, r: 90 }, w);
  assert.ok(said.some((s) => s[0] === 'beast' && s[1] === 'bear'), JSON.stringify(said));
});

test('第一人稱礦場：坑道、室內、外面的背景音不一樣，也不會有林場的蟲鳴', () => {
  const w = mine();
  const b = w.buildings.find((q) => q.name === 'tunnels');
  assert.ok(inCave(w, b.x + b.w / 2, b.y + b.h / 2));
  const at = (x, y, inside) => {
    Object.assign(w.player, { x, y });
    return sceneOf(w, inside);
  };
  const cave = at(b.x + b.w / 2, b.y + b.h / 2, true);
  const out = at(100, 180, false);
  const hall = at(100, 96, true);
  assert.ok(new Set([cave, out, hall]).size === 3);
  for (const s of [cave, out, hall]) assert.ok(!s.crickets && !s.leaves && s.drips > 0);
  assert.ok(cave.gust === 0 && out.gust > 0);
  assert.ok(sceneOf(createWorld(5), false).crickets > 0, '林場照舊');
});

test('第一人稱礦場：站到礦場南門能撤離；坑道閘門要有鑰匙', () => {
  const go = (id, key) => {
    const w = mine();
    alone(w);
    const x = MAPS.mine.extracts.find((e) => e.id === id);
    if (key) w.player.inv.push(makeItem(w, 'key_tunnel', 1));
    Object.assign(w.player, { x: x.x, y: x.y, px: x.x, py: x.y });
    run(w, 10);
    return w.player.result;
  };
  assert.ok(go('E1')?.extracted);
  assert.ok(!go('E4')?.extracted, '沒有鑰匙');
  assert.ok(go('E4', true)?.extracted, '有鑰匙');
});

test('第一人稱礦場：地名、地圖說明、情報桌都是礦場的', () => {
  const w = mine();
  const name = (x, y) => {
    Object.assign(w.player, { x, y });
    return placeName(w);
  };
  assert.match(name(101, 96), /選礦廠/);
  assert.match(name(48, 152), /採石坑/);
  assert.match(notesOf('mine').join(), /火藥庫/);
  assert.doesNotMatch(notesOf('mine').join(), /溪流|炸藥庫/);
  assert.doesNotMatch(notesOf('forest').join(), /火藥庫/);
  const profile = load(null);
  profile.upgrades.intel = 3;
  const [f, m] = [intelText(profile, 'forest'), intelText(profile, 'mine')];
  assert.notEqual(f, m);
  assert.doesNotMatch(m, /吊橋|淺灘/);
});

test('第一人稱礦場：連線的房間也是礦場', () => {
  const host = new FpsHost({ map: 'mine', seed: 3, code: '123456' });
  assert.equal(host.world.mapDef.id, 'mine');
  assert.equal(host.roomInfo().id, 'mine');
  for (let i = 0; i < 30; i++) host.tick();
});
