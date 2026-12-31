// 第一人稱：用槍的敵人跟丟你之後會繼續找（demo/fps/fseek.js），野獸照原版
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { DT, SEEK } from '../demo/fps/fdata.js';
import { ENEMIES } from '../src/data/enemies.js';
import { spawnEnemy } from '../src/sim/world.js';
import { lineClear } from '../src/sim/visibility.js';
import { OPAQUE } from '../src/sim/tiles.js';
import { marks } from '../demo/fps/fwatch.js';

const CROUCH = { ...emptyCmd(), crouch: true };
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// 他附近的一個空地：dmin～dmax 公尺、看得到（see）或看不到
function spot(w, e, dmin, dmax, see) {
  for (let i = 0; i < 6000; i++) {
    const a = i * 2.4;
    const d = dmin + ((dmax - dmin) * ((i * 7) % 100)) / 100;
    const q = { x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d };
    if (!w.map.getBlock(Math.floor(q.x), Math.floor(q.y)) && !w.map.isSolid(Math.floor(q.x), Math.floor(q.y)) && lineClear(w.map, OPAQUE, e.x, e.y, q.x, q.y) === see) return q;
  }
  return null;
}
const put = (p, q) => Object.assign(p, { x: q.x, y: q.y, px: q.x, py: q.y });
// 一個敵人發現你，然後你躲起來（關燈、蹲著不動）。like：站在哪一種敵人的位置
function lose(type, { seed = 3, map = 'forest', like = type, guard = false, far = 40 } = {}) {
  const w = createWorld(seed, { map });
  const at = w.enemies.find((e) => e.type === like && !e.guard);
  const e = like === type ? at : spawnEnemy(w, type, at.x, at.y);
  w.entities = [w.player, e];
  w.count = -1;
  const p = w.player;
  p.hp = p.maxHp = 1e6;
  step(w, CROUCH);
  Object.assign(e, { guard, kit: [], inv: (e.inv ?? []).filter((it) => !/^throw_/.test(it.id)) });
  const sniper = Boolean(ENEMIES[type].sniper);
  put(p, spot(w, e, sniper ? 14 : 8, sniper ? 20 : 11, true));
  e.angle = Math.atan2(p.y - e.y, p.x - e.x);
  for (let i = 0; i < 400 && e.state !== 'combat'; i++) step(w, CROUCH);
  assert.equal(e.state, 'combat', `${type} 沒有發現你`);
  put(p, spot(w, e, 16, 24, false));
  p.lamp = false;
  // 他要放棄的那一刻才開始找；開始找之後把你放到很遠，只看他自己怎麼找
  let k = 0;
  for (; k < 60 * 60 && !e.seek; k++) step(w, CROUCH);
  assert.ok(e.seek, `${type} 跟丟之後沒有在找`);
  const from = { x: p.x, y: p.y };
  if (far) put(p, w.mapDef.spawns.map((q) => ({ x: q.x + 0.5, y: q.y + 0.5 })).sort((a, b) => gap(b, e) - gap(a, e))[0]);
  return { w, e, p, from };
}

const WALKERS = ['scav', 'merc', 'boss', 'foreman', 'elite', 'commander'];

test('跟丟之後繼續找：拾荒者約 20 秒，傭兵、頭目 30～45 秒，一個一個找附近能躲的地方，最後才回家', () => {
  // 三張地圖上用槍的敵人，每一種都有檢查到（狙擊手在下面另外測）
  const guns = new Set(['forest', 'mine', 'city'].flatMap((map) => createWorld(3, { map }).enemies.filter((e) => !e.beast).map((e) => e.type)));
  assert.deepEqual([...guns].filter((k) => !ENEMIES[k].sniper).sort(), [...WALKERS].sort());
  for (const type of WALKERS) {
    const { w, e } = lose(type, { like: 'scav', seed: 7 });
    const t0 = w.time;
    const at = { ...e.seek.at };
    const seen = [];
    let yellow = true;
    while (e.seek && w.time - t0 < 60) {
      step(w, CROUCH);
      if (e.state === 'search' && !seen.some((q) => gap(q, e) < 2)) seen.push({ x: e.x, y: e.y });
      if (e.seek && !marks(w, 0).some((m) => m.id === e.id && m.level === 1)) yellow = false;
      if (e.seek) assert.deepEqual(e.seek.at, at, '你換了位置，他不會知道');
    }
    const time = w.time - t0;
    const [lo, hi] = SEEK.time[type] ?? SEEK.other;
    assert.ok(time > lo - 0.1 && time < hi + 0.1, `${type} 找了 ${time.toFixed(1)} 秒`);
    assert.ok(seen.length >= 3, `${type} 只找了 ${seen.length} 個地方`);
    assert.ok(seen.slice(1).every((q) => gap(q, at) < SEEK.range + 3), `${type} 找到太遠的地方去了`);
    assert.ok(yellow, `${type} 在找的時候警戒弧線要是黃色`);
    for (let i = 0; i < 60 * 12; i++) step(w, CROUCH);
    assert.ok(['patrol', 'idle'].includes(e.state), `${type} 找完要回去：${e.state}`);
  }
});

test('只知道大概在哪裡：差幾公尺，跑太遠的只猜得到方向', () => {
  let most = 0;
  for (const seed of [3, 7, 11, 19]) {
    const { e, from } = lose('scav', { seed, far: 0 });
    const d = gap(e.seek.at, from);
    assert.ok(d >= SEEK.miss[0] - 0.01, `${seed} 太準：${d}`);
    most = Math.max(most, d);
  }
  assert.ok(most < 14, String(most));
});

test('站哨的跟丟之後不離開崗位，但是會一直往你那邊看', () => {
  const { w, e } = lose('merc', { like: 'scav', seed: 7, guard: true });
  const home = { x: e.x, y: e.y };
  const t0 = w.time;
  let toward = 0;
  let n = 0;
  while (e.seek && w.time - t0 < 60) {
    const a = Math.atan2(e.seek.at.y - e.y, e.seek.at.x - e.x) - e.angle;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.8) toward++;
    n++;
    step(w, CROUCH);
    assert.ok(gap(e, home) < 1, '離開崗位了');
  }
  assert.ok(w.time - t0 >= SEEK.other[0] - 0.1 && toward / n > 0.85, `${toward}/${n}`);
});

test('狙擊手丟煙霧彈後撤，不會把你忘掉：在大概的位置來回找，找不到就換一個看得到那裡的地方', () => {
  for (const [type, map] of [['sniper', 'forest'], ['sniperboss', 'city']]) {
    const w = createWorld(3, { map });
    const e = w.enemies.find((q) => q.type === type);
    w.entities = [w.player, e];
    w.count = -1;
    const p = w.player;
    p.hp = p.maxHp = 1e6;
    step(w, CROUCH);
    put(p, spot(w, e, 5, 8, true));
    e.angle = Math.atan2(p.y - e.y, p.x - e.x);
    let smoked = false;
    const seen = new Set();
    for (let i = 0; i < 60 * 40 && !e.seek; i++) {
      step(w, CROUCH);
      seen.add(e.state);
      if (w.smokes.length || w.throwables.some((t) => t.kind === 'smoke')) smoked = true;
      if (e.state === 'relocate' && !p.gone) {
        // 煙散掉之前你躲到旁邊
        p.gone = true;
        const q = spot(w, p, 2, 7, true);
        put(p, q);
      }
      if (p.gone && lineClear(w.map, OPAQUE, e.x, e.y, p.x, p.y)) p.crouching = true;
    }
    assert.ok(smoked && seen.has('relocate'), `${type} 要先丟煙後撤：${[...seen]}`);
    assert.ok(e.seek, `${type} 後撤之後沒有在找：${e.state}`);
    const at = { ...e.seek.at };
    put(p, { x: w.mapDef.spawns[0].x + 0.5, y: w.mapDef.spawns[0].y + 0.5 });
    const t0 = w.time;
    let watching = 0;
    let still = 0;
    let moved = false;
    const looks = new Set();
    while (e.seek && w.time - t0 < 60) {
      step(w, CROUCH);
      if (e.state === 'patrol') moved = true;
      if (e.state !== 'perch') continue;
      still++;
      let a = Math.atan2(at.y - e.y, at.x - e.x) - e.angle;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(a) < 0.75) watching++;
      looks.add(Math.sign(a));
      assert.ok(marks(w, 0).some((m) => m.id === e.id && m.level === 1), '在找的時候警戒弧線要是黃色');
    }
    assert.ok(w.time - t0 >= SEEK.other[0] - 0.1, `${type} 只找了 ${(w.time - t0).toFixed(1)} 秒`);
    assert.ok(watching / still > 0.75, `${type} 沒有往那邊看：${watching}/${still}`);
    assert.ok(looks.size >= 2 && moved, `${type} 要左右來回看、換位置`);
    // 找完就回去掃視，不會一直黃著
    for (let i = 0; i < 60 * 6; i++) step(w, CROUCH);
    assert.ok(e.awareness < SEEK.heed && ['perch', 'patrol'].includes(e.state), `${e.state} ${e.awareness}`);
  }
});

test('找到一半又看到你、打死了、你死了：馬上停下來；野獸和原版的程式都沒有動', () => {
  const { w, e, p } = lose('scav', { seed: 7 });
  put(p, spot(w, e, 6, 8, true));
  e.angle = Math.atan2(p.y - e.y, p.x - e.x);
  for (let i = 0; i < 240 && e.state !== 'combat'; i++) step(w, { ...CROUCH, crouch: false });
  assert.ok(e.state === 'combat' && !e.seek);
  const b = lose('scav', { seed: 7 });
  b.p.dead = true;
  step(b.w, CROUCH);
  assert.equal(b.e.seek, null);
  const c = createWorld(3);
  const dog = c.enemies.find((q) => q.beast);
  for (let i = 0; i < 60; i++) step(c, CROUCH);
  assert.equal(dog.seek, undefined);
  assert.ok(DT > 0);
});
