// 倒地、爬、被扶起來、扶隊友的動作（只是樣子）：demo/fps/fdown.js、fbody.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { animate, drawScav, newAnim } from '../demo/fps/fbody.js';
import { DOWN } from '../demo/fps/fdata.js';
import { Fallen, drawDown, pairUp } from '../demo/fps/fdown.js';
import { medGeo } from '../demo/fps/fmed.js';
import { Parts, at } from '../demo/fps/fmodel.js';
import { dressPlayer } from '../demo/fps/fsim.js';
import { DOWNED } from '../src/sim/combat.js';

const DT = 1 / 60;
const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
function mate(id, o = {}) {
  const m = { id, kind: 'player', name: '隊友', weapons: [{ id: 'rifle_ar', uid: 1 }, null], melee: { id: 'melee_knife' }, slot: 0, inv: [], color: 1, x: 0, y: 0, px: 0, py: 0, angle: 0, pangle: 0, dead: false, armor: null, helmet: null, reloadT: 0, walk: 0, pwalk: 0, hot: true, ...o };
  dressPlayer(m);
  return Object.assign(m, o);
}
// 走一格，回傳每一節在哪裡
function frame(all, A) {
  pairUp({ player: { x: 99, y: 99 }, pals: all });
  return all.map((e, i) => {
    e.pwalk = e.walk;
    e.walk += Math.hypot(e.x - e.px, e.y - e.py);
    animate(A[i], e, DT);
    const out = new Parts();
    const bones = drawScav(out, e, 1, A[i]);
    [e.px, e.py] = [e.x, e.y];
    return { bones, list: out.list };
  });
}
const lay = (e, on) => Object.assign(e, { downed: on ? { t: 30, revive: 0 } : null, prone: on, down: on });

test('隊友倒地：從站著倒下、爬、站起來，手腳都不會跳一下，也不會鑽進地裡', () => {
  for (const slot of [0, 2]) {
    const e = mate(1, { slot });
    const A = newAnim(e);
    const log = [];
    let last = null;
    const go = (n, fn = () => {}) => {
      for (let i = 0; i < n; i++) {
        fn(i);
        const [{ bones }] = frame([e], [A]);
        if (last) for (const k of ['torso', 'head', 'lowerL', 'lowerR', 'handL', 'handR', 'shinL', 'shinR']) log.push([k, gap(bones[k].o, last[k].o)]);
        last = bones;
        for (const s of ['L', 'R']) {
          assert.ok(bones[`hand${s}`].o[1] > 0.02, `手 ${s} 高 ${bones[`hand${s}`].o[1].toFixed(3)}`);
          assert.ok(gap(bones[`lower${s}`].o, bones[`hand${s}`].o) < 0.23, '手接在手臂上');
        }
      }
    };
    go(30);
    lay(e, true);
    go(90);
    assert.ok(last.head.o[1] < 0.75 && last.torso.o[1] < 0.35, '躺在地上');
    assert.ok(last.handR.o[1] < 0.12, '右手撐在地上');
    assert.ok(gap(last.handL.o, at(last.body, 0, 0.2, 0)) < 0.25, '左手按著傷口');
    const still = last.handR.o;
    const hands = [];
    go(120, () => {
      e.x += 0.96 * DT;
      if (last) hands.push(last.handR.o[0] - e.x);
    });
    assert.ok(Math.max(...hands.slice(40)) - Math.min(...hands.slice(40)) > 0.15, '爬的時候手往前伸');
    assert.ok(gap(still, last.handR.o) > 1);
    go(40);
    lay(e, false);
    go(120);
    assert.ok(last.head.o[1] > 1.4, '站起來了');
    const worst = log.reduce((a, b) => (b[1] > a[1] ? b : a));
    assert.ok(worst[1] < 0.12, `${worst[0]} 一格動了 ${worst[1].toFixed(3)} 公尺`);
  }
});

test('隊友倒地：手上沒有拿著槍（背在背後），站起來又拿回手上；倒地後死掉接得上', () => {
  const e = mate(1);
  const A = newAnim(e);
  const names = () => frame([e], [A])[0].list.map(([n]) => n);
  assert.ok(names().includes('hand.trigger'));
  lay(e, true);
  let l;
  for (let i = 0; i < 90; i++) l = names();
  assert.ok(!l.includes('hand.trigger') && !l.includes('hand.grip') && l.filter((n) => n.endsWith('.open')).length === 2);
  assert.ok(l.some((n) => n.startsWith('gun.')), '槍在背後');
  const alive = frame([e], [A])[0].bones;
  Object.assign(e, { downed: null, dead: true, deadT: DT, death: { type: 'lying', yaw: 0, from: 0, side: 1, part: 'torso', gone: [] } });
  const dead = drawScav(new Parts(), e, 1, A);
  assert.ok(gap(alive.head.o, dead.head.o) < 0.12 && gap(alive.lowerR.o, dead.lowerR.o) < 0.12, '死掉的時候不會跳一下');
  Object.assign(e, { dead: false });
  lay(e, true);
  for (let i = 0; i < 20; i++) names();
  lay(e, false);
  for (let i = 0; i < 90; i++) l = names();
  assert.ok(l.includes('hand.trigger'));
});

test('扶人：蹲下來兩隻手伸過去，最後兩個人的手拉在一起；開槍就先把槍拿起來', () => {
  const a = mate(1, { x: 0.8, px: 0.8, angle: Math.PI, helping: true });
  const b = mate(2);
  lay(b, true);
  const A = [newAnim(a), newAnim(b)];
  let r;
  const go = (n) => {
    for (let i = 0; i < n; i++) r = frame([a, b], A);
    return r;
  };
  go(45);
  assert.equal(b.helper, a);
  assert.equal(a.aid, b);
  assert.ok(r[0].bones.head.o[1] < 1.25, '蹲下來');
  assert.ok(r[0].bones.handL.o[1] < 0.45 && r[0].bones.handL.o[0] < 0.6, '手伸到他身上');
  assert.ok(gap(r[0].bones.handR.o, r[1].bones.handR.o) > 0.2);
  go(Math.round(DOWNED.revive * 60) - 50);
  assert.ok(gap(r[0].bones.handR.o, r[1].bones.handR.o) < 0.3, `兩隻手差 ${gap(r[0].bones.handR.o, r[1].bones.handR.o).toFixed(2)}`);
  a.shotN = (a.shotN ?? 0) + 1;
  go(25);
  assert.ok(r[0].list.some(([n]) => n === 'hand.trigger'), '開槍的時候拿著槍');
  // 太遠、沒有在扶、兩個都倒了：不算
  Object.assign(a, { x: 3, px: 3 });
  go(1);
  assert.equal(b.helper, null);
  Object.assign(a, { x: 0.8, px: 0.8, helping: false });
  go(1);
  assert.equal(b.helper, null);
});

test('自己的畫面：倒地先放下槍再撐著地、看手上的血、爬、拉隊友的手，起來才拿槍', () => {
  const f = new Fallen();
  const p = { dead: false, downed: null, reviveFrac: 0 };
  assert.deepEqual(f.step(p, 0, DT), { stow: 0, dip: 0, roll: 0, pose: null });
  p.downed = { t: 30, revive: 0 };
  let last = null;
  let worst = 0;
  const palms = (v, side = 0) => {
    const out = new Parts();
    drawDown(out, v, { side });
    for (const [n] of out.list) assert.ok(/^(hand\.(palm|f[0-2]|t[0-2])|sleeve|med\.blood)$/.test(n), n);
    return out.list.filter(([n]) => n === 'hand.palm').map(([, M]) => M.o);
  };
  const go = (n, moved = 0, dt = DT) => {
    let r;
    for (let i = 0; i < n; i++) {
      r = f.step(p, moved, dt);
      assert.ok([r.stow, r.dip, r.roll].every(Number.isFinite));
      if (!r.pose) {
        last = null;
        continue;
      }
      const h = palms(r.pose);
      if (last) for (const o of last) worst = Math.max(worst, Math.min(...h.map((q) => gap(o, q))));
      last = h;
    }
    return r;
  };
  let r = go(2);
  assert.ok(r.pose === null && r.stow > 0, '先把槍放下去');
  r = go(70);
  assert.ok(r.stow === 1 && r.pose.lay === 1 && r.roll > 0.05);
  assert.equal(last.length, 2);
  const seen = go(15) && Math.max(...last.map((o) => o[1]));
  go(90);
  assert.ok(seen > Math.max(...last.map((o) => o[1])) + 0.02, '舉手看血，再壓回去');
  r = go(80, 0.96 * DT);
  assert.ok(r.pose.crawl > 0.9);
  go(30);
  for (let k = 0; k < 1; k += DT / DOWNED.revive) {
    p.downed.revive = k;
    go(1);
  }
  assert.equal(last.length, 3, '隊友的手也伸過來了');
  for (const side of [0, 1.5, 3, -1.5]) assert.equal(palms(f.step(p, 0, DT).pose, side).length, 3);
  p.downed = null;
  const high = (h) => Math.max(...h.map((o) => o[1]));
  const top = high(last);
  r = go(8);
  assert.ok(r.pose && r.stow === 1, '手先收起來');
  assert.ok(high(last) > top + 0.05, '隊友的手往上收回去，不會停在半空');
  r = go(60);
  assert.ok(r.pose === null && r.stow === 0 && Math.abs(r.roll) < 0.01);
  assert.ok(worst < 0.075, `手一格動了 ${worst.toFixed(3)}`);
  // 停著（暫停）的時候不動
  p.downed = { t: 30, revive: 0 };
  go(40);
  const { t, roll } = f;
  go(10, 0, 0);
  assert.ok(f.t === t && f.roll === roll);
  p.dead = true;
  assert.equal(go(60).pose, null);
});

test('自己的畫面：扶隊友時蹲低、槍放下；要開槍就馬上拿起來', () => {
  const f = new Fallen();
  const p = { dead: false, downed: null, reviveFrac: 0.1 };
  let r;
  const go = (n, busy = false) => {
    for (let i = 0; i < n; i++) r = f.step(p, 0, DT, busy);
    return r;
  };
  go(60);
  assert.ok(r.pose.help === 1 && Math.abs(r.dip - DOWN.dip) < 1e-9 && r.stow === 1);
  p.reviveFrac = 0.95;
  go(60);
  const out = new Parts();
  drawDown(out, r.pose);
  assert.equal(out.list.filter(([n]) => n === 'hand.palm').length, 3, '拉著他的手');
  go(40, true);
  assert.ok(r.pose === null && r.stow === 0 && r.dip === 0);
  p.reviveFrac = 0;
  go(60);
  assert.equal(r.pose, null);
});

test('手上的血有零件', () => {
  assert.ok(medGeo().blood);
});
