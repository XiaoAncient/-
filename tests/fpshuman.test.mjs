// 第一人稱原型：自己畫面上的手合不合理。每一把槍、每一把刀、每一種醫療用品、丟東西、倒地，逐格量手腕折幾度、手肘多高、手有沒有瞬移
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hands, byOne, inHurry, pressPlan, raiseKind } from '../demo/fps/fhold.js';
import { yAct } from '../demo/fps/fshow.js';
import { canPress, createWorld, emptyCmd, handCycled, step } from '../demo/fps/fsim.js';
import { Parts, drawViewGun, drawViewMelee } from '../demo/fps/fmodel.js';
import { bendOf } from '../demo/fps/fhand.js';
import { drawMed, kindOf, Medic } from '../demo/fps/fmed.js';
import { HURLS, Hurler, drawHurl } from '../demo/fps/fhurl.js';
import { DRAW, DT, HURL } from '../demo/fps/fdata.js';
import { ITEMS, MEDS, MELEE, REPAIR, WEAPONS } from '../src/data/items.js';
import { makeItem } from '../src/sim/inventory.js';

const GUNS = Object.keys(WEAPONS).filter((id) => !/^(zw|train)_/.test(id));
const BLADES = Object.keys(DRAW.melee);
const USES = [...Object.keys(MEDS), ...Object.keys(REPAIR)].filter((id) => kindOf(id));
const BASE = { aim: 0, kick: 0, kickYaw: 0, push: 0, bob: 0, move: 0, lower: 0, run: 0, lean: 0, swing: null, sway: [0, 0], strafe: 0, breath: 0, raise: null, slide: 0, cycle: null, feed: null, reload: null };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const TH = Math.tan((34 * Math.PI) / 180);
const inView = (o) => -o[2] > 0.05 && Math.abs(o[0]) < TH * -o[2] * 1.05 && Math.abs(o[1]) < (TH / 1.6) * -o[2] * 1.1;
// 畫面上的手：左右、手腕折幾度（往掌心 +）、歪幾度（往小指 +）、手肘多高、看得到嗎
function handsIn(out) {
  const palms = out.list.filter(([n]) => n === 'hand.palm').map(([, M]) => M);
  const arms = out.list.filter(([n]) => n === 'sleeve').map(([, M]) => M);
  assert.equal(palms.length, arms.length, '每隻手都有手臂');
  return palms.map((H, i) => {
    const arm = arms[i].f;
    const l = Math.hypot(...arm);
    const [flex, side] = bendOf(H, arm.map((n) => n / l));
    const mid = H.o.map((n, k) => n + H.f[k] * 0.06);
    return { left: dot(cross(H.f, H.r), H.u) > 0, flex, side, elbow: H.o[1] - (arm[1] / l) * 0.42, see: inView(H.o) || inView(mid), o: H.o };
  });
}
function check(what, draw, { flex = 62, side = [-27, 40], n = 24 } = {}) {
  for (let i = 0; i <= n; i++) {
    const out = new Parts();
    draw(out, i / n);
    const list = handsIn(out);
    assert.ok(list.length <= 2 && list.filter((h) => h.left).length <= 1 && list.filter((h) => !h.left).length <= 1, `${what} ${(i / n).toFixed(2)} 一隻左手、一隻右手`);
    for (const h of list) {
      if (!h.see) continue;
      const at = `${what} ${(i / n).toFixed(2)} ${h.left ? '左' : '右'}手`;
      assert.ok(Math.abs(h.flex) <= flex, `${at}腕折 ${h.flex.toFixed(0)} 度`);
      assert.ok(h.side >= side[0] && h.side <= side[1], `${at}腕歪 ${h.side.toFixed(0)} 度`);
      assert.ok(h.elbow < -0.04, `${at}肘比肩膀高 ${h.elbow.toFixed(2)}`);
    }
  }
}

test('槍：36 把的拿著、瞄準、換彈、壓子彈、上膛、拿出來、按 Y，手腕和手肘都在人做得到的範圍', () => {
  assert.equal(GUNS.length, 36);
  for (const id of GUNS) {
    const go = (name, f, o) => check(`${id} ${name}`, (out, b) => drawViewGun(out, id, { ...BASE, ...f(b) }), o);
    const [kind, act] = DRAW.guns[id];
    go('舉槍', (b) => ({ aim: b }), { n: 6 });
    go('拿出來', (b) => ({ raise: { kind, act, a: b, b: 0, w: 1 } }));
    go('檢查', (b) => ({ raise: { kind, act, a: 1, b, w: 1 } }));
    for (const loaded of [true, false]) {
      go(`按 Y ${loaded}`, (b) => ({ loaded, raise: { kind: 'sling', act: yAct(id, loaded), a: 1, b, w: 1, len: 1 } }), { n: 40 });
      if (!byOne(id)) go(`換彈 ${loaded}`, (b) => ({ loaded, reload: { u: b, empty: !loaded, k: 1 } }), { n: 30 });
    }
    if (byOne(id)) go('塞', (b) => ({ loaded: false, rounds: 0, feed: { k: 1, u: b, first: false, lead: 0, on: true, n: 0, base: 0 } }));
    if (canPress(id)) go('壓子彈', (b) => ({ loaded: false, reload: { u: b, empty: true, k: 1, cal: WEAPONS[id].caliber, press: pressPlan(id, 5) } }), { n: 60 });
    if (handCycled(id)) go('上膛', (b) => ({ cycle: b }));
  }
});

test('刀：每一把的揮、拿出來、花招、檢視，手腕和手肘都在人做得到的範圍', () => {
  assert.ok(BLADES.length >= 16);
  for (const id of BLADES) {
    const { windup, recover } = MELEE[id];
    const go = (name, f, swing = () => null) => check(`${id} ${name}`, (out, b) => drawViewMelee(out, id, { ...BASE, ...f(b) }, swing(b)), { n: 40 });
    const kind = raiseKind({ kind: 'melee', id });
    go('揮', () => ({}), (b) => ({ t: b * (windup + recover), windup, recover }));
    go('拿出來', (b) => ({ raise: { kind, act: 'draw', a: b, b: 0, w: 1, len: 1 } }));
    go('花招', (b) => ({ raise: { kind, act: 'draw', a: 1, b, w: 1, len: 1 } }));
    if (DRAW.whip.includes(id)) go('甩著拿出來', (b) => ({ raise: { kind, act: 'draw', a: b, b: (b * DRAW.time.melee) / DRAW.melee[id][0], w: 1, len: 1 } }));
    go('檢視', (b) => ({ raise: { kind, act: 'look', a: 1, b, w: 1, len: 1 } }));
  }
});

test('丟東西：5 種的拔插銷、點火、上發條、舉著、甩出去，手腕和手肘都在人做得到的範圍，手不會瞬移', () => {
  assert.equal(HURLS.length, 5);
  for (const kind of HURLS) {
    check(`${kind} 準備`, (out, b) => drawHurl(out, { kind, u: b, out: -1, k: 1 }), { n: 50 });
    check(`${kind} 甩出去`, (out, b) => drawHurl(out, { kind, u: 1, out: b * HURL.end, k: 1 }), { n: 40 });
    let old = null;
    for (let t = 0; t < HURL.ready + HURL.end; t += DT) {
      const out = new Parts();
      const going = t >= HURL.ready;
      drawHurl(out, { kind, u: Math.min(1, t / HURL.ready), out: going ? t - HURL.ready : -1, k: 1 });
      const now = handsIn(out);
      if (old) jumps(old, now, going ? 0.16 : 0.12, `${kind} ${t.toFixed(2)}`);
      old = now;
      const has = out.list.some(([n]) => n === `throw.${kind}`);
      assert.equal(has, t < HURL.ready + HURL.leave - 1e-6, `${kind} ${t.toFixed(2)} 離手之前看得到東西`);
    }
  }
});

test('醫療用品：每一種的手腕和手肘都在人做得到的範圍，手不會憑空消失或瞬移', () => {
  assert.ok(USES.length >= 17);
  for (const id of USES) {
    check(id, (out, b) => drawMed(out, { id, b, k: 1 }), { n: 50 });
    const n = Math.round(((MEDS[id] ?? REPAIR[id]).time ?? 3) * 60);
    let old = null;
    for (let i = 0; i <= n; i++) {
      const out = new Parts();
      drawMed(out, { id, b: i / n, k: 1 });
      const now = handsIn(out);
      if (old) jumps(old, now, 0.09, `${id} ${(i / n).toFixed(3)}`);
      old = now;
    }
  }
});

// 前一格和這一格：同一隻手在畫面裡最多動多遠
function jumps(old, now, max, what) {
  for (const left of [true, false]) {
    const a = old.find((h) => h.left === left);
    const b = now.find((h) => h.left === left);
    const who = `${what} ${left ? '左' : '右'}手`;
    if (a && b) {
      const d = Math.hypot(...a.o.map((n, i) => n - b.o[i]));
      const lim = a.see && b.see ? max : a.see || b.see ? max * 1.15 : Infinity; // 一格就從畫面裡跑到畫面外，也是瞬移
      assert.ok(d < lim, `${who}一格跳 ${d.toFixed(2)} 公尺`);
    } else assert.ok(!(a ?? b)?.see, `${who}憑空${a ? '消失' : '出現'}`);
  }
}

// 照主迴圈的接法演一段：真的模擬一步一步走，畫面跟著畫
function play(seed, w, acts) {
  const p = w.player;
  const hands = new Hands();
  const medic = new Medic();
  const hurler = new Hurler();
  let old = null;
  let hold = {};
  const until = acts.at(-1)[0] + 60;
  for (let i = 0; i < until; i++) {
    const cmd = { ...emptyCmd(), ...hold };
    for (const [t, a, x] of acts) {
      if (t !== i) continue;
      if (a === 'look') hands.look();
      else if (a === 'aim') cmd.aiming = (hold = { aiming: x }).aiming;
      else if (a === 'slot') cmd.slot = x;
      else if (a === 'throw') cmd.throw = (hold = { ...hold, throw: x }).throw;
      else if (a === 'fire') cmd.fire = cmd.firePressed = true;
      else cmd[a] = true;
    }
    step(w, cmd);
    w.out.length = 0;
    const it = p.slot === 2 ? p.melee : p.weapons[p.slot];
    const item = { kind: p.slot === 2 ? 'melee' : 'gun', id: it.id, it };
    const { shown, down } = hands.swap(item, DT);
    const raise = hands.raise(DT, inHurry(p, cmd.fire || Boolean(p.windup)));
    const cure = medic.step(p.using, DT);
    const hurl = hurler.step(p.windup, DT);
    const act = hands.of(p, shown?.it === it ? item : null, DT, 0);
    const swing = hands.swing(p, DT, 0);
    const v = { ...BASE, aim: p.aim, kick: p.kick, kickYaw: p.kickYaw, push: p.push, lower: Math.max(down, cure.stow, hurl.stow), raise, ...act };
    const out = new Parts();
    if (cure.heal) drawMed(out, cure.heal);
    else if (hurl.arm) drawHurl(out, hurl.arm);
    else if (shown?.kind === 'gun') drawViewGun(out, shown.id, v);
    else if (shown) drawViewMelee(out, shown.id, v, swing);
    const now = handsIn(out);
    if (old) jumps(old, now, p.swing || swing ? 0.3 : 0.2, `${seed} 第 ${i} 步 ${shown?.id}`);
    old = now;
  }
  return hands;
}
const room = createWorld(7331); // 大家共用一張地圖，每次把人整理好
room.enemies = [];
room.entities = [room.player];
function armed(guns, blade = 'melee_knife') {
  const w = room;
  const p = w.player;
  Object.assign(p, { slot: 0, aim: 0, aiming: false, reloadT: 0, using: null, swing: null, fireCd: 0, kick: 0, kickYaw: 0, push: 0 });
  p.weapons = guns.map((id) => makeItem(w, id));
  p.weapons.forEach((q) => (q.mag = 1));
  p.melee = makeItem(w, blade);
  p.inv = [...p.weapons.map((q) => makeItem(w, q.ammoId, ITEMS[q.ammoId].stack)), makeItem(w, 'throw_frag', 3)];
  Object.assign(p, { windup: null, throwCd: 0 });
  w.throwables.length = 0;
  return w;
}

test('接著做別的事：36 把槍丟東西、換到一半換武器、按著瞄準換槍，手都不會瞬移', () => {
  for (const [i, id] of GUNS.entries()) {
    const other = GUNS[(i + 7) % GUNS.length];
    // 丟完東西手回到槍上
    play('丟', armed([id, other]), [[150, 'throw', 'frag'], [151, 'throw', null], [250, 'aim', true], [300, 'throw', 'frag'], [360, 'throw', null]]);
    // 換彈一半換成刀、換回來、按著瞄準換另一把
    for (const cut of [14, 40, 75]) play(`換彈 ${cut}`, armed([id, other]), [[150, 'reload'], [150 + cut, 'slot', 2], [260, 'slot', 0], [330, 'aim', true], [360, 'slot', 1]]);
  }
});

test('接著做別的事：每一把刀揮到一半換武器、丟東西，手都不會瞬移', () => {
  for (const id of BLADES) for (const cut of [4, 10, 18]) play(`揮 ${cut}`, armed(['rifle_ar', 'shotgun_pump'], id), [[60, 'slot', 2], [260, 'fire'], [260 + cut, 'slot', 0], [380, 'slot', 2], [560, 'throw', 'frag'], [561, 'throw', null]]);
});

test('連續用兩種針：上一種的手先收下去再拿下一種', () => {
  const m = new Medic();
  const use = (uid, id, t) => ({ uid, id, t, total: 0.6 });
  let old = null;
  for (let i = 0; i < 90; i++) {
    const { heal } = m.step(i < 34 ? use(1, 'med_regen', i / 60) : use(2, 'med_guard', (i - 34) / 60), DT);
    const out = new Parts();
    if (heal) drawMed(out, heal);
    const now = handsIn(out);
    if (old) jumps(old, now, 0.16, `第 ${i} 步 ${heal?.id}`);
    old = now;
  }
  assert.equal(m.id, 'med_guard', '有換成下一種');
});
