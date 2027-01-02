// 隊友看得到的動作（拿刀、揮刀、花招、用醫療用品、換彈）和瞄準時槍不亂跳：demo/fps/fmed.js、fbody.js、fmate.js、fmirror.js、fproto.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsHost } from '../demo/fps/fhost.js';
import { Mirror } from '../demo/fps/fmirror.js';
import { cleanBody, cleanCmd, cleanSelf, packBody, packCmd, packSelf } from '../demo/fps/fproto.js';
import { canPress, dressPlayer, emptyCmd, handCycled, pressTimes } from '../demo/fps/fsim.js';
import { byOne, raiseAct } from '../demo/fps/fhold.js';
import { lookAct } from '../demo/fps/flook.js';
import { yAct, yTime } from '../demo/fps/fshow.js';
import { animate, drawScav, newAnim } from '../demo/fps/fbody.js';
import { at, drawGun, drawViewGun, Parts } from '../demo/fps/fmodel.js';
import { drawMed, kindOf, medGeo, Medic, MED_KIND } from '../demo/fps/fmed.js';
import { TRICKS } from '../demo/fps/ftricks.js';
import { DRAW, NET, TUNE } from '../demo/fps/fdata.js';
import { applyMapChanges, createMirror } from '../src/net/client.js';
import { GAME_VERSION, PLAYER } from '../src/config.js';
import { DOWNED, startReload } from '../src/sim/combat.js';
import { pairUp } from '../demo/fps/fdown.js';
import { AMMO, ATTACHMENTS, MEDS, MELEE, REPAIR, WEAPONS } from '../src/data/items.js';
import { attFits } from '../src/data/attachments.js';
import { addItem, makeItem } from '../src/sim/inventory.js';

const CODE = '123456';
const hello = (o = {}) => JSON.stringify({ t: 'hello', v: GAME_VERSION, fv: NET.ver, code: CODE, name: '甲', ...o });
// 兩邊之間的網路：單程慢 lag 步
class Friend {
  constructor(host, { lag = 0, name = '甲', ...o } = {}) {
    Object.assign(this, { host, lag, down: [], up: [], out: [], q: 0, sn: 0, log: [] });
    this.sess = host.connect((t) => this.down.push([host.ticks + lag, t]), () => (this.closed = true));
    host.message(this.sess, hello({ name, ...o }));
  }
  get p() {
    return this.host.world.byId.get(this.sess.id);
  }
  // 收信、走一步、送出去
  step(cmd = {}) {
    const { host } = this;
    while (this.down.length && this.down[0][0] <= host.ticks) {
      const msg = JSON.parse(this.down.shift()[1]);
      this.log.push(msg);
      if (msg.t === 'w') {
        const w = createMirror(msg.seed, msg.id, msg.mapId);
        w.coop = msg.coop === true;
        applyMapChanges(w, msg.map, 1 << 16);
        this.m = new Mirror(w, msg.seed, { ...TUNE }, (c) => {
          this.up.push([host.ticks + this.lag, JSON.stringify({ t: 'in', i: c, q: this.q, a: this.sn })]);
          return this.q++;
        });
      } else if (msg.t === 's') {
        this.sn = msg.sn;
        this.m.receive(msg);
      }
    }
    if (this.m) {
      this.m.step({ ...emptyCmd(), yaw: this.yaw ?? 0, pitch: this.pitch ?? 0, ...cmd });
      this.out.push(...this.m.w.out.splice(0));
    }
    while (this.up.length && this.up[0][0] <= host.ticks) host.message(this.sess, this.up.shift()[1]);
  }
}
const room = (seed = 5) => new FpsHost({ seed, code: CODE });
function run(host, friends, n, cmd = () => ({})) {
  for (let i = 0; i < n; i++) {
    host.tick();
    for (const f of friends) f.step(cmd(f, i) ?? {});
  }
}
// 把敵人都請走，只留一個站著不動的
function calm(w, keep = 0) {
  const npc = w.entities.filter((e) => e.kind === 'npc');
  for (const e of npc.slice(keep)) {
    w.entities.splice(w.entities.indexOf(e), 1);
    w.byId.delete(e.id);
  }
  w.enemies = npc.slice(0, keep);
  w.count = -1;
  for (const e of w.enemies) Object.assign(e, { frozen: true, armor: null, helmet: null });
  return w.enemies;
}

const USES = [...Object.keys(MEDS), ...Object.keys(REPAIR)].filter((id) => kindOf(id));
const BLADES = Object.keys(TRICKS).filter((id) => MELEE[id]);
const mate = (o) => {
  const e = { id: 7, kind: 'player', name: '乙', weapons: [null, null], melee: { id: 'melee_knife' }, slot: 2, inv: [], radius: 0.3, hp: 100, maxHp: 100, color: 1, x: 5, y: 5, px: 5, py: 5, angle: 0.4, pangle: 0.4, dead: false, armor: null, helmet: null, reloadT: 0 };
  dressPlayer(e);
  return Object.assign(e, { hot: true }, o);
};
// 每一隻手都要接在前臂的末端上：回傳離最遠的一隻手差多少
const loose = (bones, parts) => {
  const ends = [bones.lowerL, bones.lowerR].map((L) => at(L, 0, 0, 0.225));
  const palms = parts.list.filter(([n]) => n === 'hand.palm').map(([, M]) => M.o);
  return Math.max(0, ...palms.map((p) => Math.min(...ends.map((e) => Math.hypot(...e.map((v, i) => v - p[i]))))));
};

test('隊友拿刀：每一種近戰手上都有刀，拿著、揮、拿出來、檢視，手都接在手臂上', () => {
  assert.ok(BLADES.length >= 16, `${BLADES.length} 種`);
  for (const id of BLADES) {
    const { windup, recover } = MELEE[id];
    const cases = [{}, ...[0.1, 0.4, 0.7, 0.95].map((k) => ({ swing: { weapon: id, t: k * (windup + recover) } })), ...['draw', 'look'].flatMap((act) => [0.05, 0.25, 0.5, 0.75, 0.95].map((k) => ({ show: { act, t: k * 2, len: 2 } })))];
    for (const c of cases) {
      const e = mate({ melee: { id }, ...c });
      const out = new Parts();
      const bones = drawScav(out, e, 1);
      const what = `${id} ${JSON.stringify(c)}`;
      assert.ok(out.list.some(([n]) => n.startsWith(`melee.${id}`)), `${what} 手上有刀`);
      assert.ok(out.list.every(([, M]) => [...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite)), what);
      assert.ok(!out.list.some(([n]) => n === 'sleeve'), '自己畫面上的袖子不要畫到隊友身上');
      assert.ok(loose(bones, out) < 0.03, `${what} 手離手臂 ${loose(bones, out).toFixed(3)}`);
    }
  }
});

test('隊友拿刀：揮的時候刀真的有動，倒下的時候刀掉在旁邊', () => {
  for (const id of BLADES) {
    const { windup, recover } = MELEE[id];
    const spots = [0, 0.3, 0.6, 1].map((k) => {
      const out = new Parts();
      drawScav(out, mate({ melee: { id }, swing: { weapon: id, t: k * (windup + recover) * 0.99 } }), 1);
      return out.list.find(([n]) => n.startsWith(`melee.${id}`))[1].o;
    });
    assert.ok(Math.max(...spots.map((p) => Math.hypot(...p.map((v, i) => v - spots[0][i])))) > 0.08, id);
  }
  const out = new Parts();
  drawScav(out, mate({ dead: true, deadT: 3, death: { type: 'back', yaw: 0, from: 0, side: 1, part: 'torso', gone: [] } }), 1);
  assert.ok(out.list.find(([n]) => n === 'melee.melee_knife')[1].o[1] < 0.15, '刀在地上');
});

test('醫療用品：每一種都有動作和零件，自己和隊友身上都畫得出來，做完再把槍拿起來', () => {
  const geo = medGeo();
  assert.equal(Object.keys({ ...MEDS, ...REPAIR }).filter((id) => !kindOf(id)).join(), '', '沒有漏掉的');
  assert.ok(Object.keys(MED_KIND).every((id) => MEDS[id] || REPAIR[id]), '沒有多的');
  for (const id of USES) {
    for (let b = 0; b <= 1; b += 0.05) {
      const out = new Parts();
      const { wrist } = drawMed(out, { id, b, k: 1 });
      assert.ok(wrist.L || wrist.R, `${id} ${b}`);
      for (const [n, M] of out.list) {
        assert.ok([...M.o, ...M.r].every(Number.isFinite), `${id} ${n}`);
        if (n.startsWith('med.')) assert.ok(geo[n.slice(4)], `${id} 沒有零件 ${n}`);
      }
      const e = mate({ using: { id, t: b * 2, total: 2 } });
      const A = newAnim(e);
      A.cure = { stow: 1, heal: { id, b, k: 1 } };
      const body = new Parts();
      const bones = drawScav(body, e, 1, A);
      assert.ok(body.list.some(([n]) => n.startsWith('med.')) || b < 0.2 || b > 0.8, `${id} ${b.toFixed(2)} 隊友手上有東西`);
      assert.ok(loose(bones, body) < 0.03, `${id} ${b.toFixed(2)} 手離手臂 ${loose(bones, body).toFixed(3)}`);
    }
  }
  const m = new Medic();
  const using = { uid: 3, id: 'med_bandage', t: 0, total: 2 };
  let first = -1;
  for (let i = 0; i < 120; i++) {
    const { stow, heal } = m.step({ ...using, t: i / 60 }, 1 / 60);
    if (heal && first < 0) first = (assert.equal(stow, 1, '槍先放下去'), i);
  }
  assert.ok(first > 0 && first < 30, `${first}`);
  let left = 0;
  for (; left < 120 && m.stow > 0; left++) m.step(null, 1 / 60);
  assert.ok(left > 5 && left < 40, `做完 ${left} 步後槍拿起來`);
});

test('連線：自己揮刀馬上看得到，隊友也看得到，聲音只有一次', () => {
  const host = new FpsHost({ seed: 5, code: CODE });
  const a = new Friend(host, { name: '甲', lag: 5 });
  const b = new Friend(host, { name: '乙', lag: 4 });
  calm(host.world);
  run(host, [a, b], 40);
  run(host, [a, b], 60, (f, i) => (f === a && i === 0 ? { slot: 2 } : {}));
  assert.ok(a.p.slot === 2 && a.p.melee, '拿著刀');
  a.out.length = b.out.length = 0;
  const { windup, recover } = MELEE[a.p.melee.id];
  let mine = 0;
  let his = 0;
  run(host, [a, b], 90, (f, i) => {
    if (f === a && i > 0 && a.m.w.player.swing?.def) mine++;
    if (f === b && b.m.w.pals.find((e) => e.id === a.sess.id)?.swing) his++;
    return f === a && i === 0 ? { fire: true, firePressed: true } : {};
  });
  const n = (windup + recover) * 60;
  assert.ok(Math.abs(mine - n) <= 3, `自己看到 ${mine} 步，應該 ${n.toFixed(0)}`);
  assert.ok(his > n * 0.6, `隊友看到 ${his} 步`);
  for (const f of [a, b]) assert.equal(f.out.filter((e) => e.type === 'swing').length, 1);
});

test('連線：轉刀、檢視和用醫療用品，隊友都看得到；做完就沒有了', () => {
  const host = new FpsHost({ seed: 5, code: CODE });
  const a = new Friend(host, { name: '甲', lag: 3 });
  const b = new Friend(host, { name: '乙', lag: 3 });
  calm(host.world);
  run(host, [a, b], 40);
  const seen = () => b.m.w.pals.find((e) => e.id === a.sess.id);
  run(host, [a, b], 40, (f, i) => (f === a ? { show: { act: 'look', t: i / 60, len: 2 } } : {}));
  assert.equal(seen().show.act, 'look');
  assert.ok(seen().show.t > 0.2 && seen().show.len === 2);
  run(host, [a, b], 30);
  assert.equal(seen().show, null);
  const it = makeItem(host.world, 'med_bandage', 2);
  addItem(host.world, a.p, it);
  a.p.hp = 40;
  run(host, [a, b], 20);
  run(host, [a, b], 60, (f, i) => (f === a && i === 0 ? { heal: true } : {}));
  assert.ok(a.p.using, '房主那邊在用');
  assert.equal(seen().using.id, a.p.using.id);
  assert.ok(seen().using.t > 0.3);
  run(host, [a, b], 200);
  assert.equal(seen().using, null);
});

test('連線：誰在扶誰，另外兩個人都看得到；倒地爬的速度照原版', () => {
  const host = room();
  const [a, b, c] = ['甲', '乙', '丙'].map((name) => new Friend(host, { name, lag: 2 }));
  calm(host.world);
  run(host, [a, b, c], 20);
  const seen = (f, who) => f.m.w.pals.find((e) => e.id === who.sess.id);
  Object.assign(b.p, { downed: { t: DOWNED.time, src: null, def: null, revive: 0 }, hp: 0 });
  Object.assign(a.p, { x: b.p.x + 0.9, y: b.p.y, px: b.p.x + 0.9, py: b.p.y });
  run(host, [a, b, c], 30);
  assert.ok(!seen(b, a).helping && seen(c, b).downed);
  run(host, [a, b, c], 60, (f) => (f === a ? { useHeld: true } : {}));
  for (const f of [b, c]) {
    assert.ok(seen(f, a).helping, `${f === b ? '乙' : '丙'}看到甲在扶人`);
    pairUp(f.m.w);
  }
  assert.equal(b.m.w.player.helper, seen(b, a));
  assert.equal(seen(c, a).aid, seen(c, b));
  pairUp(a.m.w);
  assert.equal(a.m.w.player.aid, seen(a, b), '甲自己也知道在扶誰');
  run(host, [a, b, c], 20);
  assert.ok(!seen(c, a).helping, '放開就沒有了');
  // 爬
  b.p.downed.t = DOWNED.time;
  const best = Math.max(...[0, 1.57, 3.14, 4.71].map((yaw) => {
    b.yaw = yaw;
    const { x, y } = b.p;
    run(host, [a, b, c], 60, (f) => (f === b ? { fwd: 1 } : {}));
    return Math.hypot(b.p.x - x, b.p.y - y);
  }));
  const speed = PLAYER.speedWalk * DOWNED.crawl;
  assert.ok(best > speed * 0.85 && best < speed * 1.05, `一秒爬 ${best.toFixed(2)}，原版 ${speed.toFixed(2)}`);
  assert.equal(cleanBody([1, 1 << 6, 0, 0, 0, 1, 0, null, null]).helping, true);
  assert.equal(cleanBody([1, 0, 0, 0, 0, 1, 0, null, null]).helping, false);
});

test('連線：亂送的動作不會壞掉', () => {
  const show = (v) => cleanCmd({ show: v }).show;
  for (const v of [undefined, 1, 'x', {}, [], [9, 1, 2], [0, -1, 2], [0, NaN, 2], [0, 1, 0], [0, 1, 999], [0, '1', 2], ['draw', 1, 2]]) assert.equal(show(v), null, JSON.stringify(v));
  assert.deepEqual(cleanCmd(JSON.parse(JSON.stringify(packCmd({ ...emptyCmd(), show: { act: 'draw', t: 0.5, len: 1.5, empty: true } })))).show, { act: 'draw', t: 0.5, len: 1.5, quick: false, empty: true });
  const body = packBody(mate({ using: { uid: 1, id: 'med_bandage', t: 1, total: 2 }, show: { act: 'look', t: 1, len: 2, quick: true } }));
  const back = cleanBody(JSON.parse(JSON.stringify(body)));
  assert.deepEqual([back.using, back.show], [{ id: 'med_bandage', t: 1, total: 2 }, { act: 'look', t: 1, len: 2, quick: true, empty: false }]);
  for (const v of [1, 'x', [], [999, 1, 2], [0, 1, 0], [0, 1, 'x']]) assert.equal(cleanBody([...body.slice(0, 7), v, v]).using, null, JSON.stringify(v));
  const w = { map: { w: 100, h: 100 } };
  const me = packSelf(mate({ stanceT: 0, lean: 0, hop: 0, hopV: 0, eye: 1.6, eyeV: 0, switchT: 0, swing: { t: 0.2 } }));
  assert.equal(cleanSelf(me, w).swingT, 0.2);
  assert.equal(cleanSelf([...me.slice(0, -2), 'x', me.at(-1)], w).swingT, -1);
  assert.equal(cleanSelf([...me.slice(0, -1), 'x'], w).zearned ?? 0, 0);
});

test('瞄準射擊：每一把槍開槍時，槍身在畫面上最多動一點點', () => {
  const calmView = { kick: 0, kickYaw: 0, strafe: 0, breath: 0, bob: 0, move: 0, run: 0, lower: 0, lean: 0, raise: null, sway: [0, 0], att: {}, slide: 0, loaded: true, reload: null, feed: null, cycle: null };
  for (const id of Object.keys(DRAW.guns)) {
    const [still, hit] = [0, 0.06].map((push) => {
      const out = new Parts();
      drawViewGun(out, id, { ...calmView, aim: 1, push });
      return out.list[0][1].o;
    });
    const back = Math.abs(hit[2] - still[2]);
    assert.ok(back > 0.001 && back < 0.01, `${id} 往眼睛撞 ${(back * 100).toFixed(1)} 公分`);
    assert.ok(Math.abs(hit[1] - still[1]) < 0.003, `${id} 上下 ${hit[1] - still[1]}`);
  }
});

test('隊友的配件：每一把槍裝滿，站、蹲、趴、換彈、倒地、扶人、死掉，配件都跟著槍', () => {
  const DEAD = { type: 'back', yaw: 0, from: 0, side: 1, part: 'torso', gone: [] };
  const CASES = {
    站著: [{}, {}], 槍口朝下: [{ hot: false }, {}], 蹲著: [{ crouching: true }, { duck: 1 }], 趴著: [{ prone: true, down: true }, { lie: 1 }],
    換彈: [{ reloadT: 1, reloadDur: 2 }, {}], 檢視: [{ show: { act: 'look', t: 1, len: 2 } }, {}],
    倒地: [{ prone: true, down: true, downed: { t: 20, revive: 0 } }, { lie: 1, hurt: 1 }], 扶人: [{ aid: 1 }, { aid: 1, aidT: 1 }],
    剛死: [{ dead: true, deadT: 0.2, death: DEAD }, {}], 死了: [{ dead: true, deadT: 4, death: DEAD }, {}],
  };
  for (const id of Object.keys(WEAPONS).filter((k) => !/^(zw|train)_/.test(k))) {
    const att = {};
    for (const a of Object.keys(ATTACHMENTS)) if (attFits(id, a)) att[ATTACHMENTS[a].slot] ??= a;
    const plain = new Parts();
    drawGun(plain, { o: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] }, id, 1, {}, { att });
    const names = (l) => l.filter(([n]) => n.startsWith('att.') || n.startsWith('gun.')).map(([n]) => n);
    for (const [what, [o, anim]] of Object.entries(CASES)) {
      const e = mate({ weapons: [{ id, att }, null], slot: 0, ...o });
      const out = new Parts();
      const G = drawScav(out, e, 1, Object.assign(newAnim(e), anim)).gun;
      const list = out.list.filter(([n]) => n.startsWith('att.') || n.startsWith('gun.'));
      assert.deepEqual(names(list), names(plain.list), `${id} ${what}：零件不一樣`);
      if (!G || o.dead) continue;
      // 每個配件離槍的位置，和單獨畫這把槍的時候一樣
      const alone = plain.list.filter(([n]) => names([[n]]).length);
      list.forEach(([n, M], i) => {
        if (!n.startsWith('att.')) return;
        const want = at(G, ...alone[i][1].o);
        assert.ok(Math.hypot(...M.o.map((v, k) => v - want[k])) < 0.002, `${id} ${what}：${n} 沒有跟著槍`);
      });
    }
  }
});

test('連線：敵人槍上的配件也看得到，和房主那邊一樣', () => {
  const host = room();
  const f = new Friend(host);
  run(host, [f], 3);
  const [e] = calm(host.world, 1);
  const p = f.p;
  Object.assign(e, { x: p.x + 3, y: p.y, px: p.x + 3, py: p.y, slot: 0, weapons: [{ id: 'rifle_ar', mag: 5, att: { sight: 'att_reddot', muzzle: 'att_suppressor' } }, null] });
  run(host, [f], 20);
  const seen = () => f.m.w.byId.get(e.id);
  assert.deepEqual(seen()?.gun?.att, e.weapons[0].att);
  e.weapons[0].att = null;
  run(host, [f], 20);
  assert.equal(seen().gun.att ?? null, null, '沒裝的就沒有');
});

// 隊友換一次彈，一格一格畫。each(out, bones, 做到幾成)
const REAL = Object.keys(WEAPONS).filter((k) => !/^(zw|train)_/.test(k));
function reloads(id, { stop = 1, press = false, n = press ? 3 : WEAPONS[id].mag, anim = {}, ...pose }, each) {
  const e = mate({ weapons: [{ id }, null], slot: 0, reloadT: 0, ...pose });
  const A = Object.assign(newAnim(e), anim);
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) animate(A, e, dt);
  const dur = press ? pressTimes(id, n).all : WEAPONS[id].reload;
  for (let t = -0.05; t < dur * stop + 0.5; t += dt) {
    Object.assign(e, { reloadT: t >= 0 && t < dur * stop ? dur - t : 0, reloadDur: dur, reloadEmpty: !press, feedN: n, press });
    animate(A, e, dt);
    const out = new Parts();
    each(out, drawScav(out, e, 1, A), t / dur);
  }
}

test('隊友換彈：36 把都看得到拔出來、拿新的、裝回去，手接在手臂上，槍和手不會跳', () => {
  assert.equal(REAL.length, 36);
  const POSES = [{}, { crouching: true }, { prone: true, down: true }];
  for (const id of REAL) for (const [i, pose] of POSES.entries()) for (const o of [{}, { stop: 0.4 }, ...(canPress(id) ? [{ press: true }] : [])]) {
    const what = `${id} ${['站', '蹲', '趴'][i]} ${JSON.stringify(o)}`;
    const mag = `gun.${id}.mag`;
    let far = 0; // 彈匣離槍最遠多少
    let load = false;
    let old = null;
    let last = null;
    reloads(id, { ...pose, ...o }, (out, bones, u) => {
      const { list } = out;
      assert.ok(list.every(([, M]) => [...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite)), what);
      assert.ok(loose(bones, out) < 0.02, `${what} ${u.toFixed(2)} 手離手臂 ${loose(bones, out).toFixed(3)}`);
      assert.ok(!list.some(([n]) => n === 'sleeve'), '自己畫面上的袖子不要畫出來');
      assert.equal(list.filter(([n]) => n === `gun.${id}.body`).length, 1, `${what} 槍只有一把`);
      const low = Math.min(...list.filter(([n]) => /^(hand|gun|load)/.test(n)).map(([, M]) => M.o[1]));
      assert.ok(low > 0.005, `${what} ${u.toFixed(2)} 伸到地底下 ${low.toFixed(2)}`);
      const m = list.find(([n]) => n === mag)?.[1];
      far = Math.max(far, !m ? 0 : Math.hypot(...m.o.map((v, k) => v - bones.gun.o[k])));
      load ||= list.some(([n]) => n.startsWith('load.') || n === `gun.${id}.arrow`);
      const now = [bones.gun.o, at(bones.gun, 0, 0, 0.4), at(bones.lowerL, 0, 0, 0.225), at(bones.lowerR, 0, 0, 0.225)];
      if (old) now.forEach((v, k) => assert.ok(Math.hypot(...v.map((x, j) => x - old[k][j])) < 0.1, `${what} ${u.toFixed(3)} ${['槍', '槍口', '左手', '右手'][k]}跳了一下`));
      old = now;
      last = list;
    });
    if (byOne(id)) assert.ok(load || o.stop, `${what} 手上有子彈`);
    else assert.ok(far > 0.15, `${what} 彈匣只離開 ${far.toFixed(2)}`);
    assert.ok(last.some(([n]) => n.startsWith('hand.trigger') || n.startsWith('hand.grip')), `${what} 做完回到平常拿槍的樣子`);
  }
});

// 換武器、檢視：和隊友自己的畫面一樣，一步一步送 show。each(out, bones, 第幾秒, 手上在做什麼)
const putIn = (e, id) => Object.assign(e, WEAPONS[id] ? { weapons: [{ id }, null], slot: 0 } : { melee: { id }, slot: 2 });
function swaps(id, { old = null, quick = 0, empty = false, ...pose }, each) {
  const gun = Boolean(WEAPONS[id]);
  const e = mate({ weapons: [null, null], melee: null, slot: 0, reloadT: 0, ...pose });
  putIn(e, old ?? id);
  const A = newAnim(e);
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) {
    animate(A, e, dt);
    drawScav(new Parts(), e, 1, A);
  }
  const item = { kind: gun ? 'gun' : 'melee', id, it: { mag: empty ? 0 : 1 } };
  const T = DRAW.time[gun ? WEAPONS[id].type : 'melee'];
  const wait = old ? DRAW.away + T * DRAW.join : 0;
  const len = old ? (gun ? DRAW.act[raiseAct(item)] : DRAW.melee[id][0]) : gun ? yTime(id, !empty) : DRAW.melee[id][1];
  if (old) putIn(e, id);
  for (let t = 0; t < wait + len + 0.6; t += dt) {
    const hurry = quick > 0 && t > quick;
    e.show = t < wait + len && !(hurry && t > quick + 0.2) ? { act: old ? 'draw' : 'look', t: Math.max(0, t - wait), len, quick: hurry, empty } : null;
    animate(A, e, dt);
    const out = new Parts();
    each(out, drawScav(out, e, 1, A), t, A.loader.act);
  }
}
const POSES3 = [{}, { crouching: true }, { prone: true, down: true }];

test('隊友換武器：每一把都看得到舊的收起來、新的從身上拿出來再檢查，手接在手臂上、不會跳', () => {
  for (const [k, id] of [...REAL, ...Object.keys(DRAW.melee)].entries()) for (const [i, pose] of POSES3.entries()) for (const quick of [0, 0.3]) {
    const old = [['pistol_old', 'pistol_45'], ['rifle_ar', 'smg_45'], ['melee_axe', 'melee_knife'], ['melee_shadow', 'melee_flip']][(k + i) % 4].find((q) => q !== id);
    const what = `${old} → ${id} ${['站', '蹲', '趴'][i]}${quick ? ' 急著開槍' : ''}`;
    const body = (q) => (WEAPONS[q] ? `gun.${q}.body` : `melee.${q}`);
    let [was, first, checked, last, end] = [0, null, 0, null, null];
    swaps(id, { ...pose, old, quick }, ({ list }, bones, t, act) => {
      const names = list.map(([n]) => n);
      assert.ok(list.every(([, M]) => [...M.o, ...M.r, ...M.u, ...M.f].every(Number.isFinite)), what);
      assert.ok(loose(bones, { list }) < 0.02, `${what} ${t.toFixed(2)} 手離手臂 ${loose(bones, { list }).toFixed(3)}`);
      assert.ok(Math.min(...list.filter(([n]) => n.startsWith('hand')).map(([, M]) => M.o[1])) > -0.02, `${what} ${t.toFixed(2)} 手伸到地底下`);
      if (names.includes(body(old))) {
        was++;
        assert.ok(first === null && !names.includes(body(id)), `${what} 一次只有一把`);
      } else first ??= t;
      if (act?.raise?.act && act.raise.b > 0) checked++;
      const now = [at(bones.lowerL, 0, 0, 0.225), at(bones.lowerR, 0, 0, 0.225)];
      if (last) now.forEach((v, n) => assert.ok(Math.hypot(...v.map((x, j) => x - last[n][j])) < 0.2, `${what} ${t.toFixed(3)} ${['左手', '右手'][n]}跳了一下`));
      last = now;
      end = act;
    });
    assert.ok(was > 5, `${what} 舊的只看到 ${was} 格`);
    assert.ok(checked > 3 || quick, `${what} 拿起來之後檢查 ${checked} 格`);
    assert.equal(end, null, `${what} 做完了`);
  }
});

test('隊友按 Y：36 把和每一把刀都演完整的一段，急著開槍就收掉', () => {
  for (const id of [...REAL, ...Object.keys(DRAW.melee)]) for (const [i, pose] of POSES3.entries()) for (const quick of [0, 0.9]) {
    const what = `${id} ${['站', '蹲', '趴'][i]}${quick ? ' 收掉' : ''}`;
    let [far, load, top, n, last, end] = [0, false, 0, 0, null, null];
    swaps(id, { ...pose, quick }, ({ list }, bones, t, act) => {
      assert.ok(loose(bones, { list }) < 0.02, `${what} ${t.toFixed(2)} 手離手臂 ${loose(bones, { list }).toFixed(3)}`);
      assert.ok(Math.min(...list.filter(([q]) => q.startsWith('hand')).map(([, M]) => M.o[1])) > -0.02, `${what} ${t.toFixed(2)} 手伸到地底下`);
      const m = list.find(([q]) => q === `gun.${id}.mag`)?.[1];
      if (m) far = Math.max(far, Math.hypot(...m.o.map((v, k) => v - bones.gun.o[k])));
      load ||= list.some(([q]) => q.startsWith('load.'));
      if (act?.raise) [n, top] = [n + 1, Math.max(top, act.raise.b)];
      const now = [at(bones.lowerL, 0, 0, 0.225), at(bones.lowerR, 0, 0, 0.225)];
      if (last) now.forEach((v, k) => assert.ok(Math.hypot(...v.map((x, j) => x - last[k][j])) < 0.2, `${what} ${t.toFixed(3)} ${['左手', '右手'][k]}跳了一下`));
      last = now;
      end = act;
    });
    assert.equal(end, null, `${what} 做完了`);
    if (quick) assert.ok(top < 0.95 && n > 30, `${what} 做到 ${top.toFixed(2)}`);
    else assert.ok(top > 0.95, `${what} 只做到 ${top.toFixed(2)}`);
    if (!quick && WEAPONS[id] && lookAct(id) === 'mag') assert.ok(far > 0.1 && load, `${what} 彈匣拔出來看得到子彈（${far.toFixed(2)}）`);
  }
});

test('隊友的金色槍按 Y：會亮、會冒水氣、會噴火，位置在他的槍上', () => {
  const seen = {};
  for (const id of ['sniper_amr', 'sniper_mist', 'rifle_silenced']) swaps(id, {}, (out, bones) => {
    const { fx, gun } = bones;
    if (!fx) return;
    const s = (seen[id] ??= { shine: 0, mist: 0, fire: 0 });
    if (fx.shine) s.shine++;
    if (fx.mist) s.mist++;
    if (fx.fire) s.fire++;
    for (const p of [...(fx.mist ?? []), ...(fx.fire ? [fx.fire.from] : [])]) assert.ok(Math.hypot(...p.map((v, i) => v - gun.o[i])) < 1.4, id);
  });
  assert.ok(Object.values(seen).every((s) => s.shine > 30), JSON.stringify(seen));
  assert.ok(seen.sniper_amr.fire > 5 && seen.sniper_mist.mist > 5, JSON.stringify(seen));
});

test('敵人換彈：和玩家同一套動作，舉槍、放下、趴著都一樣；打一發拉一次槍機也看得到', () => {
  for (const id of REAL) for (const pose of [{}, { hot: false }, { down: true }]) {
    const what = `敵人 ${id} ${JSON.stringify(pose)}`;
    let [far, load] = [0, false];
    let old = null;
    reloads(id, { kind: 'npc', type: 'merc', ...pose }, ({ list }, bones, u) => {
      assert.ok(loose(bones, { list }) < 0.02, `${what} ${u.toFixed(2)} 手離手臂`);
      assert.equal(list.filter(([n]) => n === `gun.${id}.body`).length, 1, what);
      const m = list.find(([n]) => n === `gun.${id}.mag`)?.[1];
      if (m) far = Math.max(far, Math.hypot(...m.o.map((v, k) => v - bones.gun.o[k])));
      load ||= list.some(([n]) => n.startsWith('load.') || n === `gun.${id}.arrow`);
      if (old) assert.ok(Math.hypot(...bones.gun.o.map((v, k) => v - old[k])) < 0.1, `${what} ${u.toFixed(2)} 槍跳了一下`);
      old = bones.gun.o;
    });
    assert.ok(byOne(id) ? load : far > 0.15, `${what} 看得到裝子彈`);
  }
  for (const id of REAL.filter(handCycled)) {
    const e = mate({ kind: 'npc', type: 'sniper', weapons: [{ id }, null], slot: 0 });
    const A = newAnim(e);
    animate(A, e, 1 / 60);
    e.shotN++;
    let n = 0;
    for (let i = 0; i < 200; i++) {
      animate(A, e, 1 / 60);
      if (A.loader.act?.cycle > 0) n++;
    }
    assert.ok(Math.abs(n / 60 - 60 / WEAPONS[id].rpm) < 0.1, `${id} 拉槍機 ${n} 格`);
    assert.equal(A.loader.act, null, id);
  }
});

test('真的敵人換彈：房主和加入的人都看得到同一段，換完就停', () => {
  for (const id of ['rifle_ar', 'shotgun_pump', 'pistol_revolver']) {
    const host = room();
    const f = new Friend(host);
    run(host, [f], 3);
    const [e] = calm(host.world, 1);
    const p = f.p;
    Object.assign(e, { x: p.x + 3, y: p.y, px: p.x + 3, py: p.y, slot: 0, weapons: [{ id, mag: 0, ammoId: Object.keys(AMMO).find((a) => AMMO[a].caliber === WEAPONS[id].caliber) }, null], reloadT: 0 });
    run(host, [f], 20);
    e.frozen = false;
    const seen = () => f.m.w.byId.get(e.id);
    const A = [newAnim(e), newAnim(seen())];
    const ups = [[], []];
    assert.equal(startReload(host.world, e) !== false && e.reloadT > 0, true, id);
    const dur = e.reloadT;
    for (let i = 0; i < (dur + 1.5) * 60; i++) {
      run(host, [f], 1);
      [e, seen()].forEach((q, k) => {
        animate(A[k], q, 1 / 60);
        const { act } = A[k].loader;
        if (act?.reload || act?.feed.k > 0) ups[k].push(act);
      });
    }
    for (const [k, u] of ups.entries()) {
      assert.ok(Math.abs(u.length / 60 - dur) < 0.4, `${id} ${['房主', '加入的人'][k]} 看到 ${(u.length / 60).toFixed(2)} 秒，應該是 ${dur}`);
      assert.equal(A[k].loader.act, null, `${id} 換完了`);
    }
    assert.equal(e.weapons[0].mag > 0, true);
  }
});

test('連線：隊友換槍、按 Y，對方送來的動作看得到，換到一半又換也不會卡住', () => {
  const host = room();
  const [a, b] = ['甲', '乙'].map((name) => new Friend(host, { name, lag: 3 }));
  calm(host.world);
  run(host, [a, b], 40);
  const seen = () => b.m.w.pals.find((e) => e.id === a.sess.id);
  const A = newAnim(seen());
  const watch = (n, cmd = () => ({})) => {
    const log = [];
    for (let i = 0; i < n; i++) {
      run(host, [a, b], 1, (f) => (f === a ? cmd(i) : {}));
      animate(A, seen(), 1 / 60);
      drawScav(new Parts(), seen(), 1, A);
      log.push(A.loader.act);
    }
    return log;
  };
  watch(20);
  const { id } = a.p.weapons[a.p.slot];
  const knife = watch(120, (i) => ({ slot: i === 0 ? 2 : -1, show: i > 10 && i < 60 ? { act: 'draw', t: Math.max(0, i - 32) / 60, len: DRAW.melee[a.p.melee.id][0] } : null }));
  assert.ok(knife.some((q) => q?.stow === 1 && q.item.id === id), '槍先收起來');
  assert.ok(knife.some((q) => q?.stow === 2 && q.item.id === a.p.melee.id), '再把刀拿出來');
  assert.equal(knife.at(-1), null, '拿好了');
  watch(30, (i) => ({ slot: i === 0 ? a.p.weapons.findIndex(Boolean) : i === 12 ? 2 : i === 20 ? a.p.weapons.findIndex(Boolean) : -1 }));
  assert.equal(watch(120).at(-1), null, '一直換也會停下來');
  const look = watch(160, (i) => (i < 120 ? { show: { act: 'look', t: i / 60, len: yTime(id) } } : {}));
  assert.ok(look.filter((q) => q?.raise?.act === yAct(id)).length > 100, '看得到檢視');
  assert.equal(look.at(-1), null, '不做了就收掉');
});

test('連線：隊友換彈看得到動作，換完、換到一半不換了都會停', () => {
  const host = room();
  const [a, b] = ['甲', '乙'].map((name) => new Friend(host, { name, lag: 3 }));
  calm(host.world);
  run(host, [a, b], 40);
  const seen = () => b.m.w.pals.find((e) => e.id === a.sess.id);
  const it = a.p.weapons[a.p.slot];
  const start = () => {
    it.mag = 1;
    a.p.reloadT = 0;
    run(host, [a, b], 30);
    run(host, [a, b], 12, (f, i) => (f === a && i === 0 ? { reload: true } : {}));
  };
  start();
  assert.ok(a.p.reloadT > 0, '房主那邊在換彈');
  const A = newAnim(seen());
  let on = 0;
  let u = 0;
  const watch = (n) => {
    for (let i = 0; i < n; i++) {
      run(host, [a, b], 1);
      animate(A, seen(), 1 / 60);
      if (!A.loader.act) continue;
      on++;
      const now = A.loader.act.reload?.u ?? 0;
      assert.ok(now >= u - 0.05, `不會倒著播 ${u} → ${now}`);
      u = now;
    }
  };
  watch(Math.ceil(WEAPONS[it.id].reload * 60) + 60);
  assert.ok(on > WEAPONS[it.id].reload * 60 * 0.8, `看到 ${on} 格`);
  assert.equal(A.loader.act, null, '換完就停');
  addItem(host.world, a.p, makeItem(host.world, it.ammoId, 30));
  start();
  assert.ok(a.p.reloadT > 0, '又開始換');
  u = 0;
  watch(20);
  assert.ok(A.loader.act, '隊友也看到又開始換');
  a.p.reloadT = 0;
  u = 0;
  watch(60);
  assert.equal(A.loader.act, null, '不換了就停');
});
