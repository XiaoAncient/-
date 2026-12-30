// 第一人稱原型：手上的動作（換彈、拿槍）、腳步聲、聲音提示、背包點一下做什麼
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Hands, byOne, raiseKind } from '../demo/fps/fhold.js';
import { Parts, drawViewGun, drawViewMelee } from '../demo/fps/fmodel.js';
import { attGeo, buildGun, loadGeo } from '../demo/fps/fguns.js';
import { createSafe, createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { DRAW, DT, STEP, RIPPLE } from '../demo/fps/fdata.js';
import { footfall, soundFiles } from '../demo/fps/faudio.js';
import { inSight, placeOf, rippleOf } from '../demo/fps/fripple.js';
import { clickOf, helpOf, tipText } from '../demo/fps/fbag.js';
import { ITEMS, WEAPONS } from '../src/data/items.js';
import { F } from '../src/sim/tiles.js';
import { newProfile } from '../src/sim/profile.js';
import { makeItem } from '../src/sim/inventory.js';

const RAID_GUNS = Object.keys(WEAPONS).filter((id) => !/^(zw|train)_/.test(id));

// ---------- 換彈 ----------

const BASE = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, swing: null, toss: null, sway: [0, 0], strafe: 0, breath: 0, raise: null };
const ATT = attGeo();
const LOAD = loadGeo();
const memo = new Map();
// 一個零件的一些頂點
function dots(name) {
  if (memo.has(name)) return memo.get(name);
  const [k, id, part] = name.split('.');
  let list = [];
  if (k === 'gun') {
    if (!memo.has(id)) memo.set(id, buildGun(id, null));
    list = (memo.get(id)[part] ?? []).map((q) => q.geo);
  } else if (k === 'att') list = [ATT[id]];
  else if (k === 'load') list = [LOAD[id]];
  else list = [{ n: 1, f: [0, 0, 0] }];
  const out = [];
  for (const g of list) if (g) for (let i = 0; i < g.n; i += Math.max(1, Math.floor(g.n / 40))) out.push([g.f[i * 8], g.f[i * 8 + 1], g.f[i * 8 + 2]]);
  memo.set(name, out);
  return out;
}
// 在畫面裡嗎（手上的槍視角 68 度、16:10）
const TH = Math.tan((34 * Math.PI) / 180);
const onScreen = (name, M) => dots(name.split('#')[0]).some(([x, y, z]) => {
  const q = [0, 1, 2].map((i) => M.o[i] + M.r[i] * x + M.u[i] * y + M.f[i] * z);
  const d = -q[2];
  return d > 0.012 && Math.abs(q[1]) < (TH / 1.6) * d && Math.abs(q[0]) < TH * d;
});
const room = createWorld(7331);
room.enemies = [];
room.entities = [room.player];
function reloadFrames(id, { mag = 0, stop = null } = {}) {
  const w = room;
  const p = w.player;
  const it = makeItem(w, id);
  it.mag = mag;
  p.weapons = [it, null];
  p.slot = 0;
  p.reloadT = 0;
  p.fireCd = 0;
  p.inv = [makeItem(w, it.ammoId, 60)];
  const c = { ...emptyCmd(), yaw: 0, pitch: 0 };
  for (let i = 0; i < 60; i++) step(w, { ...c });
  const h = new Hands();
  const item = { kind: 'gun', id, it };
  h.pose(item);
  const frames = [];
  let on = false;
  let after = 0;
  for (let i = 0; i < 60 * 14 && after < 40; i++) {
    if (stop !== null && p.reloadT > 0 && 1 - p.reloadT / p.reloadDur > stop) p.reloadT = 0;
    step(w, { ...c, reload: i === 0 });
    const out = new Parts();
    drawViewGun(out, id, { ...BASE, ...h.of(p, item, DT, 0) });
    const m = {};
    for (const [n, M] of out.list) {
      let k = n;
      for (let j = 2; m[k]; j++) k = `${n}#${j}`;
      m[k] = M;
    }
    frames.push(m);
    if (p.reloadT > 0) on = true;
    else if (on) after++;
  }
  assert.ok(on, `${id} 沒有換彈`);
  return frames;
}

test('第一人稱：每一把槍換彈，畫面裡沒有東西憑空跑出來（子彈、箭、彈匣都是手拿上來的）', () => {
  for (const id of RAID_GUNS) {
    for (const o of [{}, { mag: 1 }, { stop: 0.6 }]) {
      if (o.mag && WEAPONS[id].mag === 1) continue; // 只裝得下一發：本來就是滿的
      const all = reloadFrames(id, o);
      for (let i = 1; i < all.length; i++) {
        for (const k in all[i]) if (!all[i - 1][k]) assert.ok(!onScreen(k, all[i][k]), `${id} ${JSON.stringify(o)} 第 ${i} 格憑空出現 ${k}`);
      }
    }
  }
});

test('第一人稱：獵弩、穿甲鋼弩裝箭時，箭從手拿到之後才看得到，跟著手放進箭槽', () => {
  for (const id of RAID_GUNS.filter((k) => WEAPONS[k].type === 'bow')) {
    assert.ok(byOne(id));
    const all = reloadFrames(id);
    const arrow = (m) => Object.entries(m).find(([k]) => /arrow|bolt_|load\./.test(k))?.[1];
    const first = all.findIndex((m) => arrow(m));
    assert.ok(first > all.length * 0.25, `${id} 第 ${first} 格（共 ${all.length}）就有箭了`);
    assert.ok(arrow(all.at(-1)), `${id} 裝好了要看得到箭`);
    for (let i = first; i < all.length; i++) assert.ok(arrow(all[i]), `${id} 第 ${i} 格箭不見了`);
  }
});

// ---------- 拿槍出來 ----------

test('第一人稱：換武器先放下去再拿新的，第一次拿會拉一下槍機，第二次不會，全程沒有跳一下', () => {
  const w = room;
  const h = new Hands();
  const gun = (id) => ({ kind: 'gun', id, it: { ...makeItem(w, id), mag: 5 } });
  const a = gun('rifle_ar');
  const b = gun('pistol_old');
  const go = (item, hurry = false) => {
    const starts = [];
    let t = 0;
    let old = null;
    let done = 0;
    for (; t < 3 && done < 5; t += DT) {
      const { shown, down } = h.swap(item, DT);
      const r = h.raise(DT, hurry);
      if (r?.start) starts.push([shown.id, r.wait]);
      if (!shown) continue;
      const out = new Parts();
      if (shown.kind === 'gun') drawViewGun(out, shown.id, { ...BASE, lower: down, raise: r, loaded: true, slide: 0, reload: null, feed: null, cycle: null });
      const body = out.list.find(([n]) => n.startsWith('gun.'))[1].o;
      if (old?.id === shown.id && !hurry) assert.ok(Math.hypot(...body.map((v, i) => v - old.o[i])) < 0.09, `${shown.id} ${t.toFixed(2)} 秒跳了一下`);
      old = { id: shown.id, o: body };
      if (shown.it === item.it && !r) done++;
    }
    return { starts, t };
  };
  const one = go(a);
  assert.equal(one.starts.length, 1);
  assert.ok(one.starts[0][1] > 0, '第一次拿：拉槍機');
  const two = go(b);
  assert.deepEqual(two.starts.map(([id]) => id), ['pistol_old'], '放下去的那把不會再拿一次');
  const again = go(a);
  assert.equal(again.starts[0][1], 0, '第二次拿就不拉了');
  assert.ok(again.t < one.t);
  h.reset();
  assert.ok(go(a, true).t < one.t * 0.6, '急著開槍：快點拿好');
  assert.equal(raiseKind(b), 'pistol');
  assert.equal(raiseKind({ kind: 'melee', id: 'melee_axe' }), 'heavy');
  for (const id of RAID_GUNS) assert.ok(DRAW.time[WEAPONS[id].type] > 0.2, id);
});

test('第一人稱：每一把槍、每一把近戰武器都拿得出來，拿好之後和平常的位置一樣', () => {
  const at = (id, melee, raise) => {
    const out = new Parts();
    const v = { ...BASE, raise, loaded: true, slide: 0, reload: null, feed: null, cycle: null };
    if (melee) drawViewMelee(out, id, v);
    else drawViewGun(out, id, v);
    for (const [n, M] of out.list) assert.ok([...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite), `${id} ${n}`);
    return out.list.find(([n]) => !/hand|arm|finger/.test(n))[1].o;
  };
  const melee = Object.values(ITEMS).filter((d) => d.cat === 'melee' && /^melee_/.test(d.id)).map((d) => d.id);
  assert.ok(melee.length > 3);
  for (const [id, m] of [...RAID_GUNS.map((k) => [k, false]), ...melee.map((k) => [k, true])]) {
    const kind = raiseKind({ kind: m ? 'melee' : 'gun', id });
    const far = at(id, m, { kind, a: 0, b: 0, w: 1 });
    const rest = at(id, m, null);
    at(id, m, { kind, a: 0.5, b: 0, w: 1 });
    at(id, m, { kind, a: 1, b: 0.5, w: 1 });
    const end = at(id, m, { kind, a: 1, b: 1, w: 1 });
    assert.ok(Math.hypot(...far.map((v, i) => v - rest[i])) > 0.1, `${id} 從別的地方拿出來`);
    assert.ok(Math.hypot(...end.map((v, i) => v - rest[i])) < 0.004, `${id} 拿好了要在原位`);
  }
});

// ---------- 腳步聲 ----------

function stroll(over, secs = 4) {
  const w = createWorld(7331);
  w.enemies = [];
  w.entities = [w.player];
  const out = [];
  const p = w.player;
  const [x, y] = [p.x, p.y];
  for (let i = 0; i < secs * 60; i++) {
    if (i % 40 === 0) Object.assign(p, { x, y });
    step(w, { ...emptyCmd(), yaw: 0, pitch: 0, fwd: 1, ...over });
    out.push(...w.out.splice(0).filter((e) => e.type === 'step' && e.me));
  }
  return out;
}

test('第一人稱：自己走路有腳步聲，跑步傳得比走路遠、蹲著最近，和原版的規則一樣', () => {
  const walk = stroll({});
  const run = stroll({ sprint: true });
  assert.ok(walk.length >= 4 && run.length > walk.length, `${walk.length} ${run.length}`);
  assert.equal(walk[0].how, 'walk');
  assert.ok(run.some((e) => e.how === 'run'));
  assert.ok(Math.max(...run.map((e) => e.r)) > Math.max(...walk.map((e) => e.r)) * 2);
  assert.ok(STEP.mine.prone[0] < STEP.mine.crouch[0] && STEP.mine.crouch[0] < STEP.mine.walk[0] && STEP.mine.walk[0] < STEP.mine.run[0]);
});

test('第一人稱：每一種地面都有自己的腳步聲，檔案都在', () => {
  assert.equal(STEP.sound.length, Object.keys(F).length);
  const files = new Set(soundFiles());
  for (const [g] of STEP.sound) for (let i = 1; i <= STEP.takes; i++) {
    assert.ok(files.has(`st_${g}_${i}`), g);
    assert.ok(fs.statSync(new URL(`../assets/fps-audio/st_${g}_${i}.mp3`, import.meta.url)).size > 1000);
  }
  assert.equal(new Set([F.GRASS, F.GRAVEL, F.WOOD, F.CONCRETE, F.WATER, F.DIRT].map((f) => STEP.sound[f][0])).size, 6);
  const credits = fs.readFileSync(new URL('../assets/CREDITS.md', import.meta.url), 'utf8');
  assert.match(credits, /st_grass_/);
});

test('第一人稱：敵人的腳步聲越近越大聲，隔著牆只傳一半遠，聽得到的距離和原版一樣', () => {
  const r = 14;
  let old = 9;
  for (let d = 0; d <= 27; d++) {
    const v = footfall(d, r, false).vol;
    assert.ok(v < old && v > 0, `${d}`);
    old = v;
  }
  assert.equal(footfall(28, r, false).vol, 0, '原版：腳步半徑的 2 倍');
  assert.equal(footfall(14, r, true).vol, 0);
  assert.ok(footfall(10, r, true).vol > 0 && footfall(10, r, true).lp < footfall(10, r, false).lp / 3, '隔牆比較悶');
});

// ---------- 聲音提示 ----------

test('第一人稱：聽得到、看不到的聲音才有提示，看得到的、太遠的、自己的都沒有', () => {
  const w = createWorld(7331);
  const p = w.player;
  const mid = () => 0.5;
  // 找一個方向是空的
  let yaw = 0;
  for (let i = 0; i < 64; i++) if (inSight(w, p.x + Math.cos((yaw = (i / 64) * 6.283)) * 6, p.y + Math.sin(yaw) * 6, yaw, 80)) break;
  const at = (d, a) => ({ kind: 'step', x: p.x + Math.cos(yaw + a) * d, y: p.y + Math.sin(yaw + a) * d, r: 14 });
  assert.equal(rippleOf(w, at(6, 0), yaw, 80, mid), null, '看得到');
  const back = rippleOf(w, at(6, Math.PI), yaw, 80, mid);
  assert.ok(back, '在背後');
  assert.equal(back.life, RIPPLE.step);
  assert.ok(Math.hypot(back.x - at(6, Math.PI).x, back.y - at(6, Math.PI).y) < 1e-9);
  assert.ok(Math.abs(rippleOf(w, at(6, Math.PI), yaw, 80, () => 1).x - at(6, Math.PI).x) <= 6 * RIPPLE.fuzz + 1e-9, '有一點誤差');
  assert.equal(rippleOf(w, at(40, Math.PI), yaw, 80, mid), null, '太遠');
  assert.equal(rippleOf(w, { ...at(6, Math.PI), me: true }, yaw, 80, mid), null);
  // 畫在哪裡
  const view = { yaw: 0, pitch: 0, fov: 80, w: 1600, h: 900 };
  const q = { x: 0, y: 0, eye: 1.6 };
  const ahead = placeOf(q, { x: 8, y: 0 }, view);
  assert.ok(!ahead.out && Math.abs(ahead.x - 800) < 1e-6 && ahead.y > 450);
  assert.ok(placeOf(q, { x: 8, y: 2 }, view).x > 900, '右邊');
  const right = placeOf(q, { x: 0, y: 5 }, view);
  assert.ok(right.out && right.x > 1500);
  assert.ok(placeOf(q, { x: -5, y: 0 }, view).y > 800, '後面在下面');
});

// ---------- 背包點一下 ----------

test('第一人稱的背包：左鍵只搬東西，右鍵才是使用、裝備，兩個不會搞混', () => {
  const w = room;
  const it = (id, n) => makeItem(w, id, n);
  const all = ['med_bandage', 'pistol_old', 'armor_light', 'ammo_9mm', 'bag_small'].filter((id) => ITEMS[id]).map((id) => it(id));
  assert.ok(all.length >= 3);
  for (const x of all) {
    const src = { kind: 'inv', uid: x.uid };
    for (const c of [7, null]) {
      const left = clickOf(src, x, c);
      assert.deepEqual(left, c ? [{ op: 'store', c, uid: x.uid }] : [], `${x.id} 左鍵`);
      const cat = ITEMS[x.id].cat;
      const right = clickOf(src, x, c, { right: true });
      if (cat === 'med') assert.deepEqual(right, [{ op: 'use', uid: x.uid }]);
      else if (cat === 'ammo') assert.deepEqual(right, []);
      else assert.deepEqual(right, [{ op: 'equip', uid: x.uid }], x.id);
      assert.deepEqual(clickOf(src, x, c, { right: true, shift: true }), [{ op: 'drop', uid: x.uid }]);
    }
    assert.deepEqual(clickOf({ kind: 'loot', c: 7, uid: x.uid }, x, 7), [{ op: 'take', c: 7, uid: x.uid }]);
    assert.deepEqual(clickOf({ kind: 'loot', c: 7, uid: x.uid }, x, 7, { right: true }), []);
    assert.deepEqual(clickOf({ kind: 'sec', uid: x.uid }, x, 7), [{ op: 'unsecure', from: 'secure', uid: x.uid }]);
  }
  for (const loot of [true, false]) for (const safe of [true, false]) {
    const t = helpOf(loot, safe).map((s) => s.join(' ')).join('\n');
    assert.match(t, /右鍵 使用、裝備/);
    assert.doesNotMatch(t, /左鍵 使用/);
  }
  // 原版的提示裡寫到點一下的都換掉了
  const src = fs.readFileSync(new URL('../src/ui/inventory.js', import.meta.url), 'utf8');
  const lines = [...src.matchAll(/el\('div', 't-sub', (?:'([^']*)'|`([^`]*)`)/g)].map((m) => m[1] ?? m[2]).filter((s) => /＋點|點一下/.test(s) && !/放進快捷欄第/.test(s));
  assert.ok(lines.length >= 3);
  for (const s of lines) assert.doesNotMatch(tipText(s), /＋點|點一下/, s);
});

test('第一人稱的背包：右鍵裝備真的會穿上', () => {
  const w = createSafe(newProfile(), 3);
  const p = w.player;
  Object.assign(p, { inv: [], armor: null });
  const med = makeItem(w, 'med_bandage');
  const plate = makeItem(w, Object.values(ITEMS).find((d) => d.cat === 'armor').id);
  p.inv.push(med, plate);
  step(w, { ...emptyCmd(), yaw: 0, pitch: 0, actions: clickOf({ kind: 'inv', uid: plate.uid }, plate, null, { right: true }) });
  assert.equal(p.armor?.id, plate.id, '右鍵穿上');
  assert.equal(p.inv.length, 1);
});
