// 第一人稱原型：手上的動作（換彈、拿槍）、腳步聲、聲音提示、背包點一下做什麼
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Hands, byOne, inHurry, pressPlan, raiseAct, raiseKind } from '../demo/fps/fhold.js';
import { lookAct, lookTime } from '../demo/fps/flook.js';
import { Parts, drawViewGun, drawViewMelee, gunModel, sightOf } from '../demo/fps/fmodel.js';
import { attGeo, buildGun, loadGeo } from '../demo/fps/fguns.js';
import { buildHand } from '../demo/fps/fhand.js';
import { specOf } from '../demo/fps/fspec.js';
import { canPress, pressTimes, createSafe, createWorld, emptyCmd, step } from '../demo/fps/fsim.js';
import { DRAW, DT, STEP, RELOAD, RIPPLE } from '../demo/fps/fdata.js';
import { footfall, soundFiles } from '../demo/fps/faudio.js';
import { inSight, placeOf, rippleOf } from '../demo/fps/fripple.js';
import { clickOf, helpOf, loadNo, tipText } from '../demo/fps/fbag.js';
import { readModels, unpack } from '../demo/fps/fassets.js';
import { ammoLine } from '../demo/fps/fhud.js';
import { AMMO, ITEMS, WEAPONS } from '../src/data/items.js';
import { F } from '../src/sim/tiles.js';
import { newProfile } from '../src/sim/profile.js';
import { makeItem } from '../src/sim/inventory.js';

const RAID_GUNS = Object.keys(WEAPONS).filter((id) => !/^train_/.test(id));

// ---------- 換彈 ----------

const BASE = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, swing: null, toss: null, sway: [0, 0], strafe: 0, breath: 0, raise: null };
const MODELS = readModels(unpack(JSON.parse(fs.readFileSync(new URL('../assets/fps/models.json', import.meta.url), 'utf8'))));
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
let room = createWorld(7331);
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

test('第一人稱：換武器先放下去再拿新的，每次都會檢查一下槍，第二次快一點，全程沒有跳一下', () => {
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
  assert.ok(again.starts[0][1] > 0, '第二次拿一樣會做');
  assert.ok(again.t - DRAW.away < one.t); // again 多了放下舊的那一段
  h.reset();
  assert.ok(go(a, true).t < one.t * 0.6, '急著開槍：快點拿好');
  assert.equal(raiseKind(b), 'hip');
  assert.equal(raiseKind({ kind: 'melee', id: 'melee_axe' }), 'heavy');
  for (const id of RAID_GUNS) assert.ok(DRAW.time[WEAPONS[id].type] > 0.2, id);
});

test('第一人稱：每一把槍、每一把近戰武器都拿得出來，拿好之後和平常的位置一樣', () => {
  const at = (id, melee, raise) => {
    const out = new Parts();
    const v = { ...BASE, raise, loaded: true, rounds: 2, slide: 0, reload: null, feed: null, cycle: null };
    if (melee) drawViewMelee(out, id, v);
    else drawViewGun(out, id, v);
    for (const [n, M] of out.list) assert.ok([...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite), `${id} ${n}`);
    return out.list.find(([n]) => /^(gun|melee)\./.test(n))[1].o;
  };
  const melee = Object.values(ITEMS).filter((d) => d.cat === 'melee' && /^melee_/.test(d.id)).map((d) => d.id);
  assert.ok(melee.length > 3);
  for (const [id, m] of [...RAID_GUNS.map((k) => [k, false]), ...melee.map((k) => [k, true])]) {
    const kind = raiseKind({ kind: m ? 'melee' : 'gun', id });
    const act = m ? null : raiseAct({ kind: 'gun', id, it: { mag: 5 } });
    const far = at(id, m, { kind, act, a: 0, b: 0, w: 1 });
    const rest = at(id, m, null);
    at(id, m, { kind, act, a: 0.5, b: 0, w: 1 });
    at(id, m, { kind, act, a: 1, b: 0.5, w: 1 });
    const end = at(id, m, { kind, act, a: 1, b: 1, w: 1 });
    assert.ok(Math.hypot(...far.map((v, i) => v - rest[i])) > 0.1, `${id} 從別的地方拿出來`);
    assert.ok(Math.hypot(...end.map((v, i) => v - rest[i])) < 0.004, `${id} 拿好了要在原位`);
  }
});

test('第一人稱：每一把槍都有自己的拿出來動作，沒有兩把一樣，手和槍都有動', () => {
  const all = RAID_GUNS.map((id) => DRAW.guns[id]?.join());
  assert.ok(all.every(Boolean), RAID_GUNS.filter((id) => !DRAW.guns[id]).join());
  assert.equal(new Set(all).size, RAID_GUNS.length, all.filter((k, i) => all.indexOf(k) !== i).join('；'));
  for (const id of RAID_GUNS) {
    const [kind, act] = DRAW.guns[id];
    assert.ok(DRAW.act[act] > 0.4, `${id} ${act}`);
    const frame = (b) => {
      const out = new Parts();
      drawViewGun(out, id, { ...BASE, raise: { kind, act, a: 1, b, w: 1 }, loaded: true, rounds: 2, slide: 0, reload: null, feed: null, cycle: null });
      const m = {};
      out.list.forEach(([n, M]) => (m[`${n}#${Object.keys(m).filter((k) => k.startsWith(`${n}#`)).length}`] = M));
      return m;
    };
    const rest = frame(0);
    const far = (m) => Math.max(...Object.keys(rest).filter((k) => /palm|gun\./.test(k)).map((k) => (m[k] ? Math.hypot(...m[k].o.map((v, i) => v - rest[k].o[i])) : 0)));
    let old = rest;
    let most = 0;
    const steps = Math.round(DRAW.act[act] * 60);
    for (let i = 1; i <= steps; i++) {
      const m = frame(i / steps);
      most = Math.max(most, far(m));
      for (const k in m) if (old[k] && /palm|gun\.|arrow/.test(k)) {
        const d = Math.hypot(...m[k].o.map((v, j) => v - old[k].o[j]));
        assert.ok(d < 0.085, `${id} ${act} 第 ${i} 格 ${k} 跳了 ${d.toFixed(3)}`);
      }
      old = m;
    }
    assert.ok(most > 0.05, `${id} ${act} 幾乎沒有動（${most.toFixed(3)}）`);
    assert.ok(far(old) < 0.004, `${id} ${act} 做完要回到原位`);
  }
});

test('第一人稱：真的按鍵換槍，動作會從頭做到完；換槍的等待時間和原版一樣，急著開槍才會快轉', () => {
  const w = createWorld(7331);
  w.enemies = [];
  w.entities = [w.player];
  const p = w.player;
  const rate = (id) => {
    p.weapons = [makeItem(w, 'smg_compact'), Object.assign(makeItem(w, id), { mag: 2 })];
    p.slot = 0;
    const h = new Hands();
    for (let i = 0; i < 60; i++) step(w, emptyCmd());
    const item = () => ({ kind: 'gun', id: p.gun.id, it: p.gun });
    h.pose(item());
    step(w, { ...emptyCmd(), slot: 1 });
    assert.equal(p.gun.id, id);
    assert.ok(Math.abs(p.switchT - 0.35) < 0.02, `${p.switchT}`);
    let t = 0;
    let most = 0;
    for (; t < 4; t += DT) {
      step(w, emptyCmd());
      h.swap(item(), DT);
      const q = h.raise(DT, inHurry(p, false));
      most = Math.max(most, q?.b ?? 0);
      const o = h.of(p, item(), DT, 0);
      assert.ok(o.cycle === null && (o.slide === 0 || p.gun.mag <= 0), `${id} 沒開槍，不會自己拉槍機`);
      if (!q && h.draw?.done && h.shown.id === id) break;
    }
    return { t, most };
  };
  for (const id of RAID_GUNS.filter((k) => k !== 'smg_compact')) {
    const { t, most } = rate(id);
    const need = DRAW.time[WEAPONS[id].type] * DRAW.join + DRAW.act[DRAW.guns[id][1]];
    assert.ok(t >= need, `${id} 只做了 ${t.toFixed(2)} 秒，應該要 ${need.toFixed(2)} 秒`);
    assert.ok(most > 0.9, `${id} 檢查槍的動作只做到 ${most.toFixed(2)}`);
  }
  step(w, { ...emptyCmd(), slot: 2 });
  if (p.slot === 2) assert.ok(p.switchT < 0.22);
  assert.ok(inHurry({ aiming: true }) && inHurry({}, true) && !inHurry({ fireCd: 0.35 }, false));
});

test('第一人稱：右下角的子彈是「槍裡幾發 / 身上還有幾發同一種」，和原版一樣，換彈的時候數字還在', () => {
  const w = createWorld(7331);
  const p = w.player;
  const it = Object.assign(makeItem(w, 'pistol_old'), { mag: 6 });
  p.weapons = [it, null];
  p.slot = 0;
  p.inv = [makeItem(w, 'ammo_9mm', 40), makeItem(w, 'ammo_9mm', 13), makeItem(w, 'ammo_556', 30)];
  p.reloadT = 1;
  it.ammoId = 'ammo_9mm';
  const line = ammoLine(p, { inst: it, def: WEAPONS.pistol_old });
  assert.deepEqual([line.mag, line.spare, line.name], ['6', '/ 53', ITEMS.ammo_9mm.name]);
  assert.equal(ammoLine({ ...p, infiniteAmmo: true }, { inst: it }).spare, '/ ∞');
  assert.equal(ammoLine(p, null).mag, '');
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

// ---------- 壓子彈（背包裡把子彈拖到槍上） ----------

const MAGS = RAID_GUNS.filter(canPress);
function dragLoad(id, mag, n = 60, { slot = 0, held = 0, ammo = null, more = () => ({}) } = {}) {
  if (room.time > 300) room = createWorld(5); // 一局的時間快用完了
  const w = room;
  const p = w.player;
  const it = Object.assign(makeItem(w, id), { mag });
  const other = makeItem(w, 'smg_compact');
  p.weapons = slot ? [other, it] : [it, other];
  Object.assign(p, { slot: held, reloadT: 0, fireCd: 0, load: null });
  const shot = makeItem(w, ammo ?? it.ammoId, n);
  p.inv = [shot];
  while (p.inv.reduce((t, s) => t + s.n, 0) < n) p.inv.push(makeItem(w, shot.id, n - p.inv.reduce((t, s) => t + s.n, 0)));
  const had = p.inv.reduce((t, s) => t + s.n, 0);
  const c = { ...emptyCmd(), yaw: 0, pitch: 0 };
  for (let i = 0; i < 60; i++) step(w, { ...c });
  w.out.length = 0;
  const seen = [];
  let wait = 0;
  let took = 0;
  for (let i = 0; i < 60 * 90; i++) {
    step(w, { ...c, ...more(i, it), actions: i ? [] : [{ op: 'load', uid: shot.uid, slot: `w${slot}` }] });
    seen.push(...w.out.splice(0));
    if (p.reloadT > 0) took += DT;
    else if (!took) wait += DT;
    else break;
  }
  return { w, p, it, had, took, wait, ev: seen.find((e) => e.type === 'reload'), seen };
}

test('第一人稱：子彈拖到槍上：差幾發就一發一發壓幾次，壓一發槍裡才多一發', () => {
  for (const id of RAID_GUNS) {
    const def = WEAPONS[id];
    const { it, took, ev, p, seen, had } = dragLoad(id, 2, 90);
    if (def.mag <= 2) continue;
    assert.ok(ev, `${id} 沒有開始裝`);
    assert.equal(ev.press, canPress(id), id);
    assert.ok(it.mag > 2, id);
    const rounds = seen.filter((e) => e.type === 'round' && !e.back).length;
    if (!canPress(id)) {
      assert.equal(rounds, 0);
      continue;
    }
    const n = def.mag - 2;
    assert.equal(it.mag, def.mag, id);
    assert.equal(rounds, n, `${id} 要壓 ${n} 次，壓了 ${rounds} 次`);
    assert.ok(took / n >= 0.55, `${id} 壓太快：一發 ${(took / n).toFixed(2)} 秒`);
    assert.ok(Math.abs(took - ev.dur) < 0.06 && Math.abs(ev.dur / pressTimes(id, n).all - 1) < 0.15, `${id} ${took}`);
    assert.equal(p.inv.reduce((t, s) => t + s.n, 0), had - n, `${id} 子彈從背包拿`);
  }
  // 平常按 R 不是壓子彈
  const { w, p } = dragLoad('rifle_ar', 0);
  p.gun.mag = 1;
  p.inv = [makeItem(w, p.gun.ammoId, 60)];
  w.out.length = 0;
  step(w, { ...emptyCmd(), reload: true });
  assert.equal(w.out.find((e) => e.type === 'reload').press, false);
});

test('第一人稱：壓子彈壓到一半：開槍、按 R 就裝回去，換武器馬上停，壓了幾發算幾發；子彈不會變多變少', () => {
  const all = (q) => q.p.inv.reduce((t, s) => t + s.n, 0) + q.it.mag;
  for (const key of ['firePressed', 'reload']) {
    let at = -1;
    const q = dragLoad('rifle_ar', 3, 60, { more: (i, it) => (at < 0 && it.mag === 8 ? ((at = i), { [key]: true }) : {}) });
    assert.equal(q.it.mag, 8, `${key} 之後不再壓`);
    assert.ok(q.took < pressTimes('rifle_ar', 27).all / 2);
    assert.equal(all(q), 63);
    assert.equal(q.seen.filter((e) => e.type === 'round' && e.back).length, 1);
    assert.equal(q.p.reloadT, 0);
  }
  const s = dragLoad('rifle_ar', 3, 60, { more: (i, it) => (it.mag === 6 ? { slot: 1 } : {}) });
  assert.equal(s.it.mag, 6);
  assert.equal(all(s), 63);
  // 背包裡的不夠：有幾發壓幾發
  const few = dragLoad('rifle_ar', 0, 4);
  assert.equal(few.it.mag, 4);
  assert.equal(few.ev.n, 4);
  // 換另一種子彈：舊的倒出來放回背包
  const kinds = Object.keys(AMMO).filter((k) => AMMO[k].caliber === WEAPONS.rifle_ar.caliber);
  const it0 = makeItem(room, 'rifle_ar').ammoId;
  const swap = dragLoad('rifle_ar', 7, 60, { ammo: kinds.find((k) => k !== it0) });
  assert.equal(swap.it.mag, WEAPONS.rifle_ar.mag);
  assert.notEqual(swap.it.ammoId, it0);
  assert.equal(swap.p.inv.filter((q) => q.id === it0).reduce((t, q) => t + q.n, 0), 7);
  assert.equal(all(swap), 67);
});

test('第一人稱：拖到沒拿在手上的那把會先換過去；口徑不對、滿的不會裝', () => {
  const { p, it, wait } = dragLoad('rifle_ar', 3, 60, { slot: 1, held: 0 });
  assert.equal(p.slot, 1);
  assert.ok(wait > 0.3, '等換好槍才裝');
  assert.equal(it.mag, WEAPONS.rifle_ar.mag);
  const bad = dragLoad('rifle_ar', 3, 20, { ammo: makeItem(room, 'pistol_45').ammoId });
  assert.ok(!bad.ev && bad.it.mag === 3);
  assert.ok(/口徑/.test(loadNo({ id: makeItem(room, 'pistol_45').ammoId }, bad.it)));
  assert.equal(loadNo({ id: bad.it.ammoId }, bad.it), null);
  bad.it.mag = WEAPONS.rifle_ar.mag;
  assert.ok(/滿/.test(loadNo({ id: bad.it.ammoId }, bad.it)));
  for (const a of [{ op: 'load' }, { op: 'load', uid: 'x', slot: 'w0' }, { op: 'load', uid: 1, slot: '__proto__' }, { op: 'load', uid: null, slot: 5 }]) assert.doesNotThrow(() => step(room, { ...emptyCmd(), actions: [a] }));
});

test('第一人稱：有彈匣的槍才有壓子彈的動作，用的是那把槍自己的彈匣，每一格接得起來', () => {
  assert.deepEqual(RAID_GUNS.filter((id) => !canPress(id)).sort(), ['bow_steel', 'crossbow', 'launcher_40', 'lmg_556', 'pistol_revolver', 'shotgun_auto', 'shotgun_double', 'shotgun_police', 'shotgun_pump', 'shotgun_short', 'sniper_single', ...RELOAD.cell, ...RELOAD.pair, 'zw_belt', 'zw_lever'].sort());
  for (const id of MAGS) {
    const { caliber } = WEAPONS[id];
    const T = pressTimes(id, 4);
    let old = null;
    let rounds = 0;
    let shown = 0;
    const steps = Math.round(T.all * 120);
    for (let i = 0; i <= steps; i++) {
      const out = new Parts();
      drawViewGun(out, id, { ...BASE, loaded: false, slide: 0, feed: null, cycle: null, reload: { u: i / steps, empty: true, k: 1, press: pressPlan(id, 4), cal: caliber } });
      const mag = out.list.filter(([n]) => /^gun\..*\.mag$/.test(n));
      assert.equal(mag.length, 1, `${id} 彈匣不見了`);
      const now = Object.fromEntries(out.list.filter(([n]) => /palm|\.mag$|\.body$/.test(n)).map(([n, M], k) => [`${n}${k}`, M.o]));
      if (old) for (const k in now) if (old[k]) {
        const d = Math.hypot(...now[k].map((v, a) => v - old[k][a])) * 120;
        assert.ok(d < 5, `${id} ${k} 在 ${(i / steps).toFixed(2)} 跳了 ${d.toFixed(1)}`);
      }
      old = now;
      const load = out.list.filter(([n]) => n.startsWith('load.'));
      rounds = Math.max(rounds, load.length);
      if (load.length) {
        shown++;
        for (const [n] of load) assert.ok(LOAD[n.slice(5)], `沒有這種子彈 ${n}`);
      }
    }
    assert.ok(rounds === 2 && shown > steps * 0.3, `${id} 看不到子彈壓進去`);
  }
});

// ---------- 瞄準 ----------

test('第一人稱：每一把槍瞄準時，準星尖端就在畫面正中央（子彈往那裡飛），後座力大、轉頭的時候也不會偏開', () => {
  const eye = (M, v) => [0, 1, 2].map((i) => M.o[i] + M.r[i] * v[0] + M.u[i] * v[1] + M.f[i] * v[2]);
  for (const id of RAID_GUNS) {
    const S = sightOf(id, null);
    if (S.scoped || RELOAD.pair.includes(id)) continue; // 雙槍瞄準也是看準星，不是看照門
    const shape = buildGun(id, MODELS);
    const out = new Parts();
    drawViewGun(out, id, { ...BASE, aim: 1, loaded: true, rounds: 2, slide: 0, reload: null, feed: null, cycle: null });
    // 正中央那條直線上，照門前面最高的東西
    let top = -9;
    for (const [n, M] of out.list) {
      const part = n.startsWith('gun.') ? n.split('.')[2] : null;
      for (const { geo: g } of part ? shape[part] ?? [] : []) {
        for (let i = 0; i < g.n; i += 3) {
          const t = [0, 1, 2].map((j) => eye(M, [g.f[(i + j) * 8], g.f[(i + j) * 8 + 1], g.f[(i + j) * 8 + 2]]));
          if (t.some((q) => -q[2] < S.ads + 0.03)) continue;
          for (let a = 0; a < 3; a++) {
            const [p, q] = [t[a], t[(a + 1) % 3]].map((v) => [v[0] / -v[2], v[1] / -v[2]]);
            if (p[0] > 0 === q[0] > 0) continue;
            top = Math.max(top, p[1] + ((q[1] - p[1]) * p[0]) / (p[0] - q[0]));
          }
        }
      }
    }
    const deg = (top * 180) / Math.PI;
    assert.ok(deg > -0.09 && deg < 0.02, `${id} 準星離正中央 ${deg.toFixed(3)} 度`);
    const tip = (v) => drawViewGun(new Parts(), id, { ...BASE, aim: 1, loaded: true, rounds: 2, slide: 0, reload: null, feed: null, cycle: null, ...v });
    const off = tip({ move: 1, bob: 0.4, sway: [0.5, 0.4], strafe: 1, breath: 1 }).M.o.map((v, i) => v - out.list.find(([n]) => n.startsWith('gun.'))[1].o[i]);
    assert.ok(Math.hypot(off[0], off[1]) < 0.0035, `${id} 走動、轉頭時偏了 ${off}`);
  }
});

test('第一人稱：拉柄在右邊的用右手拉、左手扶著護木；在左邊的用左手，手不會穿過槍身', () => {
  for (const id of RAID_GUNS) {
    const act = DRAW.guns[id][1];
    if (!/^(bolt|slap|turn)/.test(act)) continue;
    const x = gunModel(id).rack[0];
    const at = (b) => {
      const out = new Parts();
      drawViewGun(out, id, { ...BASE, raise: { kind: DRAW.guns[id][0], act, a: 1, b, w: 1 }, loaded: true, rounds: 2, slide: 0, reload: null, feed: null, cycle: null });
      const M = out.list.find(([n]) => n.startsWith('gun.'))[1];
      return out.list.filter(([n]) => n === 'hand.palm').map(([, H]) => [M.r, M.u, M.f].map((q) => q.reduce((t, v, i) => t + v * (H.o[i] - M.o[i]), 0)));
    };
    const [r0, l0] = at(0);
    const [r1, l1] = at(0.4);
    const go = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
    if (act === 'slap') assert.ok(x < 0, `${id} 拉住再拍下去：拉柄要在左邊`);
    if (x > 0) {
      assert.ok(go(r0, r1) > 0.05 && go(l0, l1) < 0.002, `${id} 右手去拉，左手不動`);
      assert.ok(r1[0] > 0, `${id} 右手在槍的右邊`);
    } else {
      assert.ok(go(l0, l1) > 0.03 && go(r0, r1) < 0.002, `${id} 左手去拉，右手不動`);
      assert.ok(l1[0] < 0, `${id} 左手在槍的左邊`);
    }
  }
});

// ---------- 按 Y 檢視槍 ----------

test('第一人稱：按 Y 檢視：有彈匣的拔出來看、裝回去、拉槍機；沒彈匣的照構造做；每一把、有沒有子彈都接得起來', () => {
  const kinds = {};
  for (const id of RAID_GUNS) for (const loaded of [true, false]) {
    const act = lookAct(id, loaded);
    if (loaded) (kinds[act] ??= []).push(id);
    const T = lookTime(act);
    assert.ok(T > 1 && T < 4, `${id} ${act} ${T}`);
    const pistol = WEAPONS[id].type === 'pistol';
    const steps = Math.round(T * 120);
    const frame = (b, w = 1, more = {}) => {
      const out = new Parts();
      drawViewGun(out, id, { ...BASE, raise: { kind: 'sling', act, a: 1, b, w }, loaded, rounds: loaded ? 2 : 0, slide: pistol && !loaded ? 1.28 : 0, reload: null, feed: null, cycle: null, ...more });
      const m = {};
      for (const [n, M] of out.list) {
        let k = n;
        for (let j = 2; m[k]; j++) k = `${n}#${j}`;
        m[k] = M;
      }
      return m;
    };
    const rest = frame(0);
    const away = { mag: 0, slide: 0, bolt: 0, pump: 0, drum: 0, barrel: 0, lid: 0, arrow: 0, lever: 0 };
    let old = rest;
    for (let i = 1; i <= steps; i++) {
      const m = frame(i / steps);
      const B = m[`gun.${id}.body`];
      for (const k in m) if (old[k] && /palm|gun\.|load/.test(k)) {
        const v = Math.hypot(...m[k].o.map((n, j) => n - old[k].o[j])) * 120;
        assert.ok(v < 3.2, `${id} ${act} ${(i / steps).toFixed(2)} ${k} 一秒 ${v.toFixed(1)} 公尺，跳了`);
      }
      for (const part in away) {
        const P = m[`gun.${id}.${part}`];
        if (P) away[part] = Math.max(away[part], Math.hypot(...P.o.map((n, j) => n - B.o[j])), Math.hypot(...P.f.map((n, j) => n - B.f[j])) * 0.1);
      }
      if (loaded && act === 'mag' && !RELOAD.cell.includes(id) && i / steps > 0.32 && i / steps < 0.48) assert.ok(Object.keys(m).some((k) => k.startsWith('load.')), `${id} 彈匣上面看得到子彈`);
      // 手腕
      const list = Object.entries(m);
      const [palm, arm] = ['hand.palm', 'sleeve'].map((k) => list.filter(([n]) => n.split('#')[0] === k).map(([, M]) => M.f));
      palm.forEach((f, h) => {
        const deg = (Math.acos(Math.min(1, f.reduce((t, n, a) => t + n * arm[h][a], 0) / Math.hypot(...arm[h]))) * 180) / Math.PI;
        assert.ok(deg < 62, `${id} ${act} ${(i / steps).toFixed(2)} 第 ${h} 隻手折了 ${deg.toFixed(0)} 度`);
      });
      old = m;
    }
    for (const k in rest) assert.ok(old[k] && Math.hypot(...old[k].o.map((n, j) => n - rest[k].o[j])) < 0.004, `${id} ${act} 做完 ${k} 要回到原位`);
    if (act === 'mag') {
      assert.ok(away.mag > 0.15, `${id} 彈匣要拿出來（${away.mag.toFixed(2)}）`);
      assert.ok(Math.max(away.slide, away.bolt) > 0.03, `${id} 要拉槍機`);
    } else if (act === 'tube') assert.ok(away.pump > 0.05, `${id} 要推拉護木`);
    else if (act === 'auto' || act === 'belt') assert.ok(Math.max(away.bolt, away.lever) > 0.05, `${id} 要拉槍機`);
    if (act === 'belt') assert.ok(away.lid > 0.07, '上蓋要掀開');
    if (act === 'drum2') assert.ok(away.drum > 0.03);
    if (act === 'shell') assert.ok(away.barrel > 0.03);
    if (act === 'arrow') assert.ok(away.arrow > 0.05, `${id} 箭要拿起來`);
    // 看到一半急著開槍、換彈：很快收回來，不會跳
    for (const more of [{}, act === 'mag' ? { reload: { u: 0, empty: false, k: 1 } } : {}]) {
      old = frame(0.4);
      for (let i = 1; i <= 16; i++) {
        const m = i < 15 ? frame(0.4 + i * 0.002, 1 - i / 15, more) : (() => {
          const out = new Parts();
          drawViewGun(out, id, { ...BASE, raise: null, loaded, rounds: loaded ? 2 : 0, slide: pistol && !loaded ? 1.28 : 0, reload: null, feed: null, cycle: null });
          return Object.fromEntries(out.list.slice().reverse().map(([n, M]) => [n, M]));
        })();
        for (const k of Object.keys(m).filter((n) => /palm$|\.mag$/.test(n))) if (old[k]) assert.ok(Math.hypot(...m[k].o.map((n, j) => n - old[k].o[j])) < 0.09, `${id} 收回來時 ${k} 跳了`);
        old = m;
      }
    }
  }
  assert.deepEqual(kinds.mag.slice().sort(), [...MAGS, ...RELOAD.cell].sort(), '有彈匣的都會拔出來看');
  assert.deepEqual(Object.keys(kinds).sort(), ['arrow', 'auto', 'belt', 'drum2', 'mag', 'shell', 'tube', 'twin']);
});

test('第一人稱：真的按 Y，檢視從頭做到尾；開槍、換彈馬上收掉；時間到就停', () => {
  const w = createWorld(3);
  for (const id of ['rifle_ar', 'pistol_revolver', 'crossbow']) {
    const it = makeItem(w, id);
    it.mag = WEAPONS[id].mag;
    const h = new Hands();
    h.swap({ kind: 'gun', id, it }, 1);
    h.raise(DT, false);
    while (h.raise(DT, false));
    h.look();
    let n = 0;
    let first = null;
    for (; n < 600; n++) {
      const r = h.raise(DT, false);
      if (n === 0) first = r;
      if (!r) break;
    }
    assert.ok(first.start && first.look && first.act === lookAct(id), id);
    assert.ok(Math.abs(n * DT - lookTime(first.act)) < 0.05, `${id} 做了 ${(n * DT).toFixed(2)} 秒`);
    h.look();
    for (let i = 0; i < 60; i++) h.raise(DT, false);
    let k = 0;
    while (h.raise(DT, true)) k++;
    assert.ok(k * DT < 0.2, `${id} 開槍後 ${(k * DT).toFixed(2)} 秒才收掉`);
  }
});

// ---------- 左手不握燙的地方、機械瞄具的粗細 ----------

test('第一人稱：左手整隻握在護木上，不會摸到前面露出來的槍管、滅音器（開過槍會燙）；拿出來檢查的動作也不會', () => {
  const HAND = buildHand();
  // 護木到哪裡（下載的模型沒有寫在表上）
  const END = { smg_compact: 0.31, rifle_ar: 0.46, shotgun_pump: 0.53, sniper_bolt: 0.47, sniper_mist: 0.47 };
  // 左手有沒有超出護木：超出多少公尺
  const over = (id, v) => {
    const g = gunModel(id);
    const end = END[id] ?? specOf(id).hg?.[2] ?? specOf(id).len;
    const out = new Parts();
    drawViewGun(out, id, { ...BASE, loaded: true, rounds: 2, slide: 0, reload: null, feed: null, cycle: null, ...v });
    const G = out.list.find(([n]) => n === `gun.${id}.body`)[1];
    let hands = 0;
    let far = 0;
    for (const [n, M] of out.list) {
      if (n === 'hand.palm') hands++;
      if (hands < 2 || !n.startsWith('hand.')) continue;
      const q = HAND[n.slice(5)];
      for (let i = 0; i < q.n; i += 2) {
        const w = [0, 1, 2].map((k) => M.o[k] + M.r[k] * q.f[i * 8] + M.u[k] * q.f[i * 8 + 1] + M.f[k] * q.f[i * 8 + 2] - G.o[k]);
        const [x, y, z] = [G.r, G.u, G.f].map((A) => w[0] * A[0] + w[1] * A[1] + w[2] * A[2]);
        if (z < g.tip[2] && Math.hypot(x, y - g.tip[1]) < 0.034) far = Math.max(far, z - end);
      }
    }
    return far;
  };
  for (const id of RAID_GUNS) {
    if (WEAPONS[id].type === 'pistol') continue;
    for (const aim of [0, 1]) assert.ok(over(id, { aim }) < 0.003, `${id} 左手超出護木 ${(over(id, { aim }) * 1000).toFixed(0)} 公釐`);
    const [kind, act] = DRAW.guns[id];
    for (let b = 0.05; b < 1; b += 0.1) assert.ok(over(id, { raise: { kind, act, a: 1, b, w: 1, len: 1 } }) < 0.003, `${id} ${act} ${b.toFixed(2)}`);
  }
});

test('第一人稱：機械瞄具照真槍的粗細，缺口裡只看得到一根準星', () => {
  for (const id of RAID_GUNS) {
    const S = sightOf(id, null);
    if (S.scoped || id === 'pistol_service' || RELOAD.pair.includes(id)) continue; // 這把手槍是下載的模型
    const pistol = WEAPONS[id].type === 'pistol';
    const shape = buildGun(id, MODELS);
    // 瞄準線下面 2 公釐的地方切一刀：照門、準星各佔了左右哪些地方
    const y = S.sight - 0.002;
    const cut = [];
    for (const [part, list] of Object.entries(shape)) {
      if (['fold', 'ext', 'charm'].includes(part)) continue;
      for (const { geo: g } of list) for (let i = 0; i < g.n; i += 3) {
        const t = [0, 1, 2].map((j) => [g.f[(i + j) * 8], g.f[(i + j) * 8 + 1], g.f[(i + j) * 8 + 2]]);
        const hit = [];
        for (let a = 0; a < 3; a++) {
          const [p, q] = [t[a], t[(a + 1) % 3]];
          if (p[1] > y !== q[1] > y) hit.push([0, 2].map((k) => p[k] + ((q[k] - p[k]) * (y - p[1])) / (q[1] - p[1])));
        }
        if (hit.length === 2) cut.push(hit);
      }
    }
    // 離眼睛最遠的那一群是準星、最近的是照門
    const zs = cut.flat().map(([, z]) => z);
    const [near, far] = [Math.min(...zs), Math.max(...zs)];
    const span = (list) => list.map(([x]) => Math.abs(x));
    const post = span(cut.flat().filter(([x, z]) => z > far - 0.02 && Math.abs(x) < 0.005));
    const rear = span(cut.flat().filter(([, z]) => z < near + 0.02));
    assert.ok(far - near > 0.08, `${id} 找不到照門、準星`);
    assert.ok(Math.max(...post) * 2 <= (pistol ? 0.0026 : 0.002), `${id} 準星 ${(Math.max(...post) * 2000).toFixed(1)} 公釐寬`);
    assert.ok(Math.max(...rear) * 2 < (pistol ? 0.017 : 0.0135), `${id} 照門 ${(Math.max(...rear) * 2000).toFixed(1)} 公釐寬`);
    // 準星兩邊的護翼要被照門擋住：從眼睛看，不能在缺口裡
    const gap = Math.min(...rear) / (S.ads + near);
    for (const [x, z] of cut.flat()) if (z > far - 0.02 && Math.abs(x) > 0.005) assert.ok(Math.abs(x) / (S.ads + z) > gap, `${id} 缺口裡看得到護翼`);
  }
});
