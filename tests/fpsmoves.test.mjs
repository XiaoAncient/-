import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createSafe, step, emptyCmd, eyeOf, lampOf, partOf, deathOf, spreadOf } from '../demo/fps/fsim.js';
import { headOf, rayBody } from '../demo/fps/fray.js';
import { blockedBy, vaultSpot } from '../demo/fps/fsolid.js';
import { BODY, DT, FOE_POSE, JUMP, LAMP_OFF, MOVES, NIGHT, TUNE } from '../demo/fps/fdata.js';
import { POSED, poseFoe } from '../demo/fps/fpose.js';
import { Parts } from '../demo/fps/fmodel.js';
import { drawScav, newAnim } from '../demo/fps/fbody.js';
import { load } from '../demo/fps/fcamp.js';
import { View } from '../demo/fps/fdraw.js';
import { B, F } from '../src/sim/tiles.js';
import { makeItem } from '../src/sim/inventory.js';
import { ENEMIES } from '../src/data/enemies.js';
import { NOISE, PLAYER, VISION } from '../src/config.js';

// 第一人稱原型（demo/fps.html）：跳和翻越、燈的開關、敵人趴下和探頭

// 一塊空地：玩家在 (130.5, 130.5) 往東看；d 公尺外有一個敵人（0 是沒有）
function arena(d = 0, { seed = 7, kind = 'scav', face = Math.PI, frozen = false } = {}) {
  const w = createWorld(seed);
  for (let y = 105; y < 155; y++) {
    for (let x = 105; x < 195; x++) {
      w.map.setBlock(x, y, B.NONE);
      w.map.setFloor(x, y, F.GRASS);
      if (w.roof) w.roof[y * w.map.w + x] = 0;
    }
  }
  const p = w.player;
  const e = w.entities.find((x) => x.type === kind);
  for (const x of w.entities) if (x !== p && (x !== e || !d)) w.byId.delete(x.id);
  w.entities = d ? [p, e] : [p];
  w.enemies = d ? [e] : [];
  w.count = w.entities.length;
  w.containers.length = 0;
  Object.assign(p, { x: 130.5, y: 130.5, px: 130.5, py: 130.5, angle: 0, pitch: 0 });
  if (d) Object.assign(e, { x: 130.5 + d, y: 130.5, px: 130.5 + d, py: 130.5, angle: face, pangle: face, frozen, armor: null, helmet: null, infiniteAmmo: true });
  w.dirty.length = 0;
  return { w, p, e };
}
const run = (w, n, f = () => ({})) => {
  const all = [];
  for (let i = 0; i < n; i++) {
    step(w, { ...emptyCmd(), ...f(i) });
    all.push(...w.out.splice(0));
  }
  return all;
};
const sec = (s) => Math.round(s / DT);
const once = (key, v = true) => (i) => (i === 0 ? { [key]: v } : {});

test('第一人稱跳：原地跳半公尺，頭和身體跟著上去，落地有聲音、花一點體力', () => {
  const { w, p } = arena();
  const full = p.stamina;
  let top = 0;
  let eye = 0;
  const base = eyeOf(p).z;
  const all = run(w, sec(0.8), (i) => {
    top = Math.max(top, p.hop);
    eye = Math.max(eye, eyeOf(p).z);
    if (p.hop > 0.3) assert.ok(!rayBody(p, { x: p.x - 3, y: p.y, z: 0.2 }, { x: 1, y: 0, z: 0 }, 9), '腳下打得過去');
    return i === 0 ? { jump: true } : {};
  });
  assert.ok(Math.abs(top - JUMP.up) < 0.04, `跳了 ${top}`);
  assert.ok(Math.abs(eye - base - top) < 1e-9);
  assert.equal(p.hop, 0);
  assert.deepEqual(all.filter((e) => ['jump', 'landed'].includes(e.type)).map((e) => e.type), ['jump', 'landed']);
  const heard = all.filter((e) => e.type === 'step' && e.me);
  assert.equal(heard.length, 1, '落地一聲');
  assert.ok(heard[0].r >= NOISE.walk * 0.5);
  assert.ok(p.stamina < full && p.stamina > full - JUMP.cost - 0.01);
  assert.ok(!all.some((e) => e.type === 'tired'));
});

test('第一人稱跳：在空中打不準；沒體力、腳骨折跳不起來，蹲著趴著先站起來', () => {
  const { w, p } = arena();
  const still = spreadOf(w, p);
  run(w, 5, once('jump'));
  assert.ok(p.hop > 0 && spreadOf(w, p) > still + JUMP.spread * 0.5);
  run(w, sec(1));

  p.stamina = 0.1;
  assert.ok(run(w, 3, once('jump')).some((e) => e.type === 'tired'));
  assert.equal(p.hop, 0);

  p.stamina = PLAYER.staminaMax;
  p.fracture = { leg: true };
  assert.ok(run(w, 3, once('jump')).some((e) => e.type === 'notice' && e.me));
  assert.equal(p.hop, 0);
  p.fracture = null;

  run(w, sec(0.5), once('crouch'));
  assert.ok(p.crouching);
  run(w, 3, once('jump'));
  assert.ok(!p.crouching && p.hop === 0, '蹲著：先站起來');
  run(w, sec(1), once('prone'));
  assert.ok(p.prone);
  run(w, sec(1), once('jump'));
  assert.ok(!p.prone && p.hop === 0, '趴著：先爬起來');
});

test('第一人稱翻越：面前是沙包、柵欄、木箱就翻過去，中間不能開槍', () => {
  for (const [name, id] of [['沙包', B.BARRIER], ['柵欄', B.FENCE], ['木箱', B.CRATE]]) {
    const { w, p } = arena();
    p.weapons[0] = makeItem(w, 'rifle_ar');
    p.slot = 0;
    run(w, sec(1));
    for (let y = 126; y < 136; y++) w.map.setBlock(131, y, id);
    Object.assign(p, { x: 130.6, px: 130.6 });
    let shots = 0;
    const all = run(w, 1, once('jump'));
    while (p.vault) {
      const now = run(w, 1, () => ({ fire: true, firePressed: true, fwd: 1 }));
      shots += now.filter((e) => e.type === 'shot').length;
      all.push(...now);
    }
    assert.ok(all.some((e) => e.type === 'vault'), name);
    assert.ok(p.x > 131.5 + p.radius && p.x < 133.4, `${name}：落在 ${p.x}`);
    assert.equal(shots, 0, `${name}：翻的時候開槍了`);
    assert.equal(all.filter((e) => e.type === 'step' && e.me).length, 1);
    assert.equal(blockedBy(w, p.x, p.y, p.radius), 0, '沒有卡在裡面');
    assert.ok(!p.vault && p.hop === 0);
  }
});

test('第一人稱翻越：牆、樹、石頭、廢車、兩格厚的木箱翻不過去，後面是牆也不行', () => {
  const V = JUMP.vault;
  const { w, p } = arena();
  const at = (set) => {
    for (let x = 131; x < 136; x++) for (let y = 126; y < 136; y++) w.map.setBlock(x, y, set[x - 131] ?? B.NONE);
    return vaultSpot(w, 130.6, 130.5, 0, p.radius, V);
  };
  assert.equal(at([]), null, '空地');
  for (const id of [B.WALL, B.WINDOW, B.TREE, B.ROCK, B.WRECK, B.DOOR]) assert.equal(at([id]), null, `方塊 ${id}`);
  assert.equal(at([B.CRATE, B.CRATE, B.CRATE]), null, '太厚');
  assert.equal(at([B.BARRIER, B.WALL]), null, '後面是牆');
  assert.equal(at([B.BARRIER, B.TREE]) === null || at([B.BARRIER, B.TREE]).x > 133, true, '不會落在樹裡');
  assert.ok(at([B.BARRIER]));
  // 太遠就只是原地跳
  assert.equal(vaultSpot(w, 129, 130.5, 0, p.radius, V), null);
});

test('第一人稱翻越：會中斷治療，安全屋裡只能原地跳', () => {
  const { w, p } = arena();
  for (let y = 126; y < 136; y++) w.map.setBlock(131, y, B.BARRIER);
  Object.assign(p, { x: 130.6, px: 130.6, hp: 40 });
  p.inv.push(makeItem(w, 'med_firstaid', 1));
  run(w, 5, once('heal'));
  assert.ok(p.using, '正在治療');
  run(w, 3, once('jump'));
  assert.equal(p.using, null);

  const safe = createSafe(load(null), 7, { tune: TUNE });
  const q = safe.player;
  run(safe, 3, once('jump'));
  assert.ok(q.hop > 0 && !q.vault);
});

test('第一人稱燈：關掉只剩月光；還沒發現你的敵人看得到你的距離少四成，已經發現的照舊', () => {
  const time = (d, lamp, kind = 'scav') => {
    const { w, p, e } = arena(d, { kind });
    p.lamp = lamp;
    let t = 0;
    while (e.awareness < 1 && !e.hot && t < 12) {
      Object.assign(e, { x: 130.5 + d, y: 130.5, angle: Math.PI });
      run(w, 1);
      t += DT;
    }
    return t;
  };
  const edge = VISION.range * LAMP_OFF.seen;
  assert.ok(time(edge + 1.5, true) < 12, '開著燈：看得到');
  assert.equal(time(edge + 1.5, false) >= 12, true, '關燈：看不到');
  assert.ok(time(edge - 1.5, false) < 12, '關燈但是夠近：看得到');

  const { w, p } = arena();
  assert.deepEqual([lampOf(p).range, lampOf(p).dim], [NIGHT.range, 1]);
  const all = run(w, 2, once('lamp'));
  assert.deepEqual(all.filter((e) => e.type === 'lamp').map((e) => [e.on, e.me ?? true]), [[false, true]]);
  assert.equal(lampOf(p).range, LAMP_OFF.range);
  assert.ok(lampOf(p).dim < 0.5);
  run(w, 2, once('lamp'));
  assert.equal(lampOf(p).range, NIGHT.range);
});

test('第一人稱燈：關著燈開槍、已經在打的時候，敵人照樣打得到你', () => {
  const { w, p, e } = arena(14);
  e.awareness = 1.1;
  p.lamp = false;
  assert.ok(run(w, sec(6)).some((x) => x.type === 'shot' && !x.me), '他有開槍');
});

test('第一人稱敵人：只有用槍的會探頭、趴下，拾荒者不會趴', () => {
  assert.deepEqual(POSED.filter((k) => ['scav', 'merc', 'boss', 'sniper', 'dog', 'zombie', 'mistman'].includes(k)).sort(), ['boss', 'merc', 'scav', 'sniper']);
  assert.equal(FOE_POSE.lie.scav, undefined);
  assert.ok(FOE_POSE.peek.scav < FOE_POSE.peek.merc);
  for (const k of Object.keys(FOE_POSE.peek)) assert.ok(ENEMIES[k] && !ENEMIES[k].beast);
});

// 讓傭兵一直看得到你，直到他趴下
function lyingMerc() {
  for (let seed = 1; seed < 12; seed++) {
    const { w, p, e } = arena(20, { kind: 'merc', seed });
    p.maxHp = p.hp = 1e6;
    for (let i = 0; i < sec(25); i++) {
      Object.assign(p, { x: e.x - 15.5, px: e.x - 15.5, y: e.y, py: e.y });
      if (e.state !== 'combat') e.awareness = 1.1;
      run(w, 1);
      if (e.prone) return { w, p, e };
    }
  }
  return null;
}
test('第一人稱敵人：傭兵遠的時候會趴下，停在原地照樣開槍；你靠近就爬起來', () => {
  const got = lyingMerc();
  assert.ok(got, '都沒有趴下');
  const { w, p, e } = got;
  const at = [e.x, e.y];
  assert.ok(headOf(e).z < 0.5, '頭很低');
  let shots = 0;
  for (let i = 0; i < sec(2) && e.down; i++) {
    for (const x of run(w, 1)) if (x.type === 'shot' && !x.me) shots++;
    if (e.down) assert.deepEqual([e.x, e.y], at, '趴著不走動');
  }
  assert.ok(shots > 0, '趴著開槍');
  Object.assign(p, { x: e.x - (FOE_POSE.near - 2), y: e.y });
  run(w, sec(MOVES.proneTime) + 5);
  assert.ok(!e.down && !e.prone, '靠近了要爬起來');
});

test('第一人稱敵人：趴著打得到頭、手腳，死了從趴著的姿勢倒', () => {
  const { w, e } = arena(10, { frozen: true });
  Object.assign(e, { down: true, prone: true, yaw: Math.PI, angle: Math.PI });
  const h = headOf(e);
  assert.ok(h.z < BODY.prone.top + 0.05);
  const hit = rayBody(e, { x: 131, y: h.y, z: h.z }, { x: 1, y: 0, z: 0 }, 20);
  assert.ok(hit?.head, '正面打得到頭');
  const part = (back, side) => partOf(e, { x: e.x + back, y: e.y + side, z: 0.2, d: { x: 1, y: 0, z: 0 } });
  assert.equal(part(0.6, 0), 'torso');
  assert.match(part(1.1, 0.1), /^thigh/);
  assert.match(part(1.5, 0.1), /^shin/);
  const b = { x: e.x, y: e.y, z: 0.3, gone: 5, gun: 'rifle_ar', d: { x: 1, y: 0, z: 0 } };
  assert.equal(deathOf(w, e, b, false).type, 'lying');
});

test('第一人稱敵人：探頭的時候只有頭伸出去，畫出來的頭和判定的頭在同一個地方', () => {
  // 他站在牆後面、差一點點就看得到你：頭往旁邊伸就看得到
  const { w, p, e: foe } = arena(9, { kind: 'merc' });
  w.map.setBlock(137, 130, B.WALL);
  Object.assign(foe, { y: 130.85, py: 130.85, yaw: Math.PI, angle: Math.PI, pangle: Math.PI, state: 'combat', targetId: p.id, sawP: true, poseCd: 0 });
  w.fx.chance = () => true;
  const eyes = [];
  for (let i = 0; i < sec(0.6); i++) {
    poseFoe(w, p, foe, () => eyes.push([foe.x, foe.y]));
    assert.deepEqual([foe.x, foe.y], [139.5, 130.85], '身體不動');
  }
  assert.ok(foe.peek?.out, '沒有探頭');
  assert.ok(foe.leanOff < -0.3 && foe.leanOff >= -MOVES.lean - 1e-9, `往看得到的那一邊伸 ${foe.leanOff}`);
  assert.ok(eyes.at(-1)[1] > 131.1, '從頭的位置看、開槍');
  // 你走過來就不探了
  Object.assign(p, { x: 136.5 });
  poseFoe(w, p, foe, () => {});
  assert.equal(foe.peek, null);

  const { e } = arena(6, { frozen: true });
  for (const off of [MOVES.lean, -MOVES.lean]) {
    Object.assign(e, { leanOff: off, leanDrop: MOVES.leanDrop, yaw: 0, angle: 0 });
    const A = newAnim(e);
    A.lean = off;
    const bones = drawScav(new Parts(), e, 1, A);
    const h = headOf(e);
    assert.ok(Math.hypot(bones.head.o[0] - h.x, bones.head.o[2] - h.y) < 0.12, `頭差太多 ${bones.head.o} ${h.x},${h.y}`);
  }
});

test('第一人稱敵人：大部分的狙擊手趴在狙擊點上', () => {
  let all = 0;
  let down = 0;
  for (const seed of [11, 22]) {
    const w = createWorld(seed);
    const list = w.enemies.filter((e) => e.sniper);
    Object.assign(w.player, { x: 3, y: 3, px: 3, py: 3 });
    for (let i = 0; i < sec(4); i++) step(w, emptyCmd());
    all += list.length;
    down += list.filter((e) => e.prone).length;
  }
  assert.ok(all >= 4 && down >= all * 0.4, `${down}/${all}`);
});

test('第一人稱設定：「血和斷肢」關掉就不會打斷手腳、頭', () => {
  const { w, e } = arena(6, { frozen: true });
  const b = { x: e.x, y: e.y, z: 0.5, gone: 3, gun: 'sniper_bolt', d: { x: 1, y: 0, z: 0 } };
  const cut = () => Array.from({ length: 60 }, () => deathOf(w, e, b, true).gone.length).filter(Boolean).length;
  assert.ok(cut() > 30);
  w.tune = { ...w.tune, gore: 0 };
  assert.equal(cut(), 0);
});

test('第一人稱燈：手電筒的光圈比原版看得到的範圍窄，外面還有一點光；瞄準的時候更窄', () => {
  const { core, spill, edge, cone, aimCone } = NIGHT;
  assert.ok(core.cone[0] + core.soft < cone && core.cone[1] + core.soft < aimCone && core.cone[1] < core.cone[0]);
  assert.ok(core.bright > 1 && spill > edge && spill < 1, '光圈裡比較亮，光圈外、範圍裡還看得到');
});

test('第一人稱燈：隊友的燈往他看的方向照，碰到牆就停；關燈、死掉、太遠、安全屋裡都沒有', () => {
  const { w, p } = arena(0);
  const mate = { ...p, id: 999, x: p.x + 3, yaw: 0, angle: 0, pitch: 0, lamp: true, dead: false };
  w.players = [p, mate];
  const view = { w, place: () => [0, 0, 0], muzzleOf: (e) => [e.x, 1.4, e.y] };
  const lamps = (me = p) => View.prototype.mateLamps.call(view, me);
  const open = lamps();
  assert.ok(open.mates[3] > 0 && open.mateF[0] > 0.99, '往東照');
  assert.ok(Math.abs(open.mateF[3] - NIGHT.range) < 1, `${open.mateF[3]}`);
  for (let y = -2; y <= 2; y++) w.map.setBlock(Math.floor(mate.x) + 5, Math.floor(mate.y) + y, B.WALL);
  assert.ok(lamps().mateF[3] < 7, '照不到牆的另一邊');
  assert.equal(lamps(mate).mates[3], 0, '看著他的畫面時，他的燈就是自己的燈');
  for (const set of [{ lamp: false }, { dead: true }, { x: p.x + NIGHT.mates.far + 5 }]) {
    w.players = [p, { ...mate, ...set }];
    assert.equal(lamps().mates[3], 0, JSON.stringify(set));
  }
  w.players = [p, mate];
  w.home = true;
  assert.equal(lamps().mates[3], 0);
});
